import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from './config.ts';
import { getDecisions, getSignals, type Decision } from './store.ts';
import { clip, hasWord, norm } from './text.ts';
import type { Signal } from './types.ts';

export interface Target {
  ten: string;
  ten_khac?: string[];
  /** doi-tac = bên có quảng cáo trong nhà (màn hình tòa nhà, retail media, điểm đặt tự bán quảng cáo) — hợp tác, không bán. */
  loai: 'brand' | 'agency' | 'doi-tac';
  nganh?: string;
  khach_cu?: boolean;
}

interface Keywords {
  tim_kiem: string[];
  chuc_danh: { chu: string; diem: number }[];
  nganh: string[];
  agency: string[];
  loai_tru: string[];
  facebook: { chu: string; diem: number }[];
}

export interface Lead {
  key: string;
  name: string;
  type: 'brand' | 'agency' | 'chưa rõ';
  vertical?: string;
  existingCustomer: boolean;
  watched: boolean;
  score: number;
  reasons: string[];
  signals: Signal[];
  lastSignalAt: string;
  decision?: Decision;
  newSinceDecision: boolean;
}

export interface FbPost {
  signal: Signal;
  score: number;
  matched: string[];
  decision?: Decision;
}

// Đọc lại mỗi lần chấm để anh sửa file cấu hình là có hiệu lực ngay, khỏi khởi động lại.
// Hỏng JSON thì báo lỗi rõ ràng lên trang thay vì lặng lẽ chấm sai.
function readJson<T>(name: string): T {
  const path = resolve(config.configDir, name);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch (err) {
    throw new Error(`File config/${name} bị lỗi cú pháp: ${(err as Error).message}`);
  }
}

export function loadKeywords(): Keywords {
  return readJson<Keywords>('tu-khoa.json');
}

export function loadTargets(): { targets: Target[]; ignore: string[] } {
  const raw = readJson<{ cong_ty: Target[]; bo_qua?: string[] }>('muc-tieu.json');
  return { targets: raw.cong_ty ?? [], ignore: raw.bo_qua ?? [] };
}

function matchTarget(company: string, targets: Target[]): Target | undefined {
  const c = norm(company);
  return targets.find((t) => [t.ten, ...(t.ten_khac ?? [])].some((n) => hasWord(c, n)));
}

const ageDays = (iso: string | undefined) =>
  iso ? (Date.now() - Date.parse(iso)) / 86_400_000 : Number.POSITIVE_INFINITY;

function roleScore(title: string, kw: Keywords): { score: number; word?: string } {
  const t = norm(title);
  let best: { score: number; word?: string } = { score: 0 };
  for (const r of kw.chuc_danh) {
    if (r.diem > best.score && hasWord(t, r.chu)) best = { score: r.diem, word: r.chu };
  }
  return best;
}

