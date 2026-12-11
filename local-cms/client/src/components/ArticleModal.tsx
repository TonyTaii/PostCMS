import { useEffect, useState, type ClipboardEvent } from 'react';
import { CheckCircle2, ClipboardPaste, Eye, FileJson, Image as ImageIcon, RefreshCw, Save, Sparkles, X } from 'lucide-react';
import type { ArticleRecord } from '../../../server/types.js';
import { REWRITE_TONES, slugify } from '../../../server/types.js';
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
  const [hasUnsaved, setHasUnsaved] = useState(!article.article_id);
  const [authorsList, setAuthorsList] = useState<Array<{ id: string; name: string; role?: string }>>([]);

  const isUnsavedNew = !form.article_id;

  useEffect(() => {
    void api.getSettings().then((res) => {
      if (Array.isArray(res.settings.authors)) setAuthorsList(res.settings.authors);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setForm(article);
    setHasUnsaved(!article.article_id);
  }, [article]);

  function updateForm(patch: Partial<ArticleRecord>) {
    setForm((prev) => ({ ...prev, ...patch }));
    setHasUnsaved(true);
  }

  function buildPersistPayload(target: ArticleRecord): Partial<ArticleRecord> {
    return {
      title: target.title,
      slug: target.slug,
      excerpt: target.excerpt,
      category: target.category,
      tags: target.tags,
      author: target.author,
      publication_date: target.publication_date,
      editorial_status: target.editorial_status,
      rewrite_mode: target.rewrite_mode,
      rewrite_tone: target.rewrite_tone,
      rewrite_count: target.rewrite_count,
      blocks_json: target.blocks_json,
      seo_title: target.seo_title,
      meta_description: target.meta_description,
      focus_keyphrase: target.focus_keyphrase,
      keyphrase_synonyms: target.keyphrase_synonyms,
      canonical: target.canonical,
      schema_type: target.schema_type,
      breadcrumb_title: target.breadcrumb_title,
      original_image_url: target.original_image_url,
      featured_image_path: target.featured_image_path,
      image_filename: target.image_filename,
      image_alt: target.image_alt,
      image_caption: target.image_caption,
      candidate_images_json: target.candidate_images_json,
      extracted_text: target.extracted_text
    };
  }

  async function saveChanges(overrideStatus?: ArticleRecord['editorial_status']) {
    const target = overrideStatus ? { ...form, editorial_status: overrideStatus } : form;
    await runAction(overrideStatus === 'approved' ? 'Lưu & Duyệt bài (Approved)' : 'Lưu bài viết vào Database', async () => {
      const payload = buildPersistPayload(target);
      let saved: ArticleRecord;
      if (!target.article_id) {
        const created = await api.createManualArticle(target.website_id, payload);
        saved = created.article;
      } else {
        const updated = await api.updateArticle(target.website_id, target.article_id, payload);
        saved = updated.article;
      }
      // Run validation right after save so status pill is always accurate
      try {
        const val = await api.validateArticle(saved.website_id, saved.article_id);
        saved = val.article;
      } catch {
        // non-fatal
      }
      setHasUnsaved(false);
      return saved;
    });
  }

  async function runInMemoryRewrite(mode: 'rewrite' | 'keep_source', isReRewrite: boolean) {
    setBusy(mode === 'rewrite' ? 'Đang Rewrite & tạo SEO (chưa lưu DB)...' : 'Đang chuẩn hóa nội dung & SEO (chưa lưu DB)...');
    setMsg('');
    try {
      const currentBlocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
      const currentCandidates = safeParse<Array<{ url: string; alt?: string; caption?: string }>>(form.candidate_images_json, []);
      const res = await api.rewriteDraft({
        title: form.title,
        extractedText: form.extracted_text,
        blocks: currentBlocks,
        candidateImages: currentCandidates,
        rewriteMode: mode,
        tone: form.rewrite_tone,
        isReRewrite,
        sourceUrl: form.source_url,
        category: form.category,
        tags: form.tags
      });
      const d = res.draft;
      setForm((prev) => ({
        ...prev,
        title: d.title,
        slug: d.slug,
        excerpt: d.excerpt,
        category: d.category,
        tags: d.tags,
        blocks_json: JSON.stringify(d.blocks, null, 2),
        seo_title: d.seo_title,
        meta_description: d.meta_description,
        focus_keyphrase: d.focus_keyphrase,
        keyphrase_synonyms: d.keyphrase_synonyms,
        breadcrumb_title: d.breadcrumb_title,
        schema_type: d.schema_type,
        image_filename: d.image_filename || prev.image_filename,
        image_alt: d.image_alt || prev.image_alt,
        image_caption: d.image_caption || prev.image_caption,
        original_image_url: prev.original_image_url || d.original_image_url,
        candidate_images_json: JSON.stringify(d.candidate_images),
        rewrite_mode: mode,
        rewrite_count: mode === 'rewrite' ? (prev.rewrite_count || 0) + 1 : prev.rewrite_count || 0
      }));
      setHasUnsaved(true);
      setMsg(
        '✨ Đã Rewrite & cập nhật nội dung trực tiếp vào khung bên dưới (CHƯA lưu vào Database). Kiểm tra xong hãy bấm nút "Lưu"!'
      );
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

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

  async function loadJsonTab() {
    setTab('json');
    if (!form.article_id) {
      setUniversalJson('Hãy bấm "Lưu" trước để sinh Universal JSON & Validation report cho bài viết mới.');
      return;
    }
    try {
      const res = await api.getUniversalJson(form.website_id, form.article_id);
      setUniversalJson(JSON.stringify(res.json, null, 2));
    } catch (err) {
      setUniversalJson(String(err));
    }
  }

  function handleRichPaste(e: ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');
    const parsed = parseClipboardToBlocks(html, plain);
    if (parsed.blocks.length === 0) {
      setMsg('Không đọc được nội dung từ Clipboard.');
      return;
    }

    const existingCandidates = safeParse<Array<{ url: string; alt?: string; caption?: string }>>(form.candidate_images_json, []);
    const seenUrls = new Set(existingCandidates.map((c) => c.url));
    const mergedCandidates = [...existingCandidates];
    for (const img of parsed.images) {
      if (!seenUrls.has(img.url)) {
        seenUrls.add(img.url);
        mergedCandidates.push(img);
      }
    }

    const nextTitle = parsed.detectedTitle || form.title;
    const nextSlug = nextTitle ? slugify(nextTitle) : form.slug;
    const nextExcerpt = parsed.detectedExcerpt || form.excerpt;
    const firstImg = parsed.images[0];

    setForm((prev) => ({
      ...prev,
      title: nextTitle,
      slug: nextSlug,
      excerpt: nextExcerpt,
      seo_title: nextTitle || prev.seo_title,
      meta_description: nextExcerpt || prev.meta_description,
      breadcrumb_title: nextTitle || prev.breadcrumb_title,
      blocks_json: JSON.stringify(parsed.blocks, null, 2),
      extracted_text: parsed.plainDigest,
      candidate_images_json: JSON.stringify(mergedCandidates),
      original_image_url: firstImg ? firstImg.url : prev.original_image_url,
      image_alt: (firstImg ? firstImg.alt : nextTitle) || prev.image_alt,
      image_filename: nextSlug ? `${nextSlug}.webp` : prev.image_filename
    }));
    setHasUnsaved(true);
    setMsg(
      `Đã dán ${parsed.blocks.length} blocks & ${parsed.images.length} ảnh → tự điền Tiêu đề, Slug, Excerpt, SEO! Bạn có thể bấm "Rewrite" để viết lại hoặc bấm "Lưu" để ghi vào Database.`
    );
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
              <span className="rounded bg-blue-600 px-2 py-0.5 text-xs font-bold">
                {form.article_id || 'BÀI THỦ CÔNG MỚI'}
              </span>
              <span className="text-xs text-slate-300">{form.website_id}</span>
              <span className="rounded bg-slate-700 px-2 py-0.5 text-xs uppercase">{form.editorial_status}</span>
              {(isUnsavedNew || hasUnsaved) && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                  ● Chưa lưu vào DB
                </span>
              )}
            </div>
            <h2 className="mt-1 line-clamp-1 text-sm font-semibold">{form.title || form.source_url || 'Dán bài viết vào khung bên dưới...'}</h2>
          </div>
          <button onClick={onClose} className="rounded p-1 hover:bg-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Quick AI Action Bar */}
        <div className="flex flex-wrap items-center gap-2 border-b bg-slate-50 px-5 py-2.5 text-xs">
          {!isUnsavedNew && form.source_url ? (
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
                  setHasUnsaved(false);
                  return (await api.validateArticle(form.website_id, form.article_id)).article;
                })
              }
              className="flex items-center gap-1 rounded bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" /> Chạy AI trọn gói
            </button>
          ) : null}
          <button
            disabled={Boolean(busy)}
            onClick={() => {
              if (isUnsavedNew || form.source_type === 'manual' || hasUnsaved) {
                void runInMemoryRewrite('rewrite', (form.rewrite_count || 0) > 0);
              } else {
                void runAction('Rewrite lại + SEO + Validate', async () => {
                  setBusy('Đang Rewrite lại...');
                  await api.generateArticle(form.website_id, form.article_id, {
                    rewriteMode: 'rewrite',
                    tone: form.rewrite_tone,
                    isReRewrite: true
                  });
                  setBusy('Cập nhật SEO & Validate...');
                  await api.generateSeo(form.website_id, form.article_id);
                  setHasUnsaved(false);
                  return (await api.validateArticle(form.website_id, form.article_id)).article;
                });
              }
            }}
            className="flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Rewrite ({form.rewrite_count})
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={() => void saveChanges('approved')}
            className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Lưu &amp; Duyệt ({form.validation_status || '—'})
          </button>
          <div className="ml-auto flex items-center gap-2">
            <select
              value={form.editorial_status}
              onChange={(e) => updateForm({ editorial_status: e.target.value as ArticleRecord['editorial_status'] })}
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
              onClick={() => void saveChanges()}
              className={`flex items-center gap-1 rounded px-3.5 py-1.5 font-semibold text-white disabled:opacity-50 ${
                isUnsavedNew || hasUnsaved ? 'bg-blue-600 hover:bg-blue-700 shadow-sm' : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              <Save className="h-3.5 w-3.5" /> {isUnsavedNew ? 'Lưu vào Database' : 'Lưu'}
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
                    onChange={(e) => updateForm({ tags: e.target.value })}
                    className="mt-1 w-full rounded border px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Tác giả / Admin hiển thị</label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      list="pcms-authors-datalist"
                      value={form.author}
                      onChange={(e) => updateForm({ author: e.target.value })}
                      placeholder="Chọn từ danh sách hoặc gõ tên tác giả..."
                      className="flex-1 rounded border px-2.5 py-1.5 text-sm"
                    />
                    <datalist id="pcms-authors-datalist">
                      {authorsList.map((au) => (
                        <option key={au.id} value={au.name}>
                          {au.role ? `${au.name} (${au.role})` : au.name}
                        </option>
                      ))}
                    </datalist>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">
                    Ngày phát hành (<code>publication.publishedAt</code>)
                  </label>
                  <input
                    type="date"
                    value={(form.publication_date || form.date_added || new Date().toISOString()).slice(0, 10)}
                    onChange={(e) => {
                      const d = e.target.value;
                      updateForm({ publication_date: d ? `${d}T09:00:00.000Z` : '' });
                    }}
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
              {/* Smart Rich Paste & Live Content Box: displays pasted AND rewritten content visually */}
              <div className="rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                    <ClipboardPaste className="h-4 w-4 text-indigo-600" />
                    Khung Dán &amp; Hiển thị Nội dung (Ctrl + V chữ + ảnh → tự điền các mục &amp; tự cập nhật sau khi Rewrite)
                  </div>
                  {blocks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({
                          ...prev,
                          blocks_json: '[]',
                          extracted_text: ''
                        }));
                        setHasUnsaved(true);
                      }}
                      className="rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      Xóa trắng để dán lại
                    </button>
                  )}
                </div>
                <div
                  contentEditable
                  suppressContentEditableWarning
                  onPaste={handleRichPaste}
                  className="mt-2 max-h-[340px] min-h-[120px] cursor-text overflow-y-auto rounded-lg border border-indigo-200 bg-white p-4 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  {blocks.length === 0 ? (
                    <span className="text-xs text-slate-400">
                      Click vào đây và bấm Ctrl + V để dán bài viết (gồm cả tiêu đề, nội dung chữ và hình ảnh)...
                    </span>
                  ) : (
                    <div className="space-y-3" contentEditable={false}>
                      {blocks.map((b, idx) => {
                        const type = String(b.type || 'paragraph');
                        const text = String(b.text ?? b.content ?? '');
                        if (type === 'heading') {
                          return (
                            <h3 key={idx} className="text-base font-bold text-slate-900">
                              {text}
                            </h3>
                          );
                        }
                        if (type === 'image') {
                          const rawSrc = String(b.src || '');
                          const displaySrc = rawSrc.startsWith('/')
                            ? `/api/templates/${encodeURIComponent(form.website_id)}/static/${rawSrc.replace(/^\/+/, '')}`
                            : rawSrc;
                          return (
                            <figure key={idx} className="my-2">
                              <img
                                src={displaySrc}
                                alt={String(b.alt || '')}
                                className="max-h-64 rounded-lg border border-slate-200 object-contain"
                              />
                              {b.caption ? (
                                <figcaption className="mt-1 text-xs italic text-slate-500">{String(b.caption)}</figcaption>
                              ) : null}
                            </figure>
                          );
                        }
                        if (type === 'list' && Array.isArray(b.items)) {
                          return (
                            <ul key={idx} className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                              {b.items.map((it, j) => (
                                <li key={j}>{String(it)}</li>
                              ))}
                            </ul>
                          );
                        }
                        if (type === 'quote') {
                          return (
                            <blockquote key={idx} className="border-l-4 border-indigo-400 pl-3 text-sm italic text-slate-600">
                              {text}
                            </blockquote>
                          );
                        }
                        return (
                          <p key={idx} className="leading-relaxed text-slate-700">
                            {text}
                          </p>
                        );
                      })}
                    </div>
                  )}
                </div>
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
              {(form.featured_image_path || form.original_image_url) && (
                <figure>
                  <img
                    src={
                      (form.featured_image_path || form.original_image_url).startsWith('/')
                        ? `/api/templates/${encodeURIComponent(form.website_id)}/static/${(form.featured_image_path || form.original_image_url).replace(/^\/+/, '')}`
                        : form.featured_image_path || form.original_image_url
                    }
                    alt={form.image_alt}
                    className="w-full rounded-lg object-cover"
                  />
                  {form.image_caption && <figcaption className="mt-1 text-center text-xs text-slate-500">{form.image_caption}</figcaption>}
                </figure>
              )}
              <div className="space-y-3 text-[15px] leading-relaxed text-slate-800">
                {blocks.map((b, i) => {
                  const bodyTxt = String(b.text ?? b.content ?? '');
                  if (b.type === 'heading') {
                    return (
                      <h2 key={i} className="pt-2 text-lg font-bold text-slate-900">
                        {bodyTxt}
                      </h2>
                    );
                  }
                  if (b.type === 'image') {
                    const rawImg = String(b.src || '');
                    const imgSrc = rawImg.startsWith('/')
                      ? `/api/templates/${encodeURIComponent(form.website_id)}/static/${rawImg.replace(/^\/+/, '')}`
                      : rawImg;
                    return (
                      <figure key={i} className="my-3">
                        <img src={imgSrc} alt={String(b.alt || '')} className="w-full rounded-lg" />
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
                        {bodyTxt}
                      </blockquote>
                    );
                  }
                  return <p key={i}>{bodyTxt}</p>;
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

function parseClipboardToBlocks(html: string, plain: string) {
  const blocks: Array<Record<string, unknown>> = [];
  const images: Array<{ url: string; alt: string; caption: string }> = [];
  const seenImg = new Set<string>();
  let detectedTitle = '';
  let detectedExcerpt = '';

  function pushImage(imgEl: Element, caption = '') {
    const raw =
      imgEl.getAttribute('data-lazy-src') ||
      imgEl.getAttribute('data-src') ||
      imgEl.getAttribute('src') ||
      '';
    const url = raw.trim();
    if (!url || url.startsWith('data:image/svg') || url.endsWith('.svg')) return;
    if (!/^https?:\/\//i.test(url)) return;
    const alt = (imgEl.getAttribute('alt') || '').trim();
    blocks.push({ type: 'image', src: url, alt, ...(caption ? { caption } : {}) });
    if (!seenImg.has(url)) {
      seenImg.add(url);
      images.push({ url, alt, caption });
    }
  }

  if (html && html.trim()) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const walk = (node: Element) => {
      for (const child of Array.from(node.children)) {
        const tag = child.tagName.toLowerCase();
        if (['script', 'style', 'noscript', 'nav', 'header', 'footer'].includes(tag)) continue;

        if (tag === 'h1') {
          const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
          if (text && !detectedTitle) detectedTitle = text;
          continue;
        }
        if (/^h[2-6]$/.test(tag)) {
          const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) blocks.push({ type: 'heading', level: Number(tag.slice(1)), text });
          continue;
        }
        if (tag === 'img') {
          pushImage(child);
          continue;
        }
        if (tag === 'figure') {
          const img = child.querySelector('img');
          const cap = (child.querySelector('figcaption')?.textContent || '').replace(/\s+/g, ' ').trim();
          if (img) pushImage(img, cap);
          continue;
        }
        if (tag === 'ul' || tag === 'ol') {
          const items = Array.from(child.querySelectorAll('li'))
            .map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          if (items.length > 0) blocks.push({ type: 'list', style: tag === 'ol' ? 'ordered' : 'unordered', items });
          continue;
        }
        if (tag === 'blockquote') {
          const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) blocks.push({ type: 'quote', text });
          continue;
        }
        if (tag === 'p') {
          const imgs = child.querySelectorAll('img');
          imgs.forEach((im) => pushImage(im));
          const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) {
            if (!detectedExcerpt) detectedExcerpt = text.slice(0, 180);
            blocks.push({ type: 'paragraph', text });
          }
          continue;
        }
        // Container elements (div, section, article, span...)
        if (child.children.length > 0) {
          walk(child);
        } else {
          const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
          if (text) {
            if (!detectedExcerpt) detectedExcerpt = text.slice(0, 180);
            blocks.push({ type: 'paragraph', text });
          }
        }
      }
    };
    walk(doc.body);
  }

  // Plain-text fallback
  if (blocks.length === 0 && plain.trim()) {
    const paras = plain
      .split(/\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const p of paras) {
      if (!detectedExcerpt) detectedExcerpt = p.slice(0, 180);
      blocks.push({ type: 'paragraph', text: p });
    }
  }

  const plainDigest = blocks
    .map((b) => (typeof b.text === 'string' ? b.text : Array.isArray(b.items) ? b.items.join('\n') : ''))
    .filter(Boolean)
    .join('\n\n');

  return { blocks, images, detectedTitle, detectedExcerpt, plainDigest };
}
