import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Account, SendResult } from './account.ts';
import { config } from './config.ts';
import { getContact, searchContacts } from './contacts.ts';
import { archiveAccount, createAccount, getAccount, listAccounts, renameAccount } from './manager.ts';
import { getMessage, getRecent, getThread, listThreads, markRead, updateSettings } from './store.ts';
import { todayStats, WAIT_MINUTES } from './stats.ts';
import { aiEnabled, autoReplyOn, getNotes, refreshNotes, setManualNote, suggestReply } from './ai.ts';
import { activityDays, funnelView } from './funnel.ts';
import { marketingView, patchItem as patchMarketing, upsertPost } from './marketing.ts';
import { addDraft, assignOpp, decideAction, decideLead, decideOpp, farmPost, isChannel, leadZalo, pauseChannel, queueOppComment, setAuto, setLesson, socialView, startRun, type ActionIn } from './social.ts';
import { getRelationship, refreshPersonal, setImportant, suggestImportant, upcomingTouches } from './relationship.ts';
import { page } from './page.ts';
import { setParty } from './party.ts';
import { backfillLegal, deleteLegal, editLegal, listLegal } from './phap-nhan.ts';
import { startWaLogin, waPairCode, syncMemory as syncWaMemory, waChats, waLogout, waMarkRead, waMessages, waProfile, waQr, waRefreshNotes, waSend, waSetManual, waSetParty, waState, waUnread } from './whatsapp.ts';

// Dấu phiên bản trang: đổi khi code giao diện đổi. Trang đang mở so với /healthz để tự tải lại sau khi cập nhật bản chạy.
const PAGE_HTML = page();
const BUILD = createHash('sha1').update(PAGE_HTML).digest('hex').slice(0, 12);
const PAGE_OUT = PAGE_HTML.replace('__BUILD__', BUILD);
import { usageReport } from './usage.ts';
import {
  addItem,
  getItem,
  getProject,
  projectDetail,
  listItems,
  listOwners,
  listProjects,
  runProject,
  setEnabled,
  setProjectNote,
  updateItem,
} from './projects.ts';
import { saveMember, searchMembers, syncFromZalo } from './project-members.ts';
import { scheduleExport } from './project-export.ts';
import { buildDigest, digestInfo, groupSenders, reminderFor, sendDigest } from './project-digest.ts';
import { huntState, runScan, scanning } from './hunt/scan.ts';
import { getReport, listReports, liveAlerts, reportRunning, reportSchedule, runReport } from './daily-report.ts';
import { decide } from './hunt/store.ts';
import { writeExport } from './hunt/export.ts';
import {
  claudeMemory,
  deleteRow,
  editEvent,
  editOrg,
  editPerson,
  importFromApp,
  memoryOverview,
  orgDetail,
  personDetail,
  remember,
  type RememberIn,
} from './memory.ts';
import { quickNote } from './quick-note.ts';
import { deleteGoal, deleteSite, listGoals, listSites, logSite, saveGoal, saveSite } from './mat-bang.ts';
import { deleteTemplate, fillTemplate, listTemplates, logSent, saveTemplate } from './mail-templates.ts';
import {
  authUrl,
  calEvents,
  createEvent,
  deleteEvent,
  disconnect,
  getMailThread,
  googleStatus,
  handleCallback,
  setConnectError,
  searchMail, mailInbox,
  replyMail,
  respondEvent,
  sendMail,
  syncGoogle,
} from './google.ts';
import { allLinks, dealDetail, groupTryoh, linkDeal, refreshTryoh, tryohEnabled, tryohRefreshing, tryohSnapshot } from './tryoh.ts';
import {
  analyzeAndSaveCall,
  callsHealth,
  deleteCall,
  getCall,
  ingestCallRecording,
  ingestCallTranscript,
  ingestUploadedAudio,
  listCalls,
  runCallAction,
  skipCallAction,
  updateCallAction,
} from './calls.ts';

// No web framework on purpose. This process holds live personal Zalo sessions
// for every sale; every dependency it takes is a way for someone else's code to
// reach those sessions, so the HTTP surface is hand-rolled against node:http.

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  // timingSafeEqual throws on length mismatch, which would itself leak length.
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// Mỗi lần cổng khởi động lại là một mã mới: trang thấy mã đổi thì tự tải lại để lấy giao diện mới.
const BOOT_ID = Date.now().toString(36);

function tokenFrom(req: IncomingMessage, url: URL): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim();
  const q = url.searchParams.get('token');
  if (q) return q;
  const cookie = req.headers.cookie ?? '';
  const match = /(?:^|;\s*)gw_token=([^;]+)/.exec(cookie);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

