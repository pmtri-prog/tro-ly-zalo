import { q } from './db.ts';

/**
 * Số liệu nhanh cho bảng tổng quan, theo từng sale, tính từ 0 giờ hôm nay giờ
 * Việt Nam. Chỉ chat 1-1: nhóm ồn ào làm sai lệch mọi con số về chăm sóc khách.
 *
 * Báo cáo đầy đủ (thời gian phản hồi, AI chấm hội thoại) là giai đoạn sau; ở đây
 * chỉ những gì quản lý cần nhìn mỗi lần mở trang.
 */

export type AccountStats = {
  accountId: number;
  /** Tin khách gửi hôm nay. */
  inbound: number;
  /** Tin sale gửi hôm nay (điện thoại + web + AI). */
  outbound: number;
  /** Số khách có nhắn qua lại hôm nay. */
  threads: number;
  /** Khách nhắn lần đầu tiên hôm nay. */
  newThreads: number;
  /** Khách đang chờ: tin cuối là của khách, đã quá WAIT_MINUTES, trong 7 ngày qua. */
  waiting: number;
};

export const WAIT_MINUTES = 30;

const TODAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

export async function todayStats(): Promise<AccountStats[]> {
  const rows = await q<{
    id: number;
    inbound: number;
    outbound: number;
    threads: number;
    new_threads: number;
    waiting: number;
  }>(
    `SELECT a.id,
       COALESCE(m.inbound, 0) AS inbound, COALESCE(m.outbound, 0) AS outbound,
       COALESCE(m.threads, 0) AS threads, COALESCE(n.new_threads, 0) AS new_threads,
       COALESCE(w.waiting, 0) AS waiting
     FROM accounts a
     LEFT JOIN (
       SELECT account_id,
         count(*) FILTER (WHERE NOT is_self) AS inbound,
         count(*) FILTER (WHERE is_self) AS outbound,
         count(DISTINCT thread_id) AS threads
       FROM messages WHERE thread_type = 'user' AND at >= ${TODAY}
       GROUP BY account_id
     ) m ON m.account_id = a.id
     LEFT JOIN (
       SELECT account_id, count(*) AS new_threads FROM (
         SELECT account_id, thread_id, min(at) AS first_at FROM messages
         WHERE thread_type = 'user' GROUP BY account_id, thread_id
       ) f WHERE first_at >= ${TODAY} GROUP BY account_id
     ) n ON n.account_id = a.id
     LEFT JOIN (
       SELECT account_id, count(*) AS waiting FROM threads
       WHERE thread_type = 'user' AND NOT last_from_self
         AND last_at < now() - make_interval(mins => $1) AND last_at > now() - interval '7 days'
       GROUP BY account_id
     ) w ON w.account_id = a.id
     WHERE NOT a.archived
     ORDER BY a.id`,
    [WAIT_MINUTES],
  );
  return rows.map((r) => ({
    accountId: r.id,
    inbound: r.inbound,
    outbound: r.outbound,
    threads: r.threads,
    newThreads: r.new_threads,
    waiting: r.waiting,
  }));
}
