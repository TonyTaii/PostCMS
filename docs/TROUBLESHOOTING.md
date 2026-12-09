# Troubleshooting Guide — Batch Static Publishing

| Symptom / Error Code | Root Cause | Resolution |
| --- | --- | --- |
| `Chưa cấu hình PUBLISHER_WORKER_URL` or `PUBLISHER_HMAC_SECRET` | Apps Script Settings missing Worker URL or secret | Open **AI NEWSROOM -> Settings**, enter both fields (secret ≥ 16 chars), click **Save Settings**, and run **Check Worker Connection**. |
| `401 UNAUTHORIZED` (Invalid signature or timestamp skew) | `PUBLISHER_HMAC_SECRET` mismatch between Apps Script and Cloudflare Worker, or clock skew > 300s | Re-enter identical secret in both Apps Script Settings and `npx wrangler secret put PUBLISHER_HMAC_SECRET`. |
| `409 REPLAY_DETECTED` | Duplicate `X-Publisher-Nonce` submitted | Always generate a fresh UUID nonce per request/retry (`WorkerClient.gs` does this automatically). |
| `409 DUPLICATE_SLUG` | Another `article_id` already owns the same `slug` on this website | Edit the article's `Slug` column in `SITE: <Website ID>`, re-validate, and create a new batch. |
| `409 LOCK_CONFLICT` during Finalize | Another batch is actively finalizing the same website | Wait 15–60 seconds and run **Retry Failed Jobs** or **Rebuild Website**. Locks expire automatically after 60s. |
| `400 SSRF_BLOCKED` | Image URL points to localhost, private IP, or internal host | Replace the image URL with a valid public `https://` image URL. |
| `400 IMAGE_INVALID_BINARY` | Source image URL returned HTML (e.g., hotlink block / 403 page) instead of real JPEG/PNG/GIF/WebP/AVIF bytes | Download/re-host the image on a publicly accessible URL or pick another candidate image. |
| `502 BUNNY_AUTH_ERROR` | Missing or invalid Bunny Storage AccessKey for that `Website ID` | Update `WEBSITE_SECRETS_JSON` via `npx wrangler secret put WEBSITE_SECRETS_JSON` with the exact Storage Zone password from Bunny.net. |
| `502 BUNNY_UPLOAD_ERROR` | Transient Bunny Storage outage or timeout | Run **AI NEWSROOM -> PUBLISHING -> Retry Failed Jobs** (safe & idempotent). |
| Batch stops after 5 articles | Normal behavior: Apps Script processes max 5 jobs/run and schedules a 1-minute continuation trigger | Wait ~1 minute for the trigger to resume automatically, or click **Publish Batch** again. Check `PUBLISH BATCHES` for live counts. |
| Job stuck in `SENDING` after Apps Script timeout | Request reached Worker but Apps Script timed out before recording response | Run **AI NEWSROOM -> PUBLISHING -> Sync Publishing Status** to pull the true status from the Worker without re-uploading. |
| Category or sitemap missing an article | Finalize failed or was skipped | Open the website's `SITE: <Website ID>` tab and run **AI NEWSROOM -> WEBSITE MANAGEMENT -> Rebuild Website**. |
