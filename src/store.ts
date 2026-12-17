import type pg from 'pg';
import { pool, q, q1 } from './db.ts';

/**
 * Tin nhắn và hội thoại của mọi tài khoản, trong Postgres.
 *
 * Bản một-tài-khoản giữ hội thoại trong RAM và ghi messages.jsonl. Với 20 sale
 * thì quản lý cần lọc theo sale, theo ngày, tìm trên toàn bộ tin — việc của
 * database, không phải của một Map. Mọi hàm đều nhận `accountId` trước tiên:
 * cùng một threadId (cùng một khách) có thể xuất hiện ở hai sale khác nhau.
 */

export type LoggedMessage = {
  at: string;
  msgId: string;
  threadId: string;
  threadType: 'user' | 'group';
  fromId: string;
  fromName: string;
  /** Tên nhóm — chỉ có khi threadType='group'. Chat 1-1 để null. */
  threadName: string | null;
  isSelf: boolean;
  /** Plain text when the message is text; a short tag like "[image]" otherwise. */
  text: string;
  /** Zalo's msgType, kept because "text" is only one of many. */
  msgType: string;
  /**
   * Ai bấm gửi, chỉ có với tin của chính mình đi qua cổng: 'inbox' = người gõ trong
   * trang web, 'ai' = AI tự trả lời, 'auto' = cổng tự gửi (bản tin dự án buổi sáng).
   * Tin sale gõ từ điện thoại thì không có trường này — và đó chính là tín hiệu
   * "người thật đã nhảy vào" mà AI dựa vào để im.
   */
  by?: SentBy;
  /** Biểu tượng cảm xúc trên tin, gom theo biểu tượng. Chỉ có khi đọc một hội thoại. */
  reactions?: ReactionGroup[];
  /** Ảnh / file / link / video… kèm theo tin. Không có với tin chữ thường. */
  attachment?: Attachment;
  /** Mã phía máy gửi của Zalo — cần để thả cảm xúc lên tin. Tin cũ không có. */
  cliMsgId?: string;
};

export type SentBy = 'inbox' | 'ai' | 'auto';

export type Attachment = {
  kind: 'photo' | 'video' | 'file' | 'link' | 'sticker' | 'voice' | 'gif' | 'location' | 'other';
  /** Link gốc (ảnh full, file, trang web). Link CDN Zalo, có thể hết hạn sau một thời gian. */
  url: string;
  thumb: string;
  /** Tên file / tiêu đề link. */
  name: string;
};

export type ThreadSummary = {
  accountId: number;
  accountLabel: string;
  threadId: string;
  threadType: 'user' | 'group';
  /** Chat 1-1: tên người kia (ưu tiên tên gợi nhớ trong danh bạ). Nhóm: tên nhóm. */
  name: string;
  avatar: string;
  lastAt: string;
  lastText: string;
  lastFromSelf: boolean;
  unread: number;
  settings: ThreadSettings;
  /** Mới thành bạn Zalo trong 7 ngày: lúc nào, và quen từ đâu (dòng "Nguồn:" app ghi vào ghi chú). */
  newFriendAt: string | null;
  newFriendFrom: string;
  /** agency | brand | ncc | khac | '' và tên công ty (party.ts). */
  party: string;
  partyOrg: string;
};

export type ThreadSettings = {
  /** Chỉ có tác dụng khi AI_AUTO_REPLY=selected. */
  autoReply: boolean;
  /** AI đã gắn cờ cần người trả lời. Gỡ cờ bằng tay trong inbox. */
  needsHuman: boolean;
  needsHumanReason: string;
};

export type Thread = ThreadSummary & { messages: LoggedMessage[] };

/** `icon` là mã Zalo (vd "/-heart"); trang web đổi ra emoji. */
export type ReactionGroup = { icon: string; n: number; names: string[]; /** Có lượt của chính tài khoản này. */ mine: boolean };

async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/**
 * Ghi một tin và cập nhật hội thoại của nó, trong cùng một transaction.
 *
 * @param live true = tin vừa đến (tính chưa đọc), false = backfill / tin mình gửi.
 * @returns false khi tin đã có (trùng msgId) và không ghi gì.
 */
