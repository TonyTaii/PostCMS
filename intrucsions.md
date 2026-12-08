# TASK: XÂY DỰNG UNIVERSAL HEADLESS CMS CONTENT & SEO DISTRIBUTION SYSTEM

## 1. MỤC TIÊU DỰ ÁN

Xây dựng hệ thống CMS trung tâm có khả năng quản lý, biên tập, tối ưu SEO và phân phối nội dung đến nhiều website độc lập.

CMS sử dụng:
- Google Sheets: Quản lý và biên tập nội dung.
- AI API: Phân tích, viết lại và tạo SEO metadata.
- GitHub: Lưu trữ dữ liệu JSON và hình ảnh.
- Cloudflare Pages: Hosting và triển khai website.
- Các website nhận nội dung: Next.js hoặc Static HTML/CSS/JS.

### Nguyên tắc cốt lõi

CMS không sở hữu giao diện website.

Website nhận có thể sử dụng bất kỳ công nghệ frontend nào, bao gồm:
- Next.js
- React
- HTML/CSS/JavaScript thuần
- Static Website
- Các framework frontend khác

CMS chỉ cung cấp dữ liệu nội dung và SEO theo một chuẩn thống nhất.

Website nhận sẽ sử dụng template, component và các trường dữ liệu động của chính nó để tạo trang bài viết.

**Không được yêu cầu website nhận phải chuyển sang Next.js, thay đổi framework hoặc sử dụng chung một giao diện.**

## 2. KIẾN TRÚC TỔNG THỂ

Thiết kế hệ thống theo mô hình:

Google Sheets CMS
→ AI Content Processing
→ Content & SEO Validation
→ Universal JSON
→ GitHub Repository
→ Website Data Integration
→ Dynamic Post Template
→ HTML Page
→ Search Engine

Mỗi website có:
- Giao diện riêng.
- Template bài viết riêng.
- CSS riêng.
- Component riêng.
- Cấu hình SEO riêng.
- Cấu hình kết nối CMS riêng.

CMS không được can thiệp vào các thành phần trên.

## 3. UNIVERSAL CONTENT JSON SCHEMA

Thiết kế một chuẩn JSON thống nhất để mọi website có thể đọc và sử dụng.

JSON phải phân biệt rõ:

### 3.1. System Metadata
- schemaVersion
- id
- status
- createdAt
- updatedAt

### 3.2. Content Fields

- title
- slug
- excerpt
- content
- category
- tags
- author
- source

### 3.3. Structured Content Blocks

Hỗ trợ:
- paragraph
- heading
- image
- gallery
- quote
- list
- table
- video
- embed
- separator

Mỗi block phải có cấu trúc thống nhất, dễ đọc bằng JavaScript hoặc bất kỳ ngôn ngữ lập trình nào.

Không lưu HTML giao diện hoặc CSS vào dữ liệu nội dung.

Không cho phép nội dung tự do chứa JavaScript hoặc mã thực thi nguy hiểm.

### 3.4. Media Fields

- featuredImage
- thumbnail
- image URL
- alt
- caption
- credit
- width
- height
- MIME type

Hình ảnh phải có đường dẫn tương đối hoặc URL tuyệt đối hợp lệ.

Hỗ trợ WebP và các định dạng ảnh tối ưu.

### 3.5. SEO Fields

**Basic SEO**
- title
- description
- focusKeyphrase
- keyphraseSynonyms
- canonical
- breadcrumbsTitle

**Robots**
- index
- follow
- noarchive
- nosnippet
- maxSnippet
- maxImagePreview
- maxVideoPreview

**Open Graph**
- type
- title
- description
- image
- imageAlt
- locale
- url
- siteName

**Twitter Card**
- card
- title
- description
- image
- imageAlt

**Schema**
- pageType
- articleType

Dữ liệu phải đủ để website nhận có thể tự tạo HTML metadata và Schema.org JSON-LD.

## 4. WEBSITE ADAPTER – LỚP TÍCH HỢP WEBSITE

Đây là thành phần đặc biệt quan trọng.

Không triển khai SEO Renderer hoặc giao diện bài viết chỉ dành riêng cho Next.js.

Thay vào đó, thiết kế một chuẩn tích hợp chung gọi là Website Adapter.

Mỗi website có một Adapter phù hợp với công nghệ hiện tại.

### 4.1. Adapter cho Next.js

Hỗ trợ:
- Đọc dữ liệu JSON từ CMS.
- Ánh xạ dữ liệu vào dynamic route.
- Sử dụng template bài viết hiện tại.
- Tạo metadata bằng Metadata API.
- Tạo JSON-LD.
- Tạo sitemap và robots.
- Hỗ trợ SSG và build-time data fetching.

Ví dụ:
`app/posts/[slug]/page.tsx`

### 4.2. Adapter cho Static Website

