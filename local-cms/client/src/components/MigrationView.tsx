import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Cloud,
  FolderOpen,
  Gauge,
  Globe,
  Info,
  Link as LinkIcon,
  Loader2,
  Newspaper,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import type {
  MigrationActionMode,
  MigrationImageMode,
  MigrationSeoPlugin,
  MigrationSourceMode,
  ScannedMigrationItem
} from '../../../server/services/migration.js';
import { api, type WebsiteWithStats } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

interface Props {
  websites: WebsiteWithStats[];
  onDone: () => void;
}

type SourceGroup = 'web_news' | 'wordpress' | 'bunny';

export function MigrationView({ websites, onDone }: Props) {
  const staticBunnySites = websites.filter((w) => w.storage_type === 'bunny' && w.framework === 'static');
  const [websiteId, setWebsiteId] = useState(staticBunnySites[0]?.website_id || websites[0]?.website_id || '');
  const [sourceGroup, setSourceGroup] = useState<SourceGroup>('web_news');
  const [wpSubMode, setWpSubMode] = useState<'wp_rest' | 'wp_urls' | 'local_static'>('wp_rest');
  const [wpBaseUrl, setWpBaseUrl] = useState('');
  const [wpJsonEnabled, setWpJsonEnabled] = useState<'auto' | 'yes' | 'no'>('auto');
  const [rawUrls, setRawUrls] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');

  // Universal News Page Crawler state
  const [newsListUrl, setNewsListUrl] = useState('');
  const [urlFilterPattern, setUrlFilterPattern] = useState('');
  const [maxPages, setMaxPages] = useState<number>(5);
  const [useAiAssist, setUseAiAssist] = useState<boolean>(false);
  const [aiRpmLimit, setAiRpmLimit] = useState<number>(10);
  const [aiTpmLimit, setAiTpmLimit] = useState<number>(40000);
  const [aiRpdLimit, setAiRpdLimit] = useState<number>(200);
  const [aiMaxCharsPerArticle, setAiMaxCharsPerArticle] = useState<number>(12000);
  const [aiUsage, setAiUsage] = useState<{ date: string; rpdUsed: number; tokensToday: number; rpmCurrent: number; tpmCurrent: number } | null>(null);

  const [seoPlugin, setSeoPlugin] = useState<MigrationSeoPlugin>('auto');
  const [routePattern, setRoutePattern] = useState('/{slug}');
  const [actionMode, setActionMode] = useState<MigrationActionMode>('rerender');
  const [imageMode, setImageMode] = useState<MigrationImageMode>('migrate_media');
  const [publishNow, setPublishNow] = useState(false);

  const [items, setItems] = useState<ScannedMigrationItem[]>([]);
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(new Set());
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [resultMsg, setResultMsg] = useState('');
  const [maxItems, setMaxItems] = useState<number>(100);
  const [scanFilter, setScanFilter] = useState('');
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);

  const sourceMode: MigrationSourceMode =
    sourceGroup === 'web_news'
      ? 'web_news_crawl'
      : sourceGroup === 'bunny'
        ? 'bunny_static'
        : wpSubMode;

  const selectedSite = websites.find((w) => w.website_id === websiteId);

  useEffect(() => {
    api
      .getAiUsage()
      .then((res) => setAiUsage(res.usage))
      .catch(() => {});
  }, []);

  function handleSelectGroup(group: SourceGroup) {
    setSourceGroup(group);
    if (group === 'bunny') {
      setActionMode('adopt');
      setImageMode('keep_bunny');
    } else if (group === 'web_news') {
      setActionMode('rerender');
      setImageMode('migrate_media');
    } else {
      setActionMode('rerender');
      setImageMode('keep_bunny');
    }
  }

  function handleSelectWebsite(id: string) {
    setWebsiteId(id);
    const s = websites.find((w) => w.website_id === id);
    if (s?.route_pattern) setRoutePattern(s.route_pattern);
  }

  async function handleScan() {
    if (!websiteId) return;
    if (sourceMode === 'web_news_crawl' && !newsListUrl.trim()) {
      setResultMsg('Vui lòng nhập URL trang tin tức cần crawl (VD: https://theparkavenue.novaland.com.vn/vi/tin-tuc?tab=dFk9U3MUr8).');
      return;
    }
    setBusy(
      sourceMode === 'web_news_crawl'
        ? useAiAssist
          ? `Đang crawl danh sách bài viết & lọc thông minh (AI Guard: ${aiRpmLimit} RPM / ${aiRpdLimit} RPD)...`
          : 'Đang crawl trang tin tức & bóc tách bài viết (0 token AI)...'
        : 'Đang quét bài viết & đọc dữ liệu SEO gốc (0 token AI)...'
    );
    setWarnings([]);
    setResultMsg('');
    try {
      const res = await api.scanMigration({
        websiteId,
        sourceMode,
        wpBaseUrl: wpBaseUrl.trim(),
        wpJsonEnabled,
        urls: rawUrls
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean),
        localFolderPath: localFolderPath.trim(),
        newsListUrl: newsListUrl.trim(),
        urlFilterPattern: urlFilterPattern.trim(),
        maxPages,
        useAiAssist,
        aiRpmLimit,
        aiTpmLimit,
        aiRpdLimit,
        aiMaxCharsPerArticle,
        seoPlugin,
        routePattern,
        maxItems
      });
      setItems(res.items);
      setWarnings(res.warnings);
      if (res.aiUsage) {
        setAiUsage((prev) => ({
          date: prev?.date || new Date().toISOString().slice(0, 10),
          ...res.aiUsage!
        }));
      }
      setSelectedSlugs(new Set(res.items.map((i) => i.slug)));
      setResultMsg(`Quét xong ${res.items.length} bài viết. Kiểm tra kỹ danh sách bên dưới trước khi thực hiện!`);
    } catch (err) {
      setResultMsg(`Lỗi quét: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function runExecuteMigration(chosen: ScannedMigrationItem[]) {
    setBusy(
      actionMode === 'adopt'
        ? `Đang Adopt ${chosen.length} bài vào Local SQLite + Cloudflare D1 Index (không ghi đè HTML)...`
        : `Đang chuyển ${chosen.length} bài sang dự án ${websiteId}${publishNow ? ' & Publish Batch' : ''}...`
    );
    setResultMsg('');
    try {
      const res = await api.executeMigration({
        websiteId,
        actionMode,
        imageMode,
        publishNow,
        items: chosen
      });
      const r = res.result;
      setResultMsg(
        `Hoàn tất! Đã xử lý ${r.migratedCount} bài` +
          (actionMode === 'adopt' ? ` (Đã đăng ký ${r.adoptedCount} bài vào D1 Index — không ghi đè HTML cũ)` : '') +
          (r.errors.length > 0 ? ` | Lỗi (${r.errors.length}): ${r.errors.slice(0, 3).join('; ')}` : '')
      );
      onDone();
    } catch (err) {
      setResultMsg(`Lỗi thực thi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  function handleExecute() {
    const chosen = items.filter((i) => selectedSlugs.has(i.slug));
    if (chosen.length === 0) {
      setResultMsg('Hãy tích chọn ít nhất 1 bài viết để chuyển.');
      return;
    }
    const mismatchCount = chosen.filter((i) => i.urlMismatch).length;
    if (mismatchCount > 0 && actionMode === 'rerender') {
      setConfirmDlg({
        title: `Cảnh báo: ${mismatchCount} bài bị lệch đường dẫn URL`,
        description: `Route Pattern hiện tại là (${routePattern}). Nếu tiếp tục Re-render, bài sẽ ghi sang URL mới và có thể gây trùng lặp URL cũ trên Bunny.\n\nBạn vẫn muốn tiếp tục?`,
        confirmLabel: 'Vẫn tiếp tục Re-render',
        tone: 'danger',
        onConfirm: () => runExecuteMigration(chosen)
      });
      return;
    }
    void runExecuteMigration(chosen);
  }

  return (
    <div className="mx-auto max-w-[1360px] space-y-6 p-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <ArrowRightLeft className="h-4 w-4" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">WP &amp; Static Migration Center</h1>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Luồng chuyên biệt để chuyển bài từ WordPress hoặc Static đã convert sang PostCMS —{' '}
            <strong>KHÔNG Rewrite, giữ nguyên 100% SEO gốc (Title, Meta Desc, Slug, Ngày đăng)</strong> và chống trùng lặp tuyệt đối.
          </p>
        </div>
      </div>

      {/* Step 1: Target Website & 3 Clear Source Groups */}
      <div className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="text-xs font-bold text-slate-700">1. Website đích (Bunny Static)</label>
            <select
              value={websiteId}
              onChange={(e) => handleSelectWebsite(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              {websites.map((w) => (
                <option key={w.website_id} value={w.website_id}>
                  {w.website_name} ({w.website_id})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-400">
              Dữ liệu bài viết sau khi quét sẽ được lưu vào dự án này.
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700">2. Cấu trúc URL (Route Pattern)</label>
            <select
              value={routePattern}
              onChange={(e) => setRoutePattern(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold"
            >
              <option value="/{slug}">/{'{slug}'} (domain.com/ten-bai/)</option>
              <option value="/tin-tuc/{slug}">/tin-tuc/{'{slug}'} (domain.com/tin-tuc/ten-bai/)</option>
              <option value="/news/{slug}">/news/{'{slug}'} (Mặc định PostCMS)</option>
              <option value="/{category}/{slug}">/{'{category}'}/{'{slug}'} (Theo chuyên mục)</option>
            </select>
            <p className="mt-1 text-[11px] text-slate-400">
              Hiện tại của site: <code className="text-indigo-600">{selectedSite?.route_pattern || '/news/{slug}'}</code>.
            </p>
          </div>
        </div>

        {/* 3 Clear Top-Level Source Sections */}
        <div>
          <label className="mb-2 block text-xs font-bold text-slate-700">
            3. Chọn nguồn nhập bài viết (bấm vào từng mục để mở công cụ tương ứng)
          </label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <SourceCard
              active={sourceGroup === 'web_news'}
              onClick={() => handleSelectGroup('web_news')}
              icon={<Newspaper className="h-4 w-4 text-rose-600" />}
              title="Crawl Trang Tin tức Website bất kỳ"
              badge="MỚI"
              desc="Nhập 1 link chuyên mục tin tức (VD: Novaland, Next.js, SPA, báo chí...) để quét toàn bộ bài viết. Có bảo vệ giới hạn AI RPM/TPM/RPD."
            />
            <SourceCard
              active={sourceGroup === 'wordpress'}
              onClick={() => handleSelectGroup('wordpress')}
              icon={<Globe className="h-4 w-4 text-blue-600" />}
              title="Từ WordPress / Static Local"
              desc="Kéo bài từ site WordPress Live (/wp-json/ hoặc sitemap), danh sách URL WP lẻ, hoặc thư mục Local đã convert (Simply Static / StaticPress)."
            />
            <SourceCard
              active={sourceGroup === 'bunny'}
              onClick={() => handleSelectGroup('bunny')}
              icon={<Cloud className="h-4 w-4 text-emerald-600" />}
              title="Từ Bunny Storage (Static sẵn)"
              badge="ÍT DÙNG"
              desc="Quét bài HTML đã có sẵn trên Bunny Storage của dự án này để Adopt vào Index (dành cho site đã đưa sẵn lên Bunny)."
            />
          </div>
        </div>

        {/* SECTION A: Universal News Page Crawler */}
        {sourceGroup === 'web_news' && (
          <div className="space-y-4 rounded-xl border border-rose-200/80 bg-rose-50/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-rose-900">
                <Newspaper className="h-4 w-4 text-rose-600" />
                Công cụ Crawl Trang Tin tức từ Website bất kỳ
              </h3>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                Hỗ trợ HTML + Phân trang + Next.js/SPA + Sitemap lọc ngôn ngữ
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-7">
                <label className="text-xs font-bold text-slate-700">URL trang danh sách tin tức *</label>
                <input
                  value={newsListUrl}
                  onChange={(e) => setNewsListUrl(e.target.value)}
                  placeholder="https://theparkavenue.novaland.com.vn/vi/tin-tuc?tab=dFk9U3MUr8"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Hệ thống tự giữ đúng ngôn ngữ từ URL (VD: <code>/vi/</code> chỉ lấy bài tiếng Việt), tự loại bỏ logo/SVG/icon khi nhận diện ảnh featured.
                </p>
              </div>
              <div className="md:col-span-3">
                <label className="text-xs font-bold text-slate-700">Lọc URL (tùy chọn)</label>
                <input
                  value={urlFilterPattern}
                  onChange={(e) => setUrlFilterPattern(e.target.value)}
                  placeholder="/vi/posts/ (để trống = tự nhận diện)"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-slate-700">Số trang tối đa</label>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Math.min(15, Math.max(1, Number(e.target.value) || 5)))}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            {/* AI Assist & RPM/TPM/RPD Rate Limit Guard */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={useAiAssist}
                    onChange={(e) => setUseAiAssist(e.target.checked)}
                    className="h-4 w-4 rounded accent-rose-600"
                  />
                  <Sparkles className="h-3.5 w-3.5 text-rose-500" />
                  Bật hỗ trợ AI khi trang có cấu trúc khó (mặc định TẮT = 0 token AI)
                </label>
                {aiUsage && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <Gauge className="h-3.5 w-3.5 text-indigo-600" />
                    Hôm nay: <strong>{aiUsage.rpdUsed}</strong> req (~{Math.round(aiUsage.tokensToday / 1000)}k tok) · Hiện tại: <strong>{aiUsage.rpmCurrent}</strong> RPM
                  </span>
                )}
              </div>

              {useAiAssist && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  <p className="text-[11px] text-slate-600">
                    <strong>Bảo vệ hạn mức AI API (RPM / TPM / RPD):</strong> AI chỉ được gọi khi DOM/Sitemap không tách đủ nội dung. Hệ thống tự giãn nhịp theo RPM/TPM và tự dừng an toàn khi chạm RPD.
                  </p>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">RPM tối đa (req/phút)</label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={aiRpmLimit}
                        onChange={(e) => setAiRpmLimit(Math.max(1, Number(e.target.value) || 10))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">TPM tối đa (tokens/phút)</label>
                      <input
                        type="number"
                        min={2000}
                        max={1000000}
                        step={2000}
                        value={aiTpmLimit}
                        onChange={(e) => setAiTpmLimit(Math.max(2000, Number(e.target.value) || 40000))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">RPD tối đa (req/ngày)</label>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={aiRpdLimit}
                        onChange={(e) => setAiRpdLimit(Math.max(1, Number(e.target.value) || 200))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600">Ký tự tối đa / bài</label>
                      <input
                        type="number"
                        min={2000}
                        max={30000}
                        step={1000}
                        value={aiMaxCharsPerArticle}
                        onChange={(e) => setAiMaxCharsPerArticle(Math.max(2000, Number(e.target.value) || 12000))}
                        className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SECTION B: WordPress & Local Static Tools (only visible when WordPress group is selected) */}
        {sourceGroup === 'wordpress' && (
          <div className="space-y-4 rounded-xl border border-blue-200/80 bg-blue-50/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-blue-900">
                <Globe className="h-4 w-4 text-blue-600" />
                Công cụ Migration từ WordPress / Thư mục Static Local
              </h3>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setWpSubMode('wp_rest')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    wpSubMode === 'wp_rest'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Globe className="mr-1 inline h-3.5 w-3.5" />
                  WordPress Live (/wp-json/)
                </button>
                <button
                  type="button"
                  onClick={() => setWpSubMode('wp_urls')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    wpSubMode === 'wp_urls'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <LinkIcon className="mr-1 inline h-3.5 w-3.5" />
                  Danh sách URL WP lẻ
                </button>
                <button
                  type="button"
                  onClick={() => setWpSubMode('local_static')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    wpSubMode === 'local_static'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <FolderOpen className="mr-1 inline h-3.5 w-3.5" />
                  Thư mục Local (Static)
                </button>
              </div>
            </div>

            {wpSubMode === 'wp_rest' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label className="text-xs font-bold text-slate-700">Domain WordPress nguồn</label>
                  <input
                    value={wpBaseUrl}
                    onChange={(e) => setWpBaseUrl(e.target.value)}
                    placeholder="https://site-wordpress-cu.vn"
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Nhập trang chủ WordPress, không cần thêm /wp-json/.</p>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Site WP có bật /wp-json/ không?</label>
                  <select
                    value={wpJsonEnabled}
                    onChange={(e) => setWpJsonEnabled(e.target.value as 'auto' | 'yes' | 'no')}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="auto">Tự động (Thử /wp-json/, lỗi thì đọc sitemap)</option>
                    <option value="yes">Có bật /wp-json/ (nhanh &amp; chính xác nhất)</option>
                    <option value="no">Đã tắt /wp-json/ (chỉ đọc qua sitemap.xml)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Plugin SEO trên WordPress gốc</label>
                  <select
                    value={seoPlugin}
                    onChange={(e) => setSeoPlugin(e.target.value as MigrationSeoPlugin)}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="auto">Tự động nhận diện (Khuyên dùng)</option>
                    <option value="yoast">Yoast SEO</option>
                    <option value="rankmath">RankMath SEO</option>
                  </select>
                </div>
              </div>
            )}

            {wpSubMode === 'wp_urls' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Dán danh sách URL bài WordPress (mỗi dòng 1 link)</label>
                  <textarea
                    rows={3}
                    value={rawUrls}
                    onChange={(e) => setRawUrls(e.target.value)}
                    placeholder="https://site-cu.vn/bai-viet-1/&#10;https://site-cu.vn/bai-viet-2/"
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Plugin SEO trên WordPress gốc</label>
                  <select
                    value={seoPlugin}
                    onChange={(e) => setSeoPlugin(e.target.value as MigrationSeoPlugin)}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="auto">Tự động nhận diện</option>
                    <option value="yoast">Yoast SEO</option>
                    <option value="rankmath">RankMath SEO</option>
                  </select>
                </div>
              </div>
            )}

            {wpSubMode === 'local_static' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Đường dẫn thư mục Static trên máy tính</label>
                  <input
                    value={localFolderPath}
                    onChange={(e) => setLocalFolderPath(e.target.value)}
                    placeholder="D:\ConvertedSites\kingdora-static"
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 font-mono text-xs"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Tự động bỏ qua thư mục hệ thống (<code>assets/</code>, <code>partials/</code>, <code>wp-content/</code>, <code>category/</code>) và chỉ quét bài viết <code>index.html</code>.
                  </p>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">Plugin SEO trong bản xuất</label>
                  <select
                    value={seoPlugin}
                    onChange={(e) => setSeoPlugin(e.target.value as MigrationSeoPlugin)}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="auto">Tự động nhận diện</option>
                    <option value="yoast">Yoast SEO</option>
                    <option value="rankmath">RankMath SEO</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION C: Bunny Storage (only visible when Bunny group is selected) */}
        {sourceGroup === 'bunny' && (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-xs text-emerald-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  <strong>Quét trực tiếp từ Bunny Storage của &quot;{selectedSite?.website_name || websiteId}&quot;</strong>
                  <p className="mt-0.5 text-[11px] text-emerald-800">
                    App sẽ nhờ Cloudflare Worker (dùng Bunny Key đã mã hóa trong D1) đọc <code>post-sitemap.xml</code> / <code>sitemap.xml</code> hoặc duyệt thư mục trên Bunny Storage Zone <code>{selectedSite?.bunny_storage_zone || '(chưa có)'}</code> để Adopt bài đã convert sẵn.
                  </p>
                </div>
              </div>
              <div className="min-w-[200px]">
                <label className="text-[11px] font-bold text-emerald-900">Plugin SEO gốc (nếu có)</label>
                <select
                  value={seoPlugin}
                  onChange={(e) => setSeoPlugin(e.target.value as MigrationSeoPlugin)}
                  className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                >
                  <option value="auto">Tự động nhận diện</option>
                  <option value="yoast">Yoast SEO</option>
                  <option value="rankmath">RankMath SEO</option>
                </select>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-[11px] text-slate-500">
            Bước quét chỉ <strong>đọc thử &amp; kiểm tra trùng lặp</strong>, chưa ghi dữ liệu vào DB hay Bunny.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={maxItems}
              onChange={(e) => setMaxItems(Number(e.target.value) || 100)}
              aria-label="Giới hạn số bài quét"
              className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-bold text-[#2D1B12]"
            >
              <option value={30}>Tối đa 30 bài</option>
              <option value={100}>Tối đa 100 bài</option>
              <option value={250}>Tối đa 250 bài</option>
              <option value={500}>Tối đa 500 bài</option>
              <option value={1000}>Tối đa 1.000 bài</option>
            </select>
            <button
              disabled={Boolean(busy)}
              onClick={handleScan}
              className="clay-btn clay-btn-primary px-5 py-2.5 text-xs disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {sourceGroup === 'web_news'
                ? useAiAssist
                  ? 'Crawl Trang Tin tức (Có AI Guard)'
                  : 'Crawl Trang Tin tức (0 token AI)'
                : 'Quét & Kiểm tra SEO (0 token AI)'}
            </button>
          </div>
        </div>
      </div>

      {/* Status / Warnings */}
      {resultMsg && <SmartAlert message={resultMsg} onDismiss={() => setResultMsg('')} />}
      {warnings.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <strong>Lưu ý khi quét ({warnings.length}):</strong>
          <ul className="mt-1 list-disc pl-5 text-[11px]">
            {warnings.slice(0, 8).map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Step 2: Action Mode Selection & Results Table */}
      {items.length > 0 && (
        <div className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <h2 className="text-sm font-bold text-slate-900">Bước 2: Chọn chế độ xử lý chống trùng &amp; Thực hiện ({selectedSlugs.size}/{items.length} bài)</h2>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div
              onClick={() => setActionMode('adopt')}
              className={`cursor-pointer rounded-xl border-2 p-4 transition ${
                actionMode === 'adopt' ? 'border-emerald-600 bg-emerald-50/40' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Chế độ A: Adopt vào Index (Không ghi đè HTML cũ)
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">KHUYÊN DÙNG CHO BUNNY</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                <strong>Khi nào chọn:</strong> Bài static đã nằm sẵn và hiển thị đẹp trên Bunny Storage rồi. Hệ thống chỉ đăng ký metadata vào SQLite &amp; Cloudflare D1 để khi bạn đăng bài mới + Finalize, <code>sitemap.xml</code> và trang danh sách tự gộp cả bài cũ lẫn bài mới — <strong>không ghi đè HTML, không tải lại ảnh, không trùng bài</strong>.
              </p>
            </div>

            <div
              onClick={() => setActionMode('rerender')}
              className={`cursor-pointer rounded-xl border-2 p-4 transition ${
                actionMode === 'rerender' ? 'border-indigo-600 bg-indigo-50/40' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" /> Chế độ B: Chuẩn hóa &amp; Ghi đè In-place (Re-render)
                </span>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">CHO WP / LOCAL</span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                <strong>Khi nào chọn:</strong> Khi lấy bài từ WordPress / Local Folder chưa có trên Bunny, hoặc muốn render lại bài cũ theo template <code>NEWS01</code> + <code>/partials/header.html</code> &amp; <code>footer.html</code> mới. Ghi đè đúng vào <code>Route Pattern</code>, giữ nguyên 100% SEO &amp; ngày đăng cũ.
              </p>
            </div>
          </div>

          {actionMode === 'rerender' && (
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
              <div>
                <span className="font-bold text-slate-700">Xử lý ảnh:</span>
                <select
                  value={imageMode}
                  onChange={(e) => setImageMode(e.target.value as MigrationImageMode)}
                  className="ml-2 rounded border bg-white px-2.5 py-1 text-xs font-medium"
                >
                  <option value="keep_bunny">Giữ nguyên link ảnh hiện có (nếu ảnh đã nằm sẵn trên Bunny)</option>
                  <option value="migrate_media">Tải toàn bộ ảnh về /media/&lt;id&gt;/ trên Bunny (nếu sắp tắt host WP cũ)</option>
                </select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                />
                Publish Batch lên Bunny ngay sau khi nhập
              </label>
            </div>
          )}

          {/* Quick Selection & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-orange-100 bg-orange-50/40 px-3.5 py-2.5 text-xs dark:border-[#3A2D28] dark:bg-[#211916]">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedSlugs(new Set(items.filter((i) => i.duplicateStatus !== 'exists_local').map((i) => i.slug)))}
                className="clay-btn clay-btn-soft px-3 py-1 text-[11px]"
              >
                Chỉ chọn bài chưa có trong CMS ({items.filter((i) => i.duplicateStatus !== 'exists_local').length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedSlugs(new Set(items.filter((i) => i.urlMismatch).map((i) => i.slug)))}
                className="clay-btn clay-btn-soft px-3 py-1 text-[11px]"
              >
                Chỉ chọn bài lệch URL ({items.filter((i) => i.urlMismatch).length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedSlugs(new Set())}
                className="rounded-xl border border-orange-200 bg-white px-2.5 py-1 text-[11px] font-bold text-[#8A6450] hover:bg-orange-50"
              >
                Bỏ chọn hết
              </button>
            </div>
            <input
              value={scanFilter}
              onChange={(e) => setScanFilter(e.target.value)}
              placeholder="Lọc nhanh tiêu đề / URL..."
              className="w-56 rounded-xl border border-orange-200 bg-white px-3 py-1 text-xs"
            />
          </div>

          {/* Scanned Preview Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={selectedSlugs.size === items.length && items.length > 0}
                      onChange={(e) => setSelectedSlugs(e.target.checked ? new Set(items.map((i) => i.slug)) : new Set())}
                    />
                  </th>
                  <th className="px-3 py-2.5">Bài viết &amp; SEO gốc</th>
                  <th className="px-3 py-2.5">Đối chiếu URL (Cũ → Mới)</th>
                  <th className="px-3 py-2.5">Trùng lặp</th>
                  <th className="px-3 py-2.5">SEO / Ảnh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items
                  .filter((it) => {
                    const q = scanFilter.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      (it.title || '').toLowerCase().includes(q) ||
                      (it.slug || '').toLowerCase().includes(q) ||
                      (it.oldPath || '').toLowerCase().includes(q) ||
                      (it.newPath || '').toLowerCase().includes(q)
                    );
                  })
                  .map((it) => (
                  <tr key={it.slug} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selectedSlugs.has(it.slug)}
                        onChange={(e) => {
                          const next = new Set(selectedSlugs);
                          if (e.target.checked) next.add(it.slug);
                          else next.delete(it.slug);
                          setSelectedSlugs(next);
                        }}
                      />
                    </td>
                    <td className="max-w-sm px-3 py-2.5">
                      <div className="line-clamp-1 font-semibold text-slate-900">{it.title}</div>
                      <div className="line-clamp-1 text-[11px] text-slate-500">SEO: {it.seoTitle}</div>
                      <div className="text-[10px] text-slate-400">Ngày đăng: {it.publishedAt.slice(0, 10)} · {it.category}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">
                      <div className="text-slate-500">{it.oldPath}</div>
                      <div className={it.urlMismatch ? 'font-bold text-rose-600' : 'font-semibold text-emerald-700'}>
                        → {it.newPath}
                        {it.urlMismatch && (
                          <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] text-rose-700">
                            <AlertTriangle className="h-3 w-3" /> Lệch URL!
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {it.duplicateStatus === 'exists_local' ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">
                          Đã có ({it.existingArticleId}) → Cập nhật
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          Bài mới
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600">
                      <div>{it.seoPluginDetected}</div>
                      <div className="text-slate-400">{it.imageCount} ảnh · {it.blocks.length} blocks</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              disabled={Boolean(busy) || selectedSlugs.size === 0}
              onClick={handleExecute}
              className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-600 to-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:from-indigo-700 hover:to-blue-700 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : actionMode === 'adopt' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Rocket className="h-4 w-4" />
              )}
              {actionMode === 'adopt'
                ? `Adopt ${selectedSlugs.size} bài vào Index (Không ghi đè HTML)`
                : publishNow
                  ? `Chuyển & Publish Batch ${selectedSlugs.size} bài`
                  : `Nhập ${selectedSlugs.size} bài vào dự án (Giữ nguyên SEO)`}
            </button>
          </div>
        </div>
      )}
      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />
    </div>
  );
}

function SourceCard({
  active,
  onClick,
  icon,
  title,
  badge,
  desc
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  badge?: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border-2 p-3.5 text-left transition ${
        active ? 'border-indigo-600 bg-indigo-50/40 shadow-xs' : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-bold text-slate-900">{title}</span>
        </div>
        {badge && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
              badge === 'MỚI' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {badge}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{desc}</p>
    </button>
  );
}
