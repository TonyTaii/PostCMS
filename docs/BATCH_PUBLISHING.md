# Batch Publishing User Guide (Google Sheets CMS)

## 1. Prerequisites

1. Run **AI NEWSROOM -> Sync Project Tabs & DASHBOARD** to initialize the `PUBLISH QUEUE` and `PUBLISH BATCHES` sheets and add the new publishing columns (`Publish Status`, `Published URL`, `Content Hash`, `Last Publish Error`, `Last Job ID`) to every `SITE: <Website ID>` tab.
2. In the `WEBSITES` sheet, ensure each Static+Bunny website has:
   - `Framework = static`
   - `Storage Type = bunny`
   - `Bunny Storage Zone`, `Bunny Region`, `Image Public Base URL` (CDN domain), `Template ID` (`NEWS01` or `NEWS02`), and `Template Version` (`1.0.0`) filled in.
3. Configure **Static Publisher Worker URL** and **Publisher HMAC Secret** in **AI NEWSROOM -> Settings**.
4. Verify connectivity with **AI NEWSROOM -> WEBSITE MANAGEMENT -> Check Worker Connection**.

## 2. Step-by-Step Batch Publishing Workflow

1. **Approve Articles**: Open a project tab (`SITE: <Website ID>`), review each article, and set `Editorial Status = approved`.
2. **Validate Batch**: Highlight the rows you want to publish and click **AI NEWSROOM -> PUBLISHING -> Validate Selected Articles**. Fix any `ERROR` rows.
3. **Create Batch**: With those rows still selected, click **AI NEWSROOM -> PUBLISHING -> Create Publishing Batch**.
   - Eligible `approved` articles are queued in `PUBLISH QUEUE` with status `QUEUED` and a unique `Batch ID` + `Job ID`.
   - Articles that are not `approved`, have validation errors, duplicate slugs, active jobs, or identical `Content Hash` (already published & unchanged) are safely skipped with clear reasons.
4. **Publish Batch**: Click **AI NEWSROOM -> PUBLISHING -> Publish Batch** and confirm.
   - Apps Script acquires a Document Lock and processes up to **5 jobs per execution** within a safe 4m00s (`240000` ms) time budget.
   - If more jobs remain, Apps Script automatically schedules a 1-minute continuation trigger until the queue is drained.
   - Once all jobs for a website in the batch complete, Apps Script calls Worker **Finalize** once per website to update `news/index.html`, `index.html`, affected `category/<slug>/index.html`, `sitemap.xml`, and `robots.txt`.
5. **Monitor Progress**: Open `PUBLISH BATCHES` via **AI NEWSROOM -> PUBLISHING -> View Batch Status** or inspect `PUBLISH QUEUE` and `PUBLISH LOG`.

## 3. Retrying, Cancelling & Syncing

- **Retry Failed Jobs**: Run **AI NEWSROOM -> PUBLISHING -> Retry Failed Jobs**. Only transient failures (e.g., Bunny 502/503) with fewer than 3 attempts are retried; `VALIDATION_ERROR` and `DUPLICATE_SLUG` are never retried automatically.
- **Cancel Pending Jobs**: Run **AI NEWSROOM -> PUBLISHING -> Cancel Pending Jobs** to mark `QUEUED`/`RETRYING` jobs as `CANCELLED` and remove background triggers.
- **Sync Publishing Status**: If a network timeout occurred after the Worker received a job, run **AI NEWSROOM -> PUBLISHING -> Sync Publishing Status** to pull authoritative job states from the Worker.
- **Rebuild Website**: Run **AI NEWSROOM -> WEBSITE MANAGEMENT -> Rebuild Website** from any Static+Bunny project tab to regenerate all index pages, category pages, `sitemap.xml`, and `robots.txt` from the Worker's persistent D1 index.

## 4. Compatibility with GitHub Publishing

Websites with `Storage Type = github` (Next.js, Astro, Git-backed static sites) are **not** routed to the Static Publisher Worker. Both single-article publishing and batch publishing continue executing atomic GitHub commits via `GitHubPublisher.gs` and tracking Cloudflare Pages via `CloudflareTracker.gs`.