export async function appendMessage(accountId: number, msg: LoggedMessage, live = true): Promise<boolean> {
  return tx(async (c) => {
    const ins = await c.query(
      `INSERT INTO messages (account_id, msg_id, thread_id, thread_type, from_id, from_name,
         thread_name, is_self, text, msg_type, sent_by, attachment, at, cli_msg_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (account_id, msg_id) DO NOTHING`,
      [
        accountId, msg.msgId, msg.threadId, msg.threadType, msg.fromId, msg.fromName,
        msg.threadName, msg.isSelf, msg.text, msg.msgType, msg.by ?? null,
        msg.attachment ? JSON.stringify(msg.attachment) : null, msg.at, msg.cliMsgId ?? null,
      ],
    );
    if (ins.rowCount === 0) {
      // Tin mình gửi từ web được ghi trước, chưa có cliMsgId; tiếng vọng mang nó về.
      if (msg.cliMsgId) {
        await c.query(
          'UPDATE messages SET cli_msg_id = $3 WHERE account_id = $1 AND msg_id = $2 AND cli_msg_id IS NULL',
          [accountId, msg.msgId, msg.cliMsgId],
        );
      }
      // Tin mình gửi ảnh từ web được ghi trước, chưa có link ảnh; tiếng vọng từ Zalo
      // mang link thật thì vá vào.
      if (msg.attachment?.url) {
        await c.query(
          `UPDATE messages SET attachment = $3
           WHERE account_id = $1 AND msg_id = $2 AND (attachment IS NULL OR attachment->>'url' = '')`,
          [accountId, msg.msgId, JSON.stringify(msg.attachment)],
        );
      }
      return false;
    }

    // Chat 1-1: `fromName` của tin MÌNH gửi là tên mình, không phải tên khách.
    const name = msg.threadType === 'group' ? (msg.threadName ?? '') : msg.isSelf ? '' : msg.fromName;
    // Mọi biểu thức trong SET đọc giá trị CŨ của hàng — nên so `last_at` cũ để
    // tin backfill cũ hơn không đè tin cuối, dù chúng đến sau.
    await c.query(
      `INSERT INTO threads (account_id, thread_id, thread_type, name, last_at, last_text, last_from_self, unread)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (account_id, thread_id) DO UPDATE SET
         name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE threads.name END,
         last_text = CASE WHEN EXCLUDED.last_at >= threads.last_at THEN EXCLUDED.last_text ELSE threads.last_text END,
         last_from_self = CASE WHEN EXCLUDED.last_at >= threads.last_at THEN EXCLUDED.last_from_self ELSE threads.last_from_self END,
         last_at = GREATEST(threads.last_at, EXCLUDED.last_at),
         unread = CASE WHEN EXCLUDED.last_from_self AND EXCLUDED.last_at >= threads.last_at THEN 0
                       ELSE threads.unread + EXCLUDED.unread END`,
      [accountId, msg.threadId, msg.threadType, name, msg.at, msg.text, msg.isSelf, live && !msg.isSelf ? 1 : 0],
    );
    return true;
  });
}

/**
 * Đánh dấu tin mình vừa gửi là do inbox / AI gửi.
 *
 * Zalo có thể đẩy tiếng vọng của tin qua listener TRƯỚC khi lệnh gửi trả về, nên
 * tin có thể đã nằm trong DB dưới dạng "tin sale gõ từ điện thoại". Khi đó vá lại.
 */
export async function markSentBy(accountId: number, msg: LoggedMessage, by: SentBy): Promise<void> {
  const res = await pool.query('UPDATE messages SET sent_by = $3 WHERE account_id = $1 AND msg_id = $2', [
    accountId,
    msg.msgId,
    by,
  ]);
  if (res.rowCount === 0) await appendMessage(accountId, { ...msg, by }, false);
}

// ── Đọc ─────────────────────────────────────────────────────────────────────

type ThreadRow = {
  account_id: number;
  account_label: string;
  thread_id: string;
  thread_type: 'user' | 'group';
  name: string;
  contact_name: string | null;
  avatar: string | null;
  last_at: string;
  last_text: string;
  last_from_self: boolean;
  unread: number;
  auto_reply: boolean;
  needs_human: boolean;
  needs_human_reason: string;
  new_friend_at: string | null;
  new_friend_from: string | null;
  party: string;
  party_org: string;
};

