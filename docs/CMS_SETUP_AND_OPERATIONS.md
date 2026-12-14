# Cài đặt, Vận hành & Phát hành — PostCMS Studio (Runbook)

Tài liệu này là sổ tay vận hành nhanh dành cho **Admin / DevOps / Developer** quản trị hệ thống **PostCMS Studio** (Electron Desktop App + StaticPress Rust Engine + Cloudflare Publisher Worker & D1 + Bunny CDN). Xem hướng dẫn thao tác chi tiết cho biên tập viên tại [HUONG_DAN_SU_DUNG.md](./HUONG_DAN_SU_DUNG.md).

---

## 1. Danh sách thành phần cần quản trị

| Thành phần | Công nghệ | Nơi chạy | Trách nhiệm chính |
| :--- | :--- | :--- | :--- |
| **PostCMS Studio (`local-cms/`)** | Electron, React 19, Vite, Hono, Node 24 `node:sqlite` | Máy Windows / macOS | Giao diện biên tập, SQLite cục bộ, D1 Sync client, AI Editorial, Template Studio & AI Crawler |
| **StaticPress Engine (`staticpress-engine/`)** | Rust, Tokio, Chrome CDP (`chromiumoxide`), `eframe` | Đóng gói kèm Desktop (`bin/StaticPress`) | Crawl & convert WordPress → Static HTML, đồng bộ đa luồng Bunny Storage (SHA-256) |
| **Publisher Worker (`publisher-worker/`)** | Cloudflare Worker (TS strict, `api_version 1.1`) | Cloudflare Edge | Xác thực HMAC-SHA256, Publish/Adopt/Finalize, quản lý Bunny Key mã hóa, D1 Realtime Sync API |
| **Cloudflare D1 (`postcms-publisher-db`)** | SQLite phân tán trên Cloudflare | Cloudflare | Lưu `published_articles`, `publish_jobs`, `website_configs`, `website_locks`, `replay_nonces`, `cms_sync_records` + `cms_sync_meta` |
| **Bunny.net** | Storage Zone + Pull Zone CDN | Bunny Edge | Host file tĩnh, ảnh `/media/*` & `/wp-content/*`, Custom Domain + Free SSL/HTTPS |

---

## 2. Thiết lập hệ thống từ đầu (Checklist cho Admin)

### Bước 1: Triển khai Cloudflare Publisher Worker & D1
```powershell
cd publisher-worker
npm install
npm run typecheck
npm test

# Tạo D1 (nếu chưa có) và dán database_id vào wrangler.toml
npx wrangler d1 create postcms-publisher-db
npx wrangler d1 migrations apply postcms-publisher-db --remote

# Cài Secrets bắt buộc
npx wrangler secret put PUBLISHER_HMAC_SECRET   # chuỗi ngẫu nhiên >= 32 ký tự
npx wrangler secret put BUNNY_ACCOUNT_API_KEY   # lấy từ Bunny Dashboard -> Account -> API

# Deploy lên Cloudflare
npx wrangler deploy
```
Xác nhận Worker hoạt động: mở `https://<your-worker>.workers.dev/api/v1/health` → phải trả về `"ok": true, "api_version": "1.1", "persistence": "d1"`.

### Bước 2: Cài đặt & kết nối máy Admin
1. Tải bản cài đặt mới nhất từ GitHub Releases (hoặc build local).
2. Vào **Cài đặt & Keys**, điền:
   - `Publisher Worker URL` + `Publisher HMAC Secret` → bấm **Kiểm tra Worker** (`200 OK`).
   - `AI Provider` + `AI API Key` + `AI Model`.
   - `Bunny Account API Key`.
   - Danh sách **Tác giả / Admin**.
3. Nếu đã có dữ liệu cũ trong máy, bấm **⬆ Đẩy toàn bộ dữ liệu máy này lên D1 (Lần đầu)**.

