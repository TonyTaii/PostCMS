# PostCMS Local Web App (Vite + React + Node.js + SQLite)

Phiên bản chạy cục bộ (không cần server 24/24, nhanh hơn Google Sheets 10–20 lần) sử dụng **SQLite tích hợp sẵn trong Node 24 (`node:sqlite`)**, **Hono**, **React + Tailwind CSS**, và kết nối trực tiếp tới **`publisher-worker/` (Cloudflare + Bunny)** hoặc **GitHub**.

## Chạy nhanh (1 click trên Windows)

1. Lần đầu tiên (cài dependencies & build UI):
   ```powershell
   cd d:\PostCMS\local-cms
   npm install
   npm run build
   ```
2. Từ lần sau, chỉ cần **click đúp file `start.bat`** (hoặc chạy `npm start`) → trình duyệt tự mở **`http://localhost:3000`**. Xong việc đóng cửa sổ là tắt, không tốn chi phí server.
3. Chế độ phát triển (hot-reload):
   ```powershell
   npm run dev
   ```

## Lưu trữ dữ liệu & Bảo mật
- Toàn bộ Websites, Bài viết, Batch Queue, Logs và API Keys được lưu cục bộ trong `local-cms/data/cms.db` (đã thêm vào `.gitignore`, không bao giờ đẩy lên Git).
