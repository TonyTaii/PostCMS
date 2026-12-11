# Hướng Dẫn Sử Dụng Chi Tiết — PostCMS Studio & StaticPress Engine

Tài liệu này hướng dẫn đầy đủ từ cài đặt lần đầu, chuyển đổi website WordPress sang Static, tạo hạ tầng Bunny.net tự động (1-Click), thiết kế Template, nhập bài cũ giữ top SEO (Migration), cho tới quy trình viết bài AI / thủ công và xuất bản hằng ngày.

---

## 1. Kiến trúc tổng quan hệ thống

Toàn bộ hệ thống nằm gọn trong 1 monorepo `d:\PostCMS`:

```text
d:\PostCMS\
├── local-cms\              # Giao diện Web quản trị Local (http://localhost:3000)
│   ├── start.bat           # File khởi chạy nhanh 1-click trên Windows
│   ├── data\cms.db         # Database SQLite lưu toàn bộ Websites, Bài viết, Templates, Keys (gitignored)
│   └── dist-sites\         # Thư mục lưu các website Static Local sau khi convert (gitignored)
├── staticpress-engine\     # Engine Rust + Chrome CDP convert WordPress -> Static & Upload Bunny
│   └── target\release\StaticPress.exe
└── publisher-worker\       # Cloudflare Worker + D1 (postcms-publisher-db) đẩy bài & Purge Cache Bunny
```

**Nguyên tắc lưu trữ an toàn & tốc độ cao:**
- **SQLite cục bộ (`local-cms/data/cms.db`)**: Kho dữ liệu chính (không giới hạn dung lượng, chạy tức thì 0 độ trễ).
- **Bunny Storage + Pull Zone CDN**: Lưu toàn bộ HTML tĩnh, `/wp-content/` (tài nguyên cũ từ WP) và `/media/ART-xxxx/` (ảnh bài viết mới).
- **Cloudflare Worker + D1**: Chỉ lưu mục lục nhẹ (~5–8 KB/bài, Free Tier 500 MB chứa được **50.000 – 70.000 bài viết**) và mã hóa AES-256-GCM Storage Password của từng website.

---

## 2. Cài đặt & Cấu hình lần đầu

### 2.1. Yêu cầu môi trường
- **Node.js 24+** (có sẵn `node:sqlite`).
- **Google Chrome** hoặc **Microsoft Edge** (cho `StaticPress.exe` render chuẩn JS/CSS khi convert WordPress).
- *(Chỉ cần nếu muốn tự biên dịch lại Rust)*: **Rust / Cargo** (`cargo build --release` trong `staticpress-engine/`).

### 2.2. Khởi chạy ứng dụng
1. Chạy file `d:\PostCMS\local-cms\start.bat` (hoặc mở terminal trong `d:\PostCMS\local-cms` và chạy `npm start`).
2. Trình duyệt mở địa chỉ: **`http://localhost:3000`**.

### 2.3. Thiết lập ban đầu trong tab **Cài đặt & Keys**
Mở menu **Cài đặt & Keys** bên trái và điền 1 lần duy nhất:

1. **AI Content & SEO Engine**:
   - Chọn **AI Provider** (khuyên dùng `Gemini API`), nhập **AI API Key**.
   - Bấm **Tải danh sách Model** → chọn model ổn định (vd `gemini-2.5-flash` hoặc `gemini-2.5-flash-lite`).
   - Chọn **Chế độ Rewrite mặc định** và **Văn phong (Tone)** mặc định.
2. **Cloudflare Static Publisher Worker**:
   - **Publisher Worker URL**: dán URL Worker đã deploy (vd `https://postcms-publisher-worker.<subdomain>.workers.dev`).
   - **Publisher HMAC Secret**: nhập đúng secret đã set bằng `wrangler secret put PUBLISHER_HMAC_SECRET`.
   - Bấm **Kiểm tra Worker** để xác nhận kết nối `OK`.
3. **Bunny Account API Key** *(Rất quan trọng — mở khóa tạo Storage + CDN 1-Click & Purge Cache)*:
   - Lấy tại **Bunny Dashboard → Account Settings → API** (1 key dùng chung cho mọi website).
4. **Quản lý Tác giả / Admin**:
   - Thêm danh sách tác giả (Tên + Chức danh) và đặt 1 người làm **Mặc định** để hiển thị trên bài viết & Schema `Person` (tốt cho SEO E-E-A-T).
