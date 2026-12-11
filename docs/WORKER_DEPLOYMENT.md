# Cloudflare Publisher Worker Deployment Guide

## Prerequisites

- Node.js 20+ and npm
- Cloudflare account with Workers & D1 enabled
- Wrangler CLI (`npx wrangler login`)
- Bunny.net Storage Zone(s) + Storage AccessKey(s) (+ optional Account API Key for Pull Zone CDN purge)

## Step 1: Install & Verify Locally

```bash
cd publisher-worker
npm install
npm run typecheck
npm test
```

All TypeScript checks (`tsc --noEmit`) and automated tests (`tsx --test tests/*.test.ts`) must pass with 0 errors before deploying.

## Step 2: Create D1 Database & Apply Schema Migration

```bash
npx wrangler d1 create postcms-publisher-db
```

Copy the returned `database_id` into `publisher-worker/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "postcms-publisher-db"
database_id = "<YOUR_D1_DATABASE_ID>"
```

Apply the initial migration:

```bash
npx wrangler d1 migrations apply postcms-publisher-db --remote
```

## Step 3: Set Worker Secrets

Generate a strong random HMAC secret (at least 32 characters) and store it in Cloudflare Secrets (never in `wrangler.toml` or Git):

```bash
npx wrangler secret put PUBLISHER_HMAC_SECRET
```

Configure per-website Bunny Storage AccessKeys in `WEBSITE_SECRETS_JSON`:

```bash
npx wrangler secret put WEBSITE_SECRETS_JSON
```

Example JSON value for `WEBSITE_SECRETS_JSON`:

```json
{
  "daily-brief-static": {
    "bunnyStorageKey": "<BUNNY_STORAGE_ACCESS_KEY_FOR_SITE_1>",
    "bunnyStorageZone": "daily-brief-storage",
    "bunnyRegion": "sg",
    "bunnyPullZoneId": "123456",
    "cdnDomain": "https://cdn.dailybrief.example.com",
    "siteUrl": "https://dailybrief.example.com",
    "siteName": "Daily Brief Static"
  }
}
```

Optional — enable automatic Bunny CDN Pull Zone purge after Finalize:

```bash
npx wrangler secret put BUNNY_ACCOUNT_API_KEY
```

## Step 4: Deploy Worker

```bash
npx wrangler deploy
```

Note the deployed Worker URL, e.g. `https://postcms-publisher-worker.<your-subdomain>.workers.dev`.

## Step 5: Connect PostCMS Studio (Windows & macOS)

1. Open **PostCMS Studio** → **Cài đặt & Keys → Mục 2**.
2. Set **Static Publisher Worker URL** to the deployed Worker URL.
3. Set **Publisher HMAC Secret** to the exact same `PUBLISHER_HMAC_SECRET` value.
4. Click **Lưu Cài Đặt** and **Check Worker Connection** to verify `200 OK`.
5. On your primary machine (with existing local data), click **⬆ Đẩy toàn bộ dữ liệu máy này lên D1 (Lần đầu)** so all other Windows/macOS machines sync automatically.
