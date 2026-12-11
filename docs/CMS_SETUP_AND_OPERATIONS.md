# Cài đặt & Vận hành PostCMS Studio (Windows & macOS)

Tài liệu này tóm tắt kiến trúc module, cách cài đặt và vận hành **PostCMS Studio** (Desktop Electron App + Local SQLite + StaticPress Rust Engine + Cloudflare D1 Realtime Sync + Bunny CDN). Xem thêm hướng dẫn thao tác chi tiết từng màn hình tại [HUONG_DAN_SU_DUNG.md](./HUONG_DAN_SU_DUNG.md).

---

## 1. Luồng vận hành tổng thể

```text
[PostCMS Studio — Windows / macOS Desktop App]
  ├── ⚡ Convert WP → Static (StaticPress Rust + Chrome CDP)
  │      └── Xuất Static Local + Đồng bộ 2 chiều Bunny Storage (Upload Full / Kéo về Local)
  ├── 🔄 WP & Static Migration Center
  │      └── Import bài viết cũ giữ nguyên Slug, Ngày đăng, Tác giả & Yoast/RankMath SEO
  ├── 🎨 Template Studio
  │      └── Trích / Áp dụng Preset (Post, Card, Home Grid, News Archive) + Xem thử (có Bunny CDN CSS fallback)
  ├── ✍️ Quản lý Bài viết & Biên tập AI
  │      └── Nhập URL / Viết thủ công (Rich Paste) → AI Rewrite → SEO → Validate → Duyệt (Approved)
  ├── ☁ Cloudflare D1 Realtime Sync
  │      └── Tự đồng bộ Websites, Bài viết, Templates, Tác giả giữa mọi máy Windows & macOS
  └── 🚀 Xuất bản lên Bunny Storage + Bunny CDN (hoặc GitHub) + Purge Cache 1-click
```

---

## 2. Cài đặt nhanh cho người dùng cuối (Windows & macOS)

1. Tải bản cài đặt mới nhất tại **https://github.com/TonyTaii/PostCMS/releases**:
   - **Windows**: `PostCMS-Studio-<ver>-win-x64-nsis.exe` (hoặc `portable.exe`).
   - **macOS (Apple Silicon)**: `PostCMS-Studio-<ver>-mac-arm64.dmg` → kéo vào **Applications** → chạy 1 lần `xattr -cr "/Applications/PostCMS Studio.app"` nếu macOS cảnh báo app chưa ký.
2. Mở **PostCMS Studio → Cài đặt & Keys**:
   - Nhập **Static Publisher Worker URL** và **Publisher HMAC Secret** → bấm **Lưu** để kích hoạt **Cloudflare D1 Realtime Sync** (tự kéo toàn bộ Website, Bài viết, Template, Tác giả).
   - Nhập **AI API Key** (Gemini / OpenAI / Anthropic / DeepSeek) và **Bunny Account API Key** (dùng cho Tạo Bunny Auto, Purge Cache và Kéo Static từ Bunny).

---

## 3. Triển khai & Bảo trì cho Developer

- **Deploy Cloudflare Publisher Worker + D1**:
  ```powershell
  cd publisher-worker
  npm install
  npm test
  npx wrangler deploy
  ```
- **Biên dịch lại StaticPress Engine (Rust)**:
  ```powershell
  cd staticpress-engine
  cargo test
  cargo build --release
  ```
- **Chạy phát triển Local CMS**:
  ```powershell
  cd local-cms
  npm install
  npm run dev           # Web dev
  npm run electron:dev  # Electron Desktop dev
  ```
- **Phát hành bản cài đặt Windows & macOS tự động (GitHub Actions)**:
  ```powershell
  git tag v1.x.x
  git push origin v1.x.x
  ```