5. Bấm **Lưu Settings**.

---

## 3. Quy trình A: Chuyển 1 Website WordPress mới sang Static & Đưa lên Bunny (A → Z)

> Quy trình này dùng khi bạn muốn biến 1 trang WordPress đang chạy thành Static Site siêu nhẹ trên Bunny CDN mà **giữ nguyên 100% giao diện, CSS, URL và thứ hạng SEO cũ**.

### Bước 1: Convert WordPress → Static Local
1. Mở tab **⚡ Convert WP → Static**.
2. Ở mục **Website đích trong PostCMS**, chọn **`➕ Website mới (tự động tạo trong CMS)`**.
3. Dán **URL Website WordPress nguồn** (vd `https://elysian.vn`) → hệ thống tự gợi ý **Website ID**, **Tên hiển thị**, **Bunny Storage Zone** và **Thư mục lưu Static Local** (`dist-sites/<website_id>`).
4. Giữ nguyên các ô tích mặc định:
   - ☑ **Đồng bộ chuẩn PostCMS** (xuất đường dẫn gốc `/wp-content/...`, dọn Swiper đóng băng, gắn `data-postcms-*` và xuất `staticpress.manifest.json`).
   - ☑ **Tự gắn Thư mục Static Local** & **Tự cập nhật Route Pattern** (`/{slug}` hoặc `/tin-tuc/{slug}`).
   - ☑ **Tự động chạy Trích Template Studio**.
5. Bấm **▶ Bắt đầu Convert WP → Static** và theo dõi log chạy trực tiếp.

### Bước 2: Kiểm tra bản Static cục bộ trên máy (Live Server)
- Sau khi Convert xong, bấm **Kiểm tra Static (Live Server)**.
- Hệ thống mở máy chủ cục bộ tại **`http://127.0.0.1:4173/`** (chạy từ gốc `/` giống hệt Bunny CDN) để bạn kiểm tra Header, Footer, ảnh, menu, slider trước khi đưa lên mạng.

### Bước 3: Khởi tạo Bunny Storage + Pull Zone CDN tự động (1-Click)
1. Vào tab **Quản lý Websites**.
2. Tại dòng website vừa tạo, bấm nút **`☁ Tạo Bunny Auto`**.
3. Hệ thống tự động:
   - Tạo **Storage Zone** trên Bunny (hoặc dùng lại nếu đã có) và nhận thẳng **Storage Password** từ API.
   - Tạo **Pull Zone CDN** nối vào Storage Zone đó → nhận `PullZoneId` và domain `https://<zone>.b-cdn.net`.
   - Lưu Password cục bộ (`BUNNY_STORAGE_KEY_<website_id>`) và mã hóa AES-256-GCM đồng bộ thẳng lên Cloudflare Worker D1.
   - *(Bạn không cần mở Bunny Dashboard hay copy Password thủ công).*

### Bước 4: Tinh chỉnh giao diện bài viết & Grid Card trong **Template Studio**
1. Vào tab **🎨 Template Studio** → chọn Website.
2. Nếu muốn dùng bố cục dựng sẵn chuyên nghiệp nhưng **giữ nguyên Header, Footer, Font và Màu chủ đạo** của website:
   - Chọn Preset (khuyên dùng **`Elysian Biophilic Luxury`** cho web BĐS/dự án hoặc **`Modern Magazine`**) → bấm **Áp dụng Preset**.
   - Hệ thống **tự lấy Header/Footer từ trang con** (tránh dính CSS transparent on-top của trang chủ), tự căn `padding-top` theo chiều cao Header ở mọi màn hình, tự đồng bộ font thương hiệu và áp dụng CSS Responsive (Desktop / Tablet / Mobile).
3. Bấm **Xem thử Trang chủ** & **Xem thử Bài viết** để duyệt giao diện → bấm **Lưu Template** (hoặc **Lưu vào Thư viện** để tái sử dụng cho các site khác).

### Bước 5: Nhập bài viết cũ giữ nguyên SEO trong **WP / Static Migration**
1. Vào tab **🔄 WP / Static Migration** → chọn Website.
2. Chọn nguồn **Thư mục Static Local** (đường dẫn tới `dist-sites/<website_id>`).
3. Giữ nguyên:
   - Chế độ ảnh: **`Giữ nguyên link ảnh hiện có (keep_bunny)`** (giữ nguyên `/wp-content/uploads/...`, bảo toàn 100% SEO hình ảnh & không trùng dung lượng).
   - Hành động: **`Adopt (Giữ nguyên HTML cũ)`** nếu chỉ muốn đưa bài vào mục lục/Grid, hoặc **`Re-render`** nếu muốn build lại bài cũ theo Template Studio mới.
