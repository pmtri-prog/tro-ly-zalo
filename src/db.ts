import pg from 'pg';
import { config } from './config.ts';

/**
 * Postgres cho mọi tài khoản sale. Một pool dùng chung; mỗi bảng có `account_id`
 * để lọc theo sale và để báo cáo chạy chung một câu SQL trên cả 20 tài khoản.
 *
 * Schema tạo bằng `CREATE … IF NOT EXISTS` lúc khởi động: chưa cần công cụ
 * migration cho vài bảng. Đổi schema về sau thì thêm câu `ALTER … IF NOT EXISTS`
 * vào cuối SCHEMA, đừng sửa câu cũ.
 */

// timestamptz trả về Date; cả mã cũ lẫn trang web đều dùng chuỗi ISO, nên đổi
// một lần ở đây thay vì rải `.toISOString()` khắp nơi.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => (v === null ? null : new Date(v).toISOString()));
// bigint (COUNT, bigserial) → number. Số tin nhắn không bao giờ vượt 2^53.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => (v === null ? null : Number(v)));
// date (hạn việc của dự án) → giữ nguyên chuỗi YYYY-MM-DD. Đổi sang Date là dính
// múi giờ: 2026-10-05 thành 2026-10-04T17:00Z.
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

pool.on('error', (err) => {
  // Một kết nối rảnh bị Postgres đóng không được làm sập 20 listener.
  console.error('[db] lỗi kết nối rảnh:', err.message);
});

export async function q<T extends pg.QueryResultRow = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query<T>(text, params);
  return res.rows;
}

export async function q1<T extends pg.QueryResultRow = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  return (await q<T>(text, params))[0] ?? null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id            serial PRIMARY KEY,
  label         text NOT NULL,                -- tên sale, do quản lý đặt
  phone         text NOT NULL DEFAULT '',     -- SĐT công ty gắn với Zalo này
  zalo_uid      text,
  display_name  text NOT NULL DEFAULT '',     -- tên Zalo
  session_enc   text,                         -- phiên Zalo đã mã hoá (crypto.ts)
  session_saved_at timestamptz,
  archived      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS threads (
  account_id    int  NOT NULL REFERENCES accounts(id),
  thread_id     text NOT NULL,
  thread_type   text NOT NULL,                -- 'user' | 'group'
  name          text NOT NULL DEFAULT '',
  last_at       timestamptz NOT NULL,
  last_text     text NOT NULL DEFAULT '',
  last_from_self boolean NOT NULL DEFAULT false,
  unread        int  NOT NULL DEFAULT 0,
  auto_reply    boolean NOT NULL DEFAULT false,
  needs_human   boolean NOT NULL DEFAULT false,
  needs_human_reason text NOT NULL DEFAULT '',
  ai_notes      jsonb,
  ai_updated_at timestamptz,
  manual_note   text NOT NULL DEFAULT '',
  PRIMARY KEY (account_id, thread_id)
);
CREATE INDEX IF NOT EXISTS threads_last_at ON threads (last_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id            bigserial PRIMARY KEY,
  account_id    int  NOT NULL REFERENCES accounts(id),
  msg_id        text NOT NULL,
  thread_id     text NOT NULL,
  thread_type   text NOT NULL,
  from_id       text NOT NULL DEFAULT '',
  from_name     text NOT NULL DEFAULT '',
  thread_name   text,
  is_self       boolean NOT NULL,
  text          text NOT NULL DEFAULT '',
  msg_type      text NOT NULL DEFAULT '',
  sent_by       text,                         -- 'inbox' | 'ai' | NULL (từ điện thoại)
  attachment    jsonb,
  at            timestamptz NOT NULL,
  UNIQUE (account_id, msg_id)
);
CREATE INDEX IF NOT EXISTS messages_thread_at ON messages (account_id, thread_id, at);
CREATE INDEX IF NOT EXISTS messages_at ON messages (at);
-- Mã phía client của tin — Zalo cần nó để thả cảm xúc.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS cli_msg_id text;
-- Biểu tượng cảm xúc (thả tim, like…) trên từng tin. Mỗi người giữ biểu tượng cuối;
-- gỡ thả thì xoá dòng.
CREATE TABLE IF NOT EXISTS message_reactions (
  account_id    int  NOT NULL REFERENCES accounts(id),
  msg_id        text NOT NULL,
  from_id       text NOT NULL,
  from_name     text NOT NULL DEFAULT '',
  icon          text NOT NULL,
  at            timestamptz NOT NULL,
  PRIMARY KEY (account_id, msg_id, from_id)
);

