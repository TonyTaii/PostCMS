# PostCMS — Google Sheets CMS + AI Newsroom

Hệ thống **Universal Headless CMS Content & SEO Distribution** tuân thủ đầy đủ hợp đồng kỹ thuật trong [intrucsions.md](./intrucsions.md).

```text
Google Sheets CMS (8 sheets + AI NEWSROOM menu & sidebars)
  → AI Content Engine (OpenAI / Anthropic / Gemini / DeepSeek)
  → AI Image Processing (License check + Cloudflare Worker WebP)
  → Universal Content JSON (schemaVersion 1.0.0)
  → Validation Engine (ERROR / WARNING / SUGGESTION)
  → Authenticated Website Preview (Real site template, noindex)
  → GitHub Atomic Commit (JSON + Images in 1 commit)
  → Cloudflare Pages Deployment Tracking
  → Website Adapter (Next.js / Static HTML/CSS/JS / Any frontend)
```

## Cấu trúc Repository

- `schemas/` — Single Source of Truth JSON Schemas (`CONTENT_SCHEMA.json`, `website.config.schema.json`).
- `docs/` — Toàn bộ 10 tài liệu đặc tả kiến trúc, SEO, Adapter, Field Mapping, Validation, Publishing và Hướng dẫn cài đặt/vận hành.
- `packages/core/` — Thư viện JS dùng chung: Schema Validator, Content/SEO Validator, Sanitizer/SSRF Guard, Universal JSON Generator, Field Mapper, SEO/JSON-LD/Sitemap/Robots Builder, HMAC Preview Token.
- `apps-script/` — Mã nguồn Google Apps Script cho Google Sheets CMS (8 sheets, Custom Menu `AI NEWSROOM`, Sidebars, AI Provider Adapters, Media Orchestrator, Preview Client, GitHub Git Data API Atomic Publisher, Cloudflare Pages Tracker).
- `worker/` — Cloudflare Worker cho SSRF-safe URL Extraction, tối ưu ảnh WebP và lưu trữ Draft Preview có TTL ngắn.
- `publisher-worker/` — Cloudflare Worker (TypeScript strict, D1 + HMAC-SHA256) cho **Batch Static Publishing Engine** xuất bản hàng loạt bài viết Static HTML/CSS/JS lên Bunny Storage & Bunny CDN (hỗ trợ multi-website độc lập, idempotency, serialized Finalize).
- `examples/nextjs-site/` — Ví dụ tích hợp Next.js (giao diện dark-slate tech magazine, Metadata API, JSON-LD, sitemap, robots, Preview Route).
- `examples/static-site/` — Ví dụ tích hợp Static HTML/CSS/JS (giao diện báo giấy cổ điển hoàn toàn khác biệt, build-time SSG pre-render, JSON-LD, sitemap, robots, Pages Function Preview).
- `tests/` — Bộ kiểm thử tự động end-to-end (`node --test`).

## Kiểm thử nhanh tại máy cục bộ

```bash
npm install
npm test
npm run build:static-example
npm run validate:sample
```

## Tài liệu kỹ thuật
1. [UNIVERSAL_CONTENT_SCHEMA.md](./docs/UNIVERSAL_CONTENT_SCHEMA.md) & [CONTENT_SCHEMA.json](./schemas/CONTENT_SCHEMA.json)
2. [SEO_SPECIFICATION.md](./docs/SEO_SPECIFICATION.md)
3. [WEBSITE_ADAPTER_SPEC.md](./docs/WEBSITE_ADAPTER_SPEC.md)
4. [WEBSITE_PROFILE_SPEC.md](./docs/WEBSITE_PROFILE_SPEC.md)
5. [FIELD_MAPPING_SPEC.md](./docs/FIELD_MAPPING_SPEC.md)
6. [PUBLISHING_WORKFLOW.md](./docs/PUBLISHING_WORKFLOW.md)
7. [VALIDATION_RULES.md](./docs/VALIDATION_RULES.md)
8. [INTEGRATION_GUIDE_NEXTJS.md](./docs/INTEGRATION_GUIDE_NEXTJS.md)
9. [INTEGRATION_GUIDE_STATIC_WEBSITE.md](./docs/INTEGRATION_GUIDE_STATIC_WEBSITE.md)
10. [CMS_SETUP_AND_OPERATIONS.md](./docs/CMS_SETUP_AND_OPERATIONS.md)
11. [PUBLISHING_ARCHITECTURE.md](./docs/PUBLISHING_ARCHITECTURE.md) — Kiến trúc Batch Static Publishing Engine
12. [PUBLISHER_API_SPEC.md](./docs/PUBLISHER_API_SPEC.md) — Đặc tả API `/api/v1/*` & HMAC-SHA256
13. [WORKER_DEPLOYMENT.md](./docs/WORKER_DEPLOYMENT.md) — Hướng dẫn triển khai Cloudflare Publisher Worker & D1
14. [BATCH_PUBLISHING.md](./docs/BATCH_PUBLISHING.md) — Hướng dẫn xuất bản hàng loạt trên Google Sheets
15. [SECURITY.md](./docs/SECURITY.md) — Bảo mật Secrets, HMAC, Replay Nonce, SSRF & Magic Bytes
16. [TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) — Xử lý sự cố Batch Publishing & Worker
