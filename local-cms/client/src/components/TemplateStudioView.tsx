import { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  ExternalLink,
  Eye,
  FolderOpen,
  LayoutTemplate,
  Library,
  Loader2,
  Monitor,
  RefreshCw,
  Rocket,
  Save,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wrench
} from 'lucide-react';
import type { SavedTemplateRecord, WebsiteTemplateRecord } from '../../../server/services/templates.js';
import { api, type WebsiteWithStats } from '../api.js';

interface Props {
  websites: WebsiteWithStats[];
  onWebsitesChanged?: () => void;
}

type StudioTab = 'library' | 'preview' | 'source';
type SourceFileTab = 'post' | 'card' | 'home' | 'archive';
type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

const PLACEHOLDERS: Record<SourceFileTab, Array<{ tag: string; desc: string }>> = {
  post: [
    { tag: '{{SEO_HEAD}}', desc: 'Title, Meta, Canonical, OG, JSON-LD' },
    { tag: '{{POST_TITLE}}', desc: 'Tiêu đề H1 bài viết' },
    { tag: '{{POST_EXCERPT}}', desc: 'Đoạn tóm tắt ngắn' },
    { tag: '{{POST_CONTENT}}', desc: 'Toàn bộ nội dung blocks bài viết' },
    { tag: '{{POST_IMAGE}}', desc: 'Ảnh đại diện bài viết' },
    { tag: '{{POST_CATEGORY}}', desc: 'Tên chuyên mục' },
    { tag: '{{POST_AUTHOR}}', desc: 'Tác giả' },
    { tag: '{{POST_DATE}}', desc: 'Ngày đăng' },
    { tag: '{{RELATED_POSTS}}', desc: 'Khối lưới Bài viết liên quan' }
  ],
  card: [
    { tag: '{{CARD_URL}}', desc: 'Link bài viết (đúng Slug WP)' },
    { tag: '{{CARD_IMAGE}}', desc: 'Ảnh thumbnail của card' },
    { tag: '{{CARD_ALT}}', desc: 'Alt ảnh' },
    { tag: '{{CARD_TITLE}}', desc: 'Tiêu đề bài viết' },
    { tag: '{{CARD_EXCERPT}}', desc: 'Mô tả ngắn' },
    { tag: '{{CARD_DATE}}', desc: 'Ngày đăng' },
    { tag: '{{CARD_CATEGORY}}', desc: 'Chuyên mục' }
  ],
  home: [
    { tag: '{{SITE_NAME}}', desc: 'Tên website' },
    { tag: '{{NEWS_GRID_CARDS}}', desc: 'Vị trí chèn Grid Loop Cards tin mới nhất' }
  ],
  archive: [
    { tag: '{{SEO_HEAD}}', desc: 'Title, Meta, Canonical trang Tin tức' },
    { tag: '{{SITE_NAME}}', desc: 'Tên website' },
    { tag: '{{ARCHIVE_TITLE}}', desc: 'Tiêu đề H1 trang Tin tức' },
    { tag: '{{ARCHIVE_CATEGORIES}}', desc: 'Nút lọc Chuyên mục tức thì' },
    { tag: '{{ARCHIVE_GRID_CARDS}}', desc: 'Lưới danh sách bài viết của trang hiện tại' },
    { tag: '{{ARCHIVE_PAGINATION}}', desc: 'Thanh phân trang (1, 2, 3...)' }
  ]
};

