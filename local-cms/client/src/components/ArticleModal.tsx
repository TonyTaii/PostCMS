import { useEffect, useState, type ClipboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Eye,
  FileJson,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  X
} from 'lucide-react';
import type { ArticleRecord } from '../../../server/types.js';
import { REWRITE_TONES, slugify } from '../../../server/types.js';
import { api } from '../api.js';
import { SmartAlert } from './SmartAlert.js';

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
    setForm((prev) => {
      const next: ArticleRecord = { ...prev, ...patch };
      // Smart auto-follow derived SEO/slug fields when user edits Title or Excerpt
      if (typeof patch.title === 'string' && patch.title !== prev.title) {
        const oldAutoSlug = prev.title.trim() ? slugify(prev.title.trim()) : '';
        const newAutoSlug = patch.title.trim() ? slugify(patch.title.trim()) : '';
        if (!prev.slug.trim() || prev.slug.trim() === oldAutoSlug) {
          next.slug = newAutoSlug;
          if (!prev.image_filename.trim() || prev.image_filename.trim() === `${oldAutoSlug}.webp`) {
            next.image_filename = newAutoSlug ? `${newAutoSlug}.webp` : '';
          }
        }
        if (!prev.seo_title.trim() || prev.seo_title.trim() === prev.title.trim()) {
          next.seo_title = patch.title.trim();
        }
        if (!prev.breadcrumb_title.trim() || prev.breadcrumb_title.trim() === prev.title.trim()) {
          next.breadcrumb_title = patch.title.trim();
        }
        if (!prev.image_alt.trim() || prev.image_alt.trim() === prev.title.trim()) {
          next.image_alt = patch.title.trim();
        }
      }
      if (typeof patch.excerpt === 'string' && patch.excerpt !== prev.excerpt) {
        if (!prev.meta_description.trim() || prev.meta_description.trim() === prev.excerpt.trim()) {
          next.meta_description = patch.excerpt.trim();
        }
      }
      return next;
    });
    setHasUnsaved(true);
  }

  function handleSyncDerivedFromContent() {
    const curBlocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const synced = syncDerivedFields(
      {
        ...form,
        slug: form.title.trim() ? slugify(form.title.trim()) : form.slug,
        seo_title: form.title.trim() || form.seo_title,
        breadcrumb_title: form.title.trim() || form.breadcrumb_title
      },
      curBlocks,
      { cleanEmpty: true }
    );
    const nextFinal: ArticleRecord = {
      ...synced,
      meta_description: synced.excerpt || synced.meta_description
    };
    setForm(nextFinal);
    setHasUnsaved(true);
    setMsg('✅ Đã đồng bộ chính xác Slug, Excerpt, SEO Title, Meta Description, Ảnh đại diện & JSON từ nội dung hiện tại!');
  }

  function buildLiveUniversalJsonPreview(target: ArticleRecord) {
    const curBlocks = safeParse<Array<Record<string, unknown>>>(target.blocks_json, []);
    const cleanSlug = target.slug.trim() || (target.title.trim() ? slugify(target.title.trim()) : '');
    const tagsArr = target.tags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      schemaVersion: '1.0.0',
      id: target.article_id || 'DRAFT-UNSAVED',
      websiteId: target.website_id,
      status: target.editorial_status || 'draft',
      content: {
        title: target.title.trim(),
        slug: cleanSlug,
        excerpt: target.excerpt.trim(),
        category: {
          name: target.category.trim() || 'Tin tức',
          slug: slugify(target.category.trim() || 'tin-tuc')
        },
        tags: tagsArr.map((name) => ({ name, slug: slugify(name) })),
        author: { name: target.author.trim() || 'Ban Biên Tập' },
        blocks: curBlocks
      },
      seo: {
        title: target.seo_title.trim() || target.title.trim(),
        description: target.meta_description.trim() || target.excerpt.trim(),
        focusKeyphrase: target.focus_keyphrase.trim(),
        keyphraseSynonyms: target.keyphrase_synonyms
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        canonical: target.canonical.trim(),
        breadcrumbsTitle: target.breadcrumb_title.trim() || target.title.trim(),
        articleType: target.schema_type || 'NewsArticle'
      },
      media: {
        featuredImage:
          target.featured_image_path || target.original_image_url
            ? {
                src: target.featured_image_path || target.original_image_url,
                originalUrl: target.original_image_url,
                filename: target.image_filename || (cleanSlug ? `${cleanSlug}.webp` : ''),
                alt: target.image_alt || target.title.trim(),
                caption: target.image_caption || ''
              }
            : null
      },
      publication: {
        publishedAt: target.publication_date || '',
        modifiedAt: target.modified_date || new Date().toISOString()
      }
    };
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
      scheduled_at: target.scheduled_at || '',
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

  function syncDerivedFields(
    target: ArticleRecord,
    rawBlocks: Array<Record<string, unknown>>,
    opts?: { cleanEmpty?: boolean }
  ): ArticleRecord {
    const cleanEmpty = Boolean(opts?.cleanEmpty);
    const normalizedBlocks: Array<Record<string, unknown>> = [];
    const blockImages: Array<{ url: string; alt: string; caption: string }> = [];
    const seenImg = new Set<string>();
    const plainParts: string[] = [];
    let firstParagraph = '';

    for (const raw of rawBlocks) {
      const type = String(raw.type || 'paragraph');
      if (type === 'image') {
        const src = String(raw.src || '').trim();
        const alt = String(raw.alt || '').trim();
        const caption = String(raw.caption || '').trim();
        if (cleanEmpty && !src) continue;
        normalizedBlocks.push({ type: 'image', src, alt, ...(caption ? { caption } : {}) });
        if (src && !seenImg.has(src)) {
          seenImg.add(src);
          blockImages.push({ url: src, alt, caption });
        }
        continue;
      }
      if (type === 'list') {
        const items = (Array.isArray(raw.items) ? raw.items : [])
          .map((it) => String(it ?? ''))
          .map((s) => (cleanEmpty ? s.trim() : s))
          .filter((s) => (cleanEmpty ? Boolean(s) : true));
        if (cleanEmpty && items.length === 0) continue;
        normalizedBlocks.push({
          type: 'list',
          style: raw.style === 'ordered' ? 'ordered' : 'unordered',
          items
        });
        const joined = items.map((s) => s.trim()).filter(Boolean).join('\n');
        if (joined) plainParts.push(joined);
        continue;
      }
      const text = String(raw.text ?? raw.content ?? '');
      const trimmed = text.trim();
      if (cleanEmpty && !trimmed) continue;
      if (type === 'heading') {
        normalizedBlocks.push({ type: 'heading', level: Number(raw.level) || 2, text });
      } else if (type === 'quote') {
        normalizedBlocks.push({ type: 'quote', text });
      } else {
        normalizedBlocks.push({ type: 'paragraph', text });
        if (!firstParagraph && trimmed) firstParagraph = trimmed.slice(0, 180);
      }
      if (trimmed) plainParts.push(trimmed);
    }

    const nextTitle = target.title.trim();
    const nextSlug = target.slug.trim() || (nextTitle ? slugify(nextTitle) : '');
    const nextExcerpt = target.excerpt.trim() || firstParagraph;
    const firstImg = blockImages[0];
    const currentOrig = target.original_image_url.trim();
    const currentOrigStillExists = currentOrig && (blockImages.length === 0 || seenImg.has(currentOrig));
    const nextOriginalImg = currentOrigStillExists ? currentOrig : firstImg?.url || '';
    const nextImgAlt =
      (!currentOrigStillExists && firstImg?.alt) || target.image_alt.trim() || firstImg?.alt || nextTitle;
    const nextImgCaption = (!currentOrigStillExists && firstImg?.caption) || target.image_caption;
    const nextImgFilename = target.image_filename.trim() || (nextSlug ? `${nextSlug}.webp` : '');

    return {
      ...target,
      slug: nextSlug,
      excerpt: nextExcerpt,
      seo_title: target.seo_title.trim() || nextTitle,
      meta_description: target.meta_description.trim() || nextExcerpt,
      breadcrumb_title: target.breadcrumb_title.trim() || nextTitle,
      blocks_json: JSON.stringify(normalizedBlocks, null, 2),
      extracted_text: plainParts.join('\n\n'),
      candidate_images_json: JSON.stringify(blockImages),
      original_image_url: nextOriginalImg,
      image_alt: nextImgAlt,
      image_caption: nextImgCaption,
      image_filename: nextImgFilename
    };
  }

  function commitBlocks(nextBlocks: Array<Record<string, unknown>>) {
    setForm((prev) => syncDerivedFields(prev, nextBlocks, { cleanEmpty: false }));
    setHasUnsaved(true);
  }

  function updateBlockAt(idx: number, patch: Record<string, unknown>) {
    const cur = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const next = cur.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    commitBlocks(next);
  }

  function addBlock(type: 'paragraph' | 'heading' | 'image' | 'list' | 'quote', afterIdx?: number) {
    const cur = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const newBlock: Record<string, unknown> =
      type === 'heading'
        ? { type: 'heading', level: 2, text: '' }
        : type === 'image'
          ? { type: 'image', src: '', alt: form.title || '', caption: '' }
          : type === 'list'
            ? { type: 'list', style: 'unordered', items: [''] }
            : type === 'quote'
              ? { type: 'quote', text: '' }
              : { type: 'paragraph', text: '' };
    const next = [...cur];
    if (typeof afterIdx === 'number' && afterIdx >= 0 && afterIdx < next.length) {
      next.splice(afterIdx + 1, 0, newBlock);
    } else {
      next.push(newBlock);
    }
    commitBlocks(next);
  }

  function moveBlock(idx: number, delta: -1 | 1) {
    const cur = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= cur.length) return;
    const next = [...cur];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    commitBlocks(next);
  }

  function removeBlock(idx: number) {
    const cur = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const next = cur.filter((_, i) => i !== idx);
    commitBlocks(next);
  }

  async function saveChanges(forceDraft = false) {
    const parsedBlocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const syncedTarget = syncDerivedFields(form, parsedBlocks, { cleanEmpty: true });
    setForm(syncedTarget);

    await runAction(forceDraft ? 'Đưa bài về Nháp (draft)' : 'Lưu & tự động kiểm tra trạng thái', async () => {
      const payload = buildPersistPayload({
        ...syncedTarget,
        ...(forceDraft ? { editorial_status: 'draft' as const } : {})
      });
      let saved: ArticleRecord;
      if (!syncedTarget.article_id) {
        const created = await api.createManualArticle(syncedTarget.website_id, payload);
        saved = created.article;
      } else {
        const updated = await api.updateArticle(syncedTarget.website_id, syncedTarget.article_id, payload);
        saved = updated.article;
      }
      // Run validation right after save
      try {
        const val = await api.validateArticle(saved.website_id, saved.article_id);
        saved = val.article;
      } catch {
        // non-fatal
      }

      // Auto-transition editorial_status based on content completeness & validation result
      const savedBlocks = safeParse<Array<Record<string, unknown>>>(saved.blocks_json, []);
      const hasContent = Boolean(saved.title.trim() && savedBlocks.length > 0);
      const isValid = saved.validation_status === 'PASS' || saved.validation_status === 'WARNING';
      let autoStatus: ArticleRecord['editorial_status'] = saved.editorial_status;
      if (forceDraft) {
        autoStatus = 'draft';
      } else if (!hasContent || saved.validation_status === 'ERROR') {
        autoStatus = 'draft';
      } else if (saved.editorial_status === 'published' && !hasUnsaved) {
        autoStatus = 'published';
      } else if (isValid) {
        autoStatus = 'approved';
      }

      if (autoStatus !== saved.editorial_status) {
        const stUpd = await api.updateArticle(saved.website_id, saved.article_id, { editorial_status: autoStatus });
        saved = stUpd.article;
      }

      // Refresh Universal JSON right after save so JSON tab always reflects latest edits
      try {
        const jsonRes = await api.getUniversalJson(saved.website_id, saved.article_id);
        setUniversalJson(JSON.stringify(jsonRes.json, null, 2));
      } catch {
        // non-fatal
      }
      setHasUnsaved(false);
      return saved;
    });
  }

  async function runInMemoryRewrite(mode: 'rewrite' | 'keep_source', isReRewrite: boolean) {
    setBusy(
      mode === 'rewrite'
        ? 'AI đang Rewrite nội dung & cập nhật SEO (chưa lưu DB)...'
        : 'AI đang giữ nguyên nội dung & tự điền SEO / Slug / Excerpt / Category...'
    );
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
        rewrite_mode: prev.rewrite_mode,
        rewrite_count: mode === 'rewrite' ? (prev.rewrite_count || 0) + 1 : prev.rewrite_count || 0
      }));
      setHasUnsaved(true);
      setMsg(
        mode === 'keep_source'
          ? '✨ AI đã giữ nguyên 100% nội dung bài viết và cập nhật chuẩn xác Tiêu đề, Slug, Excerpt, Chuyên mục, Tags & SEO! Bấm "Lưu" để hoàn tất.'
          : '✨ AI đã Rewrite nội dung & cập nhật toàn bộ SEO vào khung bên dưới (CHƯA lưu DB). Kiểm tra xong hãy bấm "Lưu"!'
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
    // Always show live JSON from current form when there are unsaved edits or new draft
    if (!form.article_id || hasUnsaved) {
      setUniversalJson(JSON.stringify(buildLiveUniversalJsonPreview(form), null, 2));
      return;
    }
    try {
      const res = await api.getUniversalJson(form.website_id, form.article_id);
      setUniversalJson(JSON.stringify(res.json, null, 2));
    } catch (err) {
      setUniversalJson(JSON.stringify(buildLiveUniversalJsonPreview(form), null, 2));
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
          <button onClick={onClose} aria-label="Đóng cửa sổ biên tập" className="rounded-lg p-1.5 hover:bg-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Data Completeness & Live Sync Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${form.title.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
              {form.title.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.title.trim() ? 'Tiêu đề' : 'Thiếu tiêu đề'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${form.slug.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.slug.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.slug.trim() ? `/${form.slug.trim().slice(0, 28)}` : 'Thiếu Slug'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${blocks.length > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {blocks.length} blocks · {candidates.length} ảnh
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${form.featured_image_path || form.original_image_url ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.featured_image_path || form.original_image_url ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.featured_image_path || form.original_image_url ? 'Ảnh đại diện' : 'Chưa có ảnh đại diện'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${form.seo_title.trim() && form.meta_description.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.seo_title.trim() && form.meta_description.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.seo_title.trim() && form.meta_description.trim() ? 'SEO đủ' : 'Thiếu SEO'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSyncDerivedFromContent}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <RefreshCw className="h-3 w-3" /> Đồng bộ SEO &amp; JSON từ nội dung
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
              if (form.rewrite_mode === 'keep_source') {
                void runInMemoryRewrite('keep_source', false);
              } else {
                void runInMemoryRewrite('rewrite', (form.rewrite_count || 0) > 0);
              }
            }}
            className={`flex items-center gap-1 rounded px-3 py-1.5 font-semibold text-white disabled:opacity-50 ${
              form.rewrite_mode === 'keep_source'
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            {form.rewrite_mode === 'keep_source' ? (
              <>
                <Sparkles className="h-3.5 w-3.5" /> AI Cập nhật SEO &amp; Thông tin (Giữ nội dung)
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" /> AI Rewrite &amp; SEO ({form.rewrite_count})
              </>
            )}
          </button>
          {form.rewrite_mode === 'rewrite' && (
            <button
              disabled={Boolean(busy)}
              onClick={() => void runInMemoryRewrite('keep_source', false)}
              title="Giữ nguyên 100% nội dung bạn đã viết/sửa, chỉ nhờ AI cập nhật lại Excerpt, Slug, Chuyên mục, Tags & SEO"
              className="flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" /> AI chỉ cập nhật SEO/Metadata
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <span
              title="Trạng thái tự động nhảy: đủ nội dung & PASS/WARNING → Approved (sẵn sàng xuất bản); thiếu nội dung hoặc ERROR → Draft."
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                form.editorial_status === 'published'
                  ? 'bg-emerald-100 text-emerald-800'
                  : form.editorial_status === 'approved'
                    ? 'bg-sky-100 text-sky-800'
                    : 'bg-slate-200 text-slate-700'
              }`}
            >
              <CheckCircle2 className="h-3 w-3" />
              {form.editorial_status === 'published'
                ? 'Đã xuất bản'
                : form.editorial_status === 'approved'
                  ? `Sẵn sàng đăng (${form.validation_status || 'OK'})`
                  : `Nháp (${form.validation_status || 'draft'})`}
            </span>
            {form.editorial_status === 'approved' && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void saveChanges(true)}
                className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Đưa về nháp
              </button>
            )}
            <button
              disabled={Boolean(busy)}
              onClick={() => void saveChanges(false)}
              className={`flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-bold text-white transition disabled:opacity-50 ${
                isUnsavedNew || hasUnsaved ? 'bg-indigo-600 hover:bg-indigo-700 shadow-xs' : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              <Save className="h-3.5 w-3.5" /> Lưu
            </button>
          </div>
        </div>

        {busy && (
          <div className="flex items-center gap-2 border-b border-indigo-200 bg-indigo-50 px-5 py-2 text-xs font-semibold text-indigo-800">
            <img src="/brand/spinner-loading.svg" alt="Đang xử lý..." className="h-5 w-5 shrink-0" />
            <span>Đang xử lý: {busy}...</span>
          </div>
        )}
        {!busy && msg && (
          <div className="border-b px-5 py-2">
            <SmartAlert message={msg} onDismiss={() => setMsg('')} compact />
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
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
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
                    Ngày phát hành (<code>publishedAt</code>)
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
                <div>
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                      <Clock className="h-3.5 w-3.5" /> Hẹn giờ tự động đăng
                    </label>
                    {form.scheduled_at && (
                      <button
                        type="button"
                        onClick={() => updateForm({ scheduled_at: '' })}
                        className="text-[11px] font-semibold text-rose-600 hover:underline"
                      >
                        Hủy hẹn giờ
                      </button>
                    )}
                  </div>
                  <input
                    type="datetime-local"
                    value={
                      form.scheduled_at
                        ? (() => {
                            const dt = new Date(form.scheduled_at);
                            if (Number.isNaN(dt.getTime())) return '';
                            const pad = (n: number) => String(n).padStart(2, '0');
                            return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
                          })()
                        : ''
                    }
                    onChange={(e) => {
                      const v = e.target.value;
                      updateForm({ scheduled_at: v ? new Date(v).toISOString() : '' });
                    }}
                    className="mt-1 w-full rounded border border-indigo-200 px-2.5 py-1.5 text-sm"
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
              {/* Smart Rich Paste & Inline Visual Block Editor */}
              <div className="rounded-xl border-2 border-dashed border-indigo-300 bg-indigo-50/40 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
                    <ClipboardPaste className="h-4 w-4 text-indigo-600" />
                    Khung Dán &amp; Chỉnh sửa Nội dung trực tiếp (thêm/sửa/xóa chữ &amp; ảnh → tự đồng bộ JSON &amp; các trường khi Lưu)
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => addBlock('paragraph')}
                      className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      <Plus className="h-3 w-3" /> Đoạn văn
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('heading')}
                      className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      <Plus className="h-3 w-3" /> Tiêu đề
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('image')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      <ImageIcon className="h-3 w-3" /> Thêm ảnh
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('list')}
                      className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      <Plus className="h-3 w-3" /> Danh sách
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('quote')}
                      className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      <Plus className="h-3 w-3" /> Trích dẫn
                    </button>
                    {blocks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => commitBlocks([])}
                        className="rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Xóa trắng
                      </button>
                    )}
                  </div>
                </div>

                {/* Dedicated Smart Paste strip (always available without interfering with typing inside blocks) */}
                <div
                  contentEditable
                  suppressContentEditableWarning
                  onPaste={handleRichPaste}
                  onInput={(e) => {
                    // Keep paste strip clean if user accidentally types here
                    e.currentTarget.textContent = '';
                  }}
                  data-placeholder={
                    blocks.length === 0
                      ? 'Click vào đây và bấm Ctrl + V để dán trọn bài viết (gồm cả tiêu đề, nội dung chữ và hình ảnh), hoặc bấm nút "+ Đoạn văn" / "+ Thêm ảnh" ở trên...'
                      : '📋 Click vào đây & bấm Ctrl + V nếu muốn dán đè trọn bài viết mới từ Clipboard...'
                  }
                  className="cursor-text rounded-lg border border-indigo-200 bg-white/90 px-3 py-2 text-xs text-slate-500 empty:before:content-[attr(data-placeholder)] focus:border-indigo-500 focus:outline-none"
                />

                {/* Inline Editable Blocks */}
                {blocks.length > 0 && (
                  <div className="max-h-[420px] space-y-2.5 overflow-y-auto rounded-lg border border-indigo-200 bg-white p-3">
                    {blocks.map((b, idx) => {
                      const type = String(b.type || 'paragraph');
                      const text = String(b.text ?? b.content ?? '');
                      const rawSrc = String(b.src || '');
                      const displaySrc = rawSrc.startsWith('/')
                        ? `/api/templates/${encodeURIComponent(form.website_id)}/static/${rawSrc.replace(/^\/+/, '')}`
                        : rawSrc;
                      const isFeatured = type === 'image' && Boolean(rawSrc) && form.original_image_url.trim() === rawSrc.trim();

                      return (
                        <div
                          key={idx}
                          className="group rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 transition hover:border-indigo-300 hover:bg-white"
                        >
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                                #{idx + 1}
                              </span>
                              <select
                                value={type}
                                onChange={(e) => {
                                  const nextType = e.target.value;
                                  if (nextType === 'heading') updateBlockAt(idx, { type: 'heading', level: Number(b.level) || 2, text });
                                  else if (nextType === 'quote') updateBlockAt(idx, { type: 'quote', text });
                                  else if (nextType === 'list')
                                    updateBlockAt(idx, {
                                      type: 'list',
                                      style: 'unordered',
                                      items: Array.isArray(b.items) ? b.items : text ? text.split(/\r?\n/) : ['']
                                    });
                                  else if (nextType === 'image')
                                    updateBlockAt(idx, { type: 'image', src: rawSrc, alt: String(b.alt || ''), caption: String(b.caption || '') });
                                  else updateBlockAt(idx, { type: 'paragraph', text });
                                }}
                                className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                              >
                                <option value="paragraph">Đoạn văn</option>
                                <option value="heading">Tiêu đề</option>
                                <option value="image">Hình ảnh</option>
                                <option value="list">Danh sách</option>
                                <option value="quote">Trích dẫn</option>
                              </select>
                              {type === 'heading' && (
                                <select
                                  value={Number(b.level) || 2}
                                  onChange={(e) => updateBlockAt(idx, { level: Number(e.target.value) || 2 })}
                                  className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                                >
                                  <option value={2}>H2</option>
                                  <option value={3}>H3</option>
                                  <option value={4}>H4</option>
                                </select>
                              )}
                              {isFeatured && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                  <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" /> Ảnh đại diện
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {type === 'image' && rawSrc && !isFeatured && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateForm({
                                      original_image_url: rawSrc,
                                      image_alt: String(b.alt || form.image_alt || form.title),
                                      image_caption: String(b.caption || form.image_caption)
                                    })
                                  }
                                  className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
                                  title="Chọn ảnh này làm ảnh đại diện (Thumbnail)"
                                >
                                  Đặt làm đại diện
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => addBlock('paragraph', idx)}
                                title="Chèn đoạn văn ngay bên dưới"
                                className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveBlock(idx, -1)}
                                title="Di chuyển lên"
                                className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === blocks.length - 1}
                                onClick={() => moveBlock(idx, 1)}
                                title="Di chuyển xuống"
                                className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeBlock(idx)}
                                title="Xóa block này"
                                className="rounded border border-rose-200 bg-white p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>

                          {type === 'heading' ? (
                            <input
                              value={text}
                              onChange={(e) => updateBlockAt(idx, { text: e.target.value })}
                              placeholder="Nhập tiêu đề mục (H2/H3)..."
                              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                            />
                          ) : type === 'image' ? (
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                              <div className="sm:col-span-4 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-100 p-1.5 min-h-[88px]">
                                {displaySrc ? (
                                  <img
                                    src={displaySrc}
                                    alt={String(b.alt || '')}
                                    className="max-h-36 w-full rounded object-contain"
                                  />
                                ) : (
                                  <span className="text-[11px] text-slate-400">Chưa có URL ảnh</span>
                                )}
                              </div>
                              <div className="sm:col-span-8 space-y-1.5">
                                <input
                                  value={rawSrc}
                                  onChange={(e) => updateBlockAt(idx, { src: e.target.value })}
                                  placeholder="URL ảnh (https://... hoặc /wp-content/... hoặc /media/...)"
                                  className="w-full rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono focus:border-indigo-500 focus:outline-none"
                                />
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  <input
                                    value={String(b.alt || '')}
                                    onChange={(e) => updateBlockAt(idx, { alt: e.target.value })}
                                    placeholder="Alt ảnh (SEO)"
                                    className="w-full rounded border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                                  />
                                  <input
                                    value={String(b.caption || '')}
                                    onChange={(e) => updateBlockAt(idx, { caption: e.target.value })}
                                    placeholder="Chú thích ảnh (Caption)"
                                    className="w-full rounded border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                                  />
                                </div>
                              </div>
                            </div>
                          ) : type === 'list' ? (
                            <textarea
                              rows={Math.max(2, Math.min(8, (Array.isArray(b.items) ? b.items.length : 1) + 1))}
                              value={(Array.isArray(b.items) ? b.items : []).map((it) => String(it ?? '')).join('\n')}
                              onChange={(e) => updateBlockAt(idx, { items: e.target.value.split('\n') })}
                              placeholder="Mỗi dòng là 1 mục gạch đầu dòng..."
                              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sm leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
                            />
                          ) : type === 'quote' ? (
                            <textarea
                              rows={2}
                              value={text}
                              onChange={(e) => updateBlockAt(idx, { text: e.target.value })}
                              placeholder="Nhập nội dung trích dẫn..."
                              className="w-full rounded border-l-4 border-indigo-400 border-y border-r border-slate-200 bg-white px-2.5 py-1.5 text-sm italic text-slate-700 focus:border-indigo-500 focus:outline-none"
                            />
                          ) : (
                            <textarea
                              rows={Math.max(2, Math.min(8, Math.ceil((text.length || 60) / 95)))}
                              value={text}
                              onChange={(e) => updateBlockAt(idx, { text: e.target.value })}
                              placeholder="Nhập nội dung đoạn văn..."
                              className="w-full rounded border border-slate-200 bg-white px-2.5 py-1.5 text-sm leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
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
