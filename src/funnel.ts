import { pool, q, q1 } from './db.ts';
import { googleStatus, mailInbox } from './google.ts';
import { upcomingTouches } from './relationship.ts';

/**
 * Phễu của Trí: người anh TỰ tiếp cận (lời mời LinkedIn từ tài khoản anh, người
 * gắn sao trên Zalo, người anh tự đặt bước), xếp theo 7 bước của tryoh-linkedin.
 * Lead CRM của cả đội không vào đây (xem memory.ts MY_TASK).
 *
 * Trí chỉ gọi/gặp ít người quan trọng, nên trên cùng là "Anh cần gọi/gặp" — tối
 * đa 3 người — còn bảng 7 cột chỉ để nhìn.
 */

export const STAGES = [
  { key: 'tiep_can', label: 'Tiếp cận', from: ['', 'new', 'contacted', 'tiep_can'] },
  { key: 'lam_quen', label: 'Làm quen', from: ['lam_quen'] },
  { key: 'hoi_van_de', label: 'Hỏi vấn đề', from: ['hoi_van_de', 'quan_tam'] },
  { key: 'build_trust', label: 'Build trust', from: ['build_trust', 'qualified'] },
  { key: 'nhan_bai_toan', label: 'Nhận bài toán', from: ['nhan_bai_toan'] },
  { key: 'giai', label: 'Giải', from: ['giai', 'de_xuat', 'bao_gia', 'dam_phan'] },
  { key: 'chot', label: 'Chốt', from: ['chot', 'won'] },
] as const;

const colOf = (stage: string) => STAGES.findIndex((s) => (s.from as readonly string[]).includes(stage));

/** Người của Trí: có dấu vết tiếp cận từ chính anh. */
const MINE = `(EXISTS (SELECT 1 FROM mem_events e WHERE e.person_id = p.id AND e.ext_key LIKE 'li:%')
  OR EXISTS (SELECT 1 FROM threads t WHERE t.important AND t.thread_id = p.zalo AND p.zalo <> '')
  OR 'quan-trong' = ANY(p.tags)
  OR 'phieu' = ANY(p.tags)
  OR (NOT p.by_ai AND p.stage <> ''))
  AND NOT 'khong-phieu' = ANY(p.tags) AND p.relation NOT IN ('noi_bo', 'ngân hàng cho vay')`;

/**
 * AI vừa đọc lại hội thoại Zalo của người này: chỉ đẩy bước lên, không kéo xuống (anh đã đặt tay thì AI không lùi).
 * "khong_ban_hang" → gắn nhãn khong-phieu để người nhà / nhân viên / ngân hàng ra khỏi phễu.
 */
export async function syncStageFromChat(uid: string, stage: string, why: string): Promise<void> {
  const p = await q1<{ id: number; stage: string; tags: string[] }>(`SELECT id, stage, tags FROM mem_people WHERE zalo = $1 LIMIT 1`, [uid]);
  if (p) await syncStage(p, stage, why);
}

/** Như trên, cho kênh không có uid Zalo (WhatsApp): tìm người theo số điện thoại. */
export async function syncStageByPhone(phone: string, stage: string, why: string): Promise<void> {
  const digits = phone.replace(/\D/g, '').replace(/^84/, '0');
  if (digits.length < 9) return;
  const p = await q1<{ id: number; stage: string; tags: string[] }>(
    `SELECT id, stage, tags FROM mem_people WHERE regexp_replace(regexp_replace(phone, '\\D', '', 'g'), '^84', '0') = $1 LIMIT 1`,
    [digits],
  );
  if (p) await syncStage(p, stage, why);
}

async function syncStage(p: { id: number; stage: string; tags: string[] }, stage: string, why: string): Promise<void> {
  if (stage === 'khong_ban_hang') {
    if (!p.tags.includes('khong-phieu') && colOf(p.stage) <= 1) await pool.query(`UPDATE mem_people SET tags = array_append(tags, 'khong-phieu') WHERE id = $1`, [p.id]);
    return;
  }
  const to = colOf(stage);
  if (to < 0 || to <= colOf(p.stage)) return;
  await pool.query(
    `UPDATE mem_people SET stage = $2, tags = CASE WHEN 'phieu' = ANY(tags) THEN tags ELSE array_append(array_remove(tags, 'khong-phieu'), 'phieu') END,
       note = CASE WHEN $3 = '' THEN note ELSE left($3 || CASE WHEN note = '' THEN '' ELSE E'\n' || note END, 2000) END
     WHERE id = $1`,
    [p.id, stage, why ? `Phễu ${new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}: ${STAGES[to]!.label} — ${why}` : ''],
  );
}

