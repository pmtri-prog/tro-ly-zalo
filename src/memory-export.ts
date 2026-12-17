import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.ts';
import { q } from './db.ts';
import { RELATIONS } from './memory.ts';
import { fileName } from './project-export.ts';

/**
 * In bộ nhớ chung ra markdown cho Obsidian: Người/<tên>.md, Công ty/<tên>.md và
 * một file mục lục. Người ↔ công ty ↔ quan hệ là [[link]], nên graph view của
 * Obsidian vẽ ra luôn mạng quan hệ.
 *
 * MỘT CHIỀU như project-export: database là bản gốc. File của người / công ty đã
 * bị xoá khỏi bộ nhớ cũng bị xoá khỏi thư mục (chỉ trong hai thư mục con này).
 */

const KIND: Record<string, string> = {
  linkedin: 'LinkedIn',
  email: 'Email',
  zalo: 'Zalo',
  whatsapp: 'WhatsApp',
  goi: 'Gọi',
  gap: 'Gặp',
  ghi_chu: 'Ghi chú',
  viec: 'Việc',
};
const PEOPLE_DIR = 'Người';
const ORG_DIR = 'Công ty';

const dmy = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const link = (name: string) => `[[${fileName(name)}]]`;

async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, path);
}

/** Ghi lại cả thư mục con, xoá file không còn tương ứng với ai. */
async function syncDir(dir: string, files: Map<string, string>): Promise<void> {
  await mkdir(dir, { recursive: true });
  for (const [name, text] of files) await writeAtomic(join(dir, `${name}.md`), text);
  for (const f of await readdir(dir)) {
    if (f.endsWith('.md') && !files.has(f.slice(0, -3))) await unlink(join(dir, f));
  }
}

function eventLine(e: Record<string, any>, withWho: boolean): string {
  const box = e.kind === 'viec' ? (e.status === 'done' ? '- [x] ' : '- [ ] ') : '- ';
  const who = withWho && e.person_name ? ` ${link(e.person_name)}` : '';
  const due = e.due ? ` — hạn ${e.due.split('-').reverse().join('/')}` : '';
  const body = e.body ? `\n  ${String(e.body).replace(/\n/g, '\n  ')}` : '';
  return `${box}${dmy(e.at)} · ${KIND[e.kind] ?? e.kind}${who}: ${e.title}${due}${body}`;
}

