import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { z } from 'zod';
import { aiEnabled, ask } from './ai.ts';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';
import { syncStageByPhone, syncStageFromChat } from './funnel.ts';
import { createEvent, googleStatus, sendMail } from './google.ts';
import { listAccounts } from './manager.ts';
import { remember, type EventIn, type RememberIn } from './memory.ts';

/**
 * Ghi âm & xử lý sau cuộc gọi trên Mac (Zalo, WhatsApp, Meet, Lark…):
 *   1. App Mac (Trợ lý.app) thu 2 kênh riêng bằng AVAudioEngine (mic = Trí) +
 *      ScreenCaptureKit (loa hệ thống = Khách), lưu vào data/calls/ rồi gọi /api/calls/ingest.
 *   2. Gỡ băng local bằng whisper-cpp (miễn phí, không đẩy audio khách ra ngoài) theo từng kênh,
 *      ghép lại theo mốc thời gian → hội thoại có sẵn nhãn Trí / Khách.
 *   3. Claude (claude -p / API) đọc transcript + ngữ cảnh Bộ nhớ chung & hội thoại Zalo gần đây:
 *      - Tự chạy nội bộ: ghi tóm tắt cuộc gọi (kind=goi), tạo việc có hạn (kind=viec) vào Bộ nhớ chung,
 *        cập nhật bước phễu bán hàng.
 *      - Tách các hành động gửi ra ngoài (nhắn Zalo, gửi Gmail, đặt lịch Calendar mời khách) thành
 *        thẻ chờ Trí bấm ✅ Chạy 1 chạm.
 */

const TZ = 'Asia/Ho_Chi_Minh';

export function callsDir(): string {
  const dir = join(config.dataDir, 'calls');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function modelsDir(): string {
  const dir = join(config.dataDir, 'models');
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function findWhisperBin(): string | null {
  const candidates = [
    config.whisperBin,
    join(config.dataDir, 'bin', 'whisper-cli'),
    join(homedir(), 'zalo-ca-nhan', 'data', 'bin', 'whisper-cli'),
    join(homedir(), 'zalo-ca-nhan', 'bin', 'whisper-cli'),
    join(config.dataDir, '..', 'bin', 'whisper-cli'),
    '/opt/homebrew/bin/whisper-cli',
    '/usr/local/bin/whisper-cli',
    '/opt/homebrew/bin/whisper-cpp',
    '/usr/local/bin/whisper-cpp',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

export function findWhisperModel(): string | null {
  if (config.whisperModel && existsSync(config.whisperModel)) return config.whisperModel;
  const dirs = [
    join(config.dataDir, 'models'),
    join(homedir(), 'zalo-ca-nhan', 'data', 'models'),
    resolve(process.cwd(), 'data', 'models'),
  ];
  const preferred = ['ggml-large-v3-turbo-q5_0.bin', 'ggml-large-v3-turbo.bin', 'ggml-medium.bin', 'ggml-small.bin'];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of preferred) {
      const p = join(dir, name);
      if (existsSync(p)) return p;
    }
    const any = readdirSync(dir).find((f) => f.endsWith('.bin'));
    if (any) return join(dir, any);
  }
  return null;
}

export function findFfmpegBin(): string | null {
  const candidates = [config.ffmpegBin, '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

export async function callsHealth() {
  const whisperBin = findWhisperBin();
  const whisperModel = findWhisperModel();
  const ffmpegBin = findFfmpegBin();
  const pendingRow = await q1<{ c: number }>(`SELECT count(*)::int AS c FROM call_actions WHERE status = 'pending'`);
  const busyRow = await q1<{ c: number }>(`SELECT count(*)::int AS c FROM call_records WHERE status IN ('transcribing', 'analyzing')`);
  return {
    ready: Boolean(whisperBin && whisperModel && ffmpegBin),
    whisperBin: whisperBin ?? '',
    whisperModel: whisperModel ? basename(whisperModel) : '',
    ffmpeg: Boolean(ffmpegBin),
    ai: aiEnabled(),
    googleConnected: googleStatus().connected,
    pendingActions: pendingRow?.c ?? 0,
    processing: busyRow?.c ?? 0,
  };
}

// ── Kiểu dữ liệu DB ──────────────────────────────────────────────────────────

export type CallActionRow = {
  id: number;
  call_id: number;
  kind: 'zalo' | 'email' | 'calendar' | 'task';
  title: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'done' | 'skipped' | 'error';
  result: string;
  executed_at: string | null;
  created_at: string;
};

export type CallRecordRow = {
  id: number;
  title: string;
  customer_name: string;
  customer_org: string;
  customer_phone: string;
  customer_email: string;
  zalo_account_id: number | null;
  zalo_thread_id: string;
  channel: string;
  status: 'transcribing' | 'analyzing' | 'ready' | 'error';
  error: string;
  duration_sec: number;
  audio_file: string;
  transcript: string;
  summary: string;
  notes_json: Record<string, unknown> | null;
  memory_saved: boolean;
  created_at: string;
  updated_at: string;
};

export type CallDetail = CallRecordRow & { actions: CallActionRow[] };

export async function listCalls(limit = 40): Promise<Array<CallRecordRow & { pending_actions: number; total_actions: number }>> {
  return q(
    `SELECT c.*,
       COALESCE((SELECT count(*)::int FROM call_actions a WHERE a.call_id = c.id AND a.status = 'pending'), 0) AS pending_actions,
       COALESCE((SELECT count(*)::int FROM call_actions a WHERE a.call_id = c.id), 0) AS total_actions
     FROM call_records c
     ORDER BY c.created_at DESC
     LIMIT $1`,
    [Math.max(1, Math.min(limit, 100))],
  );
}

export async function getCall(id: number): Promise<CallDetail | null> {
  const row = await q1<CallRecordRow>('SELECT * FROM call_records WHERE id = $1', [id]);
  if (!row) return null;
  const actions = await q<CallActionRow>('SELECT * FROM call_actions WHERE call_id = $1 ORDER BY id ASC', [id]);
  return { ...row, actions };
}

export async function deleteCall(id: number): Promise<boolean> {
  const row = await q1<{ audio_file: string }>('DELETE FROM call_records WHERE id = $1 RETURNING audio_file', [id]);
  if (!row) return false;
  if (row.audio_file && existsSync(row.audio_file)) {
    try {
      unlinkSync(row.audio_file);
    } catch {
      // bỏ qua nếu file đã dọn
    }
  }
  return true;
}

// ── Chạy tiến trình con (ffmpeg / whisper-cli) ───────────────────────────────

function spawnRun(bin: string, args: string[], timeoutMs = 10 * 60_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((ok, fail) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      p.kill('SIGTERM');
      fail(new Error(`${basename(bin)} chạy quá lâu (${Math.round(timeoutMs / 1000)}s)`));
    }, timeoutMs);
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('error', (err) => {
      clearTimeout(timer);
      fail(new Error(`không chạy được ${bin}: ${err.message}`));
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) ok({ stdout, stderr });
      else fail(new Error(`${basename(bin)} thoát mã ${code}: ${(stderr || stdout).trim().slice(-400)}`));
    });
  });
}

