import type pg from 'pg';
import { pool, q, q1 } from './db.ts';
import { listAccounts } from './manager.ts';

/**
 * Danh bạ và nhật ký của dự án.
 *
 * Danh bạ ghép ba nguồn, mỗi nguồn một việc:
 *   - Zalo: ai đang ở trong nhóm, tên, ảnh, ai là trưởng/phó nhóm (syncFromZalo).
 *   - Tin nhắn: ai nói nhiều, nói lần cuối khi nào (syncFromMessages).
 *   - AI + người: vai trò, công ty, bên nào, SĐT/email được viết ra trong chat.
 * SĐT Zalo (nếu người đó cho xem) và "đã là bạn Zalo của sale nào" thì tra lúc đọc
 * từ bảng contacts — để biết nên nhờ sale nào nhắn riêng khi cần liên lạc.
 *
 * Người được nhắc trong chat mà không ở trong nhóm ("anh Tuấn bên kho 0903…") vẫn
 * được ghi, với uid giả dạng 'ten:<tên>'.
 */

export type Side = 'noi_bo' | 'khach' | 'doi_tac' | '';

export type ProjectMember = {
  groupId: string;
  projectName: string;
  uid: string;
  name: string;
  zaloName: string;
  avatar: string;
  side: Side;
  role: string;
  org: string;
  /** SĐT ghi tay / AI đọc từ chat. */
  phone: string;
  /** SĐT trên hồ sơ Zalo, nếu người đó cho xem. */
  zaloPhone: string;
  email: string;
  note: string;
  inGroup: boolean;
  isAdmin: boolean;
  /** Là một tài khoản sale của công ty. */
  isStaff: boolean;
  locked: boolean;
  msgCount: number;
  lastSeen: string | null;
  /** Các sale đã kết bạn Zalo với người này. */
  friendOf: string[];
  openTasks: number;
};

type MemberRow = {
  group_id: string;
  project_name: string;
  uid: string;
  name: string;
  zalo_name: string;
  avatar: string;
  side: Side;
  role: string;
  org: string;
  phone: string;
  zalo_phone: string | null;
  email: string;
  note: string;
  in_group: boolean;
  is_admin: boolean;
  is_staff: boolean;
  locked: boolean;
  msg_count: number;
  last_seen: string | null;
  friend_of: string[];
  open_tasks: number;
};

const MEMBER_SELECT = `
  SELECT m.*, p.name AS project_name,
    (SELECT c.phone FROM contacts c WHERE c.uid = m.uid AND c.phone <> '' LIMIT 1) AS zalo_phone,
    ARRAY(SELECT DISTINCT a.label FROM contacts c JOIN accounts a ON a.id = c.account_id
          WHERE c.uid = m.uid AND c.is_friend AND NOT a.archived AND a.zalo_uid IS DISTINCT FROM m.uid) AS friend_of,
    EXISTS (SELECT 1 FROM accounts a WHERE a.zalo_uid = m.uid) AS is_staff,
    (SELECT count(*) FROM project_items i WHERE i.group_id = m.group_id AND i.kind = 'task'
       AND i.status IN ('open', 'blocked') AND i.owner_name <> ''
       AND lower(i.owner_name) IN (lower(m.name), lower(m.zalo_name))) AS open_tasks
  FROM project_members m JOIN projects p ON p.group_id = m.group_id`;

function toMember(r: MemberRow): ProjectMember {
  return {
    groupId: r.group_id,
    projectName: r.project_name,
    uid: r.uid,
    name: r.name,
    zaloName: r.zalo_name,
    avatar: r.avatar,
    side: r.side,
    role: r.role,
    org: r.org,
    phone: r.phone,
    zaloPhone: r.zalo_phone ?? '',
    email: r.email,
    note: r.note,
    inGroup: r.in_group,
    isAdmin: r.is_admin,
    isStaff: r.is_staff,
    locked: r.locked,
    msgCount: r.msg_count,
    lastSeen: r.last_seen,
    friendOf: r.friend_of ?? [],
    openTasks: r.open_tasks,
  };
}

/** Người trong một dự án: nội bộ trước, rồi khách, đối tác; trong mỗi bên ai nói nhiều lên trước. */
export async function listMembers(groupId: string): Promise<ProjectMember[]> {
  const rows = await q<MemberRow>(
    `${MEMBER_SELECT} WHERE m.group_id = $1
     ORDER BY CASE m.side WHEN 'noi_bo' THEN 0 WHEN 'khach' THEN 1 WHEN 'doi_tac' THEN 2 ELSE 3 END,
              (m.role <> '') DESC, m.msg_count DESC, m.name`,
    [groupId],
  );
  return rows.map(toMember);
}

