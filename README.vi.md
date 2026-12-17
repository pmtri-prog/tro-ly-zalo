<div align="center">

[English](./README.md) | **Tiếng Việt**

# Sale-100X — Trợ lý Sale AI chạy Local trên macOS (WhatsApp · Zalo · Gmail)

</div>

![Kiến trúc Sale-100X](./assets/architecture-banner.png)

App chạy hoàn toàn local trên Mac (`127.0.0.1`): quản lý hộp thư **Zalo cá nhân** và **WhatsApp** qua mã QR, tích hợp **AI soạn nháp theo ngữ cảnh (`ai-context.md`)**, **bộ nhớ dự án theo nhóm**, **Gmail / Google Calendar**, **ghi âm & gỡ băng cuộc gọi offline**, và **săn tín hiệu khách hàng B2B**.

### 3 nguyên tắc thiết kế cốt lõi
- **Human-in-the-loop (con người luôn kiểm soát):** Mặc định tắt tự trả lời (`AI_AUTO_REPLY=off`), chỉ gợi ý nháp và ghi chú. Có chốt im lặng 30 phút khi bạn tự nhắn, không bao giờ tự trả lời nhóm, tự gắn cờ **cần người** khi gặp phàn nàn / ngoài kiến thức, và giới hạn tốc độ gửi chung.
- **Dẫn dắt bằng ngữ cảnh (`ai-context.md`):** AI đọc file kiến thức `ai-context.md` (sửa trực tiếp không cần khởi động lại), cấu hình trong `config/*.json` và bộ nhớ chung. Ghi chú / chỉnh sửa tay của người dùng luôn được ưu tiên hơn AI.
- **Local-first & riêng tư:** Toàn bộ dữ liệu nằm trong PostgreSQL 16 trên máy bạn, phiên đăng nhập và OAuth token được mã hoá bằng `SESSION_KEY`, không gửi dữ liệu lên bên thứ ba, chỉ nghe trên loopback `127.0.0.1`.

> Lưu ý: Trước khi dùng, bạn tự sửa các file mẫu trong thư mục `config/` (`doi-ngu.json`, `muc-tieu.json`, `tu-khoa.json`, `nhom-facebook.txt`) và tạo `.env` + `ai-context.md` từ file `.example`. Không commit `.env`, `ai-context.md` hay thư mục `data/`.

