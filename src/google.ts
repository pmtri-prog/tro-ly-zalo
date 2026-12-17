import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import * as cheerio from 'cheerio';
import { config } from './config.ts';
import { open, seal } from './crypto.ts';
import { q, q1 } from './db.ts';

/**
 * Gmail + Google Calendar của chủ máy, gọi thẳng Google API (không qua Claude).
 *
 * Ba điều quyết định thiết kế:
 *   1. OAuth kiểu "Desktop app": trình duyệt quay về http://127.0.0.1:<PORT>/oauth/google/callback.
 *      Google chỉ cho địa chỉ loopback với loại client này, nên bấm "Kết nối" phải
 *      làm TRÊN MÁY chạy cổng, không làm qua Tailscale từ điện thoại được.
 *   2. Chỉ giữ refresh token, mã hoá bằng SESSION_KEY (crypto.ts) trong app_state.
 *      Access token sống trong RAM, hết hạn thì xin lại.
 *   3. Không thư viện googleapis: vài endpoint REST, gọi bằng fetch.
 *
 * Hộp thư và lịch được đọc lại định kỳ (GOOGLE_POLL_MIN) vào một bản trong RAM;
 * trang web đọc bản đó, nên mở trang không làm tốn lượt gọi Google.
 *
 * Nối được nhiều tài khoản (ban@congty.com, sales@congty.com…). Tài khoản đầu tiên là tài khoản chính:
 * hàm nào không nói rõ `who` (email) thì dùng nó — Phễu, lịch ActivOS vẫn chạy như cũ.
 */

const TZ = 'Asia/Ho_Chi_Minh';
// Tài khoản chính ở khoá cũ 'google_oauth'; các tài khoản thêm ở 'google_oauth:<email>'.
const STATE_KEY = 'google_oauth';
// gmail.modify: đọc, đánh dấu đã đọc, gửi / trả lời (không xoá vĩnh viễn được).
// calendar.events: xem, tạo, trả lời lời mời trên các lịch của mình.
const SCOPES = ['https://www.googleapis.com/auth/gmail.modify', 'https://www.googleapis.com/auth/calendar.events'];

export type MailThread = {
  id: string;
  from: string;
  subject: string;
  snippet: string;
  at: string;
  unread: boolean;
  count: number;
};

export type MailMessage = {
  id: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  at: string;
  body: string;
  fromMe: boolean;
};

export type CalEvent = {
  id: string;
  title: string;
  start: string; // ISO, hoặc YYYY-MM-DD với sự kiện cả ngày
  end: string;
  allDay: boolean;
  location: string;
  meet: string;
  link: string;
  organizer: string;
  attendees: number;
  /** Lời mời mình chưa trả lời: needsAction. Không phải khách mời: ''. */
  myResponse: string;
};

type Stored = { refresh: string; email: string };

type Acct = Stored & {
  key: string;
  access: { token: string; exp: number } | null;
  inbox: MailThread[];
  // Tổng số trong hộp thư đến theo nhãn INBOX của Gmail (danh sách chỉ giữ 30 thread mới nhất).
  inboxCount: { threads: number; unread: number; messages: number } | null;
  events: CalEvent[];
  syncedAt: string | null;
  error: string | null;
  syncing: Promise<void> | null;
  // threadId → historyId + bản tóm tắt: thread không đổi thì khỏi hỏi lại Google.
  threadCache: Map<string, { historyId: string; t: MailThread }>;
};

const accts: Acct[] = [];
// Lỗi lúc bấm Kết nối (chưa có tài khoản nào để gắn vào).
let connectError: string | null = null;

function newAcct(s: Stored, key: string): Acct {
  return { ...s, key, access: null, inbox: [], inboxCount: null, events: [], syncedAt: null, error: null, syncing: null, threadCache: new Map() };
}

/** Tài khoản theo email; không nói hoặc không khớp → tài khoản chính. */
function pick(who?: string | null): Acct | undefined {
  const w = (who ?? '').trim().toLowerCase();
  return (w && accts.find((a) => a.email.toLowerCase() === w)) || accts[0];
}

