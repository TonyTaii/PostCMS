# SEO Specification (Framework-Agnostic)

## 1. Phân tách trách nhiệm
- **CMS** cung cấp dữ liệu SEO chuẩn hóa trong trường `seo` của Universal Content JSON.
- **Website nhận** sử dụng dữ liệu từ CMS kết hợp với `website.config.json` của riêng mình để render ra HTML thực tế tại build-time / SSR.
- Không nhúng domain, Organization hay logo của website này vào dữ liệu xuất bản cho website khác.

## 2. Thành phần HTML Metadata bắt buộc ở Website nhận
1. `<title>`: ưu tiên `seo.title`, fallback `content.title`.
2. `<meta name="description">`: ưu tiên `seo.description`, fallback `content.excerpt`.
3. `<link rel="canonical">`:
   - Nếu `seo.canonical` có giá trị hợp lệ → dùng giá trị đó (ví dụ syndication có chủ đích).
   - Mặc định (`seo.canonical` là `null` hoặc rỗng) → Website tự sinh **self-referencing canonical** từ `siteUrl` + `routePattern` + `slug`.
   - Tuyệt đối không tự ý canonical mọi website về cùng một domain.
4. `<meta name="robots">`: ghép từ `seo.robots` (`index`/`noindex`, `follow`/`nofollow`, `noarchive`, `nosnippet`, `max-snippet`, `max-image-preview`, `max-video-preview`). Với bản Draft/Preview luôn ép `noindex, nofollow`.
5. **Open Graph**: `og:type`, `og:title`, `og:description`, `og:image` (URL tuyệt đối), `og:image:alt`, `og:url`, `og:site_name`, `og:locale`, và `article:published_time`, `article:modified_time`, `article:section`, `article:tag`.
6. **Twitter Card**: `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`, `twitter:image:alt`.

## 3. Schema.org JSON-LD (`@graph`)
Mỗi trang bài viết render một khối `<script type="application/ld+json">` chứa `@context: "https://schema.org"` và `@graph` gồm:
- `Organization` (từ `website.config.json`: `organizationName`, `organizationUrl`, `logo` dạng `ImageObject`)
- `WebSite` (liên kết `publisher` → `Organization`)
- `WebPage` (hoặc `seo.schema.pageType`, liên kết `isPartOf` → `WebSite`, `breadcrumb` → `BreadcrumbList`)
- `BreadcrumbList` (Trang chủ → Chuyên mục → Bài viết dùng `seo.breadcrumbsTitle` hoặc `content.title`)
- `Article` / `NewsArticle` / `BlogPosting` (theo `seo.schema.articleType`, chứa `headline`, `description`, `image` dạng `ImageObject`, `datePublished`, `dateModified`, `author` dạng `Person`, `publisher` → `Organization`, `mainEntityOfPage`)
- `VideoObject` (tự động bổ sung nếu bài viết có block `video`).

## 4. Sitemap & Robots.txt
- `sitemap.xml`: chỉ liệt kê các bài viết có `status === "published"` và `seo.robots.index !== false`. **Không bao giờ đưa Draft/Preview vào sitemap.**
- `robots.txt`: cho phép crawl nội dung công khai, khai báo `Sitemap: <siteUrl>/sitemap.xml`, và chặn đường dẫn preview (`Disallow: /preview` hoặc `/api/preview`).

## 5. Cảnh báo cho Static Website
Website tĩnh **phải tạo HTML hoàn chỉnh tại build time (pre-render / SSG)**. Nếu chỉ dùng 1 file HTML rỗng rồi dùng JavaScript phía trình duyệt `fetch()` JSON sau khi tải trang, công cụ tìm kiếm có thể không đọc được đầy đủ metadata/JSON-LD và đây **không phải phương án SEO tối ưu**.
