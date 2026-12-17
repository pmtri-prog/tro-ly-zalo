import { aiEnabled, onLiveMessage } from './ai.ts';
import { todayActivity } from './funnel.ts';
import { config } from './config.ts';
import { migrate, pool } from './db.ts';
import { initProjects, onGroupMessage } from './projects.ts';
import { startDigest } from './project-digest.ts';
import { startReports } from './daily-report.ts';
import { bootAll, listAccounts, onInbound, stopAll } from './manager.ts';
import { friendEvents } from './account.ts';
import { backfillZaloAccepted, checkLeadFriends, onZaloFriendAdded, onZaloFriendRequest } from './social.ts';
import { startServer } from './server.ts';
import { startScheduler } from './hunt/scan.ts';
import { startSocialScheduler } from './social.ts';
import { initHuntStore } from './hunt/store.ts';
import { startTryoh } from './tryoh.ts';
import { startActivos } from './activos.ts';
import { startTaskCalendar } from './activos-calendar.ts';
import { scheduleMemoryExport } from './memory.ts';
import { startGoogle } from './google.ts';
import { startRelationship } from './relationship.ts';
import { onLegalMessage, startLegal } from './phap-nhan.ts';
import { startWhatsapp, stopWhatsapp } from './whatsapp.ts';

process.on('unhandledRejection', (err) => {
  console.error('[fatal] promise không bắt:', err);
});

// Schema trước tất cả: không có bảng thì không nạp được tài khoản nào.
await migrate();

// Nối AI trước khi đăng nhập, để tin đầu tiên đến cũng được xử lý.
onInbound((account, msg) => {
  onLiveMessage(account, msg);
  onGroupMessage(msg);
  onLegalMessage(msg);
});
// Ai đồng ý kết bạn / gửi lời mời: ghi bối cảnh (thấy ở đâu) vào ghi chú hội thoại + Bộ nhớ chung.
friendEvents.on('added', (accountId: number, uid: string) => {
  setTimeout(() => void onZaloFriendAdded(accountId, uid).catch((e) => console.error(`[ket-ban] ${(e as Error).message}`)), 5000);
});
// Ai đồng ý trong lúc app tắt: bù sau khi các tài khoản đã nạp lại tin.
// Người bình luận FB đã là bạn Zalo của ai trong nhóm thì khỏi kết bạn / khỏi nhắn (chỉ tra, không gửi).
const leadFriends = () => checkLeadFriends(listAccounts()
  .map((a) => ({ id: a.id, label: a.label, check: (p: string) => a.friendStatusByPhone(p) })))
  .then((n) => n && console.log(`[ket-ban] ${n} người bình luận FB đã là bạn Zalo — khỏi nhắn`))
  .catch((e) => console.error(`[ket-ban] ${(e as Error).message}`));
setTimeout(() => void leadFriends(), 120_000);
setInterval(() => void leadFriends(), 20 * 60_000);
// Phễu › Theo ngày: chụp số email được trả lời / bị trả về mỗi 30 phút (hộp thư chỉ giữ 30 thread gần nhất).
setInterval(() => void todayActivity().catch((e) => console.error(`[phieu] ${(e as Error).message}`)), 30 * 60_000);
setTimeout(() => void backfillZaloAccepted().then((n) => n && console.log(`[ket-ban] bù bối cảnh cho ${n} người đã đồng ý`)).catch((e) => console.error(`[ket-ban] ${(e as Error).message}`)), 90_000);
friendEvents.on('request', (accountId: number, uid: string, message: string) => {
  void onZaloFriendRequest(accountId, uid, message).catch((e) => console.error(`[ket-ban] ${(e as Error).message}`));
});
await initProjects();
await initHuntStore();
console.log(
  aiEnabled()
    ? `[boot] AI bật (${config.aiModel}, ${config.aiBackend === 'claude-code' ? 'gói Claude qua claude -p' : 'API key'}) — ghi chú: ${config.aiNotes ? 'bật' : 'tắt'}, tự trả lời: ${config.aiAutoReply}`
    : '[boot] AI tắt (chưa đặt ANTHROPIC_API_KEY hoặc AI_BACKEND=claude-code)',
);
console.log(`[boot] inbox gửi tin: ${config.inboxSend ? 'BẬT' : 'tắt (chỉ xem)'}`);

// Order matters: the HTTP surface comes up first so the dashboard is reachable
// while 20 saved sessions are being revalidated one by one (which talks to
// Zalo and takes a while, by design — see BOOT_STAGGER_MS).
startServer();
void bootAll();
startDigest();
startReports();
startScheduler();
startSocialScheduler();
void startTryoh();
void startActivos();
void startTaskCalendar();
scheduleMemoryExport();
void startGoogle();
startRelationship();
startLegal();
void startWhatsapp().catch((e) => console.error(`[whatsapp] khởi động hỏng: ${(e as Error).message}`));

// Docker gửi SIGTERM khi dừng / cập nhật. Đóng listener gọn để Zalo không thấy
// một phiên chết treo, rồi mới đóng DB.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => {
    console.log(`[boot] nhận ${sig}, dừng…`);
    stopAll();
    stopWhatsapp();
    void pool.end().finally(() => process.exit(0));
  });
}
