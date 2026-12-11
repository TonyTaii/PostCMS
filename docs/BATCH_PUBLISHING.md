# Batch Publishing User Guide (PostCMS Studio)

## 1. Prerequisites

1. Open **PostCMS Studio** (Windows or macOS) → **Cài đặt & Keys**.
2. Configure **Static Publisher Worker URL** and **Publisher HMAC Secret**, then click **Check Worker Connection** (`200 OK`).
3. In **Quản lý Websites**, ensure each Static+Bunny website has:
   - `Framework = static`, `Storage Type = bunny`
   - `Bunny Storage Zone`, `Bunny Region`, `Bunny Pull Zone ID` (or click **☁ Tạo Bunny Auto** to auto-create Storage Zone + Pull Zone CDN in 1 click).

## 2. Step-by-Step Batch Publishing Workflow

1. **Prepare & Validate Articles**: Open the project in PostCMS Studio, write manually or generate with AI / import via Migration Center, and click **Kiểm tra (Validate)**. Fix any `ERROR` items.
2. **Approve Articles**: Select the validated articles and click **✅ Duyệt (Approved)**.
3. **Optional Local Check**: If the website has a Local Static folder, click **🔨 Build Local & Xem thử** to inspect the rendered site on `http://127.0.0.1:4173/`.
4. **Publish to Bunny**:
   - Click **🚀 Đẩy bài chọn lên Bunny** (in Quản lý Bài viết) to create a batch and publish only the selected approved articles.
   - Or click **🚀 Đẩy toàn bộ bài & Template lên Bunny** (in Template Studio) to re-render and push all approved/published articles + Home Grid + News Archive + Sitemap.
   - When a website uses a Custom Template Studio layout, PostCMS automatically overlays the custom HTML/CSS/Archive pages onto Bunny right after Worker Finalize and purges Bunny CDN cache.
5. **Monitor Progress**: Open **Batch Queue** or **Nhật ký (Logs)** in the sidebar.

## 3. Retrying, Cancelling & Rebuilding

- **Retry Failed Jobs**: Available in the **Batch Queue** tab. Transient failures (e.g., Bunny 502/503) are safely retried with idempotent `job_id`; `VALIDATION_ERROR` and `DUPLICATE_SLUG` require fixing the article first.
- **Cancel Pending Jobs**: Marks `QUEUED`/`RETRYING` jobs as `CANCELLED`.
- **Purge Cache**: Click **⚡ Purge Cache** on any Bunny website card in **Quản lý Websites** to immediately clear Bunny CDN cache.
- **Rebuild Website**: Regenerates listing pages, `sitemap.xml`, and `robots.txt` from the Worker's persistent D1 index.

## 4. Compatibility with GitHub Publishing

Websites with `Storage Type = github` (Next.js, Astro, Git-backed static sites) continue publishing via atomic GitHub commits without routing through the Bunny Static Publisher Worker.