function must(who?: string | null): Acct {
  const a = pick(who);
  if (!a) throw new Error('chưa kết nối Google');
  return a;
}
// state OAuth đang chờ (chống CSRF), sống 10 phút.
const pending = new Map<string, { verifier: string; redirect: string; exp: number }>();

export function googleConfigured(): boolean {
  return !!(config.googleClientId && config.googleClientSecret);
}

const unreadOf = (a: Acct) => a.inboxCount?.unread ?? a.inbox.filter((t) => t.unread).length;

export function googleStatus(who?: string | null) {
  const a = pick(who);
  return {
    configured: googleConfigured(),
    connected: !!a,
    email: a?.email ?? null,
    syncedAt: a?.syncedAt ?? null,
    error: a ? a.error : connectError,
    unread: a ? unreadOf(a) : 0,
    inboxCount: a?.inboxCount ?? null,
    accounts: accts.map((x) => ({
      email: x.email,
      unread: unreadOf(x),
      invites: x.events.filter((e) => e.myResponse === 'needsAction').length,
      error: x.error,
    })),
  };
}

// ── OAuth ───────────────────────────────────────────────────────────────────

/** Link đăng nhập Google. `host` = Host của trang đang mở, để quay về đúng chỗ có cookie. */
export function authUrl(host: string | undefined): string {
  if (!googleConfigured()) throw new Error('chưa đặt GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env');
  const h = (host ?? '').split(':')[0];
  const redirect = `http://${h === 'localhost' ? 'localhost' : '127.0.0.1'}:${config.port}/oauth/google/callback`;
  const state = randomBytes(16).toString('hex');
  const verifier = randomBytes(32).toString('base64url');
  for (const [k, v] of pending) if (v.exp < Date.now()) pending.delete(k);
  pending.set(state, { verifier, redirect, exp: Date.now() + 10 * 60_000 });
  const p = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    // consent: luôn hỏi lại để Google chắc chắn trả refresh token (lần thứ hai trở đi nó hay bỏ).
    // select_account: cho chọn tài khoản, không thì Google tự lấy tài khoản đang đăng nhập.
    prompt: 'consent select_account',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export function setConnectError(msg: string): void {
  connectError = msg;
}

export async function handleCallback(state: string, code: string): Promise<string> {
  const p = pending.get(state);
  pending.delete(state);
  if (!p || p.exp < Date.now()) throw new Error('phiên đăng nhập Google đã hết hạn, bấm Kết nối lại');
  const tok = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: p.redirect,
    code_verifier: p.verifier,
  });
  // Màn hình đồng ý cho bỏ tick từng quyền: thiếu quyền nào thì nói rõ, đừng để lỗi 403 mơ hồ.
  const granted = new Set(String(tok.scope ?? '').split(' '));
  const missing = SCOPES.filter((sc) => !granted.has(sc)).map((sc) => (sc.includes('gmail') ? 'Gmail' : 'Lịch'));
  if (missing.length) throw new Error(`bạn chưa tick quyền ${missing.join(' và ')} trên màn hình Google — bấm Kết nối lại và tick đủ các ô`);
  if (!tok.refresh_token) throw new Error('Google không trả refresh token — gỡ quyền app ở myaccount.google.com/permissions rồi kết nối lại');
  // Gọi thẳng bằng access token mới: chưa biết đây là tài khoản nào.
  const pres = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${tok.access_token}` },
  });
  if (!pres.ok) throw new Error(`không đọc được hộp thư Gmail (${pres.status})`);
  const profile = (await pres.json()) as { emailAddress: string };
  const s: Stored = { refresh: tok.refresh_token, email: profile.emailAddress };
  // Kết nối lại tài khoản đã có → thay token tại chỗ; tài khoản mới → thêm vào cuối.
  let a = accts.find((x) => x.email.toLowerCase() === s.email.toLowerCase());
  if (a) {
    a.refresh = s.refresh;
    a.threadCache.clear();
    a.error = null;
  } else {
    a = newAcct(s, accts.some((x) => x.key === STATE_KEY) ? `${STATE_KEY}:${s.email.toLowerCase()}` : STATE_KEY);
    accts.push(a);
  }
  a.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  await q(
    `INSERT INTO app_state (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [a.key, seal(JSON.stringify({ refresh: a.refresh, email: a.email }))],
  );
  connectError = null;
  void syncGoogle(a.email);
  return a.email;
}

