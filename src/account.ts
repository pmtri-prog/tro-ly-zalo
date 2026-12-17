import { EventEmitter } from 'node:events';
import QRCode from 'qrcode';
import type { SerializedCookie } from 'tough-cookie';
import { CloseReason, FriendEventType, LoginQRCallbackEventType, ThreadType, Zalo } from 'zca-js';
import type { API, Message, Reaction, Reactions } from 'zca-js';
import { config } from './config.ts';
import { ensureContact, saveLookedUp, syncFriends } from './contacts.ts';
import { open, seal } from './crypto.ts';
import { pool, q1 } from './db.ts';
import { appendMessage, markSentBy, setReaction, type Attachment, type LoggedMessage, type SentBy } from './store.ts';

/**
 * Sự kiện kết bạn của mọi tài khoản: 'added' (accountId, uid) khi hai bên thành bạn,
 * 'request' (accountId, uid, message) khi người lạ gửi lời mời. index.ts nối vào social.ts
 * để ghi lại người đó đến từ đâu.
 */
export const friendEvents = new EventEmitter();

/**
 * Một tài khoản Zalo cá nhân của một sale, giữ đăng nhập.
 *
 * Đây là gateway.ts của bản một-tài-khoản, gói vào một class: trạng thái, phiên,
 * listener và cả cái ghìm nhịp gửi đều là RIÊNG của từng tài khoản. Sale A gửi
 * nhiều không được làm sale B chạm trần, và sale A bị đá không được kéo B theo.
 *
 * Zalo allows exactly ONE web listener per account: opening Zalo in a browser,
 * or starting a second copy of this gateway, kicks whichever was connected
 * first. That constraint shapes everything below — a kick is reported as a
 * state, never papered over with a reconnect loop that would fight the other
 * session forever.
 */

export type GatewayState =
  | { kind: 'starting' }
  | { kind: 'logged_out'; reason: string }
  | { kind: 'awaiting_qr'; since: string; attempt: number }
  | { kind: 'scanned'; displayName: string; avatar: string }
  | { kind: 'connected'; ownId: string; displayName: string; since: string }
  | { kind: 'kicked'; reason: string }
  | { kind: 'error'; message: string };

/** What we persist (encrypted) after a successful QR login. */
type SavedSession = {
  imei: string;
  cookie: SerializedCookie[];
  userAgent: string;
  language: string;
};

export type AccountRow = {
  id: number;
  label: string;
  phone: string;
  zalo_uid: string | null;
  display_name: string;
  session_enc: string | null;
  archived: boolean;
};

export type InboundHook = (account: Account, msg: LoggedMessage) => void | Promise<void>;

/** Hỏi manager: Zalo uid này đã gắn với tài khoản nào khác chưa. */
export type OwnerLookup = (zaloUid: string, exceptId: number) => Account | null;

export type SendFailureCode = 'not_logged_in' | 'bad_request' | 'rate_limited' | 'send_failed';

export type SendResult =
  | { ok: true; msgId: number | null }
  | { ok: false; code: SendFailureCode; reason: string; retryAfterMs?: number };

export type FriendOutcome =
  | { ok: true; uid: string }
  | { ok: false; code: 'not_logged_in' | 'not_on_zalo' | 'send_failed'; reason: string };

const MAX_QR_RETRIES = 5;
// Tên nhóm hầu như không đổi, nhưng service này chạy hàng tuần liền nên cache
// vĩnh viễn sẽ giữ mãi một cái tên cũ sau khi nhóm được đổi tên.
const GROUP_NAME_TTL_MS = 6 * 60 * 60 * 1000;

export class Account {
  readonly id: number;
  label: string;
  phone: string;

  private state: GatewayState = { kind: 'starting' };
  private api: API | null = null;
  private listenerUp = false;
  /** Hẹn nối lại listener sau khi zca-js đã bỏ cuộc (hết lượt tự thử của nó). */
  private relisten: NodeJS.Timeout | null = null;
  private relistenTries = 0;
  private loginInFlight = false;
  private qr: Buffer | null = null;
  /** Tên Zalo, giữ lại để "Kết nối lại" sau khi bị đá vẫn biết mình là ai. */
  private displayName = '';

  /** threadId → epoch ms of our last send, for the per-thread throttle. */
  private lastSentAt = new Map<string, number>();
  /** Sliding one-hour window of our send timestamps, for the per-account cap. */
  private sendTimestamps: number[] = [];
  private groupNames = new Map<string, { name: string; at: number }>();

  private readonly onInbound: InboundHook;
  private readonly ownerOf: OwnerLookup;

  constructor(row: AccountRow, onInbound: InboundHook, ownerOf: OwnerLookup) {
    this.id = row.id;
    this.label = row.label;
    this.phone = row.phone;
    this.onInbound = onInbound;
    this.ownerOf = ownerOf;
  }

  private log(...args: unknown[]): void {
    console.log(`[#${this.id} ${this.label}]`, ...args);
  }

  private warn(...args: unknown[]): void {
    console.error(`[#${this.id} ${this.label}]`, ...args);
  }

  getState(): GatewayState {
    return this.state;
  }

  getQr(): Buffer | null {
    return this.state.kind === 'awaiting_qr' ? this.qr : null;
  }

