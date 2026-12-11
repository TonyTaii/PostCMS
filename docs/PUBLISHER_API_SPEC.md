# Publisher Worker API Specification (`/api/v1/*`)

All endpoints except `GET /api/v1/health` require **HMAC-SHA256 authentication**.

## 1. Authentication Headers

Every authenticated request MUST include:

| Header | Description |
| --- | --- |
| `X-Publisher-Timestamp` | Unix epoch seconds (must be within ±300s of Worker time) |
| `X-Publisher-Nonce` | Unique UUID per request (stored in D1 `replay_nonces`; reuse returns `409 REPLAY_DETECTED`) |
| `X-Publisher-Signature` | Lowercase hex `HMAC-SHA256(secret, "<timestamp>.<nonce>.<METHOD>.<pathname>.<rawBody>")` |

## 2. Endpoints

### `GET /api/v1/health`
Public liveness check (exposes no secrets).
```json
{
  "ok": true,
  "service": "postcms-publisher-worker",
  "api_version": "1.0",
  "persistence": "d1"
}
```

### `POST /api/v1/articles/publish`
Publishes, updates, or deletes a single article job. **Idempotent on `job_id`**: if `job_id` already reached `PUBLISHED`, returns `200` with `idempotent_replay: true` without re-uploading to Bunny.

**Request Body:**
```json
{
  "api_version": "1.0",
  "batch_id": "BATCH-20261209-101500",
  "job_id": "JOB-20261209-101500-001",
  "action": "publish",
  "website": {
    "website_id": "daily-brief-static",
    "site_name": "Daily Brief Static",
    "site_url": "https://dailybrief.example.com",
    "template_id": "NEWS01",
    "template_version": "1.0.0",
    "bunny_storage_zone": "daily-brief-storage",
    "bunny_region": "sg",
    "bunny_pull_zone_id": "123456",
    "cdn_domain": "https://cdn.dailybrief.example.com"
  },
  "article": {
    "article_id": "ART-0001",
    "slug": "example-article-slug",
    "content_hash": "<sha256-hex>",
    "content_json": { "schemaVersion": "1.0.0", "...": "..." },
    "images": []
  }
}
```

**Response (`200 OK`):**
```json
{
  "ok": true,
  "idempotent_replay": false,
  "job": {
    "job_id": "JOB-20261209-101500-001",
    "status": "PUBLISHED",
    "article_url": "https://dailybrief.example.com/news/example-article-slug/",
    "uploaded_files": [
      "https://cdn.dailybrief.example.com/media/ART-0001/featured-a1b2c3d4.webp",
      "https://cdn.dailybrief.example.com/news/example-article-slug/index.html"
    ]
  }
}
```

### `GET /api/v1/jobs/:id`
Returns current job state (`status`, `attempts`, `article_url`, `uploaded_files`, `error_code`, `error_message`).

### `POST /api/v1/jobs/:id/retry`
Marks a `FAILED` job as `RETRYING` so PostCMS Studio can safely re-submit it. Rejects already-`PUBLISHED` jobs (`409`) or jobs exceeding max attempts (`400`).

### `POST /api/v1/cms/sync/push` & `POST /api/v1/cms/sync/pull`
Realtime multi-device sync endpoints backed by D1 `cms_sync_records` (`website`, `article`, `website_template`, `saved_template`, `setting`). Push stamps server UTC time; Pull returns incremental changes since `{ since, limit }`.

### `GET /api/v1/batches/:id`
Returns aggregated batch summary (`total_jobs`, `published_count`, `failed_count`, `pending_count`, `processing_count`, `websites`, `status`, `jobs[]`).

### `POST /api/v1/batches/finalize`
Acquires a per-website lock and regenerates `news/index.html`, `index.html`, affected `category/<slug>/index.html`, `sitemap.xml`, and `robots.txt` from the persistent `published_articles` index. Optionally purges Bunny Pull Zone cache.

### `POST /api/v1/websites/:id/rebuild`
Full rebuild of all listing pages, category pages, `sitemap.xml`, and `robots.txt` for a website from the D1 `published_articles` table.

## 3. Standard Error Format

```json
{
  "ok": false,
  "error": {
    "code": "DUPLICATE_SLUG",
    "message": "Slug \"example-slug\" is already owned by article ART-0001 on website SITE001",
    "retryable": false
  }
}
```

Key error codes: `UNAUTHORIZED` (401), `REPLAY_DETECTED` (409), `VALIDATION_ERROR` (400), `DUPLICATE_SLUG` (409), `JOB_IN_PROGRESS` (409, retryable), `LOCK_CONFLICT` (409, retryable), `SSRF_BLOCKED` (400), `IMAGE_INVALID_BINARY` (400), `IMAGE_TOO_LARGE` (400), `BUNNY_AUTH_ERROR` (502), `BUNNY_UPLOAD_ERROR` (502, retryable).