4. Bấm **Quét bài viết** → hệ thống tự ưu tiên đọc `post-sitemap*.xml` và lọc bỏ hoàn toàn trang con (`WP Page` như `/lien-he/`, `/vi-tri/`) cũng như trang phân trang (`/tin-tuc/2/`, `/tin-tuc/3/`), đồng thời giữ nguyên **Yoast/RankMath SEO, Tác giả, Ngày xuất bản gốc**.
5. Bấm **Thực thi Migration**.
6. Vào **Dự án Website** → bấm **Đưa vào Local Static & Xem thử** để build lại Grid trang chủ + các bài viết vào thư mục Local và kiểm tra lần cuối trên `127.0.0.1:4173`.

### Bước 6: Đẩy toàn bộ website lên Bunny (Lần đầu)
1. Sang tab **⚡ Convert WP → Static** → chọn Website ở mục **2. Đẩy toàn bộ Static lên Bunny**.
2. **Để trống ô Password** (hệ thống tự dùng key đã lưu ở Bước 3) → bấm **☁ Upload toàn bộ thư mục Static lên Bunny**.
3. Đợi upload xong → mở `https://<zone>.b-cdn.net` để kiểm tra website đã live!
4. Khi sẵn sàng chạy domain chính: trỏ bản ghi **CNAME** tên miền của bạn về `<zone>.b-cdn.net` tại nhà cung cấp DNS/Cloudflare và bật Free SSL trên Bunny Pull Zone.

---

## 4. Quy trình B: Viết bài mới & Xuất bản hằng ngày

Vào menu trái → bấm vào **Tên dự án Website** bạn muốn đăng bài.

### Cách 1: Tạo bài từ URL nguồn + AI Rewrite
1. Dán 1 hoặc nhiều link bài báo nguồn vào ô **Nhập nhanh URL** (mỗi dòng 1 link) → bấm **Nhập URL**.
2. Chọn chế độ **✍️ Có Rewrite** (hoặc **📄 Giữ nguồn**) và chọn **Văn phong (Tone)**.
3. Tích chọn các bài → bấm **✨ Chạy AI trọn gói (Extract → Viết → SEO → Validate)**.
   - Nếu chưa ưng văn phong, chọn Tone khác rồi bấm **🔄 Rewrite lại**.

### Cách 2: Viết bài thủ công (Smart Rich Paste)
1. Bấm nút **✍️ Viết bài thủ công** (mở cửa sổ biên tập nháp — **chưa ghi vào Database**).
2. Copy bài viết (gồm chữ, tiêu đề, hình ảnh) từ Word / Google Docs / Web ngoài → click vào **Khung Dán & Hiển thị Nội dung** và bấm **`Ctrl + V`**.
   - Khung sẽ **hiển thị trực quan toàn bộ nội dung + ảnh vừa dán** và tự điền Tiêu đề, Slug, Mô tả ngắn, SEO Metadata, JSON Blocks.
3. Nếu muốn AI viết lại bài vừa dán: chọn **Văn phong** → bấm **🔄 Rewrite** → nội dung mới sẽ cập nhật trực tiếp ngay trong khung để bạn đọc kiểm tra (vẫn chưa lưu DB; có thể bấm Rewrite lại nhiều lần).
4. Chọn **Tác giả / Admin hiển thị** và chỉnh **Ngày phát hành (`publication.publishedAt`)** nếu cần.
5. Bấm **💾 Lưu vào Database** (hoặc **✅ Lưu & Duyệt**) để ghi chính thức vào SQLite.

### Xuất bản bài viết (2 Luồng)

#### Luồng 1 — Website có Thư mục Static Local (Khuyên dùng)
1. Tích chọn bài → bấm **✅ Duyệt (Approved)**.
2. Bấm **🔗 Đưa vào Local Static & Xem thử**:
   - Tự tải toàn bộ ảnh ngoài/base64 về đúng thư mục `/media/<article_id>/` và đồng bộ đường dẫn vào JSON CMS.
   - Build trang bài viết + cập nhật Grid trang chủ + `posts-index.json` + `sitemap.xml`.
   - Tự bật Live Server `http://127.0.0.1:4173/`. Bạn cũng có thể bấm nút **`Local: /<slug>/`** ngay dưới tiêu đề từng bài để mở thẳng trang bài đó kiểm tra.
