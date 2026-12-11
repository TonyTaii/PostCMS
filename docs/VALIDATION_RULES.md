# Validation Rules Specification

Hệ thống Validation chạy ở cả PostCMS Studio (`local-cms/server/services/universal.ts`) và Node Core (`packages/core/src/content-validator.js`), phân loại mọi phát hiện thành 3 mức:

- **ERROR**: Chặn hoàn toàn thao tác Publish.
- **WARNING**: Cho phép tiếp tục nhưng bắt buộc biên tập viên xác nhận rõ ràng.
- **SUGGESTION**: Gợi ý tối ưu chất lượng biên tập & SEO.

## 1. Quy tắc ERROR (Chặn Publish)
1. **Schema Violation**: Không hợp lệ với `schemas/CONTENT_SCHEMA.json`.
2. **Required Fields**: Thiếu `id`, `content.title`, `content.slug`, `content.excerpt`, `content.content` (rỗng), `content.category.name`, `content.author.name`.
3. **Slug Invalid**: Không khớp `^[a-z0-9]+(?:-[a-z0-9]+)*$` hoặc trùng lặp trên cùng website đích.
4. **Unsafe Content**: Content block chứa thẻ `<script>`, `<iframe>`, `javascript:`, event handler (`onclick=`, `onerror=`), hoặc HTML giao diện/CSS inline.
5. **Embed / Video URL Invalid**: Embed provider không nằm trong whitelist hoặc URL không dùng `https://`.
6. **Media Missing / Invalid**: Thiếu `media.featuredImage.src`, thiếu `alt`, đường dẫn ảnh không phải relative `/` hoặc `https://`, hoặc ảnh chưa có xác nhận bản quyền/nguồn sử dụng khi lấy từ bên ngoài.
7. **SEO Required**: Thiếu `seo.title`, `seo.description`, `seo.openGraph.image`, `seo.openGraph.imageAlt`, `seo.twitter.card`.
8. **Canonical Invalid**: `seo.canonical` có giá trị nhưng không phải URL `https://` hợp lệ.
9. **Source Attribution Missing**: Bài viết có nguồn bên ngoài (`source.type !== "original"`) nhưng thiếu `source.name` hoặc `source.url`.
10. **Website / Distribution Invalid**: Website đích thiếu `GitHub repository`, `Branch`, `JSON destination`, hoặc cấu hình không hợp lệ.

## 2. Quy tắc WARNING (Cần xác nhận)
1. `seo.title` ngắn hơn 30 hoặc dài hơn 65 ký tự.
2. `seo.description` ngắn hơn 70 hoặc dài hơn 160 ký tự.
3. `seo.robots.index === false` trên bài viết đang chuẩn bị Publish (cảnh báo bài viết sẽ không được Google index).
4. `seo.canonical` trỏ sang domain khác domain website đích (cảnh báo cross-domain canonical).
5. Ảnh chưa ở định dạng tối ưu (`image/webp` hoặc `image/avif`) hoặc thiếu `width`/`height`.
6. `focusKeyphrase` không xuất hiện trong `seo.title` hoặc `content.title`.
7. Website static đang đặt `renderMode: "client"` (cảnh báo không tối ưu SEO).

## 3. Quy tắc SUGGESTION (Đề xuất cải thiện)
1. Bài viết thiếu heading cấp `H2`/`H3` để phân tách nội dung.
2. `keyphraseSynonyms` đang trống.
3. `breadcrumbsTitle` đang trống (sẽ fallback về `content.title`).
4. Thiếu `caption` hoặc `credit` cho ảnh nội dung.
5. Thời lượng đọc quá ngắn (< 300 từ).
