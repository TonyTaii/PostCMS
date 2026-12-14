# Hướng Dẫn Sử Dụng Toàn Diện — PostCMS Studio & StaticPress Engine

Tài liệu này hướng dẫn từng bước từ cài đặt lần đầu, tham gia nhóm bằng **Mã mời Workspace**, chuyển đổi website WordPress sang Static, khởi tạo hạ tầng Bunny.net 1-Click + Custom Domain/SSL, thiết kế giao diện trong **Template Studio** (kèm **AI Template Crawler từ URL**), nhập bài cũ giữ top SEO (**Migration**), đến quy trình viết bài & xuất bản hằng ngày.

---

## Mục lục

1. [Tổng quan kiến trúc & nguyên tắc lưu trữ](#1-tổng-quan-kiến-trúc--nguyên-tắc-lưu-trữ)
2. [Cài đặt & Khởi chạy lần đầu (Onboarding Wizard)](#2-cài-đặt--khởi-chạy-lần-đầu-onboarding-wizard)
3. [Cấu hình ban đầu trong Cài đặt & Keys](#3-cấu-hình-ban-đầu-trong-cài-đặt--keys)
4. [Quy trình A: Chuyển Website WordPress sang Static & Live trên Bunny CDN](#4-quy-trình-a-chuyển-website-wordpress-sang-static--live-trên-bunny-cdn)
5. [Template Studio (3 bước) & AI Template Crawler từ URL](#5-template-studio-3-bước--ai-template-crawler-từ-url)
6. [Quy trình B: Viết bài mới (URL AI / Thủ công Rich Paste) & Xuất bản hằng ngày](#6-quy-trình-b-viết-bài-mới-url-ai--thủ-công-rich-paste--xuất-bản-hằng-ngày)
7. [Làm việc nhóm nhiều máy (Windows & macOS) với Cloudflare D1 Realtime Sync](#7-làm-việc-nhóm-nhiều-máy-windows--macos-với-cloudflare-d1-realtime-sync)
8. [Sao lưu, Chuyển máy & Xử lý nhanh sự cố](#8-sao-lưu-chuyển-máy--xử-lý-nhanh-sự-cố)

---

## 1. Tổng quan kiến trúc & nguyên tắc lưu trữ

```text
PostCMS Studio (Windows / macOS Electron Desktop App hoặc Local Web :3000)
├── SQLite cục bộ (cms.db)         # Lưu Websites, Bài viết, Templates, Outbox & API Keys (0ms local read/write)
├── StaticPress Engine (Rust+CDP)  # Convert WordPress -> Static chuẩn SEO, Upload/Download đa luồng Bunny Storage
├── AI Editorial & Template Engine # Gemini / OpenAI / Anthropic / DeepSeek + AI Template Crawler từ URL
├── Cloudflare D1 Realtime Sync    # Đồng bộ 2 chiều nhiều máy theo monotonic sequence (seqCursor)
└── Cloudflare Publisher Worker    # Ký HMAC-SHA256 -> Bunny Storage + Bunny CDN + Purge Cache + Custom SSL
```

**Phân tách dữ liệu rõ ràng & an toàn:**
- **Cục bộ từng máy (`cms.db`)**: lưu toàn bộ dữ liệu làm việc tức thì; API keys bí mật (`AI_API_KEY`, `BUNNY_ACCOUNT_KEY`, `GITHUB_TOKEN`,...) và đường dẫn thư mục Static theo hệ điều hành (`static_folder_path`) **không bao giờ** đẩy lên Git hay ghi đè chéo giữa Windows/macOS.
- **Cloudflare D1**: lưu mục lục bài đã xuất bản (~5–8 KB/bài, Free Tier 500 MB chứa được 50.000–70.000 bài), Bunny Storage Password đã mã hóa **AES-256-GCM**, và bảng đồng bộ `cms_sync_records` có bộ đếm `seq` tăng dần.
- **Bunny Storage + Pull Zone CDN**: lưu toàn bộ file HTML tĩnh, tài nguyên `/wp-content/` từ WordPress gốc, và ảnh bài viết mới `/media/<article_id>/`.

---

## 2. Cài đặt & Khởi chạy lần đầu (Onboarding Wizard)

### 2.1. Cài bản Desktop (Khuyên dùng cho người dùng cuối — không cần Node/Rust)
1. Tải bộ cài đặt mới nhất tại **[GitHub Releases](https://github.com/TonyTaii/PostCMS/releases)**:
   - **Windows (x64)**: `PostCMS-Studio-<ver>-win-x64-nsis.exe` (bộ cài) hoặc `PostCMS-Studio-<ver>-win-x64-portable.exe` (chạy ngay).
   - **macOS (Apple Silicon M1/M2/M3/M4)**: `PostCMS-Studio-<ver>-mac-arm64.dmg` → kéo **PostCMS Studio.app** vào thư mục **Applications**.
2. **Riêng macOS (lần mở đầu tiên)**: do app chưa ký Apple Developer Certificate, nếu macOS báo không xác minh được, mở Terminal chạy 1 lần:
   ```bash
   xattr -cr "/Applications/PostCMS Studio.app"
   ```
3. **Vị trí lưu dữ liệu bản Desktop**:
   - Windows: `%APPDATA%\postcms-local-cms\data\cms.db` và `%APPDATA%\postcms-local-cms\dist-sites\`
   - macOS: `~/Library/Application Support/postcms-local-cms/data/cms.db` và `~/Library/Application Support/postcms-local-cms/dist-sites/`

### 2.2. Chạy từ mã nguồn (Developer)
Yêu cầu **Node.js 24+** và **Google Chrome / Microsoft Edge**:
```powershell
cd local-cms
npm install
npm start          # Hoặc chạy start.bat trên Windows -> mở http://localhost:3000
```

### 2.3. Màn hình Onboarding Wizard khi mở lần đầu
Khi chưa có Website nào trong máy, **Onboarding Wizard** sẽ tự mở với 3 lựa chọn:
1. **Tham gia nhóm (1 chạm)**: dán **Mã mời Workspace** (`POSTCMS-WS1-...`) lấy từ máy chính → hệ thống tự cấu hình Worker + kéo toàn bộ Websites, Bài viết, Template, Tác giả từ Cloud D1 về máy và tự ưu tiên xem giao diện trực tiếp bằng **Bunny CDN** (không cần tải thư mục Static về ổ cứng).
2. **Khởi tạo máy chính (Admin)**: đi tới **Cài đặt & Keys** để nhập Worker URL, HMAC Secret, AI Key và Bunny Account Key.
3. **Convert ngay 1 website WordPress**: mở thẳng tab **⚡ Convert WP → Static**.

---

## 3. Cấu hình ban đầu trong Cài đặt & Keys

Mở menu **Cài đặt & Keys** bên trái và thiết lập 1 lần duy nhất:

1. **AI Content & SEO Engine**:
   - Chọn **AI Provider** (`Gemini`, `OpenAI`, `Anthropic`, `DeepSeek`), dán **AI API Key**.
   - Bấm **Tải danh sách Model** → chọn model ổn định (khuyên dùng `gemini-2.5-flash` hoặc `gemini-2.5-flash-lite`).
   - Chọn **Chế độ Rewrite mặc định** (`rewrite` / `keep_source`) và **Văn phong (Tone)** mặc định.
2. **Cloudflare Static Publisher Worker & D1 Sync**:
   - **Publisher Worker URL**: dán URL Worker (vd `https://postcms-publisher-worker.<subdomain>.workers.dev`).
   - **Publisher HMAC Secret**: nhập đúng secret đã cài qua `wrangler secret put PUBLISHER_HMAC_SECRET` (≥ 32 ký tự).
   - Bấm **Kiểm tra Worker** để xác nhận kết nối `200 OK`.
3. **Bunny Account API Key** *(mở khóa 1-Click Bunny Auto, Custom Domain/SSL, Purge Cache và Kéo Static)*:
   - Lấy tại **Bunny Dashboard → Account Settings → API**.
4. **Quản lý Tác giả / Admin**:
   - Thêm danh sách tác giả (Tên + Chức danh) và chọn 1 người làm **Mặc định** để điền vào bài viết & Schema `Person` (tốt cho SEO E-E-A-T).
5. Bấm **Lưu Cài Đặt**.

---

## 4. Quy trình A: Chuyển Website WordPress sang Static & Live trên Bunny CDN

> Dùng khi muốn biến một website WordPress đang chạy thành Static Site siêu nhẹ trên Bunny CDN mà **giữ nguyên 100% giao diện, CSS, URL và thứ hạng SEO**.

### Bước 1: Convert WordPress → Static Local
1. Mở tab **⚡ Convert WP → Static**.
2. Chọn **Website đích** là **`➕ Website mới (tự động tạo trong CMS)`**.
3. Dán **URL WordPress nguồn** (vd `https://example.vn`) → hệ thống tự điền Website ID, tên hiển thị, tên Bunny Storage Zone và thư mục Static Local (`dist-sites/<website_id>`).
4. Giữ nguyên các tùy chọn mặc định:
   - ☑ **Đồng bộ chuẩn PostCMS**: xuất đường dẫn root-relative (`/wp-content/...`), xử lý Swiper bị đóng băng, gắn marker `data-postcms-*` và tạo `.staticpress-manifest.json`.
   - ☑ **Tự gắn Thư mục Static Local** & **Tự cập nhật Route Pattern** (`/{slug}` hoặc `/tin-tuc/{slug}`).
   - ☑ **Tự động chạy Trích Template Studio**.
5. Bấm **▶ Bắt đầu Convert WP → Static** và theo dõi log trực tiếp.

### Bước 2: Kiểm tra bản Static bằng Live Server cục bộ
- Convert xong, bấm **Kiểm tra Static (Live Server)** để mở máy chủ cục bộ **`http://127.0.0.1:4173/`** (chạy từ gốc `/` giống hệt Bunny CDN).
- Kiểm tra Header, Footer, menu, ảnh, slider trước khi đẩy lên mạng.

### Bước 3: Khởi tạo Bunny Storage + Pull Zone CDN (1-Click) & gắn Domain/SSL
1. Vào tab **Quản lý Websites** → bấm **`☁ Tạo Bunny Auto`** ở dòng website vừa tạo.
2. Hệ thống tự tạo **Storage Zone**, lấy **Storage Password**, tạo **Pull Zone CDN** (`https://<zone>.b-cdn.net`), lưu key cục bộ và mã hóa AES-256-GCM đồng bộ thẳng lên Worker D1.
3. **Gắn Custom Domain + Free SSL/HTTPS**:
   - Trong chi tiết Website, nhập tên miền chính (vd `example.vn` / `www.example.vn`) → bấm **Thêm Custom Domain**.
   - Tại nhà cung cấp DNS (Cloudflare/tenten/...), trỏ bản ghi **CNAME** về `<zone>.b-cdn.net`.
   - Bấm **Bật Free SSL / Force SSL** ngay trong PostCMS Studio (không cần mở Bunny Dashboard).

### Bước 4: Thiết kế / tinh chỉnh giao diện trong **Template Studio**
- Xem chi tiết tại [Mục 5](#5-template-studio-3-bước--ai-template-crawler-từ-url) để hoàn thiện đủ 4 thành phần: **Post**, **Card**, **Home Grid**, **News Archive**.

### Bước 5: Nhập bài viết cũ giữ nguyên SEO trong **WP / Static Migration**
1. Vào tab **🔄 WP / Static Migration** → chọn Website → chọn nguồn **Thư mục Static Local**.
2. Chọn cấu hình khuyến nghị:
   - **Chế độ ảnh**: `Giữ nguyên link ảnh hiện có (keep_bunny)` để giữ nguyên `/wp-content/uploads/...`, bảo toàn SEO hình ảnh & không trùng dung lượng.
   - **Hành động**: `Adopt (Giữ nguyên HTML cũ)` nếu chỉ cần đưa bài vào mục lục/Grid/Sitemap, hoặc `Re-render` nếu muốn render lại bài cũ theo Template Studio mới.
3. Bấm **Quét bài viết** (ưu tiên `post-sitemap*.xml`, tự lọc bỏ WP Page như `/lien-he/`, `/gioi-thieu/` và trang phân trang `/tin-tuc/2/`) → kiểm tra danh sách → bấm **Thực thi Migration**.
4. Vào **Dự án Website** → bấm **Đưa vào Local Static & Xem thử** để kiểm tra Grid trang chủ + Archive + trang bài viết trên `127.0.0.1:4173`.

### Bước 6: Upload toàn bộ Static lên Bunny (Lần đầu)
1. Vào tab **⚡ Convert WP → Static** → mục **Đẩy toàn bộ Static lên Bunny**.
2. Chọn Website, **để trống ô Password** (app tự lấy key đã lưu ở Bước 3) → bấm **☁ Upload toàn bộ thư mục Static lên Bunny**.
3. Mở `https://<zone>.b-cdn.net` (hoặc domain chính đã gắn SSL) để kiểm tra site đã live.

---

## 5. Template Studio (3 bước) & AI Template Crawler từ URL

Tab **🎨 Template Studio** được tổ chức theo **Quy trình 3 bước trực quan** cho 4 thành phần (`post_template_html`, `card_template_html`, `home_template_html`, `archive_template_html`):

### Bước 1 — Chọn nguồn giao diện (4 cách linh hoạt)
1. **Trích từ Thư mục Static Local**: đọc trực tiếp HTML/Header/Footer/CSS từ `dist-sites/<website_id>`.
2. **Trích trực tiếp từ Bunny Storage**: dùng khi máy tính của bạn **không có thư mục Static Local** (vd máy đồng nghiệp vừa join nhóm qua D1 Sync).
3. **Áp dụng Preset dựng sẵn (giữ nguyên Header/Footer/Font thương hiệu)**:
   - Chọn các Preset như `Elysian Biophilic Luxury`, `Modern Magazine`,... → hệ thống tự lấy Header/Footer từ trang con (tránh dính CSS trong suốt của trang chủ) và bọc CSS Responsive chuẩn Desktop/Tablet/Mobile.
4. **🕷 AI Template Crawler từ bất kỳ URL nào (Tính năng mới)**:
   - Dán URL trang chủ / trang tin tức / bài viết mẫu của một website tham khảo bất kỳ.
   - Chọn chế độ render: `Auto` (tự động dùng **Headless Chrome** cho SPA/JS-heavy hoặc fetch nhanh cho HTML tĩnh).
   - Chọn các phần cần tạo (`Card`, `Archive`, `Post`, `Home`) + ghi chú phong cách tùy chọn (`styleNotes`).
   - Hệ thống tự trích xuất Design Tokens (framework, fonts, màu chủ đạo/accent/nền/chữ, cấu trúc Header/Footer/Grid/Article) và dùng AI tổng hợp thành HTML Template chuẩn placeholder động của PostCMS (`{{title}}`, `{{excerpt}}`, `{{featured_image}}`, `{{content}}`, `{{related_posts}}`,...).

### Bước 2 — Chỉnh sửa & Xem thử Responsive
- Chuyển qua lại giữa các tab **Bài viết (Post)**, **Thẻ tin (Card)**, **Trang chủ (Home)**, **Trang tin tức (Archive)**.
- Dùng thanh **Responsive Preview Switcher** (`Desktop / Tablet / Mobile`) để kiểm tra giao diện ngay trong app.
- Nếu máy không có thư mục Static Local, hệ thống tự kích hoạt **Bunny CDN CSS fallback** để hiển thị đúng font & CSS thật.

### Bước 3 — Lưu, Đưa vào Thư viện & Đẩy lên Bunny
- Bấm **Lưu Template** (tự đồng bộ sang Cloud D1 cho cả nhóm).
- Bấm **Lưu vào Thư viện** để tái sử dụng nhanh cho các website khác.
- Bấm **Đẩy Template lên Bunny** (hoặc **Build Local Static**) để áp dụng ngay ra site thật.

---

## 6. Quy trình B: Viết bài mới (URL AI / Thủ công Rich Paste) & Xuất bản hằng ngày

Vào menu trái → chọn **Tên dự án Website** muốn đăng bài.

### Cách 1: Nhập URL nguồn + AI Rewrite
1. Dán 1 hoặc nhiều link bài báo vào ô **Nhập nhanh URL** (mỗi dòng 1 link) → bấm **Nhập URL**.
2. Chọn chế độ **✍️ Có Rewrite** (hoặc **📄 Giữ nguồn**) và chọn **Văn phong (Tone)**.
3. Tích chọn các bài → bấm **✨ Chạy AI trọn gói (Extract → Viết → SEO → Validate)**.
   - Có thể chọn Tone khác và bấm **🔄 Rewrite lại** bất kỳ lúc nào.

### Cách 2: Viết bài thủ công (Smart Rich Paste)
1. Bấm **✍️ Viết bài thủ công** (mở bản nháp trong bộ nhớ, chưa ghi DB).
2. Copy toàn bộ bài viết (chữ, heading, ảnh) từ Word / Google Docs / Web → dán (`Ctrl + V` / `Cmd + V`) vào **Khung Dán & Hiển thị Nội dung**.
   - Hệ thống tự phân tích thành structured blocks, tự điền Tiêu đề, Slug, Excerpt, SEO Metadata.
3. Nếu cần AI viết lại bản vừa dán: chọn Tone → bấm **🔄 Rewrite** để xem ngay kết quả trước khi lưu.
4. Chọn **Tác giả** và **Ngày xuất bản** → bấm **💾 Lưu vào Database** (hoặc **✅ Lưu & Duyệt**).

### Xuất bản bài viết (2 luồng)
- **Luồng 1 — Có Thư mục Static Local (khuyên dùng khi muốn xem trước cục bộ)**:
  1. Tích chọn bài → bấm **✅ Duyệt (Approved)**.
  2. Bấm **🔗 Đưa vào Local Static & Xem thử** → tải ảnh về `/media/<article_id>/`, build trang bài viết + cập nhật Grid trang chủ + Archive + `posts-index.json` + `sitemap.xml`, bật Live Server `127.0.0.1:4173`.
  3. Duyệt OK → bấm **🚀 Publish Batch** → chỉ đẩy phần thay đổi lên Bunny + tự **Purge Cache CDN**.
- **Luồng 2 — Không có Thư mục Static Local (làm việc từ xa / máy thành viên)**:
  1. Tích chọn bài → bấm **✅ Duyệt (Approved)**.
  2. Bấm thẳng **🚀 Publish Batch** → Cloudflare Worker tự tải ảnh về Bunny `/media/<article_id>/`, render HTML theo Template Studio, cập nhật listing/sitemap và Purge Cache CDN.

---

## 7. Làm việc nhóm nhiều máy (Windows & macOS) với Cloudflare D1 Realtime Sync

### 7.1. Đồng bộ dữ liệu CMS (Websites, Bài viết, Templates, Tác giả)
1. **Trên máy chính (Admin)**:
   - Đảm bảo Cloudflare Worker đã deploy phiên bản mới nhất (hỗ trợ migration `0005_cms_sync_seq.sql`).
   - Vào **Cài đặt & Keys → Mục 2** → bấm **⬆ Đẩy toàn bộ dữ liệu máy này lên D1 (Lần đầu)**.
   - Bấm **Tạo Mã mời Workspace** → copy chuỗi `POSTCMS-WS1-...` gửi cho đồng nghiệp.
2. **Trên máy thành viên (Windows hoặc macOS)**:
   - Mở **PostCMS Studio** → trong **Onboarding Wizard** (hoặc **Cài đặt & Keys**), dán **Mã mời Workspace** và bấm **Kết nối**.
   - Toàn bộ danh sách Website, Bài viết, Template và Tác giả sẽ được kéo về tức thì theo monotonic sequence (`seqCursor`).
   - Từ đó trở đi, mọi thay đổi tự đồng bộ 2 chiều qua `sync_outbox` (push debounce 400ms, pull tăng dần mỗi 15 giây).

### 7.2. Đồng bộ thư mục Static giữa các máy (khi cần)
- Máy thành viên **không bắt buộc** phải tải thư mục Static Local (vẫn viết bài, xem preview qua Bunny CDN CSS fallback và Publish Batch bình thường).
- Nếu cần chỉnh sửa sâu Static Local trên máy khác: vào tab **⚡ Convert WP → Static** → chọn Website → bấm **⬇ Kéo Static từ Bunny về Local** (tải đa luồng và tự bỏ qua các file trùng SHA-256).

---

## 8. Sao lưu, Chuyển máy & Xử lý nhanh sự cố

### Sao lưu 1 file duy nhất
- Toàn bộ cấu hình, bài viết, template, tác giả và keys nằm trong 1 file duy nhất: **`cms.db`** (`local-cms/data/cms.db` ở chế độ dev, hoặc thư mục `userData` ở bản Desktop).
- Nên sao lưu định kỳ `cms.db` lên Google Drive / OneDrive.

### Bảng xử lý nhanh sự cố phổ biến

| Tình huống | Cách xử lý nhanh |
| :--- | :--- |
| Đã Publish nhưng web live vẫn hiện bản cũ | Bấm **⚡ Purge Cache** trên Website + nhấn `Ctrl + Shift + R` (`Cmd + Shift + R`). |
| AI trả về `HTTP 503 UNAVAILABLE` | Đổi sang model khác (vd `gemini-2.5-flash` / `gemini-2.5-flash-lite`) trong **Cài đặt & Keys**. |
| D1 Sync báo lỗi hoặc không đồng bộ `seq` | Chạy `npx wrangler d1 migrations apply postcms-publisher-db --remote` và `npx wrangler deploy` trong `publisher-worker/`. |
| macOS chặn mở `PostCMS Studio.app` | Chạy 1 lần: `xattr -cr "/Applications/PostCMS Studio.app"`. |

Xem bảng chẩn đoán chi tiết đầy đủ tại **[TROUBLESHOOTING.md](./TROUBLESHOOTING.md)**.
