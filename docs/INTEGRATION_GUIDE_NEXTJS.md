# Integration Guide: Next.js Website

Tham khảo ví dụ chạy thực tế tại `examples/nextjs-site/`.

## 1. Nguyên tắc tích hợp
- Giữ nguyên toàn bộ thiết kế, CSS, layout và routing hiện có của website Next.js.
- Không nhúng logic CMS vào component giao diện; toàn bộ chuyển đổi dữ liệu đi qua `lib/cms-adapter.ts` và `website.config.json`.

## 2. Các bước tích hợp vào một website Next.js có sẵn
1. **Tạo `website.config.json`** ở thư mục gốc của website: khai báo `siteId`, `siteUrl`, `integration.contentSource` (ví dụ `content/posts`), `postTemplate.routePattern` (ví dụ `/bai-viet/{slug}`), `fieldMapping`, `seo` (Organization, logo) và `preview`.
2. **Khai báo Website trong PostCMS Studio (tab `Quản lý Websites`)**: điền `Website ID`, `GitHub repository`, `Branch`, `JSON destination` (`content/posts`), `Image destination` (`public/images/posts`), `Preview URL`.
3. **Thêm Adapter (`lib/cms-adapter.ts`)**:
   - Đọc danh sách bài viết JSON từ `content/posts/*.json` tại build-time.
   - Gọi `applyWebsiteOverrides(article, siteId)` và `mapArticleFields(article, config.fieldMapping)`.
   - Gọi `buildSeoMetadata(article, config)` và `buildJsonLd(article, config)` từ `packages/core`.
4. **Kết nối Dynamic Route (`app/bai-viet/[slug]/page.tsx`)**:
   - `generateStaticParams()` trả về danh sách slug đã xuất bản (SSG).
   - `generateMetadata()` trả về đối tượng Next.js `Metadata` đầy đủ (`title`, `description`, `alternates.canonical`, `robots`, `openGraph`, `twitter`).
   - Page component render JSON-LD `<script type="application/ld+json">` và truyền dữ liệu đã ánh xạ vào template hiện có của website.
5. **Kết nối `app/sitemap.ts` và `app/robots.ts`**: chỉ đưa bài `status === "published"` và `robots.index !== false` vào sitemap; chặn `/preview`.
6. **Kết nối Preview (`app/preview/page.tsx`)**:
   - Xác thực HMAC token ngắn hạn từ query/header, tải Draft từ Preview Store/Worker.
   - Ép `robots: { index: false, follow: false }` và không bao giờ đưa vào sitemap.
   - Render bằng chính component bài viết thật của website.
