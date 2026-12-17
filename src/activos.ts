import { readFile } from 'node:fs/promises';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';

/**
 * Đẩy khách thật từ Bộ nhớ chung lên ActivOS (CRM của công ty) — chỉ ĐỀ XUẤT.
 *
 *   - Gọi thẳng cổng MCP của CRM (ACTIVOS_MCP_URL) bằng token cá nhân
 *     (scope crm:read + crm:propose) đọc từ file.
 *   - Mỗi tiếp xúc thành một đề xuất ở ActivOS › Kinh doanh › Đề xuất chờ duyệt; người
 *     duyệt bấm thì mới vào CRM. Gửi lại cùng key không tạo thêm (key = id trong bộ nhớ).
 *   - Chỉ khách thật: người là khách / đối tác, hoặc lead đã có quan hệ thật. Chỉ
 *     Zalo, WhatsApp, gọi, gặp, email, việc — tính từ ngày bật (không đẩy lịch sử cũ).
 *     Lời mời LinkedIn, ghi chú, người ở Hộp chờ: ở lại bộ nhớ chung.
 */

const STATE_KEY = 'activos_sync';
const KINDS = ['zalo', 'whatsapp', 'goi', 'gap', 'email', 'viec'] as const;
const TOUCH: Record<string, 'zalo' | 'call' | 'meeting' | 'email' | 'note'> = {
  zalo: 'zalo', whatsapp: 'note', goi: 'call', gap: 'meeting', email: 'email',
};
const COLD_STAGES = `('', 'new', 'contacted', 'tiep_can')`;
// Lead "đã có quan hệ thật": cùng ý với VERIFIED trong memory.ts, hẹp hơn (người tự
// sửa tay chưa đủ, phải đi tới bước phễu ấm hoặc đã gặp / gọi).
const REAL = `(p.pin = 1 OR (p.pin = 0 AND (
  p.relation IN ('khach', 'doi_tac')
  OR (p.relation = 'lead' AND (p.stage NOT IN ${COLD_STAGES}
    OR EXISTS (SELECT 1 FROM mem_events v WHERE v.person_id = p.id AND v.kind IN ('gap', 'goi')))))))`;

type State = { since: string; lastId: number };
type Row = {
  id: string; at: string; day: string; kind: string; title: string; body: string; due: string | null; status: string;
  pid: number; name: string; ptitle: string; email: string; phone: string; org: string | null;
};

export type ActivosStatus = { enabled: boolean; lastRun: string | null; pushed: number; error: string | null };
const status: ActivosStatus = { enabled: false, lastRun: null, pushed: 0, error: null };
export const activosStatus = () => status;

class Unreachable extends Error {}

let rpcId = 0;
export async function callTool(token: string, name: string, args: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(config.activosMcpUrl, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args } }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new Unreachable(`không tới được ActivOS: ${(e as Error).message}`);
  }
  if (res.status === 401) throw new Unreachable('token CRM MCP hết hạn hoặc đã bị thu hồi');
  if (!res.ok) throw new Unreachable(`ActivOS trả ${res.status}`);
  const j = (await res.json()) as { result?: { content?: { text: string }[]; isError?: boolean }; error?: { message: string } };
  if (j.error) throw new Unreachable(`ActivOS: ${j.error.message}`);
  const text = j.result?.content?.[0]?.text ?? '{}';
  return { ok: !j.result?.isError, data: JSON.parse(text) as Record<string, unknown> };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const ictDate = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validPhone = (p: string) => /^\+?[0-9 .-]{6,20}$/.test(p);

/** Đề xuất liên hệ cho một người (gọi lại nhiều lần cũng chỉ một đề xuất, nhờ key). */
async function contactProposal(token: string, r: Row, cache: Map<number, string>): Promise<string | null> {
  const hit = cache.get(r.pid);
  if (hit) return hit;
  const args: Record<string, unknown> = { full_name: clip(r.name, 120), key: `zalo-mem:person:${r.pid}`, context: 'Bộ nhớ chung (trợ lý Zalo)' };
  if (r.org) args.company = clip(r.org, 200);
  if (r.ptitle) args.title = clip(r.ptitle, 120);
  if (r.email && validEmail(r.email)) args.email = r.email;
  if (r.phone && validPhone(r.phone.trim())) args.phone = r.phone.trim();
  const out = await callTool(token, 'propose_contact', args);
  if (!out.ok || typeof out.data.id !== 'string') {
    console.error(`[activos] bỏ qua liên hệ #${r.pid}: ${JSON.stringify(out.data).slice(0, 200)}`);
    return null;
  }
  cache.set(r.pid, out.data.id);
  return out.data.id;
}

