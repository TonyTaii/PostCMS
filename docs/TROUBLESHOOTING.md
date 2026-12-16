# Troubleshooting Guide — PostCMS Studio, StaticPress & Publisher Worker

Bảng chẩn đoán và xử lý sự cố được phân nhóm theo từng thành phần của hệ thống.

---

## 1. Publisher Worker, HMAC & D1 Realtime Sync

| Triệu chứng / Mã lỗi | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| `Chưa cấu hình PUBLISHER_WORKER_URL` hoặc `PUBLISHER_HMAC_SECRET` | Thiếu cấu hình Worker trong Settings | Vào **Cài đặt & Keys → Mục 2**, nhập URL Worker + Secret (≥ 16 ký tự, khuyên ≥ 32), bấm **Lưu** và **Kiểm tra Worker**. |
| `401 UNAUTHORIZED` | `PUBLISHER_HMAC_SECRET` không khớp giữa app và Worker, hoặc đồng hồ máy tính lệch > 300 giây | Đồng bộ lại giờ hệ thống (Windows/macOS Auto Time) và kiểm tra lại secret ở cả PostCMS Studio lẫn `npx wrangler secret put PUBLISHER_HMAC_SECRET`. |
| `409 REPLAY_DETECTED` | Trùng `X-Publisher-Nonce` | Thực hiện lại thao tác (mỗi request mới tự sinh UUID nonce mới). |
| `HTTP 404` khi bấm D1 Sync sau khi cập nhật code (dev mode) | Server Node `local-cms` bản cũ vẫn đang chạy trên port `3000`, hoặc chưa deploy Worker mới | Khởi động lại `local-cms` và chạy `npx wrangler d1 migrations apply postcms-publisher-db --remote && npx wrangler deploy` trong `publisher-worker/`. |
| Đồng bộ nhiều máy không kéo bản ghi mới / báo lỗi cột `seq` | D1 chưa chạy migration `0005_cms_sync_seq.sql` | Chạy `cd publisher-worker && npx wrangler d1 migrations apply postcms-publisher-db --remote` rồi `npx wrangler deploy`. |
| Mã mời Workspace (`POSTCMS-WS2-...`) báo hết hạn hoặc sai chữ ký | Mã mời v2 có hạn **24 giờ** và chữ ký HMAC chống sửa đổi; hoặc copy thiếu ký tự | Nhờ Admin tạo mã mời mới trong **Cài đặt & Keys** trên máy chính và copy nguyên chuỗi `POSTCMS-WS2-...`. |
| Đăng nhập báo `429 RATE_LIMITED` | Nhập sai mật khẩu quá 5 lần trong 1 phút | Chờ 1 phút rồi đăng nhập lại (hoặc nhờ Admin đặt lại mật khẩu trong **Users & Nhật ký**). |
| Máy thứ 2 đã nối Workspace nhưng không hiện tài khoản Admin của máy chính | Chưa deploy bản Worker mới nhất cho phép sync `user` & `audit_log`, hoặc máy chính chưa đẩy dữ liệu | Chạy `cd publisher-worker && npx wrangler deploy`, rồi bấm **"Đẩy toàn bộ dữ liệu máy này lên D1"** trên máy chính. |

---

## 2. Publishing, Bunny Storage, CDN & Custom SSL

| Triệu chứng / Mã lỗi | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| `409 DUPLICATE_SLUG` | Một `article_id` khác trên cùng Website đã sở hữu `slug` này | Mở **Biên tập** bài viết, đổi `Slug` khác, bấm **Lưu** và Publish lại. |
| `409 LOCK_CONFLICT` khi Finalize | Một batch khác đang chạy Finalize trên cùng Website | Chờ 15–60 giây rồi bấm **Retry Failed Jobs** trong **Batch Queue** (lock tự hết hạn sau 60s). |
| `502 BUNNY_AUTH_ERROR` | Thiếu hoặc sai Bunny Storage AccessKey cho Website này | Vào **Quản lý Websites** → bấm **☁ Tạo Bunny Auto** (tự đồng bộ key mã hóa lên D1) hoặc cập nhật lại Storage Password. |
| `502 BUNNY_UPLOAD_ERROR` | Lỗi mạng tạm thời phía Bunny Storage | Bấm **Retry Failed Jobs** trong **Batch Queue** (an toàn, idempotent theo `job_id`). |
| Đã Publish nhưng web live vẫn hiện nội dung cũ | Bunny CDN Pull Zone đang giữ cache cũ | Bấm **⚡ Purge Cache** trên Website trong **Quản lý Websites**, sau đó hard-refresh (`Ctrl + Shift + R` / `Cmd + Shift + R`). |
| Custom Domain chưa bật được Free SSL | Bản ghi DNS CNAME chưa trỏ về `<zone>.b-cdn.net` hoặc chưa kịp propagate | Kiểm tra CNAME tại nhà cung cấp DNS (nếu dùng Cloudflare DNS, tắt proxy đám mây cam tạm thời lúc cấp SSL nếu cần), chờ 2–5 phút rồi bấm bật SSL lại. |
| `400 SSRF_BLOCKED` | URL ảnh trỏ về `localhost`, IP nội bộ (`10.x`, `192.168.x`, `172.16-31.x`, IPv6 local) hoặc redirect chặn | Thay bằng URL ảnh `https://` công khai hoặc chạy **Build Local Static** để tải ảnh cục bộ trước. |
| `400 IMAGE_INVALID_BINARY` / `IMAGE_TOO_LARGE` | Server nguồn chặn hotlink trả về trang HTML 403 thay vì ảnh thật, hoặc ảnh > 8 MB | Thay ảnh khác trong trình biên tập hoặc dùng **Build Local & Xem thử** (tải ảnh kèm `Referer` trình duyệt). |