const THREAD_SELECT = `
  SELECT t.account_id, a.label AS account_label, t.thread_id, t.thread_type, t.name,
         c.name AS contact_name, c.avatar, t.last_at, t.last_text, t.last_from_self, t.unread,
         t.auto_reply, t.needs_human, t.needs_human_reason,
         t.party, t.party_org, nf.at AS new_friend_at, coalesce(substring(t.manual_note from 'Họ là: ([^\n]{1,90})') || ' · ' || substring(t.manual_note from 'Gặp ở: bình luận dưới bài ([^\n]{1,70})'), substring(t.manual_note from 'Nguồn: ([^\n]{1,90})')) AS new_friend_from
  FROM threads t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN contacts c ON c.account_id = t.account_id AND c.uid = t.thread_id AND t.thread_type = 'user'
  LEFT JOIN (
    SELECT account_id, thread_id, max(at) AS at FROM messages
    WHERE at > now() - interval '7 days' AND thread_type = 'user'
      AND (text LIKE '%đã đồng ý kết bạn%' OR text LIKE 'Bạn vừa kết bạn%')
    GROUP BY account_id, thread_id
  ) nf ON nf.account_id = t.account_id AND nf.thread_id = t.thread_id`;

function toSummary(r: ThreadRow): ThreadSummary {
  return {
    accountId: r.account_id,
    accountLabel: r.account_label,
    threadId: r.thread_id,
    threadType: r.thread_type,
    // Tên gợi nhớ sale đặt cho bạn bè đáng tin hơn `dName` trong tin nhắn, và có
    // cả khi khách chưa từng nhắn (thread chỉ có tin sale gửi từ điện thoại).
    name: r.contact_name || r.name,
    avatar: r.avatar ?? '',
    lastAt: r.last_at,
    lastText: r.last_text,
    lastFromSelf: r.last_from_self,
    unread: r.unread,
    settings: {
      autoReply: r.auto_reply,
      needsHuman: r.needs_human,
      needsHumanReason: r.needs_human_reason,
    },
    newFriendAt: r.new_friend_at,
    newFriendFrom: r.new_friend_from ?? '',
    party: r.party ?? '',
    partyOrg: r.party_org ?? '',
  };
}

export type ThreadFilter = {
  accountId?: number;
  /** Tìm theo tên khách, tin cuối, hoặc BẤT KỲ tin nào trong hội thoại. */
  search?: string;
  /** Chỉ hội thoại mà tin cuối là của khách và đã chờ ít nhất ngần này phút. */
  waitingMinutes?: number;
  /** Chỉ người mới thành bạn Zalo trong 7 ngày. */
  newFriends?: boolean;
  /** agency | brand | ncc | khac, hoặc 'none' = chưa phân loại. */
  party?: string;
  limit?: number;
};

