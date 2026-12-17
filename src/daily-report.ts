import { z } from 'zod';
import { aiEnabled, ask } from './ai.ts';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { loadTeam, teamPrompt } from './team.ts';
import { listItems, listProjects, runProject, type Project, type ProjectItem } from './projects.ts';

/**
 * Báo cáo công việc hằng ngày, xem trên web (không gửi Zalo).
 *
 * Mỗi lượt (mặc định 9h và 17h):
 *   1. Đọc nốt tin mới của mọi nhóm đang theo dõi, để sổ việc cập nhật.
 *   2. Cảnh báo theo quy tắc, từ sổ việc: trễ hạn, đang vướng, sắp tới hạn, chưa ai
 *      nhận. Phần này không cần AI và luôn có, kể cả khi AI hỏng.
 *   3. MỘT lượt gọi AI (qua `claude -p` nếu AI_BACKEND=claude-code) để tóm tắt từng
 *      dự án và tìm thêm cảnh báo quy tắc không thấy được: khách phàn nàn, đổi
 *      yêu cầu, im lặng bất thường. AI chỉ đọc sổ + nhật ký, không đọc lại cả chat.
 *   4. Nhóm CHƯA bật theo dõi mà đang nhiều tin: chỉ đếm tin, không đọc nội dung.
 */

const TZ = 'Asia/Ho_Chi_Minh';

export type AlertLevel = 'khan' | 'chu_y' | 'tin';

export type Alert = {
  level: AlertLevel;
  text: string;
  groupId: string | null;
  project: string;
  /** 'rule' = ghép từ sổ việc; 'ai' = AI thấy trong nhật ký / tóm tắt. */
  source: 'rule' | 'ai';
};

export type ReportProject = {
  groupId: string;
  name: string;
  health: Project['health'];
  summary: string;
  progress: string;
  open: number;
  overdue: number;
  doneSince: number;
};

export type Report = {
  id: number;
  createdAt: string;
  since: string;
  slot: string;
  overview: string;
  alerts: Alert[];
  projects: ReportProject[];
  quietGroups: { groupId: string; name: string; messages: number }[];
  ai: { ok: boolean; error?: string };
};