const QUIET_DAYS = 4; // bước sâu mà im quá ngần này ngày → nhắc anh gọi/gặp
const STALE_INVITE_DAYS = 14;

// Gọi / gặp là chỉ số bán hàng chính; email, LinkedIn, Zalo chỉ là kênh mở đường tới đó.
// "Hẹn gặp …" = đặt được lịch (ghi lúc chốt hẹn), còn lại kind 'gap' = buổi gặp đã diễn ra.
const MEET_COLS = `count(*) FILTER (WHERE e.kind = 'goi')::int AS calls,
       count(*) FILTER (WHERE e.kind = 'gap' AND e.title NOT ILIKE 'hẹn%')::int AS meets,
       count(*) FILTER (WHERE e.kind = 'gap' AND e.title ILIKE 'hẹn%')::int AS booked`;

const TODAY = `(at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`;

/**
 * Hôm nay anh đã chạm bao nhiêu người, theo kênh. Email gửi lấy từ Bộ nhớ chung (mail:sent, trừ thư tự gửi
 * cho mình); trả lời / bị trả về đọc từ hộp thư Gmail đang đồng bộ; LinkedIn từ li:* và hàng chờ duyệt; Zalo
 * từ tin nhắn đã gửi và lời mời kết bạn.
 */
export async function todayActivity() {
  const me = `${(googleStatus().email ?? '').split('@')[0] || '-'}@%`;
  const m = await q1<Record<string, number>>(
    `SELECT
       count(*) FILTER (WHERE e.ext_key LIKE 'mail:sent:%' AND coalesce(p.email, '') NOT ILIKE $1)::int AS mail_sent,
       count(*) FILTER (WHERE e.ext_key LIKE 'li:invite:%')::int AS li_invite,
       count(*) FILTER (WHERE e.ext_key LIKE 'li:accept:%')::int AS li_accept,
       count(*) FILTER (WHERE e.ext_key LIKE 'li:msg:%')::int AS li_msg,
       count(*) FILTER (WHERE e.ext_key LIKE 'zalo:friend:%' OR e.ext_key LIKE 'zalo:request:%')::int AS zalo_friend,
       count(*) FILTER (WHERE e.ext_key LIKE 'zalo:accept:%')::int AS zalo_accept,
       ${MEET_COLS}
     FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
     WHERE ${TODAY.replace('(at', '(e.at')}`,
    [me],
  );
  const z = await q1<{ msgs: number; chats: number }>(
    `SELECT count(*)::int AS msgs, count(DISTINCT thread_id)::int AS chats FROM messages WHERE is_self AND ${TODAY}`,
  );
  const li = await q1<{ draft: number; approved: number }>(
    `SELECT count(*) FILTER (WHERE status = 'draft')::int AS draft, count(*) FILTER (WHERE status = 'approved')::int AS approved
     FROM social_actions WHERE channel = 'li' AND kind = 'invite'`,
  );
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const inToday = mailInbox().filter((t) => new Date(t.at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) === day);
  const bounced = inToday.filter((t) => /mailer-daemon|postmaster|mail delivery/i.test(t.from));
  // Trả lời = thư cùng tiêu đề với một thư anh gửi trong 14 ngày qua (thư ngân hàng, bot… không tính).
  const norm = (s: string) => s.replace(/^\s*((re|fwd?|tr[aả] l[oờ]i)\s*:\s*)+/i, '').trim().toLowerCase();
  const sentSubj = new Set(
    (await q<{ title: string }>(
      `SELECT e.title FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
       WHERE e.ext_key LIKE 'mail:sent:%' AND e.at > now() - interval '14 days' AND coalesce(p.email, '') NOT ILIKE $1`,
      [me],
    ))
      .map((r) => norm(r.title.replace(/^Gửi:\s*/, ''))),
  );
  // Thread trong hộp thư lấy tiêu đề thư đầu (không có "Re:"), nên chỉ so tiêu đề; thư chỉ-gửi không nằm trong INBOX.
  const replies = inToday.filter((t) => !bounced.includes(t) && sentSubj.has(norm(t.subject)));
  const isAuto = (t: { snippet: string; subject: string }) => /auto|tự động|received your (email|message)|đã nhận được (email|thư)|out of office/i.test(t.snippet + ' ' + t.subject);
  // "TryOh x California Fitness & Yoga: …" → "California Fitness & Yoga"; thư khác → tên người gửi.
  const who = (t: { subject: string; from: string }) => /\bx\s+([^:]+):/i.exec(t.subject)?.[1]?.trim() ?? t.from.replace(/\s*<.*$/, '');
  const names = replies.filter((t) => !isAuto(t)).map(who);
  const auto = replies.filter(isAuto).length;
  // Chụp lại cho bảng Theo ngày. Thư cũ có thể rơi khỏi 30 thread của hộp thư trong ngày → chỉ tăng, không giảm.
  if (googleStatus().connected && mailInbox().length) {
    await pool.query(
      `INSERT INTO activity_days (day, mail_replies, mail_auto, mail_bounced, reply_names) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (day) DO UPDATE SET
         reply_names = ARRAY(SELECT DISTINCT unnest(activity_days.reply_names || EXCLUDED.reply_names)),
         mail_replies = GREATEST(activity_days.mail_replies, EXCLUDED.mail_replies,
           cardinality(ARRAY(SELECT DISTINCT unnest(activity_days.reply_names || EXCLUDED.reply_names)))),
         mail_auto = GREATEST(activity_days.mail_auto, EXCLUDED.mail_auto),
         mail_bounced = GREATEST(activity_days.mail_bounced, EXCLUDED.mail_bounced),
         updated_at = now()`,
      [day, names.length, auto, bounced.length, names],
    );
  }
  return {
    meet: { calls: m?.calls ?? 0, meets: m?.meets ?? 0, booked: m?.booked ?? 0 },
    mail: {
      sent: m?.mail_sent ?? 0,
      replies: names,
      autoReplies: auto,
      bounced: bounced.length,
    },
    linkedin: { invites: m?.li_invite ?? 0, accepted: m?.li_accept ?? 0, messages: m?.li_msg ?? 0, draft: li?.draft ?? 0, approved: li?.approved ?? 0 },
    zalo: { msgs: z?.msgs ?? 0, chats: z?.chats ?? 0, friendReq: m?.zalo_friend ?? 0, friendOk: m?.zalo_accept ?? 0 },
  };
}

