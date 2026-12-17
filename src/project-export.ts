import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from './config.ts';
import { listLog, searchMembers, type ProjectMember } from './project-members.ts';
import { listItems, listProjects, projectDetail, type ProjectDetail, type ProjectItem } from './projects.ts';

/**
 * Ghi bộ nhớ dự án ra markdown: mỗi dự án một file, cộng một file tổng hợp việc
 * theo người và danh bạ. Trỏ PROJECT_MD_DIR vào một thư mục trong vault Obsidian
 * là mở ra đọc được ngay: việc là checkbox, người là [[link]] nên Obsidian tự nối
 * các dự án có chung người (graph view, backlinks).
 *
 * MỘT CHIỀU: database là bản gốc, file chỉ là bản in. Sửa trong file sẽ bị ghi
 * đè ở lần cập nhật sau — ghi chú riêng thì viết ở file khác và link sang.
 */

const SIDE: Record<string, string> = { noi_bo: 'nội bộ', khach: 'khách', doi_tac: 'đối tác', '': '' };
const HEALTH: Record<string, string> = { on: 'đúng tiến độ', cham: 'có việc trễ', vuong: 'đang vướng', chua_ro: 'chưa rõ' };
const SUMMARY_FILE = '_Tổng hợp dự án.md';

const timers = new Map<string, NodeJS.Timeout>();
let summaryTimer: NodeJS.Timeout | null = null;

/** Gom các lần sửa liên tiếp (tích 5 việc liền) thành một lần ghi file. */
export function scheduleExport(groupId: string): void {
  if (!config.projectMdDir) return;
  clearTimeout(timers.get(groupId));
  timers.set(
    groupId,
    setTimeout(() => {
      timers.delete(groupId);
      void exportProject(groupId).catch((err) => console.error(`[md] ${groupId}:`, errText(err)));
    }, 3000),
  );
  if (summaryTimer) clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => {
    summaryTimer = null;
    void exportSummary().catch((err) => console.error('[md] tổng hợp:', errText(err)));
  }, 5000);
}

/** Tên file an toàn trên macOS / Windows / Obsidian: bỏ ký tự cấm và ký tự link. */
export function fileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return clean || 'Nhóm không tên';
}

const link = (name: string) => `[[${fileName(name)}]]`;
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ');
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function vnDateTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
}

function todayIso(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function weekday(iso: string): string {
  return new Date(`${iso}T12:00:00+07:00`).toLocaleDateString('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' });
}

function taskLine(i: ProjectItem, withProject = false): string {
  const late = i.due && (i.status === 'open' || i.status === 'blocked') && i.due < todayIso();
  const bits = [
    withProject && link(i.projectName),
    i.due && `hạn ${dmy(i.due)}${late ? ' ⚠️ trễ' : ''}`,
    i.status === 'blocked' && 'vướng',
    i.status === 'dropped' && 'đã bỏ',
    i.progress,
  ].filter(Boolean);
  const box = i.status === 'done' || i.status === 'dropped' ? 'x' : ' ';
  return `- [${box}] ${i.title}${bits.length ? ` — ${bits.join(' · ')}` : ''}`;
}

function byOwner(items: ProjectItem[]): [string, ProjectItem[]][] {
  const m = new Map<string, ProjectItem[]>();
  for (const i of items) m.set(i.ownerName, [...(m.get(i.ownerName) ?? []), i]);
  return [...m.entries()].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : y.length - x.length));
}

function contactOf(m: ProjectMember): string {
  return [m.phone, m.zaloPhone && m.zaloPhone !== m.phone ? `${m.zaloPhone} (Zalo)` : '', m.email].filter(Boolean).join(', ');
}

