import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Loaded from .env by `node --env-file=.env` (see package.json scripts), so this
// module only reads process.env — no dotenv dependency.

function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    // Fail at boot, not at first use. A gateway that holds a logged-in personal
    // Zalo session and answers unauthenticated requests is an account takeover
    // waiting to happen, so there is no "dev default" for the token.
    throw new Error(
      `Thiếu ${name}. Sinh một cái: openssl rand -hex 32, rồi đặt vào .env (xem .env.example).`,
    );
  }
  return v;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes';
}

function autoReplyMode(raw: string | undefined): 'off' | 'selected' | 'all' {
  const v = raw?.trim().toLowerCase();
  return v === 'all' || v === 'selected' ? v : 'off';
}

function hexKey(name: string): string {
  const v = required(name);
  if (!/^[0-9a-fA-F]{64}$/.test(v)) {
    throw new Error(`${name} phải là 64 ký tự hex (32 byte). Sinh bằng: openssl rand -hex 32`);
  }
  return v;
}

export const config = {
  host: process.env.HOST?.trim() || '127.0.0.1',
  port: num('PORT', 8788),
  token: required('GATEWAY_TOKEN'),

  // Postgres giữ toàn bộ tin nhắn, hội thoại, danh bạ và phiên của mọi tài khoản.
  databaseUrl: required('DATABASE_URL'),
  // Khoá mã hoá phiên Zalo trong DB. Mất khoá = mọi sale phải quét QR lại;
  // lộ khoá + lộ DB = lộ 20 tài khoản. Cất riêng, đừng để chung với bản backup.
  sessionKey: hexKey('SESSION_KEY'),

  // Gửi tin từ inbox web. Mặc định BẬT (khác bản TRYOH): đây là Zalo của chính
  // mình. Đặt INBOX_SEND=false nếu cổng giữ tài khoản của sale khác để chỉ xem.
  inboxSend: bool('INBOX_SEND', true),
  // Khởi động lần lượt từng tài khoản, cách nhau chừng này ms. 20 phiên Zalo bật
  // cùng một giây từ cùng một IP trông giống hệt một con bot.
  bootStaggerMs: num('BOOT_STAGGER_MS', 4000),

  // Mặc định BẬT (khác bản TRYOH): inbox cần thấy cả tin bạn gõ từ điện thoại, và
  // AI dựa vào đó để biết người thật đã nhảy vào hội thoại mà im lặng.
  selfListen: bool('SELF_LISTEN', true),
  language: process.env.ZALO_LANGUAGE?.trim() || 'vi',

  // Rate limiting is not politeness here — an account that machine-guns messages
  // is the account Zalo locks. Defaults are deliberately slow. Tính RIÊNG cho
  // từng tài khoản.
  sendMinIntervalMs: num('SEND_MIN_INTERVAL_MS', 3000),
  sendMaxPerHour: num('SEND_MAX_PER_HOUR', 60),

  // WhatsApp cá nhân (whatsapp.ts, Baileys — không chính thức): chỉ đọc + trả lời.
  // Bật sẵn nhưng không làm gì cho tới khi liên kết bằng QR. WHATSAPP=off để tắt hẳn.
  whatsapp: bool('WHATSAPP', true),

  // ── AI (Claude) ─────────────────────────────────────────────────────────────
  // Bỏ trống ANTHROPIC_API_KEY = tắt toàn bộ phần AI, cổng vẫn chạy bình thường.
  aiKey: process.env.ANTHROPIC_API_KEY?.trim() || null,
  // AI_BACKEND=claude-code: gọi `claude -p` trên máy, chạy bằng gói Claude của
  // người đã đăng nhập Claude Code — không cần API key. Chỉ hợp cho máy cá nhân.
  aiBackend: process.env.AI_BACKEND?.trim() === 'claude-code' ? ('claude-code' as const) : ('api' as const),
  claudeBin: process.env.CLAUDE_BIN?.trim() || resolve(process.env.HOME ?? '', '.local/bin/claude'),
  aiModel: process.env.AI_MODEL?.trim() || 'claude-opus-5-5',
  // Tự ghi chú thông tin khách (tên, nhu cầu, việc cần làm…) sau mỗi lượt chat.
  aiNotes: bool('AI_NOTES', true),
  // Tự trả lời: off = không bao giờ; selected = chỉ thread đã bật trong inbox;
  // all = mọi chat 1-1. Nhóm KHÔNG BAO GIỜ được tự trả lời, bất kể cờ này.
  aiAutoReply: autoReplyMode(process.env.AI_AUTO_REPLY),
  // Chờ khách ngừng gõ bao lâu rồi mới xử lý — người ta hay nhắn 3-4 tin liền.
  aiDebounceMs: num('AI_DEBOUNCE_MS', 20_000),
  // Người thật vừa nhắn trong thread (từ điện thoại hay inbox) thì AI im bấy lâu.
  aiHumanPauseMs: num('AI_HUMAN_PAUSE_MS', 30 * 60_000),
  // Kiến thức + giọng văn cho AI. File markdown, sửa thoải mái, không cần restart.
  // ── Bộ nhớ dự án (nhóm Zalo) ───────────────────────────────────────────────
  // Nhóm đã bật "theo dõi dự án" có tin mới thì gom lại, đợi chừng này rồi AI đọc
  // MỘT lần. Không đọc từng tin: nhóm 20 người nói cả ngày sẽ đốt tiền.
  projectBatchMs: num('PROJECT_BATCH_MS', 10 * 60_000),
  // Model riêng cho việc đọc nhóm, nếu muốn rẻ hơn model chat. Trống = AI_MODEL.
  // Mặc định Haiku 4.5: đọc nhóm là việc nhặt "ai nhận gì, hạn khi nào", không cần
  // model đắt; rẻ ~6 lần Opus 5.5 (Trí chọn 05/10/2026). Chat với khách vẫn theo AI_MODEL.
  projectModel: process.env.PROJECT_AI_MODEL?.trim() || 'claude-haiku-4-5',
  // ── Bản tin dự án buổi sáng ────────────────────────────────────────────────
  // Mỗi sáng cổng ghép sổ việc của mọi dự án thành một tin (việc trễ, việc tới
  // hạn, dự án đang vướng) và gửi về Zalo của quản lý. Không gọi AI: chỉ đọc lại
  // sổ AI đã ghi, nên không tốn thêm đồng nào.
  // Tài khoản gửi (id trong trang Tài khoản sale). Trống = không tự gửi; nút
  // "Gửi về Zalo" trên trang Dự án vẫn chạy nếu đặt.
  // Báo cáo công việc xem trên web (daily-report.ts): các giờ chạy, giờ VN, cách
  // nhau dấu phẩy. Trống = tắt.
  reportHours: (process.env.REPORT_HOURS ?? '9,17')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    .sort((a, b) => a - b),
  reportSunday: bool('REPORT_SUNDAY', false),
  digestAccountId: num('DIGEST_ACCOUNT_ID', 0),
  // Gửi tới đâu: uid Zalo hoặc id nhóm. Trống = "Cloud của tôi" của chính tài
  // khoản gửi (tin nhắn cho chính mình).
  digestTo: process.env.DIGEST_TO?.trim() || '',
  // Giờ gửi (giờ VN, 0-23). Cổng tắt lúc đó thì gửi bù khi bật lại, trong vòng 3 giờ.
  digestHour: Math.min(23, num('DIGEST_HOUR', 7)),
  // Gửi cả Chủ nhật không.
  digestSunday: bool('DIGEST_SUNDAY', false),
  // Tên của bạn trong các nhóm (cách nhau dấu phẩy), để bản tin tách riêng mục
  // "Việc của bạn". Trống = bỏ mục này.
  digestMe: (process.env.DIGEST_ME ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  // ── Deal CRM (tuỳ chọn) ────────────────────────────────────────────────────
  // Đọc deal, công nợ qua MCP connector trên claude.ai (nếu có). Mặc định tắt.
  tryohSync: bool('TRYOH_SYNC', false),
  // Tiền tố tên tool của connector, đúng như Claude Code liệt kê.
  tryohToolPrefix: process.env.TRYOH_TOOL_PREFIX?.trim() || '',
  // Bao lâu đọc lại danh sách deal một lần (phút).
  tryohRefreshMin: Math.max(10, num('TRYOH_REFRESH_MIN', 60)),
  // Model đi gọi tool. Nó chỉ bấm gọi, số liệu lấy nguyên văn từ kết quả tool.
  tryohModel: process.env.TRYOH_MODEL?.trim() || 'claude-haiku-4-5-20251001',
  // ── CRM MCP (tuỳ chọn) ─────────────────────────────────────────────────────
  // Đẩy khách thật từ Bộ nhớ chung lên CRM MCP dưới dạng đề xuất chờ duyệt (activos.ts).
  // Không cấu hình URL/token = tắt.
  activosSync: bool('ACTIVOS_SYNC', false),
  activosMcpUrl: process.env.ACTIVOS_MCP_URL?.trim() || '',
  activosTokenFile: resolve(process.env.ACTIVOS_TOKEN_FILE?.trim() || join(homedir(), '.config', 'activos', 'mcp-zalo.token')),
  activosEveryMin: Math.max(1, num('ACTIVOS_EVERY_MIN', 5)),
  // Việc cần làm trên CRM → Google Calendar (activos-calendar.ts). Cần Google đã kết nối.
  activosCalendar: bool('ACTIVOS_CALENDAR', false),
  // ── Gmail + Google Calendar ────────────────────────────────────────────────
  // OAuth client loại "Desktop app" tạo trong Google Cloud Console (bật Gmail API
  // và Google Calendar API). Bỏ trống = tắt phần Google, cổng vẫn chạy bình thường.
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
  // Bao lâu đọc lại hộp thư và lịch một lần (phút).
  googlePollMin: Math.max(1, num('GOOGLE_POLL_MIN', 2)),
  // ── Bộ đếm chi phí ─────────────────────────────────────────────────────────
  // Tỷ giá quy đổi USD → đồng cho bảng chi phí.
  usdVnd: num('USD_VND', 26_000),
  // Trần chi phí AI mỗi ngày (đồng). Chạm trần thì việc AI tự chạy dừng tới 0 giờ
  // hôm sau; nút bấm tay vẫn chạy. 0 = không giới hạn.
  aiDailyBudgetVnd: num('AI_DAILY_BUDGET_VND', 0),
  // Ghi mỗi dự án ra một file markdown trong thư mục này (vd thư mục vault
  // Obsidian). Trống = không ghi. Cổng chỉ GHI ra, không đọc lại: sửa trong
  // Obsidian sẽ bị ghi đè ở lần cập nhật sau.
  projectMdDir: process.env.PROJECT_MD_DIR?.trim() ? resolve(process.cwd(), process.env.PROJECT_MD_DIR.trim()) : null,
  // Bộ nhớ chung (người, công ty, tiếp xúc) in ra markdown, mỗi người / công ty
  // một file — trỏ vào vault Obsidian. Cũng một chiều như PROJECT_MD_DIR.
  memoryMdDir: process.env.MEMORY_MD_DIR?.trim() ? resolve(process.cwd(), process.env.MEMORY_MD_DIR.trim()) : null,
  // Nơi Claude Code giữ bộ nhớ của nó (mỗi dự án một thư mục memory/). Tab Bộ nhớ
  // đọc thẳng các file này để người dùng thấy Claude đã nhớ gì.
  claudeProjectsDir: resolve(process.env.CLAUDE_PROJECTS_DIR?.trim() || join(homedir(), '.claude', 'projects')),
  aiContextFile: resolve(process.cwd(), process.env.AI_CONTEXT_FILE?.trim() || './ai-context.md'),
  // ── Ghi âm cuộc gọi (calls.ts) ─────────────────────────────────────────────
  // Thư mục dữ liệu (chứa calls/ và models/ cho whisper-cpp local).
  dataDir: resolve(process.cwd(), process.env.DATA_DIR?.trim() || './data'),
  whisperBin: process.env.WHISPER_BIN?.trim() || '',
  whisperModel: process.env.WHISPER_MODEL?.trim() ? resolve(process.cwd(), process.env.WHISPER_MODEL.trim()) : '',
  ffmpegBin: process.env.FFMPEG_BIN?.trim() || '/opt/homebrew/bin/ffmpeg',
} as const;

export type Config = typeof config;
