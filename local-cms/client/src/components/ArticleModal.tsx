import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, FileJson, Image as ImageIcon, RefreshCw, Save, Search, Sparkles, X } from 'lucide-react';
import type { ArticleRecord } from '../../../server/types.js';
import { REWRITE_TONES } from '../../../server/types.js';
import { api } from '../api.js';

interface Props {
  article: ArticleRecord;
  onClose: () => void;
  onUpdated: (a: ArticleRecord) => void;
}

type TabKey = 'content' | 'seo' | 'images' | 'preview' | 'json';

export function ArticleModal({ article, onClose, onUpdated }: Props) {
  const [form, setForm] = useState<ArticleRecord>(article);
  const [tab, setTab] = useState<TabKey>('content');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [universalJson, setUniversalJson] = useState<string>('');

  useEffect(() => {
    setForm(article);
  }, [article]);

  async function runAction(label: string, fn: () => Promise<ArticleRecord | void>) {
    setBusy(label);
    setMsg('');
    try {
      const updated = await fn();
      if (updated) {
        setForm(updated);
        onUpdated(updated);
      }
      setMsg(`Hoàn tất: ${label}`);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function saveChanges() {
    await runAction('Lưu bài viết', async () => {
      const res = await api.updateArticle(form.website_id, form.article_id, {
        title: form.title,
        slug: form.slug,
        excerpt: form.excerpt,
        category: form.category,
        tags: form.tags,
        author: form.author,
        editorial_status: form.editorial_status,
        rewrite_mode: form.rewrite_mode,
        rewrite_tone: form.rewrite_tone,
        blocks_json: form.blocks_json,
        seo_title: form.seo_title,
        meta_description: form.meta_description,
        focus_keyphrase: form.focus_keyphrase,
        keyphrase_synonyms: form.keyphrase_synonyms,
        canonical: form.canonical,
        schema_type: form.schema_type,
        breadcrumb_title: form.breadcrumb_title,
        original_image_url: form.original_image_url,
        featured_image_path: form.featured_image_path,
        image_filename: form.image_filename,
        image_alt: form.image_alt,
        image_caption: form.image_caption
      });
      return res.article;
    });
  }

  async function loadJsonTab() {
    setTab('json');
    try {
      const res = await api.getUniversalJson(form.website_id, form.article_id);
      setUniversalJson(JSON.stringify(res.json, null, 2));
    } catch (err) {
      setUniversalJson(String(err));
    }
  }

  const blocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
  const candidates = safeParse<Array<{ url: string; alt?: string; caption?: string }>>(form.candidate_images_json, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b bg-slate-900 px-5 py-3 text-white">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-blue-600 px-2 py-0.5 text-xs font-bold">{form.article_id}</span>
              <span className="text-xs text-slate-300">{form.website_id}</span>
              <span className="rounded bg-slate-700 px-2 py-0.5 text-xs uppercase">{form.editorial_status}</span>
            </div>
            <h2 className="mt-1 line-clamp-1 text-sm font-semibold">{form.title || form.source_url}</h2>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick AI Action Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-5 py-2.5 text-xs">
          <button
            disabled={Boolean(busy)}
            onClick={() =>
              runAction('Chạy AI trọn gói (Extract → Viết → SEO → Validate)', async () => {
                setBusy('1/4 Extract Source...');
                await api.extractArticle(form.website_id, form.article_id);
                setBusy('2/4 Generate Article...');
                await api.generateArticle(form.website_id, form.article_id, {
                  rewriteMode: form.rewrite_mode,
                  tone: form.rewrite_tone
                });
                setBusy('3/4 Generate SEO...');
                await api.generateSeo(form.website_id, form.article_id);
                setBusy('4/4 Validate...');
                return (await api.validateArticle(form.website_id, form.article_id)).article;
              })
            }
            className="flex items-center gap-1 rounded bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" /> Chạy AI trọn gói
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={() =>
              runAction('Rewrite lại + SEO + Validate', async () => {
                setBusy('Đang Rewrite lại...');
                await api.generateArticle(form.website_id, form.article_id, {
                  rewriteMode: 'rewrite',
                  tone: form.rewrite_tone,
                  isReRewrite: true
                });
                setBusy('Cập nhật SEO & Validate...');
                await api.generateSeo(form.website_id, form.article_id);
                return (await api.validateArticle(form.website_id, form.article_id)).article;
              })
            }
            className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Rewrite lại ({form.rewrite_count})
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={() =>
              runAction('Duyệt bài (Approved)', async () =>
                (await api.updateArticle(form.website_id, form.article_id, { editorial_status: 'approved' })).article
              )
            }
            className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt ({form.validation_status || '—'})
          </button>
          <div className="ml-auto flex items-center gap-2">
            <select
              value={form.editorial_status}
              onChange={(e) => setForm({ ...form, editorial_status: e.target.value as ArticleRecord['editorial_status'] })}
              className="rounded border bg-white px-2 py-1 text-xs font-semibold"
            >
              <option value="draft">draft</option>
              <option value="in_review">in_review</option>
              <option value="approved">approved</option>
              <option value="published">published</option>
              <option value="archived">archived</option>
            </select>
            <button
              disabled={Boolean(busy)}
              onClick={saveChanges}
              className="flex items-center gap-1 rounded bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Lưu
            </button>
          </div>
        </div>

        {(busy || msg) && (
          <div className={`px-5 py-1.5 text-xs font-medium ${msg.startsWith('Lỗi') ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>
            {busy ? `Đang xử lý: ${busy}...` : msg}
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b bg-white px-5 text-xs font-semibold">
          {(
            [
              ['content', 'Nội dung & Rewrite'],
              ['seo', 'SEO Metadata'],
              ['images', `Hình ảnh (${candidates.length})`],
              ['preview', 'Review bài viết'],
              ['json', 'Universal JSON & Validation']
            ] as Array<[TabKey, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => (k === 'json' ? loadJsonTab() : setTab(k))}
              className={`border-b-2 px-4 py-2.5 ${tab === k ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {k === 'preview' && <Eye className="mr-1 inline h-3.5 w-3.5" />}
              {k === 'images' && <ImageIcon className="mr-1 inline h-3.5 w-3.5" />}
              {k === 'json' && <FileJson className="mr-1 inline h-3.5 w-3.5" />}
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'content' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Chế độ Rewrite</label>
                  <select
                    value={form.rewrite_mode}
                    onChange={(e) => setForm({ ...form, rewrite_mode: e.target.value as 'rewrite' | 'keep_source' })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
                  >
                    <option value="rewrite">Có Rewrite (viết lại theo văn phong)</option>
                    <option value="keep_source">Không Rewrite (giữ nguyên nguồn)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Văn phong (Tone)</label>
                  <select
                    value={form.rewrite_tone}
                    onChange={(e) => setForm({ ...form, rewrite_tone: e.target.value })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
                  >
                    {REWRITE_TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600">Tiêu đề (Title)</label>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="mt-1 w-full rounded border px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Slug</label>
                  <input
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: e.target.value })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Chuyên mục (Category)</label>
                  <input
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Tags (phẩy ngăn cách)</label>
                  <input
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Mô tả ngắn (Excerpt)</label>
                <textarea
                  rows={2}
                  value={form.excerpt}
                  onChange={(e) => setForm({ ...form, excerpt: e.target.value })}
                  className="mt-1 w-full rounded border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Structured Content Blocks (JSON)</label>
                <textarea
                  rows={10}
                  value={form.blocks_json}
                  onChange={(e) => setForm({ ...form, blocks_json: e.target.value })}
                  className="mt-1 w-full rounded border bg-slate-50 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>
          )}

          {tab === 'seo' && (
            <div className="space-y-5">
              {/* Live Google SERP Preview */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Google Search Preview (SERP)</div>
                <div className="rounded-lg bg-white p-4 shadow-xs ring-1 ring-slate-200/70">
                  <div className="truncate text-xs text-emerald-700">
                    https://{form.website_id}/news/{form.slug || 'slug-bai-viet'}/
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-lg font-medium text-[#1a0dab]">
                    {form.seo_title || form.title || '(Chưa có SEO Title)'}
                  </div>
                  <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                    {form.meta_description || form.excerpt || '(Chưa có Meta Description)'}
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600">SEO Title</label>
                  <span
                    className={`text-[11px] font-semibold ${
                      form.seo_title.length > 65 ? 'text-amber-600' : form.seo_title.length > 0 ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    {form.seo_title.length} / 60 ký tự
                  </span>
                </div>
                <input
                  value={form.seo_title}
                  onChange={(e) => setForm({ ...form, seo_title: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600">Meta Description</label>
                  <span
                    className={`text-[11px] font-semibold ${
                      form.meta_description.length > 160 ? 'text-amber-600' : form.meta_description.length > 0 ? 'text-emerald-600' : 'text-slate-400'
                    }`}
                  >
                    {form.meta_description.length} / 155 ký tự
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={form.meta_description}
                  onChange={(e) => setForm({ ...form, meta_description: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Focus Keyphrase</label>
                  <input
                    value={form.focus_keyphrase}
                    onChange={(e) => setForm({ ...form, focus_keyphrase: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Keyphrase Synonyms</label>
                  <input
                    value={form.keyphrase_synonyms}
                    onChange={(e) => setForm({ ...form, keyphrase_synonyms: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Schema Type</label>
                  <select
                    value={form.schema_type}
                    onChange={(e) => setForm({ ...form, schema_type: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  >
                    <option value="NewsArticle">NewsArticle</option>
                    <option value="Article">Article</option>
                    <option value="BlogPosting">BlogPosting</option>
                    <option value="TechArticle">TechArticle</option>
                    <option value="Report">Report</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Breadcrumb Title</label>
                  <input
                    value={form.breadcrumb_title}
                    onChange={(e) => setForm({ ...form, breadcrumb_title: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'images' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Original Image URL (Ảnh đại diện nguồn)</label>
                  <input
                    value={form.original_image_url}
                    onChange={(e) => setForm({ ...form, original_image_url: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Image Filename</label>
                  <input
                    value={form.image_filename}
                    onChange={(e) => setForm({ ...form, image_filename: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Image Alt Text</label>
                  <input
                    value={form.image_alt}
                    onChange={(e) => setForm({ ...form, image_alt: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Image Caption</label>
                  <input
                    value={form.image_caption}
                    onChange={(e) => setForm({ ...form, image_caption: e.target.value })}
                    className="mt-1 w-full rounded border px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase text-slate-500">Ảnh ứng viên trích xuất từ bài chính (Click để chọn làm ảnh đại diện)</h4>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {candidates.map((img, idx) => (
                    <div
                      key={idx}
                      onClick={() =>
                        setForm({
                          ...form,
                          original_image_url: img.url,
                          image_alt: img.alt || form.image_alt,
                          image_caption: img.caption || form.image_caption
                        })
                      }
                      className={`cursor-pointer overflow-hidden rounded-lg border-2 p-1.5 transition ${
                        form.original_image_url === img.url ? 'border-blue-600 bg-blue-50' : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <img src={img.url} alt={img.alt || ''} className="h-28 w-full rounded object-cover" />
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">{img.alt || img.url}</p>
                    </div>
                  ))}
                  {candidates.length === 0 && <p className="text-xs text-slate-400">Chưa có ảnh ứng viên.</p>}
                </div>
              </div>
            </div>
          )}

          {tab === 'preview' && (
            <article className="mx-auto max-w-2xl space-y-4 rounded-lg border bg-white p-6 shadow-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-blue-700">{form.category || 'Tin tức'}</div>
              <h1 className="text-2xl font-bold leading-snug text-slate-900">{form.title || '(Chưa có tiêu đề)'}</h1>
              <p className="text-base italic text-slate-600">{form.excerpt}</p>
              {form.original_image_url && (
                <figure>
                  <img src={form.original_image_url} alt={form.image_alt} className="w-full rounded-lg object-cover" />
                  {form.image_caption && <figcaption className="mt-1 text-center text-xs text-slate-500">{form.image_caption}</figcaption>}
                </figure>
              )}
              <div className="space-y-3 text-[15px] leading-relaxed text-slate-800">
                {blocks.map((b, i) => {
                  if (b.type === 'heading') {
                    return (
                      <h2 key={i} className="pt-2 text-lg font-bold text-slate-900">
                        {String(b.text || '')}
                      </h2>
                    );
                  }
                  if (b.type === 'image') {
                    return (
                      <figure key={i} className="my-3">
                        <img src={String(b.src || '')} alt={String(b.alt || '')} className="w-full rounded-lg" />
                        {Boolean(b.caption) && <figcaption className="mt-1 text-center text-xs text-slate-500">{String(b.caption)}</figcaption>}
                      </figure>
                    );
                  }
                  if (b.type === 'list' && Array.isArray(b.items)) {
                    return (
                      <ul key={i} className="list-disc space-y-1 pl-5">
                        {b.items.map((item, j) => (
                          <li key={j}>{String(item)}</li>
                        ))}
                      </ul>
                    );
                  }
                  if (b.type === 'quote') {
                    return (
                      <blockquote key={i} className="border-l-4 border-blue-500 bg-slate-50 py-2 pl-4 italic text-slate-700">
                        {String(b.text || '')}
                      </blockquote>
                    );
                  }
                  return <p key={i}>{String(b.text || '')}</p>;
                })}
              </div>
            </article>
          )}

          {tab === 'json' && (
            <div className="space-y-3">
              {form.validation_report && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs whitespace-pre-wrap text-amber-900">
                  <strong>Validation Report ({form.validation_status}):</strong>
                  {'\n'}
                  {form.validation_report}
                </div>
              )}
              <pre className="max-h-[55vh] overflow-auto rounded-lg bg-slate-900 p-4 text-xs text-emerald-300">
                {universalJson || 'Đang tải...'}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
