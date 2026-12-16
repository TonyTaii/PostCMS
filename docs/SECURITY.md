# Security Specification — Batch Static Publishing Engine

## 1. Secret Management & Local Encryption (v1.4.2)

- **Zero Secrets in Git, JSON, HTML, or Logs**:
  - PostCMS Studio (`local-cms`) encrypts sensitive API keys (`AI_API_KEY`, `BUNNY_STORAGE_KEY`, `BUNNY_ACCOUNT_KEY`, `GITHUB_TOKEN`, `PUBLISHER_HMAC_SECRET`, `BUNNY_KEY_*`) at rest in local SQLite (`cms.db`) using **AES-256-GCM** (`enc:v1:...`) with a machine-bound key, and **never syncs secret keys** to Cloudflare D1 `cms_sync_records`.
  - Cloudflare Publisher Worker stores `PUBLISHER_HMAC_SECRET`, `BUNNY_ACCOUNT_API_KEY`, and encrypted per-website Bunny Storage AccessKeys exclusively in Cloudflare Worker Secrets (`wrangler secret put`) and encrypted D1 columns.
  - `GET /api/v1/health` returns only service metadata and never leaks credentials or environment variables.

## 1.1. Multi-User Auth, RBAC, CSRF & Input Hardening (v1.4.2)

- **Password & Session Security**: User passwords are hashed with `crypto.scryptSync` (16-byte random salt) and verified via `crypto.timingSafeEqual`. Sessions use 32-byte random tokens (`HttpOnly; SameSite=Lax` cookie + `X-PostCMS-Session`), immediately revoked on disable/password reset. `/api/auth/login` enforces rate-limiting (**5 failed attempts/minute** → `HTTP 429`).
- **4-Role + Per-Website RBAC**: Every Admin/Chief-Editor/Website endpoint verifies the authenticated user's role (`admin | chief_editor | editor | viewer`) and `allowed_websites` scope.
- **Signed Workspace Invite Tokens (`POSTCMS-WS2`)**: Signed with `HMAC-SHA256` and expire after **24 hours**, preventing client-side role tampering.
- **SQLi, CSRF & Path Traversal Guards**: `updateArticleFields()` and `PATCH /articles/:id` enforce strict column allowlists; `/api/*` rejects non-localhost cross-origin `Origin` headers (`403 CSRF_FORBIDDEN`); static serving validates paths with `path.relative`; `safeFetchHtml()` enforces manual redirect SSRF checks, 15s timeout, and 5MB cap; local media uploads validate binary magic bytes (PNG/JPG/WebP/GIF, max 10MB).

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
