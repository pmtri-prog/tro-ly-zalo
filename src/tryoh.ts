import { spawn } from 'node:child_process';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { getProject, listProjects } from './projects.ts';

/**
 * Deal bán hàng từ TryOh, ghép với nhóm Zalo làm việc.
 *
 * Ba điều quyết định thiết kế:
 *   1. Đọc qua connector "TryOh" trên claude.ai của CHÍNH người đăng nhập Claude ở
 *      máy này, bằng `claude -p`. TryOh đã giới hạn mỗi vị trí thấy gì, nên app
 *      không lọc thêm: connector trả gì thì hiện nấy, cho đúng người đó.
 *   2. Số liệu lấy NGUYÊN VĂN từ kết quả tool (đọc luồng stream-json). Model chỉ
 *      bấm gọi tool, không chép lại con số, nên không thể đọc sai tiền.
 *   3. Chỉ dùng tool ĐỌC. Danh sách tool cho phép được liệt kê cứng bên dưới; app
 *      không bao giờ tạo, sửa hay xoá gì trên TryOh.
 */

export type TryohDeal = {
  deal_id: string;
  title: string;
  stage: string;
  package_label?: string;
  value: number;
  currency: string;
  expected_close_date: string | null;
  quote_revisions?: number;
  latest_quote?: unknown;
};

export type TryohSnapshot = {
  at: string | null;
  deals: TryohDeal[];
  receivables: unknown;
  error: string | null;
};

export type DealDetail = { at: string; pnl: unknown; projects: unknown; error: string | null };

export type LinkedDeal = TryohDeal & { warnings: string[] };

const READ_TOOLS = ['finance_deals', 'receivables', 'deal_pnl', 'deal_projects'] as const;
type ReadTool = (typeof READ_TOOLS)[number];

const SNAPSHOT_KEY = 'tryoh_snapshot';
const DETAIL_TTL_MS = 30 * 60_000;

export const STAGE: Record<string, string> = {
  lead: 'Tiềm năng',
  qualified: 'Đã xác định nhu cầu',
  proposal_sent: 'Đã gửi đề xuất',
  negotiation: 'Đàm phán',
  won: 'Đã chốt',
  closed_won: 'Đã chốt',
  lost: 'Mất',
  closed_lost: 'Mất',
};
const LOST = new Set(['lost', 'closed_lost']);
const WON = new Set(['won', 'closed_won']);

let snapshot: TryohSnapshot = { at: null, deals: [], receivables: null, error: null };
let refreshing: Promise<TryohSnapshot> | null = null;
const details = new Map<string, DealDetail>();

export function tryohEnabled(): boolean {
  return config.tryohSync && config.aiBackend === 'claude-code';
}

// ── Gọi connector ───────────────────────────────────────────────────────────

type Call = { tool: ReadTool; args: Record<string, unknown> };

/**
 * Nhờ `claude -p` gọi đúng các tool đọc đã liệt kê, rồi lấy kết quả thô của từng tool.
 * Connector có thể chưa sẵn sàng ở lượt gọi đầu ("not found"); model tự gọi lại,
 * nên giữ kết quả hợp lệ CUỐI CÙNG của mỗi tool.
 */
async function callTools(calls: Call[]): Promise<Map<ReadTool, unknown>> {
  const results = await runTools(calls);
  // Model nhỏ đôi khi bỏ sót tool (tool MCP nạp trễ): gọi lại một lần cho tool còn thiếu.
  const missing = calls.filter((c) => !results.has(c.tool));
  if (missing.length) for (const [k, v] of await runTools(missing)) results.set(k, v);
  return results;
}

