# TASK: UPGRADE AI NEWSROOM – BATCH STATIC PUBLISHING ENGINE

## 1. MỤC TIÊU DỰ ÁN

Bạn đang tiếp tục phát triển một hệ thống Google Sheets CMS + AI Newsroom đã được xây dựng cơ bản.

Đọc kỹ toàn bộ tài liệu hiện có, đặc biệt:
-  `README.md` / tài liệu kiến trúc hiện tại.
- `CONTENT_SCHEMA.json`.
- Toàn bộ mã nguồn trong `apps-script/`.
- Các module `JsonGenerator.gs`, `Validator.gs`, `GitHubPublisher.gs`, `BunnyPublisher.gs`, `CloudflareTracker.gs`, `Config.gs`, `Repository.gs`, `Menu.gs`.
- Cấu trúc Google Sheets và cấu hình Websites hiện tại.

**Nhiệm vụ:** Nâng cấp Newsroom để hỗ trợ xuất bản hàng loạt bài viết cho các website Static HTML/CSS/JS thông qua kiến trúc:

`Google Sheets → Google Apps Script → Cloudflare Worker → Bunny Storage → Bunny CDN`

Cloudflare Worker đóng vai trò Static Publishing Engine: nhận Universal Content JSON, xử lý hình ảnh, render HTML theo template của website đích và triển khai các file cần thiết lên Bunny Storage.

Đây là nhiệm vụ mở rộng hệ thống hiện tại, KHÔNG phải tạo một CMS mới.

---

# 2. NGUYÊN TẮC KHÔNG ĐƯỢC VI PHẠM

### 2.1. Bảo toàn hệ thống hiện tại

Không được:
- Xóa hoặc thay thế các module đang hoạt động.
- Thiết kế lại Google Sheets theo cấu trúc khác.
- Thay đổi giao diện Dashboard, Sidebar hoặc cách tổ chức mỗi website một tab.
- Thay đổi quy trình Extract Source, Rewrite, Rewrite Again, SEO và Editorial.
- Thay đổi Universal Content JSON v1.0.0 nếu không thực sự cần thiết.
- Tạo thêm một hệ thống CMS độc lập.
- Làm ảnh hưởng đến các website Next.js đang sử dụng GitHub.
- Làm hỏng các tính năng Preview hiện tại.
- Hardcode thông tin website, Storage Zone, domain hoặc API key.

Ưu tiên tái sử dụng module, hàm và cấu trúc dữ liệu hiện có.

Nếu cần sửa một module hiện hữu, phải kiểm tra các chức năng đang phụ thuộc vào module đó trước khi thay đổi.

### 2.2. Phân biệt hai loại Publishing

Giữ nguyên kiến trúc đa đích lưu trữ:

**A. GitHub Publishing**
- Áp dụng cho website có `Storage Type = GITHUB`.
- Tiếp tục sử dụng GitHub Publisher hiện tại.
- Duy trì cơ chế atomic commit JSON + Images.
- Duy trì Cloudflare Pages deployment tracking.

**B. Static Publishing qua Worker**
- Áp dụng cho website có `Framework = static` và `Storage Type = bunny`.
- Không upload JSON bài viết trực tiếp bằng BunnyPublisher như quy trình cũ.
- Apps Script gửi JSON đến Cloudflare Worker.
- Worker xử lý nội dung và ảnh, render HTML, upload HTML và tài nguyên lên Bunny Storage.
- Bunny CDN phân phối website.

Các cấu hình khác phải tiếp tục hoạt động theo cơ chế tương ứng hiện có. Không tự động chuyển tất cả website Bunny sang cơ chế mới nếu chúng chưa được xác nhận là Static HTML.

---

# 3. KIẾN TRÚC MỤC TIÊU

Triển khai kiến trúc sau:

```text
GOOGLE SHEETS CMS
       |
       v
DASHBOARD / SITE TABS
       |
       v
APPROVED ARTICLES
       |
       v
PUBLISH QUEUE
       |
       v
BATCH MANAGER
       |
       v
JSON VALIDATOR
       |
       v
WORKER CLIENT
       |
       | HTTPS POST
       v
CLOUDFLARE WORKER
       |
       +---- Authentication
       |
       +---- Job Manager
       |
       +---- Article Processor
       |
       +---- Image Processor
       |
       +---- HTML Renderer
       |
       +---- Storage Manager
       |
       +---- Website Finalizer
       |
       v
BUNNY STORAGE
       |
       v
BUNNY CDN
       |
       v
STATIC WEBSITE
```

