import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { openFbProfile } from '../browser.ts';
import { config } from '../config.ts';
import { pause } from '../http.ts';
import { clip } from '../text.ts';
import type { Signal, Source } from '../types.ts';

export interface FbGroup {
  url: string;
  // Từ khoá riêng cho group này (sau dấu "|" trên dòng), tìm trước các từ chung.
  words: string[];
}

// Mỗi dòng: link group, tuỳ chọn thêm "| từ 1, từ 2" để group đó tìm thêm từ riêng
// (vd group photobooth thì tìm "photobooth", "cần thuê").
export function loadGroupConfigs(): FbGroup[] {
  try {
    return readFileSync(resolve(config.configDir, 'nhom-facebook.txt'), 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && l.includes('facebook.com/groups/'))
      .map((l) => {
        const [url = '', words = ''] = l.split('|');
        return { url: url.trim(), words: words.split(',').map((w) => w.trim()).filter(Boolean) };
      });
  } catch {
    return [];
  }
}

/** Tên nhóm = dòng ghi chú "# …" ngay trên link trong nhom-facebook.txt (không có thì để trống). */
export function loadGroupNames(): Map<string, string> {
  const names = new Map<string, string>();
  try {
    let prev = '';
    for (const raw of readFileSync(resolve(config.configDir, 'nhom-facebook.txt'), 'utf8').split('\n')) {
      const l = raw.trim();
      if (l.startsWith('#') && !l.includes('facebook.com/groups/')) prev = l.replace(/^#+\s*/, '').split(' — ')[0]!.trim();
      else if (l.includes('facebook.com/groups/')) { names.set(l.replace(/^#\s*/, '').split('|')[0]!.trim(), prev); prev = ''; }
      else prev = '';
    }
  } catch { /* chưa có file */ }
  return names;
}

export function loadGroups(): string[] {
  return loadGroupConfigs().map((g) => g.url);
}

// Kho từ khoá tìm trong group (mục "facebook_tim" trong tu-khoa.json), dùng cho tab Facebook (social.ts).
// Kho có thể dài; mỗi lượt chỉ lấy vài từ theo vòng (pickSearchWords) để lượt nào cũng ra bài khác.
export function loadSearchWords(): string[] {
  const fallback = ['sampling', 'tuyển PG', 'activation'];
  try {
    const kw = JSON.parse(readFileSync(resolve(config.configDir, 'tu-khoa.json'), 'utf8')) as { facebook_tim?: unknown };
    const list = Array.isArray(kw.facebook_tim) ? kw.facebook_tim.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
    return list.length ? list : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Lấy n từ của kho theo vòng: lượt thứ k bắt đầu từ vị trí k*n, nên sau vài lượt mọi từ đều được tìm.
 * Từ riêng của group (nếu có) đứng trước và chiếm chỗ trong n.
 */
export function pickSearchWords(pool: string[], n: number, turn: number, own: string[] = []): string[] {
  const out = [...own];
  const rest = pool.filter((w) => !out.some((o) => o.toLowerCase() === w.toLowerCase()));
  for (let i = 0; out.length < n && i < rest.length; i++) out.push(rest[(turn * n + i) % rest.length]!);
  return out.slice(0, Math.max(n, own.length));
}

interface RawPost {
  text: string;
  author: string;
  link: string;
}

// Đọc bài mới trong các group bằng nick chính (hồ sơ Chrome riêng). Chỉ đọc: không
// bấm thích, không bình luận, không nhắn tin. Cuộn chậm, nghỉ ngẫu nhiên, mỗi lần chỉ vài group, để trông
// như một người đang lướt chứ không như máy.
export const facebook: Source = {
  id: 'facebook',
  label: 'Group Facebook',
  async run() {
    const groups = loadGroups().slice(0, config.fb.maxGroups);
    if (groups.length === 0) throw new Error('Chưa có group nào trong config/nhom-facebook.txt');
    const ctx = await openFbProfile(config.fb.headless);
    const out: Omit<Signal, 'id' | 'foundAt'>[] = [];
    try {
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      for (const [i, group] of groups.entries()) {
        if (i > 0) await pause(40, 120);
        const base = group.replace(/\/+$/, '').split('?')[0]!;
        await page.goto(`${base}?sorting_setting=CHRONOLOGICAL`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await pause(4, 8);
        const url = page.url();
        if (/\/login|\/checkpoint|\/recover/.test(url) || (await page.locator('input[name="email"]').count()) > 0) {
          // Dừng hẳn, không thử group khác: bị checkpoint mà cứ mở tiếp là tự làm nặng thêm.
          throw new Error('Facebook chưa đăng nhập hoặc đang kiểm tra nick (checkpoint). Dừng tới mai. Đăng nhập lại: npm run dang-nhap-fb.');
        }
        const groupName = clip((await page.locator('h1').first().textContent().catch(() => '')) || base, 100);

        for (let k = 0; k < config.fb.scrolls; k++) {
          await page.mouse.wheel(0, 600 + Math.random() * 700);
          await pause(2.5, 6);
        }
        // Mở các đoạn "Xem thêm" để đọc đủ bài, nhưng không bấm gì khác.
        const more = page.getByRole('button', { name: /^(Xem thêm|See more)$/ });
        const n = Math.min(await more.count(), 10);
        for (let k = 0; k < n; k++) await more.nth(k).click({ timeout: 2000 }).catch(() => {});

        const posts: RawPost[] = await page.$$eval('div[role="article"]', (els) =>
          els
            // Bình luận cũng là role=article, nằm lồng trong bài: chỉ lấy bài gốc.
            .filter((el) => !el.parentElement?.closest('div[role="article"]'))
            .map((el) => {
              const links = Array.from(el.querySelectorAll('a[href]')) as HTMLAnchorElement[];
              const perm = links.find((a) => /\/groups\/[^/]+\/(posts|permalink)\//.test(a.href) || /multi_permalinks|story_fbid/.test(a.href));
              const authorEl = el.querySelector('h2 a, h3 a, h4 a, strong a, h2, h3, strong');
              return {
                text: (el as HTMLElement).innerText ?? '',
                author: authorEl?.textContent ?? '',
                link: perm?.href ?? '',
              };
            }),
        );

        for (const p of posts) {
          const text = p.text.replace(/\s+/g, ' ').trim();
          if (text.length < 30) continue;
          // Bài không lấy được link gốc thì neo vào group + dấu vân tay nội dung,
          // để lần quét sau không đếm lại thành bài mới.
          const link = p.link
            ? p.link.split('?')[0]!
            : `${base}#${createHash('sha1').update(text.slice(0, 300)).digest('hex').slice(0, 12)}`;
          out.push({
            source: 'facebook',
            kind: 'post',
            company: groupName,
            title: clip(text, 120),
            snippet: clip(text, 600),
            author: clip(p.author, 80) || undefined,
            url: link,
          });
        }
      }
    } finally {
      await ctx.close();
    }
    return out;
  },
};
