import { config } from './config.ts';
import { writeExport } from './export.ts';
import { notifyLark } from './lark.ts';
import { buildFbPosts, buildLeads, isOpen } from './score.ts';
import { careerviet } from './sources/careerviet.ts';
import { facebook, loadGroups } from './sources/facebook.ts';
import { linkedin } from './sources/linkedin.ts';
import { topcv } from './sources/topcv.ts';
import { vietnamworks } from './sources/vietnamworks.ts';
import { addSignals, getStatus, markScan, setSourceStatus } from './store.ts';
import type { Source } from './types.ts';

export const jobSources: Source[] = [linkedin, vietnamworks, topcv, careerviet];
export const allSources: Source[] = [...jobSources, facebook];

let running: string | null = null;
let failNotifiedDay = '';
export const scanning = () => running;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Chạy từng nguồn, nguồn nào lỗi thì ghi đèn đỏ cho nguồn đó và đi tiếp. Một trang
// tuyển dụng sập không được phép làm mất kết quả của ba trang còn lại.
async function runSource(src: Source): Promise<{ added: number; error?: string }> {
  running = src.label;
  const started = new Date().toISOString();
  try {
    const found = await src.run();
    const added = await addSignals(src.id, found);
    if (found.length === 0) {
      const msg = 'Trang trả về nhưng không đọc được tin nào: có thể trang đã đổi cấu trúc hoặc đang chặn bot.';
      await setSourceStatus(src.id, { ok: false, lastRun: started, count: 0, message: msg });
      return { added, error: msg };
    }
    await setSourceStatus(src.id, { ok: true, lastRun: started, count: found.length, message: `${added} tin mới` });
    console.log(`[quét] ${src.label}: ${found.length} tin, ${added} mới`);
    return { added };
  } catch (err) {
    const msg = (err as Error).message;
    await setSourceStatus(src.id, { ok: false, lastRun: started, message: msg });
    console.error(`[quét] ${src.label} lỗi: ${msg}`);
    return { added: 0, error: msg };
  }
}

// Trả về true nếu MỌI nguồn tuyển dụng đều lỗi (thường là máy chưa có mạng): khi đó
// không tính là đã quét hôm nay, để lịch thử lại sau.
export async function runScan(opts: { jobs: boolean; fb: boolean }): Promise<{ allJobsFailed: boolean }> {
  if (running) throw new Error(`Đang quét (${running}), đợi xong đã.`);
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let allJobsFailed = false;
  try {
    if (opts.jobs) {
      let failed = 0;
      for (const src of jobSources) {
        const r = await runSource(src);
        if (r.error) {
          errors.push(`${src.label}: ${r.error}`);
          failed++;
        }
      }
      allJobsFailed = failed === jobSources.length;
      if (!allJobsFailed) await markScan('jobs', today());
    }
    if (opts.fb && config.fb.enabled && loadGroups().length > 0) {
      const r = await runSource(facebook);
      if (r.error) errors.push(`${facebook.label}: ${r.error}`);
      await markScan('fb', today());
    }
  } finally {
    running = null;
  }

  const exp = writeExport();
  const hotNew = buildLeads().filter(
    (l) => l.score >= config.hotScore && isOpen(l) && l.signals.some((s) => s.foundAt >= startedAt),
  );
  const fbNew = buildFbPosts().filter((p) => isOpen(p) && p.signal.foundAt >= startedAt);

  const lines = [`🔎 Săn khách TryOh, ${new Date().toLocaleString('vi-VN')}`];
  if (hotNew.length) {
    lines.push(`🔥 ${hotNew.length} công ty nóng mới:`);
    for (const l of hotNew.slice(0, 8)) lines.push(`• ${l.name} (${l.score}đ): ${l.reasons[0] ?? ''}`);
  } else {
    lines.push('Không có công ty nóng mới hôm nay.');
  }
  if (fbNew.length) lines.push(`💬 ${fbNew.length} bài Facebook đáng xem.`);
  lines.push(`Tổng việc đang mở: ${exp.leads} công ty, ${exp.posts} bài.`);
  if (errors.length) lines.push('', '⚠️ Nguồn bị lỗi:', ...errors.map((e) => `• ${e}`));
  lines.push('', `Mở trang: http://127.0.0.1:${config.port}/#hunt`);
  // Mọi nguồn cùng lỗi thì lịch sẽ thử lại mỗi 30 phút; chỉ báo Lark lần đầu trong
  // ngày, để lỗi kéo dài (trang đổi cấu trúc) vẫn được biết mà không bị spam.
  if (!allJobsFailed || failNotifiedDay !== today()) {
    if (allJobsFailed) failNotifiedDay = today();
    await notifyLark(lines.join('\n'));
  }
  return { allJobsFailed };
}

// Mỗi phút xem đã tới giờ quét chưa. Không dùng lịch cứng: Mac ngủ lúc 7h thì
// 9h mở máy vẫn quét bù ngay, thay vì bỏ lỡ cả ngày.
export function startScheduler(): void {
  let retryAt = 0;
  const tick = () => {
    if (running || Date.now() < retryAt) return;
    const st = getStatus();
    const now = new Date();
    if (now.getHours() < config.scanHour) return;
    const day = today();
    const needJobs = st.lastScanDay !== day;
    const needFb = config.fb.enabled && st.lastFbDay !== day;
    if (!needJobs && !needFb) return;
    void runScan({ jobs: needJobs, fb: needFb })
      .then((r) => {
        if (r.allJobsFailed) {
          retryAt = Date.now() + 30 * 60_000;
          console.error('[lịch] mọi nguồn đều lỗi (máy mất mạng?), 30 phút nữa thử lại');
        }
      })
      .catch((err) => console.error(`[lịch] ${(err as Error).message}`));
  };
  setTimeout(tick, 15_000);
  setInterval(tick, 60_000);
}

// Toàn bộ những gì tab Săn khách cần, trong một lần gọi.
export function huntState() {
  const st = getStatus();
  let configError: string | null = null;
  let leads: ReturnType<typeof buildLeads> = [];
  let posts: ReturnType<typeof buildFbPosts> = [];
  try {
    leads = buildLeads();
    posts = buildFbPosts();
  } catch (err) {
    configError = (err as Error).message;
  }
  return {
    scanning: running,
    lastScanAt: st.lastScanAt ?? null,
    scanHour: config.scanHour,
    hotScore: config.hotScore,
    lark: !!config.larkWebhook,
    fb: { enabled: config.fb.enabled, groups: loadGroups().length },
    sources: allSources.map((s) => ({ id: s.id, label: s.label, status: st.sources[s.id] ?? null })),
    configError,
    leads,
    posts,
  };
}