function forget(a: Acct): Promise<unknown> {
  const i = accts.indexOf(a);
  if (i >= 0) accts.splice(i, 1);
  return q('DELETE FROM app_state WHERE key = $1', [a.key]);
}

export async function disconnect(who?: string | null): Promise<void> {
  const a = pick(who);
  if (!a) return;
  await forget(a);
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(a.refresh)}`, { method: 'POST' }).catch(() => {});
}

async function tokenRequest(params: Record<string, string>, owner?: Acct) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) {
    // invalid_grant = refresh token bị thu hồi / hết hạn (app External ở chế độ Testing: 7 ngày).
    if (data.error === 'invalid_grant' && owner) {
      await forget(owner);
      connectError = `Google đã thu hồi quyền của ${owner.email} (hoặc token hết hạn) — bấm Kết nối Google lại`;
      throw new Error(connectError);
    }
    throw new Error(`Google token: ${data.error_description ?? data.error ?? res.status}`);
  }
  return data as { access_token: string; expires_in: number; refresh_token?: string; scope?: string };
}

async function accessToken(a: Acct): Promise<string> {
  if (a.access && a.access.exp > Date.now()) return a.access.token;
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: a.refresh }, a);
  a.access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  return a.access.token;
}

/** `who` = email tài khoản; bỏ trống = tài khoản chính. */
export async function gfetch(url: string, init: { method?: string; body?: unknown } = {}, who?: string | null): Promise<unknown> {
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${await accessToken(must(who))}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = (await res.json().catch(() => ({}))) as any;
  if (!res.ok) throw new Error(`Google ${res.status}: ${data?.error?.message ?? res.statusText}`);
  return data;
}

// ── Gmail ───────────────────────────────────────────────────────────────────

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me';

type GPart = { mimeType?: string; body?: { data?: string }; parts?: GPart[]; headers?: { name: string; value: string }[] };
type GMsg = { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: GPart };

const header = (m: GMsg, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

/** "Nguyễn Văn A <a@x.com>" → "Nguyễn Văn A". */
function shortName(from: string): string {
  const m = /^\s*"?([^"<]+?)"?\s*<.+>\s*$/.exec(from);
  return (m?.[1] ?? from).trim();
}

function addrOf(s: string): string {
  return (/<([^>]+)>/.exec(s)?.[1] ?? s).trim().toLowerCase();
}

async function readInbox(a: Acct): Promise<MailThread[]> {
  return (await listThreads(a, 'in:inbox', 30)).threads;
}

async function readInboxCount(a: Acct) {
  const l = (await gfetch(`${GMAIL}/labels/INBOX`, {}, a.email)) as { threadsTotal?: number; threadsUnread?: number; messagesTotal?: number };
  return { threads: l.threadsTotal ?? 0, unread: l.threadsUnread ?? 0, messages: l.messagesTotal ?? 0 };
}

/** Tìm thư bằng cú pháp ô tìm của Gmail (from:, subject:, older_than:, before:…), cả thư cũ đã lưu trữ. */
export async function searchMail(query: string, who?: string | null): Promise<{ threads: MailThread[]; total: number }> {
  const qs = query.trim().slice(0, 300);
  if (!qs) return { threads: [], total: 0 };
  return listThreads(must(who), qs, 30);
}

/** `total` = resultSizeEstimate của Gmail — ước lượng, không chính xác tuyệt đối khi kết quả lớn. */
async function listThreads(a: Acct, query: string, max: number): Promise<{ threads: MailThread[]; total: number }> {
  const list = (await gfetch(`${GMAIL}/threads?maxResults=${max}&q=${encodeURIComponent(query)}`, {}, a.email)) as {
    threads?: { id: string; historyId: string }[];
    resultSizeEstimate?: number;
  };
  const out: MailThread[] = [];
  for (const t of list.threads ?? []) {
    const hit = a.threadCache.get(t.id);
    if (hit && hit.historyId === t.historyId) {
      out.push(hit.t);
      continue;
    }
    const full = (await gfetch(
      `${GMAIL}/threads/${t.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
      {},
      a.email,
    )) as { messages: GMsg[] };
    const msgs = full.messages ?? [];
    const last = msgs[msgs.length - 1];
    if (!last) continue;
    // Người gửi = tin cuối không phải của mình (mình vừa trả lời thì vẫn hiện tên khách).
    const other = [...msgs].reverse().find((m) => addrOf(header(m, 'From')) !== a.email.toLowerCase()) ?? last;
    const item: MailThread = {
      id: t.id,
      from: shortName(header(other, 'From')),
      subject: header(msgs[0]!, 'Subject') || '(không tiêu đề)',
      snippet: decodeEntities(last.snippet ?? ''),
      at: new Date(Number(last.internalDate ?? Date.now())).toISOString(),
      unread: msgs.some((m) => m.labelIds?.includes('UNREAD')),
      count: msgs.length,
    };
    a.threadCache.set(t.id, { historyId: t.historyId, t: item });
    out.push(item);
  }
  return { threads: out, total: Math.max(list.resultSizeEstimate ?? 0, out.length) };
}

