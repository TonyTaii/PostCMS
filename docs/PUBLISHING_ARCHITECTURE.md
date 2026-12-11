# Batch Static Publishing & Realtime D1 Sync Architecture

## 1. Overview

PostCMS Studio (`local-cms` — Windows & macOS Electron Desktop App) supports **dual publishing backends** plus **Realtime Cloudflare D1 Sync**:

1. **Static + Bunny Publishing Engine** (`Framework = static`, `Storage Type = bunny`):
   - **Local StaticPress Workflow**: Convert WordPress → Static Local (`staticpress-engine` Rust), build/preview locally (`http://127.0.0.1:4173`), customize layouts in **Template Studio** (Post / Card / Home Grid / News Archive), and push directly to Bunny Storage + CDN.
   - **Batch Worker Publishing**: Publish batches of approved articles via `publisher-worker` (HMAC-SHA256 + D1 index + serialized Finalize) and automatically overlay Custom Template Studio HTML.
2. **GitHub Publishing** (`Storage Type = github`): For Next.js, Astro, or Git-backed static sites via atomic GitHub commits.
3. **Cloudflare D1 Realtime Sync**: Keeps Websites, Articles, Website Templates, Saved Templates, and Shared Settings (Authors, Prompts) synchronized across Windows & macOS devices in realtime while keeping OS-specific `static_folder_path` and API secrets strictly local.

```mermaid
flowchart LR
  APP["PostCMS Studio\n(Windows / macOS Electron + SQLite)"]
  SP["StaticPress Engine\n(Rust + Chrome CDP)"]
  CW["Cloudflare Publisher Worker\n(TypeScript strict + D1)"]
  BS["Bunny Storage\n(Isolated Zone per Website)"]
  CDN["Bunny CDN\n(Pull Zone)"]

  APP <--> SP
  APP -- "HMAC-SHA256\nPublish + D1 Realtime Sync" --> CW
  SP -- "Full Upload / Incremental Pull" --> BS
  CW -- "PUT HTML + /media/<id>/* + Finalize" --> BS
  BS --> CDN
  CW -- "Purge Cache" --> CDN
```

## 2. Core Components

### PostCMS Studio (`local-cms/`)
- **Local SQLite (`server/db.ts`)**: Instant 0ms local reads/writes using Node 24 built-in `node:sqlite`, stored in OS `userData` (`%APPDATA%\postcms-local-cms` on Windows, `~/Library/Application Support/postcms-local-cms` on macOS).
- **Realtime D1 Sync (`server/services/d1sync.ts`)**: Debounced write-through push (400ms) + 15-second incremental pull from Cloudflare D1 `cms_sync_records`.
- **Template Studio (`server/services/templates.ts`)**: Extracts or applies presets for Post, Card, Home Grid, and News Archive pages, localizes images to `/media/<article_id>/`, and previews with automatic Bunny CDN CSS fallback on machines without a local static folder.
- **Publisher Client (`server/services/publisher.ts`)**: Signs every Worker request with HMAC-SHA256 (`timestamp.nonce.METHOD.pathname.rawBody`), supports 1-Click Bunny Auto-Provisioning, Batch Publishing, Custom Template overlay, and CDN Cache Purge.

### Cloudflare Publisher Worker (`publisher-worker/`)
- **Auth (`src/auth.ts`)**: Verifies HMAC-SHA256 signature (constant-time compare), timestamp skew window (±300s), and D1 replay nonce uniqueness.
- **D1 CMS Sync (`POST /api/v1/cms/sync/push` & `/pull`)**: Multi-device incremental sync using server-stamped timestamps.
- **Image Pipeline (`src/services/images.ts`, `src/utils/ssrf.ts`)**: Enforces SSRF host/IP blocking, redirect checks (max 3 hops), 8 MB / 15-image limits, and binary magic-byte verification.
- **Serialized Website Finalizer (`src/services/finalizer.ts`)**: Acquires a per-website D1 lock (`website_locks`) and regenerates listing pages, `sitemap.xml`, and `robots.txt` strictly from the persistent `published_articles` index.

## 3. Multi-Site Isolation

- Each website defines its own `Website ID`, `Domain`, `Route Pattern`, `Bunny Storage Zone`, `Bunny Region`, and `Bunny Pull Zone ID`.
- Per-website Bunny Storage AccessKeys are stored encrypted in Worker D1 `website_configs` (and locally in `cms.db`), never committed to Git.
- Articles, media, templates, sitemaps, and Finalize locks are strictly partitioned by `website_id`.
