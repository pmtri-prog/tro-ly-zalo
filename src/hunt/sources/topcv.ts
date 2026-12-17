import { get, pause } from '../http.ts';
import { loadKeywords } from '../score.ts';
import { norm } from '../text.ts';
import type { Source } from '../types.ts';
import { parseCards } from './cards.ts';

export const topcv: Source = {
  id: 'topcv',
  label: 'TopCV',
  async run() {
    const out = [];
    for (const q of loadKeywords().tim_kiem) {
      const slug = norm(q).replace(/ /g, '-');
      const html = await get(`https://www.topcv.vn/tim-viec-lam-${slug}?sort=new`);
      out.push(
        ...parseCards(html, 'https://www.topcv.vn', 'topcv', {
          card: '.job-item-search-result, .job-item-2, [class*="job-item"]',
          title: 'h3.title a, .title a, a[href*="/viec-lam/"]',
          company: '.company-name, a.company, a[href*="/cong-ty/"]',
          location: '.city-text, .address',
        }),
      );
      await pause(3, 7);
    }
    return out;
  },
};
