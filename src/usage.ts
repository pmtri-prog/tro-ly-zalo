import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';

/**
 * Bộ đếm token: mỗi lần gọi AI ghi một dòng — việc gì, cho sale / hội thoại / nhóm
 * nào, model nào THẬT SỰ trả lời, bao nhiêu token, bao nhiêu tiền.
 *
 * Vì sao cần: không đếm thì không ai biết. Bên TRYOH đo thật mới thấy một lượt trả
 * lời khách tốn ~729đ, gần bằng giá vốn một lượt phát mẫu (apps/web/src/lib/oa/usage.ts).
 *
 * Tiền tính theo `res.model` (model đã trả lời), không theo model mình xin: khi bộ
 * lọc an toàn từ chối nhầm, API có thể chuyển sang model dự phòng với giá khác.
 */

export type Purpose = 'notes' | 'suggest' | 'auto_reply' | 'project' | 'report' | 'ghi_nhanh' | 'quan_he' | 'phap_nhan' | 'cuoc_goi';

/** USD mỗi triệu token (giá niêm yết Anthropic, tra ngày 05/10/2026). */
const PRICE: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-4-5': { in: 1, out: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-fable-5-1': { in: 10, out: 50, cacheRead: 0.25, cacheWrite: 12.5 },
};
// Model lạ thì tính theo giá đắt nhất mình biết: thà sổ báo cao hơn thực tế còn
// hơn báo thấp rồi hết tiền mà bảng vẫn xanh.
const UNKNOWN = PRICE['claude-fable-5-1']!;

function priceOf(model: string) {
  // API có thể trả id kèm hậu tố ngày (claude-haiku-4-5-20251001).
  const key = Object.keys(PRICE).find((k) => model === k || model.startsWith(`${k}-`));
  return key ? PRICE[key]! : UNKNOWN;
}

export type TokenUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function costUsd(model: string, u: TokenUsage): number {
  const p = priceOf(model);
  return (
    ((u.input_tokens ?? 0) * p.in +
      (u.output_tokens ?? 0) * p.out +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
    1e6
  );
}

export type UsageTag = { purpose: Purpose; accountId?: number | null; threadId?: string | null };

/** Ghi một lần gọi. Không bao giờ ném lỗi: sổ hỏng không được làm hỏng việc chính. */
export async function recordUsage(tag: UsageTag, model: string, u: TokenUsage): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO ai_usage (purpose, account_id, thread_id, model, input_tokens, output_tokens,
         cache_read_tokens, cache_write_tokens, cost_usd)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        tag.purpose,
        tag.accountId ?? null,
        tag.threadId ?? null,
        model,
        u.input_tokens ?? 0,
        u.output_tokens ?? 0,
        u.cache_read_input_tokens ?? 0,
        u.cache_creation_input_tokens ?? 0,
        costUsd(model, u),
      ],
    );
  } catch (err) {
    console.error('[usage] không ghi được:', err instanceof Error ? err.message : err);
  }
}

const VN_DAY = `(date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
const VN_MONTH = `(date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;

/** Tiền AI đã tiêu từ 0 giờ hôm nay (giờ VN), đồng. */
export async function spentTodayVnd(): Promise<number> {
  const r = await q1<{ usd: number }>(`SELECT COALESCE(sum(cost_usd), 0)::float AS usd FROM ai_usage WHERE at >= ${VN_DAY}`);
  return Math.round((r?.usd ?? 0) * config.usdVnd);
}

/**
 * Hết ngân sách ngày thì các việc AI TỰ chạy (ghi chú, đọc nhóm, tự trả lời) dừng
 * tới 0 giờ hôm sau. Nút bấm tay vẫn chạy — người bấm là người chịu trả tiền.
 */
export async function overBudget(): Promise<boolean> {
  if (!config.aiDailyBudgetVnd) return false;
  return (await spentTodayVnd()) >= config.aiDailyBudgetVnd;
}

type Row = { calls: number; input: number; output: number; cache_read: number; cache_write: number; usd: number };

const SUMS = `count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::bigint AS input,
  COALESCE(sum(output_tokens), 0)::bigint AS output, COALESCE(sum(cache_read_tokens), 0)::bigint AS cache_read,
  COALESCE(sum(cache_write_tokens), 0)::bigint AS cache_write, COALESCE(sum(cost_usd), 0)::float AS usd`;

function shape(r: Row | null) {
  return {
    calls: r?.calls ?? 0,
    input: r?.input ?? 0,
    output: r?.output ?? 0,
    cacheRead: r?.cache_read ?? 0,
    cacheWrite: r?.cache_write ?? 0,
    vnd: Math.round((r?.usd ?? 0) * config.usdVnd),
  };
}

/** Số cho bảng "Chi phí AI": hôm nay, 7 ngày, tháng này; chia theo việc, model, nhóm dự án. */
export async function usageReport() {
  const [today, week, month, byPurpose, byModel, byGroup, byDay] = await Promise.all([
    q1<Row>(`SELECT ${SUMS} FROM ai_usage WHERE at >= ${VN_DAY}`),
    q1<Row>(`SELECT ${SUMS} FROM ai_usage WHERE at >= ${VN_DAY} - interval '6 days'`),
    q1<Row>(`SELECT ${SUMS} FROM ai_usage WHERE at >= ${VN_MONTH}`),
    q<Row & { purpose: string }>(`SELECT purpose, ${SUMS} FROM ai_usage WHERE at >= ${VN_MONTH} GROUP BY purpose ORDER BY usd DESC`),
    q<Row & { model: string }>(`SELECT model, ${SUMS} FROM ai_usage WHERE at >= ${VN_MONTH} GROUP BY model ORDER BY usd DESC`),
    q<Row & { group_id: string; name: string }>(
      `SELECT u.thread_id AS group_id, COALESCE(p.name, '') AS name, ${SUMS}
       FROM ai_usage u LEFT JOIN projects p ON p.group_id = u.thread_id
       WHERE u.purpose = 'project' AND u.at >= ${VN_MONTH}
       GROUP BY u.thread_id, p.name ORDER BY usd DESC LIMIT 20`,
    ),
    q<Row & { day: string }>(
      `SELECT to_char(at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, ${SUMS}
       FROM ai_usage WHERE at >= ${VN_DAY} - interval '29 days' GROUP BY 1 ORDER BY 1`,
    ),
  ]);
  return {
    usdVnd: config.usdVnd,
    dailyBudgetVnd: config.aiDailyBudgetVnd,
    today: shape(today),
    week: shape(week),
    month: shape(month),
    byPurpose: byPurpose.map((r) => ({ purpose: r.purpose, ...shape(r) })),
    byModel: byModel.map((r) => ({ model: r.model, ...shape(r) })),
    byGroup: byGroup.map((r) => ({ groupId: r.group_id, name: r.name, ...shape(r) })),
    byDay: byDay.map((r) => ({ day: r.day, ...shape(r) })),
  };
}