  /** Zalo uid của tài khoản khi đang kết nối — dùng để chặn một Zalo gắn vào hai sale. */
  connectedUid(): string | null {
    return this.state.kind === 'connected' ? this.state.ownId : null;
  }

  getStatus() {
    return {
      id: this.id,
      label: this.label,
      phone: this.phone,
      state: this.state,
      listener: this.listenerUp ? 'connected' : 'down',
      sentLastHour: this.countRecentSends(),
      limits: {
        minIntervalMs: config.sendMinIntervalMs,
        maxPerHour: config.sendMaxPerHour,
      },
    };
  }

  private setState(next: GatewayState): void {
    this.state = next;
    const label = next.kind === 'error' ? next.message : next.kind === 'logged_out' || next.kind === 'kicked' ? next.reason : '';
    this.log(`trạng thái → ${next.kind}${label ? `: ${label}` : ''}`);
  }

  private newZalo(): Zalo {
    return new Zalo({
      selfListen: config.selfListen,
      // We pin an exact zca-js version on purpose; letting the library phone home
      // for updates on every boot adds a failure mode we do not need.
      checkUpdate: false,
      logging: false,
    });
  }

  // ── Phiên đã lưu ────────────────────────────────────────────────────────────

  private async loadSession(): Promise<SavedSession | null> {
    const r = await q1<{ session_enc: string | null }>('SELECT session_enc FROM accounts WHERE id = $1', [this.id]);
    if (!r?.session_enc) return null;
    try {
      const parsed = JSON.parse(open(r.session_enc)) as SavedSession;
      if (!parsed?.imei || !parsed?.userAgent || !Array.isArray(parsed?.cookie)) return null;
      return parsed;
    } catch (err) {
      // Sai SESSION_KEY hoặc dữ liệu hỏng: cùng một hệ quả với người dùng — quét QR lại.
      this.warn('không mở được phiên đã lưu:', errText(err));
      return null;
    }
  }

  private async saveSession(s: SavedSession, ownId: string, displayName: string): Promise<void> {
    await pool.query(
      `UPDATE accounts SET session_enc = $2, session_saved_at = now(), zalo_uid = $3, display_name = $4 WHERE id = $1`,
      [this.id, seal(JSON.stringify(s)), ownId, displayName],
    );
  }

  private async clearSession(): Promise<void> {
    await pool.query('UPDATE accounts SET session_enc = NULL WHERE id = $1', [this.id]);
    this.qr = null;
  }

  // ── Login ─────────────────────────────────────────────────────────────────

  /** Boot path: reuse the saved session if there is one, else sit logged out. */
  async bootstrap(): Promise<void> {
    const saved = await this.loadSession();
    if (!saved) {
      this.setState({ kind: 'logged_out', reason: 'chưa có phiên nào được lưu — quét QR để đăng nhập' });
      return;
    }
    try {
      const loggedIn = await this.newZalo().login({
        imei: saved.imei,
        cookie: saved.cookie,
        userAgent: saved.userAgent,
        language: saved.language || config.language,
      });
      await this.onLoggedIn(loggedIn, saved);
    } catch (err) {
      // A stale cookie is the normal case here, not an exception worth crashing on.
      this.setState({
        kind: 'logged_out',
        reason: `phiên đã lưu không dùng được (${errText(err)}) — quét QR lại`,
      });
    }
  }

  /** Start (or restart) a QR login. Resolves as soon as the QR is being generated. */
  startQrLogin(): void {
    if (this.loginInFlight || this.state.kind === 'connected') return;
    this.loginInFlight = true;

    let attempt = 1;
    // Thông tin đăng nhập chỉ xuất hiện đúng một lần, trong callback. Giữ tạm ở
    // đây và chỉ cất vào DB sau khi đã biết đây là Zalo của AI (xem onLoggedIn).
    let creds: SavedSession | null = null;

    // loginQR resolves only once the phone has confirmed, so it is deliberately
    // NOT awaited — the HTTP caller wants the QR, not the finished login.
    this.newZalo()
      .loginQR({ language: config.language }, async (event) => {
        switch (event.type) {
          case LoginQRCallbackEventType.QRCodeGenerated: {
            this.qr = await qrPng(event.data.image, event.data.code);
            this.setState({ kind: 'awaiting_qr', since: new Date().toISOString(), attempt });
            break;
          }
          case LoginQRCallbackEventType.QRCodeExpired: {
            // Walking to your phone takes longer than Zalo's QR lives. Re-issue
            // a few times before giving up rather than making a human re-click.
            if (attempt < MAX_QR_RETRIES) {
              attempt += 1;
              event.actions.retry();
            } else {
              event.actions.abort();
              this.setState({ kind: 'logged_out', reason: 'mã QR hết hạn nhiều lần — bấm đăng nhập lại' });
            }
            break;
          }
          case LoginQRCallbackEventType.QRCodeScanned: {
            this.setState({ kind: 'scanned', displayName: event.data.display_name, avatar: event.data.avatar });
            break;
          }
          case LoginQRCallbackEventType.QRCodeDeclined: {
            this.setState({ kind: 'logged_out', reason: 'người dùng từ chối trên điện thoại' });
            break;
          }
          case LoginQRCallbackEventType.GotLoginInfo: {
            creds = {
              imei: event.data.imei,
              cookie: event.data.cookie,
              userAgent: event.data.userAgent,
              language: config.language,
            };
            break;
          }
        }
      })
      .then(async (loggedIn) => {
        if (!creds) throw new Error('Zalo không trả thông tin đăng nhập');
        await this.onLoggedIn(loggedIn, creds);
      })
      .catch((err) => {
        this.setState({ kind: 'error', message: `đăng nhập QR hỏng: ${errText(err)}` });
      })
      .finally(() => {
        this.loginInFlight = false;
        this.qr = null;
      });
  }

