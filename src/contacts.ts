import type { API, User } from 'zca-js';
import { pool, q1 } from './db.ts';

/**
 * Hồ sơ Zalo của người sale chat cùng: tên, ảnh đại diện, SĐT (nếu Zalo cho xem),
 * giới tính, ngày sinh.
 *
 * Danh bạ là CỦA TỪNG TÀI KHOẢN: tên gợi nhớ là do sale đó đặt, và "đã kết bạn"
 * là kết bạn với sale đó. Bạn bè được tải một lần khi đăng nhập (getAllFriends);
 * người lạ nhắn tới thì tra lẻ bằng getUserInfo lúc tin đầu tiên đến.
 */

export type Contact = {
  uid: string;
  /** Tên hiển thị — là tên GỢI NHỚ sale đặt nếu có, không thì tên Zalo. */
  name: string;
  zaloName: string;
  avatar: string;
  /** Zalo chỉ trả SĐT khi người đó cho phép; rỗng là bình thường. */
  phone: string;
  gender: 'nam' | 'nu' | null;
  /** Ngày sinh dạng chữ Zalo trả về (vd "12/03/1990" hoặc "12/03"), rỗng nếu ẩn. */
  dob: string;
  isFriend: boolean;
  updatedAt: string;
};

type ContactRow = {
  uid: string;
  name: string;
  zalo_name: string;
  avatar: string;
  phone: string;
  gender: 'nam' | 'nu' | null;
  dob: string;
  is_friend: boolean;
  updated_at: string;
};

export async function getContact(accountId: number, uid: string): Promise<Contact | null> {
  const r = await q1<ContactRow>('SELECT * FROM contacts WHERE account_id = $1 AND uid = $2', [accountId, uid]);
  if (!r) return null;
  return {
    uid: r.uid,
    name: r.name,
    zaloName: r.zalo_name,
    avatar: r.avatar,
    phone: r.phone,
    gender: r.gender,
    dob: r.dob,
    isFriend: r.is_friend,
    updatedAt: r.updated_at,
  };
}

