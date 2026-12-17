import { resolve } from 'node:path';
import { config as app } from '../config.ts';

// Cấu hình phần săn khách. Đọc chung file .env với cổng Zalo (xem package.json),
// nên module này chỉ đọc process.env.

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

const root = resolve(import.meta.dirname, '..', '..');
const dataDir = resolve(process.cwd(), process.env.DATA_DIR?.trim() || './data');

export const config = {
  port: app.port,

  root,
  dataDir,
  // Danh sách mục tiêu, từ khoá, nhóm Facebook. Sửa lúc nào cũng được, không cần khởi động lại.
  configDir: resolve(root, 'config'),

  // Giờ quét mỗi ngày (giờ máy). Máy đang ngủ lúc đó thì quét ngay khi thức dậy.
  scanHour: num('SCAN_HOUR', 7),
  // Điểm từ mức này trở lên là "nóng": lên đầu trang và được báo Lark.
  hotScore: num('HOT_SCORE', 60),
  // Tin tuyển dụng cũ hơn chừng này ngày thì bỏ.
  maxAgeDays: num('MAX_AGE_DAYS', 30),

  larkWebhook: process.env.LARK_WEBHOOK_URL?.trim() || '',
  larkSecret: process.env.LARK_SECRET?.trim() || '',

  fb: {
    enabled: bool('FB_ENABLED', false),
    // Hiện cửa sổ trình duyệt khi đọc. Mặc định hiện: thấy nó đang chạy, và
    // trình duyệt có giao diện ít bị Facebook nghi hơn chạy ẩn.
    headless: bool('FB_HEADLESS', false),
    maxGroups: num('FB_MAX_GROUPS', 5),
    // Mỗi group cuộn bấy nhiêu lần. Ít thôi: đọc bài mới trong ngày, không đào lịch sử.
    scrolls: num('FB_SCROLLS', 6),
    // Phiên đăng nhập Facebook (nick chính) của Chrome riêng. Lộ thư mục này = lộ nick.
    profileDir: resolve(dataDir, 'fb-profile'),
  },
} as const;