3. Kiểm tra OK → tích chọn bài → bấm **🚀 Publish Batch**:
   - Chỉ đẩy **phần thay đổi** lên Bunny (ảnh `/media/<article_id>/*` + trang bài mới + `index.html` + `posts-index.json` + `sitemap.xml`) và tự **Purge Cache CDN**.

#### Luồng 2 — Website không có Thư mục Static Local
1. Tích chọn bài → bấm **✅ Duyệt (Approved)**.
2. Bấm thẳng **🚀 Publish Batch** → Cloudflare Worker tự tải ảnh về Bunny `/media/<article_id>/`, build trang và cập nhật sitemap/listing trực tiếp trên Bunny.

---

## 5. Vận hành, Sao lưu & Xử lý sự cố

### 5.1. Sao lưu & Chuyển máy tính
- Toàn bộ cấu hình website, bài viết, template, tác giả và API keys nằm gọn trong **1 file duy nhất**:
  `d:\PostCMS\local-cms\data\cms.db`
- Chỉ cần copy định kỳ file này lên Google Drive / OneDrive là an toàn tuyệt đối.
- Thư mục `local-cms\dist-sites\<site>` có thể giữ lại để xem thử Local nhanh, hoặc xóa để tiết kiệm ổ cứng sau khi website đã live ổn định trên Bunny (khi xóa, nhớ xóa trống ô `Thư mục Static Local` trong Template Studio để chuyển sang Luồng 2).

### 5.2. Cập nhật Cloudflare Worker hoặc biên dịch lại Rust Engine
- **Deploy lại Cloudflare Worker** (khi có cập nhật trong `publisher-worker/`):
  ```powershell
  cd d:\PostCMS\publisher-worker
  npx wrangler deploy
  ```
- **Biên dịch lại `StaticPress.exe`** (khi có chỉnh sửa trong `staticpress-engine/`):
  ```powershell
  cd d:\PostCMS\staticpress-engine
  cargo build --release
  ```

### 5.3. Bảng xử lý nhanh lỗi thường gặp

| Tình huống | Nguyên nhân & Cách xử lý |
| :--- | :--- |
| Đã Publish nhưng web live vẫn hiện bản cũ | Bấm nút **⚡ Purge Cache** trên Website (hoặc nhấn `Ctrl + Shift + R` trên trình duyệt). |
| Lỗi `HTTP 503 UNAVAILABLE` khi gọi Gemini | Model Gemini đang quá tải tạm thời → vào **Cài đặt & Keys** đổi sang `gemini-2.5-flash` hoặc `gemini-2.5-flash-lite` rồi thử lại. |
| 1–2 bài cũ sau Migration bị ảnh vỡ (404) | Ảnh gốc năm cũ trên web WordPress vốn đã bị mất file (404) → mở **Biên tập** bài đó, thay bằng ảnh có sẵn trong `/wp-content/` hoặc xóa block ảnh lỗi rồi bấm Lưu. |
| Header trang bài viết con bị trong suốt | Vào **Template Studio** → bấm lại **Áp dụng Preset** (hệ thống tự lấy Header từ trang con thay vì trang chủ) → **Lưu**. |
| Báo *"Chưa có bài Approved"* khi bấm Đưa vào Local Static | Tích chọn ít nhất 1 bài viết và bấm **Duyệt (Approved)** trước khi xuất vào Local Static. |

---

## 6. Làm việc nhóm nhiều máy (Windows & macOS) & Bản cài đặt Desktop (Electron)

### 6.0. Đồng bộ Realtime danh sách Website, Bài viết & Template qua Cloudflare D1
Hệ thống tự động đồng bộ **toàn bộ Website, Bài viết, Template, Thư viện Template và Tác giả** qua **Cloudflare D1** giữa mọi máy Windows & macOS:
1. **Deploy Worker (làm 1 lần duy nhất)** để kích hoạt bảng `cms_sync_records` trên D1:
   ```powershell
   cd d:\PostCMS\publisher-worker
   npx wrangler deploy
   ```
   *(Bảng `cms_sync_records` tự động khởi tạo ở lần đồng bộ đầu tiên — không bắt buộc chạy migration thủ công).*