Nguyên tắc:
- Google Sheets vẫn là nguồn dữ liệu CMS chính.
- Apps Script là bộ điều phối Batch.
- Mỗi bài viết là một Publishing Job riêng.
- Worker không nhận toàn bộ hàng trăm bài trong một request.
- Worker chịu trách nhiệm xử lý nội dung, ảnh và render HTML.
- Các website có template và cấu hình riêng.
- Chỉ cập nhật những file bị ảnh hưởng.
- Không build lại toàn bộ website khi xuất bản một bài mới.

---

# 4. GIAI ĐOẠN 1 – AUDIT CODEBASE

Trước khi viết code, thực hiện audit.

Xuất báo cáo:

1. Cấu trúc repository hiện tại.
2. Các module Apps Script đang có.
3. Cấu trúc các tab Google Sheets và tên cột thực tế.
4. Cấu trúc Universal Content JSON v1.0.0.
5. Cơ chế hiện tại của GitHubPublisher.
6. Cơ chế hiện tại của BunnyPublisher.
7. Cơ chế Preview và CloudflareTracker.
8. Cấu hình Website và cách xác định Storage Type.
9. Những chức năng có thể tái sử dụng.
10. Những module cần mở rộng hoặc tạo mới.

Đặc biệt kiểm tra:
- JSON Generator thực tế tạo dữ liệu gì.
- Danh sách ảnh được lưu như thế nào.
- Đường dẫn Featured Image và Content Images.
- Template website static hiện tại được quản lý ở đâu.
- Có cơ chế mapping JSON → HTML nào đã tồn tại hay chưa.

Không giả định các module có chức năng chỉ dựa vào tên file.

Sau audit, lập kế hoạch thay đổi file cụ thể và tiến hành triển khai. Không dừng lại ở việc chỉ đưa ra đề xuất.

---

# 5. GIAI ĐOẠN 2 – GOOGLE SHEETS PUBLISHING QUEUE

Mở rộng CMS hiện tại để quản lý Batch.

## 5.1. Giữ nguyên sheet Articles

Không thay đổi cấu trúc nội dung chính.

Các trường hiện tại như Article ID, JSON, SEO, Media, Validation Status, Validation Report vẫn được giữ nguyên.

Bổ sung các trường xuất bản nếu chưa có:

- Publish Status.
- Published URL.
- Content Hash.
- Published At.
- Last Publish Error.
- Last Job ID.

Không tạo cột trùng lặp nếu đã tồn tại trường tương đương.

## 5.2. Tạo hoặc mở rộng sheet PUBLISH QUEUE

Các trường:

| Field | Mục đích |
|---|---|
| Job ID | ID duy nhất |
| Batch ID | ID Batch |
| Article ID | Bài viết |
| Website ID | Website đích |
| Action | publish/update/delete |
| Status | Trạng thái |
| Attempts | Số lần thử |
| Worker Job ID | ID phía Worker |
| Error Message | Lỗi |
| Created At | Ngày tạo |
| Completed At | Ngày hoàn thành |

Nếu hệ thống có sheet tương đương, tái sử dụng thay vì tạo sheet mới.

## 5.3. Tạo hoặc mở rộng sheet PUBLISH BATCHES

Các trường:

- Batch ID.
- Total Articles.
- Success Count.
- Failed Count.
- Pending Count.
- Processing Count.
- Website Count.
- Batch Status.
- Created At.
- Completed At.

## 5.4. PUBLISH LOG

Tiếp tục sử dụng PUBLISH LOG hiện tại.

Bổ sung các thông tin:
- Batch ID.
- Job ID.
- Website ID.
- Action.
- Worker Status.
- Article URL.
- Uploaded Files.
- Error Details.
- Timestamp.

Không xóa lịch sử cũ.

## 5.5. State Machine

Trạng thái biên tập và trạng thái xuất bản phải độc lập.

Editorial:

```text
DRAFT
  → AI_GENERATED
  → REVIEWED
  → APPROVED
```

Publishing:

```text
QUEUED
  → SENDING
  → PROCESSING
  → UPLOADING
  → PUBLISHED
```

Trạng thái lỗi:

```text
FAILED
RETRYING
CANCELLED
```

