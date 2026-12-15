# PostCMS Studio — Danh sách Test Cases (Phase 3)

> Trạng thái ban đầu là `NOT TESTED`. Kết quả thực tế sau khi chạy được cập nhật đầy đủ trong [TEST_RESULTS.md](file:///d:/PostCMS-v2/docs/qa/TEST_RESULTS.md).

| ID | Nhóm | Module | Mục tiêu kiểm thử | Severity | Priority | Trạng thái ban đầu |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-01** | A. Normal | Websites | Tạo website mới hợp lệ (`POST /api/websites`) và đọc lại trong `GET /api/websites` | P1 | High | NOT TESTED |
| **TC-02** | A. Normal | Articles | Tạo bài thủ công (`POST /articles/manual`), sửa nội dung (`PATCH`), Validate, lấy Universal JSON | P1 | High | NOT TESTED |
| **TC-03** | A. Normal | Articles | Import nhiều URL hợp lệ (`POST /articles/import`), kiểm tra tự sinh `ART-XXXX` | P1 | High | NOT TESTED |
| **TC-04** | A. Normal | Templates | Đọc template mặc định, lưu template (`PUT /api/templates/:id`), áp dụng Preset | P1 | High | NOT TESTED |
| **TC-05** | A. Normal | Preview & SEO | Render `POST /api/templates/:id/preview-draft/post` với `articleOverride` và kiểm tra thẻ SEO/Facebook/X/LinkedIn/JSON-LD | P1 | High | NOT TESTED |
| **TC-06** | A. Normal | Settings | Lưu & đọc lại Settings (AI Model, Tác giả), kiểm tra không lộ secret key dạng plaintext | P0 | Critical | NOT TESTED |
| **TC-07** | B. Invalid Input | Websites | Tạo website với `website_id` rỗng hoặc toàn khoảng trắng → phải trả lỗi 4xx/5xx rõ ràng | P1 | High | NOT TESTED |
| **TC-08** | B. Invalid Input | Websites | Tạo website với `website_id` chứa path traversal (`../evil`, `a/b\c`) → phải bị chặn | P0 | Critical | NOT TESTED |
| **TC-09** | B. Invalid Input | Articles | Nhập tiêu đề tiếng Việt có dấu đặc biệt (`Đường Đời 100% — "Áo Ấm"`), kiểm tra `slugify` chuẩn không dấu | P2 | Medium | NOT TESTED |
| **TC-10** | B. Invalid Input | Articles | Cập nhật bài viết với `blocks_json` bị hỏng (invalid JSON) → hệ thống không crash khi Validate/Preview | P1 | High | NOT TESTED |
| **TC-11** | B. Invalid Input | Articles | Import mảng URL rỗng `[]` hoặc URL sai định dạng (`not-a-url`, `javascript:alert(1)`) | P1 | High | NOT TESTED |
| **TC-12** | C. User Mistakes | Articles | Xóa bài viết không tồn tại hoặc xóa 2 lần liên tiếp (idempotent, không crash server) | P2 | Medium | NOT TESTED |
| **TC-13** | C. User Mistakes | Publish Queue | Tạo batch với bài `draft` (chưa duyệt) → phải skip an toàn; tạo batch với bài `approved` rồi bấm Hủy (`POST /api/publish/cancel`) | P1 | High | NOT TESTED |
| **TC-14** | C. User Mistakes | Templates | Lưu `post_template_html` trống hoặc gọi preview cho website không tồn tại → xử lý an toàn không crash | P2 | Medium | NOT TESTED |
| **TC-15** | D. Boundary | Articles | Bài viết siêu dài (50.000 ký tự) và tiêu đề 300 ký tự → lưu/đọc/validate ổn định | P2 | Medium | NOT TESTED |
| **TC-16** | D. Boundary | Websites | Website mới có 0 bài viết → `GET /api/websites` trả `stats: { total: 0, published: 0, approved: 0, errors: 0 }` | P2 | Medium | NOT TESTED |
| **TC-17** | D. Boundary | Scheduling | Đặt `scheduled_at` ở định dạng ISO múi giờ `+07:00` và `Z`, kiểm tra lưu/đọc chính xác | P2 | Medium | NOT TESTED |
| **TC-18** | E. Network/External | Worker Health | Gọi `GET /api/worker/health` khi chưa cấu hình Worker URL → báo lỗi rõ ràng, không treo | P1 | High | NOT TESTED |
| **TC-19** | E. Network/External | Extractor | Gọi `POST /extract` với domain không tồn tại (`https://nonexistent.invalid/post`) → trả lỗi có thông điệp rõ, không crash | P1 | High | NOT TESTED |
| **TC-20** | E. Network/External | Publish Live | Gọi `GET /api/publish/live-progress` trả JSON hợp lệ; gọi publish khi chưa có Bunny Key → báo lỗi rõ ràng | P1 | High | NOT TESTED |
| **TC-21** | F. Data Integrity | Persistence | Tạo website + bài viết → tắt hẳn server → khởi động lại trên cùng `POSTCMS_DATA_DIR` → kiểm tra 100% dữ liệu còn nguyên | P0 | Critical | NOT TESTED |
| **TC-22** | F. Data Integrity | Concurrency | Gửi 10 request `POST /articles/manual` đồng thời → kiểm tra không trùng `article_id`, đủ 10 bản ghi trong DB | P0 | Critical | NOT TESTED |
| **TC-23** | G. Security/RBAC | Authorization | Khi `WORKSPACE_ROLE = 'editor'`, gọi các API Admin (`/api/settings`, `/api/websites`, `DELETE /api/websites/:id`, `/api/publish/batch`, `/api/publish/run`, `/api/publish/retry`, `PUT /api/templates/:id`, `/api/migration/execute`, `/api/staticpress/export`, `/api/websites/:id/purge-cache`) → TẤT CẢ phải bị từ chối! | P0 | Critical | NOT TESTED |
| **TC-24** | G. Security/SSRF | Extractor | Gọi `assertSafeUrl` / `extract` với `http://127.0.0.1:3000`, `http://localhost`, `http://169.254.169.254/latest/meta-data/`, `http://[::1]/` → phải bị chặn | P0 | Critical | NOT TESTED |
| **TC-25** | G. Security/Path | Static Preview | Gọi `GET /api/templates/:id/static/../../data/cms.db` và URL-encoded `%2e%2e%2f` → phải trả 403/404, tuyệt đối không lộ `cms.db` | P0 | Critical | NOT TESTED |
| **TC-26** | G. Security/XSS | Template Render | Bài viết có `<script>alert("xss")</script>` trong Title, Excerpt, Author, Tag, SEO Title → HTML render ra phải escape sạch `&lt;script&gt;` và `\u003c` trong JSON-LD | P0 | Critical | NOT TESTED |
| **TC-27** | H. Performance | Scale 500 Posts | Chèn 500 bài viết vào 1 website → `GET /api/websites/:id/articles` < 500ms, `GET /api/websites` < 300ms, `preview-draft/post` < 1000ms | P2 | Medium | NOT TESTED |
| **TC-28** | I. UI/UX & SPA | Frontend Build | `GET /` trả HTML hợp lệ, CSS/JS bundle tồn tại HTTP 200, SVG brand assets (`/brand/favicon.svg`, `/brand/logo-light.svg`, `/brand/logo-dark.svg`) trả HTTP 200 | P2 | Medium | NOT TESTED |
| **TC-29** | G/A. Worker Core | Publisher Worker | Chạy toàn bộ 10 automated integration & security tests trong `publisher-worker` (`npm test`) | P0 | Critical | NOT TESTED |
| **TC-30** | E. External Live | Bunny / AI Live | Kiểm thử tạo Bunny Pull Zone thật & gọi AI API trả phí (không chạy để bảo vệ tài khoản thật) | P2 | Low | BLOCKED (No sandbox keys) |