Hỗ trợ:
- Đọc JSON từ CMS.
- Sử dụng JavaScript để lấy dữ liệu bài viết.
- Ánh xạ dữ liệu vào các phần tử HTML có dynamic field.
- Sử dụng template bài viết có sẵn.
- Tạo hoặc cập nhật metadata trong HTML.
- Tạo Schema JSON-LD.
- Tạo trang bài viết tĩnh khi build hoặc generate.

Ví dụ cấu trúc:

`/posts/[slug]/index.html`

Hoặc:

`/posts/slug-bai-viet.html`

Không bắt buộc phải sử dụng một cấu trúc URL cụ thể. Phải tương thích với cấu trúc URL hiện có của website.

**Ưu tiên tạo HTML tĩnh hoàn chỉnh tại build time hoặc pre-render. Không phụ thuộc vào JavaScript phía trình duyệt để Google mới có thể đọc được nội dung và metadata SEO.**

Nếu website static chỉ có một file HTML rồi dùng JavaScript fetch JSON sau khi tải trang, phải cảnh báo đây không phải phương án SEO tối ưu.

## 5. DYNAMIC FIELD MAPPING

Mỗi website có thể định nghĩa các trường động tương ứng với template hiện tại.

Ví dụ:

| Dynamic Field | CMS JSON Field |
|---|---|
| post_title | content.title |
| post_slug | content.slug |
| post_excerpt | content.excerpt |
| post_content | content.content |
| post_thumbnail | media.featuredImage.src |
| post_thumbnail_alt | media.featuredImage.alt |
| post_category | content.category.name |
| post_author | content.author.name |
| post_date | publication.publishedAt |
| seo_title | seo.title |
| seo_description | seo.description |
| seo_canonical | seo.canonical |
| og_image | seo.openGraph.image |

Cho phép website khai báo mapping riêng nếu tên trường trong template khác nhau.

Không được bắt buộc mọi website phải thay đổi tên class, ID hoặc cấu trúc HTML để tương thích với CMS.

Có thể cung cấp một Adapter JavaScript hoặc API để ánh xạ dữ liệu.

## 6. SEO ENGINE ĐỘC LẬP VỚI FRAMEWORK

Thiết kế SEO specification chung để mọi loại website có thể triển khai.

CMS cung cấp SEO metadata.

Website nhận chịu trách nhiệm render:

- HTML title
- Meta description
- Canonical
- Robots
- Open Graph
- Twitter Card
- JSON-LD
- Breadcrumb
- Sitemap
- Robots.txt

Hỗ trợ Schema.org:
- Organization
- WebSite
- WebPage
- Article
- NewsArticle
- BlogPosting
- Person
- BreadcrumbList
- ImageObject
- VideoObject

Website phải tự bổ sung thông tin Organization, Publisher, logo và domain từ cấu hình riêng.

Không đưa domain hoặc Organization của website này vào website khác.

Canonical mặc định phải là URL của bài viết trên website hiện tại nếu nội dung được xuất bản như một trang độc lập.

Không tự ý canonical mọi website về cùng một domain.

## 7. WEBSITE PROFILE & FIELD MAPPING CONFIGURATION

Mỗi website có một cấu hình riêng, không phụ thuộc vào CMS.

Ví dụ:

`website.config.json`

```json
{
  "siteId": "website-a",
  "siteName": "Website A",
  "siteUrl": "https://example.com",
  "framework": "nextjs",
  "language": "vi-VN",

  "integration": {
    "type": "json",
    "contentSource": "/data/posts.json",
    "renderMode": "static"
  },

  "postTemplate": {
    "routePattern": "/tin-tuc/{slug}"
  },

  "fieldMapping": {
    "title": "content.title",
    "excerpt": "content.excerpt",
    "body": "content.content",
    "thumbnail": "media.featuredImage.src",
    "seoTitle": "seo.title",
    "seoDescription": "seo.description"
  },

  "seo": {
    "organizationName": "Website A",
    "logo": "/images/logo.png",
    "defaultRobots": "index,follow"
  }
}
```

Đây chỉ là ví dụ cấu hình. Không được giả định tất cả website có cùng route hoặc cùng cách lấy dữ liệu.

Hỗ trợ mở rộng Adapter cho website khác mà không phải thay đổi Universal Content Schema.

## 8. MULTI-WEBSITE DISTRIBUTION

Một bài viết có thể được phân phối đến nhiều website.

Mỗi website có thể tùy chỉnh:

- title
- slug
- excerpt
- content
- category
- tags
- thumbnail
- SEO title
- SEO description
- canonical
- robots
- publishedAt

Các tùy chỉnh này phải được lưu trong phần Distribution riêng, không làm thay đổi bản nội dung gốc.

Theo dõi trạng thái từng website độc lập.

Không báo thành công toàn bộ nếu chỉ có một website publish thành công.

## 9. PUBLISHING WORKFLOW

Quy trình:

