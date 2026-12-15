import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FolderOutput,
  Globe,
  LayoutTemplate,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Square,
  Terminal,
  Zap
} from 'lucide-react';
import { api, type WebsiteWithStats } from '../api.js';

interface Props {
  websites: WebsiteWithStats[];
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onRefreshWebsites: () => Promise<void>;
  onGoToTemplates: () => void;
  onGoToMigration: () => void;
}

type SpJob = Awaited<ReturnType<typeof api.getStaticPressJob>>['job'];

export function StaticPressView({
  websites,
  onNotify,
  onRefreshWebsites,
  onGoToTemplates,
  onGoToMigration
}: Props) {
  const [engineReady, setEngineReady] = useState<boolean | null>(null);
  const [binaryPath, setBinaryPath] = useState('');
  const [defaultDistRoot, setDefaultDistRoot] = useState('');

  const [websiteId, setWebsiteId] = useState(websites[0]?.website_id || '');
  const initializedSiteRef = useRef(websites.length > 0);
  const [newSiteId, setNewSiteId] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteZone, setNewSiteZone] = useState('');
  const [newSiteRegion, setNewSiteRegion] = useState('sg');

  const [siteUrl, setSiteUrl] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [workers, setWorkers] = useState(4);
  const [bunnyWorkers, setBunnyWorkers] = useState(6);
  const [bunnyAccessKey, setBunnyAccessKey] = useState('');

  const [discoveredUrls, setDiscoveredUrls] = useState<string[]>([]);
  const [onlyUrl, setOnlyUrl] = useState('');
  const [discovering, setDiscovering] = useState(false);

  const [postcmsSync, setPostcmsSync] = useState(true);
  const [incremental, setIncremental] = useState(true);
  const [autoLinkTemplate, setAutoLinkTemplate] = useState(true);
  const [autoUpdateRoute, setAutoUpdateRoute] = useState(true);
  const [autoExtractTemplate, setAutoExtractTemplate] = useState(true);

  const [activeJob, setActiveJob] = useState<SpJob | null>(null);
  const [recentJobs, setRecentJobs] = useState<SpJob[]>([]);
  const [previewInfo, setPreviewInfo] = useState<{ running: boolean; url: string; folder: string; port: number }>({
    running: false,
    url: '',
    folder: '',
    port: 0
  });
  const [startingPreview, setStartingPreview] = useState(false);
  const [outputDirTouched, setOutputDirTouched] = useState(false);
  const [urlFilter, setUrlFilter] = useState('');
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  // Only auto-select the first website once on initial load so user can freely choose "" or "__NEW__"
  useEffect(() => {
    if (!initializedSiteRef.current && websites.length > 0) {
      initializedSiteRef.current = true;
      setWebsiteId(websites[0].website_id);
    }
  }, [websites]);

  useEffect(() => {
    void loadStatus();
  }, []);

  // Auto-suggest newSiteId / newSiteName from WP URL when "__NEW__" is selected
  useEffect(() => {
    if (!siteUrl.trim()) return;
    try {
      const host = new URL(siteUrl.trim()).hostname.replace(/^www\./i, '');
      const slug = host.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
      if (websiteId === '__NEW__' && slug) {
        setNewSiteId((prev) => prev || slug);
        setNewSiteName((prev) => prev || host);
        setNewSiteZone((prev) => prev || slug);
      }
    } catch {
      // ignore invalid partial URL while typing
    }
  }, [siteUrl, websiteId]);

  useEffect(() => {
    if (!defaultDistRoot || outputDirTouched) return;
    const sep = defaultDistRoot.includes('\\') ? '\\' : '/';
    let folderName = '';
    if (websiteId === '__NEW__') {
      folderName = newSiteId.trim().replace(/[^a-zA-Z0-9._-]+/g, '-');
    } else if (websiteId) {
      folderName = websiteId.replace(/[^a-zA-Z0-9._-]+/g, '-');
    } else if (siteUrl.trim()) {
      try {
        folderName = new URL(siteUrl.trim()).hostname.replace(/^www\./i, '').replace(/[^a-zA-Z0-9._-]+/g, '-');
      } catch {
        folderName = 'static-site';
      }
    }
    if (folderName) {
      setOutputDir(`${defaultDistRoot}${sep}${folderName}`);
    }
  }, [websiteId, newSiteId, siteUrl, defaultDistRoot, outputDirTouched]);

  // Poll active running job every 1s
  useEffect(() => {
    if (!activeJob || activeJob.status !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const res = await api.getStaticPressJob(activeJob.jobId);
        setActiveJob(res.job);
        if (res.job.status !== 'running') {
          void loadStatus();
          if (res.job.status === 'completed') {
            onNotify('success', res.job.summary || 'StaticPress hoàn tất!');
            void onRefreshWebsites();
          } else if (res.job.status === 'failed') {
            onNotify('error', res.job.summary || 'StaticPress gặp lỗi.');
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeJob, onNotify, onRefreshWebsites]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [activeJob?.logs.length]);

  async function loadStatus() {
    try {
      const res = await api.getStaticPressStatus();
      setEngineReady(res.available);
      setBinaryPath(res.binaryPath);
      setDefaultDistRoot(res.defaultDistRoot);
      if (res.preview) setPreviewInfo(res.preview);
      setRecentJobs(res.jobs);
      if (!activeJob && res.jobs.length > 0) {
        const running = res.jobs.find((j) => j.status === 'running') || res.jobs[0];
        setActiveJob(running);
      }
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDiscover() {
    if (!siteUrl.trim()) {
      onNotify('error', 'Hãy nhập URL WordPress nguồn trước khi quét.');
      return;
    }
    setDiscovering(true);
    try {
      const res = await api.discoverStaticPressUrls(siteUrl.trim());
      setDiscoveredUrls(res.urls);
      setOnlyUrl('');
      onNotify('success', `Đã quét thấy ${res.urls.length} URL từ robots.txt & sitemap.`);
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    } finally {
      setDiscovering(false);
    }
  }

  async function handleStartExport() {
    if (!siteUrl.trim()) {
      onNotify('error', 'Nhập URL WordPress bắt đầu bằng https://');
      return;
    }
    const isCreatingNew = websiteId === '__NEW__';
    if (isCreatingNew && !newSiteId.trim()) {
      onNotify('error', 'Hãy nhập Website ID cho website mới (ví dụ: elysian-static).');
      return;
    }
    try {
      const res = await api.startStaticPressExport({
        websiteId: isCreatingNew ? '' : websiteId,
        createNewWebsite: isCreatingNew
          ? {
              websiteId: newSiteId.trim(),
              websiteName: newSiteName.trim() || newSiteId.trim(),
              domain: siteUrl.trim(),
              bunnyStorageZone: newSiteZone.trim() || newSiteId.trim(),
              bunnyRegion: newSiteRegion
            }
          : undefined,
        siteUrl: siteUrl.trim(),
        outputDir: outputDir.trim() || undefined,
        workers,
        incremental,
        postcmsSync,
        onlyUrl: onlyUrl || undefined,
        autoLinkTemplate,
        autoUpdateRoute,
        autoExtractTemplate
      });
      if (isCreatingNew && res.job.websiteId) {
        await onRefreshWebsites();
        setWebsiteId(res.job.websiteId);
      }
      const full = await api.getStaticPressJob(res.job.jobId);
      setActiveJob(full.job);
      onNotify(
        'info',
        isCreatingNew
          ? `Đã tạo website "${res.job.websiteId}" và khởi chạy StaticPress Engine...`
          : 'Đã khởi chạy StaticPress Engine — đang chuyển đổi trang WordPress sang Static...'
      );
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  async function handleStartBunnyUpload() {
    if (!websiteId || websiteId === '__NEW__') {
      onNotify('error', 'Hãy chọn một Website đã có trong PostCMS để lấy cấu hình Bunny Storage.');
      return;
    }
    try {
      const res = await api.startStaticPressBunnyUpload({
        websiteId,
        folderPath: outputDir.trim() || undefined,
        workers: bunnyWorkers,
        bunnyAccessKey: bunnyAccessKey.trim() || undefined
      });
      const full = await api.getStaticPressJob(res.job.jobId);
      setActiveJob(full.job);
      onNotify('info', 'Đang upload toàn bộ thư mục Static lên Bunny Storage...');
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  async function handleStartBunnyDownload() {
    if (!websiteId || websiteId === '__NEW__') {
      onNotify('error', 'Hãy chọn một Website đã có trong PostCMS để kéo Static từ Bunny về máy này.');
      return;
    }
    try {
      const res = await api.startStaticPressBunnyDownload({
        websiteId,
        folderPath: outputDir.trim() || undefined,
        workers: Math.max(bunnyWorkers, 8),
        bunnyAccessKey: bunnyAccessKey.trim() || undefined
      });
      const full = await api.getStaticPressJob(res.job.jobId);
      setActiveJob(full.job);
      if (res.job.outputDir) setOutputDir(res.job.outputDir);
      onNotify('info', 'Đang kéo toàn bộ thư mục Static từ Bunny Storage về máy Local...');
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  async function handleStartPreview(targetFolder?: string) {
    const folder = (targetFolder || outputDir || activeJob?.outputDir || '').trim();
    if (!folder) {
      onNotify('error', 'Chưa có thư mục Static Local để mở Live Server.');
      return;
    }
    setStartingPreview(true);
    try {
      const res = await api.startStaticPreview(folder);
      setPreviewInfo(res.preview);
      onNotify('success', `Live Server đang chạy tại ${res.preview.url}`);
      window.open(res.preview.url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    } finally {
      setStartingPreview(false);
    }
  }

  async function handleStopPreview() {
    try {
      const res = await api.stopStaticPreview();
      setPreviewInfo(res.preview);
      onNotify('info', 'Đã tắt Live Server xem thử.');
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  async function handleCancel() {
    if (!activeJob) return;
    try {
      await api.cancelStaticPressJob(activeJob.jobId);
      const full = await api.getStaticPressJob(activeJob.jobId);
      setActiveJob(full.job);
      onNotify('info', 'Đã dừng tiến trình StaticPress.');
    } catch (e) {
      onNotify('error', e instanceof Error ? e.message : String(e));
    }
  }

  const selectedSite = websites.find((w) => w.website_id === websiteId);
  const isRunning = activeJob?.status === 'running';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-500" />
            StaticPress Engine — Convert WordPress → Static
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Chuyển trọn bộ website WordPress sang Static chuẩn SEO + PostCMS và đẩy thẳng `/wp-content/` lên Bunny Storage ngay trong PostCMS.
          </p>
        </div>
        <button
          onClick={() => void loadStatus()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Kiểm tra Engine
        </button>
      </div>

      {/* 3-Step Clear Roadmap: StaticPress -> Template Studio -> Migration */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3 text-xs">
        <div className="clay-card-peach flex items-center gap-3 px-4 py-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-600 font-display text-sm font-extrabold text-white">1</span>
          <div className="min-w-0">
            <div className="font-extrabold text-[#2D1B12]">Convert WP → Static (Đang ở đây)</div>
            <div className="truncate text-[11px] font-medium text-[#5C3D2E]">Tải toàn bộ HTML/CSS/Ảnh &amp; đẩy lên Bunny</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToTemplates}
          className="clay-card flex items-center gap-3 px-4 py-3 text-left transition hover:-translate-y-0.5 hover:border-orange-400"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-500 font-display text-sm font-extrabold text-white">2</span>
          <div className="min-w-0">
            <div className="font-extrabold text-[#2D1B12]">Tách Template (Template Studio) →</div>
            <div className="truncate text-[11px] font-medium text-[#8A6450]">Lấy Header/Footer/CSS gốc để đăng bài mới</div>
          </div>
        </button>
        <button
          type="button"
          onClick={onGoToMigration}
          className="clay-card flex items-center gap-3 px-4 py-3 text-left transition hover:-translate-y-0.5 hover:border-orange-400"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 font-display text-sm font-extrabold text-white">3</span>
          <div className="min-w-0">
            <div className="font-extrabold text-[#2D1B12]">Adopt bài cũ (Migration) →</div>
            <div className="truncate text-[11px] font-medium text-[#8A6450]">Nhập danh sách bài WP cũ vào PostCMS để quản lý</div>
          </div>
        </button>
      </div>

      {/* Engine status banner */}
      <div
        className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
          engineReady
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-amber-50 border-amber-200 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {engineReady ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <Loader2 className="w-4 h-4 text-amber-600 animate-spin shrink-0" />
          )}
          <span className="font-medium truncate">
            {engineReady
              ? `StaticPress Rust Engine sẵn sàng: ${binaryPath}`
              : 'Chưa thấy file biên dịch StaticPress.exe trong staticpress-engine/target/release/. Hãy chạy `cargo build --release`.'}
          </span>
        </div>
        <span className="text-xs px-2 py-0.5 rounded-full bg-white/80 font-mono shrink-0">
          Rust + Chrome CDP
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Convert + Bunny Upload Controls */}
        <div className="lg:col-span-6 space-y-5">
          {/* Card 1: Convert WP -> Static */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-blue-600" />
              1. Convert Website WordPress sang Static Local
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Website đích trong PostCMS</label>
                <select
                  value={websiteId}
                  onChange={(e) => setWebsiteId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">-- Không gắn website đích --</option>
                  <option value="__NEW__">+ Website mới (tự động tạo trong CMS)</option>
                  {websites.map((w) => (
                    <option key={w.website_id} value={w.website_id}>
                      {w.website_name || w.website_id} ({w.website_id})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Số luồng Workers (Chrome tabs)</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={workers}
                  onChange={(e) => setWorkers(Number(e.target.value) || 4)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {websiteId === '__NEW__' && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5">
                <div className="text-xs font-semibold text-indigo-900">
                  Thông tin Website mới (sẽ tự động tạo trong PostCMS khi bấm Convert)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Website ID *</label>
                    <input
                      type="text"
                      value={newSiteId}
                      onChange={(e) => setNewSiteId(e.target.value)}
                      placeholder="vd: elysian-static"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Tên hiển thị</label>
                    <input
                      type="text"
                      value={newSiteName}
                      onChange={(e) => setNewSiteName(e.target.value)}
                      placeholder="vd: Elysian Gamuda"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Bunny Storage Zone</label>
                    <input
                      type="text"
                      value={newSiteZone}
                      onChange={(e) => setNewSiteZone(e.target.value)}
                      placeholder="Mặc định lấy theo Website ID"
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Bunny Region</label>
                    <select
                      value={newSiteRegion}
                      onChange={(e) => setNewSiteRegion(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="sg">Singapore (sg)</option>
                      <option value="de">Frankfurt (de)</option>
                      <option value="ny">New York (ny)</option>
                      <option value="la">Los Angeles (la)</option>
                      <option value="syd">Sydney (syd)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">URL Website WordPress nguồn</label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={siteUrl}
                  onChange={(e) => setSiteUrl(e.target.value)}
                  placeholder="https://ten-web-wp-cua-ban.com"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  onClick={() => void handleDiscover()}
                  disabled={discovering || isRunning || !engineReady}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  {discovering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  Quét Sitemap
                </button>
              </div>
            </div>

            {discoveredUrls.length > 0 && (() => {
              const q = urlFilter.trim().toLowerCase();
              const filteredUrls = q ? discoveredUrls.filter((u) => u.toLowerCase().includes(q)) : discoveredUrls;
              return (
                <div className="space-y-2 rounded-2xl border-2 border-orange-200 bg-orange-50/40 p-3 dark:border-[#3A2D28] dark:bg-[#211916]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-[#2D1B12]">
                      Phạm vi Convert ({filteredUrls.length}/{discoveredUrls.length} URL)
                    </label>
                    <input
                      type="text"
                      value={urlFilter}
                      onChange={(e) => setUrlFilter(e.target.value)}
                      placeholder="Lọc nhanh URL theo từ khóa..."
                      className="w-52 rounded-xl border border-orange-200 bg-white px-2.5 py-1 text-xs"
                    />
                  </div>
                  <select
                    value={onlyUrl}
                    onChange={(e) => setOnlyUrl(e.target.value)}
                    className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">Tất cả trang (Full site — {discoveredUrls.length} URL)</option>
                    {filteredUrls.slice(0, 300).map((u) => (
                      <option key={u} value={u}>
                        Chỉ trang: {u}
                      </option>
                    ))}
                  </select>
                  {filteredUrls.length > 300 && (
                    <p className="text-[11px] text-[#8A6450]">
                      Đang hiển thị 300/{filteredUrls.length} URL khớp — hãy gõ thêm từ khóa để thu hẹp.
                    </p>
                  )}
                </div>
              );
            })()}

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="flex items-center gap-1 text-xs font-bold text-[#5C3D2E]">
                  <FolderOutput className="w-3.5 h-3.5 text-orange-500" />
                  Thư mục lưu Static Local
                </label>
                {outputDirTouched && (
                  <button
                    type="button"
                    onClick={() => setOutputDirTouched(false)}
                    className="text-[11px] font-bold text-orange-600 hover:underline"
                  >
                    Khôi phục đường dẫn tự động
                  </button>
                )}
              </div>
              <input
                type="text"
                value={outputDir}
                onChange={(e) => {
                  setOutputDir(e.target.value);
                  setOutputDirTouched(Boolean(e.target.value.trim()));
                }}
                placeholder="d:\PostCMS\local-cms\dist-sites\ten-site"
                className="w-full rounded-xl border border-orange-200 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-slate-100 text-xs text-slate-700">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={postcmsSync}
                  onChange={(e) => setPostcmsSync(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  <strong>Đồng bộ chuẩn PostCMS</strong> — xuất URL gốc <code>/wp-content/...</code>, dọn Swiper đóng băng, gắn <code>data-postcms-*</code> & tạo <code>staticpress.manifest.json</code>.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoLinkTemplate}
                  onChange={(e) => setAutoLinkTemplate(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  Tự gắn <strong>Thư mục Static Local</strong> vào Website sau khi Convert xong.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoUpdateRoute}
                  onChange={(e) => setAutoUpdateRoute(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  Tự cập nhật <strong>Route Pattern</strong> (vd <code>/&#123;slug&#125;</code> hoặc <code>/tin-tuc/&#123;slug&#125;</code>) theo manifest để giữ top SEO.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoExtractTemplate}
                  onChange={(e) => setAutoExtractTemplate(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  Tự động chạy <strong>Trích Template Studio</strong> ngay khi Convert hoàn tất.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={incremental}
                  onChange={(e) => setIncremental(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  <strong>Incremental</strong> — bỏ qua trang/ảnh không đổi khi Convert lại.
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                onClick={() => void handleStartExport()}
                disabled={isRunning || !engineReady}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold shadow-xs hover:bg-indigo-700 disabled:opacity-50"
              >
                {isRunning && activeJob?.type === 'export' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                Bắt đầu Convert WP → Static
              </button>
              <button
                onClick={() => void handleStartPreview()}
                disabled={startingPreview || !outputDir.trim()}
                title="Khởi chạy Live Server cục bộ (http://127.0.0.1:4173) để xem thử thư mục Static trước khi đẩy lên Bunny"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 text-sm font-semibold hover:bg-indigo-100 disabled:opacity-50"
              >
                {startingPreview ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExternalLink className="w-4 h-4" />}
                Kiểm tra Static (Live Server)
              </button>
              {isRunning && (
                <button
                  onClick={() => void handleCancel()}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700"
                >
                  <Square className="w-3.5 h-3.5" />
                  Dừng
                </button>
              )}
            </div>

            {previewInfo.running && (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sky-900">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    Live Server đang chạy:
                  </span>{' '}
                  <a
                    href={previewInfo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono font-semibold text-blue-700 underline hover:text-blue-900"
                  >
                    {previewInfo.url}
                  </a>
                  <div className="text-[11px] text-sky-700 truncate mt-0.5">{previewInfo.folder}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={previewInfo.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700"
                  >
                    <ExternalLink className="w-3 h-3" /> Mở tab mới
                  </a>
                  <button
                    onClick={() => void handleStopPreview()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 bg-white text-rose-700 font-semibold hover:bg-rose-50"
                  >
                    <Square className="w-3 h-3" /> Tắt
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Upload full static folder to Bunny */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <CloudUpload className="w-4 h-4 text-emerald-600" />
                2. Đồng bộ 2 chiều Static Local ⇄ Bunny Storage
              </div>
              {selectedSite?.bunny_storage_zone && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-mono">
                  {selectedSite.bunny_region || 'sg'} / {selectedSite.bunny_storage_zone}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Dùng <strong>Bunny Storage Zone</strong> làm kho lưu trữ dùng chung (Windows &amp; macOS): <strong>Upload (Full)</strong> sau khi Convert, hoặc <strong>Kéo về Local</strong> trên máy khác (tự bỏ qua file không đổi qua SHA-256).
            </p>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Bunny Storage AccessKey / Password (để trống sẽ tự lấy theo Website hoặc tự tra bằng Bunny Account Key)
              </label>
              <input
                type="password"
                value={bunnyAccessKey}
                onChange={(e) => setBunnyAccessKey(e.target.value)}
                placeholder="Dán Password của Storage Zone này (không bắt buộc nếu đã có Account Key)..."
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-24">
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Workers</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={bunnyWorkers}
                  onChange={(e) => setBunnyWorkers(Number(e.target.value) || 6)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
              <button
                onClick={() => void handleStartBunnyUpload()}
                disabled={isRunning || !engineReady || !websiteId || websiteId === '__NEW__'}
                title="Đẩy 100% toàn bộ thư mục Static Local (gồm /wp-content/, trang tĩnh gốc, /category/, /media/ và bài viết) lên Bunny Storage — dùng cho lần đầu khởi tạo site"
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50"
              >
                {isRunning && activeJob?.type === 'bunny_upload' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CloudUpload className="w-4 h-4" />
                )}
                Upload lên Bunny (Full)
              </button>
              <button
                onClick={() => void handleStartBunnyDownload()}
                disabled={isRunning || !engineReady || !websiteId || websiteId === '__NEW__'}
                title="Kéo toàn bộ thư mục Static từ Bunny Storage về máy Local này (Windows/macOS) để xem thử, sửa Template hoặc viết bài — tự động bỏ qua file đã trùng SHA-256"
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold shadow-xs hover:bg-indigo-700 disabled:opacity-50"
              >
                {isRunning && activeJob?.type === 'bunny_download' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CloudDownload className="w-4 h-4" />
                )}
                Kéo Static từ Bunny về Local
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live Console Log + Manifest Summary */}
        <div className="lg:col-span-6 space-y-4">
          <div className="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden flex flex-col h-[480px]">
            <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Terminal className="w-4 h-4 text-emerald-400" />
                {activeJob
                  ? `${activeJob.jobId} (${
                      activeJob.type === 'export'
                        ? 'Convert WP'
                        : activeJob.type === 'bunny_download'
                          ? 'Bunny Pull'
                          : 'Bunny Upload'
                    })`
                  : 'Console Tiến độ'}
              </div>
              {activeJob && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                    activeJob.status === 'running'
                      ? 'bg-blue-500/20 text-blue-300'
                      : activeJob.status === 'completed'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {activeJob.status.toUpperCase()}
                </span>
              )}
            </div>
            <div ref={logBoxRef} className="flex-1 overflow-y-auto p-3 font-mono text-xs text-slate-200 space-y-1">
              {!activeJob || activeJob.logs.length === 0 ? (
                <div className="text-slate-500">Chưa có tiến trình nào. Nhập URL WordPress bên trái và bấm Bắt đầu Convert.</div>
              ) : (
                activeJob.logs.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.includes('LỖI') || line.includes('ERROR') || line.startsWith('[ERR]')
                        ? 'text-rose-400'
                        : line.startsWith('PostCMS Manifest') || line.startsWith('Hoàn tất!') || line.startsWith('SUMMARY')
                          ? 'text-emerald-400 font-semibold'
                          : 'text-slate-300'
                    }
                  >
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Manifest & Auto-actions result card */}
          {activeJob?.status === 'completed' && (activeJob.manifest || (activeJob.autoActions && activeJob.autoActions.length > 0)) && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="text-sm font-semibold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Đã đồng bộ xong với PostCMS!
              </div>
              {activeJob.manifest && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-slate-400">Builder</div>
                    <div className="font-semibold text-slate-800">{activeJob.manifest.builder || 'custom'}</div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-slate-400">SEO Plugin</div>
                    <div className="font-semibold text-slate-800">{activeJob.manifest.seoPlugin || 'auto'}</div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-slate-400">Route Pattern</div>
                    <div className="font-mono font-semibold text-blue-700">{activeJob.manifest.routePattern || '/{slug}'}</div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-slate-400">Bài viết tìm thấy</div>
                    <div className="font-semibold text-slate-800">{activeJob.manifest.postCount ?? 0} bài</div>
                  </div>
                </div>
              )}
              {activeJob.autoActions && activeJob.autoActions.length > 0 && (
                <ul className="text-xs text-emerald-800 space-y-1 list-disc list-inside">
                  {activeJob.autoActions.map((act, idx) => (
                    <li key={idx}>{act}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => void handleStartPreview(activeJob.outputDir)}
                  disabled={startingPreview}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Kiểm tra trang Static (Live Server)
                </button>
                <button
                  onClick={onGoToTemplates}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  <LayoutTemplate className="w-3.5 h-3.5" />
                  Mở Template Studio kiểm tra Preview
                </button>
                <button
                  onClick={onGoToMigration}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold hover:bg-emerald-100"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Mở Migration Center nhập bài cũ
                </button>
              </div>
            </div>
          )}

          {/* Recent jobs selector */}
          {recentJobs.length > 1 && (
            <div className="bg-white rounded-xl border border-slate-200 p-3">
              <div className="text-xs font-semibold text-slate-600 mb-2">Tiến trình gần đây</div>
              <div className="flex flex-wrap gap-1.5">
                {recentJobs.slice(0, 6).map((j) => (
                  <button
                    key={j.jobId}
                    onClick={() => setActiveJob(j)}
                    className={`text-xs px-2.5 py-1 rounded-lg border ${
                      activeJob?.jobId === j.jobId
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                    {j.type === 'export' ? <Zap className="h-3 w-3" /> : <CloudUpload className="h-3 w-3" />}
                    {j.websiteId || 'site'} · {j.status}
                  </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
