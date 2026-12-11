# Troubleshooting Guide — PostCMS Studio & Publisher Worker

| Symptom / Error Code | Root Cause | Resolution |
| --- | --- | --- |
| `Chưa cấu hình PUBLISHER_WORKER_URL` or `PUBLISHER_HMAC_SECRET` | Missing Worker URL or secret in Settings | Open **Cài đặt & Keys → Mục 2**, enter both fields (secret ≥ 16 chars), click **Lưu**, and click **Check Worker Connection**. |
| `401 UNAUTHORIZED` (Invalid signature or timestamp skew) | `PUBLISHER_HMAC_SECRET` mismatch between PostCMS Studio and Cloudflare Worker, or clock skew > 300s | Re-enter identical secret in both PostCMS Studio Settings and `npx wrangler secret put PUBLISHER_HMAC_SECRET`. |
| `409 REPLAY_DETECTED` | Duplicate `X-Publisher-Nonce` submitted | Retry the action (PostCMS generates a fresh UUID nonce per request automatically). |
| `409 DUPLICATE_SLUG` | Another `article_id` already owns the same `slug` on this website | Edit the article's `Slug` in the Article Editor modal, save, and publish again. |
| `409 LOCK_CONFLICT` during Finalize | Another batch is actively finalizing the same website | Wait 15–60 seconds and click **Retry Failed Jobs** in **Batch Queue**. Locks expire automatically after 60s. |
| `400 SSRF_BLOCKED` | Image URL points to localhost, private IP, or internal host | Replace the image URL with a valid public `https://` image URL or upload/localize via Local Static build. |
| `400 IMAGE_INVALID_BINARY` | Source image URL returned HTML (e.g., hotlink block / 403 page) instead of real image bytes | Re-upload or replace the image in the Article Editor, or run **Build Local & Xem thử** (which downloads images with a browser `Referer` header). |
| `502 BUNNY_AUTH_ERROR` | Missing or invalid Bunny Storage AccessKey for that `Website ID` | Click **☁ Tạo Bunny Auto** in **Quản lý Websites** (auto-syncs encrypted key to Worker D1) or update the Storage Zone password in Website settings. |
| `502 BUNNY_UPLOAD_ERROR` | Transient Bunny Storage outage or timeout | Click **Retry Failed Jobs** in **Batch Queue** (safe & idempotent). |
| Live website still shows old content after Publish | Bunny CDN Pull Zone cached the old HTML | Click **⚡ Purge Cache** on the website in **Quản lý Websites** and hard-refresh (`Ctrl + Shift + R` / `Cmd + Shift + R`). |
| macOS blocks opening `PostCMS Studio.app` | App is unsigned (no Apple Developer Certificate) | Run once in Terminal: `xattr -cr "/Applications/PostCMS Studio.app"`, then open normally. |
| `HTTP 404` when clicking D1 Sync right after updating code (dev mode) | Old `local-cms` Node server process is still running on port 3000 | Restart the terminal running `npm start` / `npm run dev` and ensure `npx wrangler deploy` was run in `publisher-worker/`. |
