# Batch Static Publishing & Realtime D1 Sync Architecture

## 1. System Overview

**PostCMS Studio** (`local-cms/` — Windows & macOS Electron Desktop App) combines a **Local-First SQLite CMS**, a **Rust StaticPress Engine**, an **AI Editorial & Template Crawler**, and a **Cloudflare Publisher Worker + D1** into a unified multi-site publishing architecture:

1. **Static + Bunny Publishing Engine** (`framework = static`, `storage_type = bunny`):
   - **Local StaticPress Workflow**: Convert WordPress → Static Local (`staticpress-engine`), preview on `http://127.0.0.1:4173/`, customize layouts in **Template Studio** (`Post / Card / Home Grid / News Archive`), and upload directly to Bunny Storage + CDN.
   - **Batch Worker Publishing**: Publish batches of approved articles through `publisher-worker` (HMAC-SHA256 + idempotent `job_id` + D1 index + serialized Finalizer) with automatic Custom Template Studio HTML overlay and CDN Cache Purge.
2. **GitHub Publishing** (`storage_type = github`): Atomic GitHub commits for Next.js, Astro, or Git-backed static repositories.
3. **Cloudflare D1 Realtime Sync**: Multi-device bidirectional sync across Windows & macOS using a **monotonic sequence cursor (`seq`)**, optimistic revision counter (`rev`), and local durable `sync_outbox`.

```mermaid
flowchart LR
  APP["PostCMS Studio\n(Electron + React + Hono + SQLite)"]
  SP["StaticPress Engine\n(Rust + Chrome CDP)"]
  CW["Cloudflare Publisher Worker\n(TypeScript strict, v1.1)"]
  D1[("Cloudflare D1\npublished_articles, jobs,\nwebsite_configs, cms_sync")]
  BS["Bunny Storage\n(Isolated Zone per Website)"]
  CDN["Bunny CDN\n(Pull Zone + Custom SSL)"]

  APP <--> SP
  APP -- "HMAC-SHA256\nPublish / Adopt / Config / D1 Sync" --> CW
  CW <--> D1
  SP -- "Full Upload / SHA-256 Incremental Pull" --> BS
  CW -- "PUT HTML + /media/<id>/* + Finalize" --> BS
  BS --> CDN
  CW -- "Purge Pull Zone Cache" --> CDN
```

---

## 2. Core Architecture Layers

### 2.1. PostCMS Studio (`local-cms/`)
- **Local SQLite (`server/db.ts`)**: Uses Node 24 built-in `node:sqlite` (`DatabaseSync`, WAL mode, foreign keys ON). Stored in `local-cms/data/cms.db` (dev) or OS `userData` (`%APPDATA%\postcms-local-cms\data\cms.db` on Windows, `~/Library/Application Support/postcms-local-cms/data/cms.db` on macOS).
- **Distributed Collision-Free Article IDs**: Generated as `ART-<base36-timestamp>-<4-hex-random>` so multiple editors working simultaneously on different machines never collide.
- **Realtime D1 Sync (`server/services/d1sync.ts`)**:
  - Local DB mutations emit events into a durable `sync_outbox` table (`dirty_version` prevents race conditions during concurrent edits).
  - Debounced write-through push (400ms) + 15-second incremental pull using `since_seq` (monotonic server-assigned `seq` from `cms_sync_meta`).
  - **Workspace Invite Token (`POSTCMS-WS1-...`)**: Encodes Worker URL + HMAC secret for 1-click team onboarding in `OnboardingWizard.tsx`.
  - **Strict Locality Boundary**: `static_folder_path` is stripped before pushing `website_template` (preventing Windows paths from overwriting macOS paths), and all API secrets stay strictly local.
- **Template Studio & AI Template Crawler (`server/services/templates.ts`, `server/services/templateCrawler.ts`)**:
  - Manages 4 template slots (`post`, `card`, `home`, `archive`) + reusable `saved_templates` library.
  - Supports 4 creation sources: Local Static extraction, Bunny Storage extraction, Presets with subpage Header/Footer shell, and **AI Template Crawler from any URL** (auto-selecting Headless Chrome or fast fetch, extracting design tokens, and synthesizing placeholder-mapped HTML).
  - Live Preview automatically falls back to **Bunny CDN CSS/assets** when no local static folder is attached.
- **Publisher Client (`server/services/publisher.ts`)**:
  - Signs every Worker request with `HMAC-SHA256(secret, "<timestamp>.<nonce>.<METHOD>.<pathname>.<rawBody>")`.
  - Supports 1-Click Bunny Storage + Pull Zone auto-provisioning, Custom Domain + Free/Force SSL management, Batch Publishing, Custom Template overlay, and CDN Cache Purge.

### 2.2. Cloudflare Publisher Worker (`publisher-worker/`)
- **Authentication & Replay Guard (`src/auth.ts`)**: Constant-time HMAC-SHA256 verification, ±300s timestamp skew window, and D1 `replay_nonces` uniqueness enforcement.
- **Image Pipeline (`src/services/images.ts`, `src/utils/ssrf.ts`)**: Blocks localhost, private IPv4/IPv6 ranges, and unsafe redirects (max 3 hops); enforces 8 MB / 15-image caps and binary magic-byte validation (`JPEG/PNG/WebP/GIF/AVIF`).
- **Article Publishing & Adopt (`src/services/article.ts`, `src/router.ts`)**:
  - Idempotent on `job_id` (safe retries without duplicate uploads).
  - `POST /api/v1/articles/adopt` registers legacy static articles into `published_articles` without overwriting existing HTML.
- **Serialized Website Finalizer (`src/services/finalizer.ts`)**:
  - Acquires a per-website D1 lock (`website_locks`, 60s TTL) to prevent concurrent index corruption.
  - Regenerates listing pages, category pages, `sitemap.xml`, and `robots.txt` strictly from `published_articles`, then optionally purges the Bunny Pull Zone cache.
- **D1 Sync Store (`src/services/store.ts`, migration `0005_cms_sync_seq.sql`)**:
  - Atomically increments `cms_sync_meta.sync_seq` on every push so incremental pulls (`since_seq`) never miss records due to clock skew or same-millisecond writes.

---

## 3. Multi-Site Isolation Model

Every website is strictly partitioned by `website_id`:
- Dedicated `Domain`, `Route Pattern` (`/{slug}`, `/news/{slug}`, `/tin-tuc/{slug}`, ...), `Bunny Storage Zone`, `Bunny Region`, and `Bunny Pull Zone ID`.
- Per-website Bunny Storage AccessKey is encrypted with **AES-256-GCM** (derived from `PUBLISHER_HMAC_SECRET`) inside Worker D1 `website_configs`, never stored in Git.
- Published articles, media (`/media/<article_id>/*`), sitemaps, templates, and Finalize locks are completely isolated per `website_id`.