Chỉ những bài APPROVED và Validation Status hợp lệ mới được đưa vào Batch.

Không cho phép gửi trùng job đang xử lý.

---

# 6. GIAI ĐOẠN 3 – APPS SCRIPT BATCH MANAGER

Tạo hoặc mở rộng các module:

```text
BatchManager.gs
QueueManager.gs
WorkerClient.gs
ResultHandler.gs
RetryManager.gs
LockManager.gs
```

Tên module có thể điều chỉnh theo quy ước repository hiện tại.

## 6.1. Tạo Batch

Khi người dùng chọn nhiều bài và thực hiện Publish Batch:

1. Lấy danh sách bài được chọn.
2. Kiểm tra Editorial Status = APPROVED.
3. Kiểm tra Validation Status.
4. Kiểm tra website đích tồn tại và enabled.
5. Kiểm tra slug hợp lệ và không trùng.
6. Kiểm tra JSON parse thành công.
7. Tính Content Hash.
8. Bỏ qua bài đã xuất bản nếu nội dung không thay đổi.
9. Tạo Batch ID.
10. Tạo Job ID riêng cho từng bài.
11. Ghi queue.
12. Cập nhật Publish Status = QUEUED.

Không thay đổi nội dung bài viết trong quá trình tạo Batch.

## 6.2. Gửi Job đến Worker

Mỗi Job tương ứng một bài viết.

Không gửi 100 bài trong cùng một request.

Payload:

```json
{
  "api_version": "1.0",
  "batch_id": "BATCH-001",
  "job_id": "JOB-001",
  "action": "publish",
  "website": {
    "website_id": "SITE001",
    "template_id": "NEWS01",
    "template_version": "1.0.0"
  },
  "article": {
    "article_id": "NEWS-001",
    "slug": "example-article",
    "content_hash": "sha256-value",
    "content_json": {},
    "images": []
  }
}
```

Lưu ý:
- `content_json` phải là Universal Content JSON được tạo bởi JsonGenerator hiện tại.
- Không tạo một schema bài viết thứ hai.
- Không tự ý đổi tên field.
- Không loại bỏ các trường SEO, metadata, structured blocks hoặc media hiện có.
- Phần `images` chỉ là dữ liệu tham chiếu nếu JSON hiện tại đã chứa đầy đủ danh sách ảnh; tránh truyền trùng dữ liệu không cần thiết.
- Website configuration được lấy từ WEBSITES, không hardcode.

## 6.3. Batch Processing

Cấu hình ban đầu:
- Tối đa 5 job được lấy ra trong một lượt Apps Script.
- Xử lý tuần tự hoặc giới hạn concurrency.
- Không chạy vô hạn trong một lần thực thi.
- Theo dõi thời gian còn lại trước khi tiếp tục.
- Lưu tiến độ trong PUBLISH QUEUE.
- Dừng an toàn khi gần hết execution time.
- Dùng time-driven trigger để tiếp tục xử lý.

Sử dụng `LockService` để tránh hai tiến trình cùng lấy một job.

Đọc và ghi Google Sheets theo batch operations, tránh thao tác từng cell không cần thiết.

## 6.4. Menu UI

Mở rộng menu AI NEWSROOM:

```text
AI NEWSROOM
│
├── Existing Editorial Functions
│
├── PUBLISHING
│   ├── Validate Selected Articles
│   ├── Create Publishing Batch
│   ├── Publish Batch
│   ├── View Batch Status
│   ├── Retry Failed Jobs
│   ├── Cancel Pending Jobs
│   └── Sync Publishing Status
│
└── WEBSITE MANAGEMENT
    ├── Rebuild Website
    └── Check Worker Connection
```

Không xóa hoặc đổi tên các menu cũ.

---

# 7. GIAI ĐOẠN 4 – CLOUDFLARE WORKER PUBLISHING ENGINE

Tạo repository hoặc thư mục riêng cho Worker nếu chưa tồn tại.

Đề xuất cấu trúc:

```text
publisher-worker/
├── src/
│   ├── index.ts
│   ├── router.ts
│   ├── auth.ts
│   ├── config/
│   │   ├── websites.ts
│   │   └── templates.ts
│   ├── services/
│   │   ├── batch.ts
│   │   ├── article.ts
│   │   ├── images.ts
│   │   ├── renderer.ts
│   │   ├── storage.ts
│   │   └── finalizer.ts
│   ├── utils/
│   │   ├── hash.ts
│   │   ├── validation.ts
│   │   └── errors.ts
│   └── templates/
│       └── NEWS01/
│           └── 1.0.0/
├── migrations/
├── wrangler.toml
├── package.json
├── tsconfig.json
└── README.md
```