2. **Trên máy chính (đang có sẵn dữ liệu cũ)**:
   - Vào **Cài đặt & Keys → Mục 2** → bấm **⬆ Đẩy toàn bộ dữ liệu máy này lên D1 (Lần đầu)**.
3. **Trên mọi máy Windows / macOS khác**:
   - Cài **PostCMS Studio**, vào **Cài đặt & Keys** nhập đúng 2 dòng: **Static Publisher Worker URL** + **Publisher HMAC Secret** → bấm **Lưu**.
   - Ngay lập tức toàn bộ danh sách Website, Bài viết, Template và Tác giả sẽ tự kéo về! Sau đó mọi thay đổi tự đồng bộ 2 chiều mỗi **15 giây** (chỉ đường dẫn thư mục Static Local được giữ riêng theo từng máy Windows/macOS).

### 6.1. Đồng bộ Static giữa nhiều máy bằng Bunny Storage (`⬇ Kéo Static từ Bunny về Local`)
Bạn không cần nén hay copy thư mục Static nặng hàng trăm MB qua USB/Google Drive:
1. **Trên máy 1 (Windows hoặc macOS)**: Sau khi Convert WP hoặc sửa xong, bấm **☁ Upload lên Bunny (Full)** trong tab **Convert WP → Static**.
2. **Trên máy 2 (Windows hoặc macOS — khác mạng LAN)**:
   - Mở **PostCMS Studio**, nhập `Bunny Account API Key` trong tab **Cài đặt & Keys** (hoặc nhập mật khẩu Storage Zone trực tiếp).
   - Chọn Website trong tab **Convert WP → Static** → bấm **⬇ Kéo Static từ Bunny về Local**.
   - App tự động quét Bunny Storage, tải đa luồng về thư mục Local chuẩn của hệ điều hành, **tự bỏ qua các file đã có và trùng SHA-256** (đồng bộ tăng dần siêu nhanh), rồi tự gắn lại đường dẫn `Thư mục Static Local` cho máy đó.

### 6.2. Tải & Cài đặt App Desktop (Windows & macOS) từ GitHub Releases
Người dùng máy khác không cần cài Node.js hay Rust:
1. Vào trang **Releases** trên GitHub: `https://github.com/TonyTaii/PostCMS/releases`
2. Tải đúng bản cài đặt cho hệ điều hành:
   - **Windows (x64)**: `PostCMS-Studio-<version>-win-x64-nsis.exe` (bộ cài đặt) hoặc `PostCMS-Studio-<version>-win-x64-portable.exe` (chạy ngay không cần cài).
   - **macOS (Apple Silicon M1/M2/M3/M4)**: `PostCMS-Studio-<version>-mac-arm64.dmg` → kéo **PostCMS Studio.app** vào thư mục **Applications**.
3. **Lưu ý lần đầu mở trên macOS (app chưa ký Apple Developer Certificate)**:
   - Nếu macOS báo *"Apple could not verify..."* hoặc *"damaged"*, mở Terminal và chạy 1 lần:
     ```bash
     xattr -cr "/Applications/PostCMS Studio.app"
     ```
   - Sau đó mở **PostCMS Studio** bình thường.
4. **Nơi lưu dữ liệu của bản Desktop (để sao lưu `cms.db`)**:
   - **Windows**: `%APPDATA%\postcms-local-cms\data\cms.db` (thư mục Static nằm ở `%APPDATA%\postcms-local-cms\dist-sites\`).
   - **macOS**: `~/Library/Application Support/postcms-local-cms/data/cms.db` (thư mục Static nằm ở `~/Library/Application Support/postcms-local-cms/dist-sites/`).

### 6.3. Cách tự động đóng gói & phát hành bản mới trên GitHub
Workflow `.github/workflows/release-desktop.yml` sẽ tự biên dịch `StaticPress` (Rust) + đóng gói Electron cho **cả Windows và macOS** rồi đăng lên GitHub Releases mỗi khi bạn đẩy tag `v*`:
```powershell
git tag v1.0.0
git push origin v1.0.0
```
Hoặc vào tab **Actions → Release PostCMS Desktop (Windows & macOS) → Run workflow** trên GitHub để build thử và tải file cài đặt từ Artifacts.