function isAllowedAudioPath(p: string): boolean {
  const abs = resolve(p);
  const allowedRoots = [
    callsDir(),
    join(homedir(), 'zalo-ca-nhan', 'data', 'calls'),
    '/tmp',
    '/private/tmp',
  ].map((r) => resolve(r));
  return allowedRoots.some((root) => abs === root || abs.startsWith(root + '/'));
}

async function toWav16k(ffmpeg: string, src: string, dst: string): Promise<number> {
  await spawnRun(ffmpeg, ['-y', '-i', src, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', dst], 180_000);
  const sz = statSync(dst).size;
  return Math.max(0, Math.round((sz - 44) / 32000));
}

async function mixPlayableM4a(ffmpeg: string, inputs: string[], dst: string): Promise<void> {
  const valid = inputs.filter((p) => p && existsSync(p) && statSync(p).size > 2000);
  if (valid.length === 0) return;
  if (valid.length === 1) {
    await spawnRun(ffmpeg, ['-y', '-i', valid[0]!, '-vn', '-c:a', 'aac', '-b:a', '96k', dst], 180_000);
    return;
  }
  await spawnRun(
    ffmpeg,
    [
      '-y',
      '-i', valid[0]!,
      '-i', valid[1]!,
      '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95[out]',
      '-map', '[out]',
      '-c:a', 'aac',
      '-b:a', '96k',
      dst,
    ],
    180_000,
  );
}

/** Kiểm tra file WAV 16kHz PCM16 có thực sự có tiếng không (tránh chạy Whisper trên track im lặng). */
function wavHasSignal(wavPath: string): boolean {
  if (!existsSync(wavPath)) return false;
  const st = statSync(wavPath);
  if (st.size < 8000) return false; // < 0.25s
  const buf = readFileSync(wavPath);
  let sumSq = 0;
  let samples = 0;
  // Lấy mẫu bước 16 để kiểm tra nhanh
  for (let i = 44; i + 1 < buf.length; i += 32) {
    const s = buf.readInt16LE(i) / 32768;
    sumSq += s * s;
    samples++;
  }
  if (!samples) return false;
  const rms = Math.sqrt(sumSq / samples);
  return rms > 0.0025;
}

type Segment = { startMs: number; endMs: number; speaker: string; text: string };

const HALLUCINATION_RE = /^(\s*|\[.*\]|\(.*\)|\.+|,+|\?+|!+|cảm ơn đã xem.*|hẹn gặp lại.*|subscribe.*|thank you for watching.*|subtitles by.*)$/i;

async function transcribeTrack(whisperBin: string, model: string, wavPath: string, speaker: string): Promise<Segment[]> {
  if (!wavHasSignal(wavPath)) return [];
  const outPrefix = wavPath.replace(/\.wav$/i, '');
  const jsonPath = `${outPrefix}.json`;
  const prompt = 'Cuộc gọi trao đổi công việc bán hàng TryOh, máy phát mẫu sampling, photobooth, thu data sự kiện, báo giá, proposal, Zalo, email, lịch hẹn, hợp đồng, ActivOS.';
  await spawnRun(
    whisperBin,
    [
      '-m', model,
      '-l', 'vi',
      '-t', '4',
      '--no-prints',
      '-oj',
      '-of', outPrefix,
      '--prompt', prompt,
      '-f', wavPath,
    ],
    10 * 60_000,
  );
  if (!existsSync(jsonPath)) return [];
  const parsed = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
    transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
  };
  const segs: Segment[] = [];
  for (const item of parsed.transcription ?? []) {
    const text = (item.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text || HALLUCINATION_RE.test(text)) continue;
    const startMs = item.offsets?.from ?? 0;
    const endMs = item.offsets?.to ?? startMs;
    segs.push({ startMs, endMs, speaker, text });
  }
  try {
    unlinkSync(jsonPath);
  } catch {
    // bỏ qua
  }
  return segs;
}

function fmtMmSs(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function mergeSegments(segs: Segment[]): string {
  if (!segs.length) return '';
  const sorted = [...segs].sort((a, b) => a.startMs - b.startMs);
  const merged: Segment[] = [];
  for (const s of sorted) {
    const prev = merged.at(-1);
    if (prev && prev.speaker === s.speaker && s.startMs - prev.endMs <= 3500) {
      prev.text = `${prev.text} ${s.text}`.replace(/\s+/g, ' ').trim();
      prev.endMs = Math.max(prev.endMs, s.endMs);
    } else {
      merged.push({ ...s });
    }
  }
  return merged.map((s) => `[${fmtMmSs(s.startMs)}] ${s.speaker}: ${s.text}`).join('\n');
}

// ── AI phân tích sau cuộc gọi ────────────────────────────────────────────────

const ExternalActionSchema = z.object({
  kind: z.enum(['zalo', 'email', 'calendar']).describe(
    'Loại lệnh gửi ra ngoài: zalo = nhắn Zalo cho khách; email = gửi email Gmail cho khách; calendar = đặt lịch hẹn Google Calendar có thể mời khách + link Meet.',
  ),
  title: z.string().describe('Mô tả ngắn 1 dòng việc lệnh này sẽ làm, vd: "Nhắn Zalo gửi báo giá cho chị Trúc".'),
  zaloAccountId: z.number().int().nullable().describe('accountId Zalo nếu khớp với hội thoại có sẵn, null nếu không rõ.'),
  zaloThreadId: z.string().describe('threadId Zalo của khách nếu khớp danh sách hội thoại gần đây. Rỗng nếu chưa rõ.'),
  zaloThreadName: z.string().describe('Tên khách/hội thoại Zalo.'),
  zaloPhone: z.string().describe('SĐT khách nếu có. Rỗng nếu không có.'),
  zaloText: z.string().describe('Nội dung tin nhắn Zalo viết sẵn theo giọng tự nhiên của Trí (ngắn, lịch sự, không markdown). Rỗng nếu không phải kind=zalo.'),
  emailTo: z.string().describe('Địa chỉ email người nhận nếu có. Rỗng nếu không rõ hoặc không phải kind=email.'),
  emailCc: z.string().describe('Email CC nếu có, cách nhau dấu phẩy. Rỗng nếu không có.'),
  emailSubject: z.string().describe('Tiêu đề email. Rỗng nếu không phải kind=email.'),
  emailBody: z.string().describe('Nội dung email viết sẵn, rõ ràng, chuyên nghiệp. Rỗng nếu không phải kind=email.'),
  calTitle: z.string().describe('Tiêu đề lịch hẹn. Rỗng nếu không phải kind=calendar.'),
  calDate: z.string().describe('YYYY-MM-DD ngày hẹn. Rỗng nếu không phải kind=calendar.'),
  calTime: z.string().describe('HH:MM giờ hẹn (24h). Rỗng nếu không rõ giờ.'),
  calMinutes: z.number().int().describe('Thời lượng phút (vd 30 hoặc 60). 0 nếu không phải kind=calendar.'),
  calLocation: z.string().describe('Địa điểm nếu gặp trực tiếp. Rỗng nếu online hoặc chưa rõ.'),
  calDescription: z.string().describe('Ghi chú nội dung buổi hẹn.'),
  calAttendees: z.array(z.string()).describe('Danh sách email khách mời nếu có.'),
  calMeet: z.boolean().describe('true nếu hẹn online cần tạo link Google Meet.'),
});

const CallAnalysisSchema = z.object({
  title: z.string().describe('Tiêu đề ngắn gọn cuộc gọi, vd: "Gọi anh A · Công ty ABC — trao đổi báo giá".'),
  customer: z.object({
    name: z.string().describe('Tên khách hàng (khớp đúng tên trong danh sách đã biết nếu là người cũ). Rỗng nếu không rõ.'),
    org: z.string().describe('Công ty / brand / agency của khách. Rỗng nếu không rõ.'),
    title: z.string().describe('Chức danh nếu có nhắc. Rỗng nếu không.'),
    phone: z.string().describe('SĐT nếu có nói trong cuộc gọi hoặc khớp danh sách. Rỗng nếu không.'),
    email: z.string().describe('Email nếu có nói trong cuộc gọi hoặc khớp danh sách. Rỗng nếu không.'),
    relation: z.enum(['', 'khach', 'lead', 'doi_tac', 'noi_bo', 'ban', 'khac']),
    zaloAccountId: z.number().int().nullable().describe('accountId Zalo nếu khớp danh sách hội thoại gần đây.'),
    zaloThreadId: z.string().describe('threadId Zalo nếu khớp danh sách hội thoại gần đây. Rỗng nếu không khớp.'),
    note: z.string().describe('Điểm đáng nhớ lâu dài về khách (cách xưng hô, ưu tiên, quyết định). Rỗng nếu không có.'),
  }),
  summary: z.string().describe('Tóm tắt cuộc gọi 2-4 câu súc tích: nói với ai, vấn đề/nhu cầu gì, kết quả & bước tiếp theo.'),
  keyPoints: z.array(z.string()).describe('Các ý chính rút từ cuộc gọi: nhu cầu, ngân sách, timeline, điểm băn khoăn (objections).'),
  commitments: z.array(
    z.object({
      who: z.enum(['minh', 'khach']),
      what: z.string(),
      due: z.string().describe('YYYY-MM-DD hoặc mốc thời gian ngắn. Rỗng nếu không có.'),
    }),
  ),
  stage: z.enum(['khong_ban_hang', 'tiep_can', 'lam_quen', 'hoi_van_de', 'build_trust', 'nhan_bai_toan', 'giai', 'chot']),
  stageWhy: z.string().describe('Một câu giải thích bước phễu hiện tại dựa trên cuộc gọi.'),
  tasks: z.array(
    z.object({
      title: z.string().describe('Việc nội bộ Trí cần làm sau cuộc gọi (vd: làm báo giá, chuẩn bị proposal, check máy trống).'),
      due: z.string().describe('YYYY-MM-DD nếu có hạn cụ thể. Rỗng nếu không.'),
      body: z.string().describe('Chi tiết cần nhớ khi làm việc này.'),
    }),
  ),
  externalActions: z.array(ExternalActionSchema).describe(
    'Các lệnh GỬI RA NGOÀI sẵn sàng chạy khi Trí bấm duyệt: nhắn Zalo follow-up / gửi thông tin đã hứa, gửi email đã hứa, hoặc đặt lịch Calendar nếu 2 bên đã hẹn ngày giờ cụ thể. Chỉ tạo lệnh thực sự hợp lý theo cuộc gọi, không bịa.',
  ),
});

type CallAnalysis = z.infer<typeof CallAnalysisSchema>;

async function loadCallContext(hint?: { customerHint?: string; accountId?: number; threadId?: string }): Promise<string> {
  const [people, orgs, recentThreads, aiCtx] = await Promise.all([
    q<{ name: string; org: string | null; title: string; phone: string; email: string }>(
      `SELECT p.name, o.name AS org, p.title, p.phone, p.email
       FROM mem_people p LEFT JOIN mem_orgs o ON o.id = p.org_id
       ORDER BY p.updated_at DESC LIMIT 250`,
    ),
    q<{ name: string }>('SELECT name FROM mem_orgs ORDER BY updated_at DESC LIMIT 200'),
    q<{ account_id: number; thread_id: string; name: string; phone: string | null }>(
      `SELECT t.account_id, t.thread_id, t.name, c.phone
       FROM threads t
       LEFT JOIN contacts c ON c.account_id = t.account_id AND c.uid = t.thread_id
       WHERE t.thread_type = 'user'
       ORDER BY t.last_at DESC LIMIT 120`,
    ),
    readFile(config.aiContextFile, 'utf8').catch(() => ''),
  ]);

  const parts: string[] = [];
  if (aiCtx.trim()) parts.push(`# Kiến thức & giọng văn của Trí\n${aiCtx.trim()}`);
  if (hint?.customerHint || hint?.threadId) {
    parts.push(
      `# Gợi ý ngữ cảnh lúc bấm ghi âm\n` +
      [
        hint.customerHint && `- Khách / ghi chú nhanh: ${hint.customerHint}`,
        hint.accountId && `- Zalo accountId đang mở: ${hint.accountId}`,
        hint.threadId && `- Zalo threadId đang mở: ${hint.threadId}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
  parts.push(
    `# Danh bạ Bộ nhớ chung\n` +
    (people
      .map((p) => `- ${p.name}${p.org ? ` · ${p.org}` : ''}${p.title ? ` (${p.title})` : ''}${p.phone ? ` · SĐT ${p.phone}` : ''}${p.email ? ` · ${p.email}` : ''}`)
      .join('\n') || '(chưa có)'),
  );
  parts.push(`# Công ty đã biết\n${orgs.map((o) => `- ${o.name}`).join('\n') || '(chưa có)'}`);
  parts.push(
    `# Hội thoại Zalo 1-1 gần đây (để khớp zaloAccountId + zaloThreadId)\n` +
    (recentThreads.map((t) => `- [acc=${t.account_id}, tid=${t.thread_id}] ${t.name}${t.phone ? ` · ${t.phone}` : ''}`).join('\n') || '(chưa có)'),
  );
  return parts.join('\n\n');
}

const CALL_SYSTEM = `Bạn là trợ lý sale của Trí (TryOh — máy phát mẫu sampling, photobooth, thu data sự kiện tại Việt Nam).
Bạn nhận bản gỡ băng (transcript) một cuộc gọi giữa Trí và khách hàng, cùng danh bạ & hội thoại Zalo gần đây.

Nhiệm vụ của bạn:
1. Tóm tắt chính xác cuộc gọi, bóc tách ý chính (nhu cầu, ngân sách, timeline, điểm băn khoăn) và cam kết của 2 bên.
2. Nhận diện khách hàng: nếu khớp người/công ty đã có trong danh bạ hoặc hội thoại Zalo gần đây, CHÉP ĐÚNG tên + zaloAccountId + zaloThreadId + SĐT/email đã có (không tự bịa số hay email không xuất hiện).
3. Liệt kê các việc nội bộ Trí cần làm (tasks) kèm hạn YYYY-MM-DD tính từ ngày hôm nay nếu cuộc gọi có nhắc ("mai", "thứ 6", "tuần sau"...).
4. Tạo các lệnh gửi ra ngoài (externalActions) ĐÚNG NHỮNG GÌ HỢP LÝ & ĐƯỢC NHẮC/CẦN SAU CUỘC GỌI:
   - zalo: soạn sẵn tin nhắn follow-up ngắn, tự nhiên kiểu người thật trên Zalo (không markdown, không bullet dày đặc) nếu nên cảm ơn / chốt lại ý / gửi thông tin qua Zalo.
   - email: soạn sẵn email nếu Trí hứa gửi báo giá / profile / thông tin qua email.
   - calendar: tạo lịch hẹn nếu 2 bên đã hẹn ngày/giờ gặp, gọi lại hoặc demo cụ thể.
5. Không bịa giá, chính sách, con số không có trong transcript hoặc phần kiến thức. Nếu transcript quá ngắn hoặc không rõ, tóm tắt trung thực và không bịa lệnh.`;

export async function analyzeAndSaveCall(
  callId: number,
  transcript: string,
  hint?: { customerHint?: string; accountId?: number; threadId?: string },
): Promise<CallDetail> {
  const clean = transcript.trim();
  if (!clean) {
    await pool.query(
      `UPDATE call_records SET status = 'error', error = $2, updated_at = now() WHERE id = $1`,
      [callId, 'Không nghe thấy lời nói rõ trong file ghi âm.'],
    );
    return (await getCall(callId))!;
  }

  await pool.query(
    `UPDATE call_records SET status = 'analyzing', transcript = $2, error = '', updated_at = now() WHERE id = $1`,
    [callId, clean],
  );

  if (!aiEnabled()) {
    await pool.query(
      `UPDATE call_records SET status = 'ready', title = CASE WHEN title = '' THEN 'Cuộc gọi mới' ELSE title END,
         summary = 'Đã gỡ băng xong (AI đang tắt nên chưa tóm tắt tự động).', updated_at = now() WHERE id = $1`,
      [callId],
    );
    return (await getCall(callId))!;
  }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const weekday = new Date().toLocaleDateString('vi-VN', { weekday: 'long', timeZone: TZ });
  const ctx = await loadCallContext(hint);

  const analysis: CallAnalysis = await ask(
    CallAnalysisSchema,
    `Hôm nay: ${weekday}, ${today}.\n\n${ctx}\n\n# Bản gỡ băng cuộc gọi\n<transcript>\n${clean.slice(0, 32000)}\n</transcript>`,
    'medium',
    { system: CALL_SYSTEM, usage: { purpose: 'cuoc_goi' } },
  );

  // ── 1. Tự chạy nội bộ: lưu Bộ nhớ chung (người, công ty, lần gọi, việc có hạn) ──
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  const cust = analysis.customer;
  const events: EventIn[] = [];

  const bodyLines = [
    analysis.summary,
    analysis.keyPoints.length ? `\nÝ chính:\n${analysis.keyPoints.map((k) => `- ${k}`).join('\n')}` : '',
    analysis.commitments.length
      ? `\nCam kết:\n${analysis.commitments.map((c) => `- ${c.who === 'minh' ? 'Mình' : 'Khách'}: ${c.what}${c.due ? ` (${c.due})` : ''}`).join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  events.push({
    ...(cust.name ? { person: cust.name } : {}),
    ...(cust.org ? { org: cust.org } : {}),
    kind: 'goi',
    title: analysis.title || `Gọi ${cust.name || 'khách'}`,
    body: bodyLines,
    key: `call:${callId}:goi`,
  });

  analysis.tasks.forEach((t, idx) => {
    if (!t.title.trim()) return;
    events.push({
      ...(cust.name ? { person: cust.name } : {}),
      ...(cust.org ? { org: cust.org } : {}),
      kind: 'viec',
      title: t.title.trim(),
      body: t.body.trim(),
      status: 'open',
      ...(isDate(t.due) ? { due: t.due } : {}),
      key: `call:${callId}:viec:${idx}`,
    });
  });

  const memIn: RememberIn = {
    orgs: cust.org ? [{ name: cust.org }] : [],
    people: cust.name
      ? [
        {
          name: cust.name,
          ...(cust.org ? { org: cust.org } : {}),
          ...(cust.title ? { title: cust.title } : {}),
          ...(cust.phone ? { phone: cust.phone } : {}),
          ...(cust.email ? { email: cust.email } : {}),
          ...(cust.relation ? { relation: cust.relation } : {}),
          ...(cust.note ? { note: cust.note } : {}),
        },
      ]
      : [],
    events,
  };

  let memorySaved = false;
  let memoryInfo = '';
  try {
    const saved = await remember(memIn);
    memorySaved = true;
    memoryInfo = `Đã ghi Bộ nhớ chung (+${saved.events} ghi nhận/việc${saved.people ? `, ${saved.people} người` : ''}${saved.orgs ? `, ${saved.orgs} công ty` : ''})`;
  } catch (err) {
    memoryInfo = `Chưa ghi được Bộ nhớ chung: ${(err as Error).message}`;
    console.error('[calls] remember lỗi:', err);
  }

  // ── 2. Tự chạy nội bộ: cập nhật bước phễu bán hàng nếu khớp khách ──
  const resolvedTid = cust.zaloThreadId || hint?.threadId || '';
  const resolvedAcc = cust.zaloAccountId ?? hint?.accountId ?? null;
  let funnelUpdated = false;
  if (analysis.stage && analysis.stage !== 'khong_ban_hang') {
    try {
      if (resolvedTid) {
        await syncStageFromChat(resolvedTid, analysis.stage, analysis.stageWhy);
        funnelUpdated = true;
      } else if (cust.phone) {
        await syncStageByPhone(cust.phone, analysis.stage, analysis.stageWhy);
        funnelUpdated = true;
      }
    } catch (err) {
      console.error('[calls] syncStage lỗi:', err);
    }
  }

  // ── 3. Lưu thẻ lệnh gửi ra ngoài chờ Trí bấm ✅ Chạy 1 chạm ──
  await pool.query(`DELETE FROM call_actions WHERE call_id = $1 AND status = 'pending'`, [callId]);

  for (const act of analysis.externalActions) {
    let payload: Record<string, unknown> = {};
    if (act.kind === 'zalo') {
      if (!act.zaloText.trim()) continue;
      payload = {
        accountId: act.zaloAccountId ?? resolvedAcc,
        threadId: act.zaloThreadId || resolvedTid,
        threadName: act.zaloThreadName || cust.name,
        phone: act.zaloPhone || cust.phone,
        text: act.zaloText.trim(),
      };
    } else if (act.kind === 'email') {
      if (!act.emailSubject.trim() && !act.emailBody.trim()) continue;
      payload = {
        to: act.emailTo || cust.email,
        cc: act.emailCc,
        subject: act.emailSubject.trim(),
        body: act.emailBody.trim(),
      };
    } else if (act.kind === 'calendar') {
      if (!act.calTitle.trim() || !isDate(act.calDate)) continue;
      payload = {
        title: act.calTitle.trim(),
        date: act.calDate,
        time: /^\d{2}:\d{2}$/.test(act.calTime) ? act.calTime : '',
        minutes: act.calMinutes > 0 ? act.calMinutes : 60,
        location: act.calLocation,
        description: act.calDescription,
        attendees: act.calAttendees.length ? act.calAttendees : cust.email ? [cust.email] : [],
        meet: act.calMeet,
      };
    }
    await pool.query(
      `INSERT INTO call_actions (call_id, kind, title, payload, status) VALUES ($1, $2, $3, $4, 'pending')`,
      [callId, act.kind, act.title || act.kind, JSON.stringify(payload)],
    );
  }

  await pool.query(
    `UPDATE call_records
     SET title = $2, customer_name = $3, customer_org = $4, customer_phone = $5, customer_email = $6,
         zalo_account_id = $7, zalo_thread_id = $8, status = 'ready', error = '',
         summary = $9, notes_json = $10, memory_saved = $11, updated_at = now()
     WHERE id = $1`,
    [
      callId,
      analysis.title || `Gọi ${cust.name || 'khách'}`,
      cust.name,
      cust.org,
      cust.phone,
      cust.email,
      resolvedAcc,
      resolvedTid,
      analysis.summary,
      JSON.stringify({
        keyPoints: analysis.keyPoints,
        commitments: analysis.commitments,
        stage: analysis.stage,
        stageWhy: analysis.stageWhy,
        tasks: analysis.tasks,
        memoryInfo,
        funnelUpdated,
      }),
      memorySaved,
    ],
  );

  return (await getCall(callId))!;
}

// ── Tiếp nhận bản ghi âm mới & chạy nền ──────────────────────────────────────

export type IngestInput = {
  micPath?: string;
  sysPath?: string;
  audioPath?: string;
  channel?: string;
  customerHint?: string;
  accountId?: number;
  threadId?: string;
  durationSec?: number;
};

export async function ingestCallRecording(input: IngestInput): Promise<CallRecordRow> {
  const paths = [input.micPath, input.sysPath, input.audioPath].filter((p): p is string => Boolean(p?.trim()));
  if (!paths.length) throw new Error('thiếu đường dẫn file ghi âm');
  for (const p of paths) {
    if (!isAllowedAudioPath(p)) throw new Error('đường dẫn audio không hợp lệ');
    if (!existsSync(p)) throw new Error(`không thấy file audio: ${basename(p)}`);
  }

  const row = await q1<CallRecordRow>(
    `INSERT INTO call_records (title, customer_name, zalo_account_id, zalo_thread_id, channel, status, duration_sec)
     VALUES ($1, $2, $3, $4, $5, 'transcribing', $6)
     RETURNING *`,
    [
      input.customerHint ? `Cuộc gọi · ${input.customerHint}` : 'Đang gỡ băng cuộc gọi…',
      input.customerHint ?? '',
      input.accountId ?? null,
      input.threadId ?? '',
      input.channel || 'zalo-mac',
      Math.max(0, Math.round(input.durationSec ?? 0)),
    ],
  );
  if (!row) throw new Error('không tạo được bản ghi cuộc gọi');

  // Chạy nền để app Mac / trình duyệt nhận phản hồi ngay lập tức.
  void processAudioJob(row.id, input).catch((err) => {
    console.error(`[calls #${row.id}] lỗi xử lý:`, err);
  });

  return row;
}

/** Upload file audio trực tiếp từ giao diện web (data URL / base64). */
export async function ingestUploadedAudio(opts: {
  name: string;
  dataBase64: string;
  customerHint?: string;
  accountId?: number;
  threadId?: string;
}): Promise<CallRecordRow> {
  const ext = (opts.name.match(/\.[a-z0-9]{1,6}$/i)?.[0] || '.m4a').toLowerCase();
  const safeName = `upload-${Date.now()}${ext}`;
  const dest = join(callsDir(), safeName);
  const raw = opts.dataBase64.includes(',') ? opts.dataBase64.split(',')[1]! : opts.dataBase64;
  writeFileSync(dest, Buffer.from(raw, 'base64'));
  return ingestCallRecording({
    audioPath: dest,
    channel: 'upload',
    customerHint: opts.customerHint,
    accountId: opts.accountId,
    threadId: opts.threadId,
  });
}

/** Tạo cuộc gọi từ transcript gõ/dán tay (dùng để test hoặc khi đã có chữ). */
export async function ingestCallTranscript(opts: {
  transcript: string;
  customerHint?: string;
  accountId?: number;
  threadId?: string;
}): Promise<CallDetail> {
  const row = await q1<CallRecordRow>(
    `INSERT INTO call_records (title, customer_name, zalo_account_id, zalo_thread_id, channel, status, transcript)
     VALUES ($1, $2, $3, $4, 'text', 'analyzing', $5)
     RETURNING *`,
    [
      opts.customerHint ? `Cuộc gọi · ${opts.customerHint}` : 'Đang phân tích…',
      opts.customerHint ?? '',
      opts.accountId ?? null,
      opts.threadId ?? '',
      opts.transcript.trim(),
    ],
  );
  if (!row) throw new Error('không tạo được bản ghi');
  return analyzeAndSaveCall(row.id, opts.transcript, {
    customerHint: opts.customerHint,
    accountId: opts.accountId,
    threadId: opts.threadId,
  });
}

async function processAudioJob(callId: number, input: IngestInput): Promise<void> {
  const tmpFiles: string[] = [];
  try {
    const ffmpeg = findFfmpegBin();
    const whisperBin = findWhisperBin();
    const whisperModel = findWhisperModel();
    if (!ffmpeg) throw new Error('Chưa có ffmpeg (/opt/homebrew/bin/ffmpeg).');
    if (!whisperBin) throw new Error('Chưa cài whisper-cpp (brew install whisper-cpp).');
    if (!whisperModel) throw new Error(`Chưa có model Whisper trong ${modelsDir()}.`);

    const dir = callsDir();
    const playable = join(dir, `call-${callId}.m4a`);
    let durationSec = input.durationSec ?? 0;
    const segments: Segment[] = [];

    if (input.micPath || input.sysPath) {
      const wavsToMix: string[] = [];
      if (input.micPath && existsSync(input.micPath)) {
        const mic16 = join(dir, `tmp-${callId}-mic.wav`);
        tmpFiles.push(mic16);
        const d = await toWav16k(ffmpeg, input.micPath, mic16);
        durationSec = Math.max(durationSec, d);
        wavsToMix.push(mic16);
        const segs = await transcribeTrack(whisperBin, whisperModel, mic16, 'Trí');
        segments.push(...segs);
      }
      if (input.sysPath && existsSync(input.sysPath)) {
        const sys16 = join(dir, `tmp-${callId}-sys.wav`);
        tmpFiles.push(sys16);
        const d = await toWav16k(ffmpeg, input.sysPath, sys16);
        durationSec = Math.max(durationSec, d);
        wavsToMix.push(sys16);
        const segs = await transcribeTrack(whisperBin, whisperModel, sys16, 'Khách');
        segments.push(...segs);
      }
      await mixPlayableM4a(ffmpeg, wavsToMix, playable);
    } else if (input.audioPath && existsSync(input.audioPath)) {
      const mono16 = join(dir, `tmp-${callId}-mono.wav`);
      tmpFiles.push(mono16);
      const d = await toWav16k(ffmpeg, input.audioPath, mono16);
      durationSec = Math.max(durationSec, d);
      const segs = await transcribeTrack(whisperBin, whisperModel, mono16, 'Hội thoại');
      segments.push(...segs);
      await mixPlayableM4a(ffmpeg, [mono16], playable);
    }

    const transcript = mergeSegments(segments);
    await pool.query(
      `UPDATE call_records SET duration_sec = $2, audio_file = $3, transcript = $4, updated_at = now() WHERE id = $1`,
      [callId, durationSec, existsSync(playable) ? playable : '', transcript],
    );

    await analyzeAndSaveCall(callId, transcript, {
      customerHint: input.customerHint,
      accountId: input.accountId,
      threadId: input.threadId,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await pool.query(`UPDATE call_records SET status = 'error', error = $2, updated_at = now() WHERE id = $1`, [callId, msg]);
  } finally {
    // Dọn file tạm 16k WAV (giữ lại file call-<id>.m4a để nghe lại).
    for (const f of tmpFiles) {
      if (existsSync(f)) {
        try {
          unlinkSync(f);
        } catch {
          // bỏ qua
        }
      }
    }
    // Dọn file raw mic/sys gốc nếu nằm trong thư mục rec-* tạm của app Mac.
    for (const raw of [input.micPath, input.sysPath]) {
      if (raw && raw.includes('/rec-') && existsSync(raw)) {
        try {
          unlinkSync(raw);
        } catch {
          // bỏ qua
        }
      }
    }
  }
}

// ── Thực thi 1 chạm cho các lệnh gửi ra ngoài ────────────────────────────────

export async function updateCallAction(actionId: number, payload: Record<string, unknown>): Promise<CallActionRow | null> {
  return q1<CallActionRow>(
    `UPDATE call_actions SET payload = $2 WHERE id = $1 AND status IN ('pending', 'error') RETURNING *`,
    [actionId, JSON.stringify(payload)],
  );
}

export async function skipCallAction(actionId: number): Promise<CallActionRow | null> {
  return q1<CallActionRow>(
    `UPDATE call_actions SET status = 'skipped', executed_at = now() WHERE id = $1 RETURNING *`,
    [actionId],
  );
}

async function resolveZaloTarget(payload: Record<string, unknown>, call: CallRecordRow): Promise<{ accountId: number; threadId: string; name: string }> {
  const accounts = listAccounts();
  const preferredId = Number(payload.accountId || call.zalo_account_id || 0);
  const acc =
    accounts.find((a) => a.id === preferredId && a.connectedUid()) ??
    accounts.find((a) => a.connectedUid()) ??
    accounts[0];
  if (!acc) throw new Error('chưa có tài khoản Zalo nào đang kết nối');

  let threadId = String(payload.threadId || call.zalo_thread_id || '').trim();
  let name = String(payload.threadName || call.customer_name || '').trim();

  if (!threadId) {
    const phone = String(payload.phone || call.customer_phone || '').replace(/\D+/g, '');
    if (phone) {
      const c = await q1<{ account_id: number; uid: string; name: string }>(
        `SELECT account_id, uid, name FROM contacts WHERE regexp_replace(phone, '\\D+', '', 'g') LIKE $1 ORDER BY updated_at DESC LIMIT 1`,
        [`%${phone.slice(-9)}`],
      );
      if (c) return { accountId: c.account_id, threadId: c.uid, name: c.name || name };
    }
    if (name) {
      const t = await q1<{ account_id: number; thread_id: string; name: string }>(
        `SELECT account_id, thread_id, name FROM threads WHERE thread_type = 'user' AND lower(name) LIKE $1 ORDER BY last_at DESC LIMIT 1`,
        [`%${name.toLowerCase()}%`],
      );
      if (t) return { accountId: t.account_id, threadId: t.thread_id, name: t.name };
    }
    throw new Error('chưa xác định được hội thoại Zalo của khách — hãy chọn/điền threadId hoặc SĐT đã có trong danh bạ Zalo');
  }

  return { accountId: acc.id, threadId, name };
}

export async function runCallAction(actionId: number, overridePayload?: Record<string, unknown>): Promise<CallActionRow> {
  const action = await q1<CallActionRow>('SELECT * FROM call_actions WHERE id = $1', [actionId]);
  if (!action) throw new Error('không tìm thấy lệnh này');
  if (action.status === 'done') return action;

  const call = await q1<CallRecordRow>('SELECT * FROM call_records WHERE id = $1', [action.call_id]);
  if (!call) throw new Error('không tìm thấy cuộc gọi gốc');

  const payload = overridePayload ? { ...action.payload, ...overridePayload } : action.payload;
  if (overridePayload) {
    await pool.query('UPDATE call_actions SET payload = $2 WHERE id = $1', [actionId, JSON.stringify(payload)]);
  }

  try {
    let resultMsg = '';

    if (action.kind === 'zalo') {
      const text = String(payload.text ?? '').trim();
      if (!text) throw new Error('nội dung tin nhắn Zalo đang trống');
      const target = await resolveZaloTarget(payload, call);
      const acc = listAccounts().find((a) => a.id === target.accountId);
      if (!acc) throw new Error(`không có tài khoản Zalo #${target.accountId}`);
      const sent = await acc.sendText(target.threadId, text, false, 'inbox');
      if (!sent.ok) throw new Error(sent.reason || sent.code || 'gửi Zalo không thành công');
      resultMsg = `Đã gửi tin Zalo cho ${target.name || target.threadId}`;
      await remember({
        events: [
          {
            ...(call.customer_name ? { person: call.customer_name } : {}),
            ...(call.customer_org ? { org: call.customer_org } : {}),
            kind: 'zalo',
            title: `Nhắn Zalo sau cuộc gọi`,
            body: text,
            key: `call-act:${actionId}`,
          },
        ],
      }).catch(() => { });
    } else if (action.kind === 'email') {
      const to = String(payload.to ?? '').trim();
      const cc = String(payload.cc ?? '').trim();
      const subject = String(payload.subject ?? '').trim();
      const body = String(payload.body ?? '').trim();
      if (!to) throw new Error('thiếu địa chỉ email người nhận');
      if (!subject) throw new Error('thiếu tiêu đề email');
      if (!body) throw new Error('thiếu nội dung email');
      await sendMail({ to, cc: cc || undefined, subject, body });
      resultMsg = `Đã gửi email tới ${to} (${subject})`;
      await remember({
        events: [
          {
            ...(call.customer_name ? { person: call.customer_name } : {}),
            ...(call.customer_org ? { org: call.customer_org } : {}),
            kind: 'email',
            title: `Gửi mail: ${subject}`,
            body: `Tới: ${to}\n\n${body}`,
            key: `call-act:${actionId}`,
          },
        ],
      }).catch(() => { });
    } else if (action.kind === 'calendar') {
      const title = String(payload.title ?? '').trim();
      const date = String(payload.date ?? '').trim();
      const time = String(payload.time ?? '').trim() || undefined;
      const minutes = Number(payload.minutes || 60);
      const location = String(payload.location ?? '').trim() || undefined;
      const description = String(payload.description ?? '').trim() || undefined;
      const attendees = Array.isArray(payload.attendees)
        ? payload.attendees.map((s) => String(s).trim()).filter(Boolean)
        : String(payload.attendees ?? '')
          .split(/[,;\s]+/)
          .map((s) => s.trim())
          .filter((s) => s.includes('@'));
      const meet = Boolean(payload.meet);
      if (!title) throw new Error('thiếu tiêu đề lịch hẹn');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('ngày hẹn phải dạng YYYY-MM-DD');
      const ev = await createEvent({ title, date, time, minutes, location, description, attendees, meet });
      resultMsg = `Đã tạo lịch "${ev.title}" (${date}${time ? ' ' + time : ''})${ev.meet ? ` · Meet: ${ev.meet}` : ''}`;
      await remember({
        events: [
          {
            ...(call.customer_name ? { person: call.customer_name } : {}),
            ...(call.customer_org ? { org: call.customer_org } : {}),
            kind: 'gap',
            title: `Đặt lịch: ${ev.title}`,
            body: [ev.meet && `Google Meet: ${ev.meet}`, ev.location && `Địa điểm: ${ev.location}`, description].filter(Boolean).join('\n'),
            at: time ? `${date}T${time}:00+07:00` : `${date}T09:00:00+07:00`,
            key: `call-act:${actionId}`,
          },
        ],
      }).catch(() => { });
    } else {
      throw new Error(`loại lệnh chưa hỗ trợ: ${action.kind}`);
    }

    const updated = await q1<CallActionRow>(
      `UPDATE call_actions SET status = 'done', result = $2, executed_at = now() WHERE id = $1 RETURNING *`,
      [actionId, resultMsg],
    );
    return updated!;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await pool.query(`UPDATE call_actions SET status = 'error', result = $2 WHERE id = $1`, [actionId, msg]);
    throw err;
  }
}