export async function listThreads(f: ThreadFilter = {}): Promise<ThreadSummary[]> {
  const where: string[] = ['NOT a.archived'];
  const params: unknown[] = [];
  if (f.accountId) {
    params.push(f.accountId);
    where.push(`t.account_id = $${params.length}`);
  }
  if (f.search?.trim()) {
    params.push(`%${f.search.trim().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    const p = `$${params.length}`;
    where.push(`(t.name ILIKE ${p} OR c.name ILIKE ${p} OR t.last_text ILIKE ${p} OR EXISTS (
      SELECT 1 FROM messages m WHERE m.account_id = t.account_id AND m.thread_id = t.thread_id AND m.text ILIKE ${p}))`);
  }
  if (f.waitingMinutes !== undefined) {
    params.push(f.waitingMinutes);
    where.push(`t.thread_type = 'user' AND NOT t.last_from_self AND t.last_at < now() - make_interval(mins => $${params.length})`);
  }
  if (f.newFriends) where.push('nf.at IS NOT NULL');
  if (f.party) {
    params.push(f.party === 'none' ? '' : f.party);
    where.push(`t.party = $${params.length}`);
  }
  params.push(Math.max(1, Math.min(f.limit ?? 300, 1000)));
  const rows = await q<ThreadRow>(
    `${THREAD_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.last_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows.map(toSummary);
}

type MessageRow = {
  at: string;
  msg_id: string;
  thread_id: string;
  thread_type: 'user' | 'group';
  from_id: string;
  from_name: string;
  thread_name: string | null;
  is_self: boolean;
  text: string;
  msg_type: string;
  sent_by: SentBy | null;
  attachment: Attachment | null;
  cli_msg_id: string | null;
};

function toMessage(r: MessageRow): LoggedMessage {
  return {
    at: r.at,
    msgId: r.msg_id,
    threadId: r.thread_id,
    threadType: r.thread_type,
    fromId: r.from_id,
    fromName: r.from_name,
    threadName: r.thread_name,
    isSelf: r.is_self,
    text: r.text,
    msgType: r.msg_type,
    ...(r.sent_by ? { by: r.sent_by } : {}),
    ...(r.attachment ? { attachment: r.attachment } : {}),
    ...(r.cli_msg_id ? { cliMsgId: r.cli_msg_id } : {}),
  };
}

/** Một hội thoại kèm `limit` tin gần nhất (cũ → mới). */
export async function getThread(accountId: number, threadId: string, limit = 300): Promise<Thread | null> {
  const row = await q1<ThreadRow>(`${THREAD_SELECT} WHERE t.account_id = $1 AND t.thread_id = $2`, [
    accountId,
    threadId,
  ]);
  if (!row) return null;
  const msgs = await q<MessageRow>(
    `SELECT * FROM (
       SELECT at, msg_id, thread_id, thread_type, from_id, from_name, thread_name, is_self, text,
              msg_type, sent_by, attachment, cli_msg_id, id
       FROM messages WHERE account_id = $1 AND thread_id = $2 ORDER BY at DESC, id DESC LIMIT $3
     ) x ORDER BY at, id`,
    [accountId, threadId, limit],
  );
  const messages = msgs.map(toMessage);
  const byMsg = await reactionsFor(accountId, messages.map((m) => m.msgId));
  for (const m of messages) {
    const r = byMsg.get(m.msgId);
    if (r) m.reactions = r;
  }
  return { ...toSummary(row), messages };
}

// ── Biểu tượng cảm xúc ──────────────────────────────────────────────────────

/** Ghi (icon khác rỗng) hoặc gỡ (icon rỗng) biểu tượng của một người trên một tin. */
export async function setReaction(
  accountId: number,
  r: { msgId: string; fromId: string; fromName: string; icon: string; at: string },
): Promise<void> {
  if (!r.icon) {
    await pool.query('DELETE FROM message_reactions WHERE account_id = $1 AND msg_id = $2 AND from_id = $3', [
      accountId, r.msgId, r.fromId,
    ]);
    return;
  }
  // Tin cũ đến sau (backfill) không đè biểu tượng mới hơn.
  await pool.query(
    `INSERT INTO message_reactions (account_id, msg_id, from_id, from_name, icon, at)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (account_id, msg_id, from_id) DO UPDATE SET
       icon = EXCLUDED.icon,
       from_name = CASE WHEN EXCLUDED.from_name <> '' THEN EXCLUDED.from_name ELSE message_reactions.from_name END,
       at = EXCLUDED.at
     WHERE EXCLUDED.at >= message_reactions.at`,
    [accountId, r.msgId, r.fromId, r.fromName, r.icon, r.at],
  );
}

async function reactionsFor(accountId: number, msgIds: string[]): Promise<Map<string, ReactionGroup[]>> {
  const out = new Map<string, ReactionGroup[]>();
  if (!msgIds.length) return out;
  const rows = await q<{ msg_id: string; icon: string; n: number; names: string[]; mine: boolean }>(
    `SELECT r.msg_id, r.icon, count(*)::int AS n,
            bool_or(r.from_id = (SELECT zalo_uid FROM accounts WHERE id = $1)) AS mine,
            array_agg(COALESCE(NULLIF(r.from_name, ''), NULLIF(c.name, ''), NULLIF(c.zalo_name, ''), r.from_id) ORDER BY r.at) AS names
     FROM message_reactions r
     LEFT JOIN contacts c ON c.account_id = r.account_id AND c.uid = r.from_id
     WHERE r.account_id = $1 AND r.msg_id = ANY($2)
     GROUP BY r.msg_id, r.icon
     ORDER BY min(r.at)`,
    [accountId, msgIds],
  );
  for (const x of rows) {
    const list = out.get(x.msg_id) ?? [];
    list.push({ icon: x.icon, n: x.n, names: x.names, mine: !!x.mine });
    out.set(x.msg_id, list);
  }
  return out;
}

/** Một tin theo msgId, trong một hội thoại (để chuyển tiếp). */
export async function getMessage(accountId: number, threadId: string, msgId: string): Promise<LoggedMessage | null> {
  const r = await q1<MessageRow>(
    `SELECT at, msg_id, thread_id, thread_type, from_id, from_name, thread_name, is_self, text, msg_type, sent_by, attachment, cli_msg_id
     FROM messages WHERE account_id = $1 AND thread_id = $2 AND msg_id = $3`,
    [accountId, threadId, msgId],
  );
  return r ? toMessage(r) : null;
}

/** msgId của tin cuối — AI dùng để biết hội thoại có thay đổi trong lúc nó nghĩ. */
export async function lastMessageId(accountId: number, threadId: string): Promise<string | null> {
  const r = await q1<{ msg_id: string }>(
    'SELECT msg_id FROM messages WHERE account_id = $1 AND thread_id = $2 ORDER BY at DESC, id DESC LIMIT 1',
    [accountId, threadId],
  );
  return r?.msg_id ?? null;
}

export async function markRead(accountId: number, threadId: string): Promise<void> {
  await pool.query('UPDATE threads SET unread = 0 WHERE account_id = $1 AND thread_id = $2', [accountId, threadId]);
}

export async function getRecent(limit: number, accountId?: number): Promise<(LoggedMessage & { accountId: number })[]> {
  const rows = await q<MessageRow & { account_id: number }>(
    `SELECT * FROM (
       SELECT m.* FROM messages m
       ${accountId ? 'WHERE m.account_id = $2' : ''}
       ORDER BY m.at DESC, m.id DESC LIMIT $1
     ) x ORDER BY at, id`,
    accountId ? [Math.max(1, Math.min(limit, 500)), accountId] : [Math.max(1, Math.min(limit, 500))],
  );
  return rows.map((r) => ({ ...toMessage(r), accountId: r.account_id }));
}

// ── Ghi chú & cài đặt từng hội thoại ────────────────────────────────────────

export async function getThreadMeta(
  accountId: number,
  threadId: string,
): Promise<{ aiNotes: unknown; aiUpdatedAt: string | null; manual: string; settings: ThreadSettings } | null> {
  const r = await q1<{
    ai_notes: unknown;
    ai_updated_at: string | null;
    manual_note: string;
    auto_reply: boolean;
    needs_human: boolean;
    needs_human_reason: string;
  }>(
    `SELECT ai_notes, ai_updated_at, manual_note, auto_reply, needs_human, needs_human_reason
     FROM threads WHERE account_id = $1 AND thread_id = $2`,
    [accountId, threadId],
  );
  if (!r) return null;
  return {
    aiNotes: r.ai_notes,
    aiUpdatedAt: r.ai_updated_at,
    manual: r.manual_note,
    settings: { autoReply: r.auto_reply, needsHuman: r.needs_human, needsHumanReason: r.needs_human_reason },
  };
}

export async function saveAiNotes(accountId: number, threadId: string, notes: unknown): Promise<string> {
  const at = new Date().toISOString();
  await pool.query('UPDATE threads SET ai_notes = $3, ai_updated_at = $4 WHERE account_id = $1 AND thread_id = $2', [
    accountId,
    threadId,
    JSON.stringify(notes),
    at,
  ]);
  return at;
}

export async function saveManualNote(accountId: number, threadId: string, manual: string): Promise<void> {
  await pool.query('UPDATE threads SET manual_note = $3 WHERE account_id = $1 AND thread_id = $2', [
    accountId,
    threadId,
    manual.slice(0, 5000),
  ]);
}

export async function updateSettings(
  accountId: number,
  threadId: string,
  patch: Partial<ThreadSettings>,
): Promise<ThreadSettings> {
  const r = await q1<{ auto_reply: boolean; needs_human: boolean; needs_human_reason: string }>(
    `UPDATE threads SET
       auto_reply = COALESCE($3, auto_reply),
       needs_human = COALESCE($4, needs_human),
       needs_human_reason = COALESCE($5, needs_human_reason)
     WHERE account_id = $1 AND thread_id = $2
     RETURNING auto_reply, needs_human, needs_human_reason`,
    [accountId, threadId, patch.autoReply ?? null, patch.needsHuman ?? null, patch.needsHumanReason ?? null],
  );
  return {
    autoReply: r?.auto_reply ?? false,
    needsHuman: r?.needs_human ?? false,
    needsHumanReason: r?.needs_human_reason ?? '',
  };
}
