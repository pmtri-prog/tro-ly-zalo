import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type pg from 'pg';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { buildLeads } from './hunt/score.ts';

/**
 * Bộ nhớ chung: người, công ty, quan hệ, và dòng thời gian mọi lần tiếp xúc /
 * ghi chú / việc — qua mọi kênh chứ không riêng Zalo. Hai nguồn ghi:
 *   - Claude trong phiên làm việc (gửi lời mời LinkedIn, soạn email, nói về ai đó)
 *     gọi POST /api/memory/remember — xem scripts/nho.sh.
 *   - Nạp từ dữ liệu sẵn có của app (importFromApp): người nói chuyện 1-1 trên
 *     Zalo, thành viên nhóm dự án, công ty đã liên hệ bên Săn khách.
 *
 * Mọi thứ AI ghi mang by_ai=true. Người sửa tay trên tab Bộ nhớ → by_ai=false, và
 * từ đó AI chỉ được điền vào ô còn trống, không đè lên chữ của người.
 */

// ── Kiểu dữ liệu ─────────────────────────────────────────────────────────────

export interface OrgIn {
  name: string;
  kind?: string;
  website?: string;
  note?: string;
  tags?: string[];
  /** Khách lớn cần một vùng riêng trên tab Bộ nhớ. */
  zone?: boolean;
}

export interface PersonIn {
  name: string;
  title?: string;
  org?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  zalo?: string;
  relation?: string;
  stage?: string;
  note?: string;
  tags?: string[];
  /** Đã có quan hệ thật (đã trả lời, đã gặp, đã gọi…) → hiện trên tab Bộ nhớ. */
  verified?: boolean;
}

export interface EventIn {
  /** Tên, email hoặc URL LinkedIn của người — tìm trong bộ nhớ, chưa có thì tạo. */
  person?: string;
  org?: string;
  kind?: string;
  title: string;
  body?: string;
  at?: string;
  status?: string;
  due?: string;
  key?: string;
}

export interface LinkIn {
  a: string;
  b: string;
  kind?: string;
  note?: string;
}

export interface RememberIn {
  orgs?: OrgIn[];
  people?: PersonIn[];
  events?: EventIn[];
  links?: LinkIn[];
}

export const RELATIONS: Record<string, string> = {
  khach: 'khách hàng',
  lead: 'khách tiềm năng',
  doi_tac: 'đối tác',
  noi_bo: 'nội bộ',
  ban: 'bạn bè',
  khac: 'khác',
};
export const EVENT_KINDS = ['linkedin', 'email', 'zalo', 'whatsapp', 'goi', 'gap', 'ghi_chu', 'viec'] as const;

const s = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const tagList = (v: unknown) =>
  Array.isArray(v) ? [...new Set(v.map((x) => s(x, 40).toLowerCase()).filter(Boolean))].slice(0, 20) : [];
