import * as cheerio from 'cheerio';
import { absolute } from '../http.ts';
import { clip } from '../text.ts';
import type { Signal, SourceId } from '../types.ts';

type Found = Omit<Signal, 'id' | 'foundAt'>;

interface CardSpec {
  card: string;
  title: string;
  company: string;
  location?: string;
  time?: string;
}

// Đọc danh sách tin tuyển dụng dạng "thẻ" trên trang HTML. Mỗi trang dùng tên class
// khác nhau và đổi theo thời gian, nên mỗi ô truyền vào là một danh sách selector
// cách nhau bằng dấu phẩy: thử cái cụ thể trước, cái chung chung sau.
export function parseCards(html: string, base: string, source: SourceId, spec: CardSpec): Found[] {
  const $ = cheerio.load(html);
  const out: Found[] = [];
  $(spec.card).each((_, el) => {
    const card = $(el);
    const titleEl = card.find(spec.title).first();
    const title = clip(titleEl.attr('title') || titleEl.text(), 160);
    const href = titleEl.is('a') ? titleEl.attr('href') : titleEl.find('a').first().attr('href') || card.find('a').first().attr('href');
    const companyEl = card.find(spec.company).first();
    const company = clip(companyEl.attr('title') || companyEl.text(), 120);
    const url = absolute(href, base);
    if (!title || !company || !url) return;
    const location = spec.location ? clip(card.find(spec.location).first().text(), 80) : undefined;
    const time = spec.time ? card.find(spec.time).first().attr('datetime') : undefined;
    out.push({
      source,
      kind: 'job',
      title,
      company,
      url,
      location: location || undefined,
      postedAt: time && !Number.isNaN(Date.parse(time)) ? new Date(time).toISOString() : undefined,
    });
  });
  return out;
}