export async function exportMemory(): Promise<void> {
  const root = config.memoryMdDir;
  if (!root) return;
  const people = await q<Record<string, any>>(
    'SELECT p.*, o.name AS org_name FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id ORDER BY p.name',
  );
  const orgs = await q<Record<string, any>>('SELECT * FROM mem_orgs ORDER BY name');
  const events = await q<Record<string, any>>(
    `SELECT e.*, p.name AS person_name, coalesce(o.name, po.name) AS org_name, coalesce(e.org_id, p.org_id) AS org_ref
     FROM mem_events e LEFT JOIN mem_people p ON p.id = e.person_id LEFT JOIN mem_orgs o ON o.id = e.org_id
     LEFT JOIN mem_orgs po ON po.id = p.org_id ORDER BY e.at DESC`,
  );
  const links = await q<{ a_id: number; b_id: number; kind: string; note: string; a: string; b: string }>(
    'SELECT l.*, pa.name AS a, pb.name AS b FROM mem_links l JOIN mem_people pa ON pa.id = l.a_id JOIN mem_people pb ON pb.id = l.b_id',
  );

  // Hai người trùng tên → thêm công ty vào tên file cho khỏi đè nhau.
  const nameCount = new Map<string, number>();
  for (const p of people) nameCount.set(fileName(p.name), (nameCount.get(fileName(p.name)) ?? 0) + 1);
  const personFile = new Map<number, string>();
  for (const p of people) {
    const base = fileName(p.name);
    personFile.set(p.id, (nameCount.get(base) ?? 0) > 1 ? fileName(`${p.name} (${p.org_name || p.id})`) : base);
  }
  const plink = (id: number) => `[[${personFile.get(id)}]]`;

  const peopleFiles = new Map<string, string>();
  for (const p of people) {
    const lines = [`# ${p.name}`, ''];
    const facts = [
      p.title && `**Chức danh:** ${p.title}`,
      p.org_name && `**Công ty:** ${link(p.org_name)}`,
      p.relation && `**Quan hệ:** ${RELATIONS[p.relation] ?? p.relation}`,
      p.stage && `**Bước phễu:** ${p.stage}`,
      p.email && `**Email:** ${p.email}`,
      p.phone && `**SĐT:** ${p.phone}`,
      p.linkedin && `**LinkedIn:** ${p.linkedin}`,
      p.tags.length && `**Thẻ:** ${p.tags.map((t: string) => `#${t.replace(/[\s:]+/g, '-')}`).join(' ')}`,
    ].filter(Boolean);
    lines.push(...facts.map((f) => `- ${f}`));
    if (p.note) lines.push('', '## Ghi chú', p.note);
    const rel = links.filter((l) => l.a_id === p.id || l.b_id === p.id);
    if (rel.length) {
      lines.push('', '## Quan hệ');
      for (const l of rel) lines.push(`- ${l.kind}: ${plink(l.a_id === p.id ? l.b_id : l.a_id)}${l.note ? ` — ${l.note}` : ''}`);
    }
    const mine = events.filter((e) => e.person_id === p.id);
    if (mine.length) lines.push('', '## Dòng thời gian', ...mine.map((e) => eventLine(e, false)));
    lines.push('', `_${p.by_ai ? 'Claude ghi' : 'Đã sửa tay'} · cập nhật ${dmy(p.updated_at)}_`, '');
    peopleFiles.set(personFile.get(p.id)!, lines.join('\n'));
  }

  const orgFiles = new Map<string, string>();
  for (const o of orgs) {
    const lines = [`# ${o.name}`, ''];
    if (o.kind) lines.push(`- **Loại:** ${o.kind}`);
    if (o.website) lines.push(`- **Website:** ${o.website}`);
    if (o.note) lines.push('', '## Ghi chú', o.note);
    const staff = people.filter((p) => p.org_id === o.id);
    if (staff.length) lines.push('', '## Người', ...staff.map((p) => `- ${plink(p.id)}${p.title ? ` — ${p.title}` : ''}`));
    const mine = events.filter((e) => e.org_ref === o.id);
    if (mine.length) lines.push('', '## Dòng thời gian', ...mine.map((e) => eventLine(e, true)));
    lines.push('');
    orgFiles.set(fileName(o.name), lines.join('\n'));
  }

  // Tên file công ty có thể trùng tên file người → [[link]] sẽ mơ hồ; chấp nhận, hiếm.
  await syncDir(join(root, PEOPLE_DIR), peopleFiles);
  await syncDir(join(root, ORG_DIR), orgFiles);

  // Follow-up nhập từ CRM là của cả đội, không phải việc của Trí (memory.ts MY_TASK).
  const open = events.filter((e) => e.kind === 'viec' && e.status === 'open' && !String(e.ext_key ?? '').startsWith('tryoh:followup:'));
  const recent = events.filter((e) => e.kind !== 'viec').slice(0, 50);
  const index = [
    '# Bộ nhớ chung',
    '',
    `${people.length} người · ${orgs.length} công ty · ${events.length} sự kiện. In lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.`,
    '',
    '> File này do app ghi đè mỗi lần bộ nhớ đổi. Muốn ghi chú riêng thì tạo file khác và link sang.',
    '',
    '## Việc đang mở',
    ...(open.length ? open.map((e) => eventLine(e, true)) : ['_Không có._']),
    '',
    '## Tiếp xúc gần đây',
    ...recent.map((e) => eventLine(e, true)),
    '',
  ];
  await mkdir(root, { recursive: true });
  await writeAtomic(join(root, '_Bộ nhớ chung.md'), index.join('\n'));
}
