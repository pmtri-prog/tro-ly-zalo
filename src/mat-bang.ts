import { q, q1 } from './db.ts';
import { remember } from './memory.ts';

/**
 * Tìm mặt bằng (Chung cư, Tòa nhà VP, TTTM, sảnh rạp, cửa hàng): đầu vào của
 * doanh nghiệp. Chưa có điểm đặt máy thì không có gì để bán cho nhãn hàng, nên
 * bảng này đứng đầu tab Dự án và có thẻ AI Agent riêng trên Màn hình chính.
 *
 * Mỗi dòng là một điểm: đang ở bước nào, ai là đầu mối (BQL/BQT/Leasing), giá
 * đã nghe, việc tiếp theo và hạn. Mỗi lần gọi / nhắn / gặp ghi từ đây thì đồng
 * thời chép vào Bộ nhớ chung (công ty = tên điểm), để báo cáo gọi/gặp đếm được.
 */

export const SITE_STAGES = ['chua', 'da_gui', 'da_noi', 'co_gia', 'khao_sat', 'chot', 'bo'] as const;
export const SITE_KINDS = ['chung_cu', 'toa_nha', 'tttm', 'rap', 'retail', 'khac'] as const;
const LOG_KINDS = ['goi', 'zalo', 'email', 'gap', 'ghi_chu'] as const;

export type Site = {
  id: number;
  name: string;
  kind: string;
  area: string;
  parent: string;
  contact: string;
  phone: string;
  email: string;
  stage: string;
  price: string;
  nextStep: string;
  due: string | null;
  note: string;
  forDeal: string;
  lastAt: string | null;
  updatedAt: string;
};

const s = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

const SELECT = `SELECT id, name, kind, area, parent, contact, phone, email, stage, price,
  next_step AS "nextStep", due, note, for_deal AS "forDeal", last_at AS "lastAt", updated_at AS "updatedAt" FROM sites`;

/** Đang làm trước (theo hạn), rồi đã chốt, cuối cùng là đã bỏ. */
export async function listSites(): Promise<Site[]> {
  return q<Site>(
    `${SELECT} ORDER BY CASE stage WHEN 'chot' THEN 1 WHEN 'bo' THEN 2 ELSE 0 END, due NULLS LAST,
       array_position(ARRAY['khao_sat','co_gia','da_noi','da_gui','chua'], stage), name`,
  );
}

/** Thêm (không có id) hoặc sửa một điểm. Chỉ đổi những ô được gửi lên. */
export async function saveSite(body: Record<string, unknown>): Promise<Site | null> {
  const id = Number(body.id);
  const fields: Record<string, unknown> = {};
  const text: [string, string, number][] = [
    ['name', 'name', 200], ['area', 'area', 100], ['parent', 'parent', 200], ['contact', 'contact', 300],
    ['phone', 'phone', 100], ['email', 'email', 200], ['price', 'price', 500], ['nextStep', 'next_step', 500],
    ['note', 'note', 4000], ['forDeal', 'for_deal', 200],
  ];
  for (const [k, col, max] of text) if (typeof body[k] === 'string') fields[col] = s(body[k], max);
  if ((SITE_KINDS as readonly string[]).includes(s(body.kind))) fields.kind = s(body.kind);
  if ((SITE_STAGES as readonly string[]).includes(s(body.stage))) fields.stage = s(body.stage);
  if ('due' in body) fields.due = day(body.due);

  if (!Number.isInteger(id) || id <= 0) {
    if (!fields.name) return null;
    const cols = Object.keys(fields);
    const row = await q1<{ id: number }>(
      `INSERT INTO sites (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      cols.map((c) => fields[c]),
    );
    return row ? getSite(row.id) : null;
  }
  if (fields.name === '') delete fields.name;
  const cols = Object.keys(fields);
  if (cols.length) {
    await q(
      `UPDATE sites SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
      [id, ...cols.map((c) => fields[c])],
    );
  }
  return getSite(id);
}

export async function getSite(id: number): Promise<Site | null> {
  return q1<Site>(`${SELECT} WHERE id = $1`, [id]);
}

export async function deleteSite(id: number): Promise<boolean> {
  return (await q(`DELETE FROM sites WHERE id = $1 RETURNING id`, [id])).length > 0;
}

/**
 * Ghi một lần liên hệ (đã gọi, đã nhắn…) vào Bộ nhớ chung và cập nhật điểm:
 * lần chạm cuối, và — nếu gửi kèm — bước mới, việc tiếp, hạn.
 */
export async function logSite(id: number, body: Record<string, unknown>): Promise<Site | null> {
  const site = await getSite(id);
  if (!site) return null;
  const text = s(body.text, 300);
  const kind = (LOG_KINDS as readonly string[]).includes(s(body.kind)) ? s(body.kind) : 'ghi_chu';
  if (text) {
    const person = site.contact.split(/[·,]/)[0]?.trim() || undefined;
    await remember({ events: [{ org: site.name, person, kind, title: text, at: new Date().toISOString() }] });
  }
  await q(`UPDATE sites SET last_at = now(), updated_at = now() WHERE id = $1`, [id]);
  const patch: Record<string, unknown> = { id };
  for (const k of ['stage', 'nextStep', 'due', 'price'] as const) if (k in body) patch[k] = body[k];
  return saveSite(patch);
}

/**
 * Mục tiêu theo deal: deal lớn (DHG, Nestlé…) cần bao nhiêu điểm, trước ngày nào.
 * Điểm thuộc deal khi ô "Đang tìm cho chiến dịch" chứa tên deal (không phân biệt
 * hoa thường, dấu) — trang tự đếm và vẽ thanh tiến độ, server chỉ lưu mục tiêu.
 */
export type SiteGoal = { id: number; deal: string; need: number; by: string | null; note: string };

const GOAL_SELECT = `SELECT id, deal, need, by_date AS "by", note FROM site_goals`;

export async function listGoals(): Promise<SiteGoal[]> {
  return q<SiteGoal>(`${GOAL_SELECT} ORDER BY by_date NULLS LAST, id`);
}

export async function saveGoal(body: Record<string, unknown>): Promise<SiteGoal | null> {
  const id = Number(body.id);
  const deal = s(body.deal, 100);
  const need = Math.max(0, Math.min(999, Math.round(Number(body.need) || 0)));
  const by = day(body.by);
  const note = s(body.note, 300);
  if (Number.isInteger(id) && id > 0) {
    return q1<SiteGoal>(
      `UPDATE site_goals SET deal = COALESCE(NULLIF($2, ''), deal), need = $3, by_date = $4, note = $5, updated_at = now()
       WHERE id = $1 RETURNING id, deal, need, by_date AS "by", note`,
      [id, deal, need, by, note],
    );
  }
  if (!deal) return null;
  return q1<SiteGoal>(
    `INSERT INTO site_goals (deal, need, by_date, note) VALUES ($1, $2, $3, $4) RETURNING id, deal, need, by_date AS "by", note`,
    [deal, need, by, note],
  );
}

export async function deleteGoal(id: number): Promise<boolean> {
  return (await q(`DELETE FROM site_goals WHERE id = $1 RETURNING id`, [id])).length > 0;
}