/** Phễu › Theo ngày: n ngày gần nhất (mới nhất trước), cùng các số như hàng "Hôm nay". */
export async function activityDays(n: number) {
  await todayActivity(); // chụp số trả lời của hôm nay trước khi đọc
  const me = `${(googleStatus().email ?? '').split('@')[0] || '-'}@%`;
  const days = Math.min(90, Math.max(1, Math.floor(n) || 14));
  const rows = await q<Record<string, number | string | string[] | null>>(
    `WITH d AS (
       SELECT (gs)::date AS day FROM generate_series((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - ($2::int - 1),
                                                   (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, interval '1 day') gs
     ), ev AS (
       SELECT (e.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
         count(*) FILTER (WHERE e.ext_key LIKE 'mail:sent:%' AND coalesce(p.email, '') NOT ILIKE $1) AS mail_sent,
         count(*) FILTER (WHERE e.ext_key LIKE 'li:invite:%') AS li_invite,
         count(*) FILTER (WHERE e.ext_key LIKE 'li:accept:%') AS li_accept,
         count(*) FILTER (WHERE e.ext_key LIKE 'li:msg:%') AS li_msg,
         count(*) FILTER (WHERE e.ext_key LIKE 'zalo:friend:%' OR e.ext_key LIKE 'zalo:request:%') AS zalo_friend,
         count(*) FILTER (WHERE e.ext_key LIKE 'zalo:accept:%') AS zalo_accept,
         ${MEET_COLS}
       FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id
       WHERE e.at > now() - make_interval(days => $2::int + 1)
       GROUP BY 1
     ), zm AS (
       SELECT (at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day, count(*) AS msgs, count(DISTINCT thread_id) AS chats
       FROM messages WHERE is_self AND at > now() - make_interval(days => $2::int + 1) GROUP BY 1
     )
     SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
       coalesce(ev.calls, 0)::int AS calls, coalesce(ev.meets, 0)::int AS meets, coalesce(ev.booked, 0)::int AS booked,
       coalesce(ev.mail_sent, 0)::int AS mail_sent,
       a.mail_replies, a.mail_auto, a.mail_bounced, coalesce(a.reply_names, '{}') AS reply_names,
       coalesce(ev.li_invite, 0)::int AS li_invite, coalesce(ev.li_accept, 0)::int AS li_accept, coalesce(ev.li_msg, 0)::int AS li_msg,
       coalesce(zm.msgs, 0)::int AS zalo_msgs, coalesce(zm.chats, 0)::int AS zalo_chats,
       coalesce(ev.zalo_friend, 0)::int AS zalo_friend, coalesce(ev.zalo_accept, 0)::int AS zalo_accept
     FROM d LEFT JOIN ev ON ev.day = d.day LEFT JOIN zm ON zm.day = d.day LEFT JOIN activity_days a ON a.day = d.day
     ORDER BY d.day DESC`,
    [me, days],
  );
  return { days: rows };
}