---

## 3. Template Studio, AI Template Crawler & Migration

| Triệu chứng / Mã lỗi | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| Header trang bài viết con bị trong suốt đè lên nội dung | Trích nhầm Header trong suốt của trang chủ | Vào **Template Studio** → bấm lại **Áp dụng Preset** (tự ưu tiên lấy Header/Footer từ trang con) → **Lưu Template**. |
| Xem thử Template trên máy thành viên bị vỡ CSS | Máy chưa có thư mục Static Local và Website chưa cấu hình đúng `Domain` / `Bunny CDN URL` | Kiểm tra **Quản lý Websites** đã có `Bunny CDN URL` (`https://<zone>.b-cdn.net`) để kích hoạt **Bunny CDN CSS fallback**. |
| **AI Template Crawler** báo không mở được Headless Chrome | Máy chưa cài Google Chrome / Microsoft Edge | Cài Chrome/Edge hoặc chuyển chế độ Crawler sang **`Fetch Only`** (dùng tốt cho các site render HTML phía server). |
| Báo *"Chưa có bài Approved"* khi bấm Đưa vào Local Static | Chưa có bài nào được chuyển trạng thái sang `approved` | Tích chọn ít nhất 1 bài viết → bấm **✅ Duyệt (Approved)** trước khi build Local Static. |
| Một vài bài cũ sau Migration bị ảnh 404 | Ảnh gốc trên WordPress cũ vốn đã mất file | Mở **Biên tập** bài đó, thay ảnh từ `/wp-content/` hoặc xóa block ảnh lỗi rồi bấm Lưu. |

---

## 4. AI Providers, StaticPress & Desktop Electron

| Triệu chứng / Mã lỗi | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| Gemini trả về `HTTP 503 UNAVAILABLE` hoặc `429` | Model đang quá tải tạm thời hoặc chạm quota free | Vào **Cài đặt & Keys** → chuyển sang `gemini-2.5-flash` hoặc `gemini-2.5-flash-lite` (hoặc đổi Provider) rồi thử lại. |
| StaticPress báo không tìm thấy binary `StaticPress` (dev mode) | Chưa biên dịch Rust Engine | Chạy `cd staticpress-engine && cargo build --release`. |
| macOS chặn mở `PostCMS Studio.app` (*"damaged"* / *"could not verify"*) | Bản build chưa ký Apple Developer Certificate | Mở Terminal chạy 1 lần duy nhất: `xattr -cr "/Applications/PostCMS Studio.app"`. |
| Bài hẹn giờ dừng tự đăng và báo `[Hẹn giờ dừng sau 3 lần lỗi]` | Hết 3 lần thử tự động do thiếu Bunny Key hoặc lỗi mạng | Kiểm tra lỗi chi tiết trên bài viết, sửa cấu hình Bunny/mạng rồi đặt lại lịch hẹn giờ hoặc bấm xuất bản thủ công. |
| Job bị kẹt trạng thái `SENDING` sau khi tắt nóng app | App bị đóng đột ngột giữa lúc đang upload | Chỉ cần mở lại app — hệ thống tự chạy `recoverStuckJobs()` chuyển job treo về `FAILED` để bạn bấm **Thử lại (Retry)**. |
| Windows Defender SmartScreen chặn mở file `.exe` tải về | Bộ cài chưa ký Code Signing Certificate (dính cờ `Zone.Identifier`) | Chạy `Unblock-File -Path "<đường_dẫn_file.exe>"` trong PowerShell (hoặc bấm **More info → Run anyway**). Bản Portable cần ~6–10s giải nén lần mở. |