  /** Dừng listener, giữ phiên trong DB. Dùng khi tắt tiến trình. */
  stop(): void {
    try {
      this.api?.listener.stop();
    } catch {
      // Already down; nothing to stop.
    }
    this.api = null;
    this.listenerUp = false;
  }

  async logout(reason = 'đã đăng xuất thủ công'): Promise<void> {
    this.stop();
    await this.clearSession();
    this.setState({ kind: 'logged_out', reason });
  }

  private async onLoggedIn(loggedIn: API, session: SavedSession): Promise<void> {
    const ownId = loggedIn.getOwnId();

    // Một Zalo gắn vào hai sale = hai listener đá nhau mãi, và mọi tin bị ghi
    // hai lần dưới hai cái tên. Chặn ngay ở đây, trước khi cất phiên.
    const other = this.ownerOf(ownId, this.id);
    const otherInDb = await q1<{ id: number; label: string }>(
      'SELECT id, label FROM accounts WHERE zalo_uid = $1 AND id <> $2 AND NOT archived',
      [ownId, this.id],
    );
    const clash = other ? { id: other.id, label: other.label } : otherInDb;
    if (clash) {
      try {
        loggedIn.listener.stop();
      } catch {
        /* chưa từng bật */
      }
      this.setState({
        kind: 'error',
        message: `Zalo này đã gắn với tài khoản #${clash.id} (${clash.label}). Mỗi Zalo chỉ được gắn vào một sale.`,
      });
      return;
    }

    this.api = loggedIn;
    let displayName = '';
    try {
      const info = await loggedIn.fetchAccountInfo();
      displayName = info?.profile?.displayName ?? '';
    } catch {
      // Cosmetic only — a nameless but connected gateway still works.
    }

    this.displayName = displayName;
    await this.saveSession(session, ownId, displayName);
    this.wireListener(loggedIn);
    this.setState({ kind: 'connected', ownId, displayName, since: new Date().toISOString() });

    // Danh bạ tải sau khi đã báo "connected": vài nghìn bạn bè mất vài giây, không
    // có lý do gì bắt inbox chờ.
    void syncFriends(this.id, loggedIn).then((n) => this.log(`đã tải hồ sơ ${n} bạn bè`));
  }

  // ── Listener ──────────────────────────────────────────────────────────────

  private wireListener(loggedIn: API): void {
    // reconnect() re-enters this function. Without a reset the handlers stack up
    // and each message gets ingested once per reconnect.
    loggedIn.listener.removeAllListeners();

    loggedIn.listener.on('connected', () => {
      this.listenerUp = true;
      this.relistenTries = 0;
      this.log('listener đã kết nối');
    });

    // Backfill hangs off `cipher_key`, NOT `connected`. Zalo emits `connected` the
    // moment the socket opens, but the key that decodes the reply only arrives in
    // a later frame — asking before it lands means the response comes back
    // undecodable and silently produces nothing.
    loggedIn.listener.on('cipher_key', () => {
      // Dedupe is on msgId, so re-asking on every reconnect is free.
      loggedIn.listener.requestOldMessages(ThreadType.User);
      loggedIn.listener.requestOldMessages(ThreadType.Group);
      loggedIn.listener.requestOldReactions(ThreadType.User);
      loggedIn.listener.requestOldReactions(ThreadType.Group);
    });

    loggedIn.listener.on('error', (err) => {
      this.warn('listener lỗi:', errText(err));
    });

    loggedIn.listener.on('closed', (code, reason) => {
      this.listenerUp = false;
      if (code === CloseReason.DuplicateConnection || code === CloseReason.KickConnection) {
        // Someone opened Zalo Web (or a second gateway) with this account. Auto-
        // reconnecting here would ping-pong the two sessions forever, so stop and
        // make a human decide which one should live.
        try {
          loggedIn.listener.stop();
        } catch {
          /* already stopped */
        }
        this.setState({
          kind: 'kicked',
          reason:
            'phiên khác đã chiếm kết nối (sale mở Zalo Web trên trình duyệt, hoặc chạy 2 cổng). ' +
            'Đóng phiên kia rồi bấm "Kết nối lại".',
        });
        return;
      }
      // zca-js đã thử lại hết lượt của nó rồi mới phát 'closed'. Không tự nối thì
      // tài khoản vẫn báo "connected" nhưng điếc: tin mới không về cho tới khi
      // khởi động lại cổng. Thử lại mãi, giãn dần 30s → 5 phút.
      const wait = Math.min(30_000 * 2 ** this.relistenTries, 5 * 60_000);
      this.relistenTries++;
      this.warn(`listener đóng (${code}) ${reason} — nối lại sau ${Math.round(wait / 1000)}s`);
      if (this.relisten) clearTimeout(this.relisten);
      this.relisten = setTimeout(() => {
        this.relisten = null;
        if (this.api === loggedIn && !this.listenerUp && this.state.kind === 'connected') this.wireListener(loggedIn);
      }, wait);
    });

    loggedIn.listener.on('message', (message) => {
      void this.ingest(message, true);
    });

    loggedIn.listener.on('reaction', (reaction) => {
      void this.ingestReaction(reaction);
    });
    loggedIn.listener.on('old_reactions', (reactions, isGroup) => {
      this.log(`Zalo trả về ${reactions.length} lượt thả cảm xúc cũ (${isGroup ? 'nhóm' : '1-1'})`);
      for (const r of reactions) void this.ingestReaction(r);
    });

    loggedIn.listener.on('friend_event', (event) => {
      if (event.type === FriendEventType.ADD) {
        this.log(`${String(event.data)} đã đồng ý kết bạn`);
        friendEvents.emit('added', this.id, String(event.data));
      } else if (event.type === FriendEventType.REQUEST && !event.isSelf) {
        const d = event.data as unknown as { fromUid?: string; message?: string };
        if (d.fromUid) friendEvents.emit('request', this.id, d.fromUid, d.message ?? '');
      }
    });

    // Backfill. Without this the panel is empty until somebody happens to write,
    // which makes a healthy listener indistinguishable from a dead one.
    loggedIn.listener.on('old_messages', (messages, type) => {
      // Zalo chỉ trả một cửa sổ tin gần đây, không phải toàn bộ lịch sử.
      this.log(`Zalo trả về ${messages.length} tin cũ (${type === ThreadType.Group ? 'nhóm' : '1-1'})`);
      for (const message of messages) void this.ingest(message, false);
    });

    loggedIn.listener.start({ retryOnClose: true });
  }

