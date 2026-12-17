import { mkdirSync } from 'node:fs';
import type { BrowserContext } from 'playwright';
import { config } from './config.ts';

// Một hồ sơ trình duyệt riêng (data/fb-profile) đăng nhập nick Facebook chính của
// Trí. Tách khỏi Chrome hằng ngày để app không đụng vào tab, cookie hay tiện ích
// đang dùng, và để hai bên không giẫm lên nhau khi app đang đọc nhóm.
// Ưu tiên Google Chrome thật đã cài trên Mac (Facebook ít nghi hơn), không có thì
// dùng Chromium của Playwright.
export async function openFbProfile(headless: boolean): Promise<BrowserContext> {
  const { chromium } = await import('playwright');
  mkdirSync(config.fb.profileDir, { recursive: true, mode: 0o700 });
  const opts = {
    headless,
    viewport: { width: 1280, height: 860 },
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
  };
  try {
    return await chromium.launchPersistentContext(config.fb.profileDir, { ...opts, channel: 'chrome' });
  } catch {
    return chromium.launchPersistentContext(config.fb.profileDir, opts);
  }
}