export function renderProject(p: ProjectDetail): string {
  const name = p.name || 'Nhóm không tên';
  const tasks = p.items.filter((i) => i.kind === 'task');
  const decisions = p.items.filter((i) => i.kind === 'decision');
  const out: string[] = [
    '---',
    `group_id: "${p.groupId}"`,
    `tinh_trang: ${p.health}`,
    `viec_mo: ${p.openCount}`,
    `viec_tre: ${p.overdueCount}`,
    `cap_nhat: "${vnDateTime(p.aiUpdatedAt)}"`,
    'tags: [du-an]',
    '---',
    '',
    `> File do cổng Zalo tự sinh — sửa ở đây sẽ bị ghi đè. Ghi chú riêng hãy viết ở file khác rồi link về [[${fileName(name)}]].`,
    '',
    `# ${name}`,
    '',
    `**Tình trạng:** ${HEALTH[p.health] ?? p.health} · ${p.openCount} việc mở${p.overdueCount ? ` · ${p.overdueCount} trễ hạn` : ''} · AI đọc lúc ${vnDateTime(p.aiUpdatedAt)}`,
    '',
    p.summary || '_AI chưa đọc nhóm này._',
    '',
  ];
  if (p.risks.length) out.push('## Rủi ro / đang kẹt', ...p.risks.map((r) => `- ${r}`), '');

  out.push('## Việc theo người');
  if (!tasks.length) out.push('_Chưa có việc nào._');
  for (const [owner, list] of byOwner(tasks)) out.push('', `### ${owner ? link(owner) : 'Chưa ai nhận'}`, ...list.map((i) => taskLine(i)));
  out.push('');

  if (decisions.length) out.push('## Đã chốt', ...decisions.map((d) => `- ${d.title}`), '');

  out.push('## Người trong dự án', '', '| Tên | Bên | Vai trò | Công ty | Liên lạc | Nhắn qua Zalo của | Ghi chú |', '|---|---|---|---|---|---|---|');
  for (const m of p.members) {
    const who = m.name || m.zaloName || m.uid;
    out.push(
      `| ${link(who)}${m.isAdmin ? ' (trưởng/phó nhóm)' : ''}${!m.inGroup && m.uid.startsWith('ten:') ? ' (ngoài nhóm)' : ''} | ${
        m.isStaff ? 'nội bộ (sale)' : SIDE[m.side] ?? ''
      } | ${cell(m.role)} | ${cell(m.org)} | ${cell(contactOf(m))} | ${cell(m.friendOf.join(', '))} | ${cell(m.note)} |`,
    );
  }
  out.push('');

  if (p.manual) out.push('## Ghi chú của quản lý', '', p.manual, '');

  out.push('## Nhật ký');
  if (!p.log.length) out.push('', '_Chưa có._');
  let day = '';
  for (const e of p.log) {
    if (e.day !== day) {
      day = e.day;
      out.push('', `### ${day} (${weekday(day)})`);
    }
    out.push(`- ${e.text}`);
  }
  out.push('');
  return out.join('\n');
}

async function write(file: string, content: string): Promise<void> {
  // Ghi ra file tạm rồi đổi tên: Obsidian / iCloud không bao giờ thấy file viết dở.
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, file);
}

export async function exportProject(groupId: string): Promise<void> {
  const dir = config.projectMdDir;
  if (!dir) return;
  const p = await projectDetail(groupId);
  if (!p?.enabled) return;
  // Nhật ký đầy đủ cho file (cột phải trong inbox chỉ lấy 60 dòng).
  p.log = await listLog(groupId, 5000);
  await mkdir(dir, { recursive: true });
  await write(join(dir, `${fileName(p.name)}.md`), renderProject(p));
}

/** File tổng: việc đang mở của từng người trên mọi dự án, và danh bạ chung. */
export async function exportSummary(): Promise<void> {
  const dir = config.projectMdDir;
  if (!dir) return;
  const [projects, items, people] = await Promise.all([listProjects(), listItems({ kind: 'task' }), searchMembers('')]);
  const out: string[] = [
    '> File do cổng Zalo tự sinh — sửa ở đây sẽ bị ghi đè.',
    '',
    '# Tổng hợp dự án',
    '',
    `Cập nhật ${vnDateTime(new Date().toISOString())}`,
    '',
    '## Dự án',
    ...projects.map(
      (p) => `- ${link(p.name)} — ${HEALTH[p.health] ?? p.health} · ${p.openCount} việc mở${p.overdueCount ? ` · **${p.overdueCount} trễ**` : ''}`,
    ),
    '',
    '## Việc đang mở theo người',
  ];
  for (const [owner, list] of byOwner(items)) out.push('', `### ${owner ? link(owner) : 'Chưa ai nhận'}`, ...list.map((i) => taskLine(i, true)));
  out.push('', '## Danh bạ dự án', '', '| Tên | Dự án | Bên | Vai trò | Công ty | Liên lạc | Nhắn qua Zalo của |', '|---|---|---|---|---|---|---|');
  for (const m of people) {
    out.push(
      `| ${link(m.name || m.zaloName || m.uid)} | ${link(m.projectName)} | ${m.isStaff ? 'nội bộ (sale)' : SIDE[m.side] ?? ''} | ${cell(
        m.role,
      )} | ${cell(m.org)} | ${cell(contactOf(m))} | ${cell(m.friendOf.join(', '))} |`,
    );
  }
  out.push('');
  await mkdir(dir, { recursive: true });
  await write(join(dir, SUMMARY_FILE), out.join('\n'));
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
