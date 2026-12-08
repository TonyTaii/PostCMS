# Integration Guide: Static HTML/CSS/JS Website

Tham khảo ví dụ chạy thực tế tại `examples/static-site/`.

## 1. Khuyến nghị SEO quan trọng
- **Bắt buộc ưu tiên Pre-render / Static Site Generation (SSG) tại build-time**: Tạo sẵn file HTML hoàn chỉnh (`/posts/{slug}/index.html` hoặc `/posts/{slug}.html`) chứa đầy đủ nội dung, `<title>`, `<meta name="description">`, `<link rel="canonical">`, Open Graph, Twitter Card và `<script type="application/ld+json">`.
- **Cảnh báo**: Nếu website tĩnh chỉ có 1 file HTML khung rồi dùng JavaScript phía trình duyệt `fetch()` file JSON sau khi tải trang, công cụ tìm kiếm và mạng xã hội (Facebook/X/Zalo crawler) có thể không đọc được metadata và nội dung. Đây **không phải phương án SEO tối ưu**.

## 2. Các bước tích hợp vào một Static Website có sẵn
1. **Giữ nguyên file HTML/CSS hiện có**: Chỉ đánh dấu các vị trí trường động (placeholder) trong template hiện tại (ví dụ `templates/post.html` với `{{post_title}}`, `{{post_content}}`, `{{seo_head_tags}}`, `{{json_ld_script}}`).
2. **Tạo `website.config.json`**: khai báo `siteId`, `siteUrl`, `framework: "static"`, `integration.renderMode: "static"`, `postTemplate.routePattern`, `postTemplate.outputFilePattern`, `fieldMapping` khớp với các trường trong template HTML của bạn.
3. **Thêm build script (`scripts/build.js`)**:
   - Đọc tất cả file JSON trong `integration.contentSource`.
   - Với mỗi bài `status === "published"`: áp dụng `fieldMapping`, render Content Blocks thành HTML ngữ nghĩa sạch (không chứa JS), sinh SEO head tags & JSON-LD bằng `packages/core`, ghi ra file HTML tĩnh theo `outputFilePattern`.
   - Sinh `dist/sitemap.xml` và `dist/robots.txt`.
4. **Triển khai lên Cloudflare Pages**: Cấu hình Build command (`node scripts/build.js`) và Output directory (`dist`). Khi CMS commit JSON + ảnh lên GitHub, Cloudflare Pages tự động build lại các trang HTML tĩnh.
5. **Kết nối Preview (`functions/preview.js` trên Cloudflare Pages Functions)**:
   - Nhận token ngắn hạn, xác thực HMAC, tải Draft JSON từ Worker/KV.
   - Render bằng chính `templates/post.html` của website, trả về HTTP header `X-Robots-Tag: noindex, nofollow` và `Cache-Control: no-store`.