async function runTools(calls: Call[]): Promise<Map<ReadTool, unknown>> {
  const allowed = calls.map((c) => config.tryohToolPrefix + c.tool);
  const prompt =
    'Nếu các tool dưới đây chưa nạp, dùng ToolSearch với "select:' + allowed.join(',') + '" trước. ' +
    'Sau đó gọi lần lượt từng tool, mỗi tool đúng một lần với đúng tham số (JSON), rồi dừng. Không viết gì thêm.\n' +
    calls.map((c, i) => `${i + 1}. ${config.tryohToolPrefix + c.tool} ${JSON.stringify(c.args)}`).join('\n');
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--no-session-persistence',
    '--setting-sources', '',
    '--model', config.tryohModel,
    '--allowedTools', allowed.join(','),
  ];

  const lines = await new Promise<string[]>((resolveP, rejectP) => {
    const child = spawn(config.claudeBin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      rejectP(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) rejectP(new Error(`claude thoát mã ${code}: ${err.slice(0, 300)}`));
      else resolveP(out.split('\n'));
    });
    child.stdin.end(prompt);
  });

  const nameById = new Map<string, ReadTool>();
  const results = new Map<ReadTool, unknown>();
  for (const line of lines) {
    let e: any;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const content: any[] = e?.message?.content ?? [];
    if (e.type === 'assistant') {
      for (const c of content) {
        if (c.type !== 'tool_use' || typeof c.name !== 'string') continue;
        const short = c.name.startsWith(config.tryohToolPrefix) ? c.name.slice(config.tryohToolPrefix.length) : '';
        if ((READ_TOOLS as readonly string[]).includes(short)) nameById.set(c.id, short as ReadTool);
      }
    } else if (e.type === 'user') {
      for (const c of content) {
        if (c.type !== 'tool_result' || c.is_error) continue;
        const tool = nameById.get(c.tool_use_id);
        if (!tool) continue;
        const text = typeof c.content === 'string' ? c.content : (c.content ?? []).map((x: any) => x.text ?? '').join('');
        try {
          results.set(tool, JSON.parse(text));
        } catch {
          // "Tool … not found", lỗi quyền… — không phải dữ liệu.
        }
      }
    }
  }
  return results;
}

// ── Danh sách deal + công nợ ────────────────────────────────────────────────

const unescapeHtml = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e] ?? _);

export function tryohSnapshot(): TryohSnapshot {
  return snapshot;
}

