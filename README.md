# PostCMS Studio — AI Newsroom, StaticPress & Bunny CDN Platform

**PostCMS Studio** là hệ thống **Local-First Headless CMS & WordPress-to-Static Studio** chạy trên **Windows & macOS (Electron Desktop App)**, đồng bộ dữ liệu **Realtime nhiều máy qua Cloudflare D1**, hỗ trợ **AI Biên tập & SEO**, **Template Studio + AI Template Crawler**, và xuất bản tĩnh tốc độ cao lên **Bunny Storage + Bunny CDN** (hoặc GitHub).

---

## Tính năng nổi bật

| Nhóm tính năng | Mô tả chi tiết |
| :--- | :--- |
| **⚡ StaticPress Engine (Rust + Chrome CDP)** | Chuyển đổi toàn bộ website WordPress (Elementor, Flatsome, Gutenberg...) sang Static HTML/CSS/JS chuẩn SEO, xuất đường dẫn gốc `/wp-content/...`, đồng bộ 2 chiều Bunny Storage (Upload Full / Incremental Pull theo SHA-256). |
| **🧭 Onboarding Wizard & Team Workspace** | Khởi tạo nhanh hoặc tham gia nhóm 1 chạm bằng **Mã mời Workspace** (`POSTCMS-WS1-...`), tự động kéo toàn bộ Websites, Bài viết, Templates, Tác giả từ Cloud D1 và ưu tiên tải CSS/ảnh trực tiếp từ Bunny CDN. |
| **☁ Cloudflare D1 Realtime Sync** | Đồng bộ 2 chiều nhiều máy Windows/macOS dựa trên **monotonic sequence cursor (`seq`)** và `sync_outbox` cục bộ. Giữ riêng đường dẫn thư mục Static theo từng hệ điều hành và giữ bí mật API keys hoàn toàn cục bộ. |
| **👥 Quản lý User, Phân quyền 4 vai trò & Audit Log (v1.4.2)** | Đăng nhập Email + Mật khẩu băm `scrypt` (rate-limit 5 lần/phút), phân quyền 4 vai trò (`Admin`, `Trưởng ban biên tập`, `Editor`, `Viewer`) + giới hạn từng Website, mã hóa **AES-256-GCM** cho API keys cục bộ, Mã mời `POSTCMS-WS2` ký HMAC-SHA256 (hạn 24h), gắn dấu vết `created_by/updated_by/approved_by/published_by` & đồng bộ **Audit Log** qua D1. |
| **✍️ AI Editorial, Upload Ảnh & Version History** | Nhập URL thông minh (chặn logo Header/Footer kể cả UUID, AI kiểm định ảnh Featured), **Upload ảnh cục bộ & dán `Ctrl+V`** (magic-bytes check), **Auto-save 5s + Unsaved/Close guard**, **Lịch sử 10 phiên bản + khôi phục 1-click**, **Nhân bản đa site**, **Bulk Edit**, **Thùng rác 30 ngày + Unpublish Bunny CDN**, và phím tắt `Ctrl+K` / `Ctrl+S`. |
| **🔄 WP & Static Migration Center (3 nguồn)** | Tách bạch 3 mục: **Crawl Trang Tin tức Website bất kỳ** (hỗ trợ Next.js/SPA + Sitemap lọc ngôn ngữ + AI Guard kiểm soát RPM/TPM/RPD), **Từ WordPress / Static Local** (`/wp-json/`, URL lẻ, thư mục Local), và **Từ Bunny Storage** (Adopt giữ HTML gốc). |
| **🎨 Template Studio & AI Template Crawler** | Tách rõ **Kiểu bố cục (Layout Preset)** & **Mẫu đã lưu (Saved Snapshots)** (tự bảo vệ Header/Footer/CSS khi gán chéo site), quy trình 3 bước, **AI Template Crawler từ URL** và xem thử Responsive độc lập từng tab. |
| **🔄 In-App Self-Updater & Claymorphism Dark/Light UI** | Giao diện Warm Claymorphism + Dark/Light Mode, hiển thị phiên bản và tự kiểm tra/cập nhật ứng dụng trực tiếp trong app (Git fast-forward hoặc tải bộ cài GitHub Releases). |
| **🚀 Bunny 1-Click & Batch Publisher** | Tự động tạo Storage Zone + Pull Zone CDN bằng Bunny Account API Key, quản lý **Custom Domain + Free SSL/HTTPS**, xuất bản hàng loạt qua Cloudflare Worker ký **HMAC-SHA256**, tự cập nhật Sitemap/Index/Robots và **Purge Cache 1-Click**. |

