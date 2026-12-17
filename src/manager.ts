import { Account, type AccountRow, type InboundHook } from './account.ts';
import { config } from './config.ts';
import { pool, q, q1 } from './db.ts';

/**
 * Giữ mọi tài khoản sale đang hoạt động trong một tiến trình.
 *
 * Một tiến trình cho cả 20 tài khoản, không phải 20 tiến trình: mỗi listener chỉ
 * là một websocket, và một chỗ duy nhất biết hết các tài khoản thì mới chặn được
 * chuyện cùng một Zalo bị gắn vào hai sale. Mỗi Account tự bắt lỗi của mình, nên
 * một tài khoản hỏng không kéo các tài khoản khác theo.
 */

const accounts = new Map<number, Account>();
let inbound: InboundHook = () => {};

/** Nơi nhận tin đến của mọi tài khoản (index.ts nối vào ai.ts). */
export function onInbound(hook: InboundHook): void {
  inbound = hook;
}

function ownerOf(zaloUid: string, exceptId: number): Account | null {
  for (const a of accounts.values()) {
    if (a.id !== exceptId && a.connectedUid() === zaloUid) return a;
  }
  return null;
}

function make(row: AccountRow): Account {
  // Đi qua `inbound` lúc gọi, không chụp giá trị lúc tạo: tài khoản tạo trước
  // khi onInbound được đăng ký vẫn phải đến được AI.
  const a = new Account(row, (acc, msg) => inbound(acc, msg), ownerOf);
  accounts.set(a.id, a);
  return a;
}

export function getAccount(id: number): Account | null {
  return accounts.get(id) ?? null;
}

export function listAccounts(): Account[] {
  return [...accounts.values()].sort((a, b) => a.id - b.id);
}

/**
 * Nạp mọi tài khoản chưa lưu trữ và đăng nhập lại bằng phiên đã lưu, LẦN LƯỢT,
 * cách nhau BOOT_STAGGER_MS. Không await từng cái cho xong mới tới cái sau theo
 * nghĩa chặn HTTP: hàm này chạy nền sau khi server đã mở.
 */
export async function bootAll(): Promise<void> {
  const rows = await q<AccountRow>('SELECT * FROM accounts WHERE NOT archived ORDER BY id');
  for (const row of rows) make(row);
  console.log(`[manager] ${rows.length} tài khoản`);
  let first = true;
  for (const a of listAccounts()) {
    if (!first && config.bootStaggerMs > 0) await sleep(config.bootStaggerMs);
    first = false;
    try {
      await a.bootstrap();
    } catch (err) {
      console.error(`[manager] #${a.id} khởi động hỏng:`, err);
    }
  }
}

export async function createAccount(label: string, phone: string): Promise<Account> {
  const row = await q1<AccountRow>('INSERT INTO accounts (label, phone) VALUES ($1, $2) RETURNING *', [label, phone]);
  if (!row) throw new Error('không tạo được tài khoản');
  const a = make(row);
  await a.bootstrap(); // không có phiên → logged_out, sẵn sàng quét QR
  return a;
}

export async function renameAccount(id: number, label: string, phone: string): Promise<Account | null> {
  const a = accounts.get(id);
  if (!a) return null;
  await pool.query('UPDATE accounts SET label = $2, phone = $3 WHERE id = $1', [id, label, phone]);
  a.label = label;
  a.phone = phone;
  return a;
}

/**
 * Sale nghỉ việc: đăng xuất, xoá phiên, ẩn khỏi inbox — nhưng GIỮ toàn bộ tin
 * nhắn và danh bạ. Khách là của công ty; lịch sử là thứ để bàn giao cho người sau.
 */
export async function archiveAccount(id: number): Promise<boolean> {
  const a = accounts.get(id);
  if (!a) return false;
  await a.logout('đã lưu trữ');
  await pool.query('UPDATE accounts SET archived = true WHERE id = $1', [id]);
  accounts.delete(id);
  return true;
}

/** Tắt tiến trình gọn gàng: dừng listener, giữ phiên để lần sau tự vào lại. */
export function stopAll(): void {
  for (const a of accounts.values()) a.stop();
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
