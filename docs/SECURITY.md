# Security Specification — Batch Static Publishing Engine

## 1. Secret Management

- **Zero Secrets in Git, JSON, HTML, or Logs**:
  - PostCMS Studio (`local-cms`) stores `PUBLISHER_HMAC_SECRET`, AI API keys, GitHub PAT, Bunny keys, and Cloudflare tokens exclusively in the local SQLite database (`cms.db`, gitignored) and **never syncs secret keys** to Cloudflare D1 `cms_sync_records`.
  - Cloudflare Publisher Worker stores `PUBLISHER_HMAC_SECRET`, `BUNNY_ACCOUNT_API_KEY`, and encrypted per-website Bunny Storage AccessKeys exclusively in Cloudflare Worker Secrets (`wrangler secret put`) and encrypted D1 columns.
  - `GET /api/v1/health` returns only service metadata and never leaks credentials or environment variables.

## 2. Request Authentication & Replay Protection

- Every mutating and read API endpoint under `/api/v1/*` (except `/api/v1/health`) requires:
  - `X-Publisher-Timestamp`: Unix seconds within ±300s (`ALLOWED_TIMESTAMP_SKEW_SECONDS`) to block stale captures.
  - `X-Publisher-Nonce`: Unique UUID persisted in D1 `replay_nonces` (expired entries pruned automatically); reusing a nonce returns `409 REPLAY_DETECTED`.
  - `X-Publisher-Signature`: Constant-time verified `HMAC-SHA256` over `timestamp.nonce.METHOD.pathname.rawBody`.

## 3. SSRF & Image Binary Validation

When downloading external article images (`publisher-worker/src/utils/ssrf.ts` & `src/services/images.ts`):
- Only `http://` and `https://` schemes are allowed.
- Blocks `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (cloud metadata), `0.0.0.0`, IPv6 loopback/link-local/ULA (`::1`, `fc00::/7`, `fe80::/10`), `.local`, and `.internal` hosts.
- Redirects are followed manually (max 3 hops) and every redirect target is re-validated against the SSRF guard.
- Every downloaded image is inspected for **magic bytes** (JPEG, PNG, GIF, WebP, AVIF). HTML error pages, SVG scripts, or corrupt files disguised as `.jpg`/`.png` are rejected (`400 IMAGE_INVALID_BINARY`).
- Enforces max **8 MB per image** and max **15 images per article**.

## 4. HTML / XSS Sanitization & Indexing Safety

- Templates escape all interpolated text (`escapeHtml`) and sanitize URLs (`http://`, `https://`, or relative `/` only — blocks `javascript:` and `data:`).
- JSON-LD scripts escape `</script>` sequences (`\u003c`).
- All Worker API responses include `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`.

## 5. Multi-Website Isolation & Concurrency Safety

- Each website has an isolated Bunny Storage Zone and AccessKey.
- Per-website Finalize lock (`website_locks` table in D1) prevents concurrent batches from overwriting `news/index.html`, `index.html`, `category/<slug>/index.html`, or `sitemap.xml`.
- Duplicate slug protection (`DUPLICATE_SLUG`, HTTP 409) prevents one article from silently overwriting another article's URL on the same website.
