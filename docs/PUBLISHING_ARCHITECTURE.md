# Batch Static Publishing Architecture

## 1. Overview

PostCMS supports **dual publishing backends** from a single Google Sheets CMS + AI Newsroom workspace without breaking any existing workflow:

1. **GitHub Publishing (Preserved Intact)** — Used when `Storage Type = github` (e.g., Next.js, Astro, or Git-backed static sites). Apps Script validates Universal Content JSON v1.0.0 and creates an atomic GitHub commit (JSON + images) via `GitHubPublisher.gs`, then tracks Cloudflare Pages deployment via `CloudflareTracker.gs`.
2. **Batch Static Publishing Engine (New)** — Used when `Framework = static` and `Storage Type = bunny`. Designed to publish batches of 10–50+ articles across multiple static HTML/CSS/JS websites reliably without hitting Apps Script's 6-minute execution limit.

```mermaid
flowchart LR
  GS["Google Sheets\n(SITE: <id>, PUBLISH QUEUE, PUBLISH BATCHES, PUBLISH LOG)"]
  GAS["Google Apps Script\n(BatchManager, QueueManager, LockManager, WorkerClient)"]
  CW["Cloudflare Publisher Worker\n(TypeScript strict + D1 State/Index)"]
  BS["Bunny Storage\n(Isolated Zone per Website)"]
  CDN["Bunny CDN\n(Pull Zone)"]

  GS --> GAS
  GAS -- "HMAC-SHA256 + Nonce\nMax 5 jobs/run" --> CW
  CW -- "PUT HTML + media/<id>/*" --> BS
  CW -- "Serialized Finalize\n(index, category, sitemap, robots)" --> BS
  BS --> CDN
  CW -- "Optional Purge" --> CDN
```

## 2. Core Components

### Google Apps Script (`apps-script/`)
- `LockManager.gs`: Document lock (`LockService`) + safe execution time budget (4m00s / `240000` ms) + time-driven trigger continuation (`ScriptApp.newTrigger`) to prevent overlapping runs and 6-minute timeouts.
- `QueueManager.gs`: Enforces the Publishing State Machine (`QUEUED -> SENDING -> PROCESSING -> UPLOADING -> PUBLISHED`, plus `FAILED`, `RETRYING`, `CANCELLED`), computes SHA-256 `Content Hash`, and aggregates `PUBLISH BATCHES` counters.
- `WorkerClient.gs`: Signs every request with HMAC-SHA256 (`timestamp.nonce.METHOD.pathname.rawBody`) using `PUBLISHER_HMAC_SECRET` stored exclusively in Script Properties.
- `BatchManager.gs`: Validates selected `APPROVED` articles, rejects duplicate slugs in the same batch, skips unchanged published articles, processes up to `MAX_JOBS_PER_RUN = 5` jobs per execution, and calls Worker `Finalize` **once per website** after all jobs for that website in the batch complete.
- `ResultHandler.gs` & `RetryManager.gs`: Synchronizes job results back to `PUBLISH QUEUE`, `SITE: <websiteId>`, `PUBLISH BATCHES`, and `PUBLISH LOG`, and manages controlled retries (max 3 attempts, never retrying `VALIDATION_ERROR` or `DUPLICATE_SLUG`).

### Cloudflare Publisher Worker (`publisher-worker/`)
- **Auth (`src/auth.ts`)**: Verifies HMAC-SHA256 signature (constant-time compare), timestamp skew window (±300s), and D1 replay nonce uniqueness.
- **Image Pipeline (`src/services/images.ts`, `src/utils/ssrf.ts`)**: Enforces SSRF host/IP blocking, step-by-step redirect checks (max 3 hops), 8 MB / 15-image limits, and binary magic-byte verification (JPEG/PNG/GIF/WebP/AVIF). Uploads to `media/{article-id}/...` and rewrites URLs to the website's CDN domain.
- **Template Renderer (`src/services/renderer.ts`, `src/templates/NEWS01/1.0.0/`)**: Renders versioned, self-contained responsive HTML with full SEO metadata (title, description, canonical, robots, Open Graph, Twitter Card, Schema.org `@graph` JSON-LD).
- **Serialized Website Finalizer (`src/services/finalizer.ts`)**: Acquires a per-website D1 lock (`website_locks`) and regenerates `news/index.html`, `index.html`, affected `category/<slug>/index.html`, `sitemap.xml`, and `robots.txt` strictly from the persistent `published_articles` index.

## 3. Data Flow & Multi-Site Isolation

- Each website in `WEBSITES` defines its own `Website ID`, `Domain`, `Bunny Storage Zone`, `Bunny Region`, `Bunny Pull Zone ID`, `Template ID`, and `Template Version`.
- Worker secrets (`WEBSITE_SECRETS_JSON`) map each `Website ID` to its dedicated Bunny Storage AccessKey.
- Articles, media, index pages, sitemaps, and Finalize locks are strictly partitioned by `website_id`, preventing cross-site leakage even when a single batch targets 3+ websites simultaneously.
