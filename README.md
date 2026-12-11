# PostCMS Studio — AI Newsroom + StaticPress + Bunny CDN

Hệ thống **Local-First Headless CMS & WordPress-to-Static Studio** chạy trên **Windows & macOS (Electron Desktop App)**, đồng bộ dữ liệu **Realtime qua Cloudflare D1** và xuất bản tốc độ cao lên **Bunny Storage + Bunny CDN** (hoặc GitHub).

```text
PostCMS Studio (Windows / macOS Desktop App — React + Hono + SQLite)
  ├── StaticPress Engine (Rust + Chrome CDP): Convert WordPress -> Static Local & Sync 2 chiều Bunny Storage
  ├── WP & Static Migration Center: Import bài viết giữ nguyên Slug & Yoast/RankMath SEO
  ├── AI Editorial & SEO Engine: Gemini / OpenAI / Anthropic / DeepSeek + Viết bài thủ công (Rich Paste)
  ├── Template Studio: Post / Card / Home Grid / News Archive + Live Preview + Bunny CDN CSS fallback
  ├── Cloudflare D1 Realtime Sync: Đồng bộ tức thì Websites, Bài viết, Templates, Tác giả giữa nhiều máy
  └── Cloudflare Publisher Worker (HMAC-SHA256) -> Bunny Storage & Bunny CDN (1-Click Provision + Purge Cache)
```

## Tải & Cài đặt (Windows & macOS)

Tải trực tiếp bộ cài đặt mới nhất tại **[GitHub Releases](https://github.com/TonyTaii/PostCMS/releases)**:
- **Windows (x64)**: `PostCMS-Studio-<ver>-win-x64-nsis.exe` hoặc `portable.exe`
- **macOS (Apple Silicon)**: `PostCMS-Studio-<ver>-mac-arm64.dmg` (lần đầu mở nếu macOS chặn: `xattr -cr "/Applications/PostCMS Studio.app"`)

Xem hướng dẫn chi tiết từng bước tại **[docs/HUONG_DAN_SU_DUNG.md](./docs/HUONG_DAN_SU_DUNG.md)**.

## Cấu trúc Repository

- `local-cms/` — Ứng dụng chính **PostCMS Studio** (Electron + Vite + React + Tailwind + Hono + Node 24 `node:sqlite` + Realtime D1 Sync).
- `staticpress-engine/` — Engine **StaticPress** viết bằng Rust + Chrome CDP (Convert WordPress → Static chuẩn SEO, upload/download đa luồng Bunny Storage).
- `publisher-worker/` — Cloudflare Worker (TypeScript strict, D1 + HMAC-SHA256) cho xuất bản hàng loạt lên Bunny Storage/CDN và đồng bộ Realtime D1 giữa nhiều máy.
- `packages/core/` — Thư viện chuẩn hóa Universal Content JSON, Validation, SEO/JSON-LD/Sitemap/Robots.
- `schemas/` — JSON Schemas (`CONTENT_SCHEMA.json`, `website.config.schema.json`).
- `docs/` — Tài liệu hướng dẫn sử dụng, kiến trúc, bảo mật, API và xử lý sự cố.
- `.github/workflows/release-desktop.yml` — Tự động build & phát hành bản cài đặt Windows + macOS khi đẩy tag `v*`.

## Chạy phát triển cục bộ (Dev)

```powershell
# 1. Biên dịch StaticPress Engine (Rust)
cd staticpress-engine
cargo build --release

# 2. Chạy PostCMS Studio (Web Dev hoặc Electron)
cd ../local-cms
npm install
npm run dev           # Web dev (http://localhost:5173 + API :3000)
npm run electron:dev  # Chạy bản Desktop Electron

# 3. Kiểm thử Cloudflare Publisher Worker
cd ../publisher-worker
npm install
npm test
```

## Tài liệu hướng dẫn & Kỹ thuật
1. [HUONG_DAN_SU_DUNG.md](./docs/HUONG_DAN_SU_DUNG.md) — **Hướng dẫn sử dụng toàn diện (Tiếng Việt)**
2. [CMS_SETUP_AND_OPERATIONS.md](./docs/CMS_SETUP_AND_OPERATIONS.md) — Cài đặt & Vận hành PostCMS Studio
3. [PUBLISHING_ARCHITECTURE.md](./docs/PUBLISHING_ARCHITECTURE.md) — Kiến trúc xuất bản & Đồng bộ Cloudflare D1
4. [PUBLISHER_API_SPEC.md](./docs/PUBLISHER_API_SPEC.md) — Đặc tả API `/api/v1/*` & HMAC-SHA256
5. [WORKER_DEPLOYMENT.md](./docs/WORKER_DEPLOYMENT.md) — Triển khai Cloudflare Publisher Worker & D1
6. [BATCH_PUBLISHING.md](./docs/BATCH_PUBLISHING.md) — Hướng dẫn xuất bản hàng loạt lên Bunny / GitHub
7. [SECURITY.md](./docs/SECURITY.md) — Bảo mật Secrets, HMAC, Replay Nonce, SSRF & Magic Bytes
8. [TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) — Xử lý sự cố thường gặp
9. [UNIVERSAL_CONTENT_SCHEMA.md](./docs/UNIVERSAL_CONTENT_SCHEMA.md) & [SEO_SPECIFICATION.md](./docs/SEO_SPECIFICATION.md)
10. [VALIDATION_RULES.md](./docs/VALIDATION_RULES.md), [FIELD_MAPPING_SPEC.md](./docs/FIELD_MAPPING_SPEC.md), [WEBSITE_ADAPTER_SPEC.md](./docs/WEBSITE_ADAPTER_SPEC.md)