export function buildLeads(): Lead[] {
  const kw = loadKeywords();
  const { targets, ignore } = loadTargets();
  const decisions = getDecisions();
  const groups = new Map<string, { target?: Target; name: string; signals: Signal[] }>();

  for (const s of getSignals()) {
    if (s.kind !== 'job') continue;
    if (ageDays(s.postedAt ?? s.foundAt) > config.maxAgeDays) continue;
    const c = norm(s.company);
    if (!c) continue;
    if (ignore.some((n) => hasWord(c, n))) continue;
    if (kw.loai_tru.some((n) => hasWord(c, n))) continue;
    const target = matchTarget(s.company, targets);
    // Gộp theo mục tiêu nếu khớp, để "DHG Pharma" và "Công ty CP Dược Hậu Giang" là một.
    const key = target ? `t:${norm(target.ten)}` : `c:${c}`;
    const g = groups.get(key) ?? { target, name: target?.ten ?? s.company, signals: [] };
    g.signals.push(s);
    groups.set(key, g);
  }

  const leads: Lead[] = [];
  for (const [key, g] of groups) {
    const reasons: string[] = [];
    const roles = g.signals.map((s) => ({ s, ...roleScore(s.title, kw) })).filter((r) => r.score > 0);
    // Tin tuyển dụng không dính chức danh nào mình quan tâm thì không phải tín hiệu.
    if (roles.length === 0) continue;
    roles.sort((a, b) => b.score - a.score);
    const top = roles[0]!;
    let score = top.score;
    reasons.push(`Đang tuyển "${clip(top.s.title, 60)}"`);

    const extra = new Set(roles.map((r) => norm(r.s.title))).size - 1;
    if (extra > 0) {
      score += Math.min(20, extra * 10);
      reasons.push(`Thêm ${extra} vị trí marketing/activation khác`);
    }

    const textAll = norm(g.signals.map((s) => `${s.company} ${s.title} ${s.snippet ?? ''}`).join(' '));
    let type: Lead['type'] = g.target?.loai === 'doi-tac' ? 'agency' : g.target?.loai ?? 'chưa rõ';
    let vertical = g.target?.nganh;
    if (g.target) {
      score += 30;
      reasons.push('Nằm trong danh sách mục tiêu');
    } else {
      const nameN = norm(g.name);
      const agencyWord = kw.agency.find((a) => hasWord(nameN, a));
      const industryWord = kw.nganh.find((n) => hasWord(textAll, n));
      if (agencyWord) {
        type = 'agency';
        score += 20;
        reasons.push(`Có vẻ là agency ("${agencyWord}" trong tên)`);
      } else if (industryWord) {
        type = 'brand';
        vertical = industryWord;
        score += 20;
        reasons.push(`Đúng ngành ("${industryWord}")`);
      }
    }
    if (g.target?.khach_cu) {
      score += 10;
      reasons.push('KHÁCH CŨ: cơ hội bán lại');
    }

    const newest = g.signals.reduce((a, s) => {
      const t = s.postedAt ?? s.foundAt;
      return t > a ? t : a;
    }, '');
    if (ageDays(newest) <= 7) {
      score += 10;
      reasons.push('Tin mới trong 7 ngày');
    }

    const decision = decisions[key];
    const newestFound = g.signals.reduce((a, s) => (s.foundAt > a ? s.foundAt : a), '');
    leads.push({
      key,
      name: g.name,
      type,
      vertical,
      existingCustomer: !!g.target?.khach_cu,
      watched: !!g.target,
      score: Math.min(100, score),
      reasons,
      signals: g.signals.sort((a, b) => (b.postedAt ?? b.foundAt).localeCompare(a.postedAt ?? a.foundAt)),
      lastSignalAt: newest,
      decision,
      // Đã xử lý rồi mà sau đó lại có tin tuyển mới: đưa lại lên trang.
      newSinceDecision: !!decision && newestFound > decision.at,
    });
  }
  return leads.sort((a, b) => b.score - a.score || b.lastSignalAt.localeCompare(a.lastSignalAt));
}

export function buildFbPosts(): FbPost[] {
  const kw = loadKeywords();
  const decisions = getDecisions();
  const out: FbPost[] = [];
  for (const s of getSignals()) {
    if (s.kind !== 'post') continue;
    if (ageDays(s.foundAt) > 14) continue;
    const t = norm(`${s.title} ${s.snippet ?? ''}`);
    const matched = kw.facebook.filter((k) => hasWord(t, k.chu));
    const score = Math.min(100, matched.reduce((a, k) => a + k.diem, 0));
    if (score < 20) continue;
    out.push({ signal: s, score, matched: matched.map((m) => m.chu), decision: decisions[s.id] });
  }
  return out.sort((a, b) => b.score - a.score || b.signal.foundAt.localeCompare(a.signal.foundAt));
}

// Những gì cần làm hôm nay: lead nóng chưa xử lý, hoặc đã xử lý nhưng có tín hiệu mới.
export const isOpen = (l: { decision?: Decision; newSinceDecision?: boolean }) =>
  !l.decision || !!l.newSinceDecision;