function decodeEntities(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e] ?? _);
}

function partText(p: GPart, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return Buffer.from(p.body.data, 'base64url').toString('utf8');
  for (const c of p.parts ?? []) {
    const t = partText(c, mime);
    if (t) return t;
  }
  return null;
}

function bodyOf(m: GMsg): string {
  if (!m.payload) return m.snippet ?? '';
  let text = partText(m.payload, 'text/plain');
  if (!text) {
    const html = partText(m.payload, 'text/html');
    if (html) {
      const $ = cheerio.load(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d)>/gi, '\n'));
      $('style, script, head').remove();
      text = $.root().text();
    }
  }
  // Cắt phần trích dẫn thư cũ: "Vào … đã viết:" / "On … wrote:" và các dòng "> …".
  const lines = (text ?? m.snippet ?? '').replace(/\r/g, '').split('\n');
  const cut = lines.findIndex((l) => /^\s*(On|Vào) .{5,200}(wrote|đã viết):\s*$/.test(l) || /^-{2,}\s*(Original Message|Forwarded message)/i.test(l));
  return (cut > 0 ? lines.slice(0, cut) : lines)
    .filter((l) => !l.startsWith('>'))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function getMailThread(id: string, who?: string | null): Promise<{ subject: string; messages: MailMessage[] }> {
  const a = must(who);
  const t = (await gfetch(`${GMAIL}/threads/${encodeURIComponent(id)}?format=full`, {}, a.email)) as { messages: GMsg[] };
  const me = a.email.toLowerCase();
  const messages = (t.messages ?? []).map((m) => ({
    id: m.id,
    from: header(m, 'From'),
    to: header(m, 'To'),
    cc: header(m, 'Cc'),
    subject: header(m, 'Subject'),
    at: new Date(Number(m.internalDate ?? 0)).toISOString(),
    body: bodyOf(m),
    fromMe: addrOf(header(m, 'From')) === me,
  }));
  // Mở thread = đã đọc, giống Gmail.
  if ((t.messages ?? []).some((m) => m.labelIds?.includes('UNREAD'))) {
    await gfetch(`${GMAIL}/threads/${encodeURIComponent(id)}/modify`, { method: 'POST', body: { removeLabelIds: ['UNREAD'] } }, a.email);
    const hit = a.threadCache.get(id);
    if (hit) hit.t.unread = false;
    a.inbox = a.inbox.map((x) => (x.id === id ? { ...x, unread: false } : x));
  }
  return { subject: messages[0]?.subject ?? '', messages };
}

