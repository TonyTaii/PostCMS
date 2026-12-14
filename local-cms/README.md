# PostCMS Studio (`local-cms`)

Ứng dụng trung tâm của **PostCMS Studio** (Electron + Vite + React 19 + Tailwind CSS v4 + Hono + Node 24 `node:sqlite`), chạy được dưới dạng **Desktop App (Windows & macOS)** hoặc **Local Web App**.

---

## Cấu trúc thư mục

```text
local-cms/
├── electron/
│   └── main.mjs                 # Electron main process (single-instance lock, auto-spawn Hono bundle, StaticPress binary path)
├── client/src/
│   ├── App.tsx                  # Shell điều hướng chính (Dashboard, Project, Websites, StaticPress, Templates, Migration, Batches, Logs, Settings)
│   ├── api.ts                   # Typed HTTP client gọi Hono local API
│   └── components/
│       ├── OnboardingWizard.tsx # Wizard khởi tạo / tham gia nhóm bằng Mã mời Workspace (POSTCMS-WS1-...)
│       ├── WebsitesView.tsx     # Quản lý Website, 1-Click Bunny Auto, Custom Domain + SSL/HTTPS
│       ├── StaticPressView.tsx  # Giao diện điều khiển StaticPress Rust (Export WP, Live Preview, Upload/Download Bunny)
│       ├── TemplateStudioView.tsx # Quy trình 3 bước Template Studio + AI Template Crawler từ URL + Responsive Preview
│       ├── MigrationView.tsx    # Quét & nhập bài viết cũ giữ nguyên Slug & Yoast/RankMath SEO
│       ├── ArticleModal.tsx     # Trình biên tập bài viết (Smart Rich Paste, AI Rewrite, SEO, Author, Blocks)
│       └── SettingsView.tsx     # Cấu hình AI Providers, Worker URL/HMAC, Bunny Account Key, Authors, Workspace Invite Token
└── server/
    ├── index.ts                 # Hono REST API server + static client serving
    ├── db.ts                    # SQLite schema (node:sqlite), mutation events, sync_outbox
    ├── types.ts                 # Shared TypeScript types & default prompts
    └── services/
        ├── ai.ts                # Adapter Gemini / OpenAI / Anthropic / DeepSeek
        ├── d1sync.ts            # Cloudflare D1 Realtime Sync (monotonic seqCursor, outbox flush, Workspace Invite Token)
        ├── editorial.ts         # AI viết bài, rewrite theo tone, sinh SEO metadata
        ├── extractor.ts         # Trích xuất nội dung & hình ảnh từ URL nguồn (kèm SSRF guard)
        ├── migration.ts         # Quét sitemap / HTML tĩnh & migrate bài viết
        ├── publisher.ts         # Ký HMAC-SHA256 gọi Publisher Worker, Batch queue, Bunny API
        ├── staticpress.ts       # Spawn StaticPress binary, log stream, Local Preview Server (127.0.0.1:4173)
        ├── templateCrawler.ts   # Crawl giao diện từ URL (Headless Chrome / fetch) + AI tổng hợp HTML template
        ├── templates.ts         # Quản lý preset, trích mẫu từ Local/Bunny, render preview & build local static
        └── universal.ts         # Tạo Universal Content JSON & kiểm định validation
```

---

## Lệnh phát triển & đóng gói

Yêu cầu **Node.js 24+** (có sẵn `node:sqlite`).

```powershell
cd local-cms
npm install

# Kiểm tra TypeScript (bắt buộc pass 0 lỗi trước khi build/commit)
npm run typecheck

# Chạy phát triển Web (Vite :5173 + Hono API :3000)
npm run dev

# Build client + server bundle rồi chạy bản web production (http://127.0.0.1:3000)
npm run build:all
npm start

# Chạy cửa sổ Desktop Electron (dev)
npm run electron:dev

# Đóng gói bản cài đặt Desktop (yêu cầu đã cargo build --release trong ../staticpress-engine)
npm run electron:build:win    # Windows x64 (.exe NSIS + Portable)
npm run electron:build:mac    # macOS arm64 (.dmg + .zip)
```

---

## Vị trí lưu trữ dữ liệu & cơ chế đồng bộ

| Chế độ chạy | Đường dẫn Database (`cms.db`) | Thư mục Static Local |
| :--- | :--- | :--- |
| **Web / Dev mode** | `local-cms/data/cms.db` | `local-cms/dist-sites/<website_id>` |
| **Desktop Windows** | `%APPDATA%\postcms-local-cms\data\cms.db` | `%APPDATA%\postcms-local-cms\dist-sites\<website_id>` |
| **Desktop macOS** | `~/Library/Application Support/postcms-local-cms/data/cms.db` | `~/Library/Application Support/postcms-local-cms/dist-sites/<website_id>` |

- **Được đồng bộ Realtime qua Cloudflare D1**: `websites`, `articles`, `website_templates` (không gồm `static_folder_path`), `saved_templates`, và các shared settings (`AUTHORS_JSON`, prompts, ngôn ngữ/tone mặc định, cấu hình AI provider/model).
- **Luôn giữ cục bộ trên từng máy**: `AI_API_KEY`, `BUNNY_ACCOUNT_KEY`, `BUNNY_STORAGE_KEY_*`, `GITHUB_TOKEN`, `CLOUDFLARE_TOKEN`, và `static_folder_path` theo hệ điều hành.
