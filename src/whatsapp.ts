import QRCode from 'qrcode';
import {
  BufferJSON,
  Browsers,
  DisconnectReason,
  fetchLatestWaWebVersion,
  getContentType,
  initAuthCreds,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isLidUser,
  isPnUser,
  jidDecode,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
  makeWASocket,
  normalizeMessageContent,
  proto,
  type AuthenticationCreds,
  type Contact,
  type SignalDataTypeMap,
  type WAMessage,
  type WASocket,
} from 'baileys';
import { config } from './config.ts';
import { open, seal } from './crypto.ts';
import { pool, q, q1 } from './db.ts';
import { aiEnabled, ask, NotesSchema, NotesStageSchema, type AiNotes } from './ai.ts';
import { syncStageByPhone } from './funnel.ts';
import { remember, type EventIn, type PersonIn } from './memory.ts';
import { PARTIES } from './party.ts';
import { onLegalMessage } from './phap-nhan.ts';
import { overBudget } from './usage.ts';

/**
 * WhatsApp cá nhân của Trí, gắn vào app như Zalo — qua Baileys, KHÔNG CHÍNH THỨC.
 *
 * Chỉ để đọc và trả lời. WhatsApp khoá số mạnh tay hơn Zalo, nhất là khi nhắn cho
 * người lạ, nên cổng chỉ cho gửi vào hội thoại mà người kia đã nhắn trước
 * (`wa_chats.inbound`), có ghìm nhịp, và không có chỗ nào nhắn hàng loạt.
 *
 * Giống Zalo: một số chỉ có một phiên "thiết bị liên kết" của cổng này. Bị thay
 * (440, ai đó liên kết lại ở chỗ khác bằng cùng phiên) thì báo trạng thái, không
 * tự kết nối lại để giành nhau.
 */

export type WaState =
  | { kind: 'off' }
  | { kind: 'starting' }
  | { kind: 'logged_out'; reason: string }
  | { kind: 'awaiting_qr'; since: string; pairCode?: string }
  | { kind: 'connected'; phone: string; name: string; since: string }
  | { kind: 'kicked'; reason: string }
  | { kind: 'error'; message: string };

export type WaChat = {
  jid: string;
  isGroup: boolean;
  name: string;
  phone: string;
  lastAt: string;
  lastText: string;
  lastFromSelf: boolean;
  unread: number;
  canReply: boolean;
  /** agency | brand | ncc | khac | '' và tên công ty — như Zalo (party.ts). */
  party: string;
  partyOrg: string;
};

export type WaProfile = {
  jid: string;
  name: string;
  phone: string;
  isGroup: boolean;
  party: string;
  partyOrg: string;
  ai: AiNotes | null;
  aiUpdatedAt: string | null;
  manual: string;
};

export type WaMessage = {
  msgId: string;
  fromName: string;
  isSelf: boolean;
  text: string;
  by: string | null;
  at: string;
};

const log = (...a: unknown[]) => console.log('[whatsapp]', ...a);
const warn = (...a: unknown[]) => console.warn('[whatsapp]', ...a);

let state: WaState = { kind: 'starting' };
let sock: WASocket | null = null;
let qrPng: Buffer | null = null;
/** Có mã QR đầu tiên = socket đã sẵn sàng cho việc xin mã ghép bằng số điện thoại. */
let qrReady: (() => void) | null = null;
let pairCode = '';
let retry: NodeJS.Timeout | null = null;
let retries = 0;
/** Lần đóng kết nối này do mình chủ động (đăng xuất / tắt) — đừng tự nối lại. */
let closing = false;
const names = new Map<string, string>();
const groupNames = new Map<string, { name: string; at: number }>();
const sentAt: number[] = [];
const lastSentTo = new Map<string, number>();

/** Trần gửi: đủ cho trả lời tay, quá thấp để thành công cụ nhắn hàng loạt. */
const SEND_PER_HOUR = 40;
const SEND_GAP_MS = 1500;
/** Chỉ nạp tin cũ trong khoảng này khi liên kết lần đầu. */
const HISTORY_DAYS = 90;
/** Bộ nhớ chung chỉ nhận các ngày gần đây — đừng đổ cả năm chat gia đình vào. */
const MEMORY_DAYS = 14;

export function waState(): WaState {
  return state;
}

export function waQr(): Buffer | null {
  return state.kind === 'awaiting_qr' ? qrPng : null;
}

function setState(next: WaState): void {
  if (next.kind !== state.kind) log(`trạng thái: ${next.kind}${'reason' in next ? ` (${next.reason})` : ''}`);
  state = next;
}

// ── Phiên: khoá Signal + creds, mã hoá trong Postgres như phiên Zalo ────────────

async function readKey(key: string): Promise<unknown> {
  const row = await q1<{ value: string }>('SELECT value FROM wa_auth WHERE key = $1', [key]);
  if (!row) return null;
  try {
    return JSON.parse(open(row.value), BufferJSON.reviver);
  } catch {
    return null; // sai khoá / hỏng: coi như chưa có
  }
}