/** Tiêu đề có dấu phải bọc kiểu RFC 2047, không thì Gmail hiện ra chữ lỗi. */
function encHeader(s: string): string {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

function cleanHeader(s: string): string {
  // Chặn chèn header (xuống dòng trong To / Subject).
  return s.replace(/[\r\n]+/g, ' ').trim();
}

/** File đính kèm: Trí bỏ vào data/dinh-kem/ của bản chạy, gửi thư chỉ tham chiếu theo tên (không nhận đường dẫn tuỳ ý). */
const ATTACH_DIR = join(process.cwd(), 'data', 'dinh-kem');
const ATTACH_MAX = 20 * 1024 * 1024; // Gmail giới hạn 25 MB cả thư sau base64.
const MIME: Record<string, string> = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

export function listAttachments(): { name: string; size: number }[] {
  try {
    return readdirSync(ATTACH_DIR).filter((f) => !f.startsWith('.')).map((name) => ({ name, size: statSync(join(ATTACH_DIR, name)).size }));
  } catch {
    return [];
  }
}

function loadAttachments(names: string[]): { name: string; mime: string; data: Buffer }[] {
  const files = names.map((n) => {
    const name = basename(n);
    if (!name || name !== n || name.startsWith('.')) throw new Error(`tên file đính kèm không hợp lệ: ${n}`);
    const data = readFileSync(join(ATTACH_DIR, name));
    return { name, mime: MIME[extname(name).toLowerCase()] ?? 'application/octet-stream', data };
  });
  if (files.reduce((a, f) => a + f.data.length, 0) > ATTACH_MAX) throw new Error('file đính kèm quá 20 MB');
  return files;
}

function rawMessage(h: Record<string, string>, body: string, files: { name: string; mime: string; data: Buffer }[] = []): string {
  const lines = Object.entries(h)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`);
  const wrap = (b: Buffer) => b.toString('base64').replace(/.{76}/g, '$&\r\n');
  const text = wrap(Buffer.from(body.replace(/\r?\n/g, '\r\n'), 'utf8'));
  if (!files.length) {
    lines.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '');
    return Buffer.from(lines.join('\r\n') + '\r\n' + text, 'utf8').toString('base64url');
  }
  const bnd = `tryoh_${randomBytes(12).toString('hex')}`;
  lines.push('MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${bnd}"`, '');
  const parts = [
    `--${bnd}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${text}`,
    ...files.map((f) => {
      const fn = encHeader(f.name);
      return `--${bnd}\r\nContent-Type: ${f.mime}; name="${fn}"\r\nContent-Disposition: attachment; filename="${fn}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(f.data)}`;
    }),
  ];
  return Buffer.from(lines.join('\r\n') + '\r\n' + parts.join('\r\n') + `\r\n--${bnd}--\r\n`, 'utf8').toString('base64url');
}

export async function sendMail(
  input: { to: string; cc?: string; subject: string; body: string; attach?: string[] },
  who?: string | null,
): Promise<void> {
  const a = must(who);
  const to = cleanHeader(input.to);
  if (!to) throw new Error('thiếu người nhận');
  const raw = rawMessage(
    { To: to, Cc: cleanHeader(input.cc ?? ''), Subject: encHeader(cleanHeader(input.subject)) },
    input.body,
    loadAttachments(input.attach ?? []),
  );
  await gfetch(`${GMAIL}/messages/send`, { method: 'POST', body: { raw } }, a.email);
  void syncGoogle(a.email);
}