async function readBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    // A gateway that sends chat messages has no business accepting megabytes.
    if (size > maxBytes) throw new Error('body quá lớn');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function startServer(): void {
  const server = createServer((req, res) => {
    void handle(req, res).catch((err) => {
      json(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    });
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[server] cổng ${config.port} đã có chương trình khác dùng. ` +
          `Xem ai đang giữ: lsof -nP -iTCP:${config.port} -sTCP:LISTEN — hoặc đổi PORT trong .env.`,
      );
      process.exit(1);
    }
    throw err;
  });

  server.listen(config.port, config.host, () => {
    console.log(`[server] http://${config.host}:${config.port}?token=<GATEWAY_TOKEN>`);
    // Trong Docker phải nghe 0.0.0.0 bên trong container; chặn ra ngoài là việc
    // của docker-compose (chỉ publish lên 127.0.0.1 của máy chủ).
    if (config.host === '0.0.0.0' && !process.env.IN_DOCKER) {
      console.warn(
        '[server] ⚠️  HOST=0.0.0.0 — cổng này giữ phiên Zalo của mọi sale, đừng phơi ra internet. ' +
          'Dùng 127.0.0.1 hoặc IP Tailscale.',
      );
    }
  });
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const path = url.pathname;

  // Liveness stays open so a supervisor can probe it without holding the token.
  if (path === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Build': BUILD, 'Cache-Control': 'no-store' });
    res.end('ok');
    return;
  }

  // Google quay về đây sau khi đăng nhập. Không đòi token: cookie SameSite=Strict
  // không đi theo lượt chuyển hướng từ accounts.google.com. Thay vào đó `state`
  // ngẫu nhiên, dùng một lần, chỉ trang đã có token mới xin được (google.ts).
  if (path === '/oauth/google/callback') {
    let msg: string;
    try {
      const err = url.searchParams.get('error');
      if (err) throw new Error(err === 'access_denied' ? 'bạn đã bấm từ chối' : err);
      msg = `Đã kết nối ${await handleCallback(url.searchParams.get('state') ?? '', url.searchParams.get('code') ?? '')}.`;
    } catch (e) {
      msg = `Chưa kết nối được: ${e instanceof Error ? e.message : String(e)}`;
      console.error('[google]', msg);
      setConnectError(msg);
    }
    const ok = msg.startsWith('Đã kết nối');
    const safe = msg.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    // Chuyển về trang bằng script của chính trang này (cùng site), để cookie token đi theo.
    // Thành công thì tự quay về; lỗi thì đứng lại cho đọc được.
    res.end(
      `<!doctype html><meta charset="utf-8"><title>Google</title><div style="font:15px system-ui;padding:24px;line-height:1.6"><p>${safe}</p>` +
        (ok
          ? `<p>Đang quay lại cổng…</p><script>setTimeout(function(){location.replace('/#mail')},1200)</script>`
          : `<p><a href="/#mail">Quay lại cổng</a></p>`) +
        `</div>`,
    );
    return;
  }

  const token = tokenFrom(req, url);
  if (!token || !constantTimeEqual(token, config.token)) {
    json(res, 401, { ok: false, error: 'sai hoặc thiếu token' });
    return;
  }

  const threadRoute = /^\/api\/threads\/(\d+)\/([^/]+)(?:\/([a-z-]+))?$/.exec(path);
  if (threadRoute?.[1] && threadRoute[2]) {
    const account = getAccount(Number(threadRoute[1]));
    if (!account) {
      json(res, 404, { ok: false, error: 'không có tài khoản này' });
      return;
    }
    await handleThread(req, res, account, decodeURIComponent(threadRoute[2]), threadRoute[3] ?? '');
    return;
  }

  const projectRoute = /^\/api\/projects\/([^/]+)(?:\/(refresh|items|members|sync-members|remind|deals))?$/.exec(path);
  if (projectRoute?.[1]) {
    await handleProject(req, res, decodeURIComponent(projectRoute[1]), projectRoute[2] ?? '');
    return;
  }

  const itemRoute = /^\/api\/project-items\/(\d+)$/.exec(path);
  if (itemRoute?.[1] && req.method === 'PATCH') {
    const id = Number(itemRoute[1]);
    if (!(await getItem(id))) {
      json(res, 404, { ok: false, error: 'không có việc này' });
      return;
    }
    const body = await readBody(req);
    const patch: Parameters<typeof updateItem>[1] = {};
    if (typeof body.title === 'string') patch.title = body.title;
    if (typeof body.ownerName === 'string') patch.ownerName = body.ownerName;
    if (typeof body.due === 'string' || body.due === null) patch.due = body.due as string | null;
    if (typeof body.status === 'string') patch.status = body.status;
    if (typeof body.progress === 'string') patch.progress = body.progress;
    json(res, 200, { ok: true, item: await updateItem(id, patch) });
    return;
  }

  if (path.startsWith('/api/hunt/')) {
    await handleHunt(req, res, path);
    return;
  }

  if (path.startsWith('/api/google/')) {
    await handleGoogle(req, res, path);
    return;
  }

  if (path === '/api/tryoh' || path.startsWith('/api/tryoh/')) {
    await handleTryoh(req, res, path);
    return;
  }

  if (path === '/api/memory' || path.startsWith('/api/memory/')) {
    await handleMemory(req, res, path, url);
    return;
  }

  if (path === '/api/sites' || path.startsWith('/api/sites/') || path === '/api/site-goals' || path.startsWith('/api/site-goals/')) {
    await handleSites(req, res, path);
    return;
  }

  if (path === '/api/legal' || path.startsWith('/api/legal/')) {
    await handleLegal(req, res, path, url);
    return;
  }

  if (path === '/api/marketing' || path.startsWith('/api/marketing/')) {
    await handleMarketing(req, res, path);
    return;
  }

  if (path === '/api/mail-templates' || path.startsWith('/api/mail-templates/')) {
    await handleMailTemplates(req, res, path, url);
    return;
  }

  if (path.startsWith('/api/social/')) {
    await handleSocial(req, res, path);
    return;
  }

  if (path === '/api/whatsapp' || path.startsWith('/api/whatsapp/')) {
    await handleWhatsapp(req, res, path, url);
    return;
  }

  if (path === '/api/calls' || path.startsWith('/api/calls/')) {
    await handleCalls(req, res, path);
    return;
  }

  const accountRoute = /^\/api\/accounts\/(\d+)(?:\/([a-z.-]+))?$/.exec(path);
  if (accountRoute?.[1]) {
    const account = getAccount(Number(accountRoute[1]));
    if (!account) {
      json(res, 404, { ok: false, error: 'không có tài khoản này' });
      return;
    }
    await handleAccount(req, res, account, accountRoute[2] ?? '', url);
    return;
  }

  switch (`${req.method} ${path}`) {
    case 'GET /': {
      // Park the token in a cookie so the page can poll without carrying it in
      // every URL (and out of the browser history / server logs).
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `gw_token=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/`,
      });
      res.end(PAGE_OUT);
      return;
    }

    case 'GET /api/overview': {
      const stats = new Map((await todayStats()).map((s) => [s.accountId, s]));
      json(res, 200, {
        ok: true,
        boot: BOOT_ID,
        inboxSend: config.inboxSend,
        tryoh: tryohEnabled(),
        waitMinutes: WAIT_MINUTES,
        ai: {
          enabled: aiEnabled(),
          model: config.aiModel,
          notes: aiEnabled() && config.aiNotes,
          autoReply: aiEnabled() ? config.aiAutoReply : 'off',
          projectModel: config.projectModel,
        },
        accounts: listAccounts().map((a) => ({ ...a.getStatus(), today: stats.get(a.id) ?? null })),
      });
      return;
    }

    case 'POST /api/accounts': {
      const body = await readBody(req);
      const label = str(body.label, 80);
      if (!label) {
        json(res, 400, { ok: false, error: 'thiếu tên sale' });
        return;
      }
      const a = await createAccount(label, str(body.phone, 20));
      json(res, 201, { ok: true, account: a.getStatus() });
      return;
    }

    case 'GET /api/threads': {
      const acc = Number(url.searchParams.get('account') ?? '');
      const waiting = url.searchParams.get('waiting') === '1';
      const threads = await listThreads({
        accountId: Number.isInteger(acc) && acc > 0 ? acc : undefined,
        search: url.searchParams.get('q') ?? '',
        waitingMinutes: waiting ? WAIT_MINUTES : undefined,
        newFriends: url.searchParams.get('new') === '1',
        party: url.searchParams.get('party') ?? undefined,
      });
      json(res, 200, { ok: true, threads });
      return;
    }

    case 'GET /api/ai-usage': {
      json(res, 200, { ok: true, ...(await usageReport()) });
      return;
    }

    case 'GET /api/projects': {
      json(res, 200, { ok: true, aiEnabled: aiEnabled(), projects: await listProjects(), owners: await listOwners() });
      return;
    }

    case 'GET /api/report': {
      const id = Number(url.searchParams.get('id')) || undefined;
      json(res, 200, {
        ok: true,
        report: await getReport(id),
        list: await listReports(),
        running: reportRunning(),
        schedule: reportSchedule(),
      });
      return;
    }

    case 'GET /api/funnel/days': {
      json(res, 200, { ok: true, ...(await activityDays(Number(url.searchParams.get('n')) || 14)) });
      return;
    }
    case 'GET /api/funnel': {
      json(res, 200, { ok: true, ...(await funnelView()) });
      return;
    }

    case 'GET /api/relationship': {
      // Gợi ý gắn sao (theo tài khoản) + dịp hỏi thăm sắp tới của người đã gắn sao.
      const acc = getAccount(Number(url.searchParams.get('account')));
      json(res, 200, {
        ok: true,
        suggest: acc ? await suggestImportant(acc.id) : [],
        upcoming: await upcomingTouches(Number(url.searchParams.get('days')) || 10),
      });
      return;
    }

    case 'GET /api/alerts': {
      json(res, 200, { ok: true, ...(await liveAlerts()) });
      return;
    }

    case 'GET /api/agents/summary': {
      json(res, 200, { ok: true, ...(await buildAgentsSummary()) });
      return;
    }

    case 'POST /api/report/run': {
      // Có thể mất vài phút (đọc nhóm + AI): chạy nền, trang tự hỏi lại.
      void runReport('tay').catch((err) => console.error('[report]', err));
      json(res, 202, { ok: true, running: true });
      return;
    }

    case 'GET /api/digest': {
      json(res, 200, { ok: true, text: await buildDigest({ withDeals: !config.digestTo }), ...(await digestInfo()) });
      return;
    }

    case 'POST /api/digest/send': {
      // Gửi về Zalo của chính quản lý, không phải cho khách: không cần INBOX_SEND.
      const r = await sendDigest();
      json(res, r.ok ? 200 : 409, r);
      return;
    }

    case 'GET /api/project-members': {
      json(res, 200, { ok: true, members: await searchMembers(url.searchParams.get('q') ?? '') });
      return;
    }

    case 'GET /api/project-items': {
      const status = url.searchParams.get('status') === 'all' ? 'all' : 'active';
      json(res, 200, {
        ok: true,
        items: await listItems({
          owner: url.searchParams.get('owner') ?? undefined,
          groupId: url.searchParams.get('group') || undefined,
          status,
        }),
      });
      return;
    }

    case 'GET /api/messages': {
      const limit = Number(url.searchParams.get('limit') ?? '50');
      const acc = Number(url.searchParams.get('account') ?? '');
      json(res, 200, {
        ok: true,
        messages: await getRecent(Number.isFinite(limit) ? limit : 50, Number.isInteger(acc) && acc > 0 ? acc : undefined),
      });
      return;
    }

    default: {
      json(res, 404, { ok: false, error: 'không có route này' });
    }
  }
}

/** /api/accounts/:id[/action] — đăng nhập, QR, đổi tên, lưu trữ một tài khoản sale. */
// Săn khách: tín hiệu tuyển dụng / Facebook, quét tay, đánh dấu đã xử lý.
async function handleHunt(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  switch (`${req.method} ${path}`) {
    case 'GET /api/hunt/state':
      json(res, 200, { ok: true, ...huntState() });
      return;
    case 'POST /api/hunt/scan': {
      const body = await readBody(req);
      if (scanning()) {
        json(res, 409, { ok: false, error: `Đang quét (${scanning()})` });
        return;
      }
      void runScan({ jobs: body.jobs !== false, fb: body.fb === true }).catch((err) =>
        console.error(`[quét] ${(err as Error).message}`),
      );
      json(res, 202, { ok: true });
      return;
    }
    // { key, status: 'done' | 'skip' | null }. key là key công ty, hoặc id bài Facebook.
    case 'POST /api/hunt/decide': {
      const body = await readBody(req);
      const key = str(body.key);
      if (!key) {
        json(res, 400, { ok: false, error: 'thiếu key' });
        return;
      }
      await decide(key, body.status === 'done' || body.status === 'skip' ? body.status : null);
      writeExport();
      json(res, 200, { ok: true });
      return;
    }
  }
  json(res, 404, { ok: false, error: 'not found' });
}