Sử dụng TypeScript strict mode.

Không dùng `any`.

## 7.1. API Endpoints

Tạo:

| Method | Endpoint | Chức năng |
|---|---|---|
| POST | /api/v1/articles/publish | Nhận bài viết |
| GET | /api/v1/jobs/:id | Kiểm tra job |
| GET | /api/v1/batches/:id | Kiểm tra Batch |
| POST | /api/v1/batches/finalize | Finalize website |
| POST | /api/v1/jobs/:id/retry | Retry job |
| POST | /api/v1/websites/:id/rebuild | Rebuild website |
| GET | /api/v1/health | Health check |

## 7.2. Authentication

Sử dụng HMAC-SHA256 giữa Apps Script và Worker.

Yêu cầu:
- Secret được lưu trong Apps Script Script Properties.
- Worker Secret được lưu bằng Wrangler Secret hoặc Cloudflare Dashboard.
- Không đặt API key trong Google Sheets.
- Không hardcode secret trong source code.
- Request chứa timestamp và nonce/request ID.
- Worker kiểm tra chữ ký và thời gian hợp lệ.
- Có cơ chế chống replay.
- Không ghi secret vào log.

Bunny Storage AccessKey chỉ tồn tại trong Worker Secrets.

## 7.3. Job Idempotency

Dùng Job ID làm idempotency key.

Nếu cùng Job ID được gửi lại:

- PUBLISHED: trả lại kết quả thành công đã lưu.
- PROCESSING: trả trạng thái đang xử lý.
- FAILED: chỉ cho phép retry theo chính sách.
- NEW: bắt đầu xử lý.

Không tạo hai bản ghi hoặc upload trùng tài nguyên không cần thiết.

Đánh giá khả năng sử dụng Cloudflare D1 để lưu:
- Job state.
- Batch state.
- Published Article Index.
- Content Hash.
- Website Index.

Không bắt buộc thêm D1 nếu có giải pháp hiện tại tương đương. Tuy nhiên phải đảm bảo job state và article index có tính bền vững, không chỉ lưu trong RAM của Worker.

---

# 8. GIAI ĐOẠN 5 – IMAGE PROCESSING

Worker nhận danh sách ảnh từ Universal Content JSON.

Mỗi ảnh có thể có:
- Source URL.
- Role.
- Alt.
- Caption.
- Credit.
- License/Rights.
- MIME.
- Width/Height.
- Filename hoặc Media Path.

Không được làm mất thông tin quyền sử dụng hình ảnh.

Quy trình:

```text
SOURCE IMAGE URL
       |
       v
URL SECURITY VALIDATION
       |
       v
DOWNLOAD IMAGE
       |
       v
CHECK MIME / SIZE
       |
       v
UPLOAD BUNNY STORAGE
       |
       v
GENERATE CDN URL
       |
       v
REPLACE IMAGE URL IN RENDER DATA
```

Yêu cầu bảo mật:
- Chỉ cho phép HTTP/HTTPS.
- Chặn SSRF và IP nội bộ.
- Kiểm tra redirect từng bước.
- Giới hạn kích thước file.
- Giới hạn số lượng ảnh mỗi bài.
- Không tin tưởng Content-Type do nguồn cung cấp.
- Không tải HTML hoặc file thực thi giả dạng ảnh.
- Không chuyển URL tùy ý thành request nội bộ.

Không tự ý tải và sao chép ảnh không có quyền sử dụng phù hợp.

## 8.1. Bunny Storage Structure

Tổ chức file theo website:

```text
{website-prefix}/
├── news/
│   └── {article-slug}/
│       └── index.html
├── media/
│   └── {article-id}/
│       ├── featured.webp
│       ├── image-001.webp
│       └── image-002.webp
├── category/
├── sitemap.xml
└── assets/
```

Cấu trúc thực tế phải tương thích với URL routing của website Static hiện tại.

Không tự ý đổi cấu trúc đường dẫn đang được sử dụng nếu chưa kiểm tra.

Ảnh không đổi được phép tái sử dụng dựa trên hash hoặc manifest.