export function refreshTryoh(): Promise<TryohSnapshot> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const r = await callTools([
        { tool: 'finance_deals', args: { open_only: false } },
        { tool: 'receivables', args: {} },
      ]);
      const deals = r.get('finance_deals');
      if (!Array.isArray(deals)) throw new Error('không đọc được danh sách deal (connector TryOh chưa kết nối, hoặc tài khoản không có quyền)');
      snapshot = {
        at: new Date().toISOString(),
        deals: (deals as TryohDeal[]).map((d) => ({ ...d, title: unescapeHtml(String(d.title ?? '')) })),
        receivables: r.get('receivables') ?? null,
        error: null,
      };
    } catch (err) {
      snapshot = { ...snapshot, error: err instanceof Error ? err.message : String(err) };
      console.error('[tryoh]', snapshot.error);
    }
    await pool.query(
      `INSERT INTO app_state (key, value, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [SNAPSHOT_KEY, JSON.stringify(snapshot)],
    );
    return snapshot;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export const tryohRefreshing = () => refreshing !== null;

/** Lãi lỗ + phần thực thi của một deal. Gọi khi người mở xem, giữ 30 phút. */
export async function dealDetail(dealId: string, force = false): Promise<DealDetail> {
  const cached = details.get(dealId);
  if (cached && !force && Date.now() - Date.parse(cached.at) < DETAIL_TTL_MS) return cached;
  let d: DealDetail;
  try {
    const r = await callTools([
      { tool: 'deal_pnl', args: { deal_id: dealId } },
      { tool: 'deal_projects', args: { deal_id: dealId } },
    ]);
    const pnl = r.get('deal_pnl') ?? null;
    const projects = r.get('deal_projects') ?? null;
    d = { at: new Date().toISOString(), pnl, projects, error: pnl || projects ? null : 'TryOh không trả dữ liệu cho deal này (thử lại, hoặc tài khoản không có quyền xem)' };
  } catch (err) {
    d = { at: new Date().toISOString(), pnl: null, projects: null, error: err instanceof Error ? err.message : String(err) };
  }
  if (!d.error) details.set(dealId, d);
  return d;
}

// ── Gắn nhóm ↔ deal ─────────────────────────────────────────────────────────

export async function linkDeal(groupId: string, dealId: string, on: boolean): Promise<void> {
  if (on) {
    await pool.query('INSERT INTO project_deals (group_id, deal_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [groupId, dealId]);
  } else {
    await pool.query('DELETE FROM project_deals WHERE group_id = $1 AND deal_id = $2', [groupId, dealId]);
  }
}

async function linkedIds(groupId?: string): Promise<{ group_id: string; deal_id: string }[]> {
  return groupId
    ? q('SELECT group_id, deal_id FROM project_deals WHERE group_id = $1 ORDER BY created_at', [groupId])
    : q('SELECT group_id, deal_id FROM project_deals ORDER BY created_at');
}

/** Cảnh báo chỉ từ dữ kiện chắc chắn: giai đoạn deal, ngày dự kiến chốt, sổ việc của nhóm. */
function warningsFor(d: TryohDeal, openTasks: number): string[] {
  const w: string[] = [];
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  if (LOST.has(d.stage) && openTasks > 0) w.push(`Deal đã mất nhưng nhóm còn ${openTasks} việc mở`);
  if (!WON.has(d.stage) && !LOST.has(d.stage) && d.expected_close_date && d.expected_close_date.slice(0, 10) < today) {
    w.push(`Quá ngày dự kiến chốt (${d.expected_close_date.slice(0, 10)}) mà deal vẫn ở "${STAGE[d.stage] ?? d.stage}"`);
  }
  return w;
}

/** Deal đã gắn với một nhóm. Deal gắn mà connector không trả về (không có quyền / đã xoá) thì bỏ qua. */
export async function dealsForGroup(groupId: string): Promise<LinkedDeal[]> {
  const ids = await linkedIds(groupId);
  if (!ids.length) return [];
  const p = await getProject(groupId);
  const byId = new Map(snapshot.deals.map((d) => [d.deal_id, d]));
  return ids
    .map((x) => byId.get(x.deal_id))
    .filter((d): d is TryohDeal => !!d)
    .map((d) => ({ ...d, warnings: warningsFor(d, p?.openCount ?? 0) }));
}

/** Mọi cặp nhóm ↔ deal, cho trang Dự án và bản tin. */
export async function allLinks(): Promise<{ groupId: string; groupName: string; deal: LinkedDeal }[]> {
  const [ids, projects] = await Promise.all([linkedIds(), listProjects()]);
  const pById = new Map(projects.map((p) => [p.groupId, p]));
  const byId = new Map(snapshot.deals.map((d) => [d.deal_id, d]));
  const out: { groupId: string; groupName: string; deal: LinkedDeal }[] = [];
  for (const x of ids) {
    const d = byId.get(x.deal_id);
    const p = pById.get(x.group_id);
    if (!d || !p) continue;
    out.push({ groupId: x.group_id, groupName: p.name, deal: { ...d, warnings: warningsFor(d, p.openCount) } });
  }
  return out;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const STOP = new Set(['tryoh', 'try', 'oh', 'nhom', 'group', 'team', 'va', 'x', 'the', 'and', 'cho', 'tai', 'may', 'thue']);

/** Gợi ý deal cho một nhóm theo chữ trùng giữa tên nhóm và tên deal. Người bấm xác nhận. */
export function suggestDeals(groupName: string, exclude: Set<string>): TryohDeal[] {
  const words = norm(groupName)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return [];
  return snapshot.deals
    .filter((d) => !exclude.has(d.deal_id) && !LOST.has(d.stage))
    .map((d) => ({ d, t: norm(d.title) }))
    // Deal đánh dấu trùng / đã bị thay thế thì không gợi ý.
    .filter(({ t }) => !/^trung\b/.test(t) && !t.includes('thay the'))
    .map(({ d, t }) => ({ d, hit: words.filter((w) => t.includes(w)).length }))
    .filter((x) => x.hit > 0)
    .sort((a, b) => b.hit - a.hit)
    .slice(0, 3)
    .map((x) => x.d);
}

/** Phần nhóm ↔ deal cho cột phải của một nhóm. */
export async function groupTryoh(groupId: string) {
  const p = await getProject(groupId);
  const linked = await dealsForGroup(groupId);
  return {
    enabled: tryohEnabled(),
    at: snapshot.at,
    error: snapshot.error,
    refreshing: tryohRefreshing(),
    linked,
    suggestions: p ? suggestDeals(p.name, new Set(linked.map((d) => d.deal_id))) : [],
    deals: snapshot.deals.map((d) => ({ deal_id: d.deal_id, title: d.title, stage: d.stage })),
  };
}

// ── Chạy nền ────────────────────────────────────────────────────────────────

export async function startTryoh(): Promise<void> {
  const row = await q1<{ value: string }>('SELECT value FROM app_state WHERE key = $1', [SNAPSHOT_KEY]);
  if (row) {
    try {
      snapshot = JSON.parse(row.value) as TryohSnapshot;
    } catch {
      // bản lưu hỏng: đọc lại từ TryOh bên dưới
    }
  }
  if (!tryohEnabled()) return;
  const every = config.tryohRefreshMin * 60_000;
  const stale = !snapshot.at || Date.now() - Date.parse(snapshot.at) > every;
  // Đợi các tài khoản Zalo đăng nhập xong rồi mới gọi Claude.
  if (stale) setTimeout(() => void refreshTryoh(), 30_000);
  setInterval(() => void refreshTryoh(), every);
  console.log(`[tryoh] đọc deal qua connector TryOh mỗi ${config.tryohRefreshMin} phút`);
}
