import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { callTool } from './activos.ts';
import { config } from './config.ts';
import { gfetch, googleStatus } from './google.ts';

/**
 * Việc cần làm của tôi trên ActivOS → Google Calendar (lịch chính của tài khoản Google
 * đã kết nối ở tab Mail/Lịch). Một chiều: ActivOS là gốc.
 *
 *   - Mỗi việc chưa xong có hạn từ hôm nay = một sự kiện 30 phút lúc hạn, tên "☐ <việc>", mô tả có
 *     deal / người liên hệ + link mở trên ActivOS. Id sự kiện suy ra từ id việc, nên chạy
 *     lại không tạo trùng.
 *   - Việc xong / xoá / giao người khác / đã quá hạn → sự kiện tự xoá ở lượt sau.
 *   - Chỉ đụng sự kiện app tự tạo (đánh dấu extendedProperties.private.activos = 'task').
 *     Sửa tay sự kiện đó trên lịch sẽ bị ghi đè; đổi hạn / nội dung thì sửa trên ActivOS.
 */

const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TAG = 'activos';
const MINUTES = 30;

type Task = { id: string; body: string; due_at: string | null; deal_id: string | null; deal: string | null; contact: string | null };
type GEvent = { id: string; status?: string; extendedProperties?: { private?: Record<string, string> } };

// Id sự kiện Google: chữ thường a–v + số (base32hex). Hex của uuid nằm gọn trong đó.
const eventId = (taskId: string) => `act${taskId.replace(/-/g, '').toLowerCase()}`;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const origin = () => new URL(config.activosMcpUrl).origin;

function desired(t: Task) {
  const start = new Date(t.due_at!);
  const end = new Date(start.getTime() + MINUTES * 60_000);
  const link = t.deal_id ? `${origin()}/admin/crm/${t.deal_id}` : `${origin()}/admin/crm`;
  const description = [t.deal && `Deal: ${t.deal}`, t.contact && `Liên hệ: ${t.contact}`, `Mở trên ActivOS: ${link}`, 'Đánh dấu xong trên ActivOS, lịch tự xoá.']
    .filter(Boolean).join('\n');
  const body = {
    summary: `☐ ${clip(t.body.replace(/\s+/g, ' '), 200)}`,
    description,
    start: { dateTime: start.toISOString(), timeZone: 'Asia/Ho_Chi_Minh' },
    end: { dateTime: end.toISOString(), timeZone: 'Asia/Ho_Chi_Minh' },
    status: 'confirmed',
    transparency: 'transparent', // không chiếm giờ bận
  };
  const sig = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { ...body, extendedProperties: { private: { [TAG]: 'task', sig } } };
}

const gone = (e: unknown) => /Google (404|410)/.test(String((e as Error)?.message));

let running = false;
export async function syncTaskCalendar(): Promise<{ upserted: number; removed: number } | null> {
  if (running || !config.activosMcpUrl || !googleStatus().connected) return null;
  running = true;
  try {
    const token = (await readFile(config.activosTokenFile, 'utf8')).trim();
    // Chỉ việc có hạn từ hôm nay: việc quá hạn (cả trăm việc "Liên hệ lại" nạp từ v3) ở lại ActivOS.
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const fromMs = Date.parse(`${today}T00:00:00+07:00`);
    const out = await callTool(token, 'my_tasks', { from: today });
    if (!out.ok || !Array.isArray(out.data)) throw new Error(`my_tasks: ${JSON.stringify(out.data).slice(0, 200)}`);
    // Bỏ việc "Liên hệ lại — <công ty>" (chạm lại contact cũ, Trí thấy không hiệu quả 19/10):
    // lịch chỉ giữ việc gắn deal / khách đang làm. Việc vẫn còn trên ActivOS.
    const tasks = (out.data as unknown as Task[]).filter(
      (t) => t.due_at && Date.parse(t.due_at) >= fromMs && !/^\s*Liên hệ lại\b/i.test(t.body),
    );

    const p = new URLSearchParams({ privateExtendedProperty: `${TAG}=task`, maxResults: '250', showDeleted: 'false' });
    const existing = new Map(
      (((await gfetch(`${CAL}?${p}`)) as { items?: GEvent[] }).items ?? [])
        .filter((e) => e.status !== 'cancelled')
        .map((e) => [e.id, e.extendedProperties?.private?.sig ?? '']),
    );

    let upserted = 0;
    let removed = 0;
    const want = new Set<string>();
    for (const t of tasks) {
      const id = eventId(t.id);
      want.add(id);
      const body = desired(t);
      if (existing.get(id) === body.extendedProperties.private.sig) continue;
      if (existing.has(id)) {
        await gfetch(`${CAL}/${id}?sendUpdates=none`, { method: 'PUT', body });
      } else {
        try {
          await gfetch(`${CAL}?sendUpdates=none`, { method: 'POST', body: { id, ...body } });
        } catch (e) {
          // Id đã dùng cho một sự kiện bị xoá trước đó: PUT khôi phục nó.
          if (!/Google 409/.test(String((e as Error).message))) throw e;
          await gfetch(`${CAL}/${id}?sendUpdates=none`, { method: 'PUT', body });
        }
      }
      upserted++;
    }
    for (const id of existing.keys()) {
      if (want.has(id)) continue;
      try {
        await gfetch(`${CAL}/${id}?sendUpdates=none`, { method: 'DELETE' });
      } catch (e) {
        if (!gone(e)) throw e;
      }
      removed++;
    }
    if (upserted || removed) console.log(`[activos-lich] ${upserted} việc lên lịch, ${removed} việc gỡ khỏi lịch`);
    return { upserted, removed };
  } catch (e) {
    console.error(`[activos-lich] ${(e as Error).message}`);
    return null;
  } finally {
    running = false;
  }
}

export async function startTaskCalendar(): Promise<void> {
  if (!config.activosSync || !config.activosCalendar) return;
  try {
    await readFile(config.activosTokenFile, 'utf8');
  } catch {
    return;
  }
  console.log(`[activos-lich] việc cần làm trên ActivOS → Google Calendar mỗi ${config.activosEveryMin} phút`);
  setTimeout(() => void syncTaskCalendar(), 90_000);
  setInterval(() => void syncTaskCalendar(), config.activosEveryMin * 60_000);
}
