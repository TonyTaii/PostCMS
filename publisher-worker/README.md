# PostCMS Static Publisher Worker (`publisher-worker`)

Cloudflare Worker (TypeScript strict, zero `any`) powering the **Batch Static Publishing Engine** for Google Sheets CMS + AI Newsroom.

## Architecture Role

```text
Google Sheets (Editorial & Batch Queue)
  -> Google Apps Script (BatchManager / WorkerClient — HMAC-SHA256 signed)
  -> Cloudflare Publisher Worker (this service: Auth, SSRF/Magic-Byte Images, HTML/SEO/JSON-LD Render, D1 Index, Website Finalizer)
  -> Bunny Storage (per-website Storage Zone)
  -> Bunny CDN (Pull Zone + optional cache purge)
```

- **Preserves existing pipelines**: GitHub Publishing (`Storage Type = github`) continues using atomic GitHub commits + Cloudflare Pages tracking untouched.
- **Strictly isolated per website**: Each website uses its own Bunny Storage Zone, Storage AccessKey, CDN domain, template (`NEWS01` / `NEWS02`), and Finalize lock.

## Scripts

```bash
npm install
npm run typecheck   # tsc --noEmit (strict, noImplicitAny)
npm test            # tsx --test tests/*.test.ts (Tests 1-5 + security guards)
npm run dev         # wrangler dev (local development)
```

## D1 Database & Secrets Setup

1. Create D1 database and update `database_id` in `wrangler.toml`:
   ```bash
   npx wrangler d1 create postcms-publisher-db
   npx wrangler d1 migrations apply postcms-publisher-db --remote
   ```
2. Configure Worker secrets (NEVER commit secrets or put them in Google Sheets):
   ```bash
   npx wrangler secret put PUBLISHER_HMAC_SECRET
   npx wrangler secret put WEBSITE_SECRETS_JSON
   npx wrangler secret put BUNNY_ACCOUNT_API_KEY   # optional, for Pull Zone CDN purge
   ```
3. Deploy (only after explicit approval):
   ```bash
   npx wrangler deploy
   ```

See [`../docs/WORKER_DEPLOYMENT.md`](../docs/WORKER_DEPLOYMENT.md) and [`../docs/PUBLISHER_API_SPEC.md`](../docs/PUBLISHER_API_SPEC.md) for complete setup and API contracts.