1. Nhập URL hoặc nội dung nguồn vào Google Sheets.
2. AI phân tích và biên tập.
3. AI tạo Content JSON.
4. AI tạo SEO metadata.
5. Người dùng kiểm tra nội dung.
6. Chọn website nhận.
7. Kiểm tra cấu hình và field mapping của website.
8. Validation JSON và SEO.
9. Xử lý hình ảnh.
10. Người dùng xác nhận Publish.
11. Upload JSON và hình ảnh lên GitHub.
12. Trigger build/deployment nếu website sử dụng GitHub integration.
13. Ghi nhận trạng thái publish.

Không tự động publish khi chưa được người dùng xác nhận.

## 10. PREVIEW SYSTEM

Preview phải sử dụng giao diện thật của website nhận.

CMS không tạo giao diện preview chung thay thế giao diện website.

Hỗ trợ:
- Chọn website muốn preview.
- Gửi Draft đến website.
- Website render bằng template hiện tại.
- Hiển thị nội dung và SEO metadata dự kiến.
- Không đưa Draft vào sitemap.
- Không cho phép Google index preview.
- Sử dụng xác thực hoặc token ngắn hạn.

## 11. SECURITY & VALIDATION

- Không lưu API key hoặc GitHub token trong Google Sheets.
- Không thực thi JavaScript lấy từ JSON.
- Sanitize nội dung.
- Kiểm tra URL ảnh và embed.
- Kiểm tra slug.
- Kiểm tra canonical.
- Kiểm tra metadata.
- Kiểm tra Content Blocks.
- Kiểm tra trạng thái publish.
- Không để Draft bị index.
- Không cho phép dữ liệu từ CMS ghi đè tùy tiện vào source code website.

## 12. DELIVERABLES

Tạo tài liệu và thành phần sau:

1. `UNIVERSAL_CONTENT_SCHEMA.md`
2. `CONTENT_SCHEMA.json`
3. `SEO_SPECIFICATION.md`
4. `WEBSITE_ADAPTER_SPEC.md`
5. `WEBSITE_PROFILE_SPEC.md`
6. `FIELD_MAPPING_SPEC.md`
7. `PUBLISHING_WORKFLOW.md`
8. `VALIDATION_RULES.md`
9. `INTEGRATION_GUIDE_NEXTJS.md`
10. `INTEGRATION_GUIDE_STATIC_WEBSITE.md`

Tạo ví dụ tích hợp thực tế:

- Một website Next.js.
- Một website Static HTML/CSS/JavaScript.

Hai website phải dùng chung một JSON bài viết nhưng có giao diện khác nhau hoàn toàn.

Không thay đổi giao diện hiện có của hai website trong ví dụ tích hợp.

## 13. QUY TRÌNH THỰC HIỆN

### Phase 1 – Audit
Kiểm tra repository, cấu trúc dữ liệu và hệ thống hiện tại. Chưa sửa code.

### Phase 2 – Architecture
Đề xuất Universal Content Schema, SEO Specification, Website Adapter và Field Mapping.

### Phase 3 – Core Implementation
Xây dựng JSON Schema, validation và tài liệu kỹ thuật.

### Phase 4 – Website Adapters
Xây dựng ví dụ tích hợp Next.js và Static Website.

### Phase 5 – SEO Testing
Kiểm tra HTML thực tế, metadata, JSON-LD, canonical, sitemap và robots.

### Phase 6 – Documentation
Hoàn thiện hướng dẫn để có thể tích hợp website mới mà không phải xây dựng lại CMS.

## 14. ĐIỀU KIỆN NGHIỆM THU

Hệ thống phải đáp ứng:

1. CMS không phụ thuộc framework frontend.
2. Một JSON có thể dùng cho Next.js và Static Website.
3. Mỗi website giữ nguyên thiết kế riêng.
4. Website nhận tự ánh xạ dữ liệu vào các trường động.
5. SEO metadata được render thành HTML thực tế.
6. JSON-LD hợp lệ.
7. Canonical chính xác theo từng website.
8. Sitemap và robots hoạt động.
9. Hỗ trợ nhiều website và nhiều cấu hình khác nhau.
10. Có tài liệu tích hợp website mới.
11. Có ví dụ thực tế chạy được.
12. Không làm thay đổi source code hoặc giao diện website ngoài phạm vi được yêu cầu.

**YÊU CẦU CUỐI:**

Không được biến dự án thành một nền tảng Next.js độc quyền.

Đây là hệ thống CMS phân phối dữ liệu đa nền tảng. Universal JSON là hợp đồng dữ liệu giữa CMS và website nhận. Website Adapter là lớp chuyển đổi dữ liệu thành các trường động của template. SEO Specification là tiêu chuẩn đầu ra chung.

Hãy ưu tiên tính độc lập, khả năng mở rộng và khả năng tích hợp với những website đã tồn tại.