  /** Reconnect the listener after a kick, without re-scanning the QR. */
  /**
   * Trí bấm "Kết nối lại": đăng nhập lại từ phiên đã lưu (như lúc cổng khởi động),
   * không cần quét QR. Dùng khi bị đá ra, hoặc báo "đã kết nối" mà tin mới không về.
   */
  async reconnect(): Promise<boolean> {
    if (!this.api && !(await this.loadSession())) return false;
    if (this.relisten) clearTimeout(this.relisten);
    this.relisten = null;
    this.relistenTries = 0;
    const old = this.api;
    if (old) {
      // Tháo hẳn listener cũ: bỏ handler, đóng socket, và chặn zca-js tự mở lại nó —
      // không thì socket cũ sống lại và đá phiên mới ra (DuplicateConnection).
      old.listener.removeAllListeners();
      try {
        old.listener.stop();
      } catch {
        /* already stopped */
      }
      (old.listener as unknown as { start: () => void }).start = () => {};
    }
    this.api = null;
    this.listenerUp = false;
    this.setState({ kind: 'starting' });
    await this.bootstrap();
    return this.state.kind === 'connected';
  }

  /**
   * @param live true for a message arriving now, false for backfilled history.
   *   Only live messages go to the AI — replaying old history into an auto-reply
   *   on every reconnect would answer conversations that ended weeks ago.
   */
  private async ingest(message: Message, live: boolean): Promise<void> {
    try {
      const isGroup = message.type === ThreadType.Group;
      const { text, attachment } = describe(message);
      // Người gửi (và với chat 1-1, chính là người kia) — tra hồ sơ nếu chưa có.
      if (!message.isSelf) ensureContact(this.id, this.api, message.data.uidFrom);
      else if (!isGroup) ensureContact(this.id, this.api, message.threadId);
      const logged: LoggedMessage = {
        at: sentAt(message.data.ts),
        msgId: message.data.msgId,
        threadId: message.threadId,
        threadType: isGroup ? 'group' : 'user',
        fromId: message.data.uidFrom,
        fromName: message.data.dName || '',
        // Với nhóm, `dName` là tên NGƯỜI GỬI chứ không phải tên nhóm — dùng nó làm
        // tên hội thoại thì tiêu đề đổi theo người nói cuối. Phải hỏi riêng.
        threadName: isGroup ? await this.groupNameOf(message.threadId) : null,
        isSelf: message.isSelf,
        text,
        msgType: message.data.msgType,
        ...(attachment ? { attachment } : {}),
        ...(message.data.cliMsgId ? { cliMsgId: String(message.data.cliMsgId) } : {}),
      };

      const isNew = await appendMessage(this.id, logged, live);
      if (isNew && live) await this.onInbound(this, logged);
    } catch (err) {
      // DB tạm mất kết nối không được làm chết listener của cả 20 tài khoản.
      // Mất một tin thì có log để truy; sập listener thì mất tất cả tin sau đó.
      this.warn('không ghi được tin:', errText(err));
    }
  }

