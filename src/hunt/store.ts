import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pool, q } from '../db.ts';
import { config } from './config.ts';
import type { Signal, SourceId, SourceStatus } from './types.ts';

// Tín hiệu, đèn nguồn và quyết định nằm trong Postgres chung với cổng Zalo. Cả năm
// chỉ vài nghìn dòng, nên giữ luôn một bản trong RAM: phần chấm điểm (score.ts) đọc
// đồng bộ từ đây, còn mọi lần ghi đi thẳng xuống DB trước khi sửa bản trong RAM.

export interface Decision {
  status: 'done' | 'skip';
  at: string;
}

interface StatusFile {
  sources: Partial<Record<SourceId, SourceStatus>>;
  lastScanDay?: string; // YYYY-MM-DD theo giờ máy
  lastScanAt?: string;
  lastFbDay?: string;
}

const STATUS_KEY = 'hunt_status';
const KEEP_DAYS = 90;

let signals: Signal[] = [];
let status: StatusFile = { sources: {} };
let decisions: Record<string, Decision> = {};

export const signalId = (source: SourceId, url: string) =>
  `${source}:${createHash('sha1').update(url).digest('hex').slice(0, 16)}`;

async function saveStatus(): Promise<void> {
  await pool.query(
    `INSERT INTO app_state (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [STATUS_KEY, JSON.stringify(status)],
  );
}

async function insertSignals(list: Signal[]): Promise<void> {
  // Một câu cho cả mẻ: một lần quét có thể ra vài trăm tin.
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200);
    await pool.query(
      `INSERT INTO hunt_signals (id, source, found_at, data)
       SELECT x->>'id', x->>'source', (x->>'foundAt')::timestamptz, x FROM jsonb_array_elements($1::jsonb) x
       ON CONFLICT (id) DO NOTHING`,
      [JSON.stringify(chunk)],
    );
  }
}

/**
 * Nạp từ DB lúc khởi động. Lần đầu (DB còn trống) thì nhập dữ liệu của app Săn khách
 * cũ nếu còn file JSON ở data/san-khach-cu/, để không mất các tín hiệu và quyết định
 * đã có.
 */
export async function initHuntStore(): Promise<void> {
  const [row] = await q<{ n: number }>('SELECT count(*) AS n FROM hunt_signals');
  if (!row?.n) await importLegacy();

  await pool.query(`DELETE FROM hunt_signals WHERE found_at < now() - interval '${KEEP_DAYS} days'`);
  const rows = await q<{ data: Signal }>('SELECT data FROM hunt_signals ORDER BY found_at');
  signals = rows.map((r) => r.data);
  const dec = await q<{ key: string; status: Decision['status']; at: string }>(
    'SELECT key, status, at FROM hunt_decisions',
  );
  decisions = Object.fromEntries(dec.map((d) => [d.key, { status: d.status, at: d.at }]));
  const st = await q<{ value: string }>('SELECT value FROM app_state WHERE key = $1', [STATUS_KEY]);
  status = st[0] ? (JSON.parse(st[0].value) as StatusFile) : { sources: {} };
  console.log(`[săn khách] ${signals.length} tín hiệu, ${dec.length} quyết định`);
}

async function importLegacy(): Promise<void> {
  const dir = resolve(config.dataDir, 'san-khach-cu');
  const read = <T>(name: string): T | null => {
    try {
      return JSON.parse(readFileSync(resolve(dir, name), 'utf8')) as T;
    } catch {
      return null;
    }
  };
  const oldSignals = read<Signal[]>('signals.json');
  if (!oldSignals?.length) return;
  await insertSignals(oldSignals);
  for (const [key, d] of Object.entries(read<Record<string, Decision>>('decisions.json') ?? {})) {
    await pool.query(
      'INSERT INTO hunt_decisions (key, status, at) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING',
      [key, d.status, d.at],
    );
  }
  const oldStatus = read<StatusFile>('status.json');
  if (oldStatus) {
    status = oldStatus;
    await saveStatus();
  }
  console.log(`[săn khách] đã nhập ${oldSignals.length} tín hiệu từ app Săn khách cũ`);
}

// Thêm tín hiệu mới, giữ nguyên foundAt của tín hiệu đã thấy. Trả về số tín hiệu MỚI.
export async function addSignals(source: SourceId, found: Omit<Signal, 'id' | 'foundAt'>[]): Promise<number> {
  const known = new Set(signals.map((s) => s.id));
  const now = new Date().toISOString();
  const fresh: Signal[] = [];
  for (const f of found) {
    const id = signalId(source, f.url);
    if (known.has(id)) continue;
    known.add(id);
    fresh.push({ ...f, id, foundAt: now });
  }
  await insertSignals(fresh);
  signals.push(...fresh);
  // Dọn tín hiệu quá cũ để bảng không phình mãi.
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  if (signals.some((s) => Date.parse(s.foundAt) < cutoff)) {
    await pool.query(`DELETE FROM hunt_signals WHERE found_at < now() - interval '${KEEP_DAYS} days'`);
    signals = signals.filter((s) => Date.parse(s.foundAt) >= cutoff);
  }
  return fresh.length;
}

export const getSignals = (): readonly Signal[] => signals;

export async function setSourceStatus(source: SourceId, s: SourceStatus): Promise<void> {
  status.sources[source] = s;
  await saveStatus();
}

export const getStatus = (): Readonly<StatusFile> => status;

export async function markScan(kind: 'jobs' | 'fb', day: string): Promise<void> {
  if (kind === 'jobs') {
    status.lastScanDay = day;
    status.lastScanAt = new Date().toISOString();
  } else {
    status.lastFbDay = day;
  }
  await saveStatus();
}

export const getDecisions = (): Readonly<Record<string, Decision>> => decisions;

export async function decide(key: string, s: Decision['status'] | null): Promise<void> {
  if (s === null) {
    await pool.query('DELETE FROM hunt_decisions WHERE key = $1', [key]);
    delete decisions[key];
  } else {
    const at = new Date().toISOString();
    await pool.query(
      `INSERT INTO hunt_decisions (key, status, at) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET status = EXCLUDED.status, at = EXCLUDED.at`,
      [key, s, at],
    );
    decisions[key] = { status: s, at };
  }
}