Không bắt buộc chuyển đổi tất cả ảnh sang WebP. Ưu tiên bảo toàn định dạng trong phiên bản đầu.

---

# 9. GIAI ĐOẠN 6 – HTML RENDERING

Đây là phần quan trọng nhất của Worker.

Mỗi website Static đã có HTML template và cấu trúc hiển thị riêng.

Worker phải render dữ liệu vào template tương ứng.

Nguyên tắc:
- Không thiết kế lại website.
- Không tạo giao diện mới theo phong cách riêng.
- Không sử dụng một template chung cho mọi website.
- Không sửa CSS/JS hiện tại nếu không cần.
- Không thay đổi cấu trúc HTML của template nếu không cần.
- Không tự suy luận lại mapping field.
- Không sửa Universal Content JSON để phù hợp với một template riêng.

Sử dụng `template_id` và `template_version` từ cấu hình WEBSITES.

Template phải được quản lý tập trung và có version.

Ví dụ:

```text
NEWS01/
├── 1.0.0/
├── 1.1.0/
└── 2.0.0/

NEWS02/
├── 1.0.0/
└── 1.1.0/
```

Trước khi triển khai renderer:
1. Kiểm tra template thực tế.
2. Kiểm tra Website Adapter/fieldMapping nếu đã tồn tại.
3. Kiểm tra các placeholder hoặc cấu trúc dữ liệu mà template yêu cầu.
4. Giữ nguyên các mapping đã được chuẩn hóa.
5. Chỉ triển khai renderer theo mapping có thật.

Nếu chưa có mapping hoàn chỉnh, tạo một adapter interface rõ ràng và báo cáo các trường chưa được xác định. Không tự tạo mapping giả.

## 9.1. SEO Rendering

HTML đầu ra phải hỗ trợ các trường SEO hiện có:

- Title.
- Meta Description.
- Canonical.
- Robots.
- Open Graph.
- Twitter Card.
- JSON-LD Schema.
- Breadcrumb.
- H1/H2/H3.
- Image Alt.
- Internal Links.

Nội dung chính phải có trong HTML server-generated.

Không phụ thuộc JavaScript phía trình duyệt để tải nội dung bài viết từ Google Sheets.

---

# 10. GIAI ĐOẠN 7 – WEBSITE FINALIZER

Không chỉ upload HTML bài viết.

Sau khi một Batch hoàn thành, cần cập nhật các tài nguyên liên quan.

Ví dụ:

```text
Website A:
├── news/
│   ├── index.html
│   └── article-001/index.html
├── category/
│   └── real-estate/index.html
├── index.html
└── sitemap.xml
```

Nếu có 20 bài mới thuộc cùng website, Finalizer chỉ chạy một lần sau khi các job liên quan hoàn tất.

Finalizer cần:
1. Cập nhật trang danh sách tin tức.
2. Cập nhật trang chủ nếu có listing.
3. Cập nhật các category bị ảnh hưởng.
4. Cập nhật sitemap.
5. Giữ nguyên các bài không thay đổi.
6. Upload các file listing mới.
7. Purge CDN cache nếu cần.
8. Trả kết quả.

Sử dụng một Article Index/Manifest bền vững để biết danh sách bài đã xuất bản.

Nếu dùng D1, lưu article metadata và category relations tại đó.

Không đọc và phân tích lại toàn bộ file HTML trong Bunny mỗi lần Finalize.

Không cho phép hai Batch ghi đè listing/sitemap cùng website đồng thời mà không có cơ chế khóa hoặc tuần tự hóa.

Nếu một bài thất bại, không được đưa bài đó vào listing công khai.

---

# 11. GIAI ĐOẠN 8 – FINALIZE BATCH WORKFLOW

Apps Script quản lý Batch theo website.

Ví dụ:

```text
BATCH-001
│
├── SITE001
│   ├── JOB001
│   ├── JOB002
│   └── JOB003
│
├── SITE002
│   ├── JOB004
│   └── JOB005
│
└── SITE003
    ├── JOB006
    └── JOB007
```

Sau khi các job thuộc một website hoàn tất:

Apps Script gọi:

```http
POST /api/v1/batches/finalize
```

Payload:

```json
{
  "batch_id": "BATCH-001",
  "website_id": "SITE001",
  "action": "finalize"
}
```

