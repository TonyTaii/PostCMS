# Universal Content Schema (`schemaVersion: 1.0.0`)

Nguồn chuẩn máy đọc (Single Source of Truth): [CONTENT_SCHEMA.json](../schemas/CONTENT_SCHEMA.json).

## 1. Mục tiêu
Chuẩn hóa hợp đồng dữ liệu bài viết và SEO giữa **Google Sheets CMS + AI Newsroom** và mọi **Website nhận nội dung** (Next.js, Static HTML/CSS/JS, React, Astro, Hugo...) mà không phụ thuộc vào framework frontend hay giao diện cụ thể.

## 2. Cấu trúc tổng thể

| Nhóm trường | Mục đích | Bắt buộc |
|---|---|---|
| System Metadata (`schemaVersion`, `id`, `status`, `createdAt`, `updatedAt`) | Quản lý phiên bản schema, định danh bất biến và vòng đời bài viết | Có |
| `content` | Nội dung bài viết, structured blocks, phân loại, tác giả, nguồn tham khảo | Có |
| `media` | Ảnh đại diện (`featuredImage`), ảnh thu nhỏ (`thumbnail`), thư viện ảnh (`gallery`) | Có |
| `seo` | Basic SEO, Robots, Open Graph, Twitter Card, Schema.org hints | Có |
| `publication` | Thời gian xuất bản (`publishedAt`), cập nhật (`modifiedAt`), ngôn ngữ (`language`) | Có |
| `distribution` | Danh sách website nhận và các bản ghi đè (`overrides`) riêng cho từng website | Không |

## 3. Structured Content Blocks (`content.content`)
CMS **không lưu HTML giao diện, CSS, hay JavaScript** trong nội dung. Mọi nội dung là mảng các block thuần dữ liệu gồm 10 loại chuẩn:

1. `paragraph`: `{ type: "paragraph", text }`
2. `heading`: `{ type: "heading", level: 2..6, text, anchor? }` (không dùng `level: 1` vì `<h1>` thuộc về `content.title` của template website)
3. `image`: `{ type: "image", src, alt, caption?, credit?, width?, height?, mimeType? }`
4. `gallery`: `{ type: "gallery", caption?, items: MediaItem[] }`
5. `quote`: `{ type: "quote", text, attribution?, sourceUrl? }`
6. `list`: `{ type: "list", style: "unordered" | "ordered", items: string[] }`
7. `table`: `{ type: "table", caption?, headers: string[], rows: string[][] }`
8. `video`: `{ type: "video", url, title, caption?, thumbnailUrl?, duration?, uploadDate? }`
9. `embed`: `{ type: "embed", provider, url, title?, caption? }` (chỉ cho phép provider trong whitelist: `youtube`, `vimeo`, `x`, `twitter`, `instagram`, `tiktok`, `spotify`, `codepen`)
10. `separator`: `{ type: "separator" }`

## 4. Quy tắc Media
- Đường dẫn `src` phải là đường dẫn tương đối bắt đầu bằng `/` (ví dụ `/images/posts/art-001/hero.webp`) hoặc URL `https://` hợp lệ.
- Ưu tiên định dạng `image/webp` hoặc `image/avif`.
- Bắt buộc có `alt` mô tả nội dung ảnh; khuyến nghị có `width`, `height`, `credit` và `license`.

## 5. Multi-Website Overrides (`distribution.overrides`)
Khi một bài viết phân phối đến nhiều website, bản gốc trong `content`, `media`, `seo`, `publication` **không bị ghi đè**. Các thay đổi riêng theo `siteId` được lưu trong `distribution.overrides[siteId]` và được áp dụng khi tạo JSON xuất bản riêng cho website đó.
