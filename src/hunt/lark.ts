import { createHmac } from 'node:crypto';
import { config } from './config.ts';

// Gửi tin vào nhóm Lark qua "Custom Bot" (webhook). Không cấu hình thì bỏ qua êm.
// Bot có bật "Signature verification" thì điền LARK_SECRET, app tự ký.
export async function notifyLark(text: string): Promise<void> {
  if (!config.larkWebhook) return;
  const body: Record<string, unknown> = { msg_type: 'text', content: { text } };
  if (config.larkSecret) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const sign = createHmac('sha256', `${timestamp}\n${config.larkSecret}`).update('').digest('base64');
    body.timestamp = timestamp;
    body.sign = sign;
  }
  try {
    const res = await fetch(config.larkWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const out = (await res.json().catch(() => ({}))) as { code?: number; msg?: string };
    if (!res.ok || (out.code && out.code !== 0)) console.error(`[lark] gửi lỗi: ${res.status} ${out.msg ?? ''}`);
  } catch (err) {
    console.error(`[lark] không gửi được: ${(err as Error).message}`);
  }
}