CREATE TABLE IF NOT EXISTS contacts (
  account_id    int  NOT NULL REFERENCES accounts(id),
  uid           text NOT NULL,
  name          text NOT NULL DEFAULT '',
  zalo_name     text NOT NULL DEFAULT '',
  avatar        text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  gender        text,
  dob           text NOT NULL DEFAULT '',
  is_friend     boolean NOT NULL DEFAULT false,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, uid)
);

-- Bộ nhớ dự án: một nhóm Zalo = một dự án. Khoá theo group_id, KHÔNG theo
-- account_id: ID nhóm Zalo là chung, ba sale cùng ở một nhóm vẫn là một dự án,
-- một bộ ghi chép (projects.ts).
CREATE TABLE IF NOT EXISTS projects (
  group_id      text PRIMARY KEY,
  name          text NOT NULL DEFAULT '',
  enabled       boolean NOT NULL DEFAULT true,
  summary       text NOT NULL DEFAULT '',
  health        text NOT NULL DEFAULT 'chua_ro',  -- on | cham | vuong | chua_ro
  risks         jsonb NOT NULL DEFAULT '[]',
  manual_note   text NOT NULL DEFAULT '',
  cursor_at     timestamptz,                      -- AI đã đọc tới tin này
  ai_updated_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_items (
  id            bigserial PRIMARY KEY,
  group_id      text NOT NULL REFERENCES projects(group_id) ON DELETE CASCADE,
  kind          text NOT NULL DEFAULT 'task',     -- task | decision
  title         text NOT NULL,
  owner_name    text NOT NULL DEFAULT '',
  owner_id      text NOT NULL DEFAULT '',         -- uid Zalo nếu khớp được người trong nhóm
  due           date,
  status        text NOT NULL DEFAULT 'open',     -- open | done | blocked | dropped
  progress      text NOT NULL DEFAULT '',         -- tình hình mới nhất, một câu
  source        text NOT NULL DEFAULT '',         -- trích tin gốc
  locked        boolean NOT NULL DEFAULT false,   -- người đã sửa tay → AI không đổi tên/người/hạn
  by_ai         boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_items_group ON project_items (group_id, status);
CREATE INDEX IF NOT EXISTS project_items_owner ON project_items (owner_name, status);

-- Danh bạ dự án: mọi người trong nhóm (lấy từ Zalo), cộng người được nhắc tên
-- trong chat mà không ở trong nhóm (uid dạng 'ten:<tên>').
CREATE TABLE IF NOT EXISTS project_members (
  group_id      text NOT NULL REFERENCES projects(group_id) ON DELETE CASCADE,
  uid           text NOT NULL,
  name          text NOT NULL DEFAULT '',
  zalo_name     text NOT NULL DEFAULT '',
  avatar        text NOT NULL DEFAULT '',
  side          text NOT NULL DEFAULT '',         -- noi_bo | khach | doi_tac | ''
  role          text NOT NULL DEFAULT '',         -- vai trò trong dự án
  org           text NOT NULL DEFAULT '',         -- công ty / phòng ban
  phone         text NOT NULL DEFAULT '',         -- ghi tay hoặc AI đọc từ chat; SĐT Zalo lấy từ contacts lúc đọc
  email         text NOT NULL DEFAULT '',
  note          text NOT NULL DEFAULT '',         -- ghi tay
  in_group      boolean NOT NULL DEFAULT false,
  is_admin      boolean NOT NULL DEFAULT false,
  locked        boolean NOT NULL DEFAULT false,   -- người đã sửa → AI không đổi vai trò/công ty/bên
  msg_count     int NOT NULL DEFAULT 0,
  last_seen     timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, uid)
);

-- Nhật ký dự án: mỗi dòng là một sự kiện đã xảy ra, theo ngày.
CREATE TABLE IF NOT EXISTS project_log (
  id            bigserial PRIMARY KEY,
  group_id      text NOT NULL REFERENCES projects(group_id) ON DELETE CASCADE,
  day           date NOT NULL,
  text          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_log_group ON project_log (group_id, day DESC);

ALTER TABLE projects ADD COLUMN IF NOT EXISTS members_synced_at timestamptz;

-- Bộ đếm token: một dòng mỗi lần gọi AI (usage.ts).
CREATE TABLE IF NOT EXISTS ai_usage (
  id                 bigserial PRIMARY KEY,
  at                 timestamptz NOT NULL DEFAULT now(),
  purpose            text NOT NULL,              -- notes | suggest | auto_reply | project
  account_id         int,                        -- sale (chat 1-1); NULL với dự án
  thread_id          text,                       -- hội thoại / group_id
  model              text NOT NULL,              -- model ĐÃ trả lời
  input_tokens       int NOT NULL DEFAULT 0,
  output_tokens      int NOT NULL DEFAULT 0,     -- gồm cả token suy nghĩ
  cache_read_tokens  int NOT NULL DEFAULT 0,
  cache_write_tokens int NOT NULL DEFAULT 0,
  cost_usd           numeric(12, 6) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ai_usage_at ON ai_usage (at);

-- Báo cáo công việc hằng ngày (daily-report.ts). slot = "YYYY-MM-DD 09h" hoặc "tay".
CREATE TABLE IF NOT EXISTS daily_reports (
  id            bigserial PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  slot          text NOT NULL,
  since         timestamptz NOT NULL,
  data          jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_reports_slot ON daily_reports (slot);

-- Trạng thái nhỏ của cổng, sống qua lần khởi động lại (vd ngày đã gửi bản tin).
CREATE TABLE IF NOT EXISTS app_state (
  key           text PRIMARY KEY,
  value         text NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Săn khách (src/hunt): tín hiệu quét được (tin tuyển dụng, bài Facebook) và quyết
-- định của người dùng trên từng công ty / bài. Đèn nguồn nằm trong app_state.
CREATE TABLE IF NOT EXISTS hunt_signals (
  id            text PRIMARY KEY,                 -- nguồn + hash(url)
  source        text NOT NULL,
  found_at      timestamptz NOT NULL,
  data          jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS hunt_signals_found ON hunt_signals (found_at);
CREATE TABLE IF NOT EXISTS hunt_decisions (
  key           text PRIMARY KEY,                 -- key công ty, hoặc id bài Facebook
  status        text NOT NULL,                    -- done | skip
  at            timestamptz NOT NULL
);

-- Nhóm Zalo ↔ deal bán hàng trên TryOh (tryoh.ts). Một deal có thể gắn nhiều nhóm
-- (nhóm nội bộ + nhóm có khách). Số liệu deal không lưu ở đây: đọc từ TryOh qua
-- connector của chính người dùng app, nên ai thấy gì là do quyền trên TryOh.
CREATE TABLE IF NOT EXISTS project_deals (
  group_id      text NOT NULL REFERENCES projects(group_id) ON DELETE CASCADE,
  deal_id       text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, deal_id)
);

-- Bộ nhớ chung (memory.ts): người, công ty, quan hệ, mọi lần tiếp xúc và việc —
-- qua mọi kênh (LinkedIn, email, Zalo, gọi, gặp), không riêng Zalo. Claude ghi vào
-- qua /api/memory/remember trong mỗi phiên làm việc; by_ai=false là người đã sửa
-- tay, AI chỉ được điền chỗ còn trống.
CREATE TABLE IF NOT EXISTS mem_orgs (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  kind          text NOT NULL DEFAULT '',         -- brand | agency | doi_tac | noi_bo | khac
  website       text NOT NULL DEFAULT '',
  note          text NOT NULL DEFAULT '',
  tags          text[] NOT NULL DEFAULT '{}',
  by_ai         boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS mem_orgs_name ON mem_orgs (lower(name));
CREATE TABLE IF NOT EXISTS mem_people (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  title         text NOT NULL DEFAULT '',         -- chức danh
  org_id        int REFERENCES mem_orgs(id) ON DELETE SET NULL,
  email         text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  linkedin      text NOT NULL DEFAULT '',         -- URL hồ sơ
  zalo          text NOT NULL DEFAULT '',         -- uid Zalo
  relation      text NOT NULL DEFAULT '',         -- khach | lead | doi_tac | noi_bo | ban | khac
  stage         text NOT NULL DEFAULT '',         -- bước phễu: tiep_can … chot
  note          text NOT NULL DEFAULT '',
  tags          text[] NOT NULL DEFAULT '{}',
  by_ai         boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mem_people_email ON mem_people (lower(email)) WHERE email <> '';
CREATE INDEX IF NOT EXISTS mem_people_name ON mem_people (lower(name));
-- Quan hệ người ↔ người (sếp, giới thiệu, quen qua…).
CREATE TABLE IF NOT EXISTS mem_links (
  id            serial PRIMARY KEY,
  a_id          int NOT NULL REFERENCES mem_people(id) ON DELETE CASCADE,
  b_id          int NOT NULL REFERENCES mem_people(id) ON DELETE CASCADE,
  kind          text NOT NULL DEFAULT 'quen',
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (a_id, b_id, kind)
);
-- Dòng thời gian: mỗi lần tiếp xúc, ghi chú, hoặc việc cần làm.
CREATE TABLE IF NOT EXISTS mem_events (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  kind          text NOT NULL DEFAULT 'ghi_chu',  -- linkedin | email | zalo | goi | gap | ghi_chu | viec
  person_id     int REFERENCES mem_people(id) ON DELETE CASCADE,
  org_id        int REFERENCES mem_orgs(id) ON DELETE CASCADE,
  title         text NOT NULL,
  body          text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT '',         -- việc: open | done
  due           date,
  ext_key       text UNIQUE,                      -- chống ghi trùng khi nạp lại (vd gmail:<thread>)
  by_ai         boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mem_events_person ON mem_events (person_id, at DESC);
CREATE INDEX IF NOT EXISTS mem_events_org ON mem_events (org_id, at DESC);
CREATE INDEX IF NOT EXISTS mem_events_at ON mem_events (at DESC);
-- Ai được hiện trên tab Bộ nhớ: 1 = người đưa lên, -1 = người bỏ, 0 = tự xét (memory.ts VERIFIED).
ALTER TABLE mem_people ADD COLUMN IF NOT EXISTS pin smallint NOT NULL DEFAULT 0;
-- Vùng khách lớn: 1 = đặt làm vùng, -1 = bỏ, 0 = tự xét (memory.ts ZONE).
ALTER TABLE mem_orgs ADD COLUMN IF NOT EXISTS zone smallint NOT NULL DEFAULT 0;
-- Quan hệ cá nhân (relationship.ts): Trí gắn sao người quan trọng trên Zalo, AI ghi
-- họ là người thế nào. important_dismissed = Trí đã bỏ qua gợi ý gắn sao.
ALTER TABLE threads ADD COLUMN IF NOT EXISTS important boolean NOT NULL DEFAULT false;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS important_dismissed boolean NOT NULL DEFAULT false;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS personal jsonb;
ALTER TABLE threads ADD COLUMN IF NOT EXISTS personal_at timestamptz;
-- Phân loại (party.ts): agency | brand | ncc | khac, kèm tên công ty — Trí bấm, hoặc tự điền khi kết bạn từ bình luận FB.
ALTER TABLE threads ADD COLUMN IF NOT EXISTS party text NOT NULL DEFAULT '';
ALTER TABLE threads ADD COLUMN IF NOT EXISTS party_org text NOT NULL DEFAULT '';
-- Pháp nhân (phap-nhan.ts): thông tin công ty để làm hợp đồng / xuất hoá đơn mà
-- AI nhặt được trong mọi hội thoại. Khoá theo MST; by_ai=false = người đã sửa tay.
CREATE TABLE IF NOT EXISTS legal_entities (
  id             serial PRIMARY KEY,
  name           text NOT NULL,
  tax_code       text NOT NULL DEFAULT '',
  address        text NOT NULL DEFAULT '',
  phone          text NOT NULL DEFAULT '',
  email          text NOT NULL DEFAULT '',
  representative text NOT NULL DEFAULT '',
  bank_account   text NOT NULL DEFAULT '',
  side           text NOT NULL DEFAULT '',        -- khach | noi_bo | doi_tac
  note           text NOT NULL DEFAULT '',
  by_ai          boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS legal_entities_tax ON legal_entities (tax_code) WHERE tax_code <> '';
-- Pháp nhân đã xuất hiện ở hội thoại nào (nhóm hay 1-1).
CREATE TABLE IF NOT EXISTS legal_entity_seen (
  entity_id     int  NOT NULL REFERENCES legal_entities(id) ON DELETE CASCADE,
  thread_id     text NOT NULL,
  thread_name   text NOT NULL DEFAULT '',
  msg_id        text NOT NULL DEFAULT '',
  at            timestamptz NOT NULL DEFAULT now(),
  quote         text NOT NULL DEFAULT '',
  PRIMARY KEY (entity_id, thread_id)
);
CREATE INDEX IF NOT EXISTS legal_entity_seen_thread ON legal_entity_seen (thread_id);
-- Phễu › Theo ngày: số email được trả lời / trả lời tự động / bị trả về mỗi ngày. Hộp thư Gmail chỉ giữ
-- 30 thread gần nhất nên phải chụp lại trong ngày (funnel.ts snapshotActivity), không tính lại được về sau.
CREATE TABLE IF NOT EXISTS activity_days (
  day           date PRIMARY KEY,
  mail_replies  int  NOT NULL DEFAULT 0,
  mail_auto     int  NOT NULL DEFAULT 0,
  mail_bounced  int  NOT NULL DEFAULT 0,
  reply_names   text[] NOT NULL DEFAULT '{}',
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Tin đã được AI xét tìm pháp nhân: mỗi tin chỉ xét một lần.
CREATE TABLE IF NOT EXISTS legal_scan (
  msg_id        text PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now()
);

-- WhatsApp cá nhân của Trí (whatsapp.ts, Baileys — KHÔNG CHÍNH THỨC). Chỉ một số,
-- nên không có account_id. Bảng riêng, không trộn vào threads/messages của Zalo:
-- AI ghi chú, dự án, pháp nhân, phễu đều đọc bảng Zalo và không được thấy WhatsApp.
CREATE TABLE IF NOT EXISTS wa_auth (
  key           text PRIMARY KEY,                 -- creds | <loại khoá>-<id>
  value         text NOT NULL,                    -- JSON đã mã hoá (crypto.ts)
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS wa_chats (
  jid           text PRIMARY KEY,                 -- người: <số>@s.whatsapp.net (hoặc @lid nếu chưa biết số); nhóm: @g.us
  is_group      boolean NOT NULL DEFAULT false,
  name          text NOT NULL DEFAULT '',
  last_at       timestamptz NOT NULL,
  last_text     text NOT NULL DEFAULT '',
  last_from_self boolean NOT NULL DEFAULT false,
  unread        int  NOT NULL DEFAULT 0,
  -- Đã có ít nhất một tin họ gửi đến: chỉ những hội thoại này mới được trả lời từ app.
  inbound       boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS wa_chats_last_at ON wa_chats (last_at DESC);
-- Hồ sơ khách như Zalo: phân loại, ghi chú AI, ghi chú tay.
ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS party text NOT NULL DEFAULT '';
ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS party_org text NOT NULL DEFAULT '';
ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS ai_notes jsonb;
ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS ai_updated_at timestamptz;
ALTER TABLE wa_chats ADD COLUMN IF NOT EXISTS manual_note text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS wa_messages (
  id            bigserial PRIMARY KEY,
  jid           text NOT NULL,
  msg_id        text NOT NULL,
  from_jid      text NOT NULL DEFAULT '',
  from_name     text NOT NULL DEFAULT '',
  is_self       boolean NOT NULL,
  text          text NOT NULL DEFAULT '',
  sent_by       text,                             -- 'inbox' = gõ trong app; NULL = từ điện thoại
  at            timestamptz NOT NULL,
  UNIQUE (jid, msg_id)
);
CREATE INDEX IF NOT EXISTS wa_messages_jid_at ON wa_messages (jid, at);
-- Tên trong danh bạ / tên họ tự đặt, để hội thoại có tên ngay cả khi tin mới chưa tới.
CREATE TABLE IF NOT EXISTS wa_contacts (
  jid           text PRIMARY KEY,
  name          text NOT NULL DEFAULT '',         -- tên Trí lưu trong danh bạ điện thoại
  notify        text NOT NULL DEFAULT '',         -- tên họ tự đặt trên WhatsApp
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Tìm mặt bằng (mat-bang.ts): mỗi dòng một điểm đặt máy đang săn — TTTM, sảnh rạp, cửa hàng trong mall.
CREATE TABLE IF NOT EXISTS sites (
  id            serial PRIMARY KEY,
  name          text NOT NULL,
  kind          text NOT NULL DEFAULT 'tttm',     -- tttm | rap | retail | khac
  area          text NOT NULL DEFAULT '',         -- quận / khu
  parent        text NOT NULL DEFAULT '',         -- mall chứa cửa hàng (với retail)
  contact       text NOT NULL DEFAULT '',         -- "Tên · vai trò"
  phone         text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  stage         text NOT NULL DEFAULT 'chua',     -- chua | da_gui | da_noi | co_gia | khao_sat | chot | bo
  price         text NOT NULL DEFAULT '',         -- giá đã nghe, ghi tự do
  next_step     text NOT NULL DEFAULT '',
  due           date,
  note          text NOT NULL DEFAULT '',
  for_deal      text NOT NULL DEFAULT '',         -- đang tìm cho chiến dịch nào (vd DHG T11)
  last_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- Mục tiêu theo deal cho bảng Tìm mặt bằng: deal cần bao nhiêu điểm, trước ngày nào.
CREATE TABLE IF NOT EXISTS site_goals (
  id            serial PRIMARY KEY,
  deal          text NOT NULL,                    -- khớp với sites.for_deal (chứa tên deal)
  need          int  NOT NULL DEFAULT 0,          -- số điểm cần chốt
  by_date       date,
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Ghi âm cuộc gọi trên Mac (calls.ts): thu 2 kênh (mic Trí + loa khách), gỡ băng local bằng whisper-cpp,
-- AI tự ghi Bộ nhớ chung + cập nhật phễu, và tách các lệnh gửi ra ngoài (Zalo, Gmail, Calendar) chờ bấm 1 chạm.
CREATE TABLE IF NOT EXISTS call_records (
  id              bigserial PRIMARY KEY,
  title           text NOT NULL DEFAULT '',
  customer_name   text NOT NULL DEFAULT '',
  customer_org    text NOT NULL DEFAULT '',
  customer_phone  text NOT NULL DEFAULT '',
  customer_email  text NOT NULL DEFAULT '',
  zalo_account_id int,
  zalo_thread_id  text NOT NULL DEFAULT '',
  channel         text NOT NULL DEFAULT 'zalo-mac', -- zalo-mac | upload | voice-note
  status          text NOT NULL DEFAULT 'transcribing', -- transcribing | analyzing | ready | error
  error           text NOT NULL DEFAULT '',
  duration_sec    int  NOT NULL DEFAULT 0,
  audio_file      text NOT NULL DEFAULT '',       -- đường dẫn file .m4a trong data/calls/
  transcript      text NOT NULL DEFAULT '',
  summary         text NOT NULL DEFAULT '',
  notes_json      jsonb,
  memory_saved    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_records_created_at ON call_records (created_at DESC);

CREATE TABLE IF NOT EXISTS call_actions (
  id            bigserial PRIMARY KEY,
  call_id       bigint NOT NULL REFERENCES call_records(id) ON DELETE CASCADE,
  kind          text NOT NULL,                    -- zalo | email | calendar | task
  title         text NOT NULL DEFAULT '',
  payload       jsonb NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'pending',  -- pending | done | skipped | error
  result        text NOT NULL DEFAULT '',
  executed_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_actions_call_id ON call_actions (call_id);
CREATE INDEX IF NOT EXISTS call_actions_pending ON call_actions (status) WHERE status = 'pending';
`;

export async function migrate(): Promise<void> {
  await pool.query(SCHEMA);
}
