import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Crown, Download, ExternalLink, Mail, PenLine, Plus, RefreshCw, RotateCw, Save, Star, Trash2, UploadCloud, Users } from 'lucide-react';
import type { PublicSettings } from '../../../server/types.js';
import { api } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

export function SettingsView() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [newAuthorName, setNewAuthorName] = useState('');
  const [newAuthorRole, setNewAuthorRole] = useState('');
  const [secrets, setSecrets] = useState({
    aiApiKey: '',
    publisherHmacSecret: '',
    githubToken: '',
    bunnyAccountKey: ''
  });
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [inviteTokenOut, setInviteTokenOut] = useState('');
  const [inviteTokenIn, setInviteTokenIn] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor'>('editor');
  const [includeBunnyInToken, setIncludeBunnyInToken] = useState(true);
  const [includeAiInToken, setIncludeAiInToken] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);
  const [updateInfo, setUpdateInfo] = useState<Awaited<ReturnType<typeof api.checkAppUpdate>>['info'] | null>(null);
  const [updateJob, setUpdateJob] = useState<Awaited<ReturnType<typeof api.getAppUpdateStatus>>['job'] | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  async function load() {
    const res = await api.getSettings();
    setSettings(res.settings);
    setHasUnsavedChanges(false);
  }

  async function handleCheckUpdate(forceRefresh = false) {
    setCheckingUpdate(true);
    try {
      const res = await api.checkAppUpdate(forceRefresh);
      setUpdateInfo(res.info);
      setUpdateJob(res.job);
    } catch (err) {
      setStatus(`Lỗi kiểm tra cập nhật: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleApplyUpdate() {
    setUpdateJob({ state: 'updating', progress: 10, step: 'Đang bắt đầu cập nhật PostCMS Studio...', error: '', updatedAt: Date.now() });
    const poller = setInterval(async () => {
      try {
        const st = await api.getAppUpdateStatus();
        setUpdateJob(st.job);
      } catch {
        // ignore transient poll
      }
    }, 600);
    try {
      const res = await api.applyAppUpdate();
      setUpdateJob(res.job);
      if (res.job.state === 'ready_to_restart') {
        setStatus('Đã cập nhật phiên bản mới thành công! Hãy bấm "Khởi động lại App ngay" để áp dụng.');
      } else if (res.job.error) {
        setStatus(`Lỗi cập nhật: ${res.job.error}`);
      }
    } catch (err) {
      setStatus(`Lỗi cập nhật: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearInterval(poller);
    }
  }

  async function handleRestartApp() {
    try {
      const res = await api.restartApp();
      setStatus(res.message);
      if (res.mode === 'node') {
        setTimeout(() => {
          window.location.reload();
        }, 3000);
      }
    } catch (err) {
      setStatus(`Lỗi khởi động lại: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  useEffect(() => {
    void load();
    void handleCheckUpdate(false);
  }, []);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  if (!settings) return <div className="p-6 text-sm text-slate-500">Đang tải cấu hình...</div>;

  const isAdmin = settings.workspaceRole === 'admin';

  function updateSettings(patch: Partial<PublicSettings>) {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    setHasUnsavedChanges(true);
  }

  function updateSecrets(patch: Partial<typeof secrets>) {
    setSecrets((prev) => ({ ...prev, ...patch }));
    setHasUnsavedChanges(true);
  }

  async function handleSave() {
    if (!settings) return;
    setStatus('Đang lưu...');
    try {
      const res = await api.saveSettings({
        aiProvider: settings.aiProvider,
        aiModel: settings.aiModel,
        aiTemperature: settings.aiTemperature,
        defaultRewriteMode: settings.defaultRewriteMode,
        editorialStyle: settings.editorialStyle,
        defaultLanguage: settings.defaultLanguage,
        editorialPrompt: settings.editorialPrompt,
        seoPrompt: settings.seoPrompt,
        publisherWorkerUrl: settings.publisherWorkerUrl,
        cloudflareAccountId: settings.cloudflareAccountId,
        authors: settings.authors,
        ...secrets
      });
      setSettings(res.settings);
      setSecrets({ aiApiKey: '', publisherHmacSecret: '', githubToken: '', bunnyAccountKey: '' });
      setHasUnsavedChanges(false);
      setStatus('Đã lưu cấu hình an toàn vào SQLite cục bộ!');
    } catch (err) {
      setStatus(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleLoadModels() {
    if (!settings) return;
    setStatus(`Đang tải danh sách model từ ${settings.aiProvider}...`);
    try {
      const res = await api.loadModels(settings.aiProvider);
      setModels(res.models);
      setStatus(`Đã tải ${res.models.length} model khả dụng.`);
    } catch (err) {
      setStatus(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleCheckWorker() {
    setStatus('Đang kiểm tra kết nối Publisher Worker...');
    try {
      const res = await api.checkWorkerHealth();
      setStatus(`Kết nối Worker THÀNH CÔNG: ${JSON.stringify(res.health)}`);
    } catch (err) {
      setStatus(`Lỗi kết nối Worker: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Cài đặt hệ thống (Local SQLite)</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                settings.workspaceRole === 'admin'
                  ? 'bg-indigo-100 text-indigo-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {settings.workspaceRole === 'admin' ? <Crown className="h-3 w-3" /> : <PenLine className="h-3 w-3" />}
              {settings.workspaceRole === 'admin' ? 'Quản trị viên (Admin)' : 'Biên tập viên (Editor)'}
            </span>
          </div>
          <p className="text-xs text-slate-500">Toàn bộ API keys &amp; secrets được lưu cục bộ trong data/cms.db (gitignored).</p>
        </div>
        <button
          onClick={handleSave}
          className={`clay-btn px-5 py-2 text-xs ${hasUnsavedChanges ? 'clay-btn-primary' : 'clay-btn-soft'}`}
        >
          <Save className="h-4 w-4" /> {hasUnsavedChanges ? 'Lưu Settings (Có thay đổi *)' : 'Lưu Settings'}
        </button>
      </div>

      {hasUnsavedChanges && (
        <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-950 shadow-md">
          <span>Bạn có thay đổi cài đặt chưa được lưu. Hãy bấm Lưu trước khi chuyển sang tab khác!</span>
          <button
            type="button"
            onClick={handleSave}
            className="clay-btn clay-btn-primary px-4 py-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" /> Lưu ngay
          </button>
        </div>
      )}

      {!isAdmin && (
        <div className="rounded-2xl border-2 border-amber-200 bg-amber-50/70 px-4 py-3 text-xs font-semibold text-amber-950">
          Máy này đang chạy ở vai trò <strong>Biên tập viên (Editor)</strong>. Các mục khóa bảo mật (AI Key, Worker HMAC Secret, Bunny Account Key) và thao tác đẩy dữ liệu máy chính đã được ẩn để bảo vệ hạ tầng Workspace.
        </div>
      )}

      {status && <SmartAlert message={status} onDismiss={() => setStatus('')} />}

      {/* AI Provider (Admin Only) */}
      {isAdmin && (
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">1. AI Content & SEO Engine</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">AI Provider</label>
            <select
              value={settings.aiProvider}
              onChange={(e) => updateSettings({ aiProvider: e.target.value })}
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            >
              <option value="gemini">Gemini API</option>
              <option value="openai">OpenAI API</option>
              <option value="anthropic">Anthropic API</option>
              <option value="deepseek">DeepSeek API</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              AI API Key <span className="text-emerald-600">{settings.hasAiApiKey ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.aiApiKey}
              onChange={(e) => updateSecrets({ aiApiKey: e.target.value })}
              placeholder="Để trống để giữ nguyên key cũ"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">AI Model</label>
            <div className="mt-1 flex gap-2">
              <input
                value={settings.aiModel}
                onChange={(e) => updateSettings({ aiModel: e.target.value })}
                className="flex-1 rounded border px-2.5 py-1.5 text-sm font-mono"
              />
              <button
                onClick={handleLoadModels}
                className="flex items-center gap-1 rounded border bg-slate-100 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-200"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Load
              </button>
            </div>
            {models.length > 0 && (
              <select
                onChange={(e) => updateSettings({ aiModel: e.target.value })}
                value={settings.aiModel}
                className="mt-1.5 w-full rounded border bg-slate-50 px-2.5 py-1 text-xs"
              >
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Default Rewrite Mode</label>
            <select
              value={settings.defaultRewriteMode}
              onChange={(e) => updateSettings({ defaultRewriteMode: e.target.value as 'rewrite' | 'keep_source' })}
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            >
              <option value="rewrite">Có Rewrite (mặc định viết lại)</option>
              <option value="keep_source">Không Rewrite (giữ nguyên nguồn)</option>
            </select>
          </div>
        </div>
      </section>
      )}

      {/* Static Publisher Worker */}
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-800">2. Cloudflare Static Publisher Worker &amp; Đồng bộ Workspace</h2>
          {isAdmin && (
            <button
              onClick={handleCheckWorker}
              className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Activity className="h-3.5 w-3.5" /> Check Worker Connection
            </button>
          )}
        </div>
        {isAdmin && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">Static Publisher Worker URL</label>
            <input
              value={settings.publisherWorkerUrl}
              onChange={(e) => updateSettings({ publisherWorkerUrl: e.target.value })}
              placeholder="https://postcms-publisher-worker.xxx.workers.dev"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Publisher HMAC Secret{' '}
              <span className="text-emerald-600">{settings.hasPublisherHmacSecret ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.publisherHmacSecret}
              onChange={(e) => updateSecrets({ publisherHmacSecret: e.target.value })}
              placeholder="Khớp với PUBLISHER_HMAC_SECRET trên Worker"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
        )}

        {/* Realtime D1 Sync Controls & Workspace Invite Token */}
        <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-indigo-950">
                Đồng bộ Cloud D1 giữa nhiều máy / nhiều mạng (Windows ⇄ macOS)
              </div>
              <p className="text-[11px] text-indigo-800/80">
                Hàng đợi lưu bền vững trong SQLite (không mất thay đổi khi rớt mạng/tắt app). Máy mới tự ưu tiên hiển thị CSS &amp; ảnh từ Bunny CDN.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    setStatus('Đang tải toàn bộ cập nhật mới nhất từ Cloud D1...');
                    const res = await api.syncD1Now(true);
                    setStatus(`Đồng bộ Cloud D1 xong: đẩy ${res.pushed}, nhận ${res.applied} bản ghi.`);
                  } catch (e) {
                    setStatus(`Lỗi đồng bộ Cloud D1: ${e instanceof Error ? e.message : String(e)}`);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Đồng bộ Cloud D1 (Tải mới nhất)
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDlg({
                      title: 'Đẩy toàn bộ dữ liệu máy chính lên Cloud D1?',
                      description:
                        'Chỉ dùng thao tác này trên MÁY CHÍNH đang chứa dữ liệu gốc để đẩy toàn bộ Website, Bài viết và Template lên Cloud D1.',
                      confirmLabel: 'Đẩy lên D1 ngay',
                      tone: 'primary',
                      onConfirm: async () => {
                        try {
                          setStatus('Đang đẩy toàn bộ dữ liệu máy chính lên Cloud D1...');
                          const res = await api.pushAllToD1();
                          setStatus(`Đã đẩy toàn bộ ${res.pushed} bản ghi lên Cloud D1!`);
                        } catch (e) {
                          setStatus(`Lỗi đẩy Cloud D1: ${e instanceof Error ? e.message : String(e)}`);
                        }
                      }
                    });
                  }}
                  title="Chỉ chạy trên máy chính để đẩy dữ liệu gốc lên Cloud D1"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <UploadCloud className="h-3.5 w-3.5" /> Đẩy dữ liệu máy chính lên Cloud D1
                </button>
              )}
            </div>
          </div>

          {/* 1-Click Workspace Invite Token */}
          <div className="grid grid-cols-1 gap-3 border-t border-indigo-200/80 pt-3 md:grid-cols-2">
            <div className="space-y-2 rounded-lg border border-indigo-200/80 bg-white p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-slate-800">Mời thành viên mới (Tạo Mã kết nối 1-Click)</div>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'admin' | 'editor')}
                  className="rounded border bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                >
                  <option value="editor">Quyền Biên tập viên (Editor)</option>
                  <option value="admin">Quyền Quản trị (Admin)</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                {inviteRole === 'admin' && (
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeBunnyInToken}
                      onChange={(e) => setIncludeBunnyInToken(e.target.checked)}
                    />
                    Kèm Bunny Account Key
                  </label>
                )}
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAiInToken}
                    onChange={(e) => setIncludeAiInToken(e.target.checked)}
                  />
                  Kèm AI API Key
                </label>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={settings.workspaceRole !== 'admin'}
                  onClick={async () => {
                    try {
                      const res = await api.exportWorkspaceInviteToken({
                        role: inviteRole,
                        includeBunnyAccountKey: inviteRole === 'admin' && includeBunnyInToken,
                        includeAiKey: includeAiInToken
                      });
                      setInviteTokenOut(res.token);
                      await navigator.clipboard?.writeText(res.token).catch(() => {});
                      setStatus(
                        `Đã tạo & sao chép Mã mời Workspace (${res.role === 'editor' ? 'Biên tập viên' : 'Quản trị viên'})! Gửi mã này cho máy mới để tham gia trong 10 giây.`
                      );
                    } catch (e) {
                      setStatus(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
                    }
                  }}
                  className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  Tạo &amp; Copy Mã mời
                </button>
                {inviteTokenOut && (
                  <input
                    readOnly
                    value={inviteTokenOut}
                    onFocus={(e) => e.target.select()}
                    className="flex-1 rounded border bg-slate-50 px-2 py-1 font-mono text-[10px]"
                  />
                )}
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg border border-indigo-200/80 bg-white p-2.5">
              <div className="text-[11px] font-bold text-slate-800">Tham gia Workspace khác (Máy mới dán mã vào đây)</div>
              <div className="flex gap-1.5">
                <input
                  value={inviteTokenIn}
                  onChange={(e) => setInviteTokenIn(e.target.value)}
                  placeholder="Dán mã POSTCMS-WS1-..."
                  className="flex-1 rounded border px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!inviteTokenIn.trim()) return;
                    try {
                      setStatus('Đang kết nối & tải toàn bộ dữ liệu từ Cloud D1 (chế độ Pull-Only)...');
                      const res = await api.joinWorkspace(inviteTokenIn.trim());
                      setInviteTokenIn('');
                      await load();
                      setStatus(
                        `Đã tham gia Workspace! Nhận ${res.applied} bản ghi từ D1 (ưu tiên hiển thị dữ liệu từ Bunny CDN).`
                      );
                    } catch (e) {
                      setStatus(`Lỗi: ${e instanceof Error ? e.message : String(e)}`);
                    }
                  }}
                  className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  Tham gia ngay
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* GitHub & Bunny Account API Key (Admin Only) */}
      {isAdmin && (
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <h2 className="text-sm font-bold text-slate-800">3. Bunny Account API Key (Purge Cache CDN) &amp; GitHub Token</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-slate-600">
              Bunny Account API Key (dùng cho nút Purge Cache){' '}
              <span className="text-emerald-600">{settings.hasBunnyAccountKey ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.bunnyAccountKey}
              onChange={(e) => updateSecrets({ bunnyAccountKey: e.target.value })}
              placeholder="Lấy tại Bunny Dashboard -> Account Settings -> API"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Nếu để trống, nút Purge Cache sẽ tự gọi qua BUNNY_ACCOUNT_API_KEY trên Cloudflare Worker.
            </p>
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">
              GitHub Personal Access Token{' '}
              <span className="text-emerald-600">{settings.hasGithubToken ? '(đã lưu)' : '(chưa có)'}</span>
            </label>
            <input
              type="password"
              value={secrets.githubToken}
              onChange={(e) => updateSecrets({ githubToken: e.target.value })}
              placeholder="ghp_... (để trống nếu giữ nguyên)"
              className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
            />
          </div>
        </div>
      </section>
      )}

      {/* Author / Admin Management */}
      <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <Users className="h-4 w-4 text-indigo-600" /> 4. Quản lý Tác giả / Admin hiển thị trên bài viết
          </h2>
          <span className="text-[11px] text-slate-400">Hiển thị trong bài viết &amp; Schema Person (SEO E-E-A-T)</span>
        </div>

        <div className="space-y-1.5">
          {(settings.authors || []).map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
              <div>
                <span className="font-bold text-slate-900">{a.name}</span>
                {a.role && <span className="ml-2 text-slate-500">· {a.role}</span>}
                {a.isDefault && (
                  <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    Mặc định
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {!a.isDefault && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSettings({
                        authors: settings.authors.map((x) => ({ ...x, isDefault: x.id === a.id }))
                      })
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                  >
                    <Star className="h-3 w-3" /> Đặt mặc định
                  </button>
                )}
                {settings.authors.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Xóa tác giả ${a.name}`}
                    onClick={() => {
                      const next = settings.authors.filter((x) => x.id !== a.id);
                      if (!next.some((x) => x.isDefault) && next[0]) next[0].isDefault = true;
                      updateSettings({ authors: next });
                    }}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <input
            value={newAuthorName}
            onChange={(e) => setNewAuthorName(e.target.value)}
            placeholder="Tên tác giả (vd: Nguyễn Minh Anh)"
            className="flex-1 min-w-[180px] rounded border px-2.5 py-1.5 text-xs"
          />
          <input
            value={newAuthorRole}
            onChange={(e) => setNewAuthorRole(e.target.value)}
            placeholder="Chức danh (vd: Chuyên gia BĐS)"
            className="flex-1 min-w-[160px] rounded border px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => {
              const name = newAuthorName.trim();
              if (!name) return;
              updateSettings({
                authors: [
                  ...(settings.authors || []),
                  { id: `author-${Date.now()}`, name, role: newAuthorRole.trim(), isDefault: false }
                ]
              });
              setNewAuthorName('');
              setNewAuthorRole('');
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" /> Thêm tác giả
          </button>
        </div>
        <p className="text-[11px] text-slate-400">
          Sau khi thêm/đổi mặc định, bấm nút <strong>Lưu Settings</strong> ở góc trên bên phải để lưu vào SQLite.
        </p>
      </section>

      {/* In-App Self-Updater Card */}
      <section className="clay-card space-y-3.5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-extrabold text-[#2D1B12]">5. Cập nhật ứng dụng trực tiếp (In-App Update)</h2>
              {updateInfo && (
                <span className="clay-pill border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-orange-800">
                  v{updateInfo.currentVersion}
                  {updateInfo.currentCommit ? ` · #${updateInfo.currentCommit}` : ''}
                </span>
              )}
              {updateInfo && (
                <span
                  className={`clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-extrabold ${
                    updateInfo.updateAvailable
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {updateInfo.updateAvailable ? (
                    <>Có bản cập nhật mới!</>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3" /> Đang ở bản mới nhất
                    </>
                  )}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-medium text-[#8A6450]">
              {updateInfo?.mode === 'git'
                ? 'Chế độ Git Source: tự động tải commit mới từ GitHub (git pull --ff-only), build lại giao diện & server, sau đó khởi động lại ngay trong app.'
                : 'Chế độ Desktop App: kiểm tra GitHub Releases và tải bộ cài đặt (.exe / .dmg) mới nhất trực tiếp trong ứng dụng.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkingUpdate || updateJob?.state === 'updating'}
              onClick={() => void handleCheckUpdate(true)}
              className="clay-btn clay-btn-soft px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} /> Kiểm tra cập nhật
            </button>
            {isAdmin && updateInfo?.updateAvailable && updateJob?.state !== 'ready_to_restart' && (
              <button
                type="button"
                disabled={updateJob?.state === 'updating'}
                onClick={() => void handleApplyUpdate()}
                className="clay-btn clay-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {updateJob?.state === 'updating' ? 'Đang cập nhật...' : 'Cập nhật trực tiếp ngay'}
              </button>
            )}
            {isAdmin && updateJob?.state === 'ready_to_restart' && (
              <button
                type="button"
                onClick={() => void handleRestartApp()}
                className="clay-btn clay-btn-mint px-4 py-1.5 text-xs"
              >
                <RotateCw className="h-3.5 w-3.5" /> Khởi động lại App ngay
              </button>
            )}
            {updateInfo?.releaseUrl && (
              <a
                href={updateInfo.releaseUrl}
                target="_blank"
                rel="noreferrer"
                className="clay-btn clay-btn-soft px-3 py-1.5 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Releases
              </a>
            )}
          </div>
        </div>

        {/* Live Update Progress Bar */}
        {updateJob && (updateJob.state === 'updating' || updateJob.state === 'ready_to_restart' || updateJob.state === 'error') && (
          <div
            className={`rounded-2xl border-2 p-3.5 text-xs ${
              updateJob.state === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : updateJob.state === 'ready_to_restart'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-orange-200 bg-orange-50/70 text-[#2D1B12]'
            }`}
          >
            <div className="flex items-center justify-between font-bold">
              <span>{updateJob.step}</span>
              {updateJob.state !== 'error' && <span>{updateJob.progress}%</span>}
            </div>
            {updateJob.state === 'updating' && (
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-orange-200/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-orange-400 to-orange-600 transition-all duration-300"
                  style={{ width: `${updateJob.progress}%` }}
                />
              </div>
            )}
            {updateJob.error && <p className="mt-1 font-mono text-[11px] text-rose-700">{updateJob.error}</p>}
          </div>
        )}

        {/* Changelog preview when updates are available */}
        {updateInfo?.updateAvailable && updateInfo.changelog.length > 0 && (
          <div className="rounded-2xl border-2 border-orange-100 bg-orange-50/40 p-3.5 text-xs dark:border-[#3A2D28] dark:bg-[#211916]">
            <div className="mb-1.5 font-extrabold text-[#2D1B12]">
              Thay đổi mới ({updateInfo.commitsBehind > 0 ? `${updateInfo.commitsBehind} commits mới` : `v${updateInfo.latestVersion}`}):
            </div>
            <ul className="space-y-1 font-mono text-[11px] text-[#5C3D2E]">
              {updateInfo.changelog.map((line, i) => (
                <li key={i} className="truncate">• {line}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* About & Author */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img src="/brand/favicon.svg" alt="PostCMS Studio" className="h-11 w-11 rounded-xl shadow-xs" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">PostCMS Studio</h2>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 font-mono text-[10px] font-extrabold text-orange-800">
                  v{updateInfo?.currentVersion || '1.2.1'}
                  {updateInfo?.currentCommit ? ` · #${updateInfo.currentCommit}` : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Phát triển bởi <strong className="text-slate-800">TonyTaii</strong> · AI Newsroom, StaticPress &amp; Bunny CDN Platform
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href="mailto:nttai.v@gmail.com"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
            >
              <Mail className="h-3.5 w-3.5" /> nttai.v@gmail.com
            </a>
            <a
              href="https://github.com/TonyTaii"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
            >
              GitHub: @TonyTaii
            </a>
            <a
              href="https://github.com/TonyTaii/PostCMS"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700"
            >
              Repo: TonyTaii/PostCMS
            </a>
          </div>
        </div>
      </section>
      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />
    </div>
  );
}
