import { useCallback, useEffect, useState } from 'react';
import { Code2, Eye, FolderOpen, Hammer, LayoutTemplate, Loader2, Save, Sparkles, Wrench } from 'lucide-react';
import type { WebsiteTemplateRecord } from '../../../server/services/templates.js';
import { api, type WebsiteWithStats } from '../api.js';

interface Props {
  websites: WebsiteWithStats[];
}

type StudioTab = 'preview' | 'source';
type SourceFileTab = 'post' | 'card' | 'home';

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
    { tag: '{{RELATED_POSTS}}', desc: 'Khối danh sách Bài viết liên quan' }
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
  ]
};

export function TemplateStudioView({ websites }: Props) {
  const [websiteId, setWebsiteId] = useState(websites[0]?.website_id || '');
  const [tpl, setTpl] = useState<WebsiteTemplateRecord | null>(null);
  const [samplePostPath, setSamplePostPath] = useState('');
  const [presetId, setPresetId] = useState('modern_magazine');
  const [presetScope, setPresetScope] = useState<'both' | 'post_only' | 'grid_only'>('both');
  const [studioTab, setStudioTab] = useState<StudioTab>('preview');
  const [previewTarget, setPreviewTarget] = useState<'post' | 'home'>('post');
  const [sourceTab, setSourceTab] = useState<SourceFileTab>('post');
  const [previewNonce, setPreviewNonce] = useState(1);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [extractReport, setExtractReport] = useState<string[]>([]);

  const loadTemplate = useCallback(async (id: string) => {
    if (!id) return;
    const res = await api.getTemplate(id);
    setTpl(res.template);
    setPreviewNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (websiteId) void loadTemplate(websiteId);
  }, [websiteId, loadTemplate]);

  if (!tpl) return <div className="p-8 text-sm text-slate-500">Đang tải Template Studio...</div>;

  async function handleSave() {
    if (!tpl) return;
    setBusy('Đang lưu Template...');
    setMsg('');
    try {
      const res = await api.saveTemplate(websiteId, tpl);
      setTpl(res.template);
      setPreviewNonce((n) => n + 1);
      setMsg('Đã lưu Template! Khung Xem thử đã tự động cập nhật.');
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleExtract(useAi: boolean) {
    if (!tpl || !tpl.static_folder_path.trim()) {
      setMsg('Lỗi: Hãy nhập đường dẫn Thư mục Static Local trước khi tách Template.');
      return;
    }
    setBusy(
      useAi
        ? '🤖 AI đang phân tích cấu trúc DOM (Elementor / Flatsome / Divi / Custom) & tách Template...'
        : 'Đang quét nhanh Folder Static & tách Post / Card / Home Template...'
    );
    setMsg('');
    try {
      const res = await api.extractTemplate(websiteId, tpl.static_folder_path, samplePostPath, useAi);
      setTpl(res.template);
      setExtractReport(res.report);
      setPreviewNonce((n) => n + 1);
      setMsg(`Tách Template thành công! Bài mẫu đã dùng: ${res.samplePostUsed || '(không có)'}.`);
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
      setPreviewNonce((n) => n + 1);
      setMsg('Đã áp dụng Preset (giữ nguyên Header, Footer & CSS màu sắc gốc của website)!');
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

  async function handleBuildLocal() {
    if (!tpl) return;
    if (!confirm(`Build toàn bộ bài viết, Grid trang chủ, posts-index.json & sitemap.xml vào thư mục:\n${tpl.static_folder_path}?`)) {
      return;
    }
    setBusy('Đang Build Static Site cục bộ (Bài viết + Related Posts + Grid Trang chủ)...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.buildLocalStatic(websiteId);
      setMsg(
        `Build Local THÀNH CÔNG! Đã xuất ${res.build.articleCount} bài viết (${res.build.writtenFiles.length} file gồm index.html, posts-index.json, sitemap.xml) vào ${res.build.outDir}`
      );
    } catch (err) {
      setMsg(`Lỗi Build Local: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  const activeSourceValue =
    sourceTab === 'post' ? tpl.post_template_html : sourceTab === 'card' ? tpl.card_template_html : tpl.home_template_html;

  function updateActiveSource(val: string) {
    if (!tpl) return;
    if (sourceTab === 'post') setTpl({ ...tpl, post_template_html: val });
    else if (sourceTab === 'card') setTpl({ ...tpl, card_template_html: val });
    else setTpl({ ...tpl, home_template_html: val });
  }

  const previewUrl = `/api/templates/${encodeURIComponent(websiteId)}/preview/${previewTarget}?v=${previewNonce}`;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <LayoutTemplate className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Template Studio &amp; Local Static Builder</h1>
            <p className="text-xs text-slate-500">
              Chọn template riêng cho từng website, tách tự động từ Folder Static WP, xem thử live, chỉnh sửa HTML thủ công và build toàn bộ site cục bộ.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={Boolean(busy)}
            onClick={handleAutoFixSlots}
            title="Kiểm tra 3 file Template và tự động chèn các slot còn thiếu ({{SEO_HEAD}}, {{POST_TITLE}}, {{POST_CONTENT}}, {{RELATED_POSTS}}, {{NEWS_GRID_CARDS}}, {{CARD_*}})"
            className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <Wrench className="h-3.5 w-3.5" /> Tự bổ sung Slot thiếu
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Lưu Template
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleBuildLocal}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
          >
            <Hammer className="h-3.5 w-3.5" /> Build Local Static Site
          </button>
        </div>
      </div>

      {/* Config Card */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs lg:grid-cols-12">
        <div className="lg:col-span-3">
          <label className="text-xs font-bold text-slate-700">1. Chọn Website</label>
          <select
            value={websiteId}
            onChange={(e) => setWebsiteId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
          >
            {websites.map((w) => (
              <option key={w.website_id} value={w.website_id}>
                {w.website_name} ({w.website_id})
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-slate-400">Mỗi website có bộ 3 file Template độc lập riêng.</p>
        </div>

        <div className="lg:col-span-3">
          <label className="text-xs font-bold text-slate-700">2. Chế độ Template</label>
          <select
            value={tpl.template_mode}
            onChange={(e) => setTpl({ ...tpl, template_mode: e.target.value as 'NEWS01' | 'custom_wp' })}
            className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
          >
            <option value="custom_wp">Custom WP Template (Giữ 100% giao diện WP cũ)</option>
            <option value="NEWS01">NEWS01 (Mẫu mặc định gọn nhẹ của PostCMS)</option>
          </select>
          <p className="mt-1 text-[11px] text-slate-400">Chọn Custom WP để dùng giao diện tách từ Folder Static.</p>
        </div>

        <div className="lg:col-span-4">
          <label className="text-xs font-bold text-slate-700">3. Thư mục Static Local (đã convert từ WP)</label>
          <div className="mt-1 flex gap-2">
            <input
              value={tpl.static_folder_path}
              onChange={(e) => setTpl({ ...tpl, static_folder_path: e.target.value })}
              placeholder="D:\ConvertedSites\my-site"
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs"
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <input
              value={samplePostPath}
              onChange={(e) => setSamplePostPath(e.target.value)}
              placeholder="Bài mẫu (tùy chọn, VD: bai-viet-1/index.html)"
              className="min-w-[160px] flex-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px]"
            />
            <button
              disabled={Boolean(busy)}
              onClick={() => void handleExtract(false)}
              title="Tách nhanh bằng Rule đa Builder (0 token AI)"
              className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-900 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Tách nhanh
            </button>
            <button
              disabled={Boolean(busy)}
              onClick={() => void handleExtract(true)}
              title="Dùng AI phân tích cây DOM của bất kỳ Builder WP nào để gắn đúng slot {{POST_CONTENT}}, {{NEWS_GRID_CARDS}}, {{RELATED_POSTS}}"
              className="flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              🤖 AI Nhận diện
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 lg:col-span-2">
          <div>
            <label className="text-[11px] font-bold text-slate-700">Số bài Trang chủ</label>
            <input
              type="number"
              min={1}
              max={30}
              value={tpl.home_grid_limit}
              onChange={(e) => setTpl({ ...tpl, home_grid_limit: Number(e.target.value) || 6 })}
              className="mt-1 w-full rounded-lg border px-2.5 py-2 text-xs font-semibold"
            />
          </div>
          <div>
            <label className="text-[11px] font-bold text-slate-700">Số bài Liên quan</label>
            <input
              type="number"
              min={1}
              max={12}
              value={tpl.related_limit}
              onChange={(e) => setTpl({ ...tpl, related_limit: Number(e.target.value) || 4 })}
              className="mt-1 w-full rounded-lg border px-2.5 py-2 text-xs font-semibold"
            />
          </div>
          <p className="col-span-2 text-[10px] text-slate-400">Số lượng Card bơm vào Grid Trang chủ &amp; Related Posts.</p>
        </div>

        {/* Preset Layout Picker (Keeps Website's Original Header, Footer & Brand Colors from Static Folder) */}
        <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4 lg:col-span-12">
          <div className="min-w-[260px] flex-1">
            <label className="text-xs font-bold text-slate-700">
              4. Chọn Preset cấu trúc có sẵn (Giữ nguyên Header, Footer &amp; màu sắc từ thư mục Static)
            </label>
            <select
              value={presetId}
              onChange={(e) => setPresetId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              <option value="modern_magazine">Modern Magazine — Tạp chí hiện đại (Grid 3 cột bo tròn + Bài viết 880px)</option>
              <option value="real_estate_luxury">Real Estate Luxury — Bất động sản sang trọng (Badge màu chủ đạo + Ảnh lớn)</option>
              <option value="editorial_classic">Editorial Classic — Báo điện tử (Danh sách ngang ảnh trái – chữ phải)</option>
              <option value="compact_news">Compact News — Điểm tin gọn nhẹ (Grid 4 cột nhỏ gọn)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700">Phạm vi áp dụng</label>
            <select
              value={presetScope}
              onChange={(e) => setPresetScope(e.target.value as 'both' | 'post_only' | 'grid_only')}
              className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
            >
              <option value="both">Cả Bài viết + Grid Loop Card</option>
              <option value="post_only">Chỉ thay cấu trúc trang Bài viết</option>
              <option value="grid_only">Chỉ thay mẫu Grid Loop Card</option>
            </select>
          </div>
          <button
            disabled={Boolean(busy)}
            onClick={handleApplyPreset}
            title="Áp dụng bố cục Preset nhưng giữ nguyên 100% <head> CSS, màu chủ đạo, Header và Footer từ thư mục Static của website"
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
          >
            🎨 Áp dụng Preset vào Khung Static
          </button>
        </div>
      </div>

      {msg && (
        <div className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${msg.startsWith('Lỗi') ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
          {msg}
        </div>
      )}

      {extractReport.length > 0 && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-900">
          <div className="flex items-center gap-1.5 font-bold">
            <FolderOpen className="h-4 w-4" /> Kết quả nhận diện Builder &amp; Tách Template:
          </div>
          <ul className="mt-1 list-disc pl-5 text-[11px]">
            {extractReport.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Main Studio Workspace: Preview vs Source Editor */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-4 py-2.5">
          <div className="flex rounded-lg border bg-white p-0.5 text-xs font-semibold">
            <button
              onClick={() => {
                setStudioTab('preview');
                setPreviewNonce((n) => n + 1);
              }}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 ${
                studioTab === 'preview' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Xem thử giao diện (Live Preview)
            </button>
            <button
              onClick={() => setStudioTab('source')}
              className={`flex items-center gap-1.5 rounded-md px-3.5 py-1.5 ${
                studioTab === 'source' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" /> Xem Source &amp; Sửa thủ công
            </button>
          </div>

          {studioTab === 'preview' ? (
            <div className="flex items-center gap-2 text-xs">
              <button
                onClick={() => setPreviewTarget('post')}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  previewTarget === 'post' ? 'bg-indigo-600 text-white' : 'border bg-white text-slate-700'
                }`}
              >
                Trang Bài Viết (+ Related Posts)
              </button>
              <button
                onClick={() => setPreviewTarget('home')}
                className={`rounded-lg px-3 py-1.5 font-semibold ${
                  previewTarget === 'home' ? 'bg-indigo-600 text-white' : 'border bg-white text-slate-700'
                }`}
              >
                Trang Chủ (+ Grid Loop Cards)
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {(
                [
                  ['post', 'post.template.html'],
                  ['card', 'card.template.html'],
                  ['home', 'home.template.html']
                ] as Array<[SourceFileTab, string]>
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setSourceTab(k)}
                  className={`rounded-lg px-3 py-1.5 font-mono text-[11px] ${
                    sourceTab === k ? 'bg-indigo-600 text-white' : 'border bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        {studioTab === 'preview' ? (
          <div className="h-[68vh] w-full bg-slate-100">
            <iframe
              key={previewUrl}
              src={previewUrl}
              title="Template Live Preview"
              className="h-full w-full border-0 bg-white"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="border-b bg-slate-50/70 p-4 lg:col-span-3 lg:border-r lg:border-b-0">
              <div className="text-xs font-bold text-slate-800">Placeholder Slots khả dụng</div>
              <p className="mt-0.5 text-[11px] text-slate-500">Click để copy nhanh và dán vào đúng vị trí trong HTML:</p>
              <div className="mt-3 space-y-1.5">
                {PLACEHOLDERS[sourceTab].map((p) => (
                  <button
                    key={p.tag}
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(p.tag);
                      setMsg(`Đã copy ${p.tag} — bạn có thể dán (Ctrl+V) vào khung code bên phải.`);
                    }}
                    className="block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left transition hover:border-indigo-400"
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
        )}
      </div>
    </div>
  );
}