> ⚠️ **KHÔNG CHÍNH THỨC.** Zalo và WhatsApp không mở API chính thức cho tài khoản cá nhân. Cổng chạy trên [zca-js](https://github.com/RFS-ADRENO/zca-js) và [Baileys](https://github.com/WhiskeySockets/Baileys). Cần tuân thủ điều khoản nền tảng và quy định bảo vệ dữ liệu cá nhân; tuyệt đối không dùng để gửi tin hàng loạt / spam.

## Chạy nhanh

```bash
brew install postgresql@16 && brew services start postgresql@16 && createdb zalo_ca_nhan
npm install
cp .env.example .env
openssl rand -hex 32                     # dán vào GATEWAY_TOKEN trong .env
openssl rand -hex 32                     # dán vào SESSION_KEY trong .env
cp ai-context.example.md ai-context.md   # (nếu dùng AI) viết kiến thức cho AI
npm start                                # hoặc npm run dev để tự reload
```

Mở `http://127.0.0.1:8788?token=<GATEWAY_TOKEN>`, bấm **Đăng nhập bằng QR**, rồi quét bằng Zalo / WhatsApp trên điện thoại. Phiên được mã hoá bằng `SESSION_KEY` và lưu trong Postgres, lần khởi động sau tự đăng nhập lại.

Dùng hằng ngày thì cài chạy nền (mục *Chạy như một service*), rồi mở app bằng `scripts/mo-app.sh` hoặc build app macOS bằng `./macos/build-app.sh`.

Yêu cầu Node ≥ 22.18 (chạy thẳng TypeScript, không có bước build).

## Inbox

- **Cột trái**: danh sách hội thoại, kèm số tin chưa đọc và nhãn `AI` / `cần người`.
- **Nút ＋ cạnh tên app**: mở hội thoại mới với người đã có trong danh bạ / bạn bè.
- **Giữa**: khung chat. Enter để gửi, Shift+Enter để xuống dòng. Mỗi tin của bạn ghi rõ gửi *từ web*, *từ điện thoại* hay *AI gửi*.
- **Cột phải**: ghi chú AI (tên, nhu cầu, việc cần làm, thái độ) và ghi chú tay của bạn. AI đọc ghi chú tay khi soạn tin nhưng không bao giờ sửa nó.

Lịch sử được lưu tại máy và nạp lại khi khởi động. Zalo **không** cho lấy lại toàn bộ lịch sử chat cũ, nên inbox chỉ có tin từ lúc cổng bắt đầu chạy (cộng một ít tin gần đây Zalo tự gửi về khi kết nối).

## AI & chốt an toàn

Hai cách bật:

- `AI_BACKEND=claude-code`: cổng gọi `claude -p` trên máy, tính vào gói Claude của người đã đăng nhập Claude Code. Lượt gọi tắt hết công cụ, MCP và settings: AI chỉ đọc văn bản và trả JSON, không đụng vào máy.
- `ANTHROPIC_API_KEY`: gọi Anthropic API trực tiếp, tính tiền theo token.

Có ba mức:

| | Bật bằng | Làm gì |
|---|---|---|
| **Ghi chú** | `AI_NOTES=true` (mặc định) | Khách ngừng nhắn 20 giây là AI đọc hội thoại và cập nhật hồ sơ khách. |
| **Gợi ý** | luôn có khi bật AI | Nút ✨ Gợi ý: AI soạn nháp vào ô nhập, bạn sửa rồi tự gửi. |
| **Tự trả lời** | `AI_AUTO_REPLY=off` *(mặc định)* \| `selected` \| `all` | Chỉ cho chat 1-1 đã bật công tắc. |

Các chốt an toàn:

- **Không bao giờ tự trả lời nhóm.**
- **Bạn vừa nhắn thì AI im**: bạn tự nhắn trong hội thoại (từ điện thoại hay web) thì AI không chen vào trong `AI_HUMAN_PAUSE_MS` (mặc định 30 phút).
- **Không chắc thì không trả lời**: câu hỏi ngoài `ai-context.md`, khách phàn nàn hay mặc cả thì AI gắn cờ **cần người** và dừng ở hội thoại đó cho tới khi bạn gỡ cờ.
- **Không gửi câu trả lời cũ**: nếu trong lúc AI đang soạn mà khách nhắn thêm hoặc bạn đã trả lời, câu đó bị bỏ.
- **Chung giới hạn gửi** (`SEND_MAX_PER_HOUR`, `SEND_MIN_INTERVAL_MS`).

Chất lượng câu trả lời phụ thuộc vào `ai-context.md`. Bạn có thể sửa file này bất cứ lúc nào mà không cần khởi động lại.

## Bộ nhớ dự án (nhóm Zalo)

Mỗi nhóm Zalo làm việc có thể được bật thành **một dự án**. AI đọc nhóm và giữ một sổ theo dõi: tóm tắt dự án, tình trạng (đúng tiến độ / có việc trễ / đang vướng), **ai nhận việc gì, hạn khi nào, đã xong chưa**, và những gì nhóm đã chốt.

- **Bật theo từng nhóm.** Nhóm không bật thì AI không bao giờ đọc (nhóm gia đình, bạn bè…).
- **Người sửa thắng AI.** Việc đã sửa tay bị khoá: AI vẫn đánh dấu xong theo chat, nhưng không đổi lại người nhận hay hạn bạn đã đặt.
- **Đọc theo mẻ, đọc tăng dần.** Đợi `PROJECT_BATCH_MS` (mặc định 10 phút) rồi AI chỉ đọc phần tin mới kèm sổ việc hiện có.
- **Danh bạ & nhật ký dự án.** Theo dõi thành viên (nội bộ / khách / đối tác), vai trò, và nhật ký sự kiện theo ngày.
- **Xuất markdown / Obsidian.** Đặt `PROJECT_MD_DIR` và `MEMORY_MD_DIR` để xuất file `.md` nối nhau bằng `[[link]]` (ghi một chiều từ database).

## Bản tin buổi sáng & báo cáo công việc

- **Bản tin dự án (`DIGEST_HOUR`):** Ghép việc trễ, tới hạn, đang kẹt từ sổ việc (không gọi AI, không tốn phí).
- **Nhắc việc trong nhóm:** Chỉ soạn nháp để người dùng sửa và bấm gửi — cổng **không bao giờ tự gửi** tin vào nhóm.
- **Báo cáo công việc (9h & 17h trên web):** Kết hợp cảnh báo theo quy tắc (không cần AI) và một lượt AI tóm tắt ngắn gọn.

## Mail · Lịch (Gmail + Google Calendar)

Gọi thẳng Google API trong `src/google.ts` bằng Desktop OAuth2 qua `127.0.0.1` (`gmail.modify` + `calendar.events`). Refresh token được mã hoá bằng `SESSION_KEY` trong Postgres. Mọi lần gửi thư đều yêu cầu xác nhận.

## Ghi âm cuộc gọi local (macOS)

Sử dụng `macos/CallRecorder.swift` (ScreenCaptureKit + micro) và gỡ băng offline bằng `whisper-cli` trong `src/calls.ts`, tự tóm tắt nội dung và việc cần làm sau cuộc gọi mà không gửi file ghi âm lên cloud.

## Bộ đếm chi phí AI

Ghi nhận mọi lượt gọi AI theo tác vụ, model, token vào/ra và chi phí ước tính. Đặt `AI_DAILY_BUDGET_VND` để chặn trần chi phí tự động mỗi ngày (các nút bấm tay vẫn hoạt động).

## Săn tín hiệu khách hàng B2B

Tab **Săn khách** (`/#hunt`) quét tin tuyển dụng (LinkedIn Jobs, VietnamWorks, TopCV, CareerViet) và nhóm Facebook (chỉ đọc, tuỳ chọn), chấm điểm theo quy tắc cấu hình trong `config/muc-tieu.json`, `config/tu-khoa.json` và `config/nhom-facebook.txt`.

## Kết nối CRM MCP (tuỳ chọn)

Các module kết nối CRM MCP (`TRYOH_SYNC`, `ACTIVOS_SYNC`) mặc định **tắt (`false`)**. Khi bật, dữ liệu đẩy lên CRM đi qua hàng chờ đề xuất để người dùng duyệt trước khi ghi nhận.

## Chạy như một service trên macOS

```bash
./scripts/install-service.sh
```

Cài cổng thành `launchd` agent chạy ở `~/zalo-ca-nhan`, tách khỏi thư mục mã nguồn để không mất `data/`, `.env`, `ai-context.md` khi cập nhật code.

```bash
launchctl print gui/$(id -u)/vn.personal.zalo-gateway | grep -E 'state|pid'   # xem trạng thái
tail -f ~/zalo-ca-nhan/logs/gateway.log                                        # xem log
launchctl bootout gui/$(id -u)/vn.personal.zalo-gateway                        # gỡ service
```

## Ràng buộc an toàn

- **Mỗi tài khoản chỉ một listener.** Mở Zalo Web ở trình duyệt khác sẽ làm cổng chuyển trạng thái `kicked` và dừng hẳn.
- **Bảo vệ file phiên:** `data/` nằm trong `.gitignore`, file phiên được ghi với quyền `0600` và mã hoá bằng `SESSION_KEY`.
- **Chỉ nghe trên loopback (`127.0.0.1`).** Muốn truy cập từ máy khác thì dùng Tailscale, không mở `0.0.0.0` ra internet.

## API chính

Mọi endpoint trừ `/healthz` đều yêu cầu token qua `Authorization: Bearer <token>` hoặc `?token=`.

| Endpoint | Chức năng |
|---|---|
| `GET /healthz` | Kiểm tra sống, không cần token |
| `GET /api/state` | Trạng thái cổng, listener, hạn mức gửi, cấu hình AI |
| `GET /api/threads` · `GET /api/threads/:id` | Danh sách và chi tiết hội thoại + ghi chú |
| `POST /api/threads/:id/suggest` | AI soạn nháp, không tự gửi |
| `POST /api/threads/:id/send` | Gửi tin đã xác nhận (`429` nếu vượt nhịp gửi) |
| `PUT /api/threads/:id/notes` | Cập nhật ghi chú tay |
| `POST /api/threads/:id/settings` | Bật/tắt `autoReply` theo hội thoại hoặc gỡ cờ `needsHuman` |
| `GET /api/projects` · `GET /api/project-items` | Danh sách dự án theo dõi và việc theo người |
| `GET /api/report` · `POST /api/report/run` | Xem hoặc tạo báo cáo công việc |
| `GET /api/ai-usage` | Thống kê token và chi phí AI |
| `GET /api/hunt/state` · `POST /api/hunt/scan` | Tín hiệu khách hàng B2B và kích hoạt quét |
