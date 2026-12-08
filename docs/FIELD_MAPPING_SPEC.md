# Dynamic Field Mapping Specification

## 1. Mục đích
Cho phép mỗi website tự khai báo bảng ánh xạ (`fieldMapping`) giữa các trường động trong template hiện có của website và các đường dẫn JSON chuẩn trong Universal Content JSON mà không cần đổi tên class, ID, props hay cấu trúc HTML.

## 2. Bảng ánh xạ chuẩn mặc định

| Dynamic Field | CMS JSON Path |
|---|---|
| `post_title` | `content.title` |
| `post_slug` | `content.slug` |
| `post_excerpt` | `content.excerpt` |
| `post_content` | `content.content` |
| `post_thumbnail` | `media.featuredImage.src` |
| `post_thumbnail_alt` | `media.featuredImage.alt` |
| `post_category` | `content.category.name` |
| `post_author` | `content.author.name` |
| `post_date` | `publication.publishedAt` |
| `seo_title` | `seo.title` |
| `seo_description` | `seo.description` |
| `seo_canonical` | `seo.canonical` |
| `og_image` | `seo.openGraph.image` |

## 3. Tùy chỉnh theo từng website
Trong `website.config.json`, website có thể khai báo bất kỳ tên trường nào mà template đang dùng:
```json
{
  "fieldMapping": {
    "headline": "content.title",
    "summary": "content.excerpt",
    "blocks": "content.content",
    "heroUrl": "media.featuredImage.src",
    "heroAlt": "media.featuredImage.alt",
    "topicName": "content.category.name",
    "writer": "content.author.name"
  }
}
```

## 4. Cơ chế thực thi (`packages/core/src/field-mapper.js`)
- Dùng hàm `getByPath(article, path)` hỗ trợ dot-notation an toàn (chặn prototype pollution như `__proto__`, `constructor`, `prototype`).
- Hỗ trợ đường dẫn dự phòng bằng dấu `|` (ví dụ: `"media.thumbnail.src|media.featuredImage.src"`).
- Không sửa đổi đối tượng bài viết gốc.
