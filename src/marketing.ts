import { pool, q, q1 } from './db.ts';

/**
 * Kế hoạch Marketing: lịch đăng bài theo ngày/kênh và danh sách tài khoản/kênh
 * truyền thông cần quản lý (SEO, web, mạng xã hội).
 *
 * Bảng tự tạo khi gọi lần đầu (không đụng db.ts).
 */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS mkt_posts (
  id          serial PRIMARY KEY,
  key         text UNIQUE NOT NULL,
  day         date NOT NULL,
  channel     text NOT NULL,                  -- linkedin | facebook | fanpage | video | website
  voice       text NOT NULL DEFAULT '',       -- G1..G6 (giong-van.md)
  line        smallint NOT NULL DEFAULT 0,    -- tuyến 1..4 (kenh-va-dinh-dang.md)
  topic       text NOT NULL,
  cta         text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'ke_hoach', -- ke_hoach | nhap | da_dang | bo
  url         text NOT NULL DEFAULT '',
  note        text NOT NULL DEFAULT '',
  posted_at   timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mkt_posts_day ON mkt_posts (day);
CREATE TABLE IF NOT EXISTS mkt_accounts (
  id          serial PRIMARY KEY,
  key         text UNIQUE NOT NULL,
  grp         text NOT NULL,                  -- kenh | web | seo | cong_cu
  name        text NOT NULL,
  purpose     text NOT NULL DEFAULT '',
  who         text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'chua',   -- chua | kiem | dang | xong
  url         text NOT NULL DEFAULT '',
  note        text NOT NULL DEFAULT '',
  sort        smallint NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
`;

export const CHANNELS: Record<string, string> = {
  linkedin: 'LinkedIn cá nhân', facebook: 'Facebook cá nhân', fanpage: 'Fanpage', video: 'Video ngắn', website: 'Website',
};
export const POST_STATUS = [
  { key: 'ke_hoach', label: 'Kế hoạch' },
  { key: 'nhap', label: 'Có nháp' },
  { key: 'da_dang', label: 'Đã đăng' },
  { key: 'bo', label: 'Bỏ' },
];
export const ACC_STATUS = [
  { key: 'chua', label: 'Chưa có' },
  { key: 'kiem', label: 'Cần kiểm' },
  { key: 'dang', label: 'Đang làm' },
  { key: 'xong', label: 'Xong' },
];
const GROUPS: Record<string, string> = {
  kenh: 'Kênh đăng bài', web: 'Website', seo: 'SEO và đo lường', cong_cu: 'Danh bạ ngành, công cụ',
};

/** Nhịp tuần tham khảo. */
export const RHYTHM = [
  { day: 'Thứ 2', channel: 'LinkedIn cá nhân', line: 'Tuyến 1 hoặc 2' },
  { day: 'Thứ 3', channel: 'Fanpage + video ngắn', line: 'Tuyến 1' },
  { day: 'Thứ 4', channel: 'LinkedIn cá nhân', line: 'Tuyến 3, kèm tài liệu' },
  { day: 'Thứ 5', channel: 'Facebook cá nhân', line: 'Tuyến 4 hoặc kể chuyện' },
  { day: 'Thứ 6', channel: 'LinkedIn + Fanpage', line: 'Tuyến 1 hoặc 2' },
];

// Lịch mẫu (để trống mặc định — người dùng tự thêm qua giao diện hoặc API).
const SEED_POSTS: [string, string, string, number, string, string][] = [];

// [key, grp, name, purpose, who, status, note]
const SEED_ACCOUNTS: [string, string, string, string, string, string, string][] = [
  ['li-personal', 'kenh', 'LinkedIn cá nhân', 'Kênh B2B chính', 'Founder', 'chua', ''],
  ['fb-page', 'kenh', 'Fanpage công ty', 'Case study, hình ảnh sản phẩm/dịch vụ', 'Team', 'chua', ''],
  ['website', 'web', 'Website chính thức', 'Trang đích của mọi CTA', 'Team', 'chua', ''],
];

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await pool.query(SCHEMA);
    const n = await q1<{ n: string }>(`SELECT count(*) AS n FROM mkt_posts`);
    if (Number(n?.n ?? 0) === 0 && SEED_POSTS.length > 0) {
      for (const [day, channel, voice, line, topic, cta] of SEED_POSTS) {
        await q(`INSERT INTO mkt_posts (key, day, channel, voice, line, topic, cta) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (key) DO NOTHING`,
          [`plan:${day}:${channel}`, day, channel, voice, line, topic, cta]);
      }
    }
    const a = await q1<{ n: string }>(`SELECT count(*) AS n FROM mkt_accounts`);
    if (Number(a?.n ?? 0) === 0) {
      let i = 0;
      for (const [key, grp, name, purpose, who, status, note] of SEED_ACCOUNTS) {
        await q(`INSERT INTO mkt_accounts (key, grp, name, purpose, who, status, note, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (key) DO NOTHING`,
          [key, grp, name, purpose, who, status, note, i++]);
      }
    }
  })().catch((err) => { ready = null; throw err; });
  return ready;
}

type PostRow = { id: number; key: string; day: string; channel: string; voice: string; line: number; topic: string; cta: string; status: string; url: string; note: string; posted_at: string | null };

export async function marketingView() {
  await ensure();
  const posts = await q<PostRow>(
    `SELECT id, key, to_char(day, 'YYYY-MM-DD') AS day, channel, voice, line, topic, cta, status, url, note, posted_at
       FROM mkt_posts WHERE day >= current_date - 14 ORDER BY day, id`);
  const accounts = await q(`SELECT id, key, grp, name, purpose, who, status, url, note FROM mkt_accounts ORDER BY sort, id`);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const in7 = new Date(Date.now() + 7 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const live = posts.filter((p) => p.status !== 'bo');
  return {
    today,
    posts,
    accounts,
    rhythm: RHYTHM,
    channels: CHANNELS,
    postStatus: POST_STATUS,
    accStatus: ACC_STATUS,
    groups: GROUPS,
    stats: {
      next7: live.filter((p) => p.day >= today && p.day < in7).length,
      overdue: live.filter((p) => p.day < today && p.status !== 'da_dang').length,
      posted: posts.filter((p) => p.status === 'da_dang').length,
      accountsDone: accounts.filter((x) => x.status === 'xong').length,
      accountsTotal: accounts.length,
    },
  };
}

const POST_FIELDS = ['day', 'channel', 'voice', 'line', 'topic', 'cta', 'status', 'url', 'note'] as const;

/** Claude ghi/cập nhật một bài theo key ổn định (vd "plan:2026-10-08:facebook"). */
export async function upsertPost(b: Record<string, unknown>) {
  await ensure();
  const key = String(b.key ?? '').trim();
  if (!key || !b.day || !b.channel || !b.topic) throw new Error('cần key, day, channel, topic');
  const v = POST_FIELDS.map((f) => (b[f] == null ? null : f === 'line' ? Number(b[f]) : String(b[f])));
  const row = await q1(
    `INSERT INTO mkt_posts (key, day, channel, voice, line, topic, cta, status, url, note)
     VALUES ($1,$2,$3,coalesce($4,''),coalesce($5,0),$6,coalesce($7,''),coalesce($8,'ke_hoach'),coalesce($9,''),coalesce($10,''))
     ON CONFLICT (key) DO UPDATE SET day = EXCLUDED.day, channel = EXCLUDED.channel,
       voice = coalesce($4, mkt_posts.voice), line = coalesce($5, mkt_posts.line), topic = EXCLUDED.topic,
       cta = coalesce($7, mkt_posts.cta), status = coalesce($8, mkt_posts.status), url = coalesce($9, mkt_posts.url),
       note = coalesce($10, mkt_posts.note), updated_at = now(),
       posted_at = CASE WHEN coalesce($8, mkt_posts.status) = 'da_dang' THEN coalesce(mkt_posts.posted_at, now()) ELSE mkt_posts.posted_at END
     RETURNING id`,
    [key, ...v]);
  return { id: row?.id };
}

/** Trí đổi trạng thái / link / ghi chú một bài hoặc một tài khoản trên tab. */
export async function patchItem(kind: 'post' | 'account', id: number, b: Record<string, unknown>) {
  await ensure();
  const table = kind === 'post' ? 'mkt_posts' : 'mkt_accounts';
  const allowed = kind === 'post' ? POST_STATUS : ACC_STATUS;
  const status = b.status == null ? null : String(b.status);
  if (status && !allowed.some((s) => s.key === status)) throw new Error('trạng thái không hợp lệ');
  const url = b.url == null ? null : String(b.url);
  const note = b.note == null ? null : String(b.note);
  const extra = kind === 'post'
    ? `, posted_at = CASE WHEN $2 = 'da_dang' THEN coalesce(posted_at, now()) WHEN $2 IS NOT NULL THEN NULL ELSE posted_at END`
    : '';
  const row = await q1(
    `UPDATE ${table} SET status = coalesce($2, status), url = coalesce($3, url), note = coalesce($4, note), updated_at = now()${extra}
      WHERE id = $1 RETURNING id`,
    [id, status, url, note]);
  if (!row) throw new Error('không có mục này');
  return { id };
}