Worker tự xác định các bài thành công thuộc Batch từ Job Index.

Không cần truyền toàn bộ JSON bài viết lại lần thứ hai.

Worker Finalize:
- Kiểm tra các job.
- Cập nhật Article Index.
- Tạo listing.
- Tạo category.
- Tạo sitemap.
- Upload tài nguyên.
- Purge cache.
- Trả trạng thái.

Chỉ đánh dấu Batch hoàn tất sau khi Finalize thành công cho các website có bài xuất bản thành công.

Nếu Finalize thất bại, cho phép retry Finalize mà không upload lại toàn bộ bài viết.

---

# 12. GIAI ĐOẠN 9 – ERROR HANDLING & RETRY

Thiết kế cơ chế retry rõ ràng.

| Lỗi | Xử lý |
|---|---|
| JSON invalid | Không retry |
| Slug duplicate | Báo lỗi |
| URL ảnh lỗi | Ghi lỗi ảnh |
| Bunny timeout | Retry |
| Worker timeout | Kiểm tra job trước khi gửi lại |
| Invalid Bunny Key | Dừng website và báo lỗi cấu hình |
| HTML render failure | Không publish |
| Listing finalize failure | Retry finalize |
| CDN purge failure | Ghi cảnh báo, cho phép retry purge |

Cấu hình ban đầu:
- Retry tối đa 3 lần.
- Exponential backoff.
- Không retry lỗi validation.
- Không gửi lại job đã thành công.
- Không đánh dấu PUBLISHED nếu file bài viết chưa được upload thành công.

Hỗ trợ:
- Retry một job.
- Retry tất cả job FAILED trong Batch.
- Retry Finalize.
- Kiểm tra lại trạng thái Worker.

---

# 13. GIAI ĐOẠN 10 – SECURITY & CONFIGURATION

Sử dụng Script Properties cho Apps Script:

```text
PUBLISHER_WORKER_URL
PUBLISHER_HMAC_SECRET
```

Cloudflare Worker Secrets:

```text
PUBLISHER_HMAC_SECRET
BUNNY_STORAGE_KEY
BUNNY_ACCOUNT_API_KEY (optional)
```

Worker Environment/Bindings:

```text
BUNNY_STORAGE_ZONE
BUNNY_STORAGE_REGION
BUNNY_CDN_DOMAIN
DB (optional D1 binding)
```

Thông tin website lấy từ WEBSITES.

Không lưu secret trong:
- Google Sheets cells.
- JSON bài viết.
- Public repository.
- HTML đầu ra.
- Log.

Nếu mỗi website dùng Storage Zone khác nhau, hỗ trợ cấu hình riêng theo website ID. Không giả định tất cả website dùng cùng một Storage Zone.

---

# 14. GIAI ĐOẠN 11 – TESTING

Không tuyên bố hoàn thành chỉ vì code đã được viết.

Phải kiểm thử thực tế theo các kịch bản:

### Test 1: Single Article

- Một bài APPROVED.
- Một website Static.
- Worker nhận JSON.
- Ảnh được upload.
- HTML được render.
- File xuất hiện trên Bunny.
- URL CDN mở được.

### Test 2: Batch cùng website

- 10 bài.
- Cùng một website.
- Tạo 10 jobs.
- Xử lý độc lập.
- Finalize chỉ chạy một lần.
- Listing và sitemap được cập nhật.

### Test 3: Batch nhiều website

- 10 bài.
- Thuộc 3 website.
- Mỗi website dùng cấu hình/template riêng.
- Không nhầm Storage Zone.
- Không nhầm domain.
- Finalize riêng từng website.

### Test 4: Retry

- Giả lập Bunny upload lỗi.
- Job phải chuyển FAILED.
- Retry phải hoạt động.
- Không upload trùng hoặc tạo bài trùng.

### Test 5: Idempotency

- Gửi cùng Job ID hai lần.
- Không tạo bản ghi trùng.
- Không tạo bài viết trùng.
- Trả kết quả đúng.

### Test 6: Existing GitHub Publishing

- Xuất bản một bài cho website Next.js dùng GitHub.
- Xác nhận GitHub Publisher vẫn hoạt động.
- Kiểm tra atomic commit.
- Kiểm tra Cloudflare Pages tracking.

### Test 7: Existing Editorial

Kiểm tra:
- Import URL.
- Extract Source.
- Rewrite.
- Rewrite Again.
- Generate SEO.
- Generate JSON.
- Validate.
- Preview.