async function writeKey(key: string, value: unknown): Promise<void> {
  if (value == null) {
    await pool.query('DELETE FROM wa_auth WHERE key = $1', [key]);
    return;
  }
  await pool.query(
    `INSERT INTO wa_auth (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, seal(JSON.stringify(value, BufferJSON.replacer))],
  );
}

async function hasSession(): Promise<boolean> {
  const creds = (await readKey('creds')) as AuthenticationCreds | null;
  return !!creds?.registered || !!creds?.me;
}

async function authState() {
  const creds = ((await readKey('creds')) as AuthenticationCreds | null) ?? initAuthCreds();
  const keys = {
    get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
      const out: { [id: string]: SignalDataTypeMap[T] } = {};
      await Promise.all(
        ids.map(async (id) => {
          let v = await readKey(`${type}-${id}`);
          if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v as object);
          if (v) out[id] = v as SignalDataTypeMap[T];
        }),
      );
      return out;
    },
    set: async (data: { [T in keyof SignalDataTypeMap]?: { [id: string]: SignalDataTypeMap[T] | null } }) => {
      const tasks: Promise<void>[] = [];
      for (const type of Object.keys(data) as (keyof SignalDataTypeMap)[]) {
        for (const [id, v] of Object.entries(data[type] ?? {})) tasks.push(writeKey(`${type}-${id}`, v));
      }
      await Promise.all(tasks);
    },
  };
  return { creds, keys, saveCreds: () => writeKey('creds', creds) };
}

// Baileys đòi một logger kiểu pino; cổng chỉ cần cảnh báo và lỗi.
const quietLogger = {
  level: 'warn',
  child() {
    return quietLogger;
  },
  trace() {},
  debug() {},
  info() {},
  warn(obj: unknown, msg?: string) {
    // Chỉ cảnh báo lúc đang liên kết: đủ để biết vì sao quét không được, không làm ồn lúc chạy.
    if (state.kind === 'awaiting_qr' || state.kind === 'starting') console.warn('[whatsapp] baileys:', msg ?? obj);
  },
  error(obj: unknown, msg?: string) {
    if (msg) console.error('[whatsapp] baileys:', msg);
    else if (obj) console.error('[whatsapp] baileys:', obj instanceof Error ? obj.message : obj);
  },
};

// ── Kết nối ─────────────────────────────────────────────────────────────────

/** Khởi động: có phiên đã lưu thì tự vào lại; chưa có thì đợi Trí bấm "Kết nối". */
export async function startWhatsapp(): Promise<void> {
  if (!config.whatsapp) {
    setState({ kind: 'off' });
    return;
  }
  for (const r of await q<{ jid: string; name: string; notify: string }>('SELECT jid, name, notify FROM wa_contacts')) {
    const n = r.name || r.notify;
    if (n) names.set(r.jid, n);
  }
  if (await hasSession()) await connect();
  else setState({ kind: 'logged_out', reason: 'chưa liên kết' });
}

/** Bấm "Kết nối": mở phiên mới và hiện mã QR. */
export async function startWaLogin(): Promise<void> {
  if (!config.whatsapp) throw new Error('WhatsApp đang tắt (WHATSAPP=off)');
  if (state.kind === 'connected' || state.kind === 'awaiting_qr') return;
  await connect();
}

/**
 * Liên kết bằng số điện thoại thay cho quét QR: WhatsApp trả mã 8 ký tự, Trí nhập trên
 * điện thoại (Thiết bị đã liên kết › Liên kết thiết bị › Liên kết bằng số điện thoại).
 */
export async function waPairCode(phoneInput: string): Promise<string> {
  if (!config.whatsapp) throw new Error('WhatsApp đang tắt (WHATSAPP=off)');
  let digits = phoneInput.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `84${digits.slice(1)}`;
  if (!/^\d{10,15}$/.test(digits)) throw new Error('số điện thoại chưa đúng (vd 0912345678 hoặc +84912345678)');
  if (state.kind === 'connected') throw new Error('đã kết nối rồi');
  if (state.kind !== 'awaiting_qr' || !sock) {
    const ready = new Promise<void>((resolve) => (qrReady = resolve));
    await connect();
    await Promise.race([ready, new Promise((_, rej) => setTimeout(() => rej(new Error('WhatsApp chưa phản hồi, thử lại')), 20_000))]);
  }
  if (!sock) throw new Error('mất kết nối, thử lại');
  const code = await sock.requestPairingCode(digits);
  pairCode = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
  if (state.kind === 'awaiting_qr') setState({ ...state, pairCode });
  return pairCode;
}

async function connect(): Promise<void> {
  if (retry) clearTimeout(retry);
  retry = null;
  closing = false;
  // Đang có socket dở (vd bấm lại khi còn chờ QR): đóng nó trước, đừng mở hai kết nối.
  const old = sock;
  sock = null;
  old?.end(undefined);
  setState({ kind: 'starting' });
  const { creds, keys, saveCreds } = await authState();
  // Bản WhatsApp Web đóng sẵn trong Baileys cũ dần theo thời gian, và điện thoại từ chối
  // liên kết với bản quá cũ ("không thể liên kết thiết bị"). Hỏi bản mới nhất mỗi lần nối.
  const latest = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) }).catch(() => null);
  const s = makeWASocket({
    ...(latest?.version ? { version: latest.version } : {}),
    auth: { creds, keys: makeCacheableSignalKeyStore(keys, quietLogger) },
    logger: quietLogger,
    browser: Browsers.macOS('Desktop'),
    // Không báo "đang online": điện thoại vẫn nhận thông báo như bình thường.
    markOnlineOnConnect: false,
    syncFullHistory: false,
    getMessage: async () => undefined,
  });
  sock = s;

  s.ev.on('creds.update', () => void saveCreds().catch((e) => warn('lưu phiên hỏng:', (e as Error).message)));

  s.ev.on('connection.update', (u) => {
    if (sock !== s) return; // sự kiện của socket cũ
    if (u.qr) {
      void QRCode.toBuffer(u.qr, { width: 360, margin: 4 }).then((png) => {
        qrPng = png;
        setState({ kind: 'awaiting_qr', since: state.kind === 'awaiting_qr' ? state.since : new Date().toISOString(), ...(pairCode ? { pairCode } : {}) });
        qrReady?.();
        qrReady = null;
      });
    }
    if (u.connection === 'open') {
      retries = 0;
      qrPng = null;
      pairCode = '';
      const me = s.user;
      const phone = phoneOf(jidNormalizedUser(me?.id ?? ''));
      setState({ kind: 'connected', phone, name: me?.name ?? me?.notify ?? '', since: new Date().toISOString() });
    }
    if (u.connection === 'close') onClose(s, u.lastDisconnect?.error);
  });

  s.ev.on('messages.upsert', ({ messages, type }) => {
    for (const m of messages) void ingest(m, type === 'notify').catch((e) => warn('ghi tin hỏng:', (e as Error).message));
  });

  s.ev.on('messaging-history.set', ({ messages, contacts }) => {
    void saveContacts(contacts).then(async () => {
      const since = Date.now() - HISTORY_DAYS * 86_400_000;
      let n = 0;
      for (const m of messages) {
        if (tsOf(m) < since) continue;
        if (await ingest(m, false).catch(() => false)) n++;
      }
      if (n) log(`nạp ${n} tin cũ`);
    });
  });

  s.ev.on('contacts.upsert', (c) => void saveContacts(c));
  s.ev.on('contacts.update', (c) => void saveContacts(c as Contact[]));
}

function onClose(s: WASocket, err: unknown): void {
  sock = null;
  qrPng = null;
  const code = (err as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
  log(`kết nối đóng (${code ?? '?'}${err instanceof Error && err.message ? `: ${err.message}` : ''})`);
  if (code !== DisconnectReason.restartRequired) pairCode = '';
  if (closing) return;
  if (code === DisconnectReason.loggedOut) {
    void clearSession().then(() => setState({ kind: 'logged_out', reason: 'điện thoại đã gỡ liên kết' }));
    return;
  }
  if (code === DisconnectReason.connectionReplaced) {
    setState({ kind: 'kicked', reason: 'một phiên khác đã thay chỗ — bấm Kết nối lại nếu muốn lấy lại' });
    return;
  }
  if (code === DisconnectReason.forbidden) {
    setState({ kind: 'error', message: 'WhatsApp từ chối kết nối (403) — có thể số đang bị hạn chế, mở WhatsApp trên điện thoại kiểm tra' });
    return;
  }
  // 515 ngay sau khi quét QR là bình thường: WhatsApp bắt nối lại bằng phiên mới.
  if (code !== DisconnectReason.restartRequired && (state.kind === 'awaiting_qr' || (state.kind === 'starting' && !s.user && !s.authState.creds.registered))) {
    // Mã QR hết hạn mà chưa ai quét: dừng, đợi bấm lại thay vì xoay QR mãi.
    setState({ kind: 'logged_out', reason: 'mã QR hết hạn — bấm Kết nối để lấy mã mới' });
    return;
  }
  // 515 sau khi quét QR, hoặc rớt mạng: nối lại, giãn dần tới 5 phút.
  const wait = code === DisconnectReason.restartRequired ? 500 : Math.min(300_000, 5000 * 2 ** retries++);
  setState({ kind: 'starting' });
  retry = setTimeout(() => void connect().catch((e) => setState({ kind: 'error', message: (e as Error).message })), wait);
}

async function clearSession(): Promise<void> {
  await pool.query('DELETE FROM wa_auth');
}

/** Gỡ liên kết: báo WhatsApp xoá thiết bị này, xoá phiên. GIỮ tin nhắn. */
export async function waLogout(): Promise<void> {
  closing = true;
  if (retry) clearTimeout(retry);
  const s = sock;
  sock = null;
  if (s) await s.logout().catch(() => s.end(undefined));
  await clearSession();
  qrPng = null;
  setState({ kind: 'logged_out', reason: 'đã gỡ liên kết' });
}

/** Tắt tiến trình: đóng socket, giữ phiên để lần sau tự vào lại. */
export function stopWhatsapp(): void {
  closing = true;
  if (retry) clearTimeout(retry);
  sock?.end(undefined);
  sock = null;
}

// ── Nhận tin ────────────────────────────────────────────────────────────────

function tsOf(m: WAMessage): number {
  const t = m.messageTimestamp;
  const n = typeof t === 'number' ? t : t ? Number(t.toString()) : 0;
  return n ? n * 1000 : Date.now();
}

/** Số điện thoại từ jid: số VN ghi 0xxx như danh bạ Zalo, số nước ngoài ghi +mã nước. */
function phoneOf(jid: string): string {
  if (!isPnUser(jid)) return '';
  const user = jidDecode(jid)?.user ?? '';
  if (!/^\d{6,}$/.test(user)) return '';
  return user.startsWith('84') ? `0${user.slice(2)}` : `+${user}`;
}

/** Một người một hội thoại: đổi @lid sang số điện thoại khi biết, để không tách đôi. */
async function chatJidOf(raw: string, alt: string | undefined): Promise<string> {
  if (isJidGroup(raw)) return raw;
  if (isLidUser(raw)) {
    if (alt && isPnUser(alt)) return jidNormalizedUser(alt);
    const pn = await sock?.signalRepository.lidMapping.getPNForLID(raw).catch(() => null);
    if (pn) return jidNormalizedUser(pn);
  }
  return jidNormalizedUser(raw);
}

type Parsed = { text: string } | { edit: string; text: string } | { revoke: string } | null;

function parse(m: WAMessage): Parsed {
  const c = normalizeMessageContent(m.message);
  if (!c) return null;
  const type = getContentType(c);
  const cap = (label: string, caption?: string | null) => (caption ? `${label} ${caption}` : label);
  switch (type) {
    case 'conversation':
      return { text: c.conversation ?? '' };
    case 'extendedTextMessage':
      return { text: c.extendedTextMessage?.text ?? '' };
    case 'imageMessage':
      return { text: cap('[Ảnh]', c.imageMessage?.caption) };
    case 'videoMessage':
      return { text: cap(c.videoMessage?.gifPlayback ? '[GIF]' : '[Video]', c.videoMessage?.caption) };
    case 'audioMessage':
      return { text: '[Tin nhắn thoại]' };
    case 'documentMessage':
      return { text: cap('[File]', c.documentMessage?.fileName || c.documentMessage?.caption) };
    case 'documentWithCaptionMessage':
      return { text: cap('[File]', c.documentWithCaptionMessage?.message?.documentMessage?.fileName) };
    case 'stickerMessage':
      return { text: '[Sticker]' };
    case 'locationMessage':
    case 'liveLocationMessage':
      return { text: '[Vị trí]' };
    case 'contactMessage':
      return { text: cap('[Danh thiếp]', c.contactMessage?.displayName) };
    case 'contactsArrayMessage':
      return { text: '[Danh thiếp]' };
    case 'pollCreationMessage':
    case 'pollCreationMessageV2':
    case 'pollCreationMessageV3':
      return { text: cap('[Bình chọn]', (c.pollCreationMessage ?? c.pollCreationMessageV2 ?? c.pollCreationMessageV3)?.name) };
    case 'protocolMessage': {
      const p = c.protocolMessage;
      const id = p?.key?.id;
      if (!id) return null;
      if (p.type === proto.Message.ProtocolMessage.Type.REVOKE) return { revoke: id };
      const e = p.editedMessage;
      if (e) {
        const t = e.conversation ?? e.extendedTextMessage?.text ?? e.imageMessage?.caption ?? '';
        if (t) return { edit: id, text: t };
      }
      return null;
    }
    default:
      // Cảm xúc, khoá mã, trạng thái bình chọn, tin hệ thống: không phải tin để đọc.
      return null;
  }
}

async function ingest(m: WAMessage, live: boolean): Promise<boolean> {
  const raw = m.key.remoteJid ?? '';
  const id = m.key.id ?? '';
  if (!raw || !id || isJidBroadcast(raw) || isJidNewsletter(raw) || raw === 'status@broadcast') return false;
  const parsed = parse(m);
  if (!parsed) return false;
  const jid = await chatJidOf(raw, m.key.remoteJidAlt);

  if ('revoke' in parsed) {
    await pool.query(`UPDATE wa_messages SET text = '[Tin đã thu hồi]' WHERE jid = $1 AND msg_id = $2`, [jid, parsed.revoke]);
    return false;
  }
  if ('edit' in parsed) {
    await pool.query('UPDATE wa_messages SET text = $3 WHERE jid = $1 AND msg_id = $2', [jid, parsed.edit, `${parsed.text} (đã sửa)`]);
    return false;
  }
  if (!parsed.text.trim()) return false;

  const isGroup = !!isJidGroup(jid);
  const isSelf = !!m.key.fromMe;
  // Người gửi trong nhóm thường đến dưới dạng @lid: đổi sang số khi biết, để có tên / số mà hiện.
  const fromRaw = isGroup ? (m.key.participant || m.key.participantAlt || '') : isSelf ? '' : jid;
  const from = fromRaw ? (isGroup ? await chatJidOf(fromRaw, m.key.participantAlt) : jidNormalizedUser(fromRaw)) : '';
  if (!isSelf && m.pushName && from) rememberName(from, '', m.pushName);
  const fromName = isSelf ? '' : names.get(from) || m.pushName || phoneOf(from);
  const name = isGroup ? await groupName(jid) : isSelf ? '' : names.get(jid) || m.pushName || '';
  const at = new Date(tsOf(m)).toISOString();

  const fresh = await saveMessage({ jid, msgId: id, from, fromName, isSelf, text: parsed.text, by: null, at }, isGroup, name, live);
  if (fresh && !isGroup) noteForMemory();
  if (fresh && live) {
    // Như Zalo: MST / tên công ty trong tin → Pháp nhân; khách 1-1 nhắn → AI ghi chú lại hồ sơ.
    onLegalMessage({ threadId: jid, text: parsed.text });
    if (!isSelf && !isGroup) scheduleNotes(jid);
  }
  return fresh;
}

async function saveMessage(
  msg: { jid: string; msgId: string; from: string; fromName: string; isSelf: boolean; text: string; by: string | null; at: string },
  isGroup: boolean,
  name: string,
  live: boolean,
): Promise<boolean> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const ins = await c.query(
      `INSERT INTO wa_messages (jid, msg_id, from_jid, from_name, is_self, text, sent_by, at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (jid, msg_id) DO UPDATE SET sent_by = coalesce(EXCLUDED.sent_by, wa_messages.sent_by)
       RETURNING (xmax = 0) AS fresh`,
      [msg.jid, msg.msgId, msg.from, msg.fromName, msg.isSelf, msg.text, msg.by, msg.at],
    );
    const fresh = !!ins.rows[0]?.fresh;
    if (fresh) {
      // Như threads của Zalo: tin backfill cũ hơn không đè tin cuối.
      await c.query(
        `INSERT INTO wa_chats (jid, is_group, name, last_at, last_text, last_from_self, unread, inbound)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (jid) DO UPDATE SET
           name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE wa_chats.name END,
           last_text = CASE WHEN EXCLUDED.last_at >= wa_chats.last_at THEN EXCLUDED.last_text ELSE wa_chats.last_text END,
           last_from_self = CASE WHEN EXCLUDED.last_at >= wa_chats.last_at THEN EXCLUDED.last_from_self ELSE wa_chats.last_from_self END,
           last_at = GREATEST(wa_chats.last_at, EXCLUDED.last_at),
           unread = CASE WHEN EXCLUDED.last_from_self AND EXCLUDED.last_at >= wa_chats.last_at THEN 0
                         ELSE wa_chats.unread + EXCLUDED.unread END,
           inbound = wa_chats.inbound OR EXCLUDED.inbound`,
        [msg.jid, isGroup, name, msg.at, msg.text.slice(0, 300), msg.isSelf, live && !msg.isSelf ? 1 : 0, !msg.isSelf],
      );
    }
    await c.query('COMMIT');
    return fresh;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

function rememberName(jid: string, name: string, notify: string): void {
  const best = name || notify;
  if (!best || names.get(jid) === best) return;
  // Tên trong danh bạ thắng tên họ tự đặt.
  if (!name && names.has(jid)) return;
  names.set(jid, best);
  void pool
    .query(
      `INSERT INTO wa_contacts (jid, name, notify) VALUES ($1, $2, $3)
       ON CONFLICT (jid) DO UPDATE SET name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE wa_contacts.name END,
         notify = CASE WHEN EXCLUDED.notify <> '' THEN EXCLUDED.notify ELSE wa_contacts.notify END, updated_at = now()`,
      [jid, name, notify],
    )
    .then(() => pool.query(`UPDATE wa_chats SET name = $2 WHERE jid = $1 AND NOT is_group`, [jid, best]))
    .catch(() => {});
}

async function saveContacts(list: Partial<Contact>[]): Promise<void> {
  for (const c of list) {
    const pn = c.phoneNumber && isPnUser(c.phoneNumber) ? c.phoneNumber : c.id && isPnUser(c.id) ? c.id : '';
    const jid = pn ? jidNormalizedUser(pn) : c.id ? jidNormalizedUser(c.id) : '';
    if (!jid || isJidGroup(jid)) continue;
    rememberName(jid, c.name ?? '', c.notify ?? c.verifiedName ?? '');
  }
}

async function groupName(jid: string): Promise<string> {
  const hit = groupNames.get(jid);
  if (hit && Date.now() - hit.at < 3_600_000) return hit.name;
  const meta = await sock?.groupMetadata(jid).catch(() => null);
  const name = meta?.subject ?? hit?.name ?? '';
  groupNames.set(jid, { name, at: Date.now() });
  return name;
}

// ── Gửi ─────────────────────────────────────────────────────────────────────

export type WaSendResult = { ok: true; msgId: string } | { ok: false; error: string };

// Đuôi file → mimetype để WhatsApp hiện đúng biểu tượng / xem trước được.
const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip', txt: 'text/plain', csv: 'text/csv', mp4: 'video/mp4', mov: 'video/quicktime',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
};

export type WaFile = { name: string; data: Buffer };

export async function waSend(jid: string, text: string, file?: WaFile): Promise<WaSendResult> {
  const body = text.trim();
  if (!body && !file) return { ok: false, error: 'tin trống' };
  if (body.length > 4000) return { ok: false, error: 'tin quá dài (tối đa 4000 ký tự)' };
  if (!config.inboxSend) return { ok: false, error: 'cổng đang ở chế độ chỉ xem (INBOX_SEND=false)' };
  const s = sock;
  if (!s || state.kind !== 'connected') return { ok: false, error: 'WhatsApp chưa kết nối' };
  const chat = await q1<{ is_group: boolean; name: string; inbound: boolean }>('SELECT is_group, name, inbound FROM wa_chats WHERE jid = $1', [jid]);
  // Luật của kênh này: chỉ trả lời người đã nhắn mình. Không mở lời với người lạ.
  if (!chat?.inbound) return { ok: false, error: 'chỉ trả lời được hội thoại mà người kia đã nhắn trước' };
  const now = Date.now();
  while (sentAt.length && now - sentAt[0]! > 3_600_000) sentAt.shift();
  if (sentAt.length >= SEND_PER_HOUR) return { ok: false, error: `đã gửi ${SEND_PER_HOUR} tin trong 1 giờ — đợi chút cho an toàn số` };
  if (now - (lastSentTo.get(jid) ?? 0) < SEND_GAP_MS) return { ok: false, error: 'gửi nhanh quá, đợi 1–2 giây' };
  lastSentTo.set(jid, now);
  sentAt.push(now);
  try {
    const ext = file?.name.split('.').pop()?.toLowerCase() ?? '';
    const isImg = !!file && /^(jpe?g|png|webp)$/.test(ext);
    const sent = !file
      ? await s.sendMessage(jid, { text: body })
      : isImg
        ? await s.sendMessage(jid, { image: file.data, caption: body || undefined })
        : await s.sendMessage(jid, { document: file.data, fileName: file.name, mimetype: MIME[ext] ?? 'application/octet-stream', caption: body || undefined });
    const msgId = sent?.key.id ?? `local-${now}`;
    const shown = !file ? body : `${isImg ? '[Ảnh]' : `[File] ${file.name}`}${body ? ` ${body}` : ''}`;
    await saveMessage(
      { jid, msgId, from: '', fromName: '', isSelf: true, text: shown, by: 'inbox', at: new Date(tsOf(sent ?? ({} as WAMessage))).toISOString() },
      chat.is_group,
      '',
      false,
    );
    if (!chat.is_group) noteForMemory();
    return { ok: true, msgId };
  } catch (err) {
    sentAt.pop();
    return { ok: false, error: (err as Error).message || 'gửi không được' };
  }
}

// ── Đọc cho trang web ────────────────────────────────────────────────────────

export async function waChats(search = '', limit = 200): Promise<WaChat[]> {
  const like = search.trim() ? `%${search.trim().toLowerCase()}%` : null;
  const rows = await q<{ jid: string; is_group: boolean; name: string; last_at: string; last_text: string; last_from_self: boolean; unread: number; inbound: boolean; party: string; party_org: string }>(
    `SELECT c.jid, c.is_group, c.name, c.last_at, c.last_text, c.last_from_self, c.unread, c.inbound, c.party, c.party_org
     FROM wa_chats c
     WHERE $1::text IS NULL OR lower(c.name) LIKE $1 OR c.jid LIKE $1
        OR EXISTS (SELECT 1 FROM wa_messages m WHERE m.jid = c.jid AND lower(m.text) LIKE $1)
     ORDER BY c.last_at DESC LIMIT $2`,
    [like, limit],
  );
  return rows.map((r) => ({
    jid: r.jid,
    isGroup: r.is_group,
    name: r.name || names.get(r.jid) || phoneOf(r.jid) || 'Không rõ tên',
    phone: phoneOf(r.jid),
    lastAt: r.last_at,
    lastText: r.last_text,
    lastFromSelf: r.last_from_self,
    unread: r.unread,
    canReply: r.inbound,
    party: r.party,
    partyOrg: r.party_org,
  }));
}

export async function waMessages(jid: string, limit = 200): Promise<WaMessage[]> {
  const rows = await q<{ msg_id: string; from_name: string; is_self: boolean; text: string; sent_by: string | null; at: string }>(
    `SELECT * FROM (SELECT msg_id, from_name, is_self, text, sent_by, at FROM wa_messages WHERE jid = $1 ORDER BY at DESC LIMIT $2) x ORDER BY at`,
    [jid, limit],
  );
  return rows.map((r) => ({ msgId: r.msg_id, fromName: r.from_name, isSelf: r.is_self, text: r.text, by: r.sent_by, at: r.at }));
}

export async function waMarkRead(jid: string): Promise<void> {
  await pool.query('UPDATE wa_chats SET unread = 0 WHERE jid = $1', [jid]);
}

export async function waUnread(): Promise<number> {
  return (await q1<{ n: number }>('SELECT coalesce(sum(unread), 0)::int AS n FROM wa_chats'))?.n ?? 0;
}

// ── Hồ sơ khách: phân loại, ghi chú AI, ghi chú tay (giống Zalo) ─────────────

function chatName(jid: string, stored: string): string {
  return stored || names.get(jid) || phoneOf(jid) || 'Không rõ tên';
}

export async function waProfile(jid: string): Promise<WaProfile | null> {
  const r = await q1<{ is_group: boolean; name: string; party: string; party_org: string; ai_notes: unknown; ai_updated_at: string | null; manual_note: string }>(
    'SELECT is_group, name, party, party_org, ai_notes, ai_updated_at, manual_note FROM wa_chats WHERE jid = $1',
    [jid],
  );
  if (!r) return null;
  const ai = NotesSchema.safeParse(r.ai_notes);
  return {
    jid,
    name: chatName(jid, r.name),
    phone: phoneOf(jid),
    isGroup: r.is_group,
    party: r.party,
    partyOrg: r.party_org,
    ai: ai.success ? ai.data : null,
    aiUpdatedAt: r.ai_updated_at,
    manual: r.manual_note,
  };
}

const ORG_KIND: Record<string, string | undefined> = { agency: 'agency', brand: 'brand', ncc: 'ncc' };

/** Như setParty của Zalo: lưu trên hội thoại và chép người + công ty sang Bộ nhớ chung. */
export async function waSetParty(jid: string, party: string, org: string): Promise<WaProfile | null> {
  const p = (PARTIES as readonly string[]).includes(party) ? party : '';
  const o = org.trim().slice(0, 120);
  const res = await pool.query('UPDATE wa_chats SET party = $2, party_org = $3 WHERE jid = $1', [jid, p, o]);
  if (!res.rowCount) return null;
  const prof = await waProfile(jid);
  if (prof && (p || o)) {
    await remember({
      orgs: o ? [{ name: o, kind: ORG_KIND[p], tags: p ? [p] : [] }] : [],
      people: !prof.isGroup && (prof.phone || prof.name) ? [{ name: prof.name, phone: prof.phone, org: o || undefined, tags: p ? [p] : [] }] : [],
    }).catch((e) => warn('phân loại → Bộ nhớ chung hỏng:', (e as Error).message));
  }
  return prof;
}

export async function waSetManual(jid: string, text: string): Promise<WaProfile | null> {
  await pool.query('UPDATE wa_chats SET manual_note = $2 WHERE jid = $1', [jid, text.slice(0, 4000)]);
  return waProfile(jid);
}

function viTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
}

/**
 * Ghi chú AI cho một hội thoại 1-1, cùng mẫu với Zalo (ai.ts NotesStageSchema): tóm tắt, tên,
 * SĐT, email, công ty, nhu cầu, việc cần làm, nhãn — rồi chép sang Bộ nhớ chung và đẩy bước Phễu.
 */
export async function waRefreshNotes(jid: string): Promise<WaProfile | null> {
  const prof = await waProfile(jid);
  if (!prof) return null;
  if (prof.isGroup) throw new Error('nhóm không có ghi chú AI');
  if (!aiEnabled()) throw new Error('AI đang tắt');
  const msgs = await waMessages(jid, 80);
  if (!msgs.length) throw new Error('chưa có tin để đọc');
  const lines = msgs.map((m) => `[${viTime(m.at)}] ${m.isSelf ? 'Mình' : 'Khách'}: ${m.text}`);
  const head = `Chat WhatsApp 1-1 với "${prof.name}"${prof.phone ? `\nSố WhatsApp của khách: ${prof.phone}` : ''}` +
    (prof.manual ? `\nGhi chú của mình về khách: ${prof.manual}` : '');
  const ai = await ask(
    NotesStageSchema,
    `${head}\n<hoi_thoai>\n${lines.join('\n')}\n</hoi_thoai>\n\nGhi chú hiện có (cập nhật, đừng làm mất thông tin cũ còn đúng):\n${JSON.stringify(prof.ai)}\n\n` +
      'Cập nhật hồ sơ khách từ hội thoại trên. Chỉ ghi điều khách thật sự nói ra, không suy đoán. ' +
      'Trường không có thông tin thì để null hoặc mảng rỗng.',
    'low',
    { usage: { purpose: 'notes', threadId: jid } },
  );
  const { stage, stageWhy, ...notes } = ai;
  await pool.query('UPDATE wa_chats SET ai_notes = $2, ai_updated_at = now() WHERE jid = $1', [jid, JSON.stringify(notes)]);

  // Người này trong Bộ nhớ chung: khớp theo số WhatsApp, AI chỉ điền ô còn trống.
  const phone = prof.phone || notes.phone || '';
  if (phone || notes.email) {
    await remember({
      people: [{
        name: notes.name || prof.name,
        phone,
        email: notes.email ?? undefined,
        org: notes.company || prof.partyOrg || undefined,
        tags: notes.tags.slice(0, 5).map((t) => t.toLowerCase()),
      }],
    }).catch((e) => warn('ghi chú → Bộ nhớ chung hỏng:', (e as Error).message));
    if (phone) await syncStageByPhone(phone, stage, stageWhy).catch((e) => warn('phễu:', (e as Error).message));
  }
  return waProfile(jid);
}

const noteTimers = new Map<string, NodeJS.Timeout>();

/** Khách hay nhắn vài tin liền: đợi họ ngừng gõ (AI_DEBOUNCE_MS) rồi ghi chú một lần. */
function scheduleNotes(jid: string): void {
  if (!aiEnabled() || !config.aiNotes) return;
  clearTimeout(noteTimers.get(jid));
  noteTimers.set(
    jid,
    setTimeout(() => {
      noteTimers.delete(jid);
      void (async () => {
        if (await overBudget()) return;
        await waRefreshNotes(jid);
      })().catch((e) => warn('ghi chú AI hỏng:', (e as Error).message));
    }, config.aiDebounceMs),
  );
}

// ── Bộ nhớ chung ─────────────────────────────────────────────────────────────

let memTimer: NodeJS.Timeout | null = null;

/** Gom lại: một tin mới → 20 giây sau ghi cả lượt, không ghi từng tin. */
function noteForMemory(): void {
  if (memTimer) return;
  memTimer = setTimeout(() => {
    memTimer = null;
    void syncMemory().catch((e) => warn('ghi Bộ nhớ chung hỏng:', (e as Error).message));
  }, 20_000);
}

/**
 * Mỗi người, mỗi ngày có chat 1-1 = một dòng `whatsapp` trong Bộ nhớ chung
 * (key whatsapp:<số>:<ngày>, chạy lại không trùng). Chỉ ghi số đếm và một câu
 * cuối ngắn, không chép cả hội thoại.
 */
export async function syncMemory(): Promise<number> {
  const rows = await q<{ jid: string; name: string; day: string; n_in: number; n_out: number; last_at: string; last_in: string | null }>(
    `SELECT m.jid, c.name, to_char(m.at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
            count(*) FILTER (WHERE NOT m.is_self)::int AS n_in, count(*) FILTER (WHERE m.is_self)::int AS n_out,
            max(m.at) AS last_at,
            (array_agg(m.text ORDER BY m.at DESC) FILTER (WHERE NOT m.is_self))[1] AS last_in
     FROM wa_messages m JOIN wa_chats c ON c.jid = m.jid AND NOT c.is_group
     WHERE m.at > now() - make_interval(days => $1)
     GROUP BY m.jid, c.name, day`,
    [MEMORY_DAYS],
  );
  const people: PersonIn[] = [];
  const events: EventIn[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const phone = phoneOf(r.jid);
    const name = r.name || names.get(r.jid) || '';
    // Không có số, không có tên: không biết là ai, bỏ.
    const ref = phone || name;
    if (!ref) continue;
    if (!seen.has(r.jid)) {
      seen.add(r.jid);
      people.push({ name: name || phone, phone });
    }
    const parts = [r.n_in && `họ ${r.n_in}`, r.n_out && `anh ${r.n_out}`].filter(Boolean).join(', ');
    events.push({
      person: ref,
      kind: 'whatsapp',
      title: `Chat WhatsApp: ${r.n_in + r.n_out} tin (${parts})`,
      body: r.last_in ? `Tin cuối của họ: ${r.last_in.slice(0, 140)}` : '',
      at: r.last_at,
      key: `whatsapp:${phone || r.jid}:${r.day}`,
    });
  }
  if (!events.length) return 0;
  const res = await remember({ people, events });
  return res.events;
}