async function pushOne(token: string, r: Row, cache: Map<number, string>): Promise<boolean> {
  const contact = await contactProposal(token, r, cache);
  if (!contact) return false;
  const text = clip(r.body ? `${r.title} — ${r.body}` : r.title, r.kind === 'viec' ? 1000 : 1500);
  const base = { contact_proposal: contact, key: `zalo-mem:event:${r.id}`, context: `Bộ nhớ chung #${r.id} · ${r.kind}` };
  const out = r.kind === 'viec'
    ? await callTool(token, 'propose_followup', { ...base, body: text, due: r.due ?? r.day })
    : await callTool(token, 'propose_touch', {
      ...base, kind: TOUCH[r.kind], at: r.at, body: r.kind === 'whatsapp' ? `WhatsApp: ${text}` : text,
    });
  if (!out.ok) console.error(`[activos] bỏ qua sự kiện #${r.id}: ${JSON.stringify(out.data).slice(0, 200)}`);
  return out.ok;
}

async function loadState(): Promise<State> {
  const row = await q1<{ value: string }>('SELECT value FROM app_state WHERE key = $1', [STATE_KEY]);
  if (row) return JSON.parse(row.value) as State;
  // Lần đầu bật: tính từ 0 giờ hôm nay (giờ VN), không đẩy lịch sử cũ.
  return { since: `${ictDate(new Date())}T00:00:00+07:00`, lastId: 0 };
}

async function saveState(s: State): Promise<void> {
  await pool.query(
    `INSERT INTO app_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [STATE_KEY, JSON.stringify(s)],
  );
}

let running = false;
export async function syncActivos(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const token = (await readFile(config.activosTokenFile, 'utf8')).trim();
    const state = await loadState();
    const rows = await q<Row>(
      `SELECT e.id::text, to_json(e.at) #>> '{}' AS at, (e.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS day, e.kind, e.title, e.body, to_char(e.due, 'YYYY-MM-DD') AS due, e.status,
              p.id AS pid, p.name, p.title AS ptitle, p.email, p.phone, o.name AS org
       FROM mem_events e
       JOIN mem_people p ON p.id = e.person_id
       LEFT JOIN mem_orgs o ON o.id = coalesce(p.org_id, e.org_id)
       WHERE e.id > $1 AND e.created_at >= $2::timestamptz AND e.kind = ANY($3)
         AND NOT (e.kind = 'viec' AND e.status = 'done') AND ${REAL}
       ORDER BY e.id LIMIT 100`,
      [state.lastId, state.since, KINDS],
    );
    const cache = new Map<number, string>();
    let pushed = 0;
    for (const r of rows) {
      // Lỗi mạng / token: dừng, giữ con trỏ, lượt sau thử lại. Lỗi dữ liệu: bỏ qua sự kiện đó.
      if (await pushOne(token, r, cache)) pushed++;
      state.lastId = Number(r.id);
      await saveState(state);
    }
    if (!rows.length) await saveState(state);
    Object.assign(status, { lastRun: new Date().toISOString(), error: null, pushed: status.pushed + pushed });
    if (pushed) console.log(`[activos] đã đề xuất ${pushed} tiếp xúc lên ActivOS (chờ duyệt)`);
    return pushed;
  } catch (e) {
    status.error = (e as Error).message;
    console.error(`[activos] ${status.error}`);
    return 0;
  } finally {
    running = false;
  }
}

export async function startActivos(): Promise<void> {
  if (!config.activosSync || !config.activosMcpUrl) return;
  try {
    await readFile(config.activosTokenFile, 'utf8');
  } catch {
    console.log(`[activos] tắt: chưa có token ở ${config.activosTokenFile}`);
    return;
  }
  status.enabled = true;
  console.log(`[activos] đẩy khách thật lên ${config.activosMcpUrl} (chờ duyệt) mỗi ${config.activosEveryMin} phút`);
  setTimeout(() => void syncActivos(), 60_000);
  setInterval(() => void syncActivos(), config.activosEveryMin * 60_000);
}
