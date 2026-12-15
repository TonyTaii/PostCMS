import { useState } from 'react';
import { CheckCircle2, Cloud, KeyRound, Loader2, Rocket, Users, X } from 'lucide-react';
import { api } from '../api.js';

interface Props {
  open: boolean;
  onClose: () => void;
  onJoined: () => Promise<void>;
  onGoToSettings: () => void;
  onGoToWebsites: () => void;
  onGoToStaticPress: () => void;
}

export function OnboardingWizard({
  open,
  onClose,
  onJoined,
  onGoToSettings,
  onGoToWebsites,
  onGoToStaticPress
}: Props) {
  const [mode, setMode] = useState<'choose' | 'join' | 'admin'>('choose');
  const [inviteToken, setInviteToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!open) return null;

  async function handleJoin() {
    if (!inviteToken.trim()) {
      setError('Hãy dán Mã mời Workspace (bắt đầu bằng POSTCMS-WS1-...).');
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await api.joinWorkspace(inviteToken.trim());
      setSuccessMsg(
        `Kết nối thành công! Đã tải ${res.applied} bản ghi từ Cloud D1. Máy này sẽ tự động ưu tiên ảnh & giao diện từ Bunny CDN.`
      );
      await onJoined();
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b bg-slate-900 px-6 py-4 text-white">
          <div className="flex items-center gap-4">
            <img src="/brand/logo-stacked.svg" alt="PostCMS Studio" className="h-14 w-auto rounded-lg bg-white/95 p-1.5 shadow-sm" />
            <div>
              <h2 className="text-base font-bold">Chào mừng đến với PostCMS Studio</h2>
              <p className="text-xs text-slate-300">
                Chọn cách bắt đầu phù hợp — hỗ trợ đồng bộ Cloud D1 &amp; ưu tiên dữ liệu trực tiếp từ Bunny CDN.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hướng dẫn khởi tạo"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Đóng hướng dẫn"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {mode === 'choose' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <button
                type="button"
                onClick={() => setMode('join')}
                className="flex flex-col items-start rounded-xl border-2 border-indigo-200 bg-indigo-50/50 p-4 text-left transition hover:border-indigo-500 hover:bg-indigo-50"
              >
                <div className="rounded-lg bg-indigo-600 p-2 text-white">
                  <Users className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-bold text-slate-900">1. Tham gia nhóm</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Dán <strong>Mã mời Workspace</strong> từ máy chính để tải toàn bộ Website, Bài viết, Template từ Cloud D1 và xem trực tiếp bằng Bunny CDN (không cần tải thư mục Static).
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('admin')}
                className="flex flex-col items-start rounded-xl border-2 border-emerald-200 bg-emerald-50/50 p-4 text-left transition hover:border-emerald-500 hover:bg-emerald-50"
              >
                <div className="rounded-lg bg-emerald-600 p-2 text-white">
                  <Cloud className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-bold text-slate-900">2. Thiết lập Cloud mới</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Dành cho quản trị viên triển khai Cloudflare Publisher Worker + D1 mới để đồng bộ nhiều máy và xuất bản Bunny CDN.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToStaticPress();
                }}
                className="flex flex-col items-start rounded-xl border-2 border-slate-200 bg-slate-50/70 p-4 text-left transition hover:border-slate-400 hover:bg-slate-100/70"
              >
                <div className="rounded-lg bg-slate-800 p-2 text-white">
                  <Rocket className="h-5 w-5" />
                </div>
                <div className="mt-3 text-sm font-bold text-slate-900">3. Bắt đầu Local ngay</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Convert website WordPress sang Static hoặc tạo website mới trên máy này trước, cấu hình đồng bộ Cloud sau.
                </p>
              </button>
            </div>
          )}

          {mode === 'join' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-indigo-950">
                <div className="flex items-center gap-1.5 font-bold">
                  <KeyRound className="h-4 w-4 text-indigo-600" />
                  Tham gia Workspace có sẵn (An toàn — Chỉ tải về, không ghi đè dữ liệu nhóm)
                </div>
                <p className="mt-1 text-indigo-800/90">
                  Trên máy chính, vào <strong>Cài đặt &amp; Keys → Mục 2 → Tạo Mã mời Workspace</strong> rồi gửi mã cho máy này. Dán mã vào ô dưới:
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">Mã mời Workspace (`POSTCMS-WS1-...`)</label>
                <textarea
                  rows={3}
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="POSTCMS-WS1-eyJ2IjoiMSIs..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}
              {successMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" /> {successMsg}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode('choose');
                    setError('');
                  }}
                  className="rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  ← Quay lại
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleJoin()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                  {busy ? 'Đang kết nối & tải dữ liệu...' : 'Tham gia & Tải dữ liệu ngay'}
                </button>
              </div>
            </div>
          )}

          {mode === 'admin' && (
            <div className="space-y-4 text-xs text-slate-700">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2">
                <div className="font-bold text-emerald-950">Quy trình 3 bước triển khai hạ tầng Cloud (chỉ làm 1 lần):</div>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li>
                    Deploy <code>publisher-worker/</code> lên Cloudflare Workers + tạo Cloudflare D1 (<code>npx wrangler d1 create postcms-publisher-db</code> → dán <code>database_id</code> vào <code>wrangler.toml</code> → chạy migration &amp; <code>npx wrangler deploy</code>).
                  </li>
                  <li>
                    Mở <strong>Cài đặt &amp; Keys</strong> → dán <strong>Publisher Worker URL</strong>, <strong>HMAC Secret</strong>, <strong>AI API Key</strong> và <strong>Bunny Account API Key</strong> → bấm <strong>Lưu Settings</strong>.
                  </li>
                  <li>
                    Tạo Website mới (hoặc Convert WordPress → Static), bấm <strong>Khởi tạo Bunny (1-Click)</strong> rồi xuất <strong>Mã mời Workspace</strong> gửi cho các máy khác trong team.
                  </li>
                </ol>
              </div>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setMode('choose')}
                  className="rounded-lg border px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  ← Quay lại
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToWebsites();
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Tạo Website trước
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToSettings();
                    }}
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Mở Cài đặt &amp; Keys →
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
