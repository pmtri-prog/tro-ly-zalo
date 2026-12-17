import { get, pause } from '../http.ts';
import { loadKeywords } from '../score.ts';
import { norm } from '../text.ts';
import type { Source } from '../types.ts';
import { parseCards } from './cards.ts';

export const careerviet: Source = {
  id: 'careerviet',
  label: 'CareerViet',
  async run() {
    const out = [];
    for (const q of loadKeywords().tim_kiem) {
      const slug = norm(q).replace(/ /g, '-');
      const html = await get(`https://careerviet.vn/viec-lam/${slug}-k-vi.html`);
      out.push(
        ...parseCards(html, 'https://careerviet.vn', 'careerviet', {
          card: '.job-item, [class*="job-item"]',
          title: 'a.job_link, .title a, h2 a',
          company: '.company-name, a[href*="/nha-tuyen-dung/"]',
          location: '.location, .address',
        }),
      );
      await pause(3, 7);
    }
    return out;
  },
};
