# Hướng dẫn Chi tiết: Kiến trúc Module, Cài đặt & Vận hành Google Sheets CMS + AI Newsroom

Tài liệu này giải thích **mục đích & sự cần thiết của từng module**, cách tổ chức **mỗi website/dự án thành 1 tab sheet tổng hợp (All-in-One)** kết nối từ **DASHBOARD**, tùy chọn **Rewrite / Văn phong / Rewrite lại**, và cơ chế xuất bản **JSON + Hình ảnh** lên **GitHub Repository** hoặc **Bunny Storage** để map sang **Next.js, Static HTML/CSS/JS hoặc bất kỳ website nào**.

---

## 1. Mục đích cốt lõi & Luồng vận hành

**CMS không sở hữu giao diện website và không chỉ dành cho Next.js.**
Mục tiêu của CMS là tạo ra bộ dữ liệu chuẩn gồm **Universal Content JSON (`*.json`) + Hình ảnh** và đẩy lên đích lưu trữ riêng của từng website (**GitHub Repo** hoặc **Bunny Storage**). Sau đó, từng website nhận (**Next.js**, **Static HTML/CSS/JS**, **Astro**, **React**...) sẽ tự đọc bộ JSON + ảnh đó qua **Website Adapter** và ánh xạ (`fieldMapping`) vào template hiện có của riêng nó.

```text
[DASHBOARD: Danh sách Website/Dự án] ──(Nhấp link)──► [Tab Dự Án "SITE: <websiteId>"]
                                                              │
   ┌──────────────────────────────────────────────────────────┘
   ▼
[📥 INBOX & REWRITE] Nhập URL → Extract Source → Chọn Rewrite (Có/Không) + Văn phong (có thể Rewrite lại)
   ▼
[✍️ EDITOR]          Title, Slug, Excerpt, Structured Content Blocks (JSON), Category, Tags, Author, Source
   ▼
[🔍 SEO]             SEO Title, Meta Description, Keyphrase, Canonical, Robots, Open Graph, Twitter, Schema
   ▼
[🖼️ MEDIA]           Featured Image Path, URL gốc, Alt, Caption, Credit, License/Rights, Width/Height, MIME
   ▼
[🚀 VALIDATE & PUBLISH] Validate (ERROR/WARNING) → Preview giao diện thật (noindex) → Publish JSON + Ảnh
   │
   ├─► GitHub Repository (1 Atomic Commit: JSON + Ảnh) ──► Cloudflare Pages Tracking
   └─► Bunny Storage Zone (PUT JSON + Ảnh)             ──► Purge Bunny Pull Zone CDN (tùy chọn)
```

---

## 2. Sự cần thiết, Lý do & Mục đích của từng Module

### 2.1. Cách tổ chức Google Sheets theo Dự án (Project-Centric Workspace)

| Sheet | Mục đích | Vì sao thiết kế như vậy? |
|---|---|---|
| **`DASHBOARD`** | Hiển thị danh sách toàn bộ website/dự án kèm link nhảy trực tiếp (`👉 Mở <Tên dự án>`), framework (`nextjs` / `static`...), loại lưu trữ (`GITHUB` / `BUNNY`), tổng bài, số bài đã đăng và bài lỗi. | Quản lý nhiều website cực kỳ trực quan: mở file lên là thấy ngay tất cả dự án, nhấp vào dự án nào nhảy thẳng sang tab dự án đó. |
| **`SITE: <Website ID>`** *(1 tab cho mỗi dự án)* | **Tất cả trường dữ liệu của 1 dự án nằm chung trong 1 tab duy nhất**, chia thành 5 nhóm màu rõ ràng: **📥 INBOX & REWRITE** (A–K), **✍️ EDITOR** (L–U), **🔍 SEO** (V–AE), **🖼️ MEDIA** (AF–AP), **🚀 VALIDATION & PUBLISH** (AQ–AW). | Biên tập viên không cần nhảy qua nhảy lại giữa 6–7 sheet rời rạc để sửa 1 bài viết. **Hàng 1 đóng băng** chứa sẵn các link nhảy nhanh (`⬅ DASHBOARD`, `📥 INBOX`, `✍️ EDITOR`, `🔍 SEO`, `🖼️ MEDIA`, `🚀 PUBLISH`) lặp lại ở đầu mỗi khu vực; **Cột A (`Article ID`) đóng băng** nên cuộn ngang tới đâu vẫn biết mình đang ở bài nào. |
| **`WEBSITES`** | Danh bạ cấu hình từng website: `Website ID`, `Domain`, `Framework` (`nextjs`/`static`...), `Storage Type` (`github`/`bunny`), thông tin Repo GitHub hoặc Bunny Storage Zone, thư mục JSON & ảnh, `Preview URL`. | Thêm website mới chỉ cần thêm 1 dòng rồi bấm **AI NEWSROOM → Sync Project Tabs & DASHBOARD** — không cần sửa code. |
| **`PUBLISH LOG`** | Nhật ký bất biến ghi lại mọi lần xuất bản (GitHub Commit SHA hoặc Bunny Upload ID, danh sách file JSON/ảnh, kết quả deploy/CDN, lỗi). | Phục vụ kiểm toán và tra cứu nhanh khi cần kiểm tra lịch sử xuất bản của mọi dự án. |