### Bước 3: Mời thành viên nhóm (Windows & macOS)
1. Trên máy Admin: vào **Cài đặt & Keys** → tạo **Mã mời Workspace** (`POSTCMS-WS1-...`).
2. Trên máy thành viên: mở **PostCMS Studio** → dán mã mời trong **Onboarding Wizard** → tự đồng bộ toàn bộ Websites, Bài viết, Template, Tác giả.
3. Thành viên tự nhập `AI API Key` cá nhân (nếu dùng AI) và có thể viết bài, xem preview (qua Bunny CDN CSS fallback), xuất bản ngay mà không cần tải thư mục Static Local.

---

## 3. Quy trình kiểm thử & bảo trì cho Developer

### Chạy phát triển cục bộ
```powershell
# 1. Build StaticPress Engine (Rust)
cd staticpress-engine
cargo build --release

# 2. Kiểm tra & chạy Local CMS
cd ../local-cms
npm install
npm run typecheck
npm run dev           # Web dev (Vite :5173 + API :3000)
npm run electron:dev  # Chạy bản Desktop Electron

# 3. Kiểm tra Publisher Worker
cd ../publisher-worker
npm run typecheck
npm test
```

### Quy tắc trước khi commit / push
- `cd local-cms && npm run typecheck` phải pass **0 lỗi**.
- `cd publisher-worker && npm run typecheck && npm test` phải pass **100%**.
- Không commit file dữ liệu cục bộ (`local-cms/data/`, `local-cms/dist-sites/`, `local-cms/dist-server/`, `local-cms/release/`, `staticpress-engine/target/`, `.env*`).

---

## 4. Phát hành bản Desktop tự động (CI/CD)

Workflow [`.github/workflows/release-desktop.yml`](../.github/workflows/release-desktop.yml) tự động chạy trên GitHub Actions (matrix `windows-latest` + `macos-latest`):
1. Biên dịch `StaticPress` (Rust release).
2. Chạy `npm ci`, `npm run typecheck`, `npm run build:all` trong `local-cms/`.
3. Đóng gói Electron (`NSIS + Portable` cho Windows x64, `DMG + ZIP` cho macOS arm64).
4. Đăng tự động lên **GitHub Releases** kèm Release Notes.

Cách tạo bản phát hành mới:
```powershell
# Cập nhật version trong local-cms/package.json (nếu cần), commit, rồi tạo tag:
git tag v1.2.2
git push origin v1.2.2
```
*(Có thể chạy build thử không tạo Release bằng cách vào tab **Actions → Release PostCMS Desktop → Run workflow**).*

### Ký số ứng dụng Desktop (Code Signing — Tùy chọn)
Workflow đã sẵn sàng tự động ký số khi bạn thêm các GitHub Repository Secrets sau (nếu chưa thêm, bản build vẫn chạy không ký số bình thường):
- **Windows (Authenticode)**: `WIN_CSC_LINK` (file `.pfx` base64 hoặc URL) và `WIN_CSC_KEY_PASSWORD`.
- **macOS (Apple Developer ID + Notarization)**: `MAC_CSC_LINK` (file `.p12` base64), `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

---

## 5. Sao lưu & Khôi phục

| Dữ liệu | Vị trí | Cách sao lưu / khôi phục |
| :--- | :--- | :--- |
| **SQLite cục bộ** | Dev: `local-cms/data/cms.db`<br>Win: `%APPDATA%\postcms-local-cms\data\cms.db`<br>Mac: `~/Library/Application Support/postcms-local-cms/data/cms.db` | Copy định kỳ `cms.db` lên cloud storage. Khi chuyển máy, chỉ cần đặt lại file hoặc dùng **D1 Sync** để kéo lại dữ liệu. |
| **Cloudflare D1** | `postcms-publisher-db` | Export snapshot bằng `npx wrangler d1 export postcms-publisher-db --remote --output=backup.sql`. |
| **Static Site** | Bunny Storage Zone | Luôn có bản gốc trên Bunny Storage; có thể kéo về bất kỳ máy nào bằng nút **⬇ Kéo Static từ Bunny về Local**. |
