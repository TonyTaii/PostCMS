# Website Adapter Specification

## 1. Vai trò của Website Adapter
**Website Adapter** là lớp trung gian nhẹ nằm trong mỗi website nhận để chuyển đổi Universal Content JSON từ CMS thành dữ liệu đúng với template, component và cấu trúc HTML hiện có của website đó.

**Nguyên tắc bất biến:**
- CMS không sở hữu giao diện website.
- Không buộc website đổi framework, đổi CSS, đổi class/ID hay cấu trúc route.
- Mở rộng thêm website mới không cần sửa Universal Content Schema.

## 2. Hợp đồng đầu vào & đầu ra của Adapter

```text
Universal Content JSON + website.config.json
        │
        ▼
  Website Adapter
   ├─ 1. Validate schema & sanitize content blocks
   ├─ 2. Resolve Website Overrides (nếu có)
   ├─ 3. Apply Dynamic Field Mapping (fieldMapping)
   ├─ 4. Build SEO Metadata & Schema.org JSON-LD
   └─ 5. Render via Website's Own Template / Components
```

## 3. Adapter cho Next.js (`examples/nextjs-site`)
- Đọc JSON từ `integration.contentSource` tại build-time (`generateStaticParams` + SSG).
- Sinh metadata chuẩn bằng Next.js Metadata API (`generateMetadata`).
- Render JSON-LD bằng `@postcms/core` (`buildJsonLd`).
- Sinh `sitemap.ts` và `robots.ts` tự động từ danh sách bài đã xuất bản.
- Cung cấp Preview Route (`/preview`) kiểm tra HMAC token ngắn hạn, ép `robots: { index: false, follow: false }`, và render bằng chính component bài viết của website.

## 4. Adapter cho Static HTML/CSS/JS Website (`examples/static-site`)
- Chạy script build-time SSG đọc JSON từ `integration.contentSource`.
- Ánh xạ dữ liệu vào file template HTML sẵn có (ví dụ `templates/post.html`) theo `fieldMapping`.
- Chèn HTML metadata (`<title>`, meta description, canonical, robots, Open Graph, Twitter Card) và `<script type="application/ld+json">` ngay trong file HTML tĩnh đầu ra (`/posts/[slug]/index.html` hoặc `/posts/[slug].html` tùy `outputFilePattern`).
- Sinh `sitemap.xml` và `robots.txt` tại build-time.
- Hỗ trợ Preview thông qua Cloudflare Pages Function / Node preview server với HMAC token ngắn hạn và header `X-Robots-Tag: noindex, nofollow`.
- Nếu `integration.renderMode === "client"`, Adapter phát cảnh báo rõ ràng về rủi ro SEO.
