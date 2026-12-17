import { openFbProfile } from '../src/hunt/browser.ts';

// Chạy một lần: mở cửa sổ Chrome riêng để đăng nhập nick Facebook chính.
// Đăng nhập xong thì đóng cửa sổ, phiên được giữ lại trong data/fb-profile.
// Đừng chạy lúc app đang đọc nhóm: hai cửa sổ không dùng chung một hồ sơ được.
const ctx = await openFbProfile(false);
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto('https://www.facebook.com/');
console.log('');
console.log('  Đăng nhập nick Facebook của bạn vào cửa sổ vừa mở.');
console.log('  Xong thì vào thử một group cần theo dõi, rồi ĐÓNG cửa sổ trình duyệt.');
console.log('');
await new Promise<void>((resolve) => ctx.on('close', () => resolve()));
console.log('✓ Đã lưu phiên đăng nhập Facebook.');
