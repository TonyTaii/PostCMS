# PostCMS Studio — Regression & Release Readiness Report (QA Phase 6 & 7)

- **Ngày báo cáo**: 2026-12-15
- **Build kiểm chứng**: `local-cms` v1.2.1 (`npm run typecheck && npm run build:all`), `publisher-worker` v1.1.0 (`npm run typecheck && npm test`)

## 1. Kết quả Regression Testing
| Test Suite | Trước sửa lỗi (Phase 4) | Sau sửa lỗi (Phase 6) | Ghi chú |
| :--- | :--- | :--- | :--- |
| `local-cms/tests/qa-suite.test.ts` | 16 PASS / 7 FAIL (4 lỗi thật + 3 điều chỉnh kỳ vọng test) | **23 PASS / 0 FAIL** (830ms) | Cô lập hoàn toàn qua `POSTCMS_DATA_DIR`, 0 ảnh hưởng DB thật |
| `publisher-worker/tests/publisher-worker.test.ts` | 10 PASS / 0 FAIL | **10 PASS / 0 FAIL** (199ms) | HMAC, replay, IPv4/IPv6/redirect SSRF, fake image, lock conflict, D1 sync |
| TypeScript & Build (`local-cms` + `publisher-worker`) | PASS | **PASS (0 errors)** | Vite + esbuild + tsc đều pass sạch |

## 2. Tổng hợp Lỗi theo Mức độ Nghiêm trọng
| Mức độ | Phát hiện | Đã sửa & Verify | Còn mở |
| :--- | :--- | :--- | :--- |
| **P0 / Critical** | 2 (`BUG-01` RBAC Bypass, `BUG-02` `website_id` Path Traversal) | **2** | **0** |
| **P1 / High** | 2 (`BUG-03` `/api/*` fallback trả 200 HTML, `BUG-04` manual article thiếu auto-slug) | **2** | **0** |
| **P2 / Medium** | 0 | 0 | 0 |
| **P3 / Low** | 0 | 0 | 0 |

## 3. Khu vực chưa kiểm thử tự động & Rủi ro còn tồn tại
- **Tích hợp Live External (`TC-30`, BLOCKED)**: Không chạy tạo/xóa Bunny Pull Zone thật hay gọi AI API trả phí thật trong bộ test tự động để tránh rủi ro dữ liệu/chi phí thật.
- **Electron Packaging & Code Signing**: Chưa chạy build installer `.exe` / `.dmg` trong phiên QA này (CI workflow `.github/workflows/release-desktop.yml` phụ trách).
- **Interactive Browser E2E (Playwright/Cypress)**: Dự án không cài sẵn Playwright; kiểm thử UI hiện tại xác minh qua SPA bundle delivery, HTTP assets, API contract, và static audit. Nên bổ sung Playwright E2E nếu team mở rộng quy mô.
- **Dữ liệu ảnh cũ `elysian.vn` (2023–2024)**: 89 ảnh cũ từ host WP đã chết 404 không có bản backup cục bộ — đây là vấn đề dữ liệu nguồn bên ngoài, không phải lỗi ứng dụng.

## 4. Đánh giá Mức độ Sẵn sàng Phát hành (Release Readiness)
- **Kết luận**: **READY FOR RELEASE (Đạt tiêu chuẩn phát hành thương mại nội bộ / nhóm biên tập)** với điều kiện lưu ý các giới hạn kiểm thử bên ngoài ở Mục 3.
- Toàn bộ **0 lỗi P0/P1 còn mở**, RBAC Admin/Editor đã được khóa chặt ở tầng API server, SSRF/Path Traversal/XSS đã được kiểm chứng thực tế trên server chạy thật, và dữ liệu production (`local-cms/data/cms.db`) nguyên vẹn 100%.
