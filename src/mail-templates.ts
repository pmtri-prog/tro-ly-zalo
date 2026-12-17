import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { remember } from './memory.ts';
import { fileName } from './project-export.ts';

/**
 * Thư mẫu: những email Trí hay gửi lại (giới thiệu TryOh, xin gặp, follow-up,
 * gửi báo giá, cảm ơn…). Nằm ở tab Mail, cạnh chỗ viết thư — chọn mẫu là điền sẵn
 * tiêu đề + nội dung, {ten} / {cong_ty} / {chuc_danh} tự thay theo người nhận
 * trong Bộ nhớ chung.
 *
 * Còn "đã gửi gì cho ai" thì không nằm ở đây mà ở Bộ nhớ chung: mỗi thư gửi từ app
 * thành một sự kiện email trên dòng thời gian của người nhận (logSent).
 *
 * Bảng tự tạo khi gọi lần đầu (không đụng db.ts). Claude ghi mẫu qua
 * POST /api/mail-templates (scripts/nho.sh --luu-mau).
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mail_templates (
  id            serial PRIMARY KEY,
  key           text UNIQUE NOT NULL,
  name          text NOT NULL,
  grp           text NOT NULL DEFAULT 'khac',   -- gioi_thieu | hen_gap | follow_up | bao_gia | cam_on | noi_bo | khac
  subject       text NOT NULL DEFAULT '',
  body          text NOT NULL,
  note          text NOT NULL DEFAULT '',       -- dùng khi nào, cần đính kèm gì
  uses          int NOT NULL DEFAULT 0,
  last_used_at  timestamptz,
  by_ai         boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
`;

export const GROUPS: { key: string; label: string }[] = [
  { key: 'gioi_thieu', label: 'Giới thiệu TryOh' },
  { key: 'hen_gap', label: 'Xin gặp / hẹn lịch' },
  { key: 'follow_up', label: 'Nhắc lại / follow-up' },
  { key: 'bao_gia', label: 'Báo giá, proposal, hợp đồng' },
  { key: 'cam_on', label: 'Cảm ơn, sau buổi gặp' },
  { key: 'noi_bo', label: 'Nội bộ, đối tác' },
  { key: 'khac', label: 'Khác' },
];
const GROUP_KEYS = new Set(GROUPS.map((g) => g.key));

export interface MailTemplate {
  id: number;
  key: string;
  name: string;
  grp: string;
  subject: string;
  body: string;
  note: string;
  uses: number;
  lastUsedAt: string | null;
  byAi: boolean;
  updatedAt: string;
}

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= pool.query(SCHEMA).then(() => undefined);
  return ready;
}

const s = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const row = (r: Record<string, any>): MailTemplate => ({
  id: r.id,
  key: r.key,
  name: r.name,
  grp: r.grp,
  subject: r.subject,
  body: r.body,
  note: r.note,
  uses: r.uses,
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
  byAi: r.by_ai,
  updatedAt: new Date(r.updated_at).toISOString(),
});
const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'mau';

export async function listTemplates(search = ''): Promise<{ templates: MailTemplate[]; groups: typeof GROUPS }> {
  await ensure();
  const like = `%${search.trim().toLowerCase()}%`;
  const rows = await q<Record<string, any>>(
    `SELECT * FROM mail_templates
      WHERE $1 = '%%' OR lower(name || ' ' || subject || ' ' || body || ' ' || note) LIKE $1
      ORDER BY uses DESC, updated_at DESC`,
    [like],
  );
  return { templates: rows.map(row), groups: GROUPS };
}

/** Thêm hoặc sửa theo key (hoặc id). Thiếu key thì lấy từ tên. */
export async function saveTemplate(b: Record<string, unknown>): Promise<MailTemplate> {
  await ensure();
  const name = s(b.name, 120);
  const body = s(b.body, 20_000);
  const id = Number(b.id) || 0;
  if (!id && (!name || !body)) throw new Error('cần tên mẫu và nội dung');
  const grp = GROUP_KEYS.has(s(b.grp, 20)) ? s(b.grp, 20) : '';
  if (id) {
    const r = await q1<Record<string, any>>(
      `UPDATE mail_templates SET
         name = COALESCE(NULLIF($2, ''), name), grp = COALESCE(NULLIF($3, ''), grp),
         subject = COALESCE($4, subject), body = COALESCE(NULLIF($5, ''), body), note = COALESCE($6, note),
         by_ai = false, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, name, grp, typeof b.subject === 'string' ? s(b.subject, 300) : null, body, typeof b.note === 'string' ? s(b.note, 1000) : null],
    );
    if (!r) throw new Error('không có mẫu này');
    scheduleTemplateExport();
    return row(r);
  }
  const key = s(b.key, 80) || slug(name);
  const byAi = b.byAi === true;
  // Mẫu Trí đã sửa tay (by_ai=false) thì Claude ghi lại không đè.
  const r = await q1<Record<string, any>>(
    `INSERT INTO mail_templates (key, name, grp, subject, body, note, by_ai)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, grp = EXCLUDED.grp, subject = EXCLUDED.subject,
       body = EXCLUDED.body, note = EXCLUDED.note, by_ai = EXCLUDED.by_ai, updated_at = now()
       WHERE mail_templates.by_ai OR NOT EXCLUDED.by_ai
     RETURNING *`,
    [key, name, grp || 'khac', s(b.subject, 300), body, s(b.note, 1000), byAi],
  );
  const out = r ?? (await q1<Record<string, any>>('SELECT * FROM mail_templates WHERE key = $1', [key]));
  scheduleTemplateExport();
  return row(out!);
}

export async function deleteTemplate(id: number): Promise<boolean> {
  await ensure();
  const r = await pool.query('DELETE FROM mail_templates WHERE id = $1', [id]);
  scheduleTemplateExport();
  return (r.rowCount ?? 0) > 0;
}

/** Điền {ten} / {cong_ty} / {chuc_danh} theo người nhận đầu tiên có trong Bộ nhớ chung. */
export async function fillTemplate(id: number, to: string): Promise<{ subject: string; body: string; who: string | null }> {
  await ensure();
  const t = await q1<Record<string, any>>('SELECT * FROM mail_templates WHERE id = $1', [id]);
  if (!t) throw new Error('không có mẫu này');
  const email = /[^\s<>,;]+@[^\s<>,;]+/.exec(to)?.[0]?.toLowerCase() ?? '';
  const p = email
    ? await q1<{ name: string; title: string; org: string | null }>(
        `SELECT p.name, p.title, o.name AS org FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id
          WHERE lower(p.email) = $1 LIMIT 1`,
        [email],
      )
    : null;
  // Gọi theo tên (chữ cuối của họ tên Việt); không biết thì để nguyên chỗ trống cho Trí điền.
  const vars: Record<string, string> = p
    ? { ten: p.name.trim().split(/\s+/).pop() ?? p.name, ho_ten: p.name, cong_ty: p.org ?? '', chuc_danh: p.title }
    : {};
  const sub = (x: string) => x.replace(/\{(ten|ho_ten|cong_ty|chuc_danh)\}/g, (m, k: string) => vars[k] || m);
  return { subject: sub(t.subject), body: sub(t.body), who: p?.name ?? null };
}

/**
 * Sau khi gửi từ app: đếm lượt dùng mẫu và ghi vào Bộ nhớ chung một sự kiện email
 * cho từng người nhận — để sau này tra "đã gửi gì cho ai" ngay trên hồ sơ người đó.
 */
export async function logSent(input: { to: string; subject: string; body: string; templateId?: number; threadId?: string }): Promise<void> {
  let tplName = '';
  if (input.templateId) {
    await ensure();
    const t = await q1<{ name: string }>(
      'UPDATE mail_templates SET uses = uses + 1, last_used_at = now() WHERE id = $1 RETURNING name',
      [input.templateId],
    );
    tplName = t?.name ?? '';
    scheduleTemplateExport();
  }
  const emails = [...new Set((input.to.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) ?? []).map((e) => e.toLowerCase()))].slice(0, 10);
  const at = new Date().toISOString();
  const snippet = input.body.replace(/\s+/g, ' ').trim().slice(0, 240);
  await remember({
    events: emails.map((e) => ({
      person: e,
      kind: 'email',
      title: `Gửi: ${input.subject || '(trả lời)'}`,
      body: (tplName ? `Theo mẫu "${tplName}". ` : '') + snippet,
      at,
      key: `mail:sent:${input.threadId ?? ''}:${e}:${at}`,
    })),
  });
}

// ── In ra Obsidian: <Bộ nhớ chung>/Thư mẫu/<tên>.md ─────────────────────────

let exportTimer: NodeJS.Timeout | null = null;
function scheduleTemplateExport(): void {
  if (!config.memoryMdDir) return;
  if (exportTimer) clearTimeout(exportTimer);
  exportTimer = setTimeout(() => {
    exportTimer = null;
    exportTemplates().catch((err) => console.error('[thu-mau] in ra md lỗi:', err));
  }, 3000);
}

async function exportTemplates(): Promise<void> {
  if (!config.memoryMdDir) return;
  const dir = join(config.memoryMdDir, 'Thư mẫu');
  const { templates } = await listTemplates();
  const label = Object.fromEntries(GROUPS.map((g) => [g.key, g.label]));
  const files = new Map<string, string>();
  for (const t of templates) {
    files.set(
      fileName(t.name),
      [
        `# ${t.name}`,
        '',
        `Nhóm: ${label[t.grp] ?? t.grp} · đã dùng ${t.uses} lần` + (t.note ? `\n\n> ${t.note}` : ''),
        '',
        `**Tiêu đề:** ${t.subject}`,
        '',
        t.body,
        '',
      ].join('\n'),
    );
  }
  await mkdir(dir, { recursive: true });
  for (const [name, text] of files) {
    const p = join(dir, `${name}.md`);
    await writeFile(`${p}.tmp`, text, 'utf8');
    await rename(`${p}.tmp`, p);
  }
  for (const f of await readdir(dir)) if (f.endsWith('.md') && !files.has(f.slice(0, -3))) await unlink(join(dir, f));
}