---

### 2.2. Vai trò từng file trong `apps-script/`

| File | Mục đích chính | Lý do cần thiết |
|---|---|---|
| `appsscript.json` | Khai báo múi giờ (`Asia/Ho_Chi_Minh`), runtime V8 và quyền OAuth tối thiểu. | Đảm bảo bảo mật, không xin quyền thừa ngoài phạm vi bảng tính và gọi API. |
| `Config.gs` | Lưu danh sách văn phong Rewrite (`REWRITE_TONES`), chế độ (`rewrite` / `keep_source`), quản lý secrets bằng `PropertiesService`, `LockService`, retry và chống SSRF. | Tuyệt đối không lưu API Key / GitHub PAT / Bunny Key trong ô Google Sheets; chống chạy trùng gây hỏng dữ liệu. |
| `SheetSetup.gs` | Khởi tạo `DASHBOARD`, `WEBSITES`, `PUBLISH LOG` và tự động tạo/đồng bộ các tab `SITE: <Website ID>` kèm thanh Quick-Jump ở hàng 1. | Đảm bảo cấu trúc cột, dropdown và hyperlink nhảy tab luôn đồng bộ chính xác 100%. |
| `Repository.gs` | Đọc/ghi theo tên cột trên tab dự án đang mở (header dòng 2, dữ liệu từ dòng 3) và hàm `jumpToProjectSection()` nhảy nhanh giữa các khu vực trên cùng dòng bài viết. | Giúp mọi thao tác luôn gắn đúng với dự án đang mở mà không bị nhầm dữ liệu giữa các website. |
| `Menu.gs` | Tạo menu **AI NEWSROOM** gồm đầy đủ thao tác biên tập, **Rewrite lại**, **Quick Jump**, Preview và Publish có xác nhận. | Giao diện trực quan cho người không chuyên; bắt buộc xác nhận thủ công trước khi Publish. |
| `SidebarApi.gs`, `SidebarEditor.html`, `SidebarSettings.html` | **Editorial & Rewrite Sidebar** (chứa thanh nút nhảy nhanh `Dashboard / Inbox / Editor / SEO / Media / Publish`, tùy chọn có Rewrite hay không, dropdown chọn văn phong, văn phong tùy chỉnh, nút **Rewrite lại ngay**) và **Settings Sidebar** (nhập API Key, GitHub PAT, Bunny Storage Key, Cloudflare Token). | Chỉnh sửa và thử nghiệm nhiều văn phong Rewrite cực nhanh ngay bên cạnh bảng tính mà không cần chạm vào JSON hay lộ mật khẩu. |
| `AiProviders.gs` | Adapter đa nhà cung cấp AI (OpenAI, Anthropic, Gemini, DeepSeek) + tải danh sách model khả dụng từ API. | Không khóa vào 1 hãng AI; không hardcode model giả định; phân biệt rõ ChatGPT Plus với OpenAI API billing. |
| `Extractor.gs` | Trích xuất nội dung chính từ URL nguồn (qua Cloudflare Worker hoặc fallback nội bộ, có lọc SSRF) và quét ảnh ứng viên. | Làm sạch dữ liệu đầu vào trước khi đưa cho AI; đánh dấu ảnh `UNVERIFIED` để kiểm soát bản quyền. |
| `EditorialEngine.gs` | Hỗ trợ 2 chế độ: **`rewrite`** (biên tập lại theo văn phong đã chọn hoặc tùy chỉnh, hỗ trợ **Rewrite lại nhiều lần** & đếm `Rewrite Count`) và **`keep_source`** (không rewrite, giữ nguyên nội dung gốc và chỉ cấu trúc hóa thành Structured Content Blocks JSON sạch). | Linh hoạt cho cả bài dịch/tổng hợp cần viết lại lẫn thông cáo báo chí/tài liệu cần giữ nguyên câu chữ gốc. |
| `SeoEngine.gs` | Sinh bộ SEO metadata chuẩn hóa từ nội dung bài viết (không bịa đặt số liệu). | Đảm bảo bài viết có đủ dữ liệu cho website nhận render `<title>`, meta description, Open Graph, Twitter Card và JSON-LD. |
| `JsonGenerator.gs` | Đóng gói toàn bộ dữ liệu trên dòng bài viết của tab dự án thành **Universal Content JSON v1.0.0** đúng `CONTENT_SCHEMA.json` (kèm đường dẫn ảnh chuẩn). | Tạo hợp đồng dữ liệu thống nhất để cả Next.js lẫn Static HTML/CSS/JS đều map được ngay. |
| `Validator.gs` | Kiểm tra toàn diện (Schema, XSS/raw HTML, slug, canonical, bản quyền ảnh, cấu hình GitHub/Bunny) và ghi báo cáo ngay vào cột `Validation Status` / `Validation Report`. | Chặn Publish nếu có lỗi `ERROR`, cảnh báo `WARNING` để xác nhận, gợi ý `SUGGESTION` để tối ưu. |
| `PreviewClient.gs` | Ký token **HMAC-SHA256** ngắn hạn (15 phút), đẩy bản nháp Draft tới Worker/Website Preview Adapter (`noindex, nofollow`). | Xem trước bài viết trên **giao diện thật của đúng website đó** trước khi đăng. |
| `GitHubPublisher.gs` | Điều phối Publish theo `Storage Type`: gọi GitHub Git Data API (1 atomic commit gồm JSON + Ảnh) hoặc gọi `BunnyPublisher.gs`. | Đảm bảo JSON và ảnh luôn đồng bộ, không báo thành công nếu GitHub chưa xác nhận Commit SHA. |
| `BunnyPublisher.gs` | Upload ảnh + file Universal JSON lên **Bunny Storage Zone** qua HTTP PUT API và hỗ trợ xóa cache **Bunny Pull Zone CDN**. | Dành cho các website (Static hoặc Next.js) lưu dữ liệu bài viết & ảnh trên Bunny Storage thay vì GitHub Repo. |
| `CloudflareTracker.gs` | Theo dõi trạng thái build/deploy trên Cloudflare Pages theo từng Commit SHA của các dự án dùng GitHub. | Chỉ cập nhật `deployed` khi Cloudflare xác nhận thành công thực sự. |