/** Danh bạ chung mọi dự án đang theo dõi, tìm theo tên / vai trò / công ty / SĐT / ghi chú / tên dự án. */
export async function searchMembers(search: string): Promise<ProjectMember[]> {
  const params: unknown[] = [];
  let where = 'p.enabled';
  if (search.trim()) {
    params.push(`%${search.trim().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    where += ` AND (m.name ILIKE $1 OR m.zalo_name ILIKE $1 OR m.role ILIKE $1 OR m.org ILIKE $1
                OR m.phone ILIKE $1 OR m.email ILIKE $1 OR m.note ILIKE $1 OR p.name ILIKE $1)`;
  }
  const rows = await q<MemberRow>(
    `${MEMBER_SELECT} WHERE ${where}
     ORDER BY (m.role <> '' OR m.org <> '' OR m.phone <> '') DESC, m.name, p.name LIMIT 500`,
    params,
  );
  return rows.map(toMember);
}

/** Ai đã nói trong nhóm, bao nhiêu tin, lần cuối khi nào. Tin trùng giữa các sale đếm một lần. */
export async function syncFromMessages(groupId: string): Promise<void> {
  await pool.query(
    `INSERT INTO project_members (group_id, uid, name, msg_count, last_seen)
     SELECT $1, from_id, (array_agg(from_name ORDER BY at DESC))[1], count(*), max(at)
     FROM (SELECT DISTINCT ON (msg_id) msg_id, from_id, from_name, at FROM messages
           WHERE thread_id = $1 AND thread_type = 'group' ORDER BY msg_id, at) x
     WHERE from_id <> '' GROUP BY from_id
     ON CONFLICT (group_id, uid) DO UPDATE SET
       msg_count = EXCLUDED.msg_count, last_seen = EXCLUDED.last_seen,
       name = CASE WHEN project_members.name = '' THEN EXCLUDED.name ELSE project_members.name END`,
    [groupId],
  );
  await markStaff(groupId);
}

/**
 * Tài khoản sale của công ty: tên là tên quản lý đặt (cùng tên dùng trong sổ việc),
 * và LUÔN là người nội bộ — AI không được xếp sale của mình sang bên khách.
 */
async function markStaff(groupId: string): Promise<void> {
  await pool.query(
    `UPDATE project_members m SET name = a.label, side = 'noi_bo'
     FROM accounts a WHERE a.zalo_uid = m.uid AND m.group_id = $1`,
    [groupId],
  );
}

/**
 * Lấy danh sách thành viên nhóm từ Zalo qua một sale đang kết nối và có ở trong
 * nhóm. Trả về false nếu không sale nào làm được việc này lúc này.
 */
export async function syncFromZalo(groupId: string): Promise<boolean> {
  const inGroup = await q<{ account_id: number }>(
    `SELECT DISTINCT account_id FROM threads WHERE thread_id = $1 AND thread_type = 'group'`,
    [groupId],
  );
  const ids = new Set(inGroup.map((r) => r.account_id));
  for (const a of listAccounts()) {
    if (!ids.has(a.id) || !a.connectedUid()) continue;
    let members;
    try {
      members = await a.groupMembers(groupId);
    } catch (err) {
      console.error(`[project ${groupId}] #${a.id} không lấy được thành viên:`, err instanceof Error ? err.message : err);
      continue;
    }
    if (!members?.length) continue;
    const col = <K extends keyof (typeof members)[number]>(k: K) => members.map((m) => m[k]);
    await pool.query(
      `INSERT INTO project_members (group_id, uid, name, zalo_name, avatar, is_admin, in_group)
       SELECT $1, * , true FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::bool[])
       ON CONFLICT (group_id, uid) DO UPDATE SET
         name = CASE WHEN project_members.locked OR EXCLUDED.name = '' THEN project_members.name ELSE EXCLUDED.name END,
         zalo_name = COALESCE(NULLIF(EXCLUDED.zalo_name, ''), project_members.zalo_name),
         avatar = COALESCE(NULLIF(EXCLUDED.avatar, ''), project_members.avatar),
         is_admin = EXCLUDED.is_admin, in_group = true, updated_at = now()`,
      [groupId, col('uid'), col('name'), col('zaloName'), col('avatar'), col('isAdmin')],
    );
    // Người đã rời nhóm: giữ trong danh bạ (vẫn cần liên lạc), chỉ đánh dấu.
    await pool.query(
      `UPDATE project_members SET in_group = false
       WHERE group_id = $1 AND uid NOT LIKE 'ten:%' AND NOT (uid = ANY($2::text[]))`,
      [groupId, col('uid')],
    );
    await pool.query('UPDATE projects SET members_synced_at = now() WHERE group_id = $1', [groupId]);
    await markStaff(groupId);
    return true;
  }
  return false;
}

export async function membersSyncedAt(groupId: string): Promise<string | null> {
  return (await q1<{ at: string | null }>('SELECT members_synced_at AS at FROM projects WHERE group_id = $1', [groupId]))?.at ?? null;
}

const SIDES: Side[] = ['noi_bo', 'khach', 'doi_tac', ''];

export type MemberPatch = { name?: string; side?: string; role?: string; org?: string; phone?: string; email?: string; note?: string };

/**
 * Người sửa / thêm một người. Không có uid = thêm người ngoài nhóm (uid 'ten:<tên>').
 * Sửa tay thì khoá: AI không đổi lại vai trò, công ty, bên.
 */
