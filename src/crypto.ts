import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from './config.ts';

/**
 * Mã hoá phiên Zalo trước khi cất vào Postgres.
 *
 * Một phiên đã lưu = quyền đọc và gửi tin như chính sale đó. Database nằm trên
 * VPS, có bản sao lưu, có người quản trị — nên bản backup bị lộ không được kéo
 * theo 20 tài khoản Zalo. Khoá (SESSION_KEY) chỉ nằm trong biến môi trường,
 * không bao giờ nằm chung chỗ với dữ liệu.
 *
 * AES-256-GCM: vừa giấu vừa chống sửa. Định dạng: v1.<iv>.<tag>.<ciphertext>, base64.
 */

const key = Buffer.from(config.sessionKey, 'hex');

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}

/** @throws khi sai khoá hoặc dữ liệu bị sửa — người gọi coi như không có phiên. */
export function open(sealed: string): string {
  const [v, iv, tag, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !ct) throw new Error('phiên mã hoá sai định dạng');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}
