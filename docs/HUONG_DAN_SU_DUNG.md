# Hướng Dẫn Sử Dụng Toàn Diện — PostCMS Studio & StaticPress Engine (v1.4.2)

Tài liệu này hướng dẫn từng bước từ cài đặt lần đầu, tham gia nhóm bằng **Mã mời Workspace**, **Quản lý User & Phân quyền 4 vai trò + Audit Log**, chuyển đổi website WordPress sang Static, khởi tạo hạ tầng Bunny.net 1-Click + Custom Domain/SSL, thiết kế giao diện trong **Template Studio** (phân tách **Kiểu bố cục Preset** & **Mẫu đã lưu**, kèm **AI Template Crawler từ URL**), nhập bài viết từ **Trang Tin tức Website bất kỳ / WordPress / Bunny** (**Migration Center** có kiểm soát hạn mức AI RPM/TPM/RPD), đến quy trình viết bài, xuất bản nhanh & tự động cập nhật trong app.

---

## Mục lục

1. [Tổng quan kiến trúc & nguyên tắc lưu trữ](#1-tổng-quan-kiến-trúc--nguyên-tắc-lưu-trữ)
2. [Cài đặt, Khởi chạy lần đầu & Cập nhật In-App](#2-cài-đặt-khởi-chạy-lần-đầu--cập-nhật-in-app)
3. [Cấu hình ban đầu trong Cài đặt & Keys](#3-cấu-hình-ban-đầu-trong-cài-đặt--keys)
4. [Quy trình A: Chuyển Website WordPress sang Static & Live trên Bunny CDN](#4-quy-trình-a-chuyển-website-wordpress-sang-static--live-trên-bunny-cdn)
5. [WP & Static Migration Center (3 nguồn tách biệt + Crawl Trang Tin tức Website bất kỳ)](#5-wp--static-migration-center-3-nguồn-tách-biệt--crawl-trang-tin-tức-website-bất-kỳ)
6. [Template Studio (Quy trình 3 bước, Preset vs Mẫu đã lưu & AI Template Crawler)](#6-template-studio-quy-trình-3-bước-preset-vs-mẫu-đã-lưu--ai-template-crawler)
7. [Quy trình B: Viết bài mới (Crawl URL AI thông minh / Thủ công) & Xuất bản hằng ngày](#7-quy-trình-b-viết-bài-mới-crawl-url-ai-thông-minh--thủ-công--xuất-bản-hằng-ngày)
8. [Quản lý User, Phân quyền theo Website & Nhật ký thao tác (Audit Log)](#8-quản-lý-user-phân-quyền-theo-website--nhật-ký-thao-tác-audit-log)
9. [Làm việc nhóm nhiều máy (Windows & macOS) với Cloudflare D1 Realtime Sync](#9-làm-việc-nhóm-nhiều-máy-windows--macos-với-cloudflare-d1-realtime-sync)
10. [Sao lưu, Chuyển máy & Xử lý nhanh sự cố](#10-sao-lưu-chuyển-máy--xử-lý-nhanh-sự-cố)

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

## 2. Cài đặt, Khởi chạy lần đầu & Cập nhật In-App

### 2.1. Cài bản Desktop (Khuyên dùng cho người dùng cuối — không cần Node/Rust)
1. Tải bộ cài đặt mới nhất tại **[GitHub Releases](https://github.com/TonyTaii/PostCMS/releases)**:
   - **macOS (Apple Silicon M1/M2/M3/M4)**: `PostCMS-Studio-<ver>-mac-arm64.dmg` → kéo **PostCMS Studio.app** vào thư mục **Applications**.
   - **Windows (x64)**: `PostCMS-Studio-<ver>-win-x64-Setup.exe` (bộ cài đặt, mở nhanh 1–2s) hoặc `PostCMS-Studio-<ver>-win-x64-Portable.exe` (chạy ngay, tự giải nén ~6–10s mỗi lần mở).
2. **Xử lý cảnh báo lần mở đầu tiên (do app chưa ký số thương mại)**:
   - **macOS**: mở Terminal chạy 1 lần duy nhất:
     ```bash
     xattr -cr "/Applications/PostCMS Studio.app"
     ```
   - **Windows**: nếu nhấp đúp file `.exe` tải từ Internet bị SmartScreen chặn, mở PowerShell chạy 1 lần:
     ```powershell
     Unblock-File -Path "$env:USERPROFILE\Downloads\PostCMS-Studio-*-Portable.exe"
     ```
3. **Cập nhật trực tiếp trong app (In-App Self-Updater)**:
   - Thanh Topbar hiển thị số phiên bản hiện tại (VD `v1.4.0`) và tự động kiểm tra bản mới trên GitHub.
   - Khi có bản mới, bấm nút **Cập nhật mới** trên Topbar hoặc vào **Cài đặt & Keys → Cập nhật ứng dụng**:
     - Chế độ **Mã nguồn (`git`)**: tự chạy `git pull --ff-only`, `npm ci`, `npm run build:all` và khởi động lại server.
     - Chế độ **Bản đóng gói Desktop**: tự tải bộ cài mới nhất từ GitHub Releases về máy và mở cài đặt.
4. **Vị trí lưu dữ liệu bản Desktop**:
   - Windows: `%APPDATA%\PostCMS Studio\data\cms.db` và `%APPDATA%\PostCMS Studio\dist-sites\`
   - macOS: `~/Library/Application Support/PostCMS Studio/data/cms.db` và `~/Library/Application Support/PostCMS Studio/dist-sites/`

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
- Xem chi tiết tại [Mục 6](#6-template-studio-quy-trình-3-bước-preset-vs-mẫu-đã-lưu--ai-template-crawler) để hoàn thiện đủ 4 thành phần: **Post**, **Card**, **Home Grid**, **News Archive**.

### Bước 5: Nhập bài viết cũ giữ nguyên SEO trong **WP / Static Migration**
- Xem chi tiết cả 3 nguồn nhập bài (Trang Tin tức Website bất kỳ / WordPress / Bunny Storage) tại [Mục 5](#5-wp--static-migration-center-3-nguồn-tách-biệt--crawl-trang-tin-tức-website-bất-kỳ).

### Bước 6: Upload toàn bộ Static lên Bunny (Lần đầu)
1. Vào tab **⚡ Convert WP → Static** → mục **Đẩy toàn bộ Static lên Bunny**.
2. Chọn Website, **để trống ô Password** (app tự lấy key đã lưu ở Bước 3) → bấm **☁ Upload toàn bộ thư mục Static lên Bunny**.
3. Mở `https://<zone>.b-cdn.net` (hoặc domain chính đã gắn SSL) để kiểm tra site đã live.

---

## 5. WP & Static Migration Center (3 nguồn tách biệt + Crawl Trang Tin tức Website bất kỳ)

Tab **🔄 WP & Static Migration Center** được chia thành **3 mục lớn độc lập** — bấm vào mục nào chỉ hiện đúng công cụ của mục đó:

### Mục 1: Crawl Trang Tin tức từ Website bất kỳ *(Mới — 0 token AI mặc định)*
Dùng để kéo toàn bộ bài viết từ **bất kỳ trang chuyên mục tin tức nào** (kể cả website Next.js / React / Vue SPA như `https://theparkavenue.novaland.com.vn/vi/tin-tuc?tab=...`, báo điện tử, trang dự án BĐS...).
1. Chọn **Website đích** và **Route Pattern**.
2. Dán **URL trang danh sách tin tức** (tùy chọn thêm **Lọc URL** như `/vi/posts/` và **Số trang tối đa**).
3. Cơ chế quét 3 tầng thông minh:
   - **Tầng 1 (HTML + Phân trang + Next.js/JSON-LD)**: đọc trực tiếp link bài viết + phân trang (`rel="next"`, `?page=2`).
   - **Tầng 2 (Sitemap lọc đúng ngôn ngữ — 0 token AI)**: nếu trang render bằng JS/SPA không có thẻ `<a>` trong HTML ban đầu, hệ thống tự đối chiếu `sitemap.xml`, **tự giữ đúng ngôn ngữ từ URL đầu vào** (VD: `/vi/` chỉ lấy `/vi/posts/...`, bỏ qua `/en/` và các trang chính sách/liên hệ).
   - **Tầng 3 (AI hỗ trợ — tùy chọn, có RPM / TPM / RPD Guard)**: mặc định **TẮT (0 token AI)**. Khi bật lên, bạn có thể giới hạn trực tiếp **RPM tối đa**, **TPM tối đa**, **RPD tối đa/ngày** và **Số ký tự tối đa/bài**; app tự giãn nhịp theo cửa sổ trượt 60s, tôn trọng `Retry-After` khi gặp 429 và tự dừng an toàn khi chạm RPD.
4. Bấm **Crawl Trang Tin tức** → kiểm tra danh sách kết quả → chọn chế độ **Re-render** + **Tải ảnh về `/media/` trên Bunny** → bấm **Nhập bài vào dự án**.

### Mục 2: Từ WordPress / Static Local
Bấm vào mục này để chọn 1 trong 3 công cụ chuyên biệt cho WordPress + cấu hình **Plugin SEO gốc** (`Tự động`, `Yoast SEO`, `RankMath SEO`):
- **WordPress Live (`/wp-json/`)**: kéo hàng loạt qua REST API (tự dự phòng `sitemap.xml` nếu site tắt REST API).
- **Danh sách URL WP lẻ**: dán từng link bài WordPress muốn chuyển lẻ.
- **Thư mục Local (Static)**: đọc từ bản xuất StaticPress / Simply Static, ưu tiên `post-sitemap*.xml`, tự lọc bỏ trang tĩnh (`/lien-he/`, `/gioi-thieu/`) và phân trang (`/tin-tuc/2/`).

### Mục 3: Từ Bunny Storage (Static sẵn · Ít dùng)
- Dùng khi bài HTML tĩnh đã nằm sẵn trên Bunny Storage của dự án và bạn muốn **Adopt vào Index** (giữ nguyên HTML cũ, không ghi đè, không trùng bài).

---

## 6. Template Studio (Quy trình 3 bước, Preset vs Mẫu đã lưu & AI Template Crawler)

Tab **🎨 Template Studio** phân định rõ 2 không gian lớn (**Quy trình 3 bước** & **AI Crawl Web mẫu**), mỗi tab có **Xem thử Live** và **Source HTML** độc lập — chỉ khi bạn bấm **Xác nhận / Lưu áp dụng** thì mẫu mới thực sự được gán cho website.

### Phân biệt Kiểu bố cục (Layout Preset) & Bản sao lưu / Mẫu đã lưu (Saved Snapshots)
- **Kiểu bố cục (Layout Preset)**: các bố cục dựng sẵn (`NEWS01`, `Elysian Biophilic Luxury`, `Modern Magazine`...) — khi áp dụng, hệ thống luôn **giữ nguyên 100% Header, Footer, CSS và Font gốc của chính website hiện tại**, chỉ thay phần thân bài viết & lưới tin tức.
- **Bản sao lưu / Mẫu đã lưu (Saved Snapshots)**: thư viện các bản template bạn đã lưu lại để dự phòng hoặc dùng lại cho dự án khác. Khi gán chéo một mẫu từ Website A sang Website B, hệ thống **tự động bảo vệ Header/Footer/CSS của Website B**, không bao giờ để rò rỉ Header/Footer từ Website A sang.

### Quy trình 3 bước chuẩn
1. **Bước 1 — Tách Header, Footer, CSS & Font gốc**: trích từ **Thư mục Static Local** hoặc trực tiếp từ **Bunny Storage** (khi máy không có Static Local).
2. **Bước 2 — Chọn Kiểu bố cục (Layout Preset) & Tinh chỉnh**: chọn Preset phù hợp, kiểm tra Responsive (`Desktop / Tablet / Mobile`) với **Bunny CDN CSS fallback**.
3. **Bước 3 — Lưu & Đồng bộ lên Bunny**: bấm **Lưu Template** (tự đồng bộ Cloud D1) → xác nhận đồng bộ lại các bài đang Live lên Bunny CDN nếu cần.

---

## 7. Quy trình B: Viết bài mới (Crawl URL AI thông minh / Thủ công) & Xuất bản hằng ngày

Vào menu trái → chọn **Tên dự án Website** muốn đăng bài. Thanh **Pipeline Filter** ở đầu trang cho phép bấm lọc trực tiếp theo từng giai đoạn (*Nháp · Chờ duyệt · Đã duyệt · Đã Live · Hẹn giờ · Lỗi*) kèm số đếm trực quan.

### Cách 1: Nhập URL nguồn + AI Crawl thông minh
1. Dán 1 hoặc nhiều link bài viết bất kỳ vào ô **Nhập nhanh URL** → chọn **Nhập URL** hoặc **Nhập URL & Chạy AI ngay** (1 chạm).
2. **Bộ lọc nội dung chính & Ảnh Featured thông minh (v1.4.0)**:
   - Tự nhận diện container bài viết trên cả WordPress, báo chí lẫn site hiện đại/Next.js Suspense (`.wb-post-body-content`, `[itemprop="articleBody"]`, `prose`...).
   - **Cấm tuyệt đối logo/Header/Footer**: mọi ảnh nằm trong `<header>`, `<nav>`, `<footer>` (kể cả tên file dạng UUID không có chữ `logo`) và ảnh `.svg`/icon nhỏ (`< 180px`)/`Loading...`/`social` đều bị chặn khỏi ảnh Featured và ảnh thân bài.
   - Tự giải mã ảnh proxy Next.js (`/_next/image?url=...`) và chọn ảnh nét nhất từ `srcset`.
   - Có bước **AI kiểm định nội dung & ảnh** + nút **Crawl lại URL** ngay trong cửa sổ biên tập (`ArticleModal`) để tải lại sạch sẽ nếu cần.

### Cách 2: Viết bài thủ công (Smart Rich Paste, Upload ảnh cục bộ & Phiên bản)
1. Bấm **✍️ Viết bài thủ công** → dán (`Ctrl + V` / `Cmd + V`) hoặc bấm **Dán từ Clipboard** từ Word / Google Docs / Web.
2. **Tải ảnh trực tiếp từ máy tính & dán ảnh Clipboard (`v1.4.2`)**:
   - Trong tab **Hình ảnh**, bấm **Chọn ảnh từ máy** hoặc nhấn `Ctrl + V` để dán ảnh chụp màn hình trực tiếp (hỗ trợ PNG/JPG/WebP/GIF tối đa 10MB, kiểm tra magic bytes thật). Ảnh tự đóng gói đẩy lên Bunny CDN khi xuất bản.
3. **Auto-save, Phím tắt & Lịch sử phiên bản (`v1.4.2`)**:
   - Tự động lưu bản nháp mỗi **5 giây** (khi mở lại bài nếu lỡ đóng đột ngột sẽ hiện thanh **Khôi phục nháp**).
   - Nhấn **`Ctrl + S`** để lưu nhanh, **`Esc`** để đóng modal (có hộp thoại xác nhận nếu chưa lưu), **`Ctrl + K`** ở bất kỳ đâu để mở **Command Palette** nhảy nhanh tới Website / màn hình.
   - Tab **Lịch sử phiên bản** trong `ArticleModal` tự chụp tối đa **10 snapshot** trước mỗi lần AI Rewrite / khôi phục để bạn quay lại bản cũ chỉ với 1 click.
4. **Xuất bản tin cậy & Gỡ bài sạch (`v1.4.2`)**:
   - Bấm **Xem trước trên Template thật** để kiểm tra giao diện thật trước khi xuất bản.
   - Bấm **Lưu & Xuất bản Live** — hệ thống **chỉ đánh dấu `PUBLISHED` sau khi upload Bunny thật thành công** (nếu rớt mạng giữa chừng sẽ đánh dấu `FAILED` để bạn bấm **Thử lại**). Đóng cửa sổ Electron lúc đang xuất bản sẽ hiện cảnh báo bảo vệ; nếu crash đột ngột, lần mở sau app tự phục hồi job treo `SENDING` về `FAILED`.
   - Khi xóa bài: mặc định chuyển vào **Thùng rác (30 ngày)** để khôi phục nếu xóa nhầm; hỗ trợ tùy chọn **Unpublish** gỡ file HTML trên Bunny + cập nhật Sitemap/Index + Purge CDN.

---

## 8. Quản lý User, Phân quyền theo Website & Nhật ký thao tác (Audit Log)

Tab **👥 Users & Nhật ký** cho phép quản lý tài khoản đa người dùng chuẩn doanh nghiệp (đồng bộ real-time qua Cloudflare D1, không cần chạy thêm migration D1):

### 8.1. Kích hoạt chế độ Đăng nhập (lần đầu trên máy Admin)
1. Vào tab **Users & Nhật ký → Tài khoản & Phân quyền**.
2. Tạo **Tài khoản Quản trị viên (Admin) đầu tiên** (Họ tên, Email, Mật khẩu ≥ 6 ký tự).
3. Ngay sau khi tạo, nút khởi tạo Admin đầu tiên tự khóa vĩnh viễn và **màn hình Đăng nhập (Email + Mật khẩu)** được kích hoạt.

### 8.2. Tạo nhân sự & Phân quyền 2 lớp
Admin tạo tài khoản cho từng thành viên với:
- **4 Vai trò (Role)**:
  - **Quản trị viên (`admin`)**: toàn quyền (User, Settings/Keys, Websites, Templates, Xuất bản, Audit Log).
  - **Trưởng ban biên tập (`chief_editor`)**: biên tập, duyệt bài & Xuất bản Live trên các Website được giao; xem Audit Log.
  - **Biên tập viên (`editor`)**: tạo/sửa bài viết, chạy AI và gửi duyệt (`in_review`) trên các Website được giao (không tự đẩy Live, không sửa Settings/Keys).
  - **Chỉ xem (`viewer`)**: chỉ xem dữ liệu trên các Website được giao, chặn mọi thao tác ghi/sửa/xóa.
- **Phạm vi Website (`allowed_websites`)**: chọn chính xác những Website mà nhân sự đó được phép thấy và thao tác (để trống = toàn bộ Website).
- **Khóa / Đổi mật khẩu tức thì**: khi Admin bấm **Khóa** hoặc đặt lại mật khẩu, mọi phiên đăng nhập của tài khoản đó trên các máy khác bị **thu hồi ngay lập tức**.

### 8.3. Truy vết thao tác, Mã mời `POSTCMS-WS2` & Bảo mật (`v1.4.2`)
- **Mã mời Workspace mới (`POSTCMS-WS2-...`)**: có chữ ký **HMAC-SHA256** và **hạn dùng 24 giờ** — chống chỉnh sửa quyền từ Editor thành Admin. Nếu gửi mã mời quá 24h chưa dùng, Admin chỉ cần bấm tạo mã mới.
- **Khóa đăng nhập tạm thời**: nhập sai mật khẩu quá **5 lần/phút** sẽ bị khóa tạm 1 phút để chống dò mật khẩu.
- **Sidebar 3 nhóm theo vai trò**: *Nội dung* · *Xuất bản & Vận hành* · *Hạ tầng & Cài đặt* (nhóm Hạ tầng tự ẩn với Biên tập viên/Viewer để tránh rối mắt và thao tác nhầm).
- **Trên từng bài viết**: tự động lưu và hiển thị ngay đầu `ArticleModal`: **`Tạo bởi · Sửa cuối · Duyệt · Xuất bản`**.
- **Tab Nhật ký thao tác (Audit Log)**: ghi nhận toàn bộ hành động (*Tạo/Sửa/Xóa/Khôi phục/Duyệt/Nhân bản bài, Bulk Edit, Xuất bản Live, Lưu/Xóa Website, Đăng nhập/Đăng xuất, Tạo/Sửa/Khóa User*) với bộ lọc theo **Người dùng · Website · Từ khóa** (tự dọn log cũ > 90 ngày).
- **Tương thích ngược**: các máy đang chạy bản cũ `v1.3.1` vẫn hoạt động và đồng bộ bài viết bình thường; khi cập nhật lên `v1.4.2+` và kết nối Workspace, máy đó sẽ tự kéo danh sách `users` từ D1 và tự khóa sang màn hình Đăng nhập.

---

## 9. Làm việc nhóm nhiều máy (Windows & macOS) với Cloudflare D1 Realtime Sync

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

## 10. Sao lưu, Chuyển máy & Xử lý nhanh sự cố

### Sao lưu 1 file duy nhất
- Toàn bộ cấu hình, bài viết, template, tài khoản, audit log và keys nằm trong 1 file duy nhất: **`cms.db`** (`local-cms/data/cms.db` ở chế độ dev, hoặc thư mục `userData` ở bản Desktop).
- Nên sao lưu định kỳ `cms.db` lên Google Drive / OneDrive.

### Bảng xử lý nhanh sự cố phổ biến

| Tình huống | Cách xử lý nhanh |
| :--- | :--- |
| Nhấp đúp file Portable `.exe` trên Windows không lên | Chạy `Unblock-File -Path "<đường_dẫn_file.exe>"` trong PowerShell để gỡ SmartScreen rồi chờ ~6–10s cho bản Portable giải nén (hoặc dùng bản `Setup.exe`). |
| macOS chặn mở `PostCMS Studio.app` | Chạy 1 lần trong Terminal: `xattr -cr "/Applications/PostCMS Studio.app"`. |
| Đã Publish nhưng web live vẫn hiện bản cũ | Bấm **⚡ Purge Cache** trên Website + nhấn `Ctrl + Shift + R` (`Cmd + Shift + R`). |
| Crawl URL bài viết bị dính ảnh logo cũ | Mở bài viết trong `ArticleModal` → bấm **Crawl lại URL** (tự chặn logo Header/Footer/SVG & AI kiểm định lại ảnh Featured). |
| AI trả về `HTTP 429` / `503 UNAVAILABLE` | Giảm **RPM / TPM** trong AI Guard hoặc đổi model (`gemini-2.5-flash` / `gemini-2.5-flash-lite`) trong **Cài đặt & Keys**. |
| Quên mật khẩu tài khoản nhân sự | Nhờ **Admin** vào **Users & Nhật ký → Sửa / Đổi MK** để đặt lại mật khẩu mới. |
| D1 Sync báo lỗi hoặc không đồng bộ `seq` | Chạy `npx wrangler d1 migrations apply postcms-publisher-db --remote` và `npx wrangler deploy` trong `publisher-worker/`. |

Xem bảng chẩn đoán chi tiết đầy đủ tại **[TROUBLESHOOTING.md](./TROUBLESHOOTING.md)**.
