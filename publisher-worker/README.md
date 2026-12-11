# PostCMS Static Publisher Worker (`publisher-worker`)

Cloudflare Worker (TypeScript strict, zero `any`) powering the **Batch Static Publishing Engine** and **Realtime Multi-Device D1 Sync** for **PostCMS Studio** (Windows & macOS).

## Architecture Role

```text
PostCMS Studio (Windows / macOS Desktop App — SQLite + Realtime D1 Sync)
  -> Cloudflare Publisher Worker (HMAC-SHA256 Auth, D1 CMS Sync, SSRF/Magic-Byte Images, Render, Website Finalizer)
  -> Cloudflare D1 (published_articles, publish_jobs, website_configs, cms_sync_records)
  -> Bunny Storage (per-website Storage Zone)
  -> Bunny CDN (Pull Zone + optional cache purge)
```

- **Multi-device Realtime Sync**: `/api/v1/cms/sync/push` & `/api/v1/cms/sync/pull` keep Websites, Articles, Templates, Saved Templates, and Authors synced across Windows & macOS machines.
- **Strictly isolated per website**: Each website uses its own Bunny Storage Zone, encrypted Storage AccessKey (stored in D1 `website_configs`), CDN domain, and Finalize lock.

## Scripts

```bash
npm install
npm run typecheck   # tsc --noEmit (strict, noImplicitAny)
npm test            # tsx --test tests/*.test.ts (10 end-to-end & security tests)
npm run dev         # wrangler dev (local development)
```

## D1 Database & Secrets Setup

1. Create D1 database and update `database_id` in `wrangler.toml`:
   ```bash
   npx wrangler d1 create postcms-publisher-db
   npx wrangler d1 migrations apply postcms-publisher-db --remote
   ```
2. Configure Worker secrets (NEVER commit secrets to Git):
   ```bash
   npx wrangler secret put PUBLISHER_HMAC_SECRET
   npx wrangler secret put BUNNY_ACCOUNT_API_KEY   # optional, for Pull Zone CDN purge
   ```
3. Deploy:
   ```bash
   npx wrangler deploy
   ```

See [`../docs/WORKER_DEPLOYMENT.md`](../docs/WORKER_DEPLOYMENT.md) and [`../docs/PUBLISHER_API_SPEC.md`](../docs/PUBLISHER_API_SPEC.md) for complete setup and API contracts.