Không được làm hỏng bất kỳ chức năng nào.

---

# 15. GIAI ĐOẠN 12 – DOCUMENTATION

Cập nhật tài liệu hiện có, không tạo tài liệu trùng lặp không cần thiết.

Tạo hoặc cập nhật:

```text
docs/
├── PUBLISHING_ARCHITECTURE.md
├── PUBLISHER_API_SPEC.md
├── WORKER_DEPLOYMENT.md
├── BATCH_PUBLISHING.md
├── SECURITY.md
└── TROUBLESHOOTING.md
```

Tài liệu phải giải thích:
- Kiến trúc.
- Luồng dữ liệu.
- API contract.
- Payload thực tế.
- Cấu hình Apps Script.
- Cấu hình Worker.
- Bunny Storage.
- Secrets.
- Batch.
- Retry.
- Finalize.
- Deploy.
- Kiểm thử.
- Xử lý lỗi.

Cập nhật README và INSTRUCTIONS hiện tại nếu cần.

---

# 16. YÊU CẦU VỀ TRIỂN KHAI

Thực hiện theo thứ tự:

1. Audit codebase.
2. Báo cáo kiến trúc hiện tại.
3. Xác định các module cần sửa.
4. Xác định các module cần tạo.
5. Chốt API contract tương thích với Universal Content JSON hiện tại.
6. Triển khai Apps Script.
7. Triển khai Cloudflare Worker.
8. Triển khai tích hợp Bunny Storage.
9. Triển khai Batch Manager.
10. Triển khai Finalizer.
11. Kiểm thử.
12. Cập nhật tài liệu.

Không dừng lại ở việc tạo kế hoạch hoặc viết ví dụ minh họa. Hãy thực hiện thay đổi trực tiếp trên repository trong phạm vi quyền truy cập.

Nếu thiếu thông tin:
- Kiểm tra source code trước.
- Kiểm tra tài liệu hiện có.
- Không tự giả định cấu trúc dữ liệu.
- Không thay đổi schema khi chưa có lý do.
- Ghi rõ các thông tin cần người dùng cung cấp.

Không tự ý deploy production hoặc thay đổi dữ liệu thật khi chưa được cho phép.

Không tuyên bố đã kiểm thử, upload hoặc deploy thành công nếu chưa thực hiện và xác nhận thực tế.

---

# 17. TIÊU CHÍ NGHIỆM THU

Dự án chỉ được coi là hoàn thành khi:

- [ ] Newsroom cũ hoạt động bình thường.
- [ ] Universal Content JSON v1.0.0 được giữ tương thích.
- [ ] GitHub Publishing không bị ảnh hưởng.
- [ ] Static + Bunny có thể xuất bản qua Worker.
- [ ] Có thể tạo Batch từ nhiều bài APPROVED.
- [ ] Có thể xuất bản nhiều bài trong một Batch.
- [ ] Có thể xuất bản Batch cho nhiều website.
- [ ] Worker xử lý ảnh nguồn và thay URL CDN.
- [ ] Worker render HTML đúng template website.
- [ ] Bunny Storage có đủ HTML và assets.
- [ ] Listing/category/sitemap được cập nhật.
- [ ] Có cơ chế retry và chống trùng.
- [ ] Apps Script cập nhật đúng trạng thái.
- [ ] Có Publish Log.
- [ ] Có tài liệu cài đặt và vận hành.
- [ ] Có kết quả kiểm thử thực tế.

## KẾT QUẢ BÀN GIAO

Sau khi triển khai, cung cấp báo cáo:

1. Những file đã tạo.
2. Những file đã sửa.
3. Những chức năng được giữ nguyên.
4. Kiến trúc mới.
5. API contract thực tế.
6. Cấu hình Secrets cần nhập.
7. Các bước deploy Worker.
8. Các bước cấu hình Bunny.
9. Kết quả từng test case.
10. Những phần chưa hoàn thành và lý do.

**ƯU TIÊN CAO NHẤT: TÍNH TƯƠNG THÍCH VỚI NEWSROOM HIỆN TẠI, KHÔNG PHÁ VỠ UNIVERSAL CONTENT JSON, VÀ KHÔNG LÀM ẢNH HƯỞNG CÁC WEBSITE ĐANG HOẠT ĐỘNG.**