export function TemplateStudioView({ websites, onWebsitesChanged }: Props) {
  const [websiteId, setWebsiteId] = useState(websites[0]?.website_id || '');
  const [tpl, setTpl] = useState<WebsiteTemplateRecord | null>(null);
  const [library, setLibrary] = useState<SavedTemplateRecord[]>([]);
  const [assignments, setAssignments] = useState<
    Array<{ website_id: string; active_template_id: string; static_folder_path: string; updated_at: string }>
  >([]);

  const [samplePostPath, setSamplePostPath] = useState('');
  const [presetId, setPresetId] = useState('elysian_biophilic');
  const [presetScope, setPresetScope] = useState<'both' | 'post_only' | 'grid_only' | 'archive_only'>('both');
  const [studioTab, setStudioTab] = useState<StudioTab>('library');
  const [previewTarget, setPreviewTarget] = useState<'post' | 'home' | 'archive'>('post');
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [sourceTab, setSourceTab] = useState<SourceFileTab>('post');
  const [previewNonce, setPreviewNonce] = useState(1);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);

  const [showSaveAsModal, setShowSaveAsModal] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsDesc, setSaveAsDesc] = useState('');

  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [extractReport, setExtractReport] = useState<string[]>([]);

  const loadLibrary = useCallback(async () => {
    const res = await api.listSavedTemplates();
    setLibrary(res.templates);
    setAssignments(res.assignments);
  }, []);

  const loadTemplate = useCallback(async (id: string) => {
    if (!id) return;
    const res = await api.getTemplate(id);
    setTpl(res.template);
    setPreviewNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (!websiteId && websites[0]?.website_id) {
      setWebsiteId(websites[0].website_id);
    }
  }, [websites, websiteId]);

  useEffect(() => {
    if (websiteId) void loadTemplate(websiteId);
  }, [websiteId, loadTemplate]);

  if (!tpl) return <div className="p-8 text-sm text-slate-500">Đang tải Template Studio...</div>;

  async function handleSaveForWebsite() {
    if (!tpl) return;
    setBusy('Đang lưu Template cho website hiện tại...');
    setMsg('');
    try {
      const res = await api.saveTemplate(websiteId, tpl);
      setTpl(res.template);
      await loadLibrary();
      setPreviewNonce((n) => n + 1);
      setMsg(`Đã lưu Template cho website "${websiteId}"!`);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleSaveToLibrary() {
    if (!tpl || !saveAsName.trim()) {
      setMsg('Lỗi: Hãy nhập tên Template trước khi lưu vào Thư viện.');
      return;
    }
    setBusy('Đang lưu Template vào Thư viện dùng chung...');
    setMsg('');
    try {
      const res = await api.saveTemplateToLibrary({
        name: saveAsName.trim(),
        description: saveAsDesc.trim(),
        source_website_id: websiteId,
        post_template_html: tpl.post_template_html,
        card_template_html: tpl.card_template_html,
        home_template_html: tpl.home_template_html,
        archive_path: tpl.archive_path,
        archive_template_html: tpl.archive_template_html,
        archive_per_page: tpl.archive_per_page,
        home_grid_limit: tpl.home_grid_limit,
        related_limit: tpl.related_limit
      });
      setShowSaveAsModal(false);
      setSaveAsName('');
      setSaveAsDesc('');
      await loadLibrary();
      await loadTemplate(websiteId);
      onWebsitesChanged?.();
      setMsg(`Đã lưu "${res.template.name}" vào Thư viện dùng chung & gán cho "${websiteId}"!`);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleAssignTemplate(targetSiteId: string, templateId: string) {
    setBusy(`Đang gán Template cho "${targetSiteId}"...`);
    setMsg('');
    try {
      await api.assignTemplateToWebsite(targetSiteId, templateId);
      await loadLibrary();
      if (targetSiteId === websiteId) await loadTemplate(targetSiteId);
      onWebsitesChanged?.();
      const chosen = library.find((t) => t.id === templateId);
      setMsg(`Website "${targetSiteId}" đã chuyển sang Template "${chosen?.name || templateId}"!`);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleDeleteSaved(id: string, name: string) {
    if (!confirm(`Xóa Template "${name}" khỏi Thư viện?`)) return;
    try {
      await api.deleteSavedTemplate(id);
      await loadLibrary();
      setMsg(`Đã xóa Template "${name}" khỏi Thư viện.`);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleExtract(useAi: boolean) {
    if (!tpl || !tpl.static_folder_path.trim()) {
      setMsg('Lỗi: Hãy nhập đường dẫn Thư mục Static Local trước khi tách Template.');
      return;
    }
    setBusy(useAi ? 'AI đang phân tích DOM & tách Template...' : 'Đang tách nhanh từ Folder Static...');
    setMsg('');
    try {
      const res = await api.extractTemplate(websiteId, tpl.static_folder_path, samplePostPath, useAi);
      setTpl(res.template);
      setExtractReport(res.report);
      setStudioTab('preview');
      setPreviewNonce((n) => n + 1);
      await loadLibrary();
      setMsg(`Tách Template thành công! Bài mẫu: ${res.samplePostUsed || '(không có)'}.`);
    } catch (err) {
      setMsg(`Lỗi tách Template: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleApplyPreset() {
    if (!tpl) return;
    setBusy('Đang ghép Preset vào Header, Footer & màu sắc gốc...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.applyTemplatePreset(websiteId, presetId, presetScope);
      setTpl(res.template);
      setExtractReport(res.report);
      setStudioTab('preview');
      setPreviewNonce((n) => n + 1);
      setMsg('Đã áp dụng Preset thành công!');
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleAutoFixSlots() {
    if (!tpl) return;
    setBusy('Đang kiểm tra & tự bổ sung các Slot còn thiếu...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.autoFixTemplateSlots(websiteId);
      setTpl(res.template);
      setExtractReport(res.added.length > 0 ? res.added : [res.summary]);
      setPreviewNonce((n) => n + 1);
      setMsg(res.summary);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handlePublishToBunny() {
    if (!tpl) return;
    if (
      !confirm(
        `Cập nhật TOÀN BỘ bài viết đã duyệt/đã xuất bản + Trang chủ Grid + Trang Tin tức + Sitemap của "${websiteId}" lên Bunny Storage Live?`
      )
    ) {
      return;
    }
    setBusy(`Đang render & đẩy toàn bộ "${websiteId}" lên Bunny Live + Purge Cache...`);
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.publishTemplateToBunny(websiteId);
      setMsg(
        `Đã đẩy Bunny Live THÀNH CÔNG! (${res.result.articleCount} bài, ${res.result.uploadedCount} file` +
          (res.result.cdnPurged ? ' · Đã Purge Cache CDN' : '') +
          ')'
      );
    } catch (err) {
      setMsg(`Lỗi đẩy lên Bunny Live: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleBuildLocal() {
    if (!tpl) return;
    if (!tpl.static_folder_path.trim()) {
      setMsg('Lỗi: Chưa có "Thư mục Static Local" cho website này (hãy mở Công cụ để nhập hoặc kéo từ Bunny về).');
      return;
    }
    setBusy('Đang Build Local Static & mở Live Server...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.buildLocalStatic(websiteId);
      const prev = await api.startStaticPreview(res.build.outDir);
      const imgNote = res.build.downloadedImagesCount ? `, tải ${res.build.downloadedImagesCount} ảnh /media/` : '';
      setMsg(`Build Local xong (${res.build.articleCount} bài, ${res.build.writtenFiles.length} file${imgNote}) → ${prev.preview.url}`);
      window.open(prev.preview.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setMsg(`Lỗi Build Local: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  const activeSourceValue =
    sourceTab === 'post'
      ? tpl.post_template_html
      : sourceTab === 'card'
        ? tpl.card_template_html
        : sourceTab === 'archive'
          ? tpl.archive_template_html
          : tpl.home_template_html;

  function updateActiveSource(val: string) {
    if (!tpl) return;
    if (sourceTab === 'post') setTpl({ ...tpl, post_template_html: val });
    else if (sourceTab === 'card') setTpl({ ...tpl, card_template_html: val });
    else if (sourceTab === 'archive') setTpl({ ...tpl, archive_template_html: val });
    else setTpl({ ...tpl, home_template_html: val });
  }

  const activeTplName =
    library.find((t) => t.id === tpl.active_template_id)?.name ||
    (tpl.active_template_id === 'CUSTOM' ? 'Custom riêng' : tpl.active_template_id);
  const previewUrl = `/api/templates/${encodeURIComponent(websiteId)}/preview/${previewTarget}?v=${previewNonce}`;
  const previewWidthClass =
    previewDevice === 'mobile' ? 'w-[390px]' : previewDevice === 'tablet' ? 'w-[768px]' : 'w-full';

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-5">
      {/* Compact Unified Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <LayoutTemplate className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight text-slate-900">Template Studio &amp; Thư viện</h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Website:</span>
              <select
                value={websiteId}
                onChange={(e) => setWebsiteId(e.target.value)}
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
              >
                {websites.map((w) => (
                  <option key={w.website_id} value={w.website_id}>
                    {w.website_name} ({w.website_id})
                  </option>
                ))}
              </select>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                {activeTplName}
              </span>
            </div>
          </div>
        </div>

        {/* Clean Action Group */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            disabled={Boolean(busy)}
            onClick={() => {
              setSaveAsName(`${websiteId} Template`);
              setShowSaveAsModal((v) => !v);
            }}
            title="Lưu bộ Template hiện tại vào Thư viện để gán dùng chung cho nhiều website"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Lưu vào Thư viện
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleSaveForWebsite}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Lưu
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleBuildLocal}
            title="Xuất bài Approved + Grid + Trang Tin tức vào Local Static Folder và mở Live Server xem thử"
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Build Local
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handlePublishToBunny}
            title="Đẩy đồng loạt toàn bộ bài Approved/Published + Template + Grid + Trang Tin tức + sitemap.xml lên Bunny & Purge Cache"
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-600 to-pink-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:from-rose-700 hover:to-pink-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            Đẩy lên Bunny
          </button>
        </div>
      </div>

      {/* Save-to-Library inline drawer */}
      {showSaveAsModal && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-indigo-300 bg-indigo-50/70 p-3.5 shadow-xs">
          <div className="min-w-[200px] flex-1">
            <label className="text-[11px] font-bold text-indigo-950">Tên Template trong Thư viện *</label>
            <input
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder="VD: Elysian BĐS Luxury v1"
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="min-w-[220px] flex-1">
            <label className="text-[11px] font-bold text-indigo-950">Mô tả ngắn (tùy chọn)</label>
            <input
              value={saveAsDesc}
              onChange={(e) => setSaveAsDesc(e.target.value)}
              placeholder="VD: Layout 3 cột, card bo tròn, Archive phân trang"
              className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
            />
          </div>
          <button onClick={() => setShowSaveAsModal(false)} className="rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold">
            Hủy
          </button>
          <button onClick={handleSaveToLibrary} className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
            Xác nhận lưu
          </button>
        </div>
      )}

      {(busy || msg) && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
            msg.startsWith('Lỗi')
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : busy
                ? 'border-indigo-200 bg-indigo-50 text-indigo-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
          <span>{busy || msg}</span>
        </div>
      )}

      {/* Main Workspace Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        {/* Clean Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50/80 px-4 py-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
            <button
              onClick={() => setStudioTab('library')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                studioTab === 'library' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Library className="h-3.5 w-3.5" /> Thư viện &amp; Gán Website ({library.length})
            </button>
            <button
              onClick={() => {
                setStudioTab('preview');
                setPreviewNonce((n) => n + 1);
              }}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                studioTab === 'preview' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Xem thử Live
            </button>
            <button
              onClick={() => setStudioTab('source')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                studioTab === 'source' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Source HTML
            </button>
          </div>

          {/* Quick Preset & Tools Toggle on Preview/Source */}
          {studioTab !== 'library' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <select
                value={presetId}
                onChange={(e) => setPresetId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
              >
                <option value="elysian_biophilic">Preset: Elysian Biophilic</option>
                <option value="modern_magazine">Preset: Modern Magazine</option>
                <option value="real_estate_luxury">Preset: Real Estate Luxury</option>
                <option value="editorial_classic">Preset: Editorial Classic</option>
                <option value="compact_news">Preset: Compact News</option>
              </select>
              <select
                value={presetScope}
                onChange={(e) => setPresetScope(e.target.value as 'both' | 'post_only' | 'grid_only' | 'archive_only')}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
              >
                <option value="both">Tất cả</option>
                <option value="post_only">Chỉ Bài viết</option>
                <option value="grid_only">Chỉ Grid Card</option>
                <option value="archive_only">Chỉ Trang Tin tức</option>
              </select>
              <button
                disabled={Boolean(busy)}
                onClick={handleApplyPreset}
                className="rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Áp dụng
              </button>
              <button
                type="button"
                onClick={() => setShowAdvancedTools((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  showAdvancedTools
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Tách &amp; Cấu hình
                {showAdvancedTools ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Advanced Extraction & Settings Drawer */}
        {studioTab !== 'library' && showAdvancedTools && (
          <div className="space-y-3 border-b bg-slate-50/70 p-4 text-xs">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-6">
                <label className="text-[11px] font-bold text-slate-700">Thư mục Static Local (Header, Footer, CSS gốc)</label>
                <div className="flex gap-1.5">
                  <input
                    value={tpl.static_folder_path}
                    onChange={(e) => setTpl({ ...tpl, static_folder_path: e.target.value })}
                    placeholder="Nhập đường dẫn thư mục Static hoặc kéo từ Bunny ở tab Convert WP"
                    className="flex-1 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                  <input
                    value={samplePostPath}
                    onChange={(e) => setSamplePostPath(e.target.value)}
                    placeholder="Bài mẫu (tùy chọn)"
                    className="w-36 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    disabled={Boolean(busy)}
                    onClick={() => void handleExtract(false)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 font-bold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" /> Tách nhanh
                  </button>
                  <button
                    disabled={Boolean(busy)}
                    onClick={() => void handleExtract(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    🤖 AI Nhận diện
                  </button>
                  <button
                    disabled={Boolean(busy)}
                    onClick={handleAutoFixSlots}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Wrench className="h-3 w-3" /> Tự bổ sung Slot thiếu
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-6">
                <div className="col-span-2">
                  <label className="text-[11px] font-bold text-slate-700">Đường dẫn Trang Tin tức</label>
                  <input
                    value={tpl.archive_path}
                    onChange={(e) => setTpl({ ...tpl, archive_path: e.target.value })}
                    placeholder="/tin-tuc/"
                    className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700">Bài / trang</label>
                  <input
                    type="number"
                    min={3}
                    max={30}
                    value={tpl.archive_per_page || 9}
                    onChange={(e) => setTpl({ ...tpl, archive_per_page: Number(e.target.value) || 9 })}
                    className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700">Grid Home</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={tpl.home_grid_limit}
                    onChange={(e) => setTpl({ ...tpl, home_grid_limit: Number(e.target.value) || 6 })}
                    className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="text-[11px] font-bold text-slate-700">Bài liên quan</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={tpl.related_limit}
                    onChange={(e) => setTpl({ ...tpl, related_limit: Number(e.target.value) || 4 })}
                    className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
              </div>
            </div>

            {extractReport.length > 0 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-[11px] text-indigo-950">
                <FolderOpen className="mr-1 inline h-3.5 w-3.5" />
                <strong>Báo cáo:</strong> {extractReport.join(' | ')}
              </div>
            )}
          </div>
        )}

        {/* TAB 1: LIBRARY & WEBSITE ASSIGNMENTS */}
        {studioTab === 'library' && (
          <div className="space-y-6 p-5">
            {/* Block A: Website -> Template mapping */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">1. Gán Template theo từng Website</h2>
                <span className="text-[11px] text-slate-500">1 Template trong Thư viện có thể gán dùng chung cho nhiều Website</span>
              </div>
              <div className="mt-2.5 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Website</th>
                      <th className="px-3 py-2.5">Static Local</th>
                      <th className="px-3 py-2.5">Template đang dùng</th>
                      <th className="px-4 py-2.5 text-right">Mở thiết kế</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {websites.map((w) => {
                      const asgn = assignments.find((a) => a.website_id === w.website_id);
                      const curTplId = asgn?.active_template_id || 'TPL-NEWS01';
                      const isActiveRow = w.website_id === websiteId;
                      return (
                        <tr key={w.website_id} className={isActiveRow ? 'bg-indigo-50/40' : 'hover:bg-slate-50/70'}>
                          <td className="px-4 py-2.5">
                            <div className="font-bold text-slate-900">{w.website_name}</div>
                            <div className="font-mono text-[10px] text-slate-400">{w.website_id}</div>
                          </td>
                          <td className="max-w-[220px] truncate px-3 py-2.5 font-mono text-[11px]">
                            {asgn?.static_folder_path ? (
                              <span className="text-slate-600" title={asgn.static_folder_path}>
                                {asgn.static_folder_path}
                              </span>
                            ) : (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                                Preview qua Bunny CDN
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={library.some((t) => t.id === curTplId) ? curTplId : ''}
                              onChange={(e) => {
                                if (e.target.value) void handleAssignTemplate(w.website_id, e.target.value);
                              }}
                              className="w-full max-w-[250px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                            >
                              {!library.some((t) => t.id === curTplId) && (
                                <option value="">Custom riêng (chưa lưu Thư viện)</option>
                              )}
                              {library.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                onClick={() => {
                                  setWebsiteId(w.website_id);
                                  setStudioTab('preview');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                <Eye className="h-3 w-3" /> Xem thử
                              </button>
                              <button
                                onClick={() => {
                                  setWebsiteId(w.website_id);
                                  setStudioTab('source');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Code2 className="h-3 w-3" /> Source
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Block B: Saved Templates Library */}
            <div>
              <h2 className="text-sm font-bold text-slate-900">2. Thư viện Template dùng chung ({library.length})</h2>
              <div className="mt-2.5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {library.map((item) => {
                  const isCurrent = tpl.active_template_id === item.id;
                  const usedSites = item.used_by_websites || [];
                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                        isCurrent ? 'border-indigo-400 bg-indigo-50/30 ring-1 ring-indigo-200' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{item.name}</div>
                            <div className="font-mono text-[10px] text-slate-400">{item.id}</div>
                          </div>
                          {item.id !== 'TPL-NEWS01' && (
                            <button
                              onClick={() => void handleDeleteSaved(item.id, item.name)}
                              title="Xóa khỏi Thư viện"
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-500">
                          {item.description || 'Bộ mẫu gồm Post + Card + Home Grid + Trang Tin tức.'}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-1 text-[10px]">
                          <span className="font-semibold text-slate-500">Đang gán ({usedSites.length}):</span>
                          {usedSites.length > 0 ? (
                            usedSites.map((sid) => (
                              <span
                                key={sid}
                                className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200"
                              >
                                {sid}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-400">Chưa gán</span>
                          )}
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
                        <span className="text-slate-400">{item.updated_at.slice(0, 10)}</span>
                        <button
                          onClick={() => void handleAssignTemplate(websiteId, item.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Gán cho {websiteId}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LIVE PREVIEW WITH RESPONSIVE DEVICE SWITCHER */}
        {studioTab === 'preview' && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-4 py-2 text-xs">
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setPreviewTarget('post')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'post' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Bài viết (+ Related)
                </button>
                <button
                  onClick={() => setPreviewTarget('home')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'home' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Trang chủ (+ Grid)
                </button>
                <button
                  onClick={() => setPreviewTarget('archive')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'archive' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Trang Tin tức ({tpl.archive_path || '/tin-tuc/'})
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    onClick={() => setPreviewDevice('desktop')}
                    title="Desktop (100%)"
                    className={`rounded-md p-1 ${previewDevice === 'desktop' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setPreviewDevice('tablet')}
                    title="Tablet (768px)"
                    className={`rounded-md p-1 ${previewDevice === 'tablet' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                  >
                    <Tablet className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setPreviewDevice('mobile')}
                    title="Mobile (390px)"
                    className={`rounded-md p-1 ${previewDevice === 'mobile' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  onClick={() => setPreviewNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  <RefreshCw className="h-3 w-3" /> Làm mới
                </button>
              </div>
            </div>
            <div className="flex h-[74vh] w-full justify-center overflow-x-auto bg-slate-200/70 p-2">
              <iframe
                key={previewUrl}
                src={previewUrl}
                title="Template Live Preview"
                className={`h-full ${previewWidthClass} rounded-lg border border-slate-300 bg-white shadow-sm transition-all`}
              />
            </div>
          </div>
        )}

        {/* TAB 3: SOURCE EDITOR */}
        {studioTab === 'source' && (
          <div>
            <div className="flex flex-wrap items-center gap-1.5 border-b bg-white px-4 py-2 text-xs font-semibold">
              {(
                [
                  ['post', 'post.template.html'],
                  ['card', 'card.template.html'],
                  ['home', 'home.template.html'],
                  ['archive', 'archive.template.html']
                ] as Array<[SourceFileTab, string]>
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setSourceTab(k)}
                  className={`rounded-lg px-3 py-1.5 font-mono text-[11px] ${
                    sourceTab === k ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12">
              <div className="border-b bg-slate-50/70 p-4 lg:col-span-3 lg:border-r lg:border-b-0">
                <div className="text-xs font-bold text-slate-800">Placeholder Slots (Click để copy)</div>
                <div className="mt-2.5 space-y-1.5">
                  {PLACEHOLDERS[sourceTab].map((p) => (
                    <button
                      key={p.tag}
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(p.tag);
                        setMsg(`Đã copy ${p.tag} — dán (Ctrl+V) vào khung code bên phải.`);
                      }}
                      className="block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:border-indigo-400"
                    >
                      <div className="font-mono text-[11px] font-bold text-indigo-700">{p.tag}</div>
                      <div className="text-[10px] text-slate-500">{p.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
              <div className="p-4 lg:col-span-9">
                <textarea
                  value={activeSourceValue}
                  onChange={(e) => updateActiveSource(e.target.value)}
                  spellCheck={false}
                  className="h-[68vh] w-full rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
