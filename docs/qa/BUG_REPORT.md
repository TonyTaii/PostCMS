# PostCMS Studio — Bug Report (QA Phase 5)

Tổng số lỗi thực tế phát hiện qua thực thi kiểm thử: **4 lỗi** (**2 P0 / Critical**, **2 P1 / High**). Toàn bộ 4 lỗi đã được phân tích nguyên nhân gốc và sửa dứt điểm.

---

## BUG-01: Editor có thể gọi trực tiếp 5 API quản trị nhạy cảm (RBAC Bypass)
- **Mức độ nghiêm trọng**: **P0 / Critical** (Security & Authorization)
- **Test Case phát hiện**: `TC-23`
- **Các bước tái hiện**:
  1. Thiết lập `WORKSPACE_ROLE = 'editor'` trong SQLite.
  2. Gửi request trực tiếp tới `POST /api/settings` (chứa `aiApiKey`, `publisherHmacSecret`), `PUT /api/templates/qa-site-1`, `POST /api/publish/run`, `POST /api/publish/retry`, `POST /api/migration/execute`.
- **Expected Result**: Toàn bộ phải bị từ chối bằng `assertAdmin(...)` (HTTP 4xx/5xx, `ok: false`).
- **Actual Result**: Cả 5 endpoint trả về `HTTP 200` và ghi đè dữ liệu/khóa bảo mật thành công.
- **Root Cause**: Các route trên trong [index.ts](file:///d:/PostCMS-v2/local-cms/server/index.ts) thiếu gọi `assertAdmin(...)` (chỉ mới chặn trên UI `SettingsView` / `App`).
- **Phạm vi ảnh hưởng**: Bất kỳ máy Editor nào đều có thể sửa template, đẩy publish queue, chạy migration hoặc ghi đè API key qua API trực tiếp.
- **Phương án sửa & Trạng thái**: Bổ sung `assertAdmin(...)` cho `POST /api/publish/run`, `POST /api/publish/retry`, `PUT /api/templates/:websiteId`, `POST /api/migration/execute`, `POST /api/staticpress/export`, và kiểm tra quyền Admin trong `POST /api/settings` khi có bất kỳ trường nào ngoài `authors`. **Trạng thái: FIXED & VERIFIED**.

---

## BUG-02: `POST /api/websites` chấp nhận `website_id` chứa ký tự Path Traversal (`../evil-site`)
- **Mức độ nghiêm trọng**: **P0 / Critical** (Security / Input Validation)
- **Test Case phát hiện**: `TC-08`
- **Các bước tái hiện**:
  1. Gửi `POST /api/websites` với `{ "website_id": "../evil-site", "website_name": "Evil" }`.
- **Expected Result**: Server từ chối với HTTP 400.
- **Actual Result**: Server trả về `HTTP 200` và lưu `../evil-site` vào bảng `websites`.
- **Root Cause**: `POST /api/websites` chỉ kiểm tra `!body.website_id?.trim()`, chưa kiểm tra ký tự hợp lệ của định danh được dùng làm tên thư mục (`data/media-cache/<website_id>`, `dist-sites/<website_id>`).
- **Phạm vi ảnh hưởng**: Nguy cơ ghi/đọc file ngoài thư mục dữ liệu khi build static hoặc cache media.
- **Phương án sửa & Trạng thái**: Validate `website_id` theo regex `/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/` và cấm `..` trong [index.ts](file:///d:/PostCMS-v2/local-cms/server/index.ts). **Trạng thái: FIXED & VERIFIED**.

---

## BUG-03: SPA Catch-all `app.get('*')` trả về `HTTP 200 index.html` cho các route `/api/*` không tồn tại hoặc bị normalize traversal
- **Mức độ nghiêm trọng**: **P1 / High** (API Correctness & Security Hygiene)
- **Test Case phát hiện**: `TC-25`
- **Các bước tái hiện**:
  1. Gửi `GET /api/templates/qa-site-1/static/../../data/cms.db` (fetch chuẩn hóa thành `/api/templates/data/cms.db`).
- **Expected Result**: Trả về `HTTP 404` JSON `{ ok: false, error: ... }`.
- **Actual Result**: Rơi xuống `app.get('*')` và trả về `HTTP 200` kèm `index.html` (mặc dù không lộ `cms.db`, nhưng khiến client/monitoring hiểu nhầm là thành công 200).
- **Root Cause**: Handler `app.get('*')` phục vụ SPA fallback chưa loại trừ prefix `/api/`.
- **Phương án sửa & Trạng thái**: Kiểm tra `if (reqPath.startsWith('/api/')) return c.json({ ok: false, error: ... }, 404)` ở đầu `app.get('*')` trong [index.ts](file:///d:/PostCMS-v2/local-cms/server/index.ts). **Trạng thái: FIXED & VERIFIED**.

---

## BUG-04: `POST /api/websites/:websiteId/articles/manual` không tự sinh `slug` từ `title` khi client không truyền `slug`
- **Mức độ nghiêm trọng**: **P1 / High** (Core Editorial & Publish Workflow)
- **Test Case phát hiện**: `TC-09` & `TC-13`
- **Các bước tái hiện**:
  1. Gửi `POST /api/websites/qa-site-1/articles/manual` với `{ "title": "Đường Đời 100% — \"Áo Ấm Mùa Đông\" & Dự Án Mới!" }` (không truyền `slug`).
  2. Gửi `POST /api/publish/batch` cho bài viết vừa tạo (đã chuyển `approved`).
- **Expected Result**: Bài viết tự có `slug = "duong-doi-100-ao-am-mua-dong-du-an-moi"` và vào Publish Queue thành công.
- **Actual Result**: `slug` bị lưu rỗng `""`, dẫn đến `createBatch` bỏ qua bài và trả `HTTP 400`.
- **Root Cause**: Endpoint `POST /articles/manual` lưu nguyên `body` mà chưa fallback `slugify(body.title)` khi `body.slug` rỗng.
- **Phương án sửa & Trạng thái**: Tự động sinh `slug = slugify(body.title)` khi `!rest.slug?.trim() && body.title?.trim()` trong [index.ts](file:///d:/PostCMS-v2/local-cms/server/index.ts). **Trạng thái: FIXED & VERIFIED**.