const digits = (p: string) => p.replace(/\D/g, '').replace(/^84/, '0');
const linkedinSlug = (u: string) => /linkedin\.com\/in\/([^/?#]+)/i.exec(u)?.[1]?.toLowerCase() ?? '';

// ── Ghi ──────────────────────────────────────────────────────────────────────

type Db = pg.PoolClient;

/** Gộp chữ mới vào ô cũ: người đã sửa tay thì chỉ điền khi ô trống. */
function merge(old: string, incoming: string, ownerIsHuman: boolean): string {
  if (!incoming) return old;
  if (!old) return incoming;
  return ownerIsHuman ? old : incoming;
}

/** Ghi chú cộng dồn: thêm dòng mới nếu chưa có, không bao giờ xoá dòng cũ. */
function appendNote(old: string, incoming: string): string {
  if (!incoming || old.includes(incoming)) return old;
  return old ? `${old}\n${incoming}` : incoming;
}

// Tên pháp lý và tên thường gọi của cùng một công ty: "Công Ty TNHH CJ Foods Việt
// Nam" và "CJ Foods". Bỏ dấu, bỏ các cụm loại hình, rồi so theo cụm từ nguyên vẹn.
const LEGAL_WORDS =
  /\b(cong ty|cty|co phan|trach nhiem huu han|tnhh|mtv|mot thanh vien|tap doan|chi nhanh|dich vu|thuong mai|tong hop|dau tu|san xuat|xuat nhap khau|viet nam|vietnam|vn|jsc|corp|corporation|co|ltd|limited|inc|group)\b/g;

export function orgKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(LEGAL_WORDS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sameOrg(a: string, b: string): boolean {
  const ka = orgKey(a);
  const kb = orgKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length >= 4 && ` ${long} `.includes(` ${short} `);
}

interface OrgRow {
  id: number;
  name: string;
  kind: string;
  website: string;
  note: string;
  tags: string[];
  by_ai: boolean;
}

async function findOrg(c: Db, name: string): Promise<OrgRow | null> {
  const exact = await c.query<OrgRow>('SELECT id, name, kind, website, note, tags, by_ai FROM mem_orgs WHERE lower(name) = lower($1)', [name]);
  if (exact.rows[0]) return exact.rows[0];
  // Vài trăm công ty: quét trong RAM rẻ hơn dựng chỉ mục mờ trong Postgres.
  const all = await c.query<OrgRow>('SELECT id, name, kind, website, note, tags, by_ai FROM mem_orgs ORDER BY id');
  return all.rows.find((r) => sameOrg(r.name, name)) ?? null;
}

async function upsertOrg(c: Db, o: OrgIn): Promise<number | null> {
  const name = s(o.name, 200);
  if (!name) return null;
  const row = await findOrg(c, name);
  if (!row) {
    const r = await c.query<{ id: number }>(
      'INSERT INTO mem_orgs (name, kind, website, note, tags, zone) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [name, s(o.kind, 20), s(o.website, 300), s(o.note, 4000), tagList(o.tags), o.zone ? 1 : 0],
    );
    return r.rows[0]!.id;
  }
  const human = !row.by_ai;
  // Giữ tên ngắn (tên thường gọi) làm tên hiển thị, tên dài ghi vào ghi chú.
  let display = row.name;
  let note = appendNote(row.note, s(o.note, 4000));
  if (name.toLowerCase() !== row.name.toLowerCase()) {
    const longer = name.length > row.name.length ? name : row.name;
    if (!human && name.length < row.name.length) display = name;
    note = appendNote(note, `Tên đầy đủ: ${longer}`);
  }
  await c.query(
    // zone: AI chỉ được bật vùng khi người chưa tự quyết (0), không bật lại vùng người đã bỏ.
    `UPDATE mem_orgs SET name = $2, kind = $3, website = $4, note = $5, tags = $6,
       zone = CASE WHEN $7 AND zone = 0 THEN 1 ELSE zone END, updated_at = now() WHERE id = $1`,
    [
      row.id,
      display,
      merge(row.kind, s(o.kind, 20), human),
      merge(row.website, s(o.website, 300), human),
      note,
      [...new Set([...row.tags, ...tagList(o.tags)])],
      !!o.zone,
    ],
  );
  return row.id;
}

/** Gộp các công ty đã lỡ tách đôi (ghi trước khi có orgKey, hoặc tên đổi sau). */
export async function dedupeOrgs(): Promise<number> {
  const c = await pool.connect();
  let merged = 0;
  try {
    await c.query('BEGIN');
    const all = (await c.query<OrgRow>('SELECT id, name, kind, website, note, tags, by_ai FROM mem_orgs ORDER BY length(name), id')).rows;
    const gone = new Set<number>();
    for (const keep of all) {
      if (gone.has(keep.id)) continue;
      for (const dup of all) {
        if (dup.id === keep.id || gone.has(dup.id) || !sameOrg(keep.name, dup.name)) continue;
        await c.query('UPDATE mem_people SET org_id = $1 WHERE org_id = $2', [keep.id, dup.id]);
        await c.query('UPDATE mem_events SET org_id = $1 WHERE org_id = $2', [keep.id, dup.id]);
        const note = appendNote(appendNote(keep.note, dup.note), `Tên đầy đủ: ${dup.name}`);
        await c.query(
          `UPDATE mem_orgs SET note = $2, kind = CASE WHEN kind = '' THEN $3 ELSE kind END,
             website = CASE WHEN website = '' THEN $4 ELSE website END, tags = $5, updated_at = now() WHERE id = $1`,
          [keep.id, note, dup.kind, dup.website, [...new Set([...keep.tags, ...dup.tags])]],
        );
        keep.note = note;
        await c.query('DELETE FROM mem_orgs WHERE id = $1', [dup.id]);
        gone.add(dup.id);
        merged++;
      }
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
  if (merged) scheduleMemoryExport();
  return merged;
}

interface PersonRow {
  id: number;
  name: string;
  title: string;
  org_id: number | null;
  email: string;
  phone: string;
  linkedin: string;
  zalo: string;
  relation: string;
  stage: string;
  note: string;
  tags: string[];
  by_ai: boolean;
}

/**
 * Tìm người theo thứ tự chắc chắn → kém chắc: email, LinkedIn, Zalo, SĐT, rồi tên
 * (tên trùng nhiều người thì chỉ nhận khi cùng công ty).
 */
async function findPerson(c: Db, p: { name?: string; email?: string; linkedin?: string; zalo?: string; phone?: string }, orgId: number | null): Promise<PersonRow | null> {
  const email = s(p.email, 200).toLowerCase();
  if (email) {
    const r = await c.query<PersonRow>('SELECT * FROM mem_people WHERE lower(email) = $1 LIMIT 1', [email]);
    if (r.rows[0]) return r.rows[0];
  }
  const slug = linkedinSlug(s(p.linkedin, 300));
  if (slug) {
    const r = await c.query<PersonRow>(`SELECT * FROM mem_people WHERE lower(linkedin) LIKE $1 LIMIT 1`, [`%/in/${slug}%`]);
    if (r.rows[0]) return r.rows[0];
  }
  const zalo = s(p.zalo, 60);
  if (zalo) {
    const r = await c.query<PersonRow>('SELECT * FROM mem_people WHERE zalo = $1 LIMIT 1', [zalo]);
    if (r.rows[0]) return r.rows[0];
  }
  const phone = digits(s(p.phone, 40));
  if (phone.length >= 9) {
    const r = await c.query<PersonRow>(
      `SELECT * FROM mem_people WHERE regexp_replace(regexp_replace(phone, '\\D', '', 'g'), '^84', '0') = $1 LIMIT 1`,
      [phone],
    );
    if (r.rows[0]) return r.rows[0];
  }
  const name = s(p.name, 200);
  if (!name) return null;
  const r = await c.query<PersonRow>('SELECT * FROM mem_people WHERE lower(name) = lower($1) ORDER BY id', [name]);
  if (r.rows.length === 1) {
    const only = r.rows[0]!;
    // Cùng tên nhưng khác công ty rõ ràng → hai người khác nhau.
    return orgId && only.org_id && only.org_id !== orgId ? null : only;
  }
  return r.rows.find((x) => orgId && x.org_id === orgId) ?? null;
}

async function upsertPerson(c: Db, p: PersonIn): Promise<number | null> {
  const name = s(p.name, 200);
  if (!name && !s(p.email) && !s(p.linkedin)) return null;
  const orgId = p.org ? await upsertOrg(c, { name: p.org }) : null;
  const row = await findPerson(c, p, orgId);
  const v = {
    title: s(p.title, 200),
    email: s(p.email, 200),
    phone: s(p.phone, 40),
    linkedin: s(p.linkedin, 300),
    zalo: s(p.zalo, 60),
    relation: s(p.relation, 20),
    stage: s(p.stage, 40),
  };
  if (!row) {
    const r = await c.query<{ id: number }>(
      `INSERT INTO mem_people (name, title, org_id, email, phone, linkedin, zalo, relation, stage, note, tags, pin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [name || v.email || v.linkedin, v.title, orgId, v.email, v.phone, v.linkedin, v.zalo, v.relation, v.stage, s(p.note, 4000), tagList(p.tags), p.verified ? 1 : 0],
    );
    return r.rows[0]!.id;
  }
  const human = !row.by_ai;
  await c.query(
    `UPDATE mem_people SET title = $2, org_id = $3, email = $4, phone = $5, linkedin = $6, zalo = $7,
       relation = $8, stage = $9, note = $10, tags = $11,
       pin = CASE WHEN $12 AND pin = 0 THEN 1 ELSE pin END, updated_at = now() WHERE id = $1`,
    [
      row.id,
      merge(row.title, v.title, human),
      human ? (row.org_id ?? orgId) : (orgId ?? row.org_id),
      merge(row.email, v.email, human),
      merge(row.phone, v.phone, human),
      merge(row.linkedin, v.linkedin, human),
      merge(row.zalo, v.zalo, human),
      merge(row.relation, v.relation, human),
      // Bước phễu chỉ đi tới: AI ghi lại bước mới nhất mỗi lần tiếp xúc.
      v.stage || row.stage,
      appendNote(row.note, s(p.note, 4000)),
      [...new Set([...row.tags, ...tagList(p.tags)])],
      !!p.verified,
    ],
  );
  return row.id;
}

/** Chuỗi tham chiếu người (tên / email / URL LinkedIn) → id; chưa có thì tạo. */
async function personRef(c: Db, ref: string, org?: string): Promise<number | null> {
  const r = s(ref, 300);
  if (!r) return null;
  const asPerson: PersonIn = r.includes('@') ? { name: '', email: r } : /linkedin\.com\/in\//i.test(r) ? { name: '', linkedin: r }
    : /^\+?[\d\s.]{9,15}$/.test(r) ? { name: r, phone: r } : { name: r };
  if (org) asPerson.org = org;
  const orgId = org ? await upsertOrg(c, { name: org }) : null;
  const found = await findPerson(c, asPerson, orgId);
  return found ? found.id : upsertPerson(c, asPerson);
}

export interface RememberResult {
  orgs: number;
  people: number;
  events: number;
  links: number;
  skipped: number;
}

/** Ghi một mẻ trong một transaction: hoặc vào hết, hoặc không vào gì. */
export async function remember(input: RememberIn): Promise<RememberResult> {
  const res: RememberResult = { orgs: 0, people: 0, events: 0, links: 0, skipped: 0 };
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    for (const o of input.orgs ?? []) (await upsertOrg(c, o)) ? res.orgs++ : res.skipped++;
    for (const p of input.people ?? []) (await upsertPerson(c, p)) ? res.people++ : res.skipped++;
    for (const e of input.events ?? []) {
      const title = s(e.title, 300);
      if (!title) {
        res.skipped++;
        continue;
      }
      const orgId = e.org ? await upsertOrg(c, { name: e.org }) : null;
      const personId = e.person ? await personRef(c, e.person, e.org) : null;
      const kind = (EVENT_KINDS as readonly string[]).includes(s(e.kind)) ? s(e.kind) : 'ghi_chu';
      const at = e.at && !Number.isNaN(Date.parse(e.at)) ? new Date(e.at).toISOString() : new Date().toISOString();
      const due = /^\d{4}-\d{2}-\d{2}$/.test(s(e.due)) ? s(e.due) : null;
      const status = kind === 'viec' ? (s(e.status) === 'done' ? 'done' : 'open') : '';
      const r = await c.query(
        `INSERT INTO mem_events (at, kind, person_id, org_id, title, body, status, due, ext_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (ext_key) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body,
           status = CASE WHEN mem_events.by_ai THEN EXCLUDED.status ELSE mem_events.status END
         WHERE mem_events.by_ai`,
        [at, kind, personId, orgId, title, s(e.body, 8000), status, due, s(e.key, 200) || null],
      );
      r.rowCount ? res.events++ : res.skipped++;
    }
    for (const l of input.links ?? []) {
      const a = await personRef(c, l.a);
      const b = await personRef(c, l.b);
      if (!a || !b || a === b) {
        res.skipped++;
        continue;
      }
      await c.query(
        `INSERT INTO mem_links (a_id, b_id, kind, note) VALUES ($1, $2, $3, $4)
         ON CONFLICT (a_id, b_id, kind) DO UPDATE SET note = EXCLUDED.note`,
        [a, b, s(l.kind, 40) || 'quen', s(l.note, 500)],
      );
      res.links++;
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
  if (res.orgs || res.people || res.events) await dedupeOrgs();
  scheduleMemoryExport();
  return res;
}

// ── Sửa tay từ tab Bộ nhớ ────────────────────────────────────────────────────

const PERSON_FIELDS = ['name', 'title', 'email', 'phone', 'linkedin', 'zalo', 'relation', 'stage', 'note'] as const;

export async function editPerson(id: number, patch: Record<string, unknown>): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const f of PERSON_FIELDS) {
    if (typeof patch[f] !== 'string') continue;
    params.push(s(patch[f], f === 'note' ? 4000 : 300));
    sets.push(`${f} = $${params.length}`);
  }
  if (typeof patch.org === 'string') {
    const name = s(patch.org, 200);
    let orgId: number | null = null;
    if (name) {
      const c = await pool.connect();
      try {
        orgId = await upsertOrg(c, { name });
      } finally {
        c.release();
      }
    }
    params.push(orgId);
    sets.push(`org_id = $${params.length}`);
  }
  if (Array.isArray(patch.tags)) {
    params.push(tagList(patch.tags));
    sets.push(`tags = $${params.length}`);
  }
  // Đưa lên / bỏ khỏi tab chỉ là chọn hiển thị, không tính là sửa nội dung.
  if (sets.length) sets.push('by_ai = false');
  if (patch.pin === 1 || patch.pin === 0 || patch.pin === -1) {
    params.push(patch.pin);
    sets.push(`pin = $${params.length}`);
  }
  if (!sets.length) return false;
  const r = await pool.query(`UPDATE mem_people SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
  scheduleMemoryExport();
  return (r.rowCount ?? 0) > 0;
}

export async function editOrg(id: number, patch: Record<string, unknown>): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const f of ['name', 'kind', 'website', 'note'] as const) {
    if (typeof patch[f] !== 'string') continue;
    params.push(s(patch[f], f === 'note' ? 4000 : 300));
    sets.push(`${f} = $${params.length}`);
  }
  if (sets.length) sets.push('by_ai = false');
  if (patch.zone === 1 || patch.zone === 0 || patch.zone === -1) {
    params.push(patch.zone);
    sets.push(`zone = $${params.length}`);
  }
  if (!sets.length) return false;
  const r = await pool.query(`UPDATE mem_orgs SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
  scheduleMemoryExport();
  return (r.rowCount ?? 0) > 0;
}

export async function editEvent(id: number, patch: Record<string, unknown>): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const f of ['title', 'body', 'status'] as const) {
    if (typeof patch[f] !== 'string') continue;
    params.push(s(patch[f], f === 'body' ? 8000 : 300));
    sets.push(`${f} = $${params.length}`);
  }
  if (!sets.length) return false;
  const r = await pool.query(`UPDATE mem_events SET ${sets.join(', ')}, by_ai = false WHERE id = $1`, params);
  scheduleMemoryExport();
  return (r.rowCount ?? 0) > 0;
}

export async function deleteRow(table: 'person' | 'org' | 'event', id: number): Promise<boolean> {
  const t = { person: 'mem_people', org: 'mem_orgs', event: 'mem_events' }[table];
  const r = await pool.query(`DELETE FROM ${t} WHERE id = $1`, [id]);
  scheduleMemoryExport();
  return (r.rowCount ?? 0) > 0;
}

// ── Đọc ──────────────────────────────────────────────────────────────────────

/**
 * Tab Bộ nhớ chỉ hiện người ĐÃ CÓ QUAN HỆ THẬT; người mới được gửi lời mời
 * LinkedIn / một email chưa ai trả lời vẫn được lưu nhưng nằm ở Hộp chờ.
 * Có quan hệ = người đưa lên tay (pin 1), hoặc chưa bị bỏ (pin -1) và: là khách /
 * đối tác / nội bộ, đã được sửa tay, phễu đã qua bước chạm đầu, hoặc đã gặp / gọi.
 */
const COLD_STAGES = `('', 'new', 'contacted', 'tiep_can')`;
const VERIFIED = `(p.pin = 1 OR (p.pin = 0 AND (
  p.relation IN ('khach', 'doi_tac', 'noi_bo') OR NOT p.by_ai OR p.stage NOT IN ${COLD_STAGES}
  OR EXISTS (SELECT 1 FROM mem_events v WHERE v.person_id = p.id AND v.kind IN ('gap', 'goi')))))`;
/** Vì sao người còn ở Hộp chờ — để gom nhóm. */
const WHY = `CASE WHEN p.pin = -1 THEN 'bo'
  WHEN EXISTS (SELECT 1 FROM mem_events v WHERE v.person_id = p.id AND v.kind = 'zalo') THEN 'zalo'
  WHEN EXISTS (SELECT 1 FROM mem_events v WHERE v.person_id = p.id AND v.kind = 'email') THEN 'email'
  WHEN EXISTS (SELECT 1 FROM mem_events v WHERE v.person_id = p.id AND v.kind = 'linkedin') THEN 'linkedin'
  ELSE 'khac' END`;
/**
 * Vùng khách lớn = công ty người đặt tay (zone 1), hoặc tự xét: không phải nội bộ
 * và đã có người quan hệ thật ở đó, hoặc đang phủ từ 4 người trở lên.
 */
const ZONE = `(o.zone = 1 OR (o.zone = 0 AND o.kind NOT IN ('noi_bo')
  AND NOT EXISTS (SELECT 1 FROM mem_people p WHERE p.org_id = o.id AND p.relation = 'noi_bo')
  AND ((SELECT count(*) FROM mem_people p WHERE p.org_id = o.id) >= 4
    OR EXISTS (SELECT 1 FROM mem_people p WHERE p.org_id = o.id AND ${VERIFIED}))))`;

/** Bậc phễu để so "đã đi xa nhất tới đâu" trong một công ty. */
const STAGE_RANK: Record<string, number> = {
  new: 1, contacted: 1, tiep_can: 1,
  qualified: 2, quan_tam: 2,
  nhan_bai_toan: 3, de_xuat: 3,
  bao_gia: 4, dam_phan: 4,
  won: 5, chot: 5,
};
export const stageRank = (stage: string) => STAGE_RANK[stage] ?? (stage ? 1 : 0);

export interface PersonView {
  id: number;
  name: string;
  title: string;
  orgId: number | null;
  org: string;
  email: string;
  phone: string;
  linkedin: string;
  zalo: string;
  relation: string;
  stage: string;
  note: string;
  tags: string[];
  byAi: boolean;
  pin: number;
  verified: boolean;
  why: string;
  updatedAt: string;
  lastAt: string | null;
  lastTitle: string;
  touches: number;
  openTasks: number;
}

export interface EventView {
  id: number;
  at: string;
  kind: string;
  personId: number | null;
  person: string;
  orgId: number | null;
  org: string;
  title: string;
  body: string;
  status: string;
  due: string | null;
  byAi: boolean;
}

/** Việc của Trí. Follow-up nhập từ CRM TryOh là của cả đội (CRM không ghi ai phụ trách) — giữ dữ liệu, không coi là việc. */
const MY_TASK = `coalesce(e.ext_key, '') NOT LIKE 'tryoh:followup:%'`;

const PERSON_SELECT = `
  SELECT p.*, o.name AS org_name, ${VERIFIED} AS verified, ${WHY} AS why,
    (SELECT max(at) FROM mem_events e WHERE e.person_id = p.id AND e.kind <> 'viec') AS last_at,
    (SELECT title FROM mem_events e WHERE e.person_id = p.id AND e.kind <> 'viec' ORDER BY at DESC LIMIT 1) AS last_title,
    (SELECT count(*) FROM mem_events e WHERE e.person_id = p.id AND e.kind <> 'viec') AS touches,
    (SELECT count(*) FROM mem_events e WHERE e.person_id = p.id AND e.kind = 'viec' AND e.status = 'open' AND ${MY_TASK}) AS open_tasks
  FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id`;

function toPerson(r: Record<string, any>): PersonView {
  return {
    id: r.id,
    name: r.name,
    title: r.title,
    orgId: r.org_id,
    org: r.org_name ?? '',
    email: r.email,
    phone: r.phone,
    linkedin: r.linkedin,
    zalo: r.zalo,
    relation: r.relation,
    stage: r.stage,
    note: r.note,
    tags: r.tags,
    byAi: r.by_ai,
    pin: r.pin,
    verified: r.verified,
    why: r.verified ? '' : r.why,
    updatedAt: r.updated_at,
    lastAt: r.last_at,
    lastTitle: r.last_title ?? '',
    touches: Number(r.touches),
    openTasks: Number(r.open_tasks),
  };
}

const EVENT_SELECT = `
  SELECT e.*, p.name AS person_name, o.name AS org_name
  FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id LEFT JOIN mem_orgs o ON o.id = e.org_id`;

function toEvent(r: Record<string, any>): EventView {
  return {
    id: r.id,
    at: r.at,
    kind: r.kind,
    personId: r.person_id,
    person: r.person_name ?? '',
    orgId: r.org_id,
    org: r.org_name ?? '',
    title: r.title,
    body: r.body,
    status: r.status,
    due: r.due,
    byAi: r.by_ai,
  };
}

const like = (t: string) => `%${t.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;

/**
 * Sự kiện / việc của bộ nhớ chính: gắn với người có quan hệ, hoặc chỉ gắn công ty
 * mà ở đó đã có người quan hệ, hoặc không gắn ai. Follow-up người còn ở Hộp chờ
 * chỉ hiện trong vùng của công ty đó.
 */
const VISIBLE_EVENT = `(CASE WHEN e.person_id IS NOT NULL
  THEN EXISTS (SELECT 1 FROM mem_people p WHERE p.id = e.person_id AND ${VERIFIED})
  ELSE e.org_id IS NULL OR EXISTS (SELECT 1 FROM mem_people p WHERE p.org_id = e.org_id AND ${VERIFIED}) END)`;

const WEEKS = 8;

export interface ZoneView {
  id: number;
  name: string;
  kind: string;
  pinned: boolean;
  people: { id: number; name: string; title: string; verified: boolean }[];
  verified: number;
  pending: number;
  stage: string;
  stageRank: number;
  lastAt: string | null;
  lastTitle: string;
  openTasks: number;
  /** Số lần tiếp xúc mỗi tuần, tuần cũ nhất trước, tuần này cuối. */
  weeks: number[];
}

/** Thẻ vùng cho các công ty truyền vào (hoặc mọi vùng khi không truyền). */
async function zoneViews(ids?: number[]): Promise<ZoneView[]> {
  const orgs = await q<{ id: number; name: string; kind: string; zone: number }>(
    `SELECT o.id, o.name, o.kind, o.zone FROM mem_orgs o WHERE ${ids ? 'o.id = ANY($1)' : ZONE}`,
    ids ? [ids] : [],
  );
  if (!orgs.length) return [];
  const orgIds = orgs.map((o) => o.id);
  const people = (await q(`${PERSON_SELECT} WHERE p.org_id = ANY($1)`, [orgIds])).map(toPerson);
  const touches = await q<{ org: number; wk: number; n: number }>(
    `SELECT coalesce(e.org_id, p.org_id) AS org, greatest(0, floor(extract(epoch FROM now() - e.at) / 604800))::int AS wk, count(*)::int AS n
     FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
     WHERE e.kind <> 'viec' AND e.at > now() - interval '${WEEKS} weeks' AND coalesce(e.org_id, p.org_id) = ANY($1)
     GROUP BY 1, 2`,
    [orgIds],
  );
  const last = await q<{ org: number; at: string; title: string; open: number }>(
    `SELECT o.id AS org,
       (SELECT e.at FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
         WHERE e.kind <> 'viec' AND (e.org_id = o.id OR p.org_id = o.id) ORDER BY e.at DESC LIMIT 1) AS at,
       (SELECT e.title FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
         WHERE e.kind <> 'viec' AND (e.org_id = o.id OR p.org_id = o.id) ORDER BY e.at DESC LIMIT 1) AS title,
       (SELECT count(*)::int FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
         WHERE e.kind = 'viec' AND e.status = 'open' AND (e.org_id = o.id OR (p.org_id = o.id AND ${VERIFIED}))) AS open
     FROM mem_orgs o WHERE o.id = ANY($1)`,
    [orgIds],
  );
  return orgs
    .map((o) => {
      const ps = people.filter((p) => p.orgId === o.id).sort((a, b) => Number(b.verified) - Number(a.verified) || stageRank(b.stage) - stageRank(a.stage));
      const best = ps.reduce((m, p) => (stageRank(p.stage) > stageRank(m) ? p.stage : m), '');
      const weeks = Array.from({ length: WEEKS }, () => 0);
      for (const t of touches) if (t.org === o.id && t.wk < WEEKS) weeks[WEEKS - 1 - t.wk] = t.n;
      const l = last.find((x) => x.org === o.id);
      return {
        id: o.id,
        name: o.name,
        kind: o.kind,
        pinned: o.zone === 1,
        people: ps.map((p) => ({ id: p.id, name: p.name, title: p.title, verified: p.verified })),
        verified: ps.filter((p) => p.verified).length,
        pending: ps.filter((p) => !p.verified).length,
        stage: best,
        stageRank: stageRank(best),
        lastAt: l?.at ?? null,
        lastTitle: l?.title ?? '',
        openTasks: l?.open ?? 0,
        weeks,
      };
    })
    .sort((a, b) => b.verified - a.verified || b.stageRank - a.stageRank || String(b.lastAt).localeCompare(String(a.lastAt)));
}

/**
 * Trang tổng của tab Bộ nhớ. Không tìm: vùng khách lớn, người có quan hệ, việc mở,
 * dòng thời gian của bộ nhớ chính, và Hộp chờ. Có tìm: tìm khắp, kể cả Hộp chờ.
 */
export async function memoryOverview(search: string) {
  const term = search.trim();
  const params: unknown[] = term ? [like(term)] : [];

  const personWhere = term
    ? `WHERE (p.name ILIKE $1 OR p.title ILIKE $1 OR p.email ILIKE $1 OR p.phone ILIKE $1 OR p.linkedin ILIKE $1
      OR p.note ILIKE $1 OR o.name ILIKE $1 OR array_to_string(p.tags, ' ') ILIKE $1
      OR EXISTS (SELECT 1 FROM mem_events e WHERE e.person_id = p.id AND (e.title ILIKE $1 OR e.body ILIKE $1)))`
    : `WHERE ${VERIFIED}`;
  const people = (await q(`${PERSON_SELECT} ${personWhere} ORDER BY last_at DESC NULLS LAST, p.updated_at DESC LIMIT 300`, params)).map(toPerson);

  const pending = term
    ? []
    : (await q(`${PERSON_SELECT} WHERE NOT ${VERIFIED} ORDER BY last_at DESC NULLS LAST, p.id DESC`)).map(toPerson);

  const orgs = term
    ? await q<{ id: number; name: string; kind: string; people: number }>(
        `SELECT o.id, o.name, o.kind, (SELECT count(*)::int FROM mem_people p WHERE p.org_id = o.id) AS people
         FROM mem_orgs o WHERE o.name ILIKE $1 OR o.note ILIKE $1 OR o.website ILIKE $1 ORDER BY o.name LIMIT 100`,
        params,
      )
    : [];
  const zones = term ? await zoneViews(orgs.map((o) => o.id).filter(Boolean)) : await zoneViews();

  const events = (
    await q(
      `${EVENT_SELECT} WHERE ${term ? '(e.title ILIKE $1 OR e.body ILIKE $1 OR p.name ILIKE $1 OR o.name ILIKE $1)' : VISIBLE_EVENT}
       AND e.kind <> 'viec' ORDER BY e.at DESC LIMIT 100`,
      params,
    )
  ).map(toEvent);
  const tasks = (
    await q(`${EVENT_SELECT} WHERE e.kind = 'viec' AND e.status = 'open' AND ${MY_TASK} AND ${VISIBLE_EVENT} ORDER BY e.due NULLS LAST, e.at LIMIT 100`)
  ).map(toEvent);

  const counts = await q1<{ people: number; pending: number; zones: number; tasks: number; pending_tasks: number; events: number }>(
    `SELECT (SELECT count(*)::int FROM mem_people p WHERE ${VERIFIED}) AS people,
            (SELECT count(*)::int FROM mem_people p WHERE NOT ${VERIFIED}) AS pending,
            (SELECT count(*)::int FROM mem_orgs o WHERE ${ZONE}) AS zones,
            (SELECT count(*)::int FROM mem_events e WHERE e.kind = 'viec' AND e.status = 'open' AND ${MY_TASK} AND ${VISIBLE_EVENT}) AS tasks,
            (SELECT count(*)::int FROM mem_events e WHERE e.kind = 'viec' AND e.status = 'open' AND ${MY_TASK} AND NOT ${VISIBLE_EVENT}) AS pending_tasks,
            (SELECT count(*)::int FROM mem_events) AS events`,
  );
  return {
    people,
    pending,
    orgs,
    zones,
    events,
    tasks,
    counts,
    exportDir: config.memoryMdDir,
  };
}

export async function personDetail(id: number) {
  const row = await q1(`${PERSON_SELECT} WHERE p.id = $1`, [id]);
  if (!row) return null;
  const events = (await q(`${EVENT_SELECT} WHERE e.person_id = $1 ORDER BY e.at DESC LIMIT 300`, [id])).map(toEvent);
  const links = await q<{ id: number; kind: string; note: string; other_id: number; other: string; dir: string }>(
    `SELECT l.id, l.kind, l.note, p.id AS other_id, p.name AS other, 'ra' AS dir FROM mem_links l JOIN mem_people p ON p.id = l.b_id WHERE l.a_id = $1
     UNION ALL
     SELECT l.id, l.kind, l.note, p.id, p.name, 'vao' FROM mem_links l JOIN mem_people p ON p.id = l.a_id WHERE l.b_id = $1`,
    [id],
  );
  const colleagues = row.org_id
    ? await q<{ id: number; name: string; title: string; verified: boolean }>(
        `SELECT p.id, p.name, p.title, ${VERIFIED} AS verified FROM mem_people p WHERE p.org_id = $1 AND p.id <> $2 ORDER BY verified DESC, p.name`,
        [row.org_id, id],
      )
    : [];
  return { person: toPerson(row), events, links, colleagues };
}

export async function orgDetail(id: number) {
  const org = await q1(`SELECT o.*, ${ZONE} AS is_zone FROM mem_orgs o WHERE o.id = $1`, [id]);
  if (!org) return null;
  const people = (await q(`${PERSON_SELECT} WHERE p.org_id = $1 ORDER BY p.name`, [id])).map(toPerson);
  const events = (
    await q(`${EVENT_SELECT} WHERE e.org_id = $1 OR e.person_id IN (SELECT id FROM mem_people WHERE org_id = $1) ORDER BY e.at DESC LIMIT 300`, [id])
  ).map(toEvent);
  const [zone] = await zoneViews([id]);
  return {
    org: { id: org.id, name: org.name, kind: org.kind, website: org.website, note: org.note, tags: org.tags, byAi: org.by_ai, zone: org.zone, isZone: org.is_zone },
    zone,
    people,
    events,
  };
}

// ── Bộ nhớ của Claude Code (file markdown) ───────────────────────────────────

export interface ClaudeMemoryFile {
  project: string;
  file: string;
  name: string;
  description: string;
  type: string;
  body: string;
  modifiedAt: string;
}

function frontmatter(text: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) {
    const kv = /^\s*([a-zA-Z_]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]!] = kv[2]!.replace(/^["']|["']$/g, '');
  }
  return { meta, body: m[2]!.trim() };
}

const labels = new Map<string, string>();

/**
 * Tên dự án dễ đọc. Tên thư mục Claude Code là đường dẫn đã thay mọi ký tự lạ
 * bằng "-" (mất dấu tiếng Việt), nên lấy đường dẫn thật từ dòng "cwd" trong một
 * file phiên .jsonl cùng thư mục; không có thì đành dùng tên thư mục.
 */
async function projectLabel(root: string, dir: string): Promise<string> {
  const cached = labels.get(dir);
  if (cached) return cached;
  let label = dir.replace(/^-Users-[^-]+-/, '').replace(/-/g, ' ').trim() || dir;
  try {
    const session = (await readdir(join(root, dir))).find((f) => f.endsWith('.jsonl'));
    if (session) {
      const head = (await readFile(join(root, dir, session), 'utf8')).slice(0, 200_000);
      const cwd = /"cwd":"([^"]+)"/.exec(head)?.[1];
      if (cwd) label = cwd.split('/').filter(Boolean).pop() ?? label;
    }
  } catch {
    // giữ tên thư mục
  }
  labels.set(dir, label);
  return label;
}

/** Mọi file bộ nhớ Claude Code đang giữ, mọi dự án — đọc thẳng từ đĩa mỗi lần. */
export async function claudeMemory(): Promise<{ dir: string; files: ClaudeMemoryFile[] }> {
  const root = config.claudeProjectsDir;
  const out: ClaudeMemoryFile[] = [];
  let projects: string[] = [];
  try {
    projects = await readdir(root);
  } catch {
    return { dir: root, files: [] };
  }
  for (const p of projects) {
    const dir = join(root, p, 'memory');
    let files: string[];
    try {
      files = (await readdir(dir)).filter((f) => f.endsWith('.md') && f !== 'MEMORY.md');
    } catch {
      continue;
    }
    for (const f of files) {
      const full = join(dir, f);
      const [text, st] = await Promise.all([readFile(full, 'utf8'), stat(full)]);
      const { meta, body } = frontmatter(text);
      out.push({
        project: await projectLabel(root, p),
        file: f,
        name: meta.name || f.replace(/\.md$/, ''),
        description: meta.description ?? '',
        type: meta.type ?? '',
        body,
        modifiedAt: st.mtime.toISOString(),
      });
    }
  }
  out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return { dir: root, files: out };
}

// ── Nạp từ dữ liệu sẵn có trong app ──────────────────────────────────────────

const SIDE_TO_RELATION: Record<string, string> = { khach: 'khach', doi_tac: 'doi_tac', noi_bo: 'noi_bo' };

/**
 * Chạy lại bao nhiêu lần cũng được: người khớp theo Zalo uid / tên, sự kiện có
 * ext_key nên không nhân đôi.
 */
export async function importFromApp(): Promise<RememberResult> {
  const people: PersonIn[] = [];
  const events: EventIn[] = [];

  // Người trong nhóm dự án: có bên, vai trò, công ty do AI đọc từ chat hoặc người ghi tay.
  const members = await q<{ uid: string; name: string; zalo_name: string; side: string; role: string; org: string; phone: string; email: string; note: string; project: string }>(
    `SELECT m.uid, m.name, m.zalo_name, m.side, m.role, m.org, m.phone, m.email, m.note, p.name AS project
     FROM project_members m JOIN projects p ON p.group_id = m.group_id WHERE p.enabled`,
  );
  for (const m of members) {
    const name = m.name || m.zalo_name;
    if (!name) continue;
    people.push({
      name,
      title: m.role,
      org: m.org || undefined,
      phone: m.phone,
      email: m.email,
      zalo: m.uid.startsWith('ten:') ? '' : m.uid,
      relation: SIDE_TO_RELATION[m.side] ?? '',
      note: m.note,
      tags: [`dự án: ${m.project}`],
    });
  }

  // Người đã nói chuyện 1-1 trên Zalo (không nạp cả nghìn bạn bè chưa từng nhắn).
  const chats = await q<{ uid: string; name: string; phone: string; n: number; first_at: string; last_at: string; account: string }>(
    `SELECT t.thread_id AS uid, coalesce(nullif(c.name, ''), nullif(c.zalo_name, ''), t.name) AS name, coalesce(c.phone, '') AS phone,
            count(m.id) AS n, min(m.at) AS first_at, max(m.at) AS last_at, a.label AS account
     FROM threads t
     JOIN accounts a ON a.id = t.account_id
     LEFT JOIN contacts c ON c.account_id = t.account_id AND c.uid = t.thread_id
     JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.thread_id
     WHERE t.thread_type = 'user'
     GROUP BY t.account_id, t.thread_id, c.name, c.zalo_name, t.name, c.phone, a.label`,
  );
  for (const ch of chats) {
    if (!ch.name) continue;
    people.push({ name: ch.name, zalo: ch.uid, phone: ch.phone });
    events.push({
      person: ch.name,
      kind: 'zalo',
      title: `Chat Zalo 1-1 (${ch.n} tin, qua nick ${ch.account})`,
      at: ch.last_at,
      key: `zalo:${ch.account}:${ch.uid}`,
    });
  }

  // Công ty đã liên hệ bên Săn khách.
  const orgs: OrgIn[] = [];
  for (const l of buildLeads()) {
    if (l.decision?.status !== 'done') continue;
    orgs.push({ name: l.name, kind: l.type === 'chưa rõ' ? '' : l.type, tags: l.vertical ? [l.vertical] : [] });
    events.push({
      org: l.name,
      kind: 'ghi_chu',
      title: 'Đánh dấu "đã liên hệ" trong Săn khách',
      body: l.reasons.join('\n'),
      at: l.decision.at,
      key: `hunt:${l.key}`,
    });
  }

  return remember({ orgs, people, events });
}

// ── In ra markdown (Obsidian) ────────────────────────────────────────────────

let exportTimer: NodeJS.Timeout | null = null;

export function scheduleMemoryExport(): void {
  if (!config.memoryMdDir) return;
  if (exportTimer) clearTimeout(exportTimer);
  exportTimer = setTimeout(() => {
    exportTimer = null;
    import('./memory-export.ts')
      .then((m) => m.exportMemory())
      .catch((err) => console.error('[bộ nhớ] in markdown:', err instanceof Error ? err.message : err));
  }, 4000);
}
