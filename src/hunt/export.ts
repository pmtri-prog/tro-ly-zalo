import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from './config.ts';
import { buildFbPosts, buildLeads, isOpen } from './score.ts';

// Viết danh sách việc hôm nay ra data/lead-hom-nay.json để Claude Code (skill
// "lead-hom-nay") đọc. Claude chạy bằng gói đăng ký của anh, app này không gọi AI.
export function writeExport(): { leads: number; posts: number } {
  const leads = buildLeads()
    .filter((l) => l.score >= config.hotScore && isOpen(l))
    .slice(0, 30)
    .map((l) => ({
      key: l.key,
      cong_ty: l.name,
      loai: l.type,
      nganh: l.vertical ?? null,
      khach_cu: l.existingCustomer,
      diem: l.score,
      ly_do: l.reasons,
      tin_hieu: l.signals.slice(0, 5).map((s) => ({
        nguon: s.source,
        chuc_danh: s.title,
        link: s.url,
        noi_lam: s.location ?? null,
        ngay_dang: s.postedAt ?? null,
      })),
    }));
  const posts = buildFbPosts()
    .filter((p) => isOpen(p))
    .slice(0, 20)
    .map((p) => ({
      key: p.signal.id,
      group: p.signal.company,
      nguoi_dang: p.signal.author ?? null,
      noi_dung: p.signal.snippet ?? p.signal.title,
      link: p.signal.url,
      diem: p.score,
      tu_khoa: p.matched,
    }));
  writeFileSync(
    resolve(config.dataDir, 'lead-hom-nay.json'),
    JSON.stringify({ tao_luc: new Date().toISOString(), lead_nong: leads, bai_facebook: posts }, null, 1),
  );
  return { leads: leads.length, posts: posts.length };
}