/** Trả lời thư cuối của thread. all = trả lời tất cả (giữ To/Cc trừ chính mình). */
export async function replyMail(threadId: string, body: string, all = false, who?: string | null): Promise<{ to: string; subject: string }> {
  const a = must(who);
  const t = (await gfetch(
    `${GMAIL}/threads/${encodeURIComponent(threadId)}?format=metadata` +
      ['From', 'To', 'Cc', 'Reply-To', 'Subject', 'Message-ID', 'References'].map((h) => `&metadataHeaders=${h}`).join(''),
    {},
    a.email,
  )) as { messages: GMsg[] };
  const msgs = t.messages ?? [];
  const me = a.email.toLowerCase();
  const last = [...msgs].reverse().find((m) => addrOf(header(m, 'From')) !== me) ?? msgs[msgs.length - 1];
  if (!last) throw new Error('thread trống');
  const to = header(last, 'Reply-To') || header(last, 'From');
  const others = all
    ? [header(last, 'To'), header(last, 'Cc')]
        .join(',')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && addrOf(s) !== me && addrOf(s) !== addrOf(to))
        .join(', ')
    : '';
  const subj = header(msgs[0]!, 'Subject');
  const msgId = header(last, 'Message-ID');
  const raw = rawMessage(
    {
      To: cleanHeader(to),
      Cc: cleanHeader(others),
      Subject: encHeader(/^re:/i.test(subj) ? subj : `Re: ${subj}`),
      'In-Reply-To': msgId,
      References: [header(last, 'References'), msgId].filter(Boolean).join(' '),
    },
    body,
  );
  await gfetch(`${GMAIL}/messages/send`, { method: 'POST', body: { raw, threadId } }, a.email);
  void syncGoogle(a.email);
  return { to: [to, others].filter(Boolean).join(', '), subject: subj };
}

export function mailInbox(who?: string | null): MailThread[] {
  return pick(who)?.inbox ?? [];
}

// ── Calendar ────────────────────────────────────────────────────────────────

const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

type GEvent = {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
  hangoutLink?: string;
  htmlLink?: string;
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: { email: string; self?: boolean; responseStatus?: string }[];
};

function toEvent(e: GEvent): CalEvent {
  const allDay = !e.start?.dateTime;
  return {
    id: e.id,
    title: e.summary || '(không tiêu đề)',
    start: e.start?.dateTime ?? e.start?.date ?? '',
    end: e.end?.dateTime ?? e.end?.date ?? '',
    allDay,
    location: e.location ?? '',
    meet: e.hangoutLink ?? '',
    link: e.htmlLink ?? '',
    organizer: e.organizer?.self ? '' : (e.organizer?.displayName ?? e.organizer?.email ?? ''),
    attendees: e.attendees?.length ?? 0,
    myResponse: e.attendees?.find((a) => a.self)?.responseStatus ?? '',
  };
}

async function readEvents(a: Acct): Promise<CalEvent[]> {
  // Từ 0 giờ hôm nay (giờ VN) tới hết 14 ngày sau.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const from = new Date(`${today}T00:00:00+07:00`);
  const to = new Date(from.getTime() + 15 * 86_400_000);
  const p = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '100',
    timeZone: TZ,
  });
  const r = (await gfetch(`${CAL}?${p}`, {}, a.email)) as { items?: GEvent[] };
  return (r.items ?? [])
    .filter((e) => e.status !== 'cancelled')
    .map(toEvent)
    .filter((e) => e.myResponse !== 'declined');
}

export function calEvents(who?: string | null): CalEvent[] {
  return pick(who)?.events ?? [];
}

