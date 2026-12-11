import { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Code2,
  ExternalLink,
  Eye,
  FolderOpen,
  LayoutTemplate,
  Library,
  Loader2,
  Rocket,
  Save,
  Sparkles,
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
    { tag: '{{ARCHIVE_TITLE}}', desc: 'Tiêu đề H1 trang Tin tức (vd: Tin tức & Cập nhật)' },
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
  const [sourceTab, setSourceTab] = useState<SourceFileTab>('post');
  const [previewNonce, setPreviewNonce] = useState(1);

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
      setMsg(`Đã lưu Template cho website "${websiteId}"! Khung Xem thử đã cập nhật.`);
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
      setMsg(`Đã lưu "${res.template.name}" vào Thư viện Template & gán cho website "${websiteId}"!`);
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
      setMsg(`Website "${targetSiteId}" đã chuyển sang sử dụng Template "${chosen?.name || templateId}"!`);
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
    setBusy(useAi ? '🤖 AI đang phân tích DOM & tách Template...' : 'Đang tách nhanh từ Folder Static...');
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
    setBusy('Đang ghép Preset vào Header, Footer & màu sắc gốc của thư mục Static...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.applyTemplatePreset(websiteId, presetId, presetScope);
      setTpl(res.template);
      setExtractReport(res.report);
      setStudioTab('preview');
      setPreviewNonce((n) => n + 1);
      setMsg('Đã áp dụng Preset (giữ nguyên Header, Footer, màu sắc & tự căn padding-top Header)!');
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
        `Cập nhật TOÀN BỘ bài viết đã duyệt/đã xuất bản + Trang chủ Grid + Sitemap của "${websiteId}" lên Bunny Storage Live theo Template hiện tại?`
      )
    ) {
      return;
    }
    setBusy(`Đang render & đẩy toàn bộ site "${websiteId}" lên Bunny Storage Live + Purge Cache...`);
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.publishTemplateToBunny(websiteId);
      setMsg(
        `Đã cập nhật Bunny Live THÀNH CÔNG! Đã render ${res.result.articleCount} bài (${res.result.uploadedCount} file gồm bài viết + Related Posts + index.html + sitemap.xml)` +
          (res.result.cdnPurged ? ' · Đã tự động Purge Cache CDN!' : '')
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
      setMsg('Lỗi: Chưa nhập "Thư mục Static Local" cho website này.');
      return;
    }
    setBusy('Đang Build Local Static (bài Approved + Grid + Trang Tin tức + tải ảnh /media/) & mở Live Server...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.buildLocalStatic(websiteId);
      const prev = await api.startStaticPreview(res.build.outDir);
      const imgNote = res.build.downloadedImagesCount ? `, tải ${res.build.downloadedImagesCount} ảnh /media/` : '';
      setMsg(
        `Build Local THÀNH CÔNG! Xuất ${res.build.articleCount} bài (${res.build.writtenFiles.length} file${imgNote}) vào ${res.build.outDir} · Đã mở Live Server tại ${prev.preview.url}`
      );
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
    (tpl.active_template_id === 'CUSTOM' ? 'Custom (chưa lưu vào Thư viện)' : tpl.active_template_id);
  const previewUrl = `/api/templates/${encodeURIComponent(websiteId)}/preview/${previewTarget}?v=${previewNonce}`;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <LayoutTemplate className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Template Studio &amp; Thư viện Template</h1>
            <p className="text-xs text-slate-500">
              Quản lý thư viện Template dùng chung, xem website nào đang dùng mẫu nào, tách/ghép Preset giữ nguyên Header &amp; Footer Static và xem thử live.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={Boolean(busy)}
            onClick={() => {
              setSaveAsName(`${websiteId} Template`);
              setShowSaveAsModal(true);
            }}
            title="Lưu bộ 3 file Template hiện tại thành 1 mẫu đặt tên trong Thư viện để dùng lại cho nhiều website"
            className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Lưu vào Thư viện
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleSaveForWebsite}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Lưu cho {websiteId}
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleBuildLocal}
            title="Xuất toàn bộ bài Approved/Published + Grid trang chủ + Trang Tin tức + ảnh /media/ vào Local Static Folder và tự mở Live Server (127.0.0.1:4173) xem thử"
            className="flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-50"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Build Local &amp; Xem thử
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handlePublishToBunny}
            title="Đẩy đồng loạt toàn bộ bài Approved/Published + ảnh /media/ + Grid trang chủ + Trang Tin tức + sitemap.xml theo Template này lên Bunny Storage & Purge Cache (không đụng /wp-content/)"
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:from-rose-700 hover:to-pink-700 disabled:opacity-50"
          >
            <Rocket className="h-3.5 w-3.5" /> Đẩy toàn bộ bài &amp; Template lên Bunny
          </button>
        </div>
      </div>

      {/* Save-to-Library inline modal */}
      {showSaveAsModal && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-indigo-300 bg-indigo-50/70 p-4 shadow-xs">
          <div className="min-w-[220px] flex-1">
            <label className="text-xs font-bold text-indigo-950">Tên Template trong Thư viện *</label>
            <input
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder="VD: Elysian BĐS Luxury v1"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <div className="min-w-[240px] flex-1">
            <label className="text-xs font-bold text-indigo-950">Ghi chú mô tả (tùy chọn)</label>
            <input
              value={saveAsDesc}
              onChange={(e) => setSaveAsDesc(e.target.value)}
              placeholder="VD: Header Elementor xanh lá + Grid 3 cột BĐS"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-xs"
            />
          </div>
          <button onClick={() => setShowSaveAsModal(false)} className="rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold">
            Hủy
          </button>
          <button onClick={handleSaveToLibrary} className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-700">
            Xác nhận lưu
          </button>
        </div>
      )}

      {msg && (
        <div className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${msg.startsWith('Lỗi') ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
          {msg}
        </div>
      )}

      {/* Main 3-Tab Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        {/* Tabs Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-4 py-2.5">
          <div className="flex rounded-lg border bg-white p-0.5 text-xs font-semibold">
            <button
              onClick={() => setStudioTab('library')}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 ${
                studioTab === 'library' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Library className="h-3.5 w-3.5" /> Thư viện &amp; Website đang dùng ({library.length})
            </button>
            <button
              onClick={() => {
                setStudioTab('preview');
                setPreviewNonce((n) => n + 1);
              }}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 ${
                studioTab === 'preview' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Xem thử giao diện ({websiteId})
            </button>
            <button
              onClick={() => setStudioTab('source')}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 ${
                studioTab === 'source' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Source &amp; Sửa thủ công
            </button>
          </div>

          {/* Active Website Switcher */}
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-500">Website đang thiết kế:</span>
            <select
              value={websiteId}
              onChange={(e) => setWebsiteId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
            >
              {websites.map((w) => (
                <option key={w.website_id} value={w.website_id}>
                  {w.website_name} ({w.website_id})
                </option>
              ))}
            </select>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              Đang dùng: {activeTplName}
            </span>
          </div>
        </div>

        {/* TAB 1: LIBRARY & WEBSITE ASSIGNMENTS */}
        {studioTab === 'library' && (
          <div className="space-y-6 p-6">
            {/* Block A: Which website uses which template */}
            <div>
              <h2 className="text-sm font-bold text-slate-900">1. Bảng gán Template theo từng Website</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Xem chính xác website nào đang sử dụng template nào — đổi nhanh sang bất kỳ template đã lưu nào trong Thư viện chỉ bằng 1 click.
              </p>
              <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Website</th>
                      <th className="px-3 py-2.5">Thư mục Static Local</th>
                      <th className="px-3 py-2.5">Template đang sử dụng (Chọn để đổi ngay)</th>
                      <th className="px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {websites.map((w) => {
                      const asgn = assignments.find((a) => a.website_id === w.website_id);
                      const curTplId = asgn?.active_template_id || 'TPL-NEWS01';
                      return (
                        <tr key={w.website_id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{w.website_name}</div>
                            <div className="font-mono text-[11px] text-slate-400">{w.website_id}</div>
                          </td>
                          <td className="max-w-xs truncate px-3 py-3 font-mono text-[11px] text-slate-600">
                            {asgn?.static_folder_path || <span className="text-slate-400">(Chưa gán thư mục Static)</span>}
                          </td>
                          <td className="px-3 py-3">
                            <select
                              value={library.some((t) => t.id === curTplId) ? curTplId : ''}
                              onChange={(e) => {
                                if (e.target.value) void handleAssignTemplate(w.website_id, e.target.value);
                              }}
                              className="w-full max-w-xs rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                            >
                              {!library.some((t) => t.id === curTplId) && (
                                <option value="">Custom riêng (chưa lưu vào Thư viện)</option>
                              )}
                              {library.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => {
                                setWebsiteId(w.website_id);
                                setStudioTab('preview');
                              }}
                              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              Mở Studio &amp; Xem thử
                            </button>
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
              <h2 className="text-sm font-bold text-slate-900">2. Thư viện Template đã lưu ({library.length})</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Các bộ Template (gồm Post + Card + Home) đã được bạn thiết kế và lưu lại để áp dụng cho nhiều website.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {library.map((item) => {
                  const isCurrent = tpl.active_template_id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-4 transition ${
                        isCurrent ? 'border-indigo-400 bg-indigo-50/30 ring-1 ring-indigo-200' : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{item.name}</div>
                          <div className="font-mono text-[10px] text-slate-400">{item.id}</div>
                        </div>
                        {item.id !== 'TPL-NEWS01' && (
                          <button
                            onClick={() => void handleDeleteSaved(item.id, item.name)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-500">
                        {item.description || 'Không có mô tả.'}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="font-semibold text-slate-500">Đang dùng bởi:</span>
                        {item.used_by_websites && item.used_by_websites.length > 0 ? (
                          item.used_by_websites.map((sid) => (
                            <span key={sid} className="rounded-full bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 ring-1 ring-emerald-200">
                              {sid}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400">Chưa gán</span>
                        )}
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px]">
                        <span className="text-slate-400">Cập nhật: {item.updated_at.slice(0, 10)}</span>
                        <button
                          onClick={() => void handleAssignTemplate(websiteId, item.id)}
                          className="flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-slate-800"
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

        {/* DESIGNER CONTROLS BAR (visible on Preview & Source tabs) */}
        {studioTab !== 'library' && (
          <div className="space-y-3 border-b bg-slate-50/70 p-4 text-xs">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <label className="text-[11px] font-bold text-slate-700">Thư mục Static Local (chứa Header, Footer, CSS gốc)</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    value={tpl.static_folder_path}
                    onChange={(e) => setTpl({ ...tpl, static_folder_path: e.target.value })}
                    placeholder="D:\StaticPress\dist\Elysian static"
                    className="flex-1 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                  />
                  <input
                    value={samplePostPath}
                    onChange={(e) => setSamplePostPath(e.target.value)}
                    placeholder="Bài mẫu (tùy chọn)"
                    className="w-36 rounded-lg border bg-white px-2 py-1.5 font-mono text-[11px]"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button
                    disabled={Boolean(busy)}
                    onClick={() => void handleExtract(false)}
                    className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 font-bold text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />} Tách nhanh
                  </button>
                  <button
                    disabled={Boolean(busy)}
                    onClick={() => void handleExtract(true)}
                    className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    🤖 AI Nhận diện
                  </button>
                  <button
                    disabled={Boolean(busy)}
                    onClick={handleAutoFixSlots}
                    className="flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Wrench className="h-3 w-3" /> Tự bổ sung Slot thiếu
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5">
                <label className="text-[11px] font-bold text-slate-700">
                  Preset có sẵn (Giữ nguyên Header, Footer &amp; màu chủ đạo từ Static)
                </label>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <select
                    value={presetId}
                    onChange={(e) => setPresetId(e.target.value)}
                    className="flex-1 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="elysian_biophilic">Elysian Biophilic Luxury (Chuẩn Elysian)</option>
                    <option value="modern_magazine">Modern Magazine (3 cột bo tròn)</option>
                    <option value="real_estate_luxury">Real Estate Luxury (BĐS sang trọng)</option>
                    <option value="editorial_classic">Editorial Classic (Báo điện tử ngang)</option>
                    <option value="compact_news">Compact News (4 cột gọn nhẹ)</option>
                  </select>
                  <select
                    value={presetScope}
                    onChange={(e) => setPresetScope(e.target.value as 'both' | 'post_only' | 'grid_only' | 'archive_only')}
                    className="rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value="both">Tất cả (Post + Grid + Trang Tin tức)</option>
                    <option value="post_only">Chỉ Bài viết</option>
                    <option value="grid_only">Chỉ Grid Card</option>
                    <option value="archive_only">Chỉ Trang Tin tức (Archive)</option>
                  </select>
                  <button
                    disabled={Boolean(busy)}
                    onClick={handleApplyPreset}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    🎨 Áp dụng Preset
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-bold text-slate-600">
                      Đường dẫn Trang Tin tức (vd <code>/tin-tuc/</code>, <code>/news/</code>, <code>/blog/</code> — để trống để tắt)
                    </label>
                    <input
                      value={tpl.archive_path}
                      onChange={(e) => setTpl({ ...tpl, archive_path: e.target.value })}
                      placeholder="/tin-tuc/"
                      className="mt-0.5 w-full rounded-lg border bg-white px-2.5 py-1 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-600">Số bài / trang Archive</label>
                    <input
                      type="number"
                      min={3}
                      max={30}
                      value={tpl.archive_per_page || 9}
                      onChange={(e) => setTpl({ ...tpl, archive_per_page: Number(e.target.value) || 9 })}
                      className="mt-0.5 w-full rounded-lg border bg-white px-2 py-1 text-xs font-semibold"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 lg:col-span-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-700">Grid Trang chủ</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={tpl.home_grid_limit}
                    onChange={(e) => setTpl({ ...tpl, home_grid_limit: Number(e.target.value) || 6 })}
                    className="mt-1 w-full rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700">Bài liên quan</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={tpl.related_limit}
                    onChange={(e) => setTpl({ ...tpl, related_limit: Number(e.target.value) || 4 })}
                    className="mt-1 w-full rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                  />
                </div>
              </div>
            </div>

            {extractReport.length > 0 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-950">
                <span className="font-bold">
                  <FolderOpen className="mr-1 inline h-3.5 w-3.5" /> Báo cáo:
                </span>{' '}
                {extractReport.join(' | ')}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE PREVIEW */}
        {studioTab === 'preview' && (
          <div>
            <div className="flex items-center justify-between border-b bg-white px-4 py-2 text-xs">
              <div className="flex gap-2">
                <button
                  onClick={() => setPreviewTarget('post')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'post' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700'
                  }`}
                >
                  Trang Bài Viết (+ Related Posts Grid)
                </button>
                <button
                  onClick={() => setPreviewTarget('home')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'home' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700'
                  }`}
                >
                  Trang Chủ (+ Grid Loop Cards)
                </button>
                <button
                  onClick={() => setPreviewTarget('archive')}
                  className={`rounded-lg px-3 py-1 font-semibold ${
                    previewTarget === 'archive' ? 'bg-indigo-600 text-white' : 'border bg-slate-50 text-slate-700'
                  }`}
                >
                  Trang Tin Tức tổng hợp ({tpl.archive_path || '/tin-tuc/'})
                </button>
              </div>
              <button
                onClick={() => setPreviewNonce((n) => n + 1)}
                className="rounded border px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                Làm mới Preview
              </button>
            </div>
            <div className="h-[68vh] w-full bg-slate-100">
              <iframe key={previewUrl} src={previewUrl} title="Template Live Preview" className="h-full w-full border-0 bg-white" />
            </div>
          </div>
        )}

        {/* TAB 3: SOURCE EDITOR */}
        {studioTab === 'source' && (
          <div>
            <div className="flex items-center gap-1.5 border-b bg-white px-4 py-2 text-xs font-semibold">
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
                  className="h-[60vh] w-full rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
