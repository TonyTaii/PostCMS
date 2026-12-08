# Website Profile Specification (`website.config.json`)

Schema kiểm chứng: [website.config.schema.json](../schemas/website.config.schema.json).

Mỗi website nhận tự quản lý một file `website.config.json` độc lập trong repository của mình, không phụ thuộc vào mã nguồn CMS.

## Cấu trúc các trường

| Trường | Kiểu | Mô tả |
|---|---|---|
| `siteId` | string | Định danh duy nhất (khớp với `Website ID` trong sheet `WEBSITES` của CMS) |
| `siteName` | string | Tên hiển thị của website |
| `siteUrl` | URI | Domain chính thức của website (không có dấu `/` cuối) |
| `framework` | enum | `nextjs`, `static`, `react`, `astro`, `eleventy`, `hugo`, `custom` |
| `language` | string | Ngôn ngữ mặc định (ví dụ `vi-VN`, `en-US`) |
| `integration.type` | enum | `json`, `api`, `github` |
| `integration.contentSource` | string | Đường dẫn thư mục hoặc file JSON bài viết trong repo |
| `integration.imageDestination` | string | Thư mục lưu ảnh trong repo (ví dụ `public/images/posts`) |
| `integration.imagePublicBase` | string | Prefix URL công khai của ảnh (ví dụ `/images/posts`) |
| `integration.renderMode` | enum | `static`, `ssg`, `ssr`, `isr`, `client` (cảnh báo nếu chọn `client`) |
| `postTemplate.routePattern` | string | Mẫu URL bài viết (ví dụ `/tin-tuc/{slug}`, `/posts/{slug}`) |
| `postTemplate.outputFilePattern` | string | (Static) Mẫu file HTML xuất ra (ví dụ `posts/{slug}/index.html`) |
| `fieldMapping` | object | Bảng ánh xạ `{ templateFieldName: "cms.json.path" }` |
| `seo` | object | `organizationName`, `organizationUrl`, `logo`, `defaultRobots`, `locale`, `twitterHandle` |
| `preview` | object | `enabled`, `endpointUrl`, `tokenHeader` |

## Nguyên tắc cách ly
- Mỗi website giữ `website.config.json` riêng; thông tin Organization, logo, domain và canonical chỉ áp dụng cho chính website đó.
- CMS đọc thông tin repo/branch/path từ sheet `WEBSITES` để xuất bản đúng thư mục mà không sửa template hay CSS của website.
