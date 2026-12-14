# Cloudflare Publisher Worker Deployment Guide

Hướng dẫn triển khai **PostCMS Static Publisher Worker** (`publisher-worker/`, `api_version: "1.1"`) cùng **Cloudflare D1** và kết nối với **PostCMS Studio**.

---

## Yêu cầu chuẩn bị

- **Node.js 20+** (khuyến nghị Node 24) và `npm`
- Tài khoản **Cloudflare** (Free Tier đủ dùng cho Workers + D1 tới 500 MB)
- **Wrangler CLI** đã đăng nhập (`npx wrangler login`)
- Tài khoản **Bunny.net** (lấy **Bunny Account API Key** để bật 1-Click tạo Storage/Pull Zone & Purge Cache)

---

## Bước 1: Cài đặt & Kiểm thử cục bộ

```powershell
cd publisher-worker
npm install
npm run typecheck
npm test
```

Bắt buộc **0 lỗi TypeScript** (`tsc --noEmit`) và **10/10 tests pass** (`tsx --test tests/*.test.ts`) trước khi deploy.

---

## Bước 2: Tạo Cloudflare D1 Database & Chạy Migrations (`0001` → `0005`)

Nếu bạn triển khai mới hoàn toàn:
```powershell
npx wrangler d1 create postcms-publisher-db
```

Copy `database_id` trả về và điền vào `publisher-worker/wrangler.toml`:
```toml
[[d1_databases]]
binding = "DB"
database_name = "postcms-publisher-db"
database_id = "<YOUR_D1_DATABASE_ID>"
```

Áp dụng toàn bộ 5 migrations (`0001_initial.sql` → `0005_cms_sync_seq.sql`) lên D1 production:
```powershell
npx wrangler d1 migrations apply postcms-publisher-db --remote
```

> **Lưu ý khi nâng cấp từ bản cũ**: migration `0005_cms_sync_seq.sql` bổ sung cột `seq`, `rev` và bảng `cms_sync_meta` để kích hoạt monotonic sequence cursor cho đồng bộ nhiều máy. Chạy lệnh `d1 migrations apply ... --remote` là an toàn (idempotent với các migration đã chạy trước đó).

---

## Bước 3: Cấu hình Worker Secrets (KHÔNG lưu trong Git)

1. **Bắt buộc — HMAC Secret** (tạo chuỗi ngẫu nhiên ≥ 32 ký tự):
   ```powershell
   npx wrangler secret put PUBLISHER_HMAC_SECRET
   ```
2. **Khuyến nghị — Bunny Account API Key** (bật tự động Purge Cache CDN sau Publish/Finalize):
   ```powershell
   npx wrangler secret put BUNNY_ACCOUNT_API_KEY
   ```
3. **Tùy chọn — Per-Website Bunny Storage Keys**:
   - **Cách khuyên dùng (tự động)**: Khi bạn bấm **☁ Tạo Bunny Auto** (hoặc lưu Storage Password) trong PostCMS Studio, app tự mã hóa **AES-256-GCM** và đẩy vào D1 `website_configs` qua `PUT /api/v1/websites/:id/config`. Bạn không cần set tay `WEBSITE_SECRETS_JSON`.
   - **Cách thủ công (fallback/override)**:
     ```powershell
     npx wrangler secret put WEBSITE_SECRETS_JSON
     ```
     Ví dụ giá trị JSON:
     ```json
     {
       "daily-brief-static": {
         "bunnyStorageKey": "<BUNNY_STORAGE_ACCESS_KEY>",
         "bunnyStorageZone": "daily-brief-storage",
         "bunnyRegion": "sg",
         "bunnyPullZoneId": "123456",
         "cdnDomain": "https://cdn.dailybrief.example.com",
         "siteUrl": "https://dailybrief.example.com",
         "siteName": "Daily Brief Static"
       }
     }
     ```

---

## Bước 4: Deploy & Xác minh

```powershell
npx wrangler deploy
```

Ghi lại URL Worker vừa deploy (vd `https://postcms-publisher-worker.<your-subdomain>.workers.dev`) và kiểm tra endpoint health:
```powershell
curl https://postcms-publisher-worker.<your-subdomain>.workers.dev/api/v1/health
```
Kết quả chuẩn:
```json
{
  "ok": true,
  "service": "postcms-publisher-worker",
  "api_version": "1.1",
  "persistence": "d1"
}
```

---

## Bước 5: Kết nối PostCMS Studio (Windows & macOS)

1. Mở **PostCMS Studio → Cài đặt & Keys → Mục 2**.
2. Điền **Publisher Worker URL** và **Publisher HMAC Secret** (khớp tuyệt đối với Bước 3).
3. Bấm **Lưu Cài Đặt** → bấm **Kiểm tra Worker** (`200 OK`).
4. **Trên máy chính (có dữ liệu cũ)**: bấm **⬆ Đẩy toàn bộ dữ liệu máy này lên D1 (Lần đầu)**, sau đó tạo **Mã mời Workspace (`POSTCMS-WS1-...`)**.
5. **Trên các máy thành viên khác**: dán **Mã mời Workspace** ngay trong **Onboarding Wizard** để đồng bộ tức thì.