export async function funnelView() {
  const rows = await q<{
    id: number; name: string; title: string; org: string; linkedin: string; zalo: string; stage: string;
    last_at: string | null; last_title: string | null; invited_at: string | null;
  }>(
    `SELECT p.id, p.name, p.title, coalesce(o.name, '') AS org, p.linkedin, p.zalo, p.stage,
            (SELECT max(e.at) FROM mem_events e WHERE e.person_id = p.id AND e.kind <> 'viec') AS last_at,
            (SELECT e.title FROM mem_events e WHERE e.person_id = p.id AND e.kind <> 'viec' ORDER BY e.at DESC LIMIT 1) AS last_title,
            (SELECT min(e.at) FROM mem_events e WHERE e.person_id = p.id AND e.ext_key LIKE 'li:invite:%') AS invited_at
     FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id
     WHERE ${MINE} AND p.pin <> -1
     ORDER BY last_at DESC NULLS LAST`,
  );
  const now = Date.now();
  const days = (iso: string | null) => (iso ? Math.max(0, Math.floor((now - new Date(iso).getTime()) / 864e5)) : null);
  const people = rows.map((r) => ({
    id: r.id,
    name: r.name,
    title: r.title,
    org: r.org,
    linkedin: r.linkedin,
    zalo: r.zalo,
    col: Math.max(0, colOf(r.stage)),
    lastAt: r.last_at,
    lastTitle: r.last_title ?? '',
    quietDays: days(r.last_at),
    invitedDays: days(r.invited_at),
  }));

  const columns = STAGES.map((s, i) => ({ key: s.key, label: s.label, people: people.filter((p) => p.col === i) }));

  // Anh cần gọi/gặp: người ở bước sâu (từ Hỏi vấn đề) im lâu nhất, rồi dịp hỏi thăm của người gắn sao.
  const need: { personId: number | null; name: string; org: string; why: string; threadKey: string | null }[] = [];
  for (const p of people
    .filter((p) => p.col >= 2 && p.col < 6 && (p.quietDays ?? 99) >= QUIET_DAYS)
    .sort((a, b) => b.col - a.col || (b.quietDays ?? 0) - (a.quietDays ?? 0))) {
    need.push({ personId: p.id, name: p.name, org: p.org, why: `Đang ở bước ${STAGES[p.col]!.label}, ${p.quietDays} ngày chưa chạm. Gọi hoặc hẹn gặp.`, threadKey: null });
  }
  for (const u of await upcomingTouches(7)) {
    if (need.some((n) => n.name === u.name)) continue;
    need.push({
      personId: null,
      name: u.name,
      org: '',
      why: u.when ? `${u.what} (${u.when.split('-').reverse().join('/')})${u.nextTouch ? ` — ${u.nextTouch}` : ''}` : u.nextTouch ?? '',
      threadKey: `${u.accountId}/${u.threadId}`,
    });
  }

  const today = await q1<{ today: number; week: number }>(
    `SELECT count(*) FILTER (WHERE (at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS today,
            count(*) FILTER (WHERE at > now() - interval '7 days')::int AS week
     FROM mem_events WHERE ext_key LIKE 'li:invite:%'`,
  );
  const week = await q1<Record<string, number>>(
    `SELECT ${MEET_COLS} FROM mem_events e WHERE e.at > now() - interval '7 days' AND e.at <= now()`,
  );
  const invited = people.filter((p) => p.invitedDays !== null);
  return {
    activity: await todayActivity(),
    stages: STAGES.map((s) => ({ key: s.key, label: s.label })),
    columns,
    need: need.slice(0, 3),
    stats: {
      total: people.length,
      callsWeek: week?.calls ?? 0,
      meetsWeek: week?.meets ?? 0,
      bookedWeek: week?.booked ?? 0,
      invitesToday: today?.today ?? 0,
      invitesWeek: today?.week ?? 0,
      inviteDailyCap: 20,
      invited: invited.length,
      accepted: invited.filter((p) => p.col >= 1).length,
      staleInvites: invited.filter((p) => p.col === 0 && (p.invitedDays ?? 0) >= STALE_INVITE_DAYS).length,
    },
  };
}
