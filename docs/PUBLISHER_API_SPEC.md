# Publisher Worker API Specification (`/api/v1/*`, API v1.1)

All endpoints except `GET /api/v1/health` require **HMAC-SHA256 authentication**.

---

## 1. Authentication & Security Headers

Every authenticated request MUST include:

| Header | Description |
| :--- | :--- |
| `X-Publisher-Timestamp` | Unix epoch seconds (must be within ±300s of Worker UTC time, configurable via `ALLOWED_TIMESTAMP_SKEW_SECONDS`) |
| `X-Publisher-Nonce` | Unique UUID per request (stored in D1 `replay_nonces`; reuse returns `409 REPLAY_DETECTED`) |
| `X-Publisher-Signature` | Lowercase hex `HMAC-SHA256(PUBLISHER_HMAC_SECRET, "<timestamp>.<nonce>.<METHOD>.<pathname>.<rawBody>")` |

> `pathname` is the URL path without query string or trailing slash (e.g. `/api/v1/cms/sync/pull`). For `GET`/`HEAD` requests, `rawBody` is `""`.

---

## 2. Endpoints Reference

### 2.1. Health Check

#### `GET /api/v1/health` *(Public — no auth required)*
```json
{
  "ok": true,
  "service": "postcms-publisher-worker",
  "api_version": "1.1",
  "persistence": "d1",
  "server_time": "2026-12-14T13:00:00.000Z",
  "server_timestamp_sec": 1797253200
}
```

---

### 2.2. Article Publishing, Adopt & Jobs

#### `POST /api/v1/articles/publish`
Publishes, updates, or deletes a single article job. **Idempotent on `job_id`**: if `job_id` already reached `PUBLISHED`, returns `200` with `idempotent_replay: true` without re-uploading to Bunny.

**Request Body:**
```json
{
  "api_version": "1.0",
  "batch_id": "BATCH-20261214-101500",
  "job_id": "JOB-20261214-101500-001",
  "action": "publish",
  "website": {
    "website_id": "daily-brief-static",
    "site_name": "Daily Brief Static",
    "site_url": "https://dailybrief.example.com",
    "route_pattern": "/news/{slug}",
    "template_id": "NEWS01",
    "template_version": "1.0.0",
    "bunny_storage_zone": "daily-brief-storage",
    "bunny_region": "sg",
    "bunny_pull_zone_id": "123456",
    "cdn_domain": "https://cdn.dailybrief.example.com"
  },
  "article": {
    "article_id": "ART-M9X1A2-4F9C",
    "slug": "example-article-slug",
    "content_hash": "<sha256-hex>",
    "content_json": { "schemaVersion": "1.0.0" },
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
    "job_id": "JOB-20261214-101500-001",
    "status": "PUBLISHED",
    "article_url": "https://dailybrief.example.com/news/example-article-slug/",
    "uploaded_files": [
      "https://cdn.dailybrief.example.com/media/ART-M9X1A2-4F9C/featured-a1b2c3d4.webp",
      "https://cdn.dailybrief.example.com/news/example-article-slug/index.html"
    ]
  }
}
```

#### `POST /api/v1/articles/adopt`
Registers an already-hosted static article on Bunny Storage into the D1 `published_articles` index **without overwriting its HTML**. Deduplicates by `(website_id, slug)`.
- **Body**: `{ website, article_id, article_url?, content_json }`
- **Response**: `{ ok: true, adopted: true, article_id, article_url, deduplicated }`

#### `GET /api/v1/jobs/:id`
Returns current job state (`status`, `attempts`, `article_url`, `uploaded_files`, `error_code`, `error_message`).

#### `POST /api/v1/jobs/:id/retry`
Marks a `FAILED` job as `RETRYING` so PostCMS Studio can safely re-submit it. Rejects already-`PUBLISHED` jobs (`409`) or jobs exceeding max attempts (`400`).

---

### 2.3. Batch Finalization & Website Operations

#### `GET /api/v1/batches/:id`
Returns aggregated batch summary (`total_jobs`, `published_count`, `failed_count`, `pending_count`, `processing_count`, `websites`, `status`, `jobs[]`).

#### `POST /api/v1/batches/finalize`
Acquires a per-website D1 lock (`website_locks`) and regenerates listing pages, affected category pages, `sitemap.xml`, and `robots.txt` from `published_articles`. Optionally purges Bunny Pull Zone cache.
- **Body**: `{ batch_id, website_id, website? }`

#### `POST /api/v1/websites/:id/rebuild`
Full rebuild of all listing pages, category pages, `sitemap.xml`, and `robots.txt` for a website from `published_articles`.

#### `POST /api/v1/websites/:id/purge-cache`
Purges Bunny CDN Pull Zone cache for the website (requires `BUNNY_ACCOUNT_API_KEY` on Worker).
- **Body**: `{ website?, pull_zone_id? }`
- **Response**: `{ ok: true, website_id, pull_zone_id, purged: true }`

