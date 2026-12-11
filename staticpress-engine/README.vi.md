<p align="center">
  <img src="assets/icon.png" alt="StaticPress" width="112" />
</p>

<h1 align="center">StaticPress</h1>

<p align="center">
  <strong>Công cụ đóng gói website WordPress thành static site chuẩn SEO, viết thuần bằng Rust cho Windows &amp; macOS.</strong>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

---

## Giới thiệu

**StaticPress** là ứng dụng desktop và CLI độc lập viết bằng **Rust**, giúp chuyển đổi một website WordPress đã render sang website tĩnh (static site) siêu nhẹ và chuẩn SEO. Ứng dụng tự động điều khiển trình duyệt **Google Chrome** hoặc **Microsoft Edge** có sẵn trên máy để render đầy đủ JavaScript (Elementor, Breakdance, Swiper, GSAP, Lottie, lazy-loading), chuẩn hóa SEO, tạo `robots.txt`/`sitemap`, lọc bỏ thành phần thừa của WordPress, và hỗ trợ đẩy thẳng lên **Bunny.net** hoặc **GitHub**.

Không cần cài Python, Node.js hay tải trình duyệt 300 MB đi kèm.

---

## Tính năng nổi bật

- **Ứng dụng desktop đa nền tảng (`egui / eframe`)**
  - Chỉ **1 file chạy duy nhất** (~10 MB) trên Windows (`StaticPress.exe`) và gói `.app` trên macOS (`arm64` & `x64`), có icon riêng và không bật cửa sổ đen console.
  - Dùng trực tiếp **Chrome** hoặc **Microsoft Edge** đã cài sẵn trên máy qua Chrome DevTools Protocol (CDP).
- **Render đầy đủ & chuyển đổi WordPress sang Static**
  - Quét `robots.txt`, sitemap index/urlset và tự động mở rộng theo liên kết nội bộ.
  - Tự cuộn trang để kích hoạt lazy-load ảnh/media và chờ Swiper, GSAP, Lottie hydrate.
  - Tự động khôi phục các **Elementor Pro Popup** bị ẩn trong bộ nhớ JS (ví dụ nút hamburger mở menu mobile) kèm cơ chế fallback để popup luôn hoạt động ổn định trên hosting tĩnh.
  - Tự động tạo trang chuyển hướng tĩnh cho các đường dẫn menu bị WordPress redirect 301 sang slug khác (tránh lỗi 404).
  - Tải toàn bộ CSS, JS, fonts, ảnh, video, audio, PDF; tự phát hiện và rewrite đệ quy `url(...)` trong CSS và inline style.
  - Hỗ trợ build tăng dần (incremental) qua `.staticpress-manifest.json` (`lastmod`, `ETag`, `Last-Modified` 304), hỗ trợ build lại riêng 1 trang và kiểm tra broken links tự động.
- **Giữ chuẩn SEO & dọn sạch thành phần thừa WordPress**
  - Giữ nguyên và chuẩn hóa theo chuẩn static: `<title>`, `description`, `robots`, `canonical`, `hreflang`, Open Graph (`og:*`), Twitter Cards (`twitter:*`), Schema.org JSON-LD (tự tải ảnh nội bộ, xóa `SearchAction` lỗi của WordPress).
  - Tự động chuyển đổi hoặc tạo mới `robots.txt`, `sitemap_index.xml`, `page-sitemap.xml` sạch (gỡ file `.xsl` lỗi của WordPress và các URL không tồn tại).
  - Loại bỏ các link và thành phần không cần thiết sau khi chuyển sang static: `/wp-json/`, `/xmlrpc.php`, `/wp-admin/`, `/wp-login.php`, `/feed/`, oEmbed/RSD/wlwmanifest/pingback/shortlink, meta `generator`, `wp-emoji`, style placeholder, `#wpadminbar`.
- **Upload trực tiếp lên hosting**
  - **Upload Bunny.net**: tải đa luồng lên Bunny Edge Storage kèm kiểm tra checksum SHA-256.
  - **Upload GitHub**: đăng nhập bằng Personal Access Token hoặc `gh CLI`, chọn repo có sẵn hoặc tạo repo mới (Public/Private), tùy chọn thêm `.nojekyll` & `CNAME`, commit & push trực tiếp.

---

## Tải về & Sử dụng ngay

Tải bản build sẵn mới nhất tại mục **[GitHub Releases](../../releases)** (hoặc **[Actions Artifacts](../../actions)**):