---

## 3. Hướng dẫn Cài đặt Từng bước

### Bước 1: Nạp mã nguồn Google Apps Script (`apps-script/`)
1. Tạo Google Spreadsheet mới → chọn **Extensions → Apps Script**.
2. **Hiện `appsscript.json`**: Vào **Project Settings (⚙️)** → tích **Show "appsscript.json" manifest file in editor** → quay lại tab **Editor (`<>`)** → dán nội dung `apps-script/appsscript.json`.
3. Tạo các file Script (`.gs`) tương ứng bằng nút **`+` → Script**:
   `Config`, `SheetSetup`, `Repository`, `Menu`, `SidebarApi`, `AiProviders`, `Extractor`, `EditorialEngine`, `SeoEngine`, `JsonGenerator`, `Validator`, `PreviewClient`, `GitHubPublisher`, `BunnyPublisher`, `CloudflareTracker`.
4. Tạo 2 file HTML bằng nút **`+` → HTML**:
   `SidebarEditor`, `SidebarSettings`.
5. Lưu tất cả (`Ctrl + S`), hoặc dùng `clasp push` nếu cài qua CLI.

### Bước 2: Khởi tạo CMS & Đồng bộ Tab Dự án
1. Tải lại trang Google Sheets (`F5`), chờ 3–5 giây cho menu **AI NEWSROOM** hiện ra.
2. Bấm **AI NEWSROOM → 🛠️ Setup / Initialize CMS Sheets** (cấp quyền lần đầu nếu được hỏi).
3. Hệ thống tự tạo `DASHBOARD`, `WEBSITES` (có sẵn 2 dòng mẫu: 1 site Next.js dùng GitHub và 1 site Static dùng Bunny), `PUBLISH LOG`, và 2 tab dự án `SITE: tech-pulse-next`, `SITE: daily-brief-static`.
4. Mỗi khi bạn thêm website mới vào sheet `WEBSITES`, chỉ cần bấm **AI NEWSROOM → 🗂️ Sync Project Tabs & DASHBOARD** để tự động sinh tab dự án mới và cập nhật link nhảy nhanh trên `DASHBOARD`.

