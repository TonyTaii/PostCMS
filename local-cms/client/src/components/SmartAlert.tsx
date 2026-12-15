import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Info, Lightbulb, X } from 'lucide-react';

export type AlertSeverity = 'error' | 'warning' | 'success' | 'info';

export type AlertActionTarget = 'settings' | 'websites' | 'templates' | 'staticpress';

export interface DiagnosedAlert {
  severity: AlertSeverity;
  title: string;
  detail: string;
  steps: string[];
  actionLabel?: string;
  actionTarget?: AlertActionTarget;
}

/**
 * Analyzes any raw message / error string from PostCMS Studio, Cloudflare Worker, Bunny API,
 * or AI providers and returns a clear visual severity, human-friendly title, and actionable fix steps.
 */
export function diagnoseAlert(rawMessage: string, forcedSeverity?: AlertSeverity): DiagnosedAlert {
  const raw = (rawMessage || '').trim();
  const lower = raw.toLowerCase();

  const isExplicitError =
    forcedSeverity === 'error' ||
    /^(lỗi|error|❌|⛔|failed|\[[A-Z0-9_]+\])/i.test(raw) ||
    /(thất bại|không thể|không tìm thấy|invalid|unauthorized|forbidden|ssrf_blocked|duplicate_slug|lock_conflict|bunny_auth_error|bunny_upload_error|http 4\d\d|http 5\d\d)/i.test(
      raw
    );

  const isExplicitWarning =
    forcedSeverity === 'warning' ||
    /^(cảnh báo|warning|⚠|chú ý)/i.test(raw) ||
    /(chưa cấu hình|chưa có|hãy chọn|hãy tích chọn|hãy nhập|hãy hoàn thành|cần có|thiếu )/i.test(raw);

  const isExplicitSuccess =
    forcedSeverity === 'success' ||
    /^(✅|🎉|🚀|✨|đã |hoàn tất|thành công)/i.test(raw);

  const severity: AlertSeverity = forcedSeverity
    ? forcedSeverity
    : isExplicitError
      ? 'error'
      : isExplicitWarning
        ? 'warning'
        : isExplicitSuccess
          ? 'success'
          : 'info';

  // Pattern-matched actionable fix guides
  if (/rbac_forbidden|vai trò biên tập viên/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Tài khoản Biên tập viên (Editor) không có quyền thực hiện thao tác này',
      detail: raw,
      steps: [
        'Biên tập viên có thể viết bài, chạy AI Rewrite/SEO và bấm "Gửi duyệt (In Review)".',
        'Các thao tác quản trị (cấu hình Website/Bunny/SSL, chỉnh Template, Xuất bản Web Live) yêu cầu quyền Quản trị viên (Admin).'
      ]
    };
  }

  if (/publisher_worker_url|publisher_hmac_secret|chưa cấu hình.*worker/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Chưa cấu hình Cloudflare Publisher Worker',
      detail: raw,
      steps: [
        'Mở tab Cài đặt & Keys → Mục 2 (Cloudflare Publisher Worker).',
        'Nhập Publisher Worker URL và Publisher HMAC Secret (≥ 16 ký tự), hoặc dán Mã mời Workspace từ máy chính.',
        'Bấm Lưu Settings → bấm Kiểm tra Worker để xác nhận 200 OK.'
      ],
      actionLabel: 'Mở Cài đặt & Keys',
      actionTarget: 'settings'
    };
  }

  if (/401|unauthorized|signature|hmac|timestamp/i.test(raw)) {
    return {
      severity: 'error',
      title: 'Lỗi xác thực HMAC với Cloudflare Worker (401)',
      detail: raw,
      steps: [
        'Kiểm tra Publisher HMAC Secret trong Cài đặt & Keys phải khớp 100% với secret trên Cloudflare Worker (`wrangler secret put PUBLISHER_HMAC_SECRET`).',
        'Kiểm tra đồng hồ hệ thống Windows/macOS (bật Set time automatically để không lệch quá 300 giây).'
      ],
      actionLabel: 'Kiểm tra Cài đặt & Keys',
      actionTarget: 'settings'
    };
  }

  if (/bunny_account_key|bunny account api key/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Thiếu Bunny Account API Key',
      detail: raw,
      steps: [
        'Đăng nhập Bunny.net Dashboard → Account Settings → API để copy Account API Key.',
        'Vào Cài đặt & Keys → Mục 3 → dán Bunny Account API Key rồi bấm Lưu Settings.'
      ],
      actionLabel: 'Mở Cài đặt & Keys',
      actionTarget: 'settings'
    };
  }

  if (/bunny_auth_error|bunny_storage_key|storage accesskey|pull zone id/i.test(raw)) {
    return {
      severity: 'error',
      title: 'Lỗi xác thực Bunny Storage / Pull Zone',
      detail: raw,
      steps: [
        'Vào Quản lý Websites → bấm nút "Cấu hình Bunny Auto" trên website đó để hệ thống tự lấy Storage Password & mã hóa đồng bộ lên Worker D1.',
        'Hoặc mở Chỉnh sửa Website và nhập lại Bunny Storage Zone / Pull Zone ID chính xác.'
      ],
      actionLabel: 'Mở Quản lý Websites',
      actionTarget: 'websites'
    };
  }

  if (/503|unavailable|429|rate limit|quota|overloaded|resource_exhausted/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Nhà cung cấp AI đang quá tải hoặc chạm giới hạn quota',
      detail: raw,
      steps: [
        'Đợi 10–30 giây rồi thử lại, hoặc vào Cài đặt & Keys đổi sang model nhẹ hơn (vd: gemini-2.5-flash hoặc gemini-2.5-flash-lite).',
        'Nếu dùng nhiều, cân nhắc thêm API Key dự phòng hoặc chuyển AI Provider (OpenAI / DeepSeek / Anthropic).'
      ],
      actionLabel: 'Đổi Model AI',
      actionTarget: 'settings'
    };
  }

  if (/ai_api_key|api key.*ai|chưa cấu hình.*ai/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Chưa cấu hình AI API Key',
      detail: raw,
      steps: [
        'Vào Cài đặt & Keys → Mục 1 (AI Content & SEO Engine).',
        'Chọn AI Provider (Gemini / OpenAI / Anthropic / DeepSeek), dán API Key, bấm Tải danh sách Model và Lưu Settings.'
      ],
      actionLabel: 'Cấu hình AI Key',
      actionTarget: 'settings'
    };
  }

  if (/duplicate_slug/i.test(raw)) {
    return {
      severity: 'error',
      title: 'Trùng đường dẫn Slug trên website',
      detail: raw,
      steps: [
        'Mở Biên tập bài viết đang bị lỗi → sửa ô Slug thành một chuỗi duy nhất (không trùng bài khác trên cùng website).',
        'Bấm Lưu vào Database rồi xuất bản lại.'
      ]
    };
  }

  if (/lock_conflict|job_in_progress/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Website đang có tiến trình xuất bản khác chạy song song',
      detail: raw,
      steps: [
        'Chờ 15–60 giây để tiến trình hiện tại hoàn tất (khóa D1 tự giải phóng sau 60s).',
        'Sau đó vào tab Publish Queue → bấm "Retry Failed" để đẩy tiếp an toàn (không bị trùng bài).'
      ]
    };
  }

  if (/ssrf_blocked|chặn host nội bộ/i.test(raw)) {
    return {
      severity: 'error',
      title: 'URL bị chặn vì lý do bảo mật (SSRF)',
      detail: raw,
      steps: [
        'Không dùng link localhost, 127.0.0.1, mạng LAN (192.168.x.x / 10.x.x.x) làm URL ảnh hoặc URL nguồn.',
        'Thay bằng URL công khai bắt đầu bằng https:// rồi thử lại.'
      ]
    };
  }

  if (/image_invalid_binary|image_too_large|hotlink/i.test(raw)) {
    return {
      severity: 'error',
      title: 'Ảnh nguồn không hợp lệ hoặc vượt quá 8 MB',
      detail: raw,
      steps: [
        'Server nguồn có thể chặn tải trực tiếp (403/HTML) hoặc dung lượng ảnh quá 8 MB.',
        'Mở Biên tập bài viết → tab Ảnh để thay bằng ảnh khác hoặc dùng "Build Local & Xem thử" để tải ảnh về /media/ trước.'
      ]
    };
  }

  if (/cname|loadfreecertificate|cấp.*ssl|free ssl/i.test(raw) && severity !== 'success') {
    return {
      severity: 'warning',
      title: 'Chưa thể cấp chứng chỉ SSL miễn phí trên Bunny',
      detail: raw,
      steps: [
        'Đảm bảo bạn đã trỏ bản ghi DNS CNAME của Custom Domain về đúng hostname .b-cdn.net.',
        'Nếu dùng Cloudflare DNS, hãy tắt tạm proxy (đám mây xám) trong lúc cấp chứng chỉ, đợi 2–5 phút rồi bấm "Cấp SSL" lại.'
      ]
    };
  }

  if (/staticpress|chưa tìm thấy binary|thư mục static không tồn tại/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Thiếu StaticPress Engine hoặc Thư mục Static Local',
      detail: raw,
      steps: [
        'Nếu chạy dev mode: biên dịch Rust bằng lệnh `cd staticpress-engine && cargo build --release`.',
        'Nếu máy chưa có thư mục Static: vào tab Convert WP → Static → bấm "Kéo Static từ Bunny về Local" hoặc chọn chế độ ưu tiên Bunny CDN.'
      ],
      actionLabel: 'Mở Convert WP → Static',
      actionTarget: 'staticpress'
    };
  }

  if (/bước 1|tách nhanh|shell gốc|chưa hoàn thiện|thiếu.*template/i.test(raw) && severity !== 'success') {
    return {
      severity: 'warning',
      title: 'Template chưa đủ thành phần (Header / Footer / CSS)',
      detail: raw,
      steps: [
        'Trong Template Studio → tab Quy trình 3 Bước: bấm "Tách nhanh" ở Bước 1 (từ Bunny Storage hoặc Static Local).',
        'Sau đó chọn Preset ở Bước 2 để ghép phần còn thiếu rồi bấm "Xác nhận áp dụng Template".'
      ],
      actionLabel: 'Mở Template Studio',
      actionTarget: 'templates'
    };
  }

  if (/chưa có bài approved|tích chọn ít nhất 1 bài|hãy tích chọn/i.test(raw)) {
    return {
      severity: 'warning',
      title: 'Chưa có bài viết hợp lệ được chọn',
      detail: raw,
      steps: [
        'Tích vào ô vuông bên trái các bài viết bạn muốn xử lý trong bảng danh sách.',
        'Để xuất bản Web Live, bài viết cần chuyển sang trạng thái "Duyệt (Approved)" trước.'
      ]
    };
  }

  if (/http 404|không phải json|econnrefused|failed to fetch|networkerror/i.test(lower)) {
    return {
      severity: 'error',
      title: 'Không kết nối được tới máy chủ cục bộ hoặc Cloudflare Worker',
      detail: raw,
      steps: [
        'Kiểm tra server `local-cms` đang chạy và không bị treo; nếu vừa cập nhật code hãy khởi động lại app.',
        'Nếu lỗi xảy ra khi gọi Worker/D1 Sync, hãy chạy `cd publisher-worker && npx wrangler deploy`.'
      ]
    };
  }

  // Default structured diagnosis
  return {
    severity,
    title:
      severity === 'error'
        ? 'Đã xảy ra lỗi khi thực hiện thao tác'
        : severity === 'warning'
          ? 'Cảnh báo — Cần kiểm tra lại thông tin'
          : severity === 'success'
            ? 'Thao tác thành công'
            : 'Thông báo hệ thống',
    detail: raw,
    steps:
      severity === 'error'
        ? [
            'Kiểm tra lại thông số cấu hình trong Cài đặt & Keys hoặc thử tải lại dữ liệu.',
            'Nếu lỗi lặp lại, xem thêm chi tiết tại tab Lịch sử Publish hoặc docs/TROUBLESHOOTING.md.'
          ]
        : []
  };
}

