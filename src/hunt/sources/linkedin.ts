import { get, pause } from '../http.ts';
import { loadKeywords } from '../score.ts';
import type { Source } from '../types.ts';
import { parseCards } from './cards.ts';

// Trang tìm việc CÔNG KHAI của LinkedIn (bản cho khách chưa đăng nhập). Không dùng
// tài khoản LinkedIn nào, nên quét đây không thể làm khoá nick của anh.
export const linkedin: Source = {
  id: 'linkedin',
  label: 'LinkedIn Jobs',
  async run() {
    const out = [];
    for (const q of loadKeywords().tim_kiem) {
      for (const start of [0, 25]) {
        const url =
          'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?' +
          new URLSearchParams({ keywords: q, location: 'Vietnam', f_TPR: 'r2592000', start: String(start) });
        const html = await get(url);
        const cards = parseCards(html, 'https://www.linkedin.com', 'linkedin', {
          card: 'li, .base-card, .job-search-card',
          title: '.base-search-card__title, h3',
          company: '.base-search-card__subtitle, h4',
          location: '.job-search-card__location',
          time: 'time',
        });
        out.push(...cards);
        await pause(3, 7);
        if (cards.length < 10) break; // hết kết quả, khỏi gọi trang 2
      }
    }
    return out;
  },
};