| Hệ điều hành | File tải về | Cách mở |
|---|---|---|
| **Windows (64-bit)** | `StaticPress-Windows-x64.zip` | Giải nén và bấm đúp **`StaticPress.exe`** |
| **macOS (Apple Silicon M1–M4)** | `StaticPress-macOS-arm64.zip` | Giải nén, kéo **`StaticPress.app`** vào thư mục Applications |
| **macOS (Intel)** | `StaticPress-macOS-x64.zip` | Giải nén, kéo **`StaticPress.app`** vào thư mục Applications |

> **Lưu ý lần đầu mở trên macOS:** Do app chưa ký chứng chỉ Apple Developer, hãy chạy 1 dòng lệnh sau trong Terminal sau khi kéo `StaticPress.app` vào `/Applications`:
> ```bash
> xattr -cr /Applications/StaticPress.app
> ```
> Từ lần sau chỉ cần bấm đúp icon **StaticPress** để mở bình thường.
>
> **Yêu cầu:** Máy đã cài Google Chrome hoặc Microsoft Edge (và `git` nếu dùng tab **Upload GitHub**).

---

## Hướng dẫn sử dụng giao diện

1. **Tab `Convert static`**
   - Nhập **Địa chỉ website** (vd `https://example.com`), **Tên trang static**, thư mục `dist` và số **Workers**.
   - Bấm **Quét danh sách** nếu muốn chọn cập nhật riêng 1 trang, hoặc giữ **Tất cả trang** để xuất toàn bộ site.
   - Bấm **Bắt đầu chuyển đổi**. Kết quả nằm tại `dist/<tên-trang>/`.
2. **Tab `Upload Bunny.net`**
   - Chọn thư mục static, nhập **Access Key / Password** và dán **Storage Zone Region Endpoint** (vd `https://sg.storage.bunnycdn.com/ten-zone`) rồi bấm **Upload lên Bunny.net**.
3. **Tab `Upload GitHub`**
   - Đăng nhập bằng **GitHub Token** (quyền `repo`) hoặc bấm **Dùng gh CLI**.
   - Chọn **Repo có sẵn** hoặc chuyển sang **Tạo repo mới** (Public/Private).
   - Chọn nhánh, commit message, tùy chọn **Custom Domain (CNAME)**, giữ tích **`.nojekyll`** cho GitHub Pages rồi bấm **Commit & Push lên GitHub**.

*Mọi Access Key và GitHub Token chỉ giữ trong bộ nhớ, không bao giờ ghi xuống ổ cứng hay file manifest.*

---

## Sử dụng qua dòng lệnh (CLI)

Bạn cũng có thể chạy trực tiếp file `StaticPress` bằng CLI:

```bash
# Export toàn bộ site với 6 worker
StaticPress export https://example.com -o dist/example -w 6

# Build lại toàn bộ, bỏ qua cache incremental
StaticPress export https://example.com -o dist/example --no-incremental

# Quét danh sách trang từ robots.txt và sitemap
StaticPress discover https://example.com

# Kiểm tra broken links cục bộ
StaticPress check dist/example
```

---

## Tự build từ mã nguồn

Cần cài sẵn [Rust](https://rustup.rs/) (stable).

```bash
git clone https://github.com/TonyTaii/staticpress.git
cd staticpress

# Chạy unit test
cargo test

# Build bản release tối ưu
cargo build --release
```

File chạy được tạo tại:
- Windows: `target/release/StaticPress.exe`
- macOS / Linux: `target/release/StaticPress`

### Tự động build Windows & macOS trên GitHub Actions

Mỗi khi push tag phiên bản mới (vd `git tag v0.3.0 && git push origin v0.3.0`), workflow [`.github/workflows/build-release.yml`](.github/workflows/build-release.yml) sẽ tự động build và tạo bản phát hành trên GitHub Releases gồm đủ 3 gói: `StaticPress-Windows-x64.zip`, `StaticPress-macOS-arm64.zip` và `StaticPress-macOS-x64.zip`.

---

## Lưu ý thực tế

- Công cụ chỉ mirror origin URL đã chọn; asset CDN bên thứ ba được giữ nguyên.
- Website có đăng nhập, CAPTCHA hoặc infinite scroll vô hạn cần xử lý riêng.
- Luôn tôn trọng `robots.txt` và điều khoản của website nguồn; nếu `robots.txt` chặn crawl trang gốc, quá trình export sẽ tự dừng.
