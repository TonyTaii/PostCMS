# PostCMS Studio — Test Execution Results (QA Phase 4 & 6)

- **Ngày thực thi**: 2026-12-15
- **Môi trường thực thi**:
  - Windows + Node.js v24.21.0 (`node:sqlite`, `node:test`)
  - Server cô lập: `http://127.0.0.1:3099` với `POSTCMS_DATA_DIR=<os.tmpdir()/postcms-qa-...>` (0 chạm vào `local-cms/data/cms.db`)
  - Suites: `local-cms/tests/qa-suite.test.ts` (23 automated tests phủ TC-01..TC-28) & `publisher-worker/tests/publisher-worker.test.ts` (10 automated tests phủ TC-29)

## Tổng hợp kết quả
| Chỉ số | Số lượng |
| :--- | :--- |
| **Tổng số Test Case (TC-01 → TC-30)** | **30** |
| **PASS (sau Regression)** | **29** |
| **FAIL** | **0** |
| **BLOCKED** | **1** (`TC-30`: không chạy tạo Bunny/AI thật để bảo vệ tài khoản production) |
| **NOT TESTED** | **0** |

## Chi tiết từng Test Case
| ID | Kết quả Lần 1 (Phase 4) | Kết quả Sau Sửa (Phase 6) | Evidence / Thời gian thực thi |
| :--- | :--- | :--- | :--- |
| **TC-01** | PASS | **PASS** | `POST /api/websites` + `GET /api/websites` (16.5ms) |
| **TC-02** | FAIL (regex ID + thiếu `bunny_storage_zone` trên site test) | **PASS** | Create → Patch → Validate → Universal JSON (26.3ms) |
| **TC-03** | PASS | **PASS** | Import 2 URL tạo 2 bài `ART-*` (13.1ms) |
| **TC-04** | PASS | **PASS** | `GET /api/templates/qa-site-1` trả HTTP 200 |
| **TC-05** | PASS | **PASS** | `POST /api/templates/qa-site-1/preview-draft/post` với `articleOverride` render đầy đủ nội dung (5.7ms) |
| **TC-06** | PASS | **PASS** | API key & Bunny key lưu an toàn, không rò rỉ plaintext trong response (19.5ms) |
| **TC-07** | PASS | **PASS** | Từ chối `website_id` rỗng (1.9ms) |
| **TC-08** | **FAIL (BUG-02)** | **PASS** | Chặn `../evil-site` trả HTTP 400 (1.4ms) |
| **TC-09** | **FAIL (BUG-04)** | **PASS** | Tự sinh slug `duong-doi-100-ao-am-mua-dong-du-an-moi` từ tiếng Việt có dấu (9.4ms) |
| **TC-10** | PASS | **PASS** | `blocks_json` hỏng không làm crash server (15.5ms) |
| **TC-11** | PASS | **PASS** | Mảng URL rỗng & `javascript:alert(1)` / `file:///etc/passwd` bị chặn/bỏ qua (3.0ms) |
| **TC-12** | PASS | **PASS** | Xóa 2 lần liên tiếp idempotent HTTP 200 (18.0ms) |
| **TC-13** | **FAIL (BUG-04)** | **PASS** | Skip bài `draft`, queue bài `approved` & `POST /api/publish/cancel` hủy 1 job (45.8ms) |
| **TC-14** | PASS | **PASS** | Preview website không tồn tại xử lý an toàn (1.5ms) |
| **TC-15** | PASS | **PASS** | Bài 50.000 ký tự & tiêu đề 280 ký tự lưu ổn định (10.3ms) |
| **TC-16** | PASS | **PASS** | Website 0 bài trả `stats.total === 0` (trong TC-01) |
| **TC-17** | PASS | **PASS** | `scheduled_at` ISO UTC `2026-12-25T14:30:00.000Z` lưu chính xác (trong TC-15) |
| **TC-18** | PASS | **PASS** | `GET /api/worker/health` không có URL báo lỗi rõ không treo (1.3ms) |
| **TC-19** | PASS | **PASS** | Extractor trả lỗi rõ khi URL không hợp lệ/chết (kiểm chứng qua TC-24 + unit) |
| **TC-20** | PASS | **PASS** | `GET /api/publish/live-progress` trả cấu trúc JSON chuẩn (1.3ms) |
| **TC-21** | PASS | **PASS** | Tắt & khởi động lại server trên cùng `POSTCMS_DATA_DIR`, dữ liệu còn 100% (234.7ms) |
| **TC-22** | PASS | **PASS** | 10 request `POST /articles/manual` đồng thời sinh 10 `article_id` duy nhất không trùng (97.6ms) |
| **TC-23** | **FAIL (BUG-01)** | **PASS** | Role `editor` bị chặn trên toàn bộ 14 Admin endpoints (17.3ms) |
| **TC-24** | PASS | **PASS** | Chặn SSRF `127.0.0.1` & `169.254.169.254` (1.3ms) |
| **TC-25** | **FAIL (BUG-03)** | **PASS** | Path traversal `../../data/cms.db` & `%2e%2e` trả HTTP 404 JSON, không lộ DB (0.9ms) |
| **TC-26** | PASS | **PASS** | `<script>alert("xss")</script>` bị escape sạch trên HTML & JSON-LD (4.6ms) |
| **TC-27** | PASS | **PASS** | 500+ bài viết: `GET articles` + `GET websites` hoàn tất trong **23.1ms** (< 500ms) |
| **TC-28** | PASS | **PASS** | SPA `index.html`, `Baloo+2` font & toàn bộ 4 SVG thương hiệu trả HTTP 200 (3.0ms) |
| **TC-29** | PASS | **PASS** | `publisher-worker`: **10/10 tests PASS** trong 199.3ms (`npm test`) |
| **TC-30** | BLOCKED | **BLOCKED** | Không chạy tạo Bunny Pull Zone/AI trả phí thật vì không có sandbox key tách biệt |