### Bước 3: Cấu hình Settings & Secrets (`AI NEWSROOM → ⚙️ Settings`)
- **AI Provider & AI API Key**: chọn OpenAI / Anthropic / Gemini / DeepSeek, lưu Key rồi bấm **Load Available Models from Provider** để chọn model thực tế. *(ChatGPT Plus/Pro tách biệt với OpenAI API billing credits.)*
- **Default Rewrite Mode & Tone**: chọn mặc định có Rewrite hay không và văn phong mặc định.
- **GitHub Personal Access Token**: cho các dự án đặt `Storage Type = github`.
- **Bunny Storage Access Key** *(và Bunny Account API Key nếu muốn tự động Purge CDN)*: cho các dự án đặt `Storage Type = bunny`. *(Nếu mỗi dự án dùng 1 Bunny Storage Key riêng, bạn có thể lưu thêm Script Property tên `POSTCMS_BUNNY_KEY_<WEBSITE_ID>`.)*
- **Cloudflare Worker URL / API Token / Account ID / Preview HMAC Secret**: để dùng Preview qua KV và theo dõi Cloudflare Pages deployment.

---

## 4. Quy trình Vận hành Hàng ngày (Siêu gọn trong 1 Tab Dự Án)

1. Mở **`DASHBOARD`** → **nhấp vào link `👉 Mở <Tên dự án>`** để nhảy thẳng sang tab `SITE: <Website ID>`.
2. Bấm **AI NEWSROOM → ➕ Import Article URL** để thêm URL nguồn vào dự án đang mở.
3. Tại khu vực **📥 INBOX & REWRITE**:
   - Chọn cột **`Rewrite Mode`**: `rewrite` (viết lại theo văn phong) hoặc `keep_source` (không rewrite, giữ nguyên nội dung gốc để chuyển sang JSON blocks).
   - Chọn cột **`Rewrite Tone / Style`**: chọn 1 trong 6 văn phong gợi ý hoặc gõ văn phong riêng của bạn.
   - Bấm **AI NEWSROOM → 📥 Extract Source** để trích xuất văn bản sạch & ảnh ứng viên.
4. Bấm **AI NEWSROOM → ✍️ Generate Article** (hoặc mở **🧩 Editorial & Rewrite Sidebar** để thao tác trực quan):
   - Muốn đổi văn phong và viết lại? Bấm **AI NEWSROOM → 🔄 Rewrite lại** (hoặc nút **🔄 Rewrite lại ngay** trong Sidebar) — hệ thống sẽ viết lại phiên bản mới mà không cần trích xuất lại URL nguồn và tự tăng cột `Rewrite Count`.
5. Dùng các nút nhảy nhanh ở **Hàng 1** (hoặc thanh nút trong Sidebar / menu **⚡ Quick Jump**) để chuyển mượt qua lại:
   - **🔍 SEO**: bấm **AI NEWSROOM → 🔍 Generate SEO** để AI điền metadata SEO.
   - **🖼️ MEDIA**: xác minh quyền sử dụng ảnh (thay `UNVERIFIED` bằng license/credit hợp lệ), điền `Featured Image Path` / `Image Filename` / `Image Alt Text`.
   - **🚀 PUBLISH**: bấm **✅ Validate Article** (xử lý hết `ERROR` nếu có) → **👁️ Preview Website** (xem trên giao diện thật của site) → **🚀 Publish Selected Article** (xác nhận thủ công để đẩy JSON + Ảnh lên GitHub Repo hoặc Bunny Storage của dự án đó).
