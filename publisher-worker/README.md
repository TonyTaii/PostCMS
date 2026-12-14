# PostCMS Static Publisher Worker (`publisher-worker`)

Cloudflare Worker (TypeScript strict, `api_version: "1.1"`) đảm nhiệm **Batch Static Publishing Engine**, **Bunny Storage/CDN Proxy**, và **Realtime Multi-Device D1 Sync** cho **PostCMS Studio** (Windows & macOS).

---

## Vai trò trong hệ thống

```text
PostCMS Studio (Windows / macOS — Local SQLite + Outbox)
  │  HMAC-SHA256 (timestamp + nonce + method + pathname + rawBody)
  ▼
Cloudflare Publisher Worker (src/router.ts)
  ├── Auth & Security     (HMAC-SHA256, ±300s skew, D1 replay nonces, SSRF & magic-byte guards)
  ├── Article Publisher   (Idempotent job_id, image fetch -> Bunny /media/<id>/*, render HTML)
  ├── Website Finalizer   (Per-website D1 lock, regenerate listing/category/sitemap/robots + CDN purge)
  ├── Website Configs     (Lưu Bunny Storage AccessKey mã hóa AES-256-GCM trong D1)
  └── D1 Realtime Sync    (cms_sync_records + monotonic seq cursor & rev counter)
  ▼
Cloudflare D1 (postcms-publisher-db)  +  Bunny Storage  +  Bunny CDN Pull Zone
```

---

## Scripts

```bash
cd publisher-worker
npm install
npm run typecheck   # tsc --noEmit (strict mode)
npm test            # tsx --test tests/*.test.ts (10 bài kiểm thử E2E & bảo mật)
npm run dev         # wrangler dev (chạy thử cục bộ)
npm run deploy      # wrangler deploy (triển khai lên Cloudflare)
```

---

## Thiết lập D1 Migrations & Secrets

### 1. Tạo D1 Database & chạy Migrations (`0001` → `0005`)
```bash
npx wrangler d1 create postcms-publisher-db
# Cập nhật database_id trả về vào publisher-worker/wrangler.toml
npx wrangler d1 migrations apply postcms-publisher-db --remote
```

Danh sách migrations hiện có trong `migrations/`:
- `0001_initial.sql` — `publish_jobs`, `published_articles`, `website_locks`, `replay_nonces`
- `0002_website_configs.sql` — cấu hình website & Bunny Storage key mã hóa AES-256-GCM
- `0003_website_route_pattern.sql` — hỗ trợ custom `route_pattern` (`/{slug}`, `/tin-tuc/{slug}`, ...)
- `0004_cms_sync_records.sql` — bảng đồng bộ đa máy `cms_sync_records`
- `0005_cms_sync_seq.sql` — monotonic sequence cursor (`seq`), revision (`rev`) và bảng `cms_sync_meta`

### 2. Cấu hình Secrets (KHÔNG lưu trong Git)
```bash
npx wrangler secret put PUBLISHER_HMAC_SECRET   # Bắt buộc (>= 32 ký tự ngẫu nhiên)
npx wrangler secret put BUNNY_ACCOUNT_API_KEY   # Khuyến nghị (bật Purge Cache CDN 1-click)
npx wrangler secret put BUNNY_STORAGE_KEY       # Tùy chọn (fallback nếu không dùng per-website key trong D1)
npx wrangler secret put WEBSITE_SECRETS_JSON    # Tùy chọn (override thủ công theo từng website_id)
```

### 3. Deploy & kiểm tra
```bash
npx wrangler deploy
curl https://<your-worker-subdomain>.workers.dev/api/v1/health
```

Xem chi tiết triển khai tại [`../docs/WORKER_DEPLOYMENT.md`](../docs/WORKER_DEPLOYMENT.md) và đặc tả toàn bộ API tại [`../docs/PUBLISHER_API_SPEC.md`](../docs/PUBLISHER_API_SPEC.md).