  /** Thả / gỡ biểu tượng cảm xúc trên một tin. Một lần thả có thể nhắm nhiều tin. */
  private async ingestReaction(reaction: Reaction): Promise<void> {
    try {
      const d = reaction.data;
      // zca-js chỉ parse `content` cho lượt thả trực tiếp; lượt cũ (backfill) vẫn là chuỗi JSON.
      const content = (typeof d.content === 'string' ? JSON.parse(d.content) : d.content) as typeof d.content | undefined;
      for (const target of content?.rMsg ?? []) {
        if (!target?.gMsgID) continue;
        await setReaction(this.id, {
          msgId: String(target.gMsgID),
          fromId: d.uidFrom,
          fromName: d.dName || '',
          icon: content?.rIcon ?? '',
          at: sentAt(d.ts),
        });
      }
    } catch (err) {
      this.warn('không ghi được biểu tượng cảm xúc:', errText(err));
    }
  }

  /**
   * Thả (hoặc gỡ, icon = '') biểu tượng cảm xúc lên một tin. Cần cliMsgId — tin
   * ghi trước khi cổng lưu mã này thì không thả được.
   */
  async react(msg: LoggedMessage, icon: string): Promise<SendResult> {
    if (!this.api || this.state.kind !== 'connected') return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };
    if (!msg.cliMsgId) return { ok: false, code: 'bad_request', reason: 'tin cũ, Zalo không cho thả cảm xúc từ đây' };
    try {
      await this.api.addReaction(icon as Reactions, {
        data: { msgId: msg.msgId, cliMsgId: msg.cliMsgId },
        threadId: msg.threadId,
        type: msg.threadType === 'group' ? ThreadType.Group : ThreadType.User,
      });
      // Ghi luôn, không đợi tiếng vọng (SELF_LISTEN có thể tắt).
      await setReaction(this.id, {
        msgId: msg.msgId,
        fromId: this.state.ownId,
        fromName: this.state.displayName,
        icon,
        at: new Date().toISOString(),
      });
      return { ok: true, msgId: null };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: errText(err) };
    }
  }

  private async groupNameOf(threadId: string): Promise<string | null> {
    const hit = this.groupNames.get(threadId);
    if (hit && Date.now() - hit.at < GROUP_NAME_TTL_MS) return hit.name;
    if (!this.api) return hit?.name ?? null;
    try {
      const res = await this.api.getGroupInfo(threadId);
      const name = res?.gridInfoMap?.[threadId]?.name?.trim();
      if (name) {
        this.groupNames.set(threadId, { name, at: Date.now() });
        return name;
      }
    } catch (err) {
      this.warn('không tra được tên nhóm:', errText(err));
    }
    // Thà không có tên còn hơn tên sai: DB giữ tên cũ, UI hiện "Nhóm".
    return hit?.name ?? null;
  }

  /**
   * Toàn bộ thành viên một nhóm, kể cả người chưa nói câu nào — cho danh bạ dự án.
   * null = tài khoản chưa kết nối hoặc không ở trong nhóm.
   */
  async groupMembers(
    groupId: string,
  ): Promise<{ uid: string; name: string; zaloName: string; avatar: string; isAdmin: boolean }[] | null> {
    if (!this.api || this.state.kind !== 'connected') return null;
    const info = (await this.api.getGroupInfo(groupId))?.gridInfoMap?.[groupId];
    if (!info) return null;
    // memVerList dạng "uid_version"; memberIds có khi rỗng với nhóm đông.
    const ids = [
      ...new Set([...(info.memVerList ?? []).map((v) => v.split('_')[0] ?? ''), ...(info.memberIds ?? [])].filter(Boolean)),
    ];
    const admins = new Set([info.creatorId, ...(info.adminIds ?? [])]);
    const out: { uid: string; name: string; zaloName: string; avatar: string; isAdmin: boolean }[] = [];
    // Hỏi từng lô 50 người: nhóm vài trăm người hỏi một lần dễ bị Zalo từ chối.
    for (let i = 0; i < ids.length; i += 50) {
      const res = await this.api.getGroupMembersInfo(ids.slice(i, i + 50));
      for (const [key, p] of Object.entries(res?.profiles ?? {})) {
        const uid = (p.id || key).split('_')[0] ?? key;
        out.push({
          uid,
          name: (p.displayName || p.zaloName || '').trim(),
          zaloName: (p.zaloName || '').trim(),
          avatar: p.avatar || '',
          isAdmin: admins.has(uid),
        });
      }
    }
    return out;
  }

  // ── Nhắn mới cho người chưa có hội thoại ───────────────────────────────────

  /**
   * Tra một người bằng SĐT để mở hội thoại mới. Người lạ (chưa kết bạn) vẫn nhắn
   * được nếu họ không chặn tin từ người lạ; Zalo sẽ báo lỗi lúc gửi nếu bị chặn.
   */
  async lookupPhone(
    phone: string,
  ): Promise<{ ok: true; uid: string; name: string; avatar: string } | { ok: false; code: string; reason: string }> {
    if (!this.api || this.state.kind !== 'connected') {
      return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };
    }
    try {
      const u = await this.api.findUser(phone);
      if (!u?.uid) return { ok: false, code: 'not_on_zalo', reason: 'không tìm thấy (số không dùng Zalo, hoặc họ tắt tìm bằng SĐT)' };
      const name = (u.display_name || u.zalo_name || '').trim();
      await saveLookedUp(this.id, { uid: u.uid, name, zaloName: (u.zalo_name || '').trim(), avatar: u.avatar || '', phone });
      return { ok: true, uid: u.uid, name, avatar: u.avatar || '' };
    } catch (err) {
      return { ok: false, code: 'not_on_zalo', reason: errText(err) };
    }
  }

  /** Chỉ tra (không gửi gì): số này có dùng Zalo không, đã là bạn của tài khoản này chưa, đã gửi lời mời chưa. */
  async friendStatusByPhone(phone: string): Promise<{ ok: true; uid: string; friend: boolean; requested: boolean } | { ok: false; reason: string }> {
    if (!this.api || this.state.kind !== 'connected') return { ok: false, reason: 'tài khoản chưa đăng nhập' };
    try {
      const u = await this.api.findUser(phone);
      if (!u?.uid) return { ok: false, reason: 'không tra được uid từ số này' };
      const st = await this.api.getFriendRequestStatus(u.uid);
      return { ok: true, uid: u.uid, friend: !!st?.is_friend, requested: !!st?.is_requested };
    } catch (err) {
      return { ok: false, reason: errText(err) };
    }
  }

  // ── Kết bạn chủ động ──────────────────────────────────────────────────────

  /**
   * Tra uid Zalo từ số điện thoại rồi gửi lời mời.
   *
   * Không tra được KHÔNG có nghĩa là số đó không dùng Zalo: người dùng có thể đã
   * tắt "cho phép tìm bằng số điện thoại". Cả hai dẫn tới cùng một hành động.
   */
  async inviteByPhone(phone: string, note: string): Promise<FriendOutcome> {
    if (!this.api || this.state.kind !== 'connected') {
      return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };
    }
    let uid: string;
    try {
      const found = await this.api.findUser(phone);
      if (!found?.uid) return { ok: false, code: 'not_on_zalo', reason: 'không tra được uid từ số này' };
      uid = found.uid;
    } catch (err) {
      return { ok: false, code: 'not_on_zalo', reason: errText(err) };
    }
    try {
      await this.api.sendFriendRequest(note, uid);
      return { ok: true, uid };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: `${errText(err)} (uid ${uid})` };
    }
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  async sendText(threadId: string, text: string, isGroup: boolean, by: SentBy = 'inbox'): Promise<SendResult> {
    if (!threadId.trim() || !text.trim()) {
      return { ok: false, code: 'bad_request', reason: 'thiếu threadId hoặc nội dung' };
    }
    const blocked = this.sendBlocked(threadId, by);
    if (blocked) return blocked;
    if (!this.api || this.state.kind !== 'connected') return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };

    const now = Date.now();
    const { ownId, displayName } = this.state;
    try {
      const res = await this.api.sendMessage({ msg: text }, threadId, isGroup ? ThreadType.Group : ThreadType.User);
      this.noteSent(threadId, now, by);
      const msgId = res.message?.msgId ?? null;
      // Tin gửi từ cổng phải hiện trong hội thoại — kể cả khi SELF_LISTEN tắt và
      // Zalo không đẩy tiếng vọng về.
      await markSentBy(
        this.id,
        {
          at: new Date(now).toISOString(),
          msgId: msgId !== null ? String(msgId) : `local-${now}`,
          threadId,
          threadType: isGroup ? 'group' : 'user',
          fromId: ownId,
          fromName: displayName,
          threadName: null,
          isSelf: true,
          text,
          msgType: 'webchat',
        },
        by,
      );
      return { ok: true, msgId };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: errText(err) };
    }
  }

  /**
   * Gửi một ảnh (kèm chú thích nếu có). Cùng trần gửi với tin chữ. Link ảnh thật
   * chỉ có khi Zalo đẩy tiếng vọng về (SELF_LISTEN=true); trước đó tin hiện "[Ảnh]".
   */
  async sendImage(
    threadId: string,
    img: { data: Buffer; filename: string; width: number; height: number },
    caption: string,
    isGroup: boolean,
    by: SentBy = 'inbox',
  ): Promise<SendResult> {
    if (!threadId.trim() || !img.data.length) {
      return { ok: false, code: 'bad_request', reason: 'thiếu threadId hoặc ảnh' };
    }
    const blocked = this.sendBlocked(threadId, by);
    if (blocked) return blocked;
    if (!this.api || this.state.kind !== 'connected') return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };

    const now = Date.now();
    const { ownId, displayName } = this.state;
    const type = isGroup ? ThreadType.Group : ThreadType.User;
    try {
      const res = await this.api.sendMessage(
        {
          msg: caption,
          attachments: [
            {
              data: img.data,
              filename: img.filename as `${string}.${string}`,
              metadata: { totalSize: img.data.length, width: img.width, height: img.height },
            },
          ],
        },
        threadId,
        type,
      );
      this.noteSent(threadId, now, by);
      const base = {
        threadId,
        threadType: isGroup ? ('group' as const) : ('user' as const),
        fromId: ownId,
        fromName: displayName,
        threadName: null,
        isSelf: true,
      };
      const photoId = res.attachment?.[0]?.msgId ?? null;
      await markSentBy(
        this.id,
        {
          ...base,
          at: new Date(now).toISOString(),
          msgId: photoId !== null ? String(photoId) : `local-img-${now}`,
          text: LABEL.photo,
          msgType: 'chat.photo',
          attachment: { kind: 'photo', url: '', thumb: '', name: img.filename },
        },
        by,
      );
      const textId = res.message?.msgId ?? null;
      if (caption.trim() && textId !== null) {
        await markSentBy(this.id, { ...base, at: new Date(now + 1).toISOString(), msgId: String(textId), text: caption, msgType: 'webchat' }, by);
      }
      return { ok: true, msgId: photoId ?? textId };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: errText(err) };
    }
  }

  /** Gửi một file bất kỳ (pdf, doc, xls, zip…) chọn từ trang web, kèm lời nhắn nếu có. */
  async sendFile(
    threadId: string,
    file: { data: Buffer; filename: string },
    caption: string,
    isGroup: boolean,
    by: SentBy = 'inbox',
  ): Promise<SendResult> {
    if (!threadId.trim() || !file.data.length) {
      return { ok: false, code: 'bad_request', reason: 'thiếu threadId hoặc file' };
    }
    const blocked = this.sendBlocked(threadId, by);
    if (blocked) return blocked;
    if (!this.api || this.state.kind !== 'connected') return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };

    const filename = file.filename as `${string}.${string}`;
    const now = Date.now();
    const { ownId, displayName } = this.state;
    try {
      const res = await this.api.sendMessage(
        { msg: caption, attachments: [{ data: file.data, filename, metadata: { totalSize: file.data.length } }] },
        threadId,
        isGroup ? ThreadType.Group : ThreadType.User,
      );
      this.noteSent(threadId, now, by);
      const base = {
        threadId,
        threadType: isGroup ? ('group' as const) : ('user' as const),
        fromId: ownId,
        fromName: displayName,
        threadName: null,
        isSelf: true,
      };
      const fileId = res.attachment?.[0]?.msgId ?? null;
      await markSentBy(
        this.id,
        {
          ...base,
          at: new Date(now).toISOString(),
          msgId: fileId !== null ? String(fileId) : `local-file-${now}`,
          text: `${LABEL.file} ${filename}`,
          msgType: 'share.file',
          attachment: { kind: 'file', url: '', thumb: '', name: filename },
        },
        by,
      );
      const textId = res.message?.msgId ?? null;
      if (caption.trim() && textId !== null) {
        await markSentBy(this.id, { ...base, at: new Date(now + 1).toISOString(), msgId: String(textId), text: caption, msgType: 'webchat' }, by);
      }
      return { ok: true, msgId: fileId ?? textId };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: errText(err) };
    }
  }

  /**
   * Chuyển tiếp một tin đã có sang hội thoại khác. Tin chữ / link gửi lại nội dung;
   * ảnh và file được tải từ CDN Zalo rồi gửi lại (link CDN có thể đã hết hạn với tin
   * cũ — khi đó báo lỗi chứ không gửi thay bằng chữ).
   */
  async forward(msg: LoggedMessage, threadId: string, isGroup: boolean, by: SentBy = 'inbox'): Promise<SendResult> {
    const a = msg.attachment;
    if (!a || a.kind === 'link' || a.kind === 'location' || a.kind === 'other') {
      const text = a?.kind === 'link' && a.url && !msg.text.includes(a.url) ? `${msg.text}\n${a.url}` : msg.text;
      return this.sendText(threadId, text, isGroup, by);
    }
    const src = a.kind === 'photo' || a.kind === 'gif' ? a.url || a.thumb : a.url;
    if (!src) return { ok: false, code: 'bad_request', reason: 'tin này không còn link tệp để chuyển tiếp' };
    const blocked = this.sendBlocked(threadId, by);
    if (blocked) return blocked;
    if (!this.api || this.state.kind !== 'connected') return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };

    let data: Buffer;
    try {
      const res = await fetch(src, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) return { ok: false, code: 'send_failed', reason: `không tải được tệp gốc (HTTP ${res.status}) — link Zalo có thể đã hết hạn` };
      data = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: `không tải được tệp gốc: ${errText(err)}` };
    }
    if (data.length > 50 * 1024 * 1024) return { ok: false, code: 'bad_request', reason: 'tệp lớn hơn 50MB' };

    const fromUrl = decodeURIComponent(new URL(src).pathname.split('/').pop() ?? '');
    const ext = (n: string) => /\.[a-z0-9]{2,5}$/i.test(n);
    const filename = (ext(a.name) ? a.name : ext(fromUrl) ? fromUrl : `${a.name || 'tep'}.${a.kind === 'photo' ? 'jpg' : a.kind === 'video' ? 'mp4' : 'bin'}`)
      .replace(/[\\/:*?"<>|]/g, '_') as `${string}.${string}`;

    const now = Date.now();
    const { ownId, displayName } = this.state;
    try {
      const res = await this.api.sendMessage(
        { msg: '', attachments: [{ data, filename, metadata: { totalSize: data.length } }] },
        threadId,
        isGroup ? ThreadType.Group : ThreadType.User,
      );
      this.noteSent(threadId, now, by);
      const id = res.attachment?.[0]?.msgId ?? null;
      await markSentBy(
        this.id,
        {
          at: new Date(now).toISOString(),
          msgId: id !== null ? String(id) : `local-fw-${now}`,
          threadId,
          threadType: isGroup ? 'group' : 'user',
          fromId: ownId,
          fromName: displayName,
          threadName: null,
          isSelf: true,
          text: msg.text,
          msgType: a.kind === 'photo' ? 'chat.photo' : 'share.file',
          attachment: { ...a, url: '', thumb: '' },
        },
        by,
      );
      return { ok: true, msgId: id };
    } catch (err) {
      return { ok: false, code: 'send_failed', reason: errText(err) };
    }
  }

  /** Lý do chưa được gửi vào hội thoại này (chưa đăng nhập, gửi quá nhanh, chạm trần), hoặc null. */
  private sendBlocked(threadId: string, by: SentBy): SendResult | null {
    if (!this.api || this.state.kind !== 'connected') {
      return { ok: false, code: 'not_logged_in', reason: 'tài khoản chưa đăng nhập' };
    }
    // Người tự gõ trên web thì không ghìm: tay người không nhanh tới mức làm khoá
    // nick. Ghìm nhịp chỉ dành cho AI và tin tự động, là thứ có thể chạy vòng lặp.
    if (by === 'inbox') return null;
    const now = Date.now();
    const last = this.lastSentAt.get(threadId);
    if (last !== undefined && now - last < config.sendMinIntervalMs) {
      return {
        ok: false,
        code: 'rate_limited',
        reason: 'gửi quá nhanh vào cùng một hội thoại',
        retryAfterMs: config.sendMinIntervalMs - (now - last),
      };
    }
    if (this.countRecentSends() >= config.sendMaxPerHour) {
      // Deliberately a hard stop, not a queue. The failure mode this guards
      // against — a loop machine-gunning messages — is exactly what gets a
      // personal account locked, and a queue would only delay that.
      return { ok: false, code: 'rate_limited', reason: `chạm trần ${config.sendMaxPerHour} tin/giờ` };
    }

    return null;
  }

  private noteSent(threadId: string, at: number, by: SentBy): void {
    if (by === 'inbox') return;
    this.lastSentAt.set(threadId, at);
    this.sendTimestamps.push(at);
  }

  private countRecentSends(): number {
    const cutoff = Date.now() - 3_600_000;
    this.sendTimestamps = this.sendTimestamps.filter((t) => t > cutoff);
    return this.sendTimestamps.length;
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Zalo sends epoch milliseconds as a string; fall back to now if it is absent. */
function sentAt(ts: string | undefined): string {
  const ms = Number(ts);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : new Date().toISOString();
}

const KIND_BY_TYPE: Record<string, Attachment['kind']> = {
  'chat.photo': 'photo',
  'chat.video.msg': 'video',
  'share.file': 'file',
  'chat.recommended': 'link',
  'chat.link': 'link',
  'chat.sticker': 'sticker',
  'chat.voice': 'voice',
  'chat.gif': 'gif',
  'chat.location.new': 'location',
};

const LABEL: Record<Attachment['kind'], string> = {
  photo: '[Ảnh]',
  video: '[Video]',
  file: '[File]',
  link: '[Link]',
  sticker: '[Sticker]',
  voice: '[Tin nhắn thoại]',
  gif: '[GIF]',
  location: '[Vị trí]',
  other: '[Tin đặc biệt]',
};

/**
 * Zalo's `content` is a string only for plain text; everything else (image,
 * file, sticker, card…) arrives as an object whose shape varies by msgType.
 * Giữ cả link, và luôn có một nhãn chữ để danh sách hội thoại / AI đọc được.
 */
export function describe(message: Message): { text: string; attachment: Attachment | null } {
  const content = message.data.content;
  const msgType = message.data.msgType;
  if (typeof content === 'string') return { text: content, attachment: null };

  const c = (content ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const kind = KIND_BY_TYPE[msgType] ?? 'other';
  const title = str(c.title);
  const description = str(c.description);

  const attachment: Attachment = {
    kind,
    url: str(c.href),
    thumb: str(c.thumb),
    name: kind === 'file' || kind === 'link' ? title : '',
  };

  let text: string;
  if (kind === 'file') text = `${LABEL.file} ${title || 'không tên'}`;
  else if (kind === 'link') text = [title, description, attachment.url].filter(Boolean).join(' — ') || LABEL.link;
  else if (kind === 'other') text = title || description || `[${msgType}]`;
  // Ảnh/video có chú thích thì chú thích nằm ở title.
  else text = title ? `${LABEL[kind]} ${title}` : LABEL[kind];

  return { text, attachment: attachment.url || attachment.thumb ? attachment : null };
}

/**
 * Prefer the PNG Zalo hands us; fall back to rendering the raw code ourselves so
 * a change in that field's encoding degrades into a working QR, not a blank page.
 */
async function qrPng(image: string | undefined, code: string | undefined): Promise<Buffer | null> {
  if (image) {
    const base64 = image.includes(',') ? image.slice(image.indexOf(',') + 1) : image;
    try {
      const buf = Buffer.from(base64, 'base64');
      if (buf.length > 100) return buf;
    } catch {
      /* fall through to rendering it ourselves */
    }
  }
  if (code) {
    try {
      return await QRCode.toBuffer(code, { type: 'png', width: 512, margin: 2 });
    } catch {
      return null;
    }
  }
  return null;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
