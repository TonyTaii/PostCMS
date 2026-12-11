# PostCMS Studio (`local-cms` — Electron + Vite + React + Hono + SQLite)

Ứng dụng trung tâm của **PostCMS Studio** chạy trên **Windows & macOS** (Desktop Electron hoặc Local Web App), sử dụng **SQLite tích hợp sẵn trong Node 24 (`node:sqlite`)**, đồng bộ **Realtime qua Cloudflare D1** giữa nhiều máy, và tích hợp trực tiếp **StaticPress Rust Engine**.

## Chạy nhanh

```powershell
cd local-cms
npm install
npm run build:all
npm start             # Chạy web local tại http://127.0.0.1:3000
```

Chế độ phát triển & đóng gói Desktop:
```powershell
npm run dev               # Vite hot-reload + Hono server watch
npm run electron:dev      # Chạy cửa sổ Desktop Electron
npm run electron:build:win  # Đóng gói Windows (.exe NSIS + Portable)
npm run electron:build:mac  # Đóng gói macOS (.dmg + .zip)
```

## Lưu trữ dữ liệu & Đồng bộ
- **Dev mode**: `local-cms/data/cms.db` và `local-cms/dist-sites/` (đã gitignore).
- **Desktop Electron**:
  - Windows: `%APPDATA%\postcms-local-cms\data\cms.db`
  - macOS: `~/Library/Application Support/postcms-local-cms/data/cms.db`
- **Đồng bộ nhiều máy**: Danh sách Website, Bài viết, Template, Thư viện Template và Tác giả tự đồng bộ Realtime qua Cloudflare D1; thư mục Static đồng bộ 2 chiều qua Bunny Storage; API Keys bí mật chỉ lưu cục bộ trên từng máy.