export async function createEvent(input: {
  title: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM, trống = cả ngày
  minutes?: number;
  location?: string;
  description?: string;
  attendees?: string[];
  meet?: boolean;
}, who?: string | null): Promise<CalEvent> {
  const a = must(who);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('ngày phải dạng YYYY-MM-DD');
  const body: Record<string, unknown> = {
    summary: input.title,
    location: input.location || undefined,
    description: input.description || undefined,
    attendees: input.attendees?.length ? input.attendees.map((email) => ({ email })) : undefined,
  };
  if (input.time) {
    if (!/^\d{2}:\d{2}$/.test(input.time)) throw new Error('giờ phải dạng HH:MM');
    const start = new Date(`${input.date}T${input.time}:00+07:00`);
    const end = new Date(start.getTime() + (input.minutes || 60) * 60_000);
    body.start = { dateTime: start.toISOString(), timeZone: TZ };
    body.end = { dateTime: end.toISOString(), timeZone: TZ };
  } else {
    const next = new Date(Date.parse(`${input.date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    body.start = { date: input.date };
    body.end = { date: next };
  }
  if (input.meet) body.conferenceData = { createRequest: { requestId: randomBytes(8).toString('hex') } };
  // sendUpdates=all: có khách mời thì Google gửi thư mời cho họ.
  const qs = `?sendUpdates=${input.attendees?.length ? 'all' : 'none'}${input.meet ? '&conferenceDataVersion=1' : ''}`;
  const e = toEvent((await gfetch(CAL + qs, { method: 'POST', body }, a.email)) as GEvent);
  void syncGoogle(a.email);
  return e;
}

export async function deleteEvent(id: string, who?: string | null): Promise<void> {
  const a = must(who);
  await gfetch(`${CAL}/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'DELETE' }, a.email);
  a.events = a.events.filter((e) => e.id !== id);
}

export async function respondEvent(id: string, response: 'accepted' | 'declined' | 'tentative', who?: string | null): Promise<void> {
  const a = must(who);
  const e = (await gfetch(`${CAL}/${encodeURIComponent(id)}`, {}, a.email)) as GEvent;
  const attendees = (e.attendees ?? []).map((x) => (x.self ? { ...x, responseStatus: response } : x));
  await gfetch(`${CAL}/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'PATCH', body: { attendees } }, a.email);
  void syncGoogle(a.email);
}

// ── Đồng bộ định kỳ ─────────────────────────────────────────────────────────

/** Đọc lại một tài khoản (`who`), hoặc tất cả khi bỏ trống. */
export function syncGoogle(who?: string | null): Promise<void> {
  if (who) {
    const a = pick(who);
    return a ? syncOne(a) : Promise.resolve();
  }
  return Promise.all(accts.map(syncOne)).then(() => {});
}

function syncOne(a: Acct): Promise<void> {
  a.syncing ??= (async () => {
    try {
      const [m, c, n] = await Promise.all([readInbox(a), readEvents(a), readInboxCount(a)]);
      a.inbox = m;
      a.inboxCount = n;
      a.events = c;
      a.syncedAt = new Date().toISOString();
      a.error = null;
      // Bỏ cache của thread đã rời hộp thư.
      const keep = new Set(m.map((t) => t.id));
      for (const k of a.threadCache.keys()) if (!keep.has(k)) a.threadCache.delete(k);
    } catch (err) {
      a.error = err instanceof Error ? err.message : String(err);
      console.error(`[google] ${a.email}:`, a.error);
    } finally {
      a.syncing = null;
    }
  })();
  return a.syncing;
}

export async function startGoogle(): Promise<void> {
  if (!googleConfigured()) return;
  // Khoá chính 'google_oauth' đứng đầu, các tài khoản thêm theo thứ tự đã nối.
  const rows = await q<{ key: string; value: string }>(
    `SELECT key, value FROM app_state WHERE key = $1 OR key LIKE $1 || ':%' ORDER BY key = $1 DESC, updated_at`,
    [STATE_KEY],
  );
  for (const row of rows) {
    try {
      const a = newAcct(JSON.parse(open(row.value)) as Stored, row.key);
      accts.push(a);
      console.log(`[google] đã kết nối ${a.email}`);
    } catch {
      console.error(`[google] không giải mã được token Google ở ${row.key} (đổi SESSION_KEY?) — kết nối lại`);
    }
  }
  void syncGoogle();
  setInterval(() => void syncGoogle(), config.googlePollMin * 60_000);
}