interface SmartAlertProps {
  message: string;
  severity?: AlertSeverity;
  onDismiss?: () => void;
  onAction?: (target: AlertActionTarget) => void;
  compact?: boolean;
}

export function SmartAlert({ message, severity, onDismiss, onAction, compact = false }: SmartAlertProps) {
  if (!message?.trim()) return null;
  const info = diagnoseAlert(message, severity);

  const palette = {
    error: {
      box: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-100',
      icon: <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />,
      guideBox: 'border-rose-200/80 bg-white/80 text-rose-900 dark:border-rose-500/30 dark:bg-slate-900/70 dark:text-rose-200'
    },
    warning: {
      box: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-100',
      icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
      guideBox: 'border-amber-200/80 bg-white/80 text-amber-950 dark:border-amber-500/30 dark:bg-slate-900/70 dark:text-amber-200'
    },
    success: {
      box: 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-100',
      icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
      guideBox: ''
    },
    info: {
      box: 'border-indigo-200 bg-indigo-50 text-indigo-950 dark:border-indigo-500/40 dark:bg-indigo-950/50 dark:text-indigo-100',
      icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />,
      guideBox: ''
    }
  }[info.severity];

  return (
    <div className={`rounded-xl border ${compact ? 'px-3.5 py-2.5' : 'px-4 py-3'} text-xs shadow-xs ${palette.box}`}>
      <div className="flex items-start gap-2.5">
        {palette.icon}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="font-bold leading-snug">{info.title}</div>
          <div className="leading-relaxed opacity-90 break-words">{info.detail}</div>

          {info.steps.length > 0 && (
            <div className={`mt-2 rounded-lg border px-3 py-2 ${palette.guideBox}`}>
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold">
                <Lightbulb className="h-3.5 w-3.5 shrink-0" /> Hướng dẫn khắc phục:
              </div>
              <ol className="list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed">
                {info.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              {info.actionLabel && info.actionTarget && onAction && (
                <button
                  type="button"
                  onClick={() => onAction(info.actionTarget!)}
                  className="mt-2 inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  {info.actionLabel} <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Đóng thông báo"
            className="rounded p-0.5 opacity-60 transition hover:opacity-100"
            title="Đóng thông báo"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