async function handleAccount(
  req: IncomingMessage,
  res: ServerResponse,
  a: Account,
  action: string,
  url: URL,
): Promise<void> {
  switch (`${req.method} ${action}`) {
    case 'GET ': {
      json(res, 200, { ok: true, account: a.getStatus() });
      return;
    }

    case 'PATCH ': {
      const body = await readBody(req);
      const label = str(body.label, 80) || a.label;
      const phone = typeof body.phone === 'string' ? str(body.phone, 20) : a.phone;
      await renameAccount(a.id, label, phone);
      json(res, 200, { ok: true, account: a.getStatus() });
      return;
    }

    case 'GET qr.png': {
      const png = a.getQr();
      if (!png) {
        json(res, 404, { ok: false, error: 'chưa có mã QR' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      res.end(png);
      return;
    }

    case 'POST login': {
      a.startQrLogin();
      json(res, 202, { ok: true, account: a.getStatus() });
      return;
    }

    case 'POST logout': {
      await a.logout();
      json(res, 200, { ok: true });
      return;
    }

    case 'POST reconnect': {
      const ok = await a.reconnect();
      json(res, ok ? 200 : 409, { ok, error: ok ? undefined : 'không đăng nhập lại được bằng phiên đã lưu — bấm Quét QR' });
      return;
    }

    case 'POST archive': {
      await archiveAccount(a.id);
      json(res, 200, { ok: true });
      return;
    }

    case 'GET people': {
      json(res, 200, { ok: true, people: await searchContacts(a.id, url.searchParams.get('q') ?? '') });
      return;
    }

    case 'POST lookup': {
      const body = await readBody(req);
      const phone = str(body.phone, 20);
      if (!phone) {
        json(res, 400, { ok: false, error: 'thiếu số điện thoại' });
        return;
      }
      const r = await a.lookupPhone(phone);
      json(res, r.ok ? 200 : r.code === 'not_logged_in' ? 409 : 404, r);
      return;
    }

    case 'POST message': {
      // Nhắn cho người chưa có hội thoại (bạn bè chưa từng chat, hoặc tra bằng SĐT).
      // Hội thoại đã có thì dùng /api/threads/:id/:thread/send như thường.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req);
      const uid = str(body.uid, 64);
      const text = typeof body.text === 'string' ? body.text : '';
      if (!uid) {
        json(res, 400, { ok: false, error: 'thiếu người nhận' });
        return;
      }
      const r = await a.sendText(uid, text, false, 'inbox');
      if (r.ok) {
        json(res, 200, { ...r, threadId: uid });
        return;
      }
      sendResult(res, r);
      return;
    }

    case 'POST friend': {
      const body = await readBody(req);
      const phone = str(body.phone, 20);
      if (!phone) {
        json(res, 400, { ok: false, error: 'thiếu số điện thoại' });
        return;
      }
      const result = await a.inviteByPhone(phone, str(body.note, 150));
      json(res, result.ok ? 200 : result.code === 'not_logged_in' ? 409 : 422, result);
      return;
    }

    default: {
      json(res, 404, { ok: false, error: 'không có route này' });
    }
  }
}

function sendResult(res: ServerResponse, result: SendResult): void {
  // 429 is reserved for the throttle, so a caller can tell "slow down and
  // retry" apart from "this will never work until you log in".
  const status = result.ok
    ? 200
    : result.code === 'rate_limited'
      ? 429
      : result.code === 'bad_request'
        ? 400
        : result.code === 'not_logged_in'
          ? 409
          : 502;
  json(res, status, result);
}

/** /api/threads/:accountId/:threadId[/action] — mọi thao tác của inbox trên một hội thoại. */
async function handleThread(
  req: IncomingMessage,
  res: ServerResponse,
  a: Account,
  threadId: string,
  action: string,
): Promise<void> {
  const thread = await getThread(a.id, threadId);
  if (!thread) {
    json(res, 404, { ok: false, error: 'không có hội thoại này' });
    return;
  }
  const isGroup = thread.threadType === 'group';

  switch (`${req.method} ${action}`) {
    case 'GET ': {
      await markRead(a.id, threadId);
      json(res, 200, {
        ok: true,
        thread,
        contact: isGroup ? null : await getContact(a.id, threadId),
        notes: await getNotes(a.id, threadId),
        project: isGroup ? await projectWithItems(threadId) : null,
        settings: thread.settings,
        autoReply: await autoReplyOn(a.id, threadId, isGroup),
      });
      return;
    }

    case 'POST send': {
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req);
      const text = typeof body.text === 'string' ? body.text : '';
      sendResult(res, await a.sendText(threadId, text, isGroup, 'inbox'));
      return;
    }

    case 'POST send-image': {
      // Ảnh dán / chọn từ trang web: base64 + kích thước do trình duyệt đo.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req, 15 * 1024 * 1024);
      const m = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof body.image === 'string' ? body.image : '');
      const width = Math.round(Number(body.width));
      const height = Math.round(Number(body.height));
      if (!m?.[1] || !m[2] || !(width > 0) || !(height > 0)) {
        json(res, 400, { ok: false, code: 'bad_request', reason: 'ảnh không hợp lệ (chỉ nhận png, jpg, gif, webp)' });
        return;
      }
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const data = Buffer.from(m[2], 'base64');
      if (data.length > 10 * 1024 * 1024) {
        json(res, 400, { ok: false, code: 'bad_request', reason: 'ảnh quá 10MB' });
        return;
      }
      const caption = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      sendResult(res, await a.sendImage(threadId, { data, filename: `anh-${Date.now()}.${ext}`, width, height }, caption, isGroup, 'inbox'));
      return;
    }

    case 'POST send-file': {
      // File bất kỳ chọn / kéo thả từ trang web: {name, data: data-URL base64, text}.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req, 36 * 1024 * 1024);
      const m = /^data:[^,]*;base64,([A-Za-z0-9+/=]+)$/.exec(typeof body.data === 'string' ? body.data : '');
      const name = (typeof body.name === 'string' ? body.name : '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 200);
      if (!m?.[1] || !/\.[a-z0-9]{1,8}$/i.test(name)) {
        json(res, 400, { ok: false, code: 'bad_request', reason: 'file không hợp lệ (cần tên có đuôi, ví dụ bao-gia.pdf)' });
        return;
      }
      const data = Buffer.from(m[1], 'base64');
      if (data.length > 25 * 1024 * 1024) {
        json(res, 400, { ok: false, code: 'bad_request', reason: 'file quá 25MB' });
        return;
      }
      const caption = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
      sendResult(res, await a.sendFile(threadId, { data, filename: name }, caption, isGroup, 'inbox'));
      return;
    }

    case 'POST react': {
      // {"msgId":"…","icon":"/-heart"} thả; icon "" để gỡ.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req);
      const msg = await getMessage(a.id, threadId, str(body.msgId, 64));
      if (!msg) {
        json(res, 404, { ok: false, error: 'không thấy tin này' });
        return;
      }
      const r = await a.react(msg, typeof body.icon === 'string' ? body.icon.slice(0, 16) : '');
      json(res, r.ok ? 200 : r.code === 'bad_request' ? 422 : 502, r);
      return;
    }

    case 'POST forward': {
      // Chuyển tiếp một tin sang tối đa 5 hội thoại KHÁC của cùng tài khoản.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false)' });
        return;
      }
      const body = await readBody(req);
      const msg = await getMessage(a.id, threadId, str(body.msgId, 64));
      if (!msg) {
        json(res, 404, { ok: false, error: 'không thấy tin này' });
        return;
      }
      const targets = (Array.isArray(body.targets) ? body.targets : [])
        .filter((t): t is string => typeof t === 'string' && !!t.trim())
        .slice(0, 5);
      if (!targets.length) {
        json(res, 400, { ok: false, error: 'chưa chọn nơi nhận' });
        return;
      }
      const results: { threadId: string; ok: boolean; reason?: string }[] = [];
      for (const to of targets) {
        const t = await getThread(a.id, to, 1);
        const r = await a.forward(msg, to, t?.threadType === 'group', 'inbox');
        results.push({ threadId: to, ok: r.ok, ...(r.ok ? {} : { reason: r.reason }) });
      }
      json(res, 200, { ok: results.some((r) => r.ok), results });
      return;
    }

    case 'POST suggest': {
      if (!aiEnabled()) {
        json(res, 409, { ok: false, error: 'AI chưa bật (đặt ANTHROPIC_API_KEY hoặc AI_BACKEND=claude-code)' });
        return;
      }
      json(res, 200, { ok: true, ...(await suggestReply(a.id, threadId)) });
      return;
    }

    case 'POST refresh-notes': {
      if (!aiEnabled()) {
        json(res, 409, { ok: false, error: 'AI chưa bật (đặt ANTHROPIC_API_KEY hoặc AI_BACKEND=claude-code)' });
        return;
      }
      json(res, 200, { ok: true, notes: await refreshNotes(a.id, threadId) });
      return;
    }

    case 'POST party': {
      const body = await readBody(req);
      await setParty(a.id, threadId, str(body.party, 20), str(body.org, 120));
      json(res, 200, { ok: true });
      return;
    }

    case 'PUT notes': {
      const body = await readBody(req);
      const manual = typeof body.manual === 'string' ? body.manual : '';
      json(res, 200, { ok: true, notes: await setManualNote(a.id, threadId, manual) });
      return;
    }

    case 'GET relationship': {
      if (isGroup) return json(res, 400, { ok: false, error: 'nhóm không có quan hệ cá nhân' });
      json(res, 200, { ok: true, relationship: await getRelationship(a.id, threadId) });
      return;
    }

    case 'POST relationship': {
      if (isGroup) return json(res, 400, { ok: false, error: 'nhóm không có quan hệ cá nhân' });
      const body = await readBody(req);
      const patch: { important?: boolean; dismissed?: boolean } = {};
      if (typeof body.important === 'boolean') patch.important = body.important;
      if (typeof body.dismissed === 'boolean') patch.dismissed = body.dismissed;
      json(res, 200, { ok: true, relationship: await setImportant(a.id, threadId, patch) });
      return;
    }

    case 'POST relationship-refresh': {
      if (!aiEnabled()) {
        json(res, 409, { ok: false, error: 'AI chưa bật (đặt ANTHROPIC_API_KEY hoặc AI_BACKEND=claude-code)' });
        return;
      }
      json(res, 200, { ok: true, relationship: await refreshPersonal(a.id, threadId) });
      return;
    }

    case 'POST settings': {
      const body = await readBody(req);
      const patch: { autoReply?: boolean; needsHuman?: boolean; needsHumanReason?: string } = {};
      if (typeof body.autoReply === 'boolean') patch.autoReply = body.autoReply;
      if (typeof body.needsHuman === 'boolean') {
        patch.needsHuman = body.needsHuman;
        if (!body.needsHuman) patch.needsHumanReason = '';
      }
      const settings = await updateSettings(a.id, threadId, patch);
      json(res, 200, { ok: true, settings, autoReply: await autoReplyOn(a.id, threadId, isGroup) });
      return;
    }

    default: {
      json(res, 404, { ok: false, error: 'không có route này' });
    }
  }
}

const projectWithItems = projectDetail;

/**
 * /api/mail-templates — thư mẫu ở tab Mail (mail-templates.ts).
 *   GET  /api/mail-templates?q=           danh sách (+ nhóm)
 *   POST /api/mail-templates {name, grp, subject, body, note, key?, byAi?}  thêm / ghi đè theo key
 *   POST /api/mail-templates/:id {...}     sửa
 *   DELETE /api/mail-templates/:id
 *   GET  /api/mail-templates/:id/fill?to=  điền {ten} {cong_ty} {chuc_danh} theo người nhận
 */
async function handleMailTemplates(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
  try {
    if (req.method === 'GET' && path === '/api/mail-templates') {
      json(res, 200, { ok: true, ...(await listTemplates(url.searchParams.get('q') ?? '')) });
      return;
    }
    if (req.method === 'POST' && path === '/api/mail-templates') {
      json(res, 200, { ok: true, template: await saveTemplate(await readBody(req)) });
      return;
    }
    const m = /^\/api\/mail-templates\/(\d+)(\/fill)?$/.exec(path);
    if (m?.[1]) {
      const id = Number(m[1]);
      if (req.method === 'GET' && m[2]) {
        json(res, 200, { ok: true, ...(await fillTemplate(id, url.searchParams.get('to') ?? '')) });
        return;
      }
      if (req.method === 'POST' && !m[2]) {
        json(res, 200, { ok: true, template: await saveTemplate({ ...(await readBody(req)), id }) });
        return;
      }
      if (req.method === 'DELETE' && !m[2]) {
        json(res, 200, { ok: await deleteTemplate(id) });
        return;
      }
    }
    json(res, 404, { ok: false, error: 'không có đường này' });
  } catch (err) {
    json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

/** /api/marketing[...] — lịch đăng bài + tài khoản cần có cho SEO/web (marketing.ts). */
async function handleMarketing(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  try {
    if (req.method === 'GET' && path === '/api/marketing') {
      json(res, 200, { ok: true, ...(await marketingView()) });
      return;
    }
    if (req.method === 'POST' && path === '/api/marketing/post') {
      json(res, 200, { ok: true, ...(await upsertPost(await readBody(req))) });
      return;
    }
    const m = /^\/api\/marketing\/(post|account)\/(\d+)$/.exec(path);
    if (req.method === 'POST' && m?.[1] && m[2]) {
      json(res, 200, { ok: true, ...(await patchMarketing(m[1] as 'post' | 'account', Number(m[2]), await readBody(req))) });
      return;
    }
    json(res, 404, { ok: false, error: 'không có đường này' });
  } catch (err) {
    json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

/**
 * /api/social/... — tab Facebook và tab LinkedIn (social.ts).
 *   GET  /api/social/fb|li              trạng thái, số đếm, lượt chạy, hàng chờ
 *   POST /api/social/fb|li/run          chạy ngay (Trí bấm)
 *   POST /api/social/fb|li/auto {on}    bật/tắt tự chạy theo giờ
 *   POST /api/social/fb|li/pause {on}   tạm dừng (tắt tự chạy + dừng lượt đang chạy) / tiếp tục
 *   POST /api/social/action {...}       thêm nháp (Claude ở phiên khác soạn lời mời…)
 *   POST /api/social/action/:id {status?, text?}  Trí duyệt / bỏ / sửa nháp
 *   POST /api/social/opp/:id {status?, note?}     cơ hội FB: hunt | later | skip | new
 *   POST /api/social/opp/:id/comment {text?}      đưa bình luận gợi ý vào hàng chờ duyệt
 *   POST /api/social/opp/:id/assign {owner?, due?, note?}  giao sale: thành việc trong dự án TryOh
 *   POST /api/social/farm {url}                   đọc bình luận một bài FB ở lượt kế tiếp (thu agency)
 *   POST /api/social/lead/:id {status?, note?}    người bình luận: new | zalo | done | skip
 *   POST /api/social/lead/:id/zalo {accountId, note?}  gửi kết bạn Zalo theo SĐT họ để lại
 *   POST /api/social/lesson/:id {on}              bật / tắt một điều AI đã học
 */
async function handleSocial(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  try {
    const m = /^\/api\/social\/(fb|li)(?:\/(run|auto|pause))?$/.exec(path);
    if (m && isChannel(m[1])) {
      const ch = m[1];
      if (req.method === 'GET' && !m[2]) {
        json(res, 200, { ok: true, ...(await socialView(ch)) });
        return;
      }
      if (req.method === 'POST' && m[2] === 'run') {
        json(res, 200, { ok: true, ...(await startRun(ch, 'manual')) });
        return;
      }
      if (req.method === 'POST' && m[2] === 'pause') {
        await pauseChannel(ch, (await readBody(req)).on !== false);
        json(res, 200, { ok: true });
        return;
      }
      if (req.method === 'POST' && m[2] === 'auto') {
        await setAuto(ch, (await readBody(req)).on === true);
        json(res, 200, { ok: true });
        return;
      }
    }
    if (req.method === 'POST' && path === '/api/social/action') {
      json(res, 200, { ok: true, ...(await addDraft((await readBody(req)) as unknown as ActionIn)) });
      return;
    }
    const o = /^\/api\/social\/opp\/(\d+)(\/comment|\/assign)?$/.exec(path);
    if (req.method === 'POST' && o?.[1]) {
      const body = await readBody(req);
      if (o[2] === '/assign') json(res, 200, { ok: true, ...(await assignOpp(Number(o[1]), body)) });
      else if (o[2]) json(res, 200, { ok: true, ...(await queueOppComment(Number(o[1]), typeof body.text === 'string' ? body.text : undefined)) });
      else {
        await decideOpp(Number(o[1]), body);
        json(res, 200, { ok: true });
      }
      return;
    }
    if (req.method === 'POST' && path === '/api/social/farm') {
      json(res, 200, { ok: true, ...(await farmPost(str((await readBody(req)).url, 500))) });
      return;
    }
    const ld = /^\/api\/social\/lead\/(\d+)(\/zalo)?$/.exec(path);
    if (req.method === 'POST' && ld?.[1]) {
      const body = await readBody(req);
      if (!ld[2]) {
        await decideLead(Number(ld[1]), body);
        json(res, 200, { ok: true });
        return;
      }
      const acc = getAccount(Number(body.accountId));
      if (!acc) {
        json(res, 409, { ok: false, error: 'chọn tài khoản Zalo đang kết nối' });
        return;
      }
      const r = await leadZalo(Number(ld[1]), str(body.note, 150), (phone, note) => acc.inviteByPhone(phone, note), acc.id);
      json(res, r.ok ? 200 : 422, { ...r, error: r.ok ? undefined : r.reason });
      return;
    }
    const l = /^\/api\/social\/lesson\/(\d+)$/.exec(path);
    if (req.method === 'POST' && l?.[1]) {
      await setLesson(Number(l[1]), (await readBody(req)).on === true);
      json(res, 200, { ok: true });
      return;
    }
    const a = /^\/api\/social\/action\/(\d+)$/.exec(path);
    if (req.method === 'POST' && a?.[1]) {
      await decideAction(Number(a[1]), await readBody(req));
      json(res, 200, { ok: true });
      return;
    }
    json(res, 404, { ok: false, error: 'không có đường này' });
  } catch (err) {
    json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

/** /api/memory[...] — bộ nhớ chung: người, công ty, tiếp xúc, việc (memory.ts). */
async function handleMemory(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
  if (req.method === 'GET' && path === '/api/memory') {
    json(res, 200, { ok: true, ...(await memoryOverview(url.searchParams.get('q') ?? '')) });
    return;
  }
  if (req.method === 'GET' && path === '/api/memory/claude') {
    json(res, 200, { ok: true, ...(await claudeMemory()) });
    return;
  }
  if (req.method === 'POST' && path === '/api/memory/note') {
    if (!aiEnabled()) {
      json(res, 400, { ok: false, error: 'AI chưa bật, chưa ghi nhanh được' });
      return;
    }
    const { text } = (await readBody(req)) as { text?: string };
    try {
      json(res, 200, { ok: true, ...(await quickNote(String(text ?? ''))) });
    } catch (err) {
      json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (req.method === 'POST' && path === '/api/memory/remember') {
    // Một mẻ nạp (vd danh sách người từ Gmail) lớn hơn hẳn một tin chat.
    const body = (await readBody(req, 2 * 1024 * 1024)) as RememberIn;
    json(res, 200, { ok: true, ...(await remember(body)) });
    return;
  }
  if (req.method === 'POST' && path === '/api/memory/import-app') {
    json(res, 200, { ok: true, ...(await importFromApp()) });
    return;
  }
  const m = /^\/api\/memory\/(person|org|event)\/(\d+)$/.exec(path);
  if (m?.[1] && m[2]) {
    const kind = m[1] as 'person' | 'org' | 'event';
    const id = Number(m[2]);
    if (req.method === 'GET' && kind !== 'event') {
      const d = kind === 'person' ? await personDetail(id) : await orgDetail(id);
      json(res, d ? 200 : 404, d ? { ok: true, ...d } : { ok: false, error: 'không có trong bộ nhớ' });
      return;
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const ok = kind === 'person' ? await editPerson(id, body) : kind === 'org' ? await editOrg(id, body) : await editEvent(id, body);
      json(res, ok ? 200 : 400, { ok });
      return;
    }
    if (req.method === 'DELETE') {
      json(res, 200, { ok: await deleteRow(kind, id) });
      return;
    }
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/legal[...] — pháp nhân (MST, địa chỉ xuất hoá đơn…) AI nhặt từ hội thoại. */
async function handleLegal(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
  if (req.method === 'GET' && path === '/api/legal') {
    const threadId = url.searchParams.get('thread') ?? undefined;
    json(res, 200, { ok: true, entities: await listLegal({ threadId, q: url.searchParams.get('q') ?? '' }) });
    return;
  }
  if (req.method === 'POST' && path === '/api/legal/scan') {
    if (!aiEnabled()) {
      json(res, 400, { ok: false, error: 'AI chưa bật' });
      return;
    }
    json(res, 200, { ok: true, ...(await backfillLegal()) });
    return;
  }
  const m = /^\/api\/legal\/(\d+)$/.exec(path);
  if (m?.[1]) {
    const id = Number(m[1]);
    if (req.method === 'POST') {
      const ok = await editLegal(id, await readBody(req));
      json(res, ok ? 200 : 400, ok ? { ok } : { ok, error: 'không lưu được (MST phải 10 số hoặc 10 số-3 số)' });
      return;
    }
    if (req.method === 'DELETE') {
      json(res, 200, { ok: await deleteLegal(id) });
      return;
    }
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/sites[...], /api/site-goals[...] — bảng Tìm mặt bằng + mục tiêu theo deal (mat-bang.ts) đứng đầu tab Dự án. */
async function handleSites(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  if (req.method === 'GET' && path === '/api/sites') {
    json(res, 200, { ok: true, sites: await listSites(), goals: await listGoals() });
    return;
  }
  const g = /^\/api\/site-goals(?:\/(\d+))?$/.exec(path);
  if (g) {
    if (req.method === 'POST') {
      const goal = await saveGoal({ ...(await readBody(req)), id: g[1] });
      json(res, goal ? 200 : 400, goal ? { ok: true, goal } : { ok: false, error: 'thiếu tên deal' });
      return;
    }
    if (req.method === 'DELETE' && g[1]) {
      json(res, 200, { ok: await deleteGoal(Number(g[1])) });
      return;
    }
  }
  if (req.method === 'POST' && path === '/api/sites') {
    const site = await saveSite(await readBody(req));
    json(res, site ? 200 : 400, site ? { ok: true, site } : { ok: false, error: 'thiếu tên điểm' });
    return;
  }
  const m = /^\/api\/sites\/(\d+)(\/log)?$/.exec(path);
  if (m?.[1]) {
    const id = Number(m[1]);
    if (req.method === 'POST') {
      const body = await readBody(req);
      const site = m[2] ? await logSite(id, body) : await saveSite({ ...body, id });
      json(res, site ? 200 : 404, site ? { ok: true, site } : { ok: false, error: 'không có điểm này' });
      return;
    }
    if (req.method === 'DELETE' && !m[2]) {
      json(res, 200, { ok: await deleteSite(id) });
      return;
    }
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/whatsapp[...] — WhatsApp cá nhân (whatsapp.ts): trạng thái, QR, hội thoại, trả lời. */
async function handleWhatsapp(req: IncomingMessage, res: ServerResponse, path: string, url: URL): Promise<void> {
  if (req.method === 'GET' && path === '/api/whatsapp') {
    json(res, 200, { ok: true, state: waState(), unread: await waUnread(), chats: await waChats(url.searchParams.get('q') ?? '') });
    return;
  }
  if (req.method === 'GET' && path === '/api/whatsapp/qr.png') {
    const png = waQr();
    if (!png) {
      json(res, 404, { ok: false, error: 'không có mã QR' });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    res.end(png);
    return;
  }
  if (req.method === 'POST' && path === '/api/whatsapp/login') {
    await startWaLogin();
    json(res, 200, { ok: true, state: waState() });
    return;
  }
  if (req.method === 'POST' && path === '/api/whatsapp/pair') {
    const body = await readBody(req);
    try {
      json(res, 200, { ok: true, code: await waPairCode(typeof body.phone === 'string' ? body.phone : '') });
    } catch (e) {
      json(res, 400, { ok: false, error: (e as Error).message });
    }
    return;
  }
  if (req.method === 'POST' && path === '/api/whatsapp/logout') {
    await waLogout();
    json(res, 200, { ok: true, state: waState() });
    return;
  }
  if (req.method === 'POST' && path === '/api/whatsapp/memory') {
    json(res, 200, { ok: true, events: await syncWaMemory() });
    return;
  }
  const m = /^\/api\/whatsapp\/chats\/([^/]+)(?:\/(send|read|profile|party|manual|notes))?$/.exec(path);
  if (m?.[1]) {
    const jid = decodeURIComponent(m[1]);
    if (req.method === 'GET' && !m[2]) {
      json(res, 200, { ok: true, messages: await waMessages(jid) });
      return;
    }
    if (req.method === 'POST' && m[2] === 'read') {
      await waMarkRead(jid);
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && m[2] === 'send') {
      // Kèm file (tuỳ chọn): {file: {name, data: data-URL base64}} — giống send-file bên Zalo.
      const body = await readBody(req, 36 * 1024 * 1024);
      const f = body.file as { name?: unknown; data?: unknown } | undefined;
      let file: { name: string; data: Buffer } | undefined;
      if (f) {
        const b64 = /^data:[^,]*;base64,([A-Za-z0-9+/=]+)$/.exec(typeof f.data === 'string' ? f.data : '');
        const name = (typeof f.name === 'string' ? f.name : '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 200);
        if (!b64?.[1] || !/\.[a-z0-9]{1,8}$/i.test(name)) {
          json(res, 400, { ok: false, error: 'file không hợp lệ (cần tên có đuôi, ví dụ bao-gia.pdf)' });
          return;
        }
        file = { name, data: Buffer.from(b64[1], 'base64') };
        if (file.data.length > 25 * 1024 * 1024) {
          json(res, 400, { ok: false, error: 'file quá 25MB' });
          return;
        }
      }
      const r = await waSend(jid, typeof body.text === 'string' ? body.text : '', file);
      json(res, r.ok ? 200 : 400, r);
      return;
    }
    // Hồ sơ khách như Zalo: phân loại, ghi chú tay, ghi chú AI.
    if (req.method === 'GET' && m[2] === 'profile') {
      const p = await waProfile(jid);
      json(res, p ? 200 : 404, p ? { ok: true, profile: p } : { ok: false, error: 'không có hội thoại này' });
      return;
    }
    if (req.method === 'POST' && (m[2] === 'party' || m[2] === 'manual' || m[2] === 'notes')) {
      const body = await readBody(req);
      try {
        const p =
          m[2] === 'party'
            ? await waSetParty(jid, typeof body.party === 'string' ? body.party : '', typeof body.org === 'string' ? body.org : '')
            : m[2] === 'manual'
              ? await waSetManual(jid, typeof body.text === 'string' ? body.text : '')
              : await waRefreshNotes(jid);
        json(res, p ? 200 : 404, p ? { ok: true, profile: p } : { ok: false, error: 'không có hội thoại này' });
      } catch (e) {
        json(res, 400, { ok: false, error: (e as Error).message });
      }
      return;
    }
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/tryoh[...] — deal đọc từ TryOh qua connector của người dùng app. */
async function handleTryoh(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  if (req.method === 'GET' && path === '/api/tryoh') {
    const s = tryohSnapshot();
    json(res, 200, {
      ok: true,
      enabled: tryohEnabled(),
      at: s.at,
      error: s.error,
      refreshing: tryohRefreshing(),
      dealCount: s.deals.length,
      receivables: s.receivables,
      links: await allLinks(),
    });
    return;
  }
  if (req.method === 'POST' && path === '/api/tryoh/refresh') {
    if (!tryohEnabled()) {
      json(res, 409, { ok: false, error: 'chưa bật (cần AI_BACKEND=claude-code và connector TryOh trên claude.ai)' });
      return;
    }
    if (tryohRefreshing()) {
      json(res, 409, { ok: false, error: 'đang đọc TryOh, đợi chút' });
      return;
    }
    void refreshTryoh();
    json(res, 202, { ok: true });
    return;
  }
  const m = /^\/api\/tryoh\/deal\/([0-9a-f-]{36})$/.exec(path);
  if (req.method === 'GET' && m?.[1]) {
    if (!tryohEnabled()) {
      json(res, 409, { ok: false, error: 'chưa bật đọc TryOh' });
      return;
    }
    json(res, 200, { ok: true, ...(await dealDetail(m[1])) });
    return;
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/google/* — Gmail + lịch của chủ máy (google.ts). */
async function handleGoogle(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const route = `${req.method} ${path}`;
  // ?acct=<email>: tài khoản Google đang xem (nhiều tài khoản); bỏ trống = tài khoản chính.
  const who = new URL(req.url ?? '/', 'http://x').searchParams.get('acct')?.slice(0, 200) || null;
  if (route === 'GET /api/google/state') {
    json(res, 200, { ok: true, ...googleStatus(who), inbox: mailInbox(who), events: calEvents(who) });
    return;
  }
  if (route === 'POST /api/google/connect') {
    json(res, 200, { ok: true, url: authUrl(req.headers.host) });
    return;
  }
  if (!googleStatus().connected) {
    json(res, 409, { ok: false, error: 'chưa kết nối Google' });
    return;
  }
  const body = req.method === 'POST' || req.method === 'DELETE' ? await readBody(req) : {};
  switch (route) {
    case 'POST /api/google/disconnect':
      await disconnect(who);
      json(res, 200, { ok: true });
      return;
    case 'POST /api/google/sync':
      await syncGoogle(who);
      json(res, 200, { ok: true, ...googleStatus(who), inbox: mailInbox(who), events: calEvents(who) });
      return;
    case 'POST /api/google/send': {
      const text = str(body.body, 20_000);
      if (!text) {
        json(res, 400, { ok: false, error: 'thư trống' });
        return;
      }
      const threadId = str(body.threadId, 100);
      const sent = threadId
        ? await replyMail(threadId, text, body.all === true, who)
        : { to: [str(body.to, 1000), str(body.cc, 1000)].filter(Boolean).join(', '), subject: str(body.subject, 300) };
      const attach = Array.isArray(body.attach) ? body.attach.map((a) => str(a, 200)).filter(Boolean).slice(0, 5) : [];
      if (!threadId) await sendMail({ to: str(body.to, 1000), cc: str(body.cc, 1000), subject: sent.subject, body: text, attach }, who);
      // Thư đã gửi → Bộ nhớ chung (dòng thời gian người nhận) + đếm lượt dùng thư mẫu.
      logSent({ ...sent, body: text, templateId: Number(body.templateId) || undefined, threadId }).catch((err) =>
        console.error('[thu-mau] ghi bộ nhớ lỗi:', err),
      );
      json(res, 200, { ok: true });
      return;
    }
    case 'POST /api/google/events': {
      const title = str(body.title, 300);
      if (!title) {
        json(res, 400, { ok: false, error: 'thiếu tên lịch' });
        return;
      }
      const event = await createEvent({
        title,
        date: str(body.date, 10),
        time: str(body.time, 5) || undefined,
        minutes: Number(body.minutes) || 60,
        location: str(body.location, 300),
        description: str(body.description, 5000),
        attendees: str(body.attendees, 1000)
          .split(/[,;\s]+/)
          .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)),
        meet: body.meet === true,
      }, who);
      json(res, 201, { ok: true, event });
      return;
    }
  }
  if (route === 'GET /api/google/search') {
    const qs = new URL(req.url ?? '/', 'http://x').searchParams.get('q') ?? '';
    json(res, 200, { ok: true, ...(await searchMail(qs, who)) });
    return;
  }
  const thread = /^\/api\/google\/mail\/([A-Za-z0-9]+)$/.exec(path);
  if (req.method === 'GET' && thread?.[1]) {
    json(res, 200, { ok: true, ...(await getMailThread(thread[1], who)) });
    return;
  }
  const ev = /^\/api\/google\/events\/([A-Za-z0-9_]+)(?:\/(respond))?$/.exec(path);
  if (ev?.[1]) {
    if (req.method === 'DELETE' && !ev[2]) {
      await deleteEvent(ev[1], who);
      json(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && ev[2]) {
      const r = str(body.response, 20);
      if (r !== 'accepted' && r !== 'declined' && r !== 'tentative') {
        json(res, 400, { ok: false, error: 'trả lời phải là accepted | declined | tentative' });
        return;
      }
      await respondEvent(ev[1], r, who);
      json(res, 200, { ok: true });
      return;
    }
  }
  json(res, 404, { ok: false, error: 'không có route này' });
}

/** /api/projects/:groupId[/action] — bộ nhớ dự án của một nhóm Zalo. */
async function handleProject(req: IncomingMessage, res: ServerResponse, groupId: string, action: string): Promise<void> {
  switch (`${req.method} ${action}`) {
    case 'GET ': {
      const p = await projectWithItems(groupId);
      json(res, p ? 200 : 404, p ? { ok: true, project: p } : { ok: false, error: 'nhóm này chưa bật theo dõi' });
      return;
    }

    case 'POST ': {
      const body = await readBody(req);
      if (typeof body.enabled === 'boolean') {
        if (body.enabled && !aiEnabled()) {
          json(res, 409, { ok: false, error: 'AI chưa bật (đặt ANTHROPIC_API_KEY hoặc AI_BACKEND=claude-code)' });
          return;
        }
        await setEnabled(groupId, body.enabled);
      }
      if (!(await getProject(groupId))) {
        json(res, 404, { ok: false, error: 'nhóm này chưa bật theo dõi' });
        return;
      }
      if (typeof body.manual === 'string') await setProjectNote(groupId, body.manual);
      json(res, 200, { ok: true, project: await projectWithItems(groupId) });
      return;
    }

    case 'POST refresh': {
      const p = await getProject(groupId);
      if (!p?.enabled) {
        json(res, 404, { ok: false, error: 'nhóm này chưa bật theo dõi' });
        return;
      }
      const read = await runProject(groupId);
      json(res, 200, { ok: true, read, project: await projectWithItems(groupId) });
      return;
    }

    case 'POST members': {
      // Có uid = sửa người đã có; không có = thêm người ngoài nhóm (vd thủ kho bên khách).
      const body = await readBody(req);
      if (!(await getProject(groupId))?.enabled) {
        json(res, 404, { ok: false, error: 'nhóm này chưa bật theo dõi' });
        return;
      }
      const uid = str(body.uid, 80) || null;
      if (!uid && !str(body.name, 80)) {
        json(res, 400, { ok: false, error: 'thiếu tên' });
        return;
      }
      const pick = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : undefined);
      await saveMember(groupId, uid, {
        name: pick('name'),
        side: pick('side'),
        role: pick('role'),
        org: pick('org'),
        phone: pick('phone'),
        email: pick('email'),
        note: pick('note'),
      });
      scheduleExport(groupId);
      json(res, 200, { ok: true, project: await projectWithItems(groupId) });
      return;
    }

    case 'POST sync-members': {
      const ok = await syncFromZalo(groupId);
      if (ok) scheduleExport(groupId);
      json(res, ok ? 200 : 409, {
        ok,
        error: ok ? undefined : 'không có sale nào trong nhóm đang kết nối Zalo',
        project: await projectWithItems(groupId),
      });
      return;
    }

    case 'GET deals': {
      json(res, 200, { ok: true, ...(await groupTryoh(groupId)) });
      return;
    }

    case 'POST deals': {
      // Gắn / gỡ một deal TryOh với nhóm. Chỉ ghi liên kết; không đụng gì trên TryOh.
      const body = await readBody(req);
      const dealId = str(body.dealId, 80);
      if (!dealId) {
        json(res, 400, { ok: false, error: 'thiếu deal' });
        return;
      }
      if (!(await getProject(groupId))?.enabled) {
        json(res, 404, { ok: false, error: 'nhóm này chưa bật theo dõi' });
        return;
      }
      await linkDeal(groupId, dealId, body.on !== false);
      json(res, 200, { ok: true, ...(await groupTryoh(groupId)) });
      return;
    }

    case 'GET remind': {
      const r = await reminderFor(groupId);
      json(res, r ? 200 : 404, r ? { ok: true, inboxSend: config.inboxSend, ...r } : { ok: false, error: 'nhóm này chưa bật theo dõi' });
      return;
    }

    case 'POST remind': {
      // Tin nhắc đi VÀO nhóm có khách đọc, dưới tên một sale: cùng chốt với ô gửi
      // tin của inbox. Người đã đọc và bấm gửi — cổng không bao giờ tự nhắc.
      if (!config.inboxSend) {
        json(res, 403, { ok: false, code: 'disabled', reason: 'inbox đang ở chế độ chỉ xem (INBOX_SEND=false) — sao chép rồi gửi từ điện thoại' });
        return;
      }
      const body = await readBody(req);
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 3000) : '';
      const senders = await groupSenders(groupId);
      const sender = senders.find((x) => x.id === Number(body.accountId)) ?? null;
      const a = sender ? getAccount(sender.id) : null;
      if (!a) {
        json(res, 409, { ok: false, code: 'not_logged_in', reason: 'sale này không ở trong nhóm hoặc chưa kết nối' });
        return;
      }
      sendResult(res, await a.sendText(groupId, text, true, 'inbox'));
      return;
    }

    case 'POST items': {
      const body = await readBody(req);
      const title = str(body.title, 300);
      if (!title) {
        json(res, 400, { ok: false, error: 'thiếu nội dung việc' });
        return;
      }
      if (!(await getProject(groupId))?.enabled) {
        json(res, 404, { ok: false, error: 'nhóm này chưa bật theo dõi' });
        return;
      }
      const item = await addItem(groupId, {
        kind: str(body.kind, 20),
        title,
        ownerName: str(body.ownerName, 80),
        due: typeof body.due === 'string' ? body.due : null,
      });
      json(res, 201, { ok: true, item });
      return;
    }

    default: {
      json(res, 404, { ok: false, error: 'không có route này' });
    }
  }
}

/** /api/calls[...] — ghi âm cuộc gọi trên Mac, gỡ băng local, tự note & chạy lệnh 1 chạm (calls.ts). */
async function handleCalls(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  if (req.method === 'GET' && path === '/api/calls') {
    const [health, calls] = await Promise.all([callsHealth(), listCalls(50)]);
    json(res, 200, { ok: true, health, calls });
    return;
  }

  if (req.method === 'POST' && path === '/api/calls/ingest') {
    const body = await readBody(req);
    try {
      const call = await ingestCallRecording({
        micPath: typeof body.micPath === 'string' ? body.micPath : undefined,
        sysPath: typeof body.sysPath === 'string' ? body.sysPath : undefined,
        audioPath: typeof body.audioPath === 'string' ? body.audioPath : undefined,
        channel: str(body.channel, 30) || 'zalo-mac',
        customerHint: str(body.customerHint, 120),
        accountId: typeof body.accountId === 'number' ? body.accountId : undefined,
        threadId: str(body.threadId, 120),
        durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
      });
      json(res, 201, { ok: true, call });
    } catch (err) {
      json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && path === '/api/calls/upload') {
    const body = await readBody(req, 60 * 1024 * 1024);
    const name = str(body.name, 200) || 'call.m4a';
    const data = typeof body.data === 'string' ? body.data : '';
    if (!data) {
      json(res, 400, { ok: false, error: 'thiếu dữ liệu file audio' });
      return;
    }
    try {
      const call = await ingestUploadedAudio({
        name,
        dataBase64: data,
        customerHint: str(body.customerHint, 120),
        accountId: typeof body.accountId === 'number' ? body.accountId : undefined,
        threadId: str(body.threadId, 120),
      });
      json(res, 201, { ok: true, call });
    } catch (err) {
      json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'POST' && path === '/api/calls/text') {
    const body = await readBody(req, 512 * 1024);
    const transcript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
    if (!transcript) {
      json(res, 400, { ok: false, error: 'chưa có nội dung cuộc gọi' });
      return;
    }
    try {
      const call = await ingestCallTranscript({
        transcript,
        customerHint: str(body.customerHint, 120),
        accountId: typeof body.accountId === 'number' ? body.accountId : undefined,
        threadId: str(body.threadId, 120),
      });
      json(res, 201, { ok: true, call });
    } catch (err) {
      json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  const actRoute = /^\/api\/calls\/actions\/(\d+)\/(run|skip|edit)$/.exec(path);
  if (actRoute?.[1] && actRoute[2] && req.method === 'POST') {
    const id = Number(actRoute[1]);
    const op = actRoute[2];
    const body = await readBody(req, 128 * 1024);
    try {
      if (op === 'skip') {
        const action = await skipCallAction(id);
        json(res, action ? 200 : 404, action ? { ok: true, action } : { ok: false, error: 'không tìm thấy lệnh' });
      } else if (op === 'edit') {
        const payload = body.payload && typeof body.payload === 'object' ? (body.payload as Record<string, unknown>) : {};
        const action = await updateCallAction(id, payload);
        json(res, action ? 200 : 404, action ? { ok: true, action } : { ok: false, error: 'không sửa được lệnh' });
      } else {
        const payload = body.payload && typeof body.payload === 'object' ? (body.payload as Record<string, unknown>) : undefined;
        const action = await runCallAction(id, payload);
        json(res, 200, { ok: true, action });
      }
    } catch (err) {
      json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  const callRoute = /^\/api\/calls\/(\d+)(?:\/(audio|reanalyze))?$/.exec(path);
  if (callRoute?.[1]) {
    const id = Number(callRoute[1]);
    const sub = callRoute[2] ?? '';
    if (req.method === 'GET' && !sub) {
      const call = await getCall(id);
      json(res, call ? 200 : 404, call ? { ok: true, call } : { ok: false, error: 'không có cuộc gọi này' });
      return;
    }
    if (req.method === 'GET' && sub === 'audio') {
      const call = await getCall(id);
      if (!call?.audio_file || !existsSync(call.audio_file)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const st = statSync(call.audio_file);
      const range = req.headers.range;
      if (range) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(range);
        const start = m?.[1] ? Number(m[1]) : 0;
        const end = m?.[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
        res.writeHead(206, {
          'Content-Type': 'audio/mp4',
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'no-store',
        });
        createReadStream(call.audio_file, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Content-Type': 'audio/mp4',
          'Accept-Ranges': 'bytes',
          'Content-Length': String(st.size),
          'Cache-Control': 'no-store',
        });
        createReadStream(call.audio_file).pipe(res);
      }
      return;
    }
    if (req.method === 'POST' && sub === 'reanalyze') {
      const call = await getCall(id);
      if (!call) {
        json(res, 404, { ok: false, error: 'không có cuộc gọi này' });
        return;
      }
      try {
        const updated = await analyzeAndSaveCall(id, call.transcript, {
          customerHint: call.customer_name || undefined,
          accountId: call.zalo_account_id ?? undefined,
          threadId: call.zalo_thread_id || undefined,
        });
        json(res, 200, { ok: true, call: updated });
      } catch (err) {
        json(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    if (req.method === 'DELETE' && !sub) {
      json(res, 200, { ok: await deleteCall(id) });
      return;
    }
  }

  json(res, 404, { ok: false, error: 'không có route này' });
}

/**
 * Tổng hợp trạng thái sống của 6 AI Agent cho Màn hình chính (Dashboard AI Agents).
 * Mỗi nhánh đều bắt lỗi riêng để một phần trục trặc không kéo sập cả màn hình chính.
 */
async function buildAgentsSummary() {
  const todayVN = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const safe = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

  const [sites, goals, fb, li, stats, allThreads, waUnreadCount, callHealth, calls, alerts, usage] = await Promise.all([
    safe(listSites()),
    safe(listGoals()),
    safe(socialView('fb')),
    safe(socialView('li')),
    safe(todayStats()),
    safe(listThreads({})),
    safe(waUnread()),
    safe(callsHealth()),
    safe(listCalls(30)),
    safe(liveAlerts()),
    safe(usageReport()),
  ]);

  // 1. Agent Tìm Chung cư · Tòa nhà · Mặt bằng
  const siteList = sites ?? [];
  const goalList = goals ?? [];
  const activeSites = siteList.filter((s) => s.stage !== 'bo');
  const isBldg = (k: string) => k === 'chung_cu' || k === 'toa_nha';
  const warmSet = new Set(['da_noi', 'co_gia', 'khao_sat']);
  const isDue = (s: (typeof siteList)[number]) => s.stage !== 'chot' && s.stage !== 'bo' && !!s.due && s.due <= todayVN;
  const bldgs = activeSites.filter((s) => isBldg(s.kind));
  const nextDue = activeSites
    .filter((s) => s.stage !== 'chot' && (s.due || s.nextStep))
    .sort((a, b) => {
      const da = isDue(a) ? 0 : 1;
      const db = isDue(b) ? 0 : 1;
      if (da !== db) return da - db;
      const ba = isBldg(a.kind) ? 0 : 1;
      const bb = isBldg(b.kind) ? 0 : 1;
      if (ba !== bb) return ba - bb;
      return (a.due || '9999').localeCompare(b.due || '9999');
    })
    .slice(0, 3)
    .map((s) => ({ id: s.id, name: s.name, kind: s.kind, stage: s.stage, due: s.due, nextStep: s.nextStep }));

  const buildings = {
    total: activeSites.length,
    buildingsTotal: bldgs.length,
    chungCu: bldgs.filter((s) => s.kind === 'chung_cu').length,
    toaNha: bldgs.filter((s) => s.kind === 'toa_nha').length,
    otherSites: activeSites.length - bldgs.length,
    chot: activeSites.filter((s) => s.stage === 'chot').length,
    buildingsChot: bldgs.filter((s) => s.stage === 'chot').length,
    warm: activeSites.filter((s) => warmSet.has(s.stage)).length,
    buildingsWarm: bldgs.filter((s) => warmSet.has(s.stage)).length,
    dueToday: activeSites.filter(isDue).length,
    buildingsDue: bldgs.filter(isDue).length,
    goals: goalList.length,
    nextDue,
  };

  // 2 & 3. Browser Agents: Facebook & LinkedIn
  const shapeSocial = (v: Awaited<ReturnType<typeof socialView>> | null) => {
    if (!v) return null;
    const last = v.runs[0] ?? null;
    return {
      running: v.running
        ? { startedAt: v.running.startedAt, steps: v.running.steps, step: v.running.last?.text ?? 'Đang chạy…' }
        : null,
      busyOther: v.busy && v.busy !== v.channel ? v.busy : null,
      auto: v.auto,
      hour: v.hour,
      groups: v.groups.length,
      oppsNew: v.opps.filter((o) => o.status === 'new').length,
      leadsNew: v.leads.filter((l) => l.status === 'new' || l.status === 'friend').length,
      drafts: v.actions.filter((a) => a.status === 'draft').length,
      approved: v.actions.filter((a) => a.status === 'approved').length,
      failed: v.actions.filter((a) => a.status === 'failed').length,
      doneToday: v.channel === 'fb' ? (v.done.comment?.today ?? 0) : (v.done.invite?.today ?? 0),
      msgsToday: v.channel === 'li' ? (v.done.message?.today ?? 0) : 0,
      capToday: v.channel === 'fb' ? (v.caps.comment ?? 5) : (v.caps.invite ?? 20),
      lessons: v.lessons.filter((l) => l.active).length,
      lastRun: last
        ? { status: last.status, startedAt: last.started_at, finishedAt: last.finished_at, note: last.note }
        : null,
    };
  };

  // 4. Săn tín hiệu Web & Tuyển dụng
  const h = huntState();
  const openLeads = h.leads.filter((l) => !l.decision || l.newSinceDecision);
  const openPosts = h.posts.filter((p) => !p.decision);
  const hunt = {
    scanning: h.scanning,
    lastScanAt: h.lastScanAt,
    scanHour: h.scanHour,
    hot: openLeads.filter((l) => l.score >= h.hotScore).length,
    openLeads: openLeads.length,
    openPosts: openPosts.length,
    sourcesOk: h.sources.filter((s) => s.status?.ok).length,
    sourcesErr: h.sources.filter((s) => s.status && !s.status.ok).length,
    sourcesTotal: h.sources.length,
  };

  // 5. Chat Zalo & WhatsApp AI
  const accs = listAccounts().map((a) => a.getStatus());
  const statList = stats ?? [];
  const threadList = allThreads ?? [];
  const wa = waState();
  const chat = {
    zaloConnected: accs.filter((a) => a.state.kind === 'connected').length,
    zaloTotal: accs.length,
    inToday: statList.reduce((n, s) => n + s.inbound, 0),
    newToday: statList.reduce((n, s) => n + s.newThreads, 0),
    waiting: statList.reduce((n, s) => n + s.waiting, 0),
    needsHuman: threadList.filter((t) => t.settings.needsHuman).length,
    autoReplyMode: aiEnabled() ? config.aiAutoReply : 'off',
    autoReplyThreads: threadList.filter((t) => t.settings.autoReply).length,
    notesEnabled: aiEnabled() && config.aiNotes,
    waKind: wa.kind,
    waUnread: waUnreadCount ?? 0,
  };

  // 6. Cuộc gọi & Dự án
  const alertList = alerts?.alerts ?? [];
  const callsProjects = {
    callsProcessing: callHealth?.processing ?? 0,
    callsPendingActions: callHealth?.pendingActions ?? 0,
    callsTotal: (calls ?? []).length,
    whisperReady: callHealth?.ready ?? false,
    projects: alerts?.projects ?? 0,
    openTasks: alerts?.open ?? 0,
    khanAlerts: alertList.filter((a) => a.level === 'khan').length,
    chuYAlerts: alertList.filter((a) => a.level === 'chu_y').length,
    reportRunning: reportRunning(),
    reportAt: alerts?.report?.createdAt ?? null,
    reportHours: reportSchedule().hours,
  };

  return {
    meta: {
      aiEnabled: aiEnabled(),
      backend: config.aiBackend,
      model: config.aiModel,
      projectModel: config.projectModel,
      todayVnd: usage?.today.vnd ?? 0,
      budgetVnd: usage?.dailyBudgetVnd ?? 0,
      todayCalls: usage?.today.calls ?? 0,
    },
    agents: {
      buildings,
      facebook: shapeSocial(fb),
      linkedin: shapeSocial(li),
      hunt,
      chat,
      callsProjects,
    },
    alerts: alerts ?? { projects: 0, open: 0, alerts: [], report: null },
  };
}