---

## Kiến trúc tổng quan

```mermaid
flowchart LR
  APP["PostCMS Studio\n(Electron + React + Hono + SQLite)"]
  SP["StaticPress Engine\n(Rust + Chrome CDP)"]
  CW["Cloudflare Publisher Worker\n(TypeScript + HMAC-SHA256)"]
  D1[("Cloudflare D1\nIndex, Locks, Sync Seq")]
  BS["Bunny Storage\n(Per-Website Zone)"]
  CDN["Bunny CDN\n(Pull Zone + Custom SSL)"]

  APP <--> SP
  APP -- "HMAC-SHA256\nPublish / Adopt / D1 Sync" --> CW
  CW <--> D1
  SP -- "Full Upload / SHA-256 Pull" --> BS
  CW -- "PUT HTML + /media/* + Finalize" --> BS
  BS --> CDN
  CW -- "Purge Cache" --> CDN
```

---

## Cấu trúc Repository

```text
PostCMS/
├── local-cms/                  # Ứng dụng chính PostCMS Studio (Electron + Vite + React 19 + Hono + node:sqlite)
│   ├── client/src/             # Giao diện React (Dashboard, Project, Websites, StaticPress, Template Studio, Migration, Settings)
│   ├── server/                 # Hono API Server, SQLite schema, D1 Sync, AI Editorial, Template Crawler, Publisher Client
│   └── electron/main.mjs       # Electron main process (đóng gói Windows NSIS/Portable & macOS DMG/ZIP)
├── staticpress-engine/         # Engine Rust + Chrome CDP (CLI & GUI) convert WordPress -> Static & đồng bộ Bunny/GitHub
├── publisher-worker/           # Cloudflare Worker (TypeScript strict, api_version 1.1) + D1 migrations (0001..0005)
├── packages/core/              # Thư viện chuẩn hóa Universal Content JSON, Validation, SEO/JSON-LD/Sitemap/Robots
├── schemas/                    # JSON Schemas (CONTENT_SCHEMA.json, website.config.schema.json)
├── examples/                   # Mẫu tích hợp Next.js & Static Website
├── apps-script/ & worker/      # Tiện ích Google Sheets Newsroom & Preview Worker (legacy/optional)
├── docs/                       # Tài liệu hướng dẫn sử dụng, kiến trúc, API, triển khai và xử lý sự cố
└── .github/workflows/          # GitHub Actions tự động build & phát hành bản cài đặt Windows + macOS khi push tag v*
```

---

## Tải & Cài đặt nhanh (Windows & macOS)

