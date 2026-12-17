/**
 * Chuyển dữ liệu của bản MỘT tài khoản (thư mục data/ cũ) vào Postgres, thành
 * một tài khoản sale mới.
 *
 *   node --env-file=.env scripts/import-legacy.ts --label "Tên sale" [--dir ./data] [--skip-session]
 *
 * Nhập: messages.jsonl, contacts.json, notes.json, threads.json, và session.json
 * (mã hoá bằng SESSION_KEY). Chạy lại được: tin trùng msgId bị bỏ qua.
 *
 * ⚠️ Nếu nhập cả phiên (mặc định), hãy TẮT cổng cũ trước khi bật cổng mới — hai
 * cổng cùng giữ một phiên Zalo sẽ đá nhau. --skip-session để chỉ lấy lịch sử,
 * sale quét QR lại sau.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { upsertContacts, type Contact } from '../src/contacts.ts';
import { seal } from '../src/crypto.ts';
import { migrate, pool, q1 } from '../src/db.ts';
import { appendMessage, saveAiNotes, saveManualNote, updateSettings, type LoggedMessage } from '../src/store.ts';

const { values } = parseArgs({
  options: {
    label: { type: 'string' },
    phone: { type: 'string', default: '' },
    dir: { type: 'string', default: './data' },
    'skip-session': { type: 'boolean', default: false },
  },
});

if (!values.label) {
  console.error('Thiếu --label "Tên sale"');
  process.exit(1);
}
const dir = resolve(process.cwd(), values.dir);

async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(resolve(dir, name), 'utf8')) as T;
  } catch {
    return fallback;
  }
}

await migrate();

const session = await readJson<{
  imei?: string;
  cookie?: unknown[];
  userAgent?: string;
  language?: string;
  ownId?: string;
  displayName?: string;
} | null>('session.json', null);

if (session?.ownId) {
  const clash = await q1<{ id: number; label: string }>(
    'SELECT id, label FROM accounts WHERE zalo_uid = $1 AND NOT archived',
    [session.ownId],
  );
  if (clash) {
    console.error(`Zalo ${session.ownId} đã có trong DB: tài khoản #${clash.id} (${clash.label}). Dừng.`);
    process.exit(1);
  }
}

const withSession = !values['skip-session'] && session?.imei && session.userAgent && Array.isArray(session.cookie);
const acc = await q1<{ id: number }>(
  `INSERT INTO accounts (label, phone, zalo_uid, display_name, session_enc, session_saved_at)
   VALUES ($1, $2, $3, $4, $5, CASE WHEN $5::text IS NULL THEN NULL ELSE now() END) RETURNING id`,
  [
    values.label,
    values.phone,
    session?.ownId ?? null,
    session?.displayName ?? '',
    withSession
      ? seal(JSON.stringify({
          imei: session!.imei,
          cookie: session!.cookie,
          userAgent: session!.userAgent,
          language: session!.language || 'vi',
        }))
      : null,
  ],
);
const accountId = acc!.id;
console.log(`Tạo tài khoản #${accountId} "${values.label}"${withSession ? ' (kèm phiên đăng nhập)' : ' (không kèm phiên)'}`);

// ── Tin nhắn ──
// Dòng sau cùng msgId là bản vá `by` (xem markSentBy của bản cũ): gộp trước khi ghi.
const byId = new Map<string, LoggedMessage>();
try {
  const raw = await readFile(resolve(dir, 'messages.jsonl'), 'utf8');
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line) as LoggedMessage;
      if (!m.msgId || !m.threadId) continue;
      if (!m.text) m.text = m.msgType === 'chat.photo' ? '[Ảnh]' : `[${m.msgType}]`;
      byId.set(m.msgId, { ...byId.get(m.msgId), ...m });
    } catch {
      // Một dòng hỏng (máy tắt giữa lúc ghi) không được làm hỏng cả lần nhập.
    }
  }
} catch {
  console.log('Không có messages.jsonl');
}
const msgs = [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
let added = 0;
for (const m of msgs) if (await appendMessage(accountId, m, false)) added += 1;
console.log(`Tin nhắn: ${added}/${msgs.length}`);

// ── Danh bạ ──
const contacts = Object.values(await readJson<Record<string, Contact>>('contacts.json', {}));
for (let i = 0; i < contacts.length; i += 1000) await upsertContacts(accountId, contacts.slice(i, i + 1000));
console.log(`Danh bạ: ${contacts.length}`);

// ── Ghi chú & cài đặt ── (chỉ cho hội thoại đã có tin; UPDATE không tạo hàng mới)
const notes = await readJson<Record<string, { ai: unknown; manual?: string }>>('notes.json', {});
for (const [tid, n] of Object.entries(notes)) {
  if (n.ai) await saveAiNotes(accountId, tid, n.ai);
  if (n.manual) await saveManualNote(accountId, tid, n.manual);
}
const settings = await readJson<Record<string, { autoReply?: boolean; needsHuman?: boolean; needsHumanReason?: string }>>(
  'threads.json',
  {},
);
for (const [tid, s] of Object.entries(settings)) await updateSettings(accountId, tid, s);
console.log(`Ghi chú: ${Object.keys(notes).length}, cài đặt: ${Object.keys(settings).length}`);

await pool.end();