export async function saveMember(groupId: string, uid: string | null, p: MemberPatch): Promise<void> {
  const key = uid || `ten:${(p.name ?? '').trim().toLowerCase()}`;
  if (key === 'ten:') throw new Error('thiếu tên');
  const side = SIDES.includes(p.side as Side) ? p.side : null;
  const t = (v: string | undefined, max: number) => (v === undefined ? null : v.trim().slice(0, max));
  await pool.query(
    `INSERT INTO project_members (group_id, uid, name, side, role, org, phone, email, note, locked)
     VALUES ($1, $2, COALESCE($3, ''), COALESCE($4, ''), COALESCE($5, ''), COALESCE($6, ''),
             COALESCE($7, ''), COALESCE($8, ''), COALESCE($9, ''), true)
     ON CONFLICT (group_id, uid) DO UPDATE SET
       name = COALESCE(NULLIF($3, ''), project_members.name),
       side = COALESCE($4, project_members.side),
       role = COALESCE($5, project_members.role),
       org = COALESCE($6, project_members.org),
       phone = COALESCE($7, project_members.phone),
       email = COALESCE($8, project_members.email),
       note = COALESCE($9, project_members.note),
       locked = true, updated_at = now()`,
    [groupId, key, t(p.name, 80), side, t(p.role, 120), t(p.org, 120), t(p.phone, 40), t(p.email, 120), t(p.note, 1000)],
  );
}

/** Điều AI đọc được về một người trong mẻ tin mới. */
export type PersonFact = { name: string; side: string; role: string; org: string; phone: string; email: string };

/**
 * Ghi điều AI đọc được về người, trong transaction của mẻ. AI chỉ ĐIỀN chỗ trống
 * cho SĐT/email (không đè số người đã ghi), và không đụng vai trò/công ty/bên của
 * người đã được sửa tay.
 */
export async function applyPeople(c: pg.PoolClient, groupId: string, facts: PersonFact[]): Promise<void> {
  if (!facts.length) return;
  const known = await c.query<{ uid: string; name: string; zalo_name: string }>(
    'SELECT uid, name, zalo_name FROM project_members WHERE group_id = $1',
    [groupId],
  );
  const uidByName = new Map<string, string>();
  for (const r of known.rows) {
    if (r.zalo_name) uidByName.set(r.zalo_name.toLowerCase(), r.uid);
    if (r.name) uidByName.set(r.name.toLowerCase(), r.uid);
  }
  for (const f of facts) {
    const name = f.name.trim().slice(0, 80);
    if (!name) continue;
    const uid = uidByName.get(name.toLowerCase()) ?? `ten:${name.toLowerCase()}`;
    const side = SIDES.includes(f.side as Side) ? f.side : '';
    await c.query(
      `INSERT INTO project_members (group_id, uid, name, side, role, org, phone, email)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (group_id, uid) DO UPDATE SET
         side = CASE WHEN project_members.locked OR EXCLUDED.side = '' THEN project_members.side ELSE EXCLUDED.side END,
         role = CASE WHEN project_members.locked OR EXCLUDED.role = '' THEN project_members.role ELSE EXCLUDED.role END,
         org  = CASE WHEN project_members.locked OR EXCLUDED.org  = '' THEN project_members.org  ELSE EXCLUDED.org  END,
         phone = CASE WHEN project_members.phone = '' THEN EXCLUDED.phone ELSE project_members.phone END,
         email = CASE WHEN project_members.email = '' THEN EXCLUDED.email ELSE project_members.email END,
         updated_at = now()`,
      [groupId, uid, name, side, f.role.slice(0, 120), f.org.slice(0, 120), f.phone.slice(0, 40), f.email.slice(0, 120)],
    );
  }
  await c.query(
    `UPDATE project_members m SET side = 'noi_bo' FROM accounts a WHERE a.zalo_uid = m.uid AND m.group_id = $1`,
    [groupId],
  );
}

// ── Nhật ký ─────────────────────────────────────────────────────────────────

export type LogEntry = { id: number; groupId: string; day: string; text: string };

export async function listLog(groupId: string, limit = 200): Promise<LogEntry[]> {
  const rows = await q<{ id: number; group_id: string; day: string; text: string }>(
    'SELECT id, group_id, day, text FROM project_log WHERE group_id = $1 ORDER BY day DESC, id DESC LIMIT $2',
    [groupId, limit],
  );
  return rows.map((r) => ({ id: r.id, groupId: r.group_id, day: r.day, text: r.text }));
}

export async function addLog(c: pg.PoolClient | null, groupId: string, entries: { day: string; text: string }[]): Promise<void> {
  const ok = entries.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.day) && !Number.isNaN(Date.parse(e.day)) && e.text.trim());
  if (!ok.length) return;
  await (c ?? pool).query(
    `INSERT INTO project_log (group_id, day, text) SELECT $1, * FROM unnest($2::date[], $3::text[])`,
    [groupId, ok.map((e) => e.day), ok.map((e) => e.text.trim().slice(0, 500))],
  );
}