Tải bộ cài đặt mới nhất tại **[GitHub Releases](https://github.com/TonyTaii/PostCMS/releases)** (không cần cài Node.js hay Rust):

- **Windows (x64)**: `PostCMS-Studio-<ver>-win-x64-nsis.exe` (bộ cài đặt) hoặc `PostCMS-Studio-<ver>-win-x64-portable.exe` (chạy ngay).
- **macOS (Apple Silicon arm64)**: `PostCMS-Studio-<ver>-mac-arm64.dmg` → kéo vào **Applications**.
  - Lần đầu mở nếu macOS chặn app chưa ký Apple Developer Certificate, chạy 1 lần trong Terminal:
    ```bash
    xattr -cr "/Applications/PostCMS Studio.app"
    ```

Xem hướng dẫn thao tác từng bước tại **[docs/HUONG_DAN_SU_DUNG.md](./docs/HUONG_DAN_SU_DUNG.md)**.

---

## Chạy phát triển cục bộ (Developer Quick Start)

### Yêu cầu môi trường
- **Node.js 24+** (có sẵn module `node:sqlite`)
- **Rust stable / Cargo** (để biên dịch `staticpress-engine`)
- **Google Chrome** hoặc **Microsoft Edge** (dùng cho StaticPress & AI Template Crawler)

### Khởi chạy
```powershell
# 1. Biên dịch StaticPress Engine (Rust release)
cd staticpress-engine
cargo build --release

# 2. Chạy PostCMS Studio (Web Dev hoặc Electron Desktop)
cd ../local-cms
npm install
npm run typecheck
npm run dev           # Web dev: Vite http://localhost:5173 + Hono API :3000
npm run electron:dev  # Chạy bản Desktop Electron

# 3. Kiểm thử & triển khai Cloudflare Publisher Worker
cd ../publisher-worker
npm install
npm run typecheck
npm test
npx wrangler deploy
```

### Phát hành bản Desktop mới (CI/CD)
Đẩy tag theo định dạng `v*` để GitHub Actions tự build cả Windows & macOS và tạo GitHub Release:
```powershell
git tag v1.2.2
git push origin v1.2.2
```

---

## Danh mục tài liệu

| Tài liệu | Nội dung |
| :--- | :--- |
| [docs/HUONG_DAN_SU_DUNG.md](./docs/HUONG_DAN_SU_DUNG.md) | **Hướng dẫn sử dụng toàn diện (Tiếng Việt)** — từ cài đặt, Convert WP, Bunny 1-Click, Template Studio, AI Crawler, Migration đến làm việc nhóm nhiều máy |
| [docs/CMS_SETUP_AND_OPERATIONS.md](./docs/CMS_SETUP_AND_OPERATIONS.md) | Sổ tay cài đặt, vận hành, sao lưu và phát hành (DevOps Runbook) |
| [docs/PUBLISHING_ARCHITECTURE.md](./docs/PUBLISHING_ARCHITECTURE.md) | Kiến trúc xuất bản, đồng bộ D1 monotonic `seq`, cô lập đa website |
| [docs/PUBLISHER_API_SPEC.md](./docs/PUBLISHER_API_SPEC.md) | Đặc tả đầy đủ API `/api/v1/*` (`v1.1`), HMAC-SHA256, mã lỗi |
| [docs/WORKER_DEPLOYMENT.md](./docs/WORKER_DEPLOYMENT.md) | Hướng dẫn tạo D1, chạy migrations `0001..0005`, cấu hình Secrets & deploy Worker |
| [docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) | Bảng chẩn đoán & xử lý sự cố theo từng nhóm lỗi |
| [docs/SECURITY.md](./docs/SECURITY.md) | Cơ chế bảo mật: HMAC-SHA256, Replay Nonce, AES-256-GCM, SSRF & Magic Bytes |
| [docs/BATCH_PUBLISHING.md](./docs/BATCH_PUBLISHING.md) | Quy trình xuất bản hàng loạt lên Bunny CDN / GitHub |
| [docs/UNIVERSAL_CONTENT_SCHEMA.md](./docs/UNIVERSAL_CONTENT_SCHEMA.md) & [docs/SEO_SPECIFICATION.md](./docs/SEO_SPECIFICATION.md) | Chuẩn dữ liệu bài viết JSON & quy chuẩn SEO / JSON-LD / Sitemap |
| [local-cms/README.md](./local-cms/README.md) & [publisher-worker/README.md](./publisher-worker/README.md) | Tài liệu nhanh cho từng package chính |

---

## Tác giả & Liên hệ

- **Tác giả**: **TonyTaii**
- **Email**: [nttai.v@gmail.com](mailto:nttai.v@gmail.com)
- **GitHub**: [https://github.com/TonyTaii](https://github.com/TonyTaii)
- **Repository**: [https://github.com/TonyTaii/PostCMS](https://github.com/TonyTaii/PostCMS)
- **Bản phát hành (Releases)**: [https://github.com/TonyTaii/PostCMS/releases](https://github.com/TonyTaii/PostCMS/releases)
