# PostCMS Studio — Master Test Plan (QA Phase 1–3)

- **Ngày lập kế hoạch**: 2026-12-15
- **Phạm vi sản phẩm**: `PostCMS-v2` gồm:
  - `local-cms` v1.2.1 (Node.js 22+ `node:sqlite`, Hono API Server, React 19 + Vite 6 + Tailwind CSS v4, Electron 45)
  - `publisher-worker` v1.1.0 (Cloudflare Workers + D1 + Bunny Storage + HMAC-SHA256 Auth + Cron Scheduler)
- **Nguyên tắc kiểm thử**:
  - **100% cô lập dữ liệu**: Không đọc/ghi/xóa dữ liệu production tại `local-cms/data/cms.db`. Toàn bộ test chạy trên thư mục tạm `POSTCMS_DATA_DIR=<tempDir>` và port riêng (`127.0.0.1:3099`).
  - **Không gọi API ngoài gây rủi ro**: Không thực thi xóa/ghi thật lên Bunny Production, AI API trả phí hay Cloudflare D1 thật. Các test case yêu cầu key/dịch vụ ngoài sẽ đánh dấu `BLOCKED` kèm lý do rõ ràng nếu không có môi trường sandbox.
  - **Risk-Based Testing**: Ưu tiên kiểm thử theo công thức `Rủi ro = Xác suất xảy ra × Mức độ ảnh hưởng` (`P0/Critical` → `P1/High` → `P2/Medium` → `P3/Low`).

---

## 1. Kết quả Phase 1 — Khảo sát Ứng dụng (Application Discovery)

### 1.1 Kiến trúc & Dependencies
| Thành phần | Công nghệ | Lưu trữ / Tích hợp |
| :--- | :--- | :--- |
| Local CMS Backend | TypeScript 5.8, Hono 4.7, `@hono/node-server`, Node.js built-in `node:sqlite` (WAL mode) | `data/cms.db` (hỗ trợ `POSTCMS_DATA_DIR`), `data/media-cache/`, `dist-sites/` |
| Local CMS Frontend | React 19, Vite 6, Tailwind CSS v4 (Claymorphism Light/Dark), Lucide React | SPA bundle `dist/`, gọi `/api/*` |
| Desktop Packaging | Electron 45 + `electron-builder` (NSIS/Portable Win, DMG/ZIP Mac) | Bundle `dist/` + `dist-server/server.mjs` + Rust `StaticPress` binary |
| Publisher Worker | Cloudflare Workers, D1 SQLite, Web Crypto (HMAC-SHA256 + AES-256-GCM) | 10 unit/integration tests sẵn có (`tests/publisher-worker.test.ts`) |

### 1.2 Bản đồ Chức năng & Điểm rủi ro cao (Risk Matrix)
| Module | Rủi ro chính cần kiểm thử sâu | Mức độ |
| :--- | :--- | :--- |
| **Security & RBAC (`assertAdmin`)** | Tài khoản `editor` gọi trực tiếp API nhạy cảm (`/api/settings`, `/api/websites/:id/purge-cache`, `/api/templates/:id`, `/api/migration/execute`, `/api/staticpress/export`, `/api/publish/run`) | **P0 / Critical** |
| **Path Traversal & SSRF & XSS** | `GET /api/templates/:id/static/*` đọc file ngoài thư mục; `POST /api/websites/:id/articles/import` hoặc `extract` gọi localhost/metadata IP; HTML/JSON-LD bị chèn `<script>` | **P0 / Critical** |
| **Data Integrity & Concurrency** | Race condition tạo trùng `article_id` khi gọi đồng thời; mất dữ liệu sau khi restart server; lỗi khi `website_id` chứa ký tự đặc biệt/rỗng | **P0 / Critical** |
| **Editorial & Validation Pipeline** | Import URL rỗng/lỗi; tạo/sửa/xóa bài viết; Unicode tiếng Việt có dấu & slugify; `blocks_json` hỏng; auto-transition `draft → approved` | **P1 / High** |
| **Template Preview & SEO Head** | `POST /api/templates/:id/preview-draft/post` với `articleOverride`; đầy đủ thẻ Google/Facebook/X/LinkedIn + `BreadcrumbList` + URL ảnh tuyệt đối | **P1 / High** |
| **Publish Queue & Live Progress** | Tạo batch, hủy job chờ (`POST /api/publish/cancel`), đọc `GET /api/publish/live-progress`, xử lý lỗi khi thiếu Bunny Key / Worker URL | **P1 / High** |
| **Publisher Worker Core** | HMAC, replay protection, IPv4/IPv6/redirect SSRF, fake image guard, lock conflict, D1 sync round-trip | **P0 / Critical** |
| **Performance & Scale** | 500+ bài viết trong 1 website: thời gian phản hồi danh sách bài, thống kê websites, preview template | **P2 / Medium** |
| **UI/UX & SPA Delivery** | Tải trang chủ SPA, asset SVG/CSS/JS, fallback route, Dark/Light tokens, không lỗi runtime | **P2 / Medium** |

---

## 2. Chiến lược & Môi trường Kiểm thử (Phase 4)

1. **Suite 1 — Publisher Worker Regression (`publisher-worker`)**:
   - Chạy trực tiếp `npm run typecheck && npm test` (10 integration/security tests).
2. **Suite 2 — Local CMS Automated QA & Exploratory Suite (`local-cms/tests/qa-suite.test.ts`)**:
   - Khởi chạy thật `local-cms` server trên port cô lập với `POSTCMS_DATA_DIR=<os.tmpdir()/postcms-qa-...>`.
   - Thực thi toàn bộ 30 Test Cases thuộc 9 nhóm (A–I): Normal Usage, Invalid Input, User Mistakes, Boundary Conditions, Network/External Errors, Data Integrity & Restart Persistence, Security/RBAC/XSS/SSRF/Path Traversal, Performance (500 articles), và UI/SPA Delivery.
3. **Suite 3 — Static Build & Type Safety**:
   - Chạy `npm run typecheck && npm run build:all` cho `local-cms`.

---

## 3. Tiêu chí Đạt / Không đạt (Exit Criteria)
- **0 lỗi P0 (Critical)** mở chưa khắc phục.
- **0 lỗi P1 (High)** mở chưa khắc phục (trừ trường hợp `BLOCKED` do không có credential thật bên thứ ba).
- **100% regression tests** (`publisher-worker` + `local-cms` QA suite) PASS sau khi vá lỗi.
- Dữ liệu production (`local-cms/data/cms.db`) nguyên vẹn 100%.