function fromUser(u: User, isFriend: boolean): Contact {
  return {
    uid: u.userId,
    name: (u.displayName || u.zaloName || '').trim(),
    zaloName: (u.zaloName || '').trim(),
    avatar: u.avatar || '',
    phone: u.phoneNumber || '',
    gender: u.gender === 0 ? 'nam' : u.gender === 1 ? 'nu' : null,
    dob: u.sdob || '',
    isFriend,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Gộp, không đè: một lần tra thiếu SĐT không được xoá SĐT đã biết từ trước.
 * Ghi cả lô trong một câu — danh sách bạn bè của một sale có thể vài nghìn người.
 */
export async function upsertContacts(accountId: number, list: Contact[]): Promise<void> {
  if (!list.length) return;
  const col = <K extends keyof Contact>(k: K) => list.map((c) => c[k]);
  await pool.query(
    `INSERT INTO contacts (account_id, uid, name, zalo_name, avatar, phone, gender, dob, is_friend, updated_at)
     SELECT $1::int, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::bool[], $10::timestamptz[])
     ON CONFLICT (account_id, uid) DO UPDATE SET
       name      = COALESCE(NULLIF(EXCLUDED.name, ''), contacts.name),
       zalo_name = COALESCE(NULLIF(EXCLUDED.zalo_name, ''), contacts.zalo_name),
       avatar    = COALESCE(NULLIF(EXCLUDED.avatar, ''), contacts.avatar),
       phone     = COALESCE(NULLIF(EXCLUDED.phone, ''), contacts.phone),
       dob       = COALESCE(NULLIF(EXCLUDED.dob, ''), contacts.dob),
       gender    = COALESCE(EXCLUDED.gender, contacts.gender),
       is_friend = EXCLUDED.is_friend OR contacts.is_friend,
       updated_at = EXCLUDED.updated_at`,
    [
      accountId,
      col('uid'),
      col('name'),
      col('zaloName'),
      col('avatar'),
      col('phone'),
      col('gender'),
      col('dob'),
      col('isFriend'),
      col('updatedAt'),
    ],
  );
}

/**
 * Tìm người để nhắn mới: theo tên (gợi nhớ hoặc Zalo) hoặc SĐT. Bạn bè lên trước,
 * rồi tới người đã từng chat gần đây.
 */
export async function searchContacts(accountId: number, query: string, limit = 30): Promise<Contact[]> {
  const term = query.trim();
  const params: unknown[] = [accountId];
  let where = '';
  if (term) {
    params.push(`%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    const digits = term.replace(/\D/g, '');
    let byPhone = '';
    if (digits.length >= 4) {
      params.push(`%${digits.replace(/^0/, '')}%`);
      byPhone = ` OR c.phone LIKE $${params.length}`;
    }
    where = `AND (c.name ILIKE $2 OR c.zalo_name ILIKE $2${byPhone})`;
  }
  params.push(Math.max(1, Math.min(limit, 100)));
  const rows = await pool.query<ContactRow>(
    `SELECT c.* FROM contacts c
     LEFT JOIN threads t ON t.account_id = c.account_id AND t.thread_id = c.uid
     WHERE c.account_id = $1 ${where}
     ORDER BY c.is_friend DESC, t.last_at DESC NULLS LAST, c.name
     LIMIT $${params.length}`,
    params,
  );
  return rows.rows.map((r) => ({
    uid: r.uid,
    name: r.name,
    zaloName: r.zalo_name,
    avatar: r.avatar,
    phone: r.phone,
    gender: r.gender,
    dob: r.dob,
    isFriend: r.is_friend,
    updatedAt: r.updated_at,
  }));
}

/** Lưu người vừa tra được bằng SĐT, để hội thoại mới có tên và ảnh ngay. */
export async function saveLookedUp(
  accountId: number,
  u: { uid: string; name: string; zaloName: string; avatar: string; phone: string },
): Promise<void> {
  await upsertContacts(accountId, [
    { ...u, gender: null, dob: '', isFriend: false, updatedAt: new Date().toISOString() },
  ]);
}

export async function syncFriends(accountId: number, api: API): Promise<number> {
  try {
    const friends = (await api.getAllFriends()) ?? [];
    const list = friends.filter((u) => u?.userId).map((u) => fromUser(u, true));
    // Chia lô cho câu SQL khỏi phình quá to với sale có cả chục nghìn bạn bè.
    for (let i = 0; i < list.length; i += 1000) await upsertContacts(accountId, list.slice(i, i + 1000));
    return list.length;
  } catch (err) {
    // Không có danh bạ thì inbox vẫn chạy, chỉ là tên lấy từ tin nhắn.
    console.error(`[contacts #${accountId}] không tải được danh sách bạn bè:`, errText(err));
    return 0;
  }
}

const inFlight = new Set<string>();

/** Tra hồ sơ một người nếu chưa có (hoặc đã cũ hơn 7 ngày). Không chặn luồng tin. */
export function ensureContact(accountId: number, api: API | null, uid: string): void {
  const key = `${accountId}:${uid}`;
  if (!api || !uid || inFlight.has(key)) return;
  inFlight.add(key);
  void (async () => {
    const known = await getContact(accountId, uid);
    if (known && Date.now() - new Date(known.updatedAt).getTime() < 7 * 86_400_000) return;
    const res = await api.getUserInfo(uid);
    const u = res?.changed_profiles?.[uid] ?? res?.changed_profiles?.[`${uid}_0`];
    if (u) await upsertContacts(accountId, [fromUser({ ...u, userId: u.userId || uid }, known?.isFriend ?? false)]);
  })()
    .catch((err) => console.error(`[contacts #${accountId}] không tra được ${uid}:`, errText(err)))
    .finally(() => inFlight.delete(key));
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
