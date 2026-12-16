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
  History,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { ArticleRecord, ArticleVersionRecord, MediaAssetRecord } from '../../../server/types.js';
import { REWRITE_TONES, slugify } from '../../../server/types.js';
import { api } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

interface Props {
  article: ArticleRecord;
  isAdmin?: boolean;
  onPublishNow?: (articleId: string) => Promise<void>;
  onClose: () => void;
  onUpdated: (a: ArticleRecord) => void;
}

type TabKey = 'content' | 'seo' | 'images' | 'preview' | 'versions' | 'json';

export function ArticleModal({ article, isAdmin = true, onPublishNow, onClose, onUpdated }: Props) {
  const [form, setForm] = useState<ArticleRecord>(article);
  const [tab, setTab] = useState<TabKey>('content');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [universalJson, setUniversalJson] = useState<string>('');
  const [hasUnsaved, setHasUnsaved] = useState(!article.article_id);
  const [authorsList, setAuthorsList] = useState<Array<{ id: string; name: string; role?: string }>>([]);
  const [previewMode, setPreviewMode] = useState<'reader' | 'template'>('reader');
  const [templatePreviewHtml, setTemplatePreviewHtml] = useState<string>('');
  const [templatePreviewLoading, setTemplatePreviewLoading] = useState<boolean>(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<{ savedAt: string; form: ArticleRecord } | null>(null);
  const [versions, setVersions] = useState<ArticleVersionRecord[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAssetRecord[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);

  const draftStorageKey = `postcms_draft_${article.website_id}_${article.article_id || 'new'}`;

  const isUnsavedNew = !form.article_id;
  const isPublishedLive = form.publish_status === 'PUBLISHED' || form.editorial_status === 'published';
  const hasUnpublishedEdits = isPublishedLive && (hasUnsaved || form.editorial_status !== 'published');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt?: string; form?: ArticleRecord };
        if (parsed?.form && parsed.savedAt && (parsed.form.title !== article.title || parsed.form.blocks_json !== article.blocks_json)) {
          setRecoverableDraft({ savedAt: parsed.savedAt, form: parsed.form });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [draftStorageKey]);

  // Auto-save unsaved edits every 5s into localStorage so accidental closes/crashes never lose writing
  useEffect(() => {
    if (!hasUnsaved) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftStorageKey, JSON.stringify({ savedAt: new Date().toISOString(), form }));
      } catch {
        // ignore quota error
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [form, hasUnsaved, draftStorageKey]);

  // Warn browser tab close when unsaved
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsaved]);

  // Keyboard shortcuts: Ctrl+S / Cmd+S to save, Esc to close (with unsaved guard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!busy) void saveChanges(false);
      } else if (e.key === 'Escape' && !confirmDlg) {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  function clearAutoSavedDraft() {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
    setRecoverableDraft(null);
  }

  async function loadVersionsTab() {
    setTab('versions');
    if (!form.article_id) return;
    try {
      const res = await api.listArticleVersions(form.website_id, form.article_id);
      setVersions(res.versions);
    } catch {
      setVersions([]);
    }
  }

  async function loadImagesTab() {
    setTab('images');
    try {
      const res = await api.listMedia(form.website_id);
      setMediaAssets(res.assets);
    } catch {
      setMediaAssets([]);
    }
  }

  async function handleUploadImageFile(file: File, setAsFeaturedIfEmpty = true) {
    if (!file || !file.type.startsWith('image/')) {
      setMsg('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WebP, GIF).');
      return;
    }
    setUploadingImg(true);
    setMsg('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
        reader.readAsDataURL(file);
      });
      const res = await api.uploadMedia(form.website_id, { dataUrl, filename: file.name });
      const curBlocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
      const nextBlocks = [
        ...curBlocks,
        { type: 'image', src: res.url, alt: form.title || file.name.replace(/\.[^.]+$/, ''), caption: '' }
      ];
      setForm((prev) => {
        const synced = syncDerivedFields(prev, nextBlocks, { cleanEmpty: false });
        return {
          ...synced,
          original_image_url:
            setAsFeaturedIfEmpty && !prev.original_image_url.trim() ? res.url : synced.original_image_url
        };
      });
      setHasUnsaved(true);
      setMsg(`Đã tải ảnh "${res.filename}" lên thành công & chèn vào bài viết!`);
      void api.listMedia(form.website_id).then((r) => setMediaAssets(r.assets)).catch(() => {});
    } catch (err) {
      setMsg(`Lỗi tải ảnh: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUploadingImg(false);
    }
  }

  function requestClose() {
    if (hasUnsaved) {
      setConfirmDlg({
        title: 'Bạn có thay đổi chưa lưu',
        description: 'Nội dung bạn vừa chỉnh sửa chưa được lưu vào cơ sở dữ liệu (đã có bản nháp tự động trong trình duyệt). Bạn có chắc muốn đóng cửa sổ biên tập?',
        confirmLabel: 'Đóng không lưu',
        tone: 'danger',
        onConfirm: () => {
          onClose();
        }
      });
      return;
    }
    onClose();
  }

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
    setMsg('Đã đồng bộ chính xác Slug, Excerpt, SEO Title, Meta Description, Ảnh đại diện & JSON từ nội dung hiện tại!');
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

  async function saveChanges(forceDraft = false): Promise<ArticleRecord | undefined> {
    const parsedBlocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
    const syncedTarget = syncDerivedFields(form, parsedBlocks, { cleanEmpty: true });
    setForm(syncedTarget);

    let finalSaved: ArticleRecord | undefined;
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
      clearAutoSavedDraft();
      finalSaved = saved;
      return saved;
    });
    return finalSaved;
  }

  async function handleSaveAndPublish() {
    if (!onPublishNow) return;
    const saved = await saveChanges(false);
    if (!saved?.article_id) return;
    setBusy(isPublishedLive ? 'Đang cập nhật bài viết lên Web Live & xóa Cache CDN' : 'Đang xuất bản bài viết lên Web Live & xóa Cache CDN');
    setMsg('');
    try {
      await onPublishNow(saved.article_id);
      setMsg(
        isPublishedLive
          ? 'Đã lưu & cập nhật bài viết lên Web Live + xóa cache CDN thành công!'
          : 'Đã lưu & xuất bản bài viết lên Web Live + xóa cache CDN thành công!'
      );
    } catch (err) {
      setMsg(`Lỗi xuất bản: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function loadRealTemplatePreview() {
    setPreviewMode('template');
    setTemplatePreviewLoading(true);
    try {
      const html = await api.previewTemplateDraft(form.website_id, 'post', undefined, 'auto', form);
      setTemplatePreviewHtml(html);
    } catch (err) {
      setMsg(`Lỗi xem thử Template thật: ${err instanceof Error ? err.message : String(err)}`);
      setTemplatePreviewHtml('');
    } finally {
      setTemplatePreviewLoading(false);
    }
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
          ? 'AI đã giữ nguyên 100% nội dung bài viết và cập nhật chuẩn xác Tiêu đề, Slug, Excerpt, Chuyên mục, Tags & SEO! Bấm "Lưu" để hoàn tất.'
          : 'AI đã Rewrite nội dung & cập nhật toàn bộ SEO vào khung bên dưới (CHƯA lưu DB). Kiểm tra xong hãy bấm "Lưu"!'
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

  function applyClipboardContent(html: string, plain: string) {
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

  function handleRichPaste(e: ClipboardEvent<HTMLDivElement>) {
    e.preventDefault();
    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');
    applyClipboardContent(html, plain);
  }

  async function handlePasteFromClipboardButton() {
    try {
      let html = '';
      let plain = '';
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          if (item.types.includes('text/html')) {
            html = await (await item.getType('text/html')).text();
          }
          if (item.types.includes('text/plain')) {
            plain = await (await item.getType('text/plain')).text();
          }
        }
      } else if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        plain = await navigator.clipboard.readText();
      }
      if (!html && !plain) {
        setMsg('Clipboard đang trống hoặc trình duyệt chưa cấp quyền đọc. Bạn cũng có thể nhấn Ctrl + V trực tiếp khi bài trống.');
        return;
      }
      applyClipboardContent(html, plain);
    } catch {
      setMsg('Trình duyệt chặn đọc Clipboard tự động — hãy bấm Ctrl + V vào ô dán hoặc cấp quyền Clipboard cho trang.');
    }
  }

  const blocks = safeParse<Array<Record<string, unknown>>>(form.blocks_json, []);
  const candidates = safeParse<Array<{ url: string; alt?: string; caption?: string }>>(form.candidate_images_json, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D1B12]/55 p-3 backdrop-blur-xs sm:p-4">
      <div className="clay-card flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden bg-[#FFFDF9] dark:bg-[#271F1C]">
        {/* Claymorphism Warm Header */}
        <div className="flex items-center justify-between border-b-2 border-orange-200/80 bg-gradient-to-r from-[#2D1B12] via-[#3F261A] to-[#4F2F1E] px-5 py-3.5 text-white dark:border-[#44342D]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-orange-500 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-white shadow-xs">
                {form.article_id || 'BÀI THỦ CÔNG MỚI'}
              </span>
              <span className="text-xs font-semibold text-orange-200">{form.website_id}</span>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-orange-100">
                {form.editorial_status}
              </span>
              {(isUnsavedNew || hasUnsaved) && (
                <span className="rounded-full bg-amber-400/25 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-200">
                  ● Chưa lưu vào DB
                </span>
              )}
              {hasUnpublishedEdits && (
                <span className="rounded-full border border-amber-300/60 bg-amber-500/30 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-100">
                  Có sửa đổi chưa lên Live
                </span>
              )}
            </div>
            <h2 className="font-display mt-1 line-clamp-1 text-base font-extrabold text-white">
              {form.title || form.source_url || 'Nhập tiêu đề hoặc dán bài viết từ Clipboard...'}
            </h2>
          </div>
          <button
            onClick={requestClose}
            aria-label="Đóng cửa sổ biên tập"
            className="rounded-xl bg-white/10 p-2 text-orange-100 transition hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {recoverableDraft && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900">
            <span>
              <strong>Phát hiện bản nháp tự động lưu</strong> lúc {new Date(recoverableDraft.savedAt).toLocaleTimeString('vi-VN')} (chưa lưu vào DB).
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setForm(recoverableDraft.form);
                  setHasUnsaved(true);
                  setRecoverableDraft(null);
                  setMsg('Đã khôi phục bản nháp tự động lưu! Hãy bấm Lưu để ghi vào DB.');
                }}
                className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
              >
                Khôi phục nháp
              </button>
              <button
                type="button"
                onClick={clearAutoSavedDraft}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800"
              >
                Bỏ qua
              </button>
            </div>
          </div>
        )}

        {/* Data Completeness & Live Sync Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-orange-100 bg-[#FFFBF5] px-5 py-2 text-xs dark:border-[#3A2D28] dark:bg-[#211916]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${form.title.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
              {form.title.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.title.trim() ? 'Tiêu đề' : 'Thiếu tiêu đề'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${form.slug.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.slug.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.slug.trim() ? `/${form.slug.trim().slice(0, 28)}` : 'Thiếu Slug'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${blocks.length > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {blocks.length} blocks · {candidates.length} ảnh
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${form.featured_image_path || form.original_image_url ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.featured_image_path || form.original_image_url ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.featured_image_path || form.original_image_url ? 'Ảnh đại diện' : 'Chưa có ảnh đại diện'}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${form.seo_title.trim() && form.meta_description.trim() ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {form.seo_title.trim() && form.meta_description.trim() ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              {form.seo_title.trim() && form.meta_description.trim() ? 'SEO đủ' : 'Thiếu SEO'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSyncDerivedFromContent}
            className="clay-btn clay-btn-soft px-3 py-1 text-[11px]"
          >
            <RefreshCw className="h-3 w-3 text-orange-600" /> Đồng bộ SEO &amp; JSON
          </button>
        </div>

        {(form.created_by || form.updated_by || form.approved_by || form.published_by) && (
          <div className="flex flex-wrap items-center gap-3 border-b border-orange-100/80 bg-white/70 px-5 py-1.5 text-[11px] text-[#8A6450] dark:border-[#3A2D28] dark:bg-[#1C1614] dark:text-orange-200/70">
            {form.created_by && <span>Tạo bởi: <strong className="text-[#2D1B12] dark:text-orange-100">{form.created_by}</strong></span>}
            {form.updated_by && <span>· Sửa cuối: <strong className="text-[#2D1B12] dark:text-orange-100">{form.updated_by}</strong></span>}
            {form.approved_by && <span>· Duyệt: <strong className="text-emerald-700 dark:text-emerald-300">{form.approved_by}</strong></span>}
            {form.published_by && <span>· Xuất bản: <strong className="text-sky-700 dark:text-sky-300">{form.published_by}</strong></span>}
          </div>
        )}

        {/* Unified AI Toolbar (Rewrite Mode & Tone live here instead of above Title!) + Save & Publish */}
        <div className="flex flex-wrap items-center gap-2 border-b-2 border-orange-100 bg-orange-50/50 px-5 py-2.5 text-xs dark:border-[#3A2D28] dark:bg-[#1E1714]">
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={form.rewrite_mode}
              onChange={(e) => updateForm({ rewrite_mode: e.target.value as 'rewrite' | 'keep_source' })}
              aria-label="Chế độ Rewrite"
              className="rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#2D1B12]"
            >
              <option value="rewrite">AI: Có Rewrite</option>
              <option value="keep_source">AI: Giữ nguồn</option>
            </select>
            <select
              value={form.rewrite_tone}
              onChange={(e) => updateForm({ rewrite_tone: e.target.value })}
              aria-label="Văn phong (Tone)"
              className="max-w-[190px] rounded-xl border-2 border-orange-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#2D1B12]"
            >
              {REWRITE_TONES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {!isUnsavedNew && form.source_url ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  disabled={Boolean(busy)}
                  onClick={() =>
                    runAction('Crawl lại nội dung & lọc ảnh chính xác từ URL gốc', async () => {
                      setBusy('Đang crawl lại URL & AI kiểm định nội dung/ảnh Featured...');
                      setHasUnsaved(false);
                      return (
                        await api.extractArticle(form.website_id, form.article_id, {
                          forceRefresh: true,
                          useAiVerify: true
                        })
                      ).article;
                    })
                  }
                  title="Tải lại URL gốc, tự lọc bỏ logo/SVG/header/footer và dùng AI xác nhận đúng nội dung & ảnh Featured"
                  className="clay-btn clay-btn-soft px-2.5 py-1.5 text-[11px] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-sky-600" /> Crawl lại URL
                </button>
                <button
                  disabled={Boolean(busy)}
                  onClick={() =>
                    runAction('Chạy AI trọn gói (Extract → Viết → SEO → Validate)', async () => {
                      setBusy('1/4 Extract & AI kiểm định nội dung/ảnh...');
                      await api.extractArticle(form.website_id, form.article_id, {
                        forceRefresh: true,
                        useAiVerify: true
                      });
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
                  className="clay-btn clay-btn-sky px-3 py-1.5 text-[11px] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Chạy AI trọn gói
                </button>
              </div>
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
              className="clay-btn clay-btn-soft px-3 py-1.5 text-[11px] disabled:opacity-50"
            >
              {form.rewrite_mode === 'keep_source' ? (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-orange-600" /> AI Cập nhật SEO
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5 text-orange-600" /> AI Rewrite ({form.rewrite_count})
                </>
              )}
            </button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {form.editorial_status === 'approved' && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void saveChanges(true)}
                className="clay-btn clay-btn-soft px-2.5 py-1.5 text-[11px] disabled:opacity-50"
              >
                Đưa về nháp
              </button>
            )}
            <button
              disabled={Boolean(busy)}
              onClick={() => void saveChanges(false)}
              className="clay-btn clay-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Lưu
            </button>
            {isAdmin && onPublishNow && (
              <button
                disabled={Boolean(busy)}
                onClick={() => void handleSaveAndPublish()}
                title="Lưu thay đổi, tự kiểm định và đẩy thẳng bài viết này lên Web Live + Xóa Cache CDN"
                className="clay-btn clay-btn-mint px-4 py-1.5 text-xs disabled:opacity-50"
              >
                <Rocket className="h-3.5 w-3.5" /> {isPublishedLive ? 'Lưu & Cập nhật Live' : 'Lưu & Xuất bản Live'}
              </button>
            )}
          </div>
        </div>

        {busy && (
          <div className="flex items-center gap-2 border-b border-orange-200 bg-orange-50 px-5 py-2 text-xs font-bold text-orange-900 dark:border-orange-500/30 dark:bg-orange-950/50 dark:text-orange-200">
            <img src="/brand/spinner-loading.svg" alt="Đang xử lý..." className="h-5 w-5 shrink-0" />
            <span>Đang xử lý: {busy}...</span>
          </div>
        )}
        {!busy && msg && (
          <div className="border-b border-orange-100 px-5 py-2 dark:border-[#3A2D28]">
            <SmartAlert message={msg} onDismiss={() => setMsg('')} compact />
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap border-b-2 border-orange-100 bg-[#FFFDF9] px-5 text-xs font-extrabold dark:border-[#3A2D28] dark:bg-[#271F1C]">
          {(
            [
              ['content', 'Nội dung bài viết'],
              ['seo', 'SEO Metadata'],
              ['images', `Hình ảnh (${candidates.length})`],
              ['preview', 'Xem trước (Preview)'],
              ...(form.article_id ? ([['versions', 'Lịch sử phiên bản']] as Array<[TabKey, string]>) : []),
              ['json', 'JSON & Validation']
            ] as Array<[TabKey, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() =>
                k === 'json' ? loadJsonTab() : k === 'versions' ? void loadVersionsTab() : k === 'images' ? void loadImagesTab() : setTab(k)
              }
              className={`border-b-3 px-4 py-2.5 transition ${
                tab === k
                  ? 'border-orange-500 text-orange-600 dark:text-orange-400'
                  : 'border-transparent text-[#8A6450] hover:text-[#2D1B12] dark:hover:text-white'
              }`}
            >
              {k === 'preview' && <Eye className="mr-1 inline h-3.5 w-3.5" />}
              {k === 'images' && <ImageIcon className="mr-1 inline h-3.5 w-3.5" />}
              {k === 'versions' && <History className="mr-1 inline h-3.5 w-3.5" />}
              {k === 'json' && <FileJson className="mr-1 inline h-3.5 w-3.5" />}
              {label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto bg-[#FFF7ED]/50 p-5 dark:bg-[#1A1412]">
          {tab === 'content' && (
            <div className="space-y-4">
              <div>
                <label className="text-xs font-extrabold text-[#5C3D2E]">Tiêu đề bài viết (H1)</label>
                <input
                  value={form.title}
                  onChange={(e) => updateForm({ title: e.target.value })}
                  placeholder="Nhập tiêu đề bài viết..."
                  className="mt-1 w-full rounded-2xl border-2 border-orange-200 bg-white px-3.5 py-2.5 text-base font-bold text-[#2D1B12] focus:border-orange-400 focus:outline-none"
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
              {/* Smart Clipboard Paste Button + Inline Visual Block Editor */}
              <div className="clay-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#2D1B12]">
                    <ClipboardPaste className="h-4 w-4 text-orange-600" />
                    Nội dung bài viết ({blocks.length} blocks)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboardButton()}
                      className="clay-btn clay-btn-primary px-3 py-1 text-[11px]"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" /> Dán từ Clipboard
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('paragraph')}
                      className="clay-btn clay-btn-soft px-2.5 py-1 text-[11px]"
                    >
                      <Plus className="h-3 w-3 text-orange-600" /> Đoạn văn
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('heading')}
                      className="clay-btn clay-btn-soft px-2.5 py-1 text-[11px]"
                    >
                      <Plus className="h-3 w-3 text-orange-600" /> Tiêu đề
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('image')}
                      className="clay-btn clay-btn-soft px-2.5 py-1 text-[11px]"
                    >
                      <ImageIcon className="h-3 w-3 text-emerald-600" /> Thêm ảnh
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('list')}
                      className="clay-btn clay-btn-soft px-2.5 py-1 text-[11px]"
                    >
                      <Plus className="h-3 w-3 text-sky-600" /> Danh sách
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlock('quote')}
                      className="clay-btn clay-btn-soft px-2.5 py-1 text-[11px]"
                    >
                      <Plus className="h-3 w-3 text-violet-600" /> Trích dẫn
                    </button>
                    {blocks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => commitBlocks([])}
                        className="rounded-xl border-2 border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        Xóa trắng
                      </button>
                    )}
                  </div>
                </div>

                {/* Empty-state Ctrl+V Smart Paste zone (only shown when article has no blocks yet) */}
                {blocks.length === 0 && (
                  <div
                    contentEditable
                    suppressContentEditableWarning
                    onPaste={handleRichPaste}
                    onInput={(e) => {
                      e.currentTarget.textContent = '';
                    }}
                    data-placeholder="Click vào đây và nhấn Ctrl + V để dán trọn bài viết (gồm cả tiêu đề, chữ và hình ảnh), hoặc bấm nút 'Dán từ Clipboard' / '+ Đoạn văn' ở trên..."
                    className="cursor-text rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50/50 px-4 py-8 text-center text-xs font-semibold text-[#8A6450] empty:before:content-[attr(data-placeholder)] focus:border-orange-500 focus:bg-white focus:outline-none dark:border-[#5C463C] dark:bg-[#211916]"
                  />
                )}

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
              {/* Upload image from computer or paste from clipboard */}
              <div
                onPaste={(e) => {
                  const item = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith('image/'));
                  const file = item?.getAsFile();
                  if (file) {
                    e.preventDefault();
                    void handleUploadImageFile(file);
                  }
                }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-orange-300 bg-orange-50/50 p-4"
              >
                <div>
                  <div className="text-xs font-extrabold text-[#2D1B12]">Tải ảnh trực tiếp từ máy tính hoặc dán Ctrl+V</div>
                  <p className="mt-0.5 text-[11px] text-[#8A6450]">
                    Hỗ trợ PNG, JPG, WebP, GIF (tối đa 10MB). Ảnh sẽ tự động đóng gói đẩy lên Bunny CDN khi xuất bản.
                  </p>
                </div>
                <label className="clay-btn clay-btn-primary cursor-pointer px-4 py-2 text-xs">
                  {uploadingImg ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  {uploadingImg ? 'Đang tải lên...' : 'Chọn ảnh từ máy'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    disabled={uploadingImg}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImageFile(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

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
            <div className="space-y-4">
              {/* Preview Mode Switcher: Reader vs Real Website Template */}
              <div className="clay-card flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewMode('reader')}
                    className={`clay-btn px-3.5 py-1.5 text-xs ${
                      previewMode === 'reader' ? 'clay-btn-primary' : 'clay-btn-soft'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" /> Xem nhanh (Reader)
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadRealTemplatePreview()}
                    className={`clay-btn px-3.5 py-1.5 text-xs ${
                      previewMode === 'template' ? 'clay-btn-sky' : 'clay-btn-soft'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Xem thử trên Template thật
                  </button>
                </div>

                {previewMode === 'template' && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      aria-label="Xem thử giao diện Desktop"
                      className={`rounded-xl border-2 p-1.5 ${
                        previewDevice === 'desktop' ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-orange-100 bg-white text-[#8A6450]'
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      aria-label="Xem thử giao diện Mobile"
                      className={`rounded-xl border-2 p-1.5 ${
                        previewDevice === 'mobile' ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-orange-100 bg-white text-[#8A6450]'
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void loadRealTemplatePreview()}
                      className="clay-btn clay-btn-soft px-3 py-1 text-[11px]"
                    >
                      <RefreshCw className={`h-3 w-3 ${templatePreviewLoading ? 'animate-spin' : ''}`} /> Làm mới
                    </button>
                  </div>
                )}
              </div>

              {previewMode === 'template' ? (
                <div className="clay-card flex h-[62vh] w-full justify-center overflow-hidden bg-orange-100/50 p-2 dark:bg-[#14100E]">
                  {templatePreviewLoading ? (
                    <div className="flex h-full items-center gap-2 text-xs font-bold text-[#5C3D2E]">
                      <Loader2 className="h-4 w-4 animate-spin text-orange-600" /> Đang render bài viết trên Template thật của website...
                    </div>
                  ) : templatePreviewHtml ? (
                    <iframe
                      title="Xem thử bài viết trên Template thật"
                      srcDoc={templatePreviewHtml}
                      className={`h-full rounded-2xl border-2 border-orange-200 bg-white shadow-sm transition-all ${
                        previewDevice === 'mobile' ? 'w-[390px]' : 'w-full'
                      }`}
                    />
                  ) : (
                    <div className="flex h-full items-center text-xs font-semibold text-[#8A6450]">
                      Không tải được bản xem thử Template thật. Hãy kiểm tra cấu hình Template Studio của website này.
                    </div>
                  )}
                </div>
              ) : (
                <article className="clay-card mx-auto max-w-3xl space-y-4 p-6 lg:p-8">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-orange-600">{form.category || 'Tin tức'}</div>
                  <h1 className="font-display text-2xl font-extrabold leading-snug text-[#2D1B12]">{form.title || '(Chưa có tiêu đề)'}</h1>
                  <p className="text-base italic text-[#5C3D2E]">{form.excerpt}</p>
                  {(form.featured_image_path || form.original_image_url) && (
                    <figure>
                      <img
                        src={
                          (form.featured_image_path || form.original_image_url).startsWith('/')
                            ? `/api/templates/${encodeURIComponent(form.website_id)}/static/${(form.featured_image_path || form.original_image_url).replace(/^\/+/, '')}`
                            : form.featured_image_path || form.original_image_url
                        }
                        alt={form.image_alt}
                        className="w-full rounded-2xl border-2 border-orange-100 object-cover"
                      />
                      {form.image_caption && <figcaption className="mt-1.5 text-center text-xs text-[#8A6450]">{form.image_caption}</figcaption>}
                    </figure>
                  )}
                  <div className="space-y-3 text-[15px] leading-relaxed text-[#2D1B12]">
                    {blocks.map((b, i) => {
                      const bodyTxt = String(b.text ?? b.content ?? '');
                      if (b.type === 'heading') {
                        return (
                          <h2 key={i} className="font-display pt-2 text-lg font-extrabold text-[#2D1B12]">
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
                            <img src={imgSrc} alt={String(b.alt || '')} className="w-full rounded-2xl" />
                            {Boolean(b.caption) && <figcaption className="mt-1 text-center text-xs text-[#8A6450]">{String(b.caption)}</figcaption>}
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
                          <blockquote key={i} className="rounded-r-2xl border-l-4 border-orange-400 bg-orange-50/70 py-2.5 pl-4 italic text-[#5C3D2E]">
                            {bodyTxt}
                          </blockquote>
                        );
                      }
                      return <p key={i}>{bodyTxt}</p>;
                    })}
                  </div>
                </article>
              )}
            </div>
          )}

          {tab === 'versions' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase text-[#5C3D2E]">
                  Lịch sử phiên bản bài viết (tự động chụp tối đa 10 bản gần nhất)
                </h4>
                <button
                  type="button"
                  onClick={() => void loadVersionsTab()}
                  className="clay-btn clay-btn-soft px-3 py-1 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" /> Làm mới
                </button>
              </div>
              {versions.length === 0 ? (
                <div className="rounded-2xl border border-orange-200 bg-white p-6 text-center text-xs text-slate-500">
                  Chưa có phiên bản lịch sử nào cho bài viết này (snapshot tự động lưu trước khi AI Rewrite hoặc khôi phục).
                </div>
              ) : (
                <div className="space-y-2">
                  {versions.map((v) => (
                    <div
                      key={v.version_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-white p-3.5 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900">{v.title || '(Không tiêu đề)'}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {new Date(v.created_at).toLocaleString('vi-VN')} · {v.reason || 'Snapshot'} · bởi{' '}
                          <strong>{v.created_by || 'Hệ thống'}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() =>
                          runAction('Khôi phục phiên bản cũ', async () => {
                            const res = await api.restoreArticleVersion(form.website_id, form.article_id, v.version_id);
                            setHasUnsaved(false);
                            return res.article;
                          })
                        }
                        className="clay-btn clay-btn-soft px-3 py-1.5 text-[11px]"
                      >
                        <History className="h-3.5 w-3.5 text-orange-600" /> Khôi phục bản này
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'json' && (
            <div className="space-y-4">
              {form.validation_report && (
                <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-3.5 text-xs whitespace-pre-wrap text-amber-950">
                  <strong>Validation Report ({form.validation_status}):</strong>
                  {'\n'}
                  {form.validation_report}
                </div>
              )}
              <details className="clay-card p-4">
                <summary className="cursor-pointer text-xs font-extrabold text-[#2D1B12]">
                  Chỉnh sửa Structured Content Blocks (JSON nâng cao) — bấm để mở
                </summary>
                <textarea
                  rows={10}
                  value={form.blocks_json}
                  onChange={(e) => updateForm({ blocks_json: e.target.value })}
                  className="mt-3 w-full rounded-2xl border-2 border-orange-200 bg-orange-50/40 px-3 py-2 font-mono text-xs"
                />
              </details>
              <pre className="max-h-[55vh] overflow-auto rounded-2xl border-2 border-orange-200/40 bg-[#1A1412] p-4 text-xs text-emerald-300">
                {universalJson || 'Đang tải...'}
              </pre>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />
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
