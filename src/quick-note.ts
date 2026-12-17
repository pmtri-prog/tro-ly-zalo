import { z } from 'zod';
import { ask } from './ai.ts';
import { q } from './db.ts';
import { EVENT_KINDS, remember, type EventIn, type RememberIn, type RememberResult } from './memory.ts';

/**
 * Ghi nhanh: người dùng gõ một câu tự nhiên ("gặp anh Đam Ureka ok, đang làm Durex,
 * 09/10 gửi báo giá") → AI tách thành người / công ty / lần tiếp xúc / việc có hạn →
 * remember(). AI chỉ đọc câu đó cộng danh sách tên đã biết để khớp đúng người cũ,
 * không đọc chat. Câu gốc luôn được giữ nguyên văn trong dòng thời gian.
 */

const TZ = 'Asia/Ho_Chi_Minh';

const NoteSchema = z.object({
  people: z.array(
    z.object({
      name: z.string().describe('Tên người. Nếu là người trong danh sách đã biết thì chép ĐÚNG tên trong danh sách.'),
      org: z.string().describe('Công ty của người này, chép đúng tên trong danh sách nếu đã có. Rỗng nếu không rõ.'),
      title: z.string().describe('Chức danh nếu câu có nói. Rỗng nếu không.'),
      phone: z.string().describe('SĐT nếu câu có ghi. Rỗng nếu không. KHÔNG bịa.'),
      email: z.string().describe('Email nếu câu có ghi. Rỗng nếu không. KHÔNG bịa.'),
      relation: z
        .enum(['', 'khach', 'lead', 'doi_tac', 'noi_bo', 'ban', 'khac'])
        .describe('Chỉ điền khi câu nói RÕ quan hệ (vd "vừa ký hợp đồng" → khach). Không chắc, hoặc người đã có trong danh sách → rỗng.'),
      note: z.string().describe('Điều đáng nhớ lâu dài về người này rút từ câu (sở thích, cách xưng hô, vai trò quyết định). Rỗng nếu không có.'),
    }),
  ),
  orgs: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(['', 'brand', 'agency', 'doi_tac', 'noi_bo', 'khac']),
    }),
  ),
  events: z.array(
    z.object({
      person: z.string().describe('Tên người liên quan (đúng tên ở mục people). Rỗng nếu chỉ liên quan công ty.'),
      org: z.string().describe('Công ty liên quan. Rỗng nếu không rõ.'),
      kind: z.enum(EVENT_KINDS),
      title: z.string().describe('Một dòng ngắn: chuyện gì đã xảy ra, hoặc việc cần làm.'),
      body: z.string().describe('Chi tiết thêm nếu có. Rỗng nếu không.'),
      date: z.string().describe('YYYY-MM-DD: ngày chuyện xảy ra (với tiếp xúc) hoặc hạn (với kind=viec). Rỗng = hôm nay / không có hạn.'),
    }),
  ),
  reply: z.string().describe('Một câu tiếng Việt báo lại cho người dùng đã ghi những gì, kể cả việc + hạn.'),
});

const SYSTEM = `Bạn là thư ký ghi sổ danh bạ cho một người làm bán hàng ở Việt Nam.
Người dùng gõ nhanh một câu về người họ vừa gặp, gọi, nhắn, hoặc việc phải làm với ai đó.
Tách câu thành: người, công ty, các lần tiếp xúc (kind: gap = gặp mặt, goi = gọi điện, zalo, email,
linkedin, ghi_chu = điều ghi nhớ) và việc cần làm (kind = viec, có hạn nếu câu nói tới ngày).
Quy tắc:
- Khớp tên với danh sách đã biết: "anh Đam", "Damien" có thể là một người đã có — dùng đúng tên trong danh sách.
- Tính ngày tương đối ("mai", "thứ 6", "tuần sau") theo ngày hôm nay được đưa.
- Không bịa SĐT, email, chức danh, con số. Câu không nói thì để rỗng.
- Câu chỉ là ghi chú chung, không có người hay công ty → một event kind=ghi_chu.`;

async function knownNames(): Promise<string> {
  const [people, orgs] = await Promise.all([
    q<{ name: string; org: string | null; title: string }>(
      `SELECT p.name, o.name AS org, p.title FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id
       ORDER BY p.updated_at DESC LIMIT 500`,
    ),
    q<{ name: string }>('SELECT name FROM mem_orgs ORDER BY updated_at DESC LIMIT 400'),
  ]);
  const ppl = people.map((p) => `- ${p.name}${p.org ? ` · ${p.org}` : ''}${p.title ? ` · ${p.title}` : ''}`).join('\n');
  return `# Người đã biết\n${ppl || '(chưa có)'}\n\n# Công ty đã biết\n${orgs.map((o) => `- ${o.name}`).join('\n') || '(chưa có)'}`;
}

export type QuickNoteResult = { reply: string; saved: RememberResult; input: RememberIn };

export async function quickNote(text: string): Promise<QuickNoteResult> {
  const { reply, input } = await parseNote(text);
  return { reply, saved: await remember(input), input };
}

/** Chỉ tách câu thành RememberIn, chưa ghi gì. */
export async function parseNote(text: string): Promise<{ reply: string; input: RememberIn }> {
  const note = text.trim().slice(0, 4000);
  if (!note) throw new Error('chưa có nội dung');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const weekday = new Date().toLocaleDateString('vi-VN', { weekday: 'long', timeZone: TZ });

  const r = await ask(NoteSchema, `Hôm nay: ${weekday}, ${today}.\n\n${await knownNames()}\n\n# Câu cần ghi\n${note}`, 'low', {
    system: SYSTEM,
    usage: { purpose: 'ghi_nhanh' },
  });

  const keep = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')) as Partial<T>;
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const stamp = Date.now();

  const events: EventIn[] = r.events
    .filter((e) => e.title.trim())
    .map((e, i) => ({
      ...(e.person ? { person: e.person } : {}),
      ...(e.org ? { org: e.org } : {}),
      kind: e.kind,
      title: e.title,
      body: [e.body, i === 0 ? `Ghi nhanh: ${note}` : ''].filter(Boolean).join('\n'),
      ...(e.kind === 'viec'
        ? { status: 'open', ...(isDate(e.date) ? { due: e.date } : {}) }
        : isDate(e.date) && e.date !== today
          ? { at: `${e.date}T09:00:00+07:00` }
          : {}),
      key: `nhanh:${stamp}:${i}`,
    }));
  if (!events.length) events.push({ kind: 'ghi_chu', title: note.slice(0, 120), body: note, key: `nhanh:${stamp}:0` });

  const input: RememberIn = {
    orgs: r.orgs.filter((o) => o.name.trim()).map((o) => ({ name: o.name, ...keep({ kind: o.kind }) })),
    people: r.people.filter((p) => p.name.trim()).map((p) => ({ name: p.name, ...keep({ ...p, name: '' }) })),
    events,
  };
  return { reply: r.reply, input };
}
