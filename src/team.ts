import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pool } from './db.ts';

/**
 * Đội nội bộ (config/doi-ngu.json): ai là người công ty mình, vai trò gì.
 *
 * Khớp theo uid Zalo, không theo tên: khách trùng tên "Hoàng" không bị nhận nhầm
 * là sale. Mọi người khác trong nhóm dự án, nếu không phải tài khoản Zalo của công
 * ty, mặc định là phía khách hàng (agency hoặc brand).
 */

export type TeamMember = { uid: string; name: string; aliases: string[]; role: string };
export type Team = { members: TeamMember[]; internalGroups: string[] };

const FILE = resolve(import.meta.dirname, '..', 'config', 'doi-ngu.json');
let cache: { mtime: number; team: Team } | null = null;

export function loadTeam(): Team {
  try {
    const mtime = statSync(FILE).mtimeMs;
    if (cache?.mtime === mtime) return cache.team;
    const raw = JSON.parse(readFileSync(FILE, 'utf8')) as {
      thanh_vien?: { uid?: string; ten?: string; goi_la?: string[]; vai_tro?: string }[];
      nhom_noi_bo?: string[];
    };
    const team: Team = {
      members: (raw.thanh_vien ?? [])
        .filter((m) => m.uid && m.ten)
        .map((m) => ({ uid: String(m.uid), name: m.ten!.trim(), aliases: m.goi_la ?? [], role: (m.vai_tro ?? '').trim() })),
      internalGroups: (raw.nhom_noi_bo ?? []).map(String),
    };
    cache = { mtime, team };
    return team;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('[team] đọc config/doi-ngu.json hỏng:', err);
    return { members: [], internalGroups: [] };
  }
}

/** Đoạn đưa vào prompt AI: ai là nội bộ, vai trò gì, nhóm này là nhóm gì. */
export function teamPrompt(groupId?: string): string {
  const t = loadTeam();
  if (!t.members.length) return '';
  const lines = t.members.map(
    (m) => `- ${m.name}${m.aliases.length ? ` (hay gọi: ${m.aliases.join(', ')})` : ''}: ${m.role || 'nội bộ'}`,
  );
  const kind = groupId
    ? t.internalGroups.includes(groupId)
      ? 'Nhóm này là nhóm NỘI BỘ của công ty.'
      : 'Nhóm này là nhóm với KHÁCH HÀNG (agency hoặc brand).'
    : '';
  return (
    `Đội nội bộ công ty mình (side noi_bo, giữ đúng vai trò này):\n${lines.join('\n')}\n` +
    'Ai không có trong danh sách trên và không phải "nhân viên công ty mình" thì là phía khách hàng (khach: agency hoặc brand), ' +
    'trừ khi chat cho thấy rõ là nhà cung cấp / vận chuyển (doi_tac).' +
    (kind ? `\n${kind}` : '')
  );
}

/**
 * Ghi vai trò đội nội bộ vào danh bạ dự án (khoá lại để AI không đổi), và gắn
 * "khách" cho người chưa rõ bên trong các nhóm khách hàng.
 */
export async function applyTeam(groupId?: string): Promise<void> {
  const t = loadTeam();
  for (const m of t.members) {
    await pool.query(
      `UPDATE project_members SET side = 'noi_bo', role = $2, locked = true, updated_at = now()
       WHERE uid = $1 AND ($3::text IS NULL OR group_id = $3) AND (side <> 'noi_bo' OR role <> $2 OR NOT locked)`,
      [m.uid, m.role, groupId ?? null],
    );
  }
  const teamUids = t.members.map((m) => m.uid);
  await pool.query(
    `UPDATE project_members m SET side = 'khach', updated_at = now()
     WHERE m.side = '' AND NOT m.locked
       AND NOT (m.uid = ANY($1::text[]))
       AND NOT (m.group_id = ANY($2::text[]))
       AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.zalo_uid = m.uid)
       ${groupId ? 'AND m.group_id = $3' : ''}`,
    groupId ? [teamUids, t.internalGroups, groupId] : [teamUids, t.internalGroups],
  );
}