#### `PUT /api/v1/websites/:id/config` & `DELETE /api/v1/websites/:id/config`
Stores or deletes per-website configuration in D1 `website_configs`. If `bunny_storage_key` is provided on `PUT`, it is encrypted with **AES-256-GCM** using `PUBLISHER_HMAC_SECRET` before saving.
- **PUT Body**: `{ site_name, site_url, route_pattern, bunny_storage_zone, bunny_region, bunny_pull_zone_id, cdn_domain, template_id, template_version, bunny_storage_key? }`
- **PUT Response**: `{ ok: true, website_id, has_bunny_storage_key, updated_at }`

---

### 2.4. Bunny Storage Direct Proxy (Used by Template Studio & Custom HTML Overlay)

#### `POST /api/v1/websites/:id/bunny/list`
Lists directory entries in the website's Bunny Storage Zone.
- **Body**: `{ path?: string, website?: PublishWebsitePayload }`

#### `POST /api/v1/websites/:id/bunny/read`
Reads a UTF-8 text file (e.g. `index.html`, `posts-index.json`) from Bunny Storage.
- **Body**: `{ path: string, website?: PublishWebsitePayload }`
- **Response**: `{ ok: true, found: boolean, path, content }`

#### `POST /api/v1/websites/:id/bunny/upload`
Uploads one or more rendered HTML, JSON, XML, or binary (`encoding: "base64"`) files directly to the website's Bunny Storage Zone, with optional CDN cache purge.
- **Body**: `{ website?, files: [{ path, content, contentType?, encoding?: "utf8" | "base64" }], purgeCache?: boolean }`
- **Response**: `{ ok: true, website_id, uploaded_count, uploaded_urls, cdn_purged }`

---

### 2.5. Realtime Multi-Device D1 CMS Sync

Backed by `cms_sync_records` + `cms_sync_meta` (migration `0005_cms_sync_seq.sql`). Supported `entity_type` values: `website`, `article`, `website_template`, `saved_template`, `setting`.

#### `POST /api/v1/cms/sync/push`
Upserts a batch of changed entities and assigns monotonic `seq` + increments `rev`.
- **Body**:
  ```json
  {
    "client_id": "win32-a1b2c3d4",
    "records": [
      {
        "entity_type": "article",
        "entity_key": "elysian-vn::ART-M9X1A2-4F9C",
        "payload_json": "{...}",
        "deleted": false
      }
    ]
  }
  ```
- **Response**: `{ ok: true, accepted: number, server_time: string, last_seq: number }`

#### `POST /api/v1/cms/sync/pull` *(and `GET /api/v1/cms/sync`)*
Pulls incremental changes using monotonic `since_seq` (preferred) or legacy `since` ISO timestamp.
- **Body**: `{ since_seq?: number, since?: string, limit?: number }` *(default `limit = 200`)*
- **Response**:
  ```json
  {
    "ok": true,
    "records": [
      {
        "entity_type": "website",
        "entity_key": "elysian-vn",
        "payload_json": "{...}",
        "deleted": false,
        "updated_at": "2026-12-14T13:00:00.000Z",
        "updated_by": "win32-a1b2c3d4",
        "seq": 42,
        "rev": 3
      }
    ],
    "has_more": false,
    "last_seq": 42,
    "server_time": "2026-12-14T13:00:05.000Z"
  }
  ```

---

## 3. Standard Error Format & Codes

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

| HTTP | Error Code | Retryable | Meaning |
| :--- | :--- | :---: | :--- |
| `400` | `VALIDATION_ERROR` | No | Missing/invalid JSON fields or schema violation |
| `400` | `SSRF_BLOCKED` | No | Image URL targets localhost, private IPv4/IPv6, or blocked redirect |
| `400` | `IMAGE_INVALID_BINARY` | No | Fetched image failed binary magic-byte verification |
| `400` | `IMAGE_TOO_LARGE` | No | Image exceeds 8 MB limit |
| `401` | `UNAUTHORIZED` | No | Missing/invalid HMAC signature or timestamp skew > 300s |
| `404` | `NOT_FOUND` | No | Unknown route, job ID, or batch ID |
| `409` | `REPLAY_DETECTED` | No | `X-Publisher-Nonce` was already used |
| `409` | `DUPLICATE_SLUG` | No | Another `article_id` already owns that slug on the website |
| `409` | `JOB_IN_PROGRESS` | Yes | Job is actively running (auto-expires after TTL) |
| `409` | `LOCK_CONFLICT` | Yes | Another Finalize holds the per-website lock (60s TTL) |
| `502` | `BUNNY_AUTH_ERROR` | No | Missing or invalid Bunny Storage AccessKey / Account API Key |
| `502` | `BUNNY_UPLOAD_ERROR` | Yes | Transient Bunny Storage upload error |
| `502` | `BUNNY_PURGE_WARNING` | Yes | CDN Pull Zone cache purge failed |
| `500` | `INTERNAL_ERROR` | Yes | Unexpected Worker error |