function todayVn(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

function daysFrom(today: string, due: string): number {
  return Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
}

function ddmm(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

const isActive = (i: ProjectItem) => i.kind === 'task' && (i.status === 'open' || i.status === 'blocked');

// ── Bước 2: cảnh báo theo quy tắc ───────────────────────────────────────────

function ruleAlerts(projects: Project[], items: ProjectItem[]): Alert[] {
  const today = todayVn();
  const out: Alert[] = [];
  const who = (i: ProjectItem) => i.ownerName || 'Chưa ai nhận';
  const push = (level: AlertLevel, text: string, i: { groupId: string; projectName?: string; name?: string }) =>
    out.push({ level, text, groupId: i.groupId, project: i.projectName ?? i.name ?? '', source: 'rule' });

  for (const i of items.filter(isActive)) {
    const d = i.due ? daysFrom(today, i.due) : null;
    if (d !== null && d < 0) push('khan', `${who(i)}: ${i.title} — trễ ${-d} ngày (hạn ${ddmm(i.due!)})`, i);
    else if (i.status === 'blocked') push('khan', `${who(i)}: ${i.title} — đang vướng${i.progress ? `: ${i.progress}` : ''}`, i);
    else if (d !== null && d <= 2) push('chu_y', `${who(i)}: ${i.title} — ${d === 0 ? 'hạn hôm nay' : d === 1 ? 'hạn mai' : `hạn ${ddmm(i.due!)}`}`, i);
    else if (!i.ownerName) push('chu_y', `Chưa ai nhận: ${i.title}`, i);
  }
  for (const p of projects) {
    if (p.health === 'vuong') push('khan', `Dự án đang vướng${p.risks.length ? `: ${p.risks.join('; ')}` : ''}`, p);
    else if (p.health === 'cham') push('chu_y', `Dự án có việc trễ${p.risks.length ? `: ${p.risks.join('; ')}` : ''}`, p);
    else if (p.risks.length) push('chu_y', `Rủi ro: ${p.risks.join('; ')}`, p);
  }
  return out;
}

// ── Cảnh báo về người: việc liên hệ đến hạn, khách chờ trả lời, sinh nhật ────

const CONTACTS = 'Liên hệ';
const MAX_LISTED = 6;

/**
 * Từ bộ nhớ chung (mem_*) và inbox, không cần AI. Việc quá hạn chỉ gom thành một
 * dòng: follow-up nhập từ CRM có hàng chục việc cũ, liệt kê từng cái sẽ lấp hết báo cáo.
 */
async function contactAlerts(): Promise<Alert[]> {
  const today = todayVn();
  const out: Alert[] = [];
  const push = (level: AlertLevel, text: string) => out.push({ level, text, groupId: null, project: CONTACTS, source: 'rule' });
  const team = new Set(loadTeam().members.map((m) => m.uid));

  const [tasks, waiting, birthdays] = await Promise.all([
    q<{ title: string; due: string; who: string }>(
      `SELECT e.title, to_char(e.due, 'YYYY-MM-DD') AS due, coalesce(p.name, o.name, '') AS who
       FROM mem_events e
       LEFT JOIN mem_people p ON p.id = e.person_id
       LEFT JOIN mem_orgs o ON o.id = e.org_id
       WHERE e.kind = 'viec' AND e.status = 'open' AND coalesce(e.ext_key, '') NOT LIKE 'tryoh:followup:%'
         AND e.due IS NOT NULL AND e.due <= $1::date + 1
       ORDER BY e.due DESC, e.id`,
      [today],
    ),
    q<{ thread_id: string; name: string; last_at: string; last_text: string; org: string }>(
      `SELECT DISTINCT ON (t.thread_id) t.thread_id, t.name, t.last_at, t.last_text, coalesce(o.name, '') AS org
       FROM threads t
       LEFT JOIN mem_people p ON p.zalo = t.thread_id
       LEFT JOIN mem_orgs o ON o.id = p.org_id
       WHERE t.thread_type = 'user' AND NOT t.last_from_self
         AND t.last_at BETWEEN now() - interval '5 days' AND now() - interval '2 hours'
         AND coalesce(p.relation, '') <> 'noi_bo'
       ORDER BY t.thread_id, t.last_at DESC`,
    ),
    q<{ name: string }>(
      `SELECT DISTINCT ON (uid) coalesce(nullif(name, ''), zalo_name) AS name
       FROM contacts WHERE is_friend AND left(dob, 5) = $1`,
      [`${today.slice(8, 10)}/${today.slice(5, 7)}`],
    ),
  ]);

  const label = (t: { title: string; who: string }) => (t.who && !t.title.includes(t.who) ? `${t.title} (${t.who})` : t.title);
  const soon = tasks.filter((t) => t.due >= today).reverse();
  for (const t of soon.slice(0, MAX_LISTED)) push(t.due === today ? 'khan' : 'chu_y', `${label(t)} — ${t.due === today ? 'hạn hôm nay' : 'hạn mai'}`);
  if (soon.length > MAX_LISTED) push('chu_y', `Thêm ${soon.length - MAX_LISTED} việc liên hệ đến hạn hôm nay/mai`);

  const late = tasks.filter((t) => t.due < today);
  if (late.length) {
    const recent = late.slice(0, 3).map((t) => `${label(t)} (hạn ${ddmm(t.due)})`);
    push('chu_y', `${late.length} việc liên hệ đã quá hạn — gần nhất: ${recent.join('; ')}`);
  }

  const people = waiting.filter((w) => !team.has(w.thread_id)).sort((a, b) => Date.parse(a.last_at) - Date.parse(b.last_at));
  for (const w of people.slice(0, MAX_LISTED)) {
    const hours = Math.round((Date.now() - Date.parse(w.last_at)) / 3_600_000);
    const ago = hours >= 24 ? `${Math.round(hours / 24)} ngày` : `${hours} giờ`;
    const quote = w.last_text.length > 80 ? `${w.last_text.slice(0, 80)}…` : w.last_text;
    push(hours >= 24 ? 'khan' : 'chu_y', `${w.name || 'Khách'}${w.org ? ` (${w.org})` : ''} đang chờ mình trả lời ${ago}: “${quote}”`);
  }
  if (people.length > MAX_LISTED) push('chu_y', `Thêm ${people.length - MAX_LISTED} người đang chờ trả lời trên Zalo`);

  if (birthdays.length) push('tin', `Sinh nhật hôm nay: ${birthdays.map((b) => b.name).join(', ')}`);
  return out;
}

async function safeContactAlerts(): Promise<Alert[]> {
  try {
    return await contactAlerts();
  } catch (err) {
    console.error('[report] cảnh báo liên hệ hỏng:', errText(err));
    return [];
  }
}

// ── Bước 3: AI tóm tắt ──────────────────────────────────────────────────────

const ReportSchema = z.object({
  overview: z.string().describe('3-5 câu: bức tranh chung hôm nay, điều quan trọng nhất cần làm trước.'),
  projects: z.array(
    z.object({
      groupId: z.string(),
      progress: z.string().describe('1-2 câu: tiến độ từ lần báo cáo trước, việc gì vừa xong, việc gì đang chờ.'),
    }),
  ),
  alerts: z
    .array(
      z.object({
        groupId: z.string(),
        level: z.enum(['khan', 'chu_y', 'tin']),
        text: z.string().describe('Một câu, nêu rõ ai / việc gì.'),
      }),
    )
    .describe(
      'CHỈ những cảnh báo CHƯA có trong danh sách cảnh báo quy tắc: khách phàn nàn, đổi yêu cầu, ' +
        'thiếu người, im lặng bất thường, quyết định cần quản lý chốt. Không lặp lại cảnh báo đã có.',
    ),
});

const SYSTEM = `Bạn là trợ lý tổng hợp công việc cho một quản lý bán hàng / dự án ở Việt Nam.
Bạn đọc sổ việc và nhật ký của các nhóm Zalo dự án, rồi viết báo cáo ngắn bằng tiếng Việt.
Chỉ dùng thông tin được đưa. Không bịa người, hạn, con số. Viết thẳng, không rào đón.
Mức cảnh báo: khan = phải xử lý hôm nay; chu_y = cần để ý trong vài ngày; tin = để biết.`;

async function aiSummary(
  projects: Project[],
  items: ProjectItem[],
  rules: Alert[],
  since: string,
): Promise<z.infer<typeof ReportSchema>> {
  const logs = await q<{ group_id: string; day: string; text: string }>(
    `SELECT group_id, to_char(day, 'YYYY-MM-DD') AS day, text FROM project_log
     WHERE created_at > $1 OR day >= ($1::timestamptz AT TIME ZONE '${TZ}')::date
     ORDER BY day, id`,
    [since],
  );
  const blocks = projects.map((p) => {
    const its = items.filter((i) => i.groupId === p.groupId);
    const line = (i: ProjectItem) =>
      `- [${i.status}] ${i.ownerName || 'chưa ai nhận'}: ${i.title}${i.due ? ` (hạn ${i.due})` : ''}${i.progress ? ` — ${i.progress}` : ''}`;
    const recent = logs.filter((l) => l.group_id === p.groupId).map((l) => `- ${l.day}: ${l.text}`);
    return [
      `## ${p.name || 'Nhóm'} (groupId ${p.groupId})`,
      `Tình trạng: ${p.health}. Tóm tắt: ${p.summary || '(chưa có)'}`,
      p.manual ? `Ghi chú của quản lý: ${p.manual}` : '',
      `Việc:\n${its.map(line).join('\n') || '(không có)'}`,
      `Nhật ký từ lần trước:\n${recent.join('\n') || '(không có gì mới)'}`,
    ]
      .filter(Boolean)
      .join('\n');
  });
  const ruleText = rules.map((a) => `- [${a.level}] ${a.project}: ${a.text}`).join('\n') || '(không có)';
  return ask(
    ReportSchema,
    `Hôm nay: ${todayVn()}. Lần báo cáo trước: ${since}.\n\n${blocks.join('\n\n')}\n\n` +
      `# Cảnh báo quy tắc đã có (đừng lặp lại)\n${ruleText}\n\nViết báo cáo.`,
    'low',
    { system: `${SYSTEM}\n\n${teamPrompt()}`, usage: { purpose: 'report' } },
  );
}

// ── Chạy một lượt ───────────────────────────────────────────────────────────

let running: Promise<Report> | null = null;

export function reportRunning(): boolean {
  return running !== null;
}

/** Chạy một lượt báo cáo. Gọi chồng thì trả về lượt đang chạy. */
export function runReport(slot = 'tay'): Promise<Report> {
  if (!running) running = doRun(slot).finally(() => (running = null));
  return running;
}

async function doRun(slot: string): Promise<Report> {
  const last = await q1<{ created_at: string }>('SELECT created_at FROM daily_reports ORDER BY id DESC LIMIT 1');
  const since = last?.created_at ?? new Date(Date.now() - 86_400_000).toISOString();

  // 1. Cập nhật sổ việc trước khi tóm tắt.
  if (aiEnabled()) {
    for (const p of await listProjects()) {
      if (p.pending > 0) await runProject(p.groupId).catch((err) => console.error(`[report] đọc nhóm ${p.groupId}:`, errText(err)));
    }
  }

  const [projects, items, doneRows, quiet] = await Promise.all([
    listProjects(),
    listItems({ kind: 'task' }),
    q<{ group_id: string; n: number }>(
      `SELECT group_id, count(*)::int AS n FROM project_items
       WHERE kind = 'task' AND status = 'done' AND updated_at > $1 GROUP BY group_id`,
      [since],
    ),
    q<{ group_id: string; name: string; n: number }>(
      `SELECT t.thread_id AS group_id, max(t.name) AS name, count(DISTINCT m.msg_id)::int AS n
       FROM threads t JOIN messages m ON m.account_id = t.account_id AND m.thread_id = t.thread_id
       WHERE t.thread_type = 'group' AND m.at > $1
         AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.group_id = t.thread_id AND p.enabled)
       GROUP BY t.thread_id HAVING count(DISTINCT m.msg_id) >= 10
       ORDER BY n DESC LIMIT 10`,
      [since],
    ),
  ]);
  const done = new Map(doneRows.map((r) => [r.group_id, r.n]));
  const active = items.filter(isActive);
  const rules = ruleAlerts(projects, active);

  // 2-3. Quy tắc luôn có; AI là phần thêm, hỏng thì báo cáo vẫn ra.
  let ai: Report['ai'] = { ok: false, error: 'AI chưa bật' };
  let overview = '';
  let progress = new Map<string, string>();
  let aiAlerts: Alert[] = [];
  if (aiEnabled() && projects.length) {
    try {
      const r = await aiSummary(projects, active, rules, since);
      overview = r.overview;
      progress = new Map(r.projects.map((p) => [p.groupId, p.progress]));
      const names = new Map(projects.map((p) => [p.groupId, p.name]));
      aiAlerts = r.alerts.map((a) => ({
        level: a.level,
        text: a.text,
        groupId: names.has(a.groupId) ? a.groupId : null,
        project: names.get(a.groupId) ?? '',
        source: 'ai' as const,
      }));
      ai = { ok: true };
    } catch (err) {
      ai = { ok: false, error: errText(err) };
      console.error('[report] AI tóm tắt hỏng:', ai.error);
    }
  }
  if (!overview) {
    const late = rules.filter((a) => a.level === 'khan').length;
    overview = projects.length
      ? `${projects.length} dự án, ${active.length} việc mở, ${late} cảnh báo khẩn.`
      : 'Chưa theo dõi dự án nào. Mở một nhóm trong inbox → cột phải → bật theo dõi.';
  }

  const order: Record<AlertLevel, number> = { khan: 0, chu_y: 1, tin: 2 };
  const alerts = [...rules, ...(await safeContactAlerts()), ...aiAlerts].sort((a, b) => order[a.level] - order[b.level]);
  const reportProjects: ReportProject[] = projects.map((p) => ({
    groupId: p.groupId,
    name: p.name,
    health: p.health,
    summary: p.summary,
    progress: progress.get(p.groupId) ?? '',
    open: p.openCount,
    overdue: p.overdueCount,
    doneSince: done.get(p.groupId) ?? 0,
  }));
  const quietGroups = quiet.map((g) => ({ groupId: g.group_id, name: g.name, messages: g.n }));

  const data = { overview, alerts, projects: reportProjects, quietGroups, ai };
  const row = await q1<{ id: number; created_at: string }>(
    'INSERT INTO daily_reports (slot, since, data) VALUES ($1, $2, $3) RETURNING id, created_at',
    [slot, since, JSON.stringify(data)],
  );
  console.log(`[report] báo cáo #${row!.id} (${slot}): ${alerts.length} cảnh báo, AI ${ai.ok ? 'ok' : `hỏng: ${ai.error}`}`);
  return { id: row!.id, createdAt: row!.created_at, since, slot, ...data };
}

/**
 * Cảnh báo SỐNG cho màn hình chính: quy tắc tính lại từ sổ việc ngay lúc hỏi, cộng
 * cảnh báo AI của báo cáo gần nhất. Không gọi AI.
 */
export async function liveAlerts() {
  const [projects, items, last, people] = await Promise.all([
    listProjects(),
    listItems({ status: 'active', kind: 'task' }),
    getReport(),
    safeContactAlerts(),
  ]);
  const active = items.filter(isActive);
  const rules = ruleAlerts(projects, active);
  const order: Record<AlertLevel, number> = { khan: 0, chu_y: 1, tin: 2 };
  const fromAi = (last?.alerts ?? []).filter((a) => a.source === 'ai');
  return {
    alerts: [...rules, ...people, ...fromAi].sort((a, b) => order[a.level] - order[b.level]),
    projects: projects.length,
    open: active.length,
    report: last ? { id: last.id, createdAt: last.createdAt, overview: last.overview } : null,
  };
}

// ── Đọc ─────────────────────────────────────────────────────────────────────

type ReportRow = { id: number; created_at: string; since: string; slot: string; data: Omit<Report, 'id' | 'createdAt' | 'since' | 'slot'> };

export async function getReport(id?: number): Promise<Report | null> {
  const r = id
    ? await q1<ReportRow>('SELECT * FROM daily_reports WHERE id = $1', [id])
    : await q1<ReportRow>('SELECT * FROM daily_reports ORDER BY id DESC LIMIT 1');
  return r ? { id: r.id, createdAt: r.created_at, since: r.since, slot: r.slot, ...r.data } : null;
}

export async function listReports(limit = 30): Promise<{ id: number; createdAt: string; slot: string; khan: number }[]> {
  const rows = await q<{ id: number; created_at: string; slot: string; khan: number }>(
    `SELECT id, created_at, slot,
       (SELECT count(*)::int FROM jsonb_array_elements(data->'alerts') a WHERE a->>'level' = 'khan') AS khan
     FROM daily_reports ORDER BY id DESC LIMIT $1`,
    [limit],
  );
  return rows.map((r) => ({ id: r.id, createdAt: r.created_at, slot: r.slot, khan: r.khan }));
}

export function reportSchedule() {
  return { hours: config.reportHours, sunday: config.reportSunday };
}

// ── Lịch ────────────────────────────────────────────────────────────────────

async function tick(): Promise<void> {
  if (running || !config.reportHours.length) return;
  const now = new Date();
  const hour = Number(now.toLocaleString('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ }));
  if (!config.reportSunday && now.toLocaleDateString('en-GB', { weekday: 'short', timeZone: TZ }) === 'Sun') return;
  // Giờ gần nhất đã qua trong ngày; máy ngủ đúng giờ thì chạy bù khi thức, trong 3 giờ.
  const slotHour = [...config.reportHours].reverse().find((h) => h <= hour);
  if (slotHour === undefined || hour >= slotHour + 3) return;
  const slot = `${todayVn()} ${String(slotHour).padStart(2, '0')}h`;
  const done = await q1('SELECT 1 FROM daily_reports WHERE slot = $1', [slot]);
  if (done) return;
  await runReport(slot);
}

export function startReports(): void {
  if (!config.reportHours.length) return;
  void pruneReports().catch(() => {});
  console.log(`[report] báo cáo công việc lúc ${config.reportHours.map((h) => `${h}h`).join(', ')}${config.reportSunday ? '' : ' (trừ Chủ nhật)'} — xem trên web`);
  setInterval(() => void tick().catch((err) => console.error('[report]', errText(err))), 60_000);
}

export async function pruneReports(): Promise<void> {
  await pool.query(`DELETE FROM daily_reports WHERE created_at < now() - interval '180 days'`);
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
