import { get, pause } from '../http.ts';
import { loadKeywords } from '../score.ts';
import { clip } from '../text.ts';
import type { Signal, Source } from '../types.ts';

// VietnamWorks có API tìm kiếm mà chính trang web của họ gọi. Đọc JSON chắc hơn đọc
// HTML, nhưng tên trường có thể đổi, nên trường nào cũng có đường lùi.
type Job = Record<string, unknown>;

const s = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

function jobUrl(j: Job): string {
  const direct = s(j.jobUrl) || s(j.url);
  if (direct) return direct.startsWith('http') ? direct : `https://www.vietnamworks.com/${direct.replace(/^\//, '')}`;
  const id = s(j.jobId) || s(j.id);
  const alias = s(j.alias);
  return id ? `https://www.vietnamworks.com/${alias ? `${alias}-` : ''}${id}-jv` : '';
}

function location(j: Job): string {
  const locs = j.workingLocations;
  if (Array.isArray(locs)) {
    return locs
      .map((l) => (l && typeof l === 'object' ? s((l as Job).cityNameVI) || s((l as Job).cityName) : ''))
      .filter(Boolean)
      .join(', ');
  }
  return '';
}

export const vietnamworks: Source = {
  id: 'vietnamworks',
  label: 'VietnamWorks',
  async run() {
    const out: Omit<Signal, 'id' | 'foundAt'>[] = [];
    for (const q of loadKeywords().tim_kiem) {
      const body = JSON.stringify({
        userId: 0,
        query: q,
        filter: [],
        ranges: [],
        order: [{ field: 'approvedOn', value: 'desc' }],
        hitsPerPage: 50,
        page: 0,
      });
      const text = await get('https://ms.vietnamworks.com/job-search/v1.0/search', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: 'https://www.vietnamworks.com' },
      });
      const parsed = JSON.parse(text) as { data?: Job[] };
      for (const j of parsed.data ?? []) {
        const title = clip(s(j.jobTitle) || s(j.title), 160);
        const company = clip(s(j.companyName) || s(j.company), 120);
        const url = jobUrl(j);
        if (!title || !company || !url) continue;
        const posted = s(j.approvedOn) || s(j.createdOn) || s(j.onlineOn);
        out.push({
          source: 'vietnamworks',
          kind: 'job',
          title,
          company,
          url,
          location: location(j) || undefined,
          postedAt: posted && !Number.isNaN(Date.parse(posted)) ? new Date(posted).toISOString() : undefined,
        });
      }
      await pause(2, 5);
    }
    return out;
  },
};
