import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { getAccount, listAccounts } from './manager.ts';
import { getProject, listItems, listProjects, type Project, type ProjectItem } from './projects.ts';
import { allLinks, STAGE } from './tryoh.ts';

/**
 * Tin gửi RA từ sổ dự án: bản tin buổi sáng cho quản lý, và tin nhắc việc cho một nhóm.
 *
 * Cả hai chỉ ghép lại sổ việc AI đã ghi (projects.ts), KHÔNG gọi AI lần nữa: sổ đã
 * có đủ người nhận, hạn, tình trạng; viết lại bằng AI chỉ tốn tiền và thêm chỗ để
 * bịa. Câu chữ cố định thì quản lý biết trước bản tin trông ra sao.
 *
 * Hai mức an toàn khác nhau, cố ý:
 *   - Bản tin đi về Zalo của CHÍNH quản lý ("Cloud của tôi" hoặc nhóm riêng) nên
 *     được tự gửi theo giờ.
 *   - Tin nhắc việc đi VÀO nhóm dự án, có khách đọc. Cổng chỉ soạn nháp; người
 *     duyệt, sửa rồi bấm gửi. Không bao giờ tự gửi vào nhóm.
 */

const TZ = 'Asia/Ho_Chi_Minh';

function todayVn(): string {
  // en-CA cho ra YYYY-MM-DD.
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

function daysFrom(today: string, due: string): number {
  return Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
}

function ddmm(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

/** "trễ 3 ngày (hạn 03/10)", "hôm nay", "mai", "thứ 5 08/10". */
function dueText(today: string, due: string): string {
  const d = daysFrom(today, due);
  if (d < 0) return `trễ ${-d} ngày (hạn ${ddmm(due)})`;
  if (d === 0) return 'hạn hôm nay';
  if (d === 1) return 'hạn mai';
  const wd = new Date(`${due}T00:00:00+07:00`).toLocaleDateString('vi-VN', { weekday: 'short', timeZone: TZ });
  return `hạn ${wd} ${ddmm(due)}`;
}

const isActive = (i: ProjectItem) => i.kind === 'task' && (i.status === 'open' || i.status === 'blocked');

// ── Bản tin buổi sáng ───────────────────────────────────────────────────────

const SOON_DAYS = 3;
const MAX_LINES = 15;

const HEALTH: Record<string, string> = { on: 'đúng tiến độ', cham: 'có việc trễ', vuong: 'đang vướng', chua_ro: 'chưa rõ' };

function section(title: string, lines: string[]): string {
  if (!lines.length) return '';
  const shown = lines.slice(0, MAX_LINES);
  if (lines.length > MAX_LINES) shown.push(`… và ${lines.length - MAX_LINES} việc nữa`);
  return `${title} (${lines.length})\n${shown.join('\n')}`;
}

const money = (v: number) =>
  v >= 1e9 ? `${(v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ` : `${Math.round(v / 1e5) / 10}tr`;

/**
 * Deal của các nhóm. Chỉ đưa vào khi bản tin đi về Zalo riêng của người dùng
 * (withDeals): nhóm Zalo có thể có khách, không bao giờ đưa tiền vào đó.
 */
async function dealSection(): Promise<string> {
  const links = await allLinks();
  if (!links.length) return '';
  return section(
    'DEAL CÁC NHÓM',
    links.map(
      ({ groupName, deal: d }) =>
        `- ${groupName || 'Nhóm'} ↔ ${d.title}: ${money(d.value)} · ${STAGE[d.stage] ?? d.stage}` +
        (d.warnings.length ? ` — ⚠ ${d.warnings.join('; ')}` : ''),
    ),
  );
}

export async function buildDigest(opts: { withDeals?: boolean } = {}): Promise<string> {
  const today = todayVn();
  const [projects, items, doneRow] = await Promise.all([
    listProjects(),
    listItems({ status: 'active', kind: 'task' }),
    q1<{ n: number }>(
      `SELECT count(*) AS n FROM project_items i JOIN projects p ON p.group_id = i.group_id
       WHERE p.enabled AND i.kind = 'task' AND i.status = 'done' AND i.updated_at > now() - interval '24 hours'`,
    ),
  ]);
  const active = items.filter(isActive);
  const tag = (i: ProjectItem) => ` · [${i.projectName || 'Nhóm'}]`;
  const who = (i: ProjectItem) => (i.ownerName ? `${i.ownerName}: ` : '');
  const mine = (i: ProjectItem) => config.digestMe.includes(i.ownerName.trim().toLowerCase());

  const late = active.filter((i) => i.due && daysFrom(today, i.due) < 0);
  const soon = active.filter((i) => i.due && daysFrom(today, i.due) >= 0 && daysFrom(today, i.due) <= SOON_DAYS);
  const shownIds = new Set([...late, ...soon].map((i) => i.id));
  const stuck = active.filter((i) => i.status === 'blocked' && !shownIds.has(i.id));
  const unowned = active.filter((i) => !i.ownerName && !shownIds.has(i.id));
  const watch = projects.filter((p) => p.health === 'vuong' || p.health === 'cham' || p.risks.length);

  const dateLine = new Date().toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: TZ,
  });
  const head = [
    `BẢN TIN DỰ ÁN · ${dateLine}`,
    [
      `${projects.length} dự án`,
      `${active.length} việc mở`,
      late.length ? `${late.length} trễ hạn` : '',
      doneRow?.n ? `24 giờ qua xong ${doneRow.n} việc` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  ].join('\n');

  const line = (i: ProjectItem, withOwner: boolean) =>
    `- ${withOwner ? who(i) : ''}${i.title}${i.due ? ` — ${dueText(today, i.due)}` : ''}` +
    `${i.status === 'blocked' ? ` — đang vướng${i.progress ? `: ${i.progress}` : ''}` : ''}${tag(i)}`;

  const parts = [
    head,
    config.digestMe.length
      ? section(
          'VIỆC CỦA BẠN',
          active.filter(mine).map((i) => line(i, false)),
        )
      : '',
    section('TRỄ HẠN', late.filter((i) => !mine(i)).map((i) => line(i, true))),
    section(`TỚI HẠN ${SOON_DAYS} NGÀY TỚI`, soon.filter((i) => !mine(i)).map((i) => line(i, true))),
    section('ĐANG KẸT', stuck.filter((i) => !mine(i)).map((i) => line(i, true))),
    section('CHƯA AI NHẬN', unowned.map((i) => line(i, false))),
    section(
      'DỰ ÁN CẦN ĐỂ Ý',
      watch.map((p) => `- ${p.name || 'Nhóm'} (${HEALTH[p.health] ?? p.health})${p.risks.length ? `: ${p.risks.join('; ')}` : ''}`),
    ),
    opts.withDeals ? await dealSection() : '',
  ].filter(Boolean);

  if (parts.length === 1) parts.push(projects.length ? 'Không có việc trễ, tới hạn hay đang kẹt.' : 'Chưa theo dõi dự án nào.');
  return parts.join('\n\n');
}

/** Zalo cắt tin quá dài: chia theo dòng, mỗi phần dưới ~1800 ký tự. */
function chunks(text: string, max = 1800): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ln of text.split('\n')) {
    const piece = ln.length > max ? ln.slice(0, max - 1) + '…' : ln;
    if (cur && cur.length + 1 + piece.length > max) {
      out.push(cur);
      cur = piece;
    } else cur = cur ? `${cur}\n${piece}` : piece;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export type DigestResult = { ok: true; parts: number; to: string } | { ok: false; error: string };

export async function sendDigest(text?: string): Promise<DigestResult> {
  if (!config.digestAccountId) return { ok: false, error: 'chưa đặt DIGEST_ACCOUNT_ID (tài khoản gửi bản tin)' };
  const a = getAccount(config.digestAccountId);
  if (!a) return { ok: false, error: `không có tài khoản #${config.digestAccountId}` };
  const to = config.digestTo || a.connectedUid();
  if (!to) return { ok: false, error: `tài khoản #${a.id} (${a.label}) chưa kết nối Zalo` };
  const isGroup = !!(await q1(`SELECT 1 FROM threads WHERE thread_id = $1 AND thread_type = 'group' LIMIT 1`, [to]));
  const parts = chunks(text ?? (await buildDigest({ withDeals: !isGroup })));
  for (let i = 0; i < parts.length; i++) {
    // Cùng một hội thoại phải cách nhau SEND_MIN_INTERVAL_MS, nếu không sendText từ chối.
    if (i > 0) await sleep(config.sendMinIntervalMs + 500);
    const r = await a.sendText(to, parts[i]!, isGroup, 'auto');
    if (!r.ok) return { ok: false, error: `gửi phần ${i + 1}/${parts.length} hỏng: ${r.reason}` };
  }
  return { ok: true, parts: parts.length, to: config.digestTo ? to : 'Cloud của tôi' };
}

async function getState(key: string): Promise<string | null> {
  return (await q1<{ value: string }>('SELECT value FROM app_state WHERE key = $1', [key]))?.value ?? null;
}

async function setState(key: string, value: string): Promise<void> {
  await pool.query(
    `INSERT INTO app_state (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value],
  );
}

export async function digestInfo() {
  const a = config.digestAccountId ? getAccount(config.digestAccountId) : null;
  return {
    auto: !!config.digestAccountId,
    hour: config.digestHour,
    sunday: config.digestSunday,
    account: a ? { id: a.id, label: a.label, connected: !!a.connectedUid() } : null,
    to: config.digestTo || 'Cloud của tôi',
    lastSentDay: await getState('digest_last_day'),
  };
}

let ticking = false;
let lastErr = '';

async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = new Date();
    const hour = Number(now.toLocaleString('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ }));
    const sunday = now.toLocaleDateString('en-GB', { weekday: 'short', timeZone: TZ }) === 'Sun';
    // Cổng tắt đúng giờ gửi thì gửi bù trong 3 giờ; quá thì thôi — bản tin 7 giờ
    // tối là bản tin vô dụng.
    if (hour < config.digestHour || hour >= config.digestHour + 3) return;
    if (sunday && !config.digestSunday) return;
    const today = todayVn();
    if ((await getState('digest_last_day')) === today) return;
    if (!(await listProjects()).length) return;
    const r = await sendDigest();
    if (r.ok) {
      await setState('digest_last_day', today);
      lastErr = '';
      console.log(`[digest] đã gửi bản tin (${r.parts} tin) tới ${r.to}`);
    } else if (r.error !== lastErr) {
      // Thử lại mỗi phút (vd tài khoản đang kết nối lại), nhưng chỉ ghi log khi lỗi đổi.
      lastErr = r.error;
      console.error(`[digest] chưa gửi được: ${r.error}`);
    }
  } finally {
    ticking = false;
  }
}

export function startDigest(): void {
  if (!config.digestAccountId) return;
  console.log(
    `[digest] bản tin dự án lúc ${config.digestHour}h${config.digestSunday ? '' : ' (trừ Chủ nhật)'} qua tài khoản #${config.digestAccountId}`,
  );
  setInterval(() => void tick().catch((err) => console.error('[digest]', err)), 60_000);
}

// ── Nhắc việc trong nhóm ────────────────────────────────────────────────────

const REMIND_DAYS = 2;

/** Nháp tin nhắc việc cho một nhóm: việc trễ, tới hạn trong 2 ngày, đang vướng. Rỗng nếu không có gì. */
export async function draftReminder(p: Project): Promise<string> {
  const today = todayVn();
  const items = (await listItems({ groupId: p.groupId, status: 'active', kind: 'task' })).filter(isActive);
  const due = items
    .filter((i) => i.status === 'blocked' || (i.due && daysFrom(today, i.due) <= REMIND_DAYS))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
  if (!due.length) return '';
  const lines = due.map((i) => {
    const when = i.due ? (daysFrom(today, i.due) < 0 ? `đã ${dueText(today, i.due)}` : dueText(today, i.due)) : '';
    return `- ${i.ownerName || 'Chưa ai nhận'}: ${i.title}${when ? ` — ${when}` : ''}${i.status === 'blocked' ? ' — đang vướng, cần hỗ trợ gì không ạ?' : ''}`;
  });
  return `Em nhắc việc dự án${p.name ? ` ${p.name}` : ''} ạ:\n${lines.join('\n')}\nMọi người cập nhật giúp em tình hình nhé.`;
}

/** Sale đang ở trong nhóm VÀ đang kết nối: những người có thể gửi tin nhắc vào nhóm. */
export async function groupSenders(groupId: string): Promise<{ id: number; label: string }[]> {
  const rows = await q<{ account_id: number }>(
    `SELECT DISTINCT account_id FROM threads WHERE thread_id = $1 AND thread_type = 'group'`,
    [groupId],
  );
  const inGroup = new Set(rows.map((r) => r.account_id));
  return listAccounts()
    .filter((a) => inGroup.has(a.id) && a.connectedUid())
    .map((a) => ({ id: a.id, label: a.label }));
}

export async function reminderFor(groupId: string) {
  const p = await getProject(groupId);
  if (!p?.enabled) return null;
  return { text: await draftReminder(p), senders: await groupSenders(groupId) };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
