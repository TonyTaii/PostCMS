# Publishing Workflow & GitHub Atomic Commit

## 1. Luồng tổng thể (End-to-End)

```text
1. INBOX (Nhập URL nguồn)
   → 2. Extract Source (SSRF-safe, giữ dữ liệu cốt lõi & nguồn)
   → 3. AI Editorial (Biên tập độc lập, tạo Structured Content Blocks)
   → 4. AI SEO (Sinh SEO metadata chuẩn hóa, không bịa số liệu)
   → 5. MEDIA (Kiểm tra bản quyền/credit, biên tập viên chọn ảnh, tối ưu WebP)
   → 6. DISTRIBUTION (Chọn website nhận & overrides riêng nếu có)
   → 7. VALIDATION (ERROR chặn Publish / WARNING cần xác nhận / SUGGESTION)
   → 8. PREVIEW (Gửi Draft + HMAC token đến Preview Adapter của website thật)
   → 9. USER CONFIRMATION (Bắt buộc xác nhận thủ công, không auto-publish)
   → 10. GITHUB ATOMIC PUBLISH (Upload ảnh + Universal JSON trong 1 commit duy nhất)
   → 11. CLOUDFLARE PAGES TRACKING (Theo dõi deployment cho đến khi xác nhận)
   → 12. PUBLISH LOG (Ghi Commit SHA, danh sách file, kết quả từng website độc lập)
```

## 2. Quy tắc GitHub Atomic Commit (Git Data API)
Để tránh trạng thái bài viết xuất bản nhưng thiếu ảnh (broken images) hoặc trigger nhiều lần build Cloudflare Pages:
1. Lấy `HEAD` ref SHA của branch đích (`GET /repos/{owner}/{repo}/git/ref/heads/{branch}`).
2. Lấy base tree SHA của commit `HEAD` (`GET /repos/{owner}/{repo}/git/commits/{sha}`).
3. Tạo Blob cho từng file ảnh đã xử lý (`POST /repos/{owner}/{repo}/git/blobs`, `encoding: "base64"`).
4. Cập nhật đường dẫn ảnh chuẩn xác vào Universal JSON (và index/manifest nếu website dùng).
5. Tạo Blob cho file Universal JSON (`encoding: "utf-8"`).
6. Tạo Tree mới gom toàn bộ ảnh + JSON (`POST /repos/{owner}/{repo}/git/trees`).
7. Tạo Commit mới trỏ tới tree mới và parent là `HEAD` (`POST /repos/{owner}/{repo}/git/commits`).
8. Cập nhật Ref của branch (`PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}`).

## 3. Theo dõi trạng thái đa website
- Mỗi website đích được xử lý độc lập và ghi nhận riêng trong `DISTRIBUTION` và `PUBLISH LOG`.
- Chỉ báo `PUBLISHED` khi GitHub API xác nhận cập nhật ref thành công và trả về `commitSha`.
- Chỉ báo `DEPLOYED` khi Cloudflare Pages API xác nhận deployment ứng với `commitSha` đạt trạng thái `success`.
- Không bao giờ báo thành công toàn bộ nếu có bất kỳ website đích nào thất bại.
