import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Cloud,
  FolderOpen,
  Globe,
  Info,
  Link as LinkIcon,
  Loader2,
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

export function MigrationView({ websites, onDone }: Props) {
  const staticBunnySites = websites.filter((w) => w.storage_type === 'bunny' && w.framework === 'static');
  const [websiteId, setWebsiteId] = useState(staticBunnySites[0]?.website_id || websites[0]?.website_id || '');
  const [sourceMode, setSourceMode] = useState<MigrationSourceMode>('bunny_static');
  const [wpBaseUrl, setWpBaseUrl] = useState('');
  const [wpJsonEnabled, setWpJsonEnabled] = useState<'auto' | 'yes' | 'no'>('auto');
  const [rawUrls, setRawUrls] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [seoPlugin, setSeoPlugin] = useState<MigrationSeoPlugin>('auto');
  const [routePattern, setRoutePattern] = useState('/{slug}');
  const [actionMode, setActionMode] = useState<MigrationActionMode>('adopt');
  const [imageMode, setImageMode] = useState<MigrationImageMode>('keep_bunny');
  const [publishNow, setPublishNow] = useState(false);

  const [items, setItems] = useState<ScannedMigrationItem[]>([]);
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(new Set());
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [resultMsg, setResultMsg] = useState('');
  const [maxItems, setMaxItems] = useState<number>(250);
  const [scanFilter, setScanFilter] = useState('');
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);

  const selectedSite = websites.find((w) => w.website_id === websiteId);

  function handleSelectWebsite(id: string) {
    setWebsiteId(id);
    const s = websites.find((w) => w.website_id === id);
    if (s?.route_pattern) setRoutePattern(s.route_pattern);
  }

  async function handleScan() {
    if (!websiteId) return;
    setBusy('Đang quét bài viết & đọc dữ liệu SEO gốc (0 token AI)...');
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
        seoPlugin,
        routePattern,
        maxItems
      });
      setItems(res.items);
      setWarnings(res.warnings);
      setSelectedSlugs(new Set(res.items.map((i) => i.slug)));
      setResultMsg(`Quét xong ${res.items.length} bài viết. Kiểm tra kỹ cột "URL Cũ → URL Mới" trước khi thực hiện!`);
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

      {/* Step 1: Target Website & Source Config */}
      <div className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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
              <option value="/{slug}">/{'{slug}'} (WP gốc: domain.com/ten-bai/)</option>
              <option value="/tin-tuc/{slug}">/tin-tuc/{'{slug}'} (domain.com/tin-tuc/ten-bai/)</option>
              <option value="/news/{slug}">/news/{'{slug}'} (Mặc định PostCMS)</option>
              <option value="/{category}/{slug}">/{'{category}'}/{'{slug}'} (Theo chuyên mục)</option>
            </select>
            <p className="mt-1 text-[11px] text-slate-400">
              Chọn đúng cấu trúc URL cũ của WP để đối chiếu và tránh lệch link SEO (hiện tại của site:{' '}
              <code className="text-indigo-600">{selectedSite?.route_pattern || '/news/{slug}'}</code>).
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700">3. Plugin SEO trên WordPress gốc</label>
            <select
              value={seoPlugin}
              onChange={(e) => setSeoPlugin(e.target.value as MigrationSeoPlugin)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              <option value="auto">Tự động nhận diện (Khuyên dùng)</option>
              <option value="yoast">Yoast SEO (đọc yoast_head_json &amp; Schema)</option>
              <option value="rankmath">RankMath SEO (đọc &lt;head&gt; &amp; Schema @graph)</option>
            </select>
            <p className="mt-1 text-[11px] text-slate-400">
              Dùng để bóc tách chính xác SEO Title, Meta Description, OG và ngày đăng gốc.
            </p>
          </div>
        </div>

        {/* Source Tier Cards with clear hints */}
        <div>
          <label className="mb-2 block text-xs font-bold text-slate-700">4. Chọn nguồn dữ liệu để quét</label>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            <SourceCard
              active={sourceMode === 'bunny_static'}
              onClick={() => setSourceMode('bunny_static')}
              icon={<Cloud className="h-4 w-4 text-emerald-600" />}
              title="Bunny Storage (Static sẵn)"
              desc="Quét trực tiếp các bài HTML đã convert sẵn đang nằm trên Bunny Storage của website này (dùng sitemap.xml hoặc duyệt thư mục)."
            />
            <SourceCard
              active={sourceMode === 'local_static'}
              onClick={() => setSourceMode('local_static')}
              icon={<FolderOpen className="h-4 w-4 text-amber-600" />}
              title="Thư mục Local (Static)"
              desc="Đọc file HTML từ thư mục trên máy tính (VD: bản xuất từ Simply Static / HTTrack) để đẩy lên Bunny."
            />
            <SourceCard
              active={sourceMode === 'wp_rest'}
              onClick={() => setSourceMode('wp_rest')}
              icon={<Globe className="h-4 w-4 text-blue-600" />}
              title="WordPress Live (/wp-json/)"
              desc="Kéo hàng loạt bài viết trực tiếp từ site WordPress đang chạy qua REST API (hoặc tự dự phòng sitemap.xml)."
            />
            <SourceCard
              active={sourceMode === 'wp_urls'}
              onClick={() => setSourceMode('wp_urls')}
              icon={<LinkIcon className="h-4 w-4 text-indigo-600" />}
              title="Danh sách URL WP"
              desc="Dán từng link bài WordPress cụ thể (mỗi dòng 1 link) khi chỉ muốn chuyển lẻ một vài bài nhất định."
            />
          </div>
        </div>

        {/* Dynamic Source Inputs */}
        {sourceMode === 'wp_rest' && (
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-blue-100 bg-blue-50/40 p-4 md:grid-cols-3">
            <div className="md:col-span-2">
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
              <p className="mt-1 text-[11px] text-slate-500">Chọn "Tự động" nếu bạn không chắc WP có chặn REST API hay không.</p>
            </div>
          </div>
        )}

        {sourceMode === 'wp_urls' && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <label className="text-xs font-bold text-slate-700">Dán danh sách URL bài WordPress (mỗi dòng 1 link)</label>
            <textarea
              rows={3}
              value={rawUrls}
              onChange={(e) => setRawUrls(e.target.value)}
              placeholder="https://site-cu.vn/bai-viet-1/&#10;https://site-cu.vn/bai-viet-2/"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-xs"
            />
          </div>
        )}

        {sourceMode === 'local_static' && (
          <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-4">
            <label className="text-xs font-bold text-slate-700">Đường dẫn thư mục Static trên máy tính</label>
            <input
              value={localFolderPath}
              onChange={(e) => setLocalFolderPath(e.target.value)}
              placeholder="D:\ConvertedSites\kingdora-static"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-2 font-mono text-xs"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Hệ thống tự động bỏ qua thư mục hệ thống (<code>assets/</code>, <code>partials/</code>, <code>wp-content/</code>, <code>category/</code>) và chỉ quét các bài viết <code>index.html</code>.
            </p>
          </div>
        )}

        {sourceMode === 'bunny_static' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs text-emerald-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <strong>Quét trực tiếp từ Bunny Storage của "{selectedSite?.website_name || websiteId}"</strong>
              <p className="mt-0.5 text-[11px] text-emerald-800">
                App sẽ nhờ Cloudflare Worker (dùng Bunny Key đã mã hóa trong D1) đọc <code>sitemap.xml</code> hoặc duyệt thư mục trên Bunny Storage Zone <code>{selectedSite?.bunny_storage_zone || '(chưa có)'}</code> để lấy toàn bộ bài đã convert sẵn.
              </p>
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
              onChange={(e) => setMaxItems(Number(e.target.value) || 250)}
              aria-label="Giới hạn số bài quét"
              className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs font-bold text-[#2D1B12]"
            >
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
              Quét &amp; Kiểm tra SEO (0 token AI)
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
  desc
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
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
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-xs font-bold text-slate-900">{title}</span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{desc}</p>
    </button>
  );
}
