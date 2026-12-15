import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Cloud,
  Code2,
  Compass,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe,
  HardDrive,
  LayoutTemplate,
  Library,
  Loader2,
  Lock,
  Monitor,
  RefreshCw,
  Rocket,
  Save,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Wrench
} from 'lucide-react';
import type {
  SavedTemplateRecord,
  TemplateWorkflowAnalysis,
  WebsiteTemplateRecord
} from '../../../server/services/templates.js';
import type {
  CrawlRenderMode,
  CrawlTargetPart,
  CrawlTemplateResult
} from '../../../server/services/templateCrawler.js';
import { api, type LiveBunnyTemplateInfo, type WebsiteWithStats } from '../api.js';
import { SmartAlert } from './SmartAlert.js';
import { ConfirmDialog, type ConfirmDialogState } from './ui/index.js';

interface Props {
  websites: WebsiteWithStats[];
  initialWebsiteId?: string;
  onWebsitesChanged?: () => void;
  remoteChangeVersion?: number;
}

type StudioTab = 'workflow' | 'crawler' | 'preview' | 'source' | 'library';
type SourceFileTab = 'post' | 'card' | 'home' | 'archive';
type PreviewDevice = 'desktop' | 'tablet' | 'mobile';

const PRESET_CARDS: Array<{ id: string; title: string; tag: string; desc: string }> = [
  {
    id: 'elysian_biophilic',
    title: 'Elysian Biophilic Luxury',
    tag: 'Khuyên dùng BĐS',
    desc: 'Card ảnh 16:10, badge chuyên mục nổi, bài viết thoáng + Related Posts 3 cột.'
  },
  {
    id: 'modern_magazine',
    title: 'Modern Magazine',
    tag: '3 cột bo tròn',
    desc: 'Card bo tròn đổ bóng nhẹ, thừa hưởng font & màu chủ đạo từ CSS gốc.'
  },
  {
    id: 'real_estate_luxury',
    title: 'Real Estate Luxury',
    tag: 'Dự án cao cấp',
    desc: 'Khung mảnh, ảnh lớn sắc nét, tiêu đề căn giữa sang trọng.'
  },
  {
    id: 'editorial_classic',
    title: 'Editorial Classic',
    tag: 'Báo điện tử ngang',
    desc: 'Card nằm ngang ảnh trái – chữ phải, đọc tin tức nhanh gọn.'
  },
  {
    id: 'compact_news',
    title: 'Compact News',
    tag: '4 cột gọn nhẹ',
    desc: 'Hiển thị nhiều bài viết trên cùng một màn hình.'
  }
];

const PLACEHOLDERS: Record<SourceFileTab, Array<{ tag: string; desc: string }>> = {
  post: [
    { tag: '{{SEO_HEAD}}', desc: 'Title, Meta, Canonical, OG, JSON-LD' },
    { tag: '{{POST_BREADCRUMBS}}', desc: 'Breadcrumb chuẩn WP (Trang chủ / Chuyên mục / Bài)' },
    { tag: '{{POST_ID}}', desc: 'Mã bài viết (WP Post ID)' },
    { tag: '{{POST_TITLE}}', desc: 'Tiêu đề H1 bài viết' },
    { tag: '{{POST_SLUG}}', desc: 'Slug đường dẫn bài viết' },
    { tag: '{{POST_URL}}', desc: 'URL đầy đủ (Canonical)' },
    { tag: '{{POST_EXCERPT}}', desc: 'Đoạn tóm tắt ngắn (Sapo)' },
    { tag: '{{POST_CONTENT}}', desc: 'Toàn bộ nội dung blocks bài viết' },
    { tag: '{{POST_IMAGE}}', desc: 'Ảnh đại diện (Featured Image)' },
    { tag: '{{POST_IMAGE_ALT}}', desc: 'Thuộc tính Alt ảnh đại diện' },
    { tag: '{{POST_IMAGE_CAPTION}}', desc: 'Chú thích ảnh đại diện' },
    { tag: '{{POST_IMAGE_CREDIT}}', desc: 'Nguồn ảnh đại diện' },
    { tag: '{{POST_CATEGORY}}', desc: 'Tên chuyên mục' },
    { tag: '{{POST_CATEGORY_SLUG}}', desc: 'Slug chuyên mục' },
    { tag: '{{POST_CATEGORY_URL}}', desc: 'Link lọc theo chuyên mục' },
    { tag: '{{POST_TAGS}}', desc: 'Danh sách thẻ Tags (HTML pills)' },
    { tag: '{{POST_AUTHOR}}', desc: 'Tên tác giả' },
    { tag: '{{POST_AUTHOR_ROLE}}', desc: 'Chức danh tác giả (từ Settings)' },
    { tag: '{{POST_DATE}}', desc: 'Ngày đăng (DD/MM/YYYY)' },
    { tag: '{{POST_DATE_ISO}}', desc: 'Ngày đăng ISO-8601 (thẻ <time>)' },
    { tag: '{{POST_MODIFIED_DATE}}', desc: 'Ngày cập nhật gần nhất' },
    { tag: '{{POST_READING_TIME}}', desc: 'Thời gian đọc ước tính' },
    { tag: '{{RELATED_POSTS}}', desc: 'Khối lưới Bài viết liên quan' },
    { tag: '{{SITE_NAME}}', desc: 'Tên website' },
    { tag: '{{SITE_URL}}', desc: 'Tên miền gốc website' }
  ],
  card: [
    { tag: '{{CARD_URL}}', desc: 'Link bài viết (đúng Slug WP)' },
    { tag: '{{CARD_FULL_URL}}', desc: 'Link đầy đủ kèm domain' },
    { tag: '{{CARD_IMAGE}}', desc: 'Ảnh thumbnail của card' },
    { tag: '{{CARD_ALT}}', desc: 'Alt ảnh đại diện' },
    { tag: '{{CARD_TITLE}}', desc: 'Tiêu đề bài viết' },
    { tag: '{{CARD_EXCERPT}}', desc: 'Mô tả ngắn (Excerpt)' },
    { tag: '{{CARD_CATEGORY}}', desc: 'Chuyên mục chính' },
    { tag: '{{CARD_CATEGORY_URL}}', desc: 'Link chuyên mục' },
    { tag: '{{CARD_AUTHOR}}', desc: 'Tên tác giả' },
    { tag: '{{CARD_DATE}}', desc: 'Ngày đăng (DD/MM/YYYY)' },
    { tag: '{{CARD_DATE_ISO}}', desc: 'Ngày đăng ISO-8601' },
    { tag: '{{CARD_READING_TIME}}', desc: 'Thời gian đọc ước tính' },
    { tag: '{{CARD_TAGS}}', desc: 'Thẻ Tags HTML' },
    { tag: '{{CARD_TAGS_TEXT}}', desc: 'Chuỗi Tags (cho data-pcms-tags)' }
  ],
  home: [
    { tag: '{{SITE_NAME}}', desc: 'Tên website' },
    { tag: '{{SITE_URL}}', desc: 'URL gốc website' },
    { tag: '{{ARCHIVE_URL}}', desc: 'Đường dẫn trang Tin tức (/tin-tuc/)' },
    { tag: '{{NEWS_GRID_CARDS}}', desc: 'Vị trí chèn Grid Loop Cards tin mới nhất' }
  ],
  archive: [
    { tag: '{{SEO_HEAD}}', desc: 'Title, Meta, Canonical trang Tin tức' },
    { tag: '{{SITE_NAME}}', desc: 'Tên website' },
    { tag: '{{ARCHIVE_TITLE}}', desc: 'Tiêu đề H1 trang Tin tức' },
    { tag: '{{ARCHIVE_TOTAL_POSTS}}', desc: 'Tổng số bài viết' },
    { tag: '{{ARCHIVE_PAGE_CURRENT}}', desc: 'Số trang hiện tại' },
    { tag: '{{ARCHIVE_PAGE_TOTAL}}', desc: 'Tổng số trang' },
    { tag: '{{ARCHIVE_CATEGORIES}}', desc: 'Nút lọc Chuyên mục tức thì' },
    { tag: '{{ARCHIVE_GRID_CARDS}}', desc: 'Lưới danh sách bài viết của trang hiện tại' },
    { tag: '{{ARCHIVE_PAGINATION}}', desc: 'Thanh phân trang (1, 2, 3...)' }
  ]
};

export function TemplateStudioView({ websites, initialWebsiteId, onWebsitesChanged, remoteChangeVersion = 0 }: Props) {
  const [websiteId, setWebsiteId] = useState(initialWebsiteId || websites[0]?.website_id || '');
  const [tpl, setTpl] = useState<WebsiteTemplateRecord | null>(null);
  const [workflow, setWorkflow] = useState<TemplateWorkflowAnalysis | null>(null);
  const [library, setLibrary] = useState<SavedTemplateRecord[]>([]);
  const [assignments, setAssignments] = useState<
    Array<{ website_id: string; active_template_id: string; static_folder_path: string; updated_at: string }>
  >([]);

  const [extractSource, setExtractSource] = useState<'local' | 'bunny'>('local');
  const [samplePostPath, setSamplePostPath] = useState('');
  const [presetId, setPresetId] = useState('elysian_biophilic');
  const [presetScope, setPresetScope] = useState<'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only'>(
    'missing_only'
  );
  const [primaryMode, setPrimaryMode] = useState<'workflow' | 'crawler' | 'library'>('workflow');
  const [studioTab, setStudioTab] = useState<StudioTab>('workflow');
  const [previewTarget, setPreviewTarget] = useState<'post' | 'home' | 'archive'>('post');
  const [previewDevice, setPreviewDevice] = useState<PreviewDevice>('desktop');
  const [previewSource, setPreviewSource] = useState<'bunny' | 'local'>('bunny');
  const [sourceTab, setSourceTab] = useState<SourceFileTab>('post');
  const [previewNonce, setPreviewNonce] = useState(1);
  const [forceRawPreview, setForceRawPreview] = useState(false);

  const [showSaveAsModal, setShowSaveAsModal] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsDesc, setSaveAsDesc] = useState('');

  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [extractReport, setExtractReport] = useState<string[]>([]);

  // Universal AI Website Template Crawler state
  const [crawlSourceUrl, setCrawlSourceUrl] = useState('');
  const [crawlArchiveUrl, setCrawlArchiveUrl] = useState('');
  const [crawlPostUrl, setCrawlPostUrl] = useState('');
  const [crawlRenderMode, setCrawlRenderMode] = useState<CrawlRenderMode>('auto');
  const [crawlTargets, setCrawlTargets] = useState<CrawlTargetPart[]>(['card', 'archive', 'post', 'home']);
  const [crawlStyleNotes, setCrawlStyleNotes] = useState('');
  const [crawlSaveToLib, setCrawlSaveToLib] = useState(true);
  const [crawlLibName, setCrawlLibName] = useState('');
  const [crawlResult, setCrawlResult] = useState<CrawlTemplateResult | null>(null);
  const [crawlDraftTpl, setCrawlDraftTpl] = useState<WebsiteTemplateRecord | null>(null);

  // Live Bunny Template status vs Draft/Crawler preview isolation + Apply-Sync modal
  const [liveBunnyTemplate, setLiveBunnyTemplate] = useState<LiveBunnyTemplateInfo | null>(null);
  const [previewMode, setPreviewMode] = useState<'live' | 'draft' | 'crawler'>('live');
  const [draftPreviewHtml, setDraftPreviewHtml] = useState('');
  const [draftPreviewLoading, setDraftPreviewLoading] = useState(false);
  const [pendingSyncConfirm, setPendingSyncConfirm] = useState<{
    templateLabel: string;
    publishedCount: number;
  } | null>(null);
  const [needsBunnySync, setNeedsBunnySync] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<WebsiteTemplateRecord | null>(null);
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);

  const loadLibrary = useCallback(async () => {
    const res = await api.listSavedTemplates();
    setLibrary(res.templates);
    setAssignments(res.assignments);
  }, []);

  const syncUiFromWorkflow = useCallback((wf: TemplateWorkflowAnalysis | undefined, autoRouteTab = false) => {
    if (!wf) return;
    setWorkflow(wf);
    setForceRawPreview(false);
    if (wf.sources.recommendedSource === 'bunny') setExtractSource('bunny');
    else if (wf.sources.recommendedSource === 'local') setExtractSource('local');
    setPresetScope(wf.stage === 'need_preset' ? 'missing_only' : 'both');
    if (autoRouteTab && wf.stage !== 'ready') {
      setStudioTab('workflow');
    }
  }, []);

  const loadTemplate = useCallback(
    async (id: string, autoRouteTab = true) => {
      if (!id) return;
      const res = await api.getTemplate(id);
      setTpl(res.template);
      setLiveBunnyTemplate(res.liveBunnyTemplate || null);
      setCrawlDraftTpl(null);
      setCrawlResult(null);
      setPreviewMode('live');
      syncUiFromWorkflow(res.workflow, autoRouteTab);
      setPreviewNonce((n) => n + 1);
    },
    [syncUiFromWorkflow]
  );

  // Render unsaved draft or unapproved AI Crawl preview without saving to DB
  useEffect(() => {
    if (studioTab !== 'preview' || previewMode === 'live' || !websiteId) return;
    const targetDraft = previewMode === 'crawler' ? crawlDraftTpl : tpl;
    if (!targetDraft) return;
    let cancelled = false;
    setDraftPreviewLoading(true);
    void api
      .previewTemplateDraft(websiteId, previewTarget, targetDraft, previewSource)
      .then((html) => {
        if (!cancelled) setDraftPreviewHtml(html);
      })
      .catch((err) => {
        if (!cancelled) {
          setDraftPreviewHtml(
            `<div style="padding:24px;font-family:sans-serif;color:#b91c1c">Lỗi render bản xem thử: ${err instanceof Error ? err.message : String(err)}</div>`
          );
        }
      })
      .finally(() => {
        if (!cancelled) setDraftPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [studioTab, previewMode, previewTarget, previewSource, previewNonce, websiteId, crawlDraftTpl, tpl]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (!websiteId && websites[0]?.website_id) {
      setWebsiteId(websites[0].website_id);
    }
  }, [websites, websiteId]);

  useEffect(() => {
    if (websiteId) void loadTemplate(websiteId, true);
  }, [websiteId, loadTemplate]);

  // Auto-reload Template Studio whenever Cloud D1 pulls a remote update from another machine
  useEffect(() => {
    if (remoteChangeVersion > 0 && websiteId) {
      void loadTemplate(websiteId, false);
      void loadLibrary();
    }
  }, [remoteChangeVersion, websiteId, loadTemplate, loadLibrary]);

  if (!tpl) return <div className="p-8 text-sm text-slate-500">Đang tải Template Studio...</div>;

  const currentSite = websites.find((w) => w.website_id === websiteId);

  function promptSyncLiveBunnyArticles(templateLabel: string) {
    if (currentSite?.storage_type === 'bunny' && currentSite.bunny_storage_zone) {
      setNeedsBunnySync(true);
      setPendingSyncConfirm({
        templateLabel,
        publishedCount: (currentSite.stats?.published || 0) + (currentSite.stats?.approved || 0)
      });
    }
  }

  async function handleConfirmSyncLiveBunnyNow(overrideLabel?: string) {
    const label = overrideLabel || pendingSyncConfirm?.templateLabel || activeTplName;
    setPendingSyncConfirm(null);
    setBusy(`Đang đồng bộ toàn bộ bài viết đang live của "${websiteId}" sang Template "${label}" trên Bunny...`);
    setMsg('');
    try {
      const res = await api.publishTemplateToBunny(websiteId);
      setNeedsBunnySync(false);
      await loadTemplate(websiteId, false);
      onWebsitesChanged?.();
      setMsg(
        `Đã đồng bộ toàn bộ bài viết đang live sang Template "${label}" trên Bunny! (${res.result.articleCount} bài, ${res.result.uploadedCount} file` +
          (res.result.cdnPurged ? ' · Đã Purge Cache CDN' : '') +
          ')'
      );
    } catch (err) {
      setMsg(`Lỗi đồng bộ bài viết lên Bunny: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  function getMissingCriticalPostSlots(html: string): string[] {
    if (!html || !html.trim()) return [];
    const required = ['{{POST_TITLE}}', '{{POST_CONTENT}}', '{{SEO_HEAD}}'];
    return required.filter((slot) => !html.includes(slot));
  }

  async function executeSaveForWebsite() {
    if (!tpl) return;
    setBusy('Đang lưu Template cho website hiện tại...');
    setMsg('');
    try {
      const res = await api.saveTemplate(websiteId, tpl);
      setTpl(res.template);
      setSavedSnapshot(res.template);
      setPreviewMode('live');
      syncUiFromWorkflow(res.workflow, false);
      await loadLibrary();
      setPreviewNonce((n) => n + 1);
      setMsg(`Đã lưu Template cho website "${websiteId}"!`);
      promptSyncLiveBunnyArticles(activeTplName);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleSaveForWebsite() {
    if (!tpl) return;
    const missing = getMissingCriticalPostSlots(tpl.post_template_html || '');
    if (missing.length > 0) {
      setConfirmDlg({
        title: 'Cảnh báo thiếu Placeholder quan trọng trong Source HTML!',
        description: `File post.template.html hiện đang thiếu: ${missing.join(', ')}.\nNếu lưu ngay, bài viết xuất bản có thể bị mất tiêu đề, mất nội dung hoặc mất thẻ SEO.\n\nBạn có chắc chắn vẫn muốn lưu không?`,
        confirmLabel: 'Vẫn lưu',
        tone: 'danger',
        onConfirm: () => executeSaveForWebsite()
      });
      return;
    }
    await executeSaveForWebsite();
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
      await loadTemplate(websiteId, false);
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
      const res = await api.assignTemplateToWebsite(targetSiteId, templateId);
      await loadLibrary();
      if (targetSiteId === websiteId) {
        setTpl(res.template);
        syncUiFromWorkflow(res.workflow, false);
        setPreviewNonce((n) => n + 1);
      }
      onWebsitesChanged?.();
      const chosen = library.find((t) => t.id === templateId);
      const chosenName = chosen?.name || templateId;
      setMsg(`Website "${targetSiteId}" đã chuyển sang Template "${chosenName}"!`);
      if (targetSiteId === websiteId) {
        promptSyncLiveBunnyArticles(chosenName);
      }
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  function handleDeleteSaved(id: string, name: string) {
    setConfirmDlg({
      title: `Xóa Template "${name}" khỏi Thư viện?`,
      description: 'Mẫu này sẽ bị xóa khỏi Thư viện dùng chung và đồng bộ xóa lên Cloud D1.',
      confirmLabel: 'Xóa khỏi Thư viện',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.deleteSavedTemplate(id);
          await loadLibrary();
          setMsg(`Đã xóa Template "${name}" khỏi Thư viện.`);
        } catch (err) {
          setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    });
  }

  async function handleExtract(source: 'local' | 'bunny', useAi: boolean) {
    if (!tpl) return;
    if (source === 'local' && !tpl.static_folder_path.trim()) {
      setMsg('Lỗi: Hãy nhập đường dẫn Thư mục Static Local trước khi Tách nhanh.');
      return;
    }
    setBusy(
      source === 'bunny'
        ? useAi
          ? 'Đang lấy HTML từ Bunny Storage & AI phân tích...'
          : 'Đang đọc Header, Footer, CSS & Font trực tiếp từ Bunny Storage...'
        : useAi
          ? 'AI đang phân tích DOM Static Local & tách Template...'
          : 'Đang tách nhanh Header, Footer, CSS & Font từ Static Local...'
    );
    setMsg('');
    try {
      const res = await api.extractTemplate(websiteId, {
        source,
        staticFolderPath: tpl.static_folder_path,
        samplePostRelPath: samplePostPath,
        useAi
      });
      setTpl(res.template);
      setExtractReport(res.report);
      syncUiFromWorkflow(res.workflow, false);
      setPreviewNonce((n) => n + 1);
      await loadLibrary();
      onWebsitesChanged?.();

      if (res.workflow?.stage === 'ready') {
        setStudioTab('preview');
        setMsg('Trang gốc đã có đủ các thành phần! Đã tách thành công Template riêng của website & sẵn sàng Xem thử.');
      } else {
        setStudioTab('workflow');
        setMsg(
          'Bước 1 hoàn tất: Đã lấy xong Header, Footer, CSS & Font Family! Hãy sang Bước 2 chọn Preset để ghép phần còn thiếu.'
        );
      }
    } catch (err) {
      setMsg(`Lỗi tách Template: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleApplyPreset(explicitScope?: 'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only') {
    if (!tpl) return;
    if (workflow && !workflow.shell.ready) {
      setMsg('Lỗi: Hãy hoàn thành Bước 1 (bấm Tách nhanh để lấy Header, Footer, CSS & Font) trước khi ghép Preset!');
      setStudioTab('workflow');
      return;
    }
    setBusy('Đang ghép Preset vào Header, Footer, CSS & Font gốc của website...');
    setMsg('');
    try {
      await api.saveTemplate(websiteId, tpl);
      const res = await api.applyTemplatePreset(websiteId, presetId, explicitScope || presetScope);
      setTpl(res.template);
      setExtractReport(res.report);
      syncUiFromWorkflow(res.workflow, false);
      setPreviewNonce((n) => n + 1);
      if (res.workflow?.stage === 'ready') {
        setStudioTab('preview');
        setMsg('Hoàn tất! Đã ghép Preset vào đúng Header, Footer & CSS gốc — sẵn sàng Xem thử Live & Xuất bản.');
      } else {
        setMsg('Đã áp dụng Preset cho phạm vi đã chọn!');
      }
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  function toggleCrawlTarget(part: CrawlTargetPart) {
    setCrawlTargets((prev) =>
      prev.includes(part) ? (prev.length > 1 ? prev.filter((x) => x !== part) : prev) : [...prev, part]
    );
  }

  async function handleCrawlFromUrl() {
    if (!websiteId) return;
    if (!crawlSourceUrl.trim()) {
      setMsg('Lỗi: Vui lòng nhập URL website mẫu cần AI crawl.');
      return;
    }
    setBusy('AI đang crawl giao diện (hỗ trợ Static / WordPress / React / Next.js) & sinh bộ Template chuẩn WP...');
    setMsg('');
    try {
      const res = await api.crawlTemplateFromUrl(websiteId, {
        sourceUrl: crawlSourceUrl.trim(),
        archiveUrl: crawlArchiveUrl.trim() || undefined,
        samplePostUrl: crawlPostUrl.trim() || undefined,
        renderMode: crawlRenderMode,
        targets: crawlTargets,
        styleNotes: crawlStyleNotes.trim() || undefined,
        archivePath: tpl?.archive_path || '/tin-tuc/',
        archivePerPage: tpl?.archive_per_page || 9,
        homeGridLimit: tpl?.home_grid_limit || 6,
        relatedLimit: tpl?.related_limit || 4,
        saveToLibrary: crawlSaveToLib,
        libraryName: crawlLibName.trim() || undefined,
        applyToWebsite: false
      });
      // Keep AI Crawl result strictly as an unapproved draft candidate — DO NOT overwrite the active live template!
      setCrawlResult(res);
      setCrawlDraftTpl(res.template);
      setExtractReport(res.report);
      if (res.savedLibraryItem) await loadLibrary();
      setMsg(
        `Đã crawl & tổng hợp mẫu thử từ ${crawlSourceUrl.trim()} (${res.detectedTech.framework}${
          res.usedAi ? ' · AI Synthesized' : ' · Token Fallback'
        }). Template đang live của website vẫn giữ nguyên — hãy bấm "Xem thử bản AI Crawl" hoặc "Xác nhận áp dụng"!`
      );
    } catch (err) {
      setMsg(`Lỗi AI Crawl Website: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  async function handleApplyCrawlDraft() {
    if (!crawlDraftTpl) return;
    setBusy('Đang xác nhận áp dụng mẫu AI Crawl làm Template chính của website...');
    setMsg('');
    try {
      const res = await api.saveTemplate(websiteId, crawlDraftTpl);
      setTpl(res.template);
      const appliedLabel =
        crawlResult?.savedLibraryItem?.name ||
        (crawlSourceUrl.trim() ? `AI Crawl (${crawlSourceUrl.trim()})` : 'AI Crawl Custom');
      setCrawlDraftTpl(null);
      setPreviewMode('live');
      syncUiFromWorkflow(res.workflow, false);
      await loadLibrary();
      onWebsitesChanged?.();
      setPreviewNonce((n) => n + 1);
      setMsg(`Đã xác nhận áp dụng Template "${appliedLabel}" cho website "${websiteId}"!`);
      promptSyncLiveBunnyArticles(appliedLabel);
    } catch (err) {
      setMsg(`Lỗi áp dụng mẫu AI Crawl: ${err instanceof Error ? err.message : String(err)}`);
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
      syncUiFromWorkflow(res.workflow, false);
      setPreviewNonce((n) => n + 1);
      setMsg(res.summary);
    } catch (err) {
      setMsg(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy('');
    }
  }

  function handlePublishToBunny() {
    if (!tpl) return;
    setConfirmDlg({
      title: `Xuất bản Template Live cho "${websiteId}"?`,
      description:
        'Hệ thống sẽ render và cập nhật TOÀN BỘ bài viết đã duyệt/đã xuất bản + Trang chủ Grid + Trang Tin tức + Sitemap lên Bunny Storage Live và xóa Cache CDN.',
      confirmLabel: 'Xuất bản Live ngay',
      tone: 'success',
      onConfirm: async () => {
        setBusy(`Đang render & đẩy toàn bộ "${websiteId}" lên Bunny Live + Purge Cache...`);
        setMsg('');
        try {
          await api.saveTemplate(websiteId, tpl);
          const res = await api.publishTemplateToBunny(websiteId);
          await loadTemplate(websiteId, false);
          onWebsitesChanged?.();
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
    });
  }

  async function handleBuildLocal() {
    if (!tpl) return;
    if (!tpl.static_folder_path.trim()) {
      setMsg('Lỗi: Website chưa gắn "Thư mục Static Local". Hãy kéo Static từ Bunny về hoặc nhập đường dẫn trong Bước 1.');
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

  const sourceTargetTpl = primaryMode === 'crawler' ? crawlDraftTpl : tpl;
  const activeSourceValue = !sourceTargetTpl
    ? ''
    : sourceTab === 'post'
      ? sourceTargetTpl.post_template_html
      : sourceTab === 'card'
        ? sourceTargetTpl.card_template_html
        : sourceTab === 'archive'
          ? sourceTargetTpl.archive_template_html
          : sourceTargetTpl.home_template_html;

  function updateActiveSource(val: string) {
    if (primaryMode === 'crawler') {
      if (!crawlDraftTpl) return;
      if (sourceTab === 'post') setCrawlDraftTpl({ ...crawlDraftTpl, post_template_html: val });
      else if (sourceTab === 'card') setCrawlDraftTpl({ ...crawlDraftTpl, card_template_html: val });
      else if (sourceTab === 'archive') setCrawlDraftTpl({ ...crawlDraftTpl, archive_template_html: val });
      else setCrawlDraftTpl({ ...crawlDraftTpl, home_template_html: val });
      return;
    }
    if (!tpl) return;
    if (sourceTab === 'post') setTpl({ ...tpl, post_template_html: val });
    else if (sourceTab === 'card') setTpl({ ...tpl, card_template_html: val });
    else if (sourceTab === 'archive') setTpl({ ...tpl, archive_template_html: val });
    else setTpl({ ...tpl, home_template_html: val });
  }

  const stage = workflow?.stage || 'need_extract';
  const activeTplName =
    library.find((t) => t.id === tpl.active_template_id)?.name ||
    (tpl.active_template_id === 'CUSTOM' ? 'Custom riêng của web' : tpl.active_template_id);
  const previewUrl = `/api/templates/${encodeURIComponent(websiteId)}/preview/${previewTarget}?source=${previewSource}&v=${previewNonce}`;
  const previewWidthClass =
    previewDevice === 'mobile' ? 'w-[390px]' : previewDevice === 'tablet' ? 'w-[768px]' : 'w-full';

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-5">
      {/* Compact Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <LayoutTemplate className="h-4.5 w-4.5" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight text-slate-900">Template Studio &amp; Quy trình tạo Template</h1>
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
                CMS: {activeTplName}
              </span>
              {liveBunnyTemplate ? (
                <span
                  title={`Lần đồng bộ Bunny gần nhất: ${new Date(liveBunnyTemplate.syncedAt).toLocaleString('vi-VN')} (${liveBunnyTemplate.articleCount} bài)`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  Live Bunny: {liveBunnyTemplate.activeTemplateName}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                  Chưa đẩy Template lên Bunny
                </span>
              )}
              {crawlDraftTpl && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-bold text-purple-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-500" aria-hidden="true" />
                  Có mẫu AI Crawl chưa duyệt
                </span>
              )}
              {stage === 'need_extract' && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  Bước 1/3: Cần Tách Shell gốc
                </span>
              )}
              {stage === 'need_preset' && (
                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-900">
                  Bước 2/3: Chọn Preset phần thiếu
                </span>
              )}
              {stage === 'ready' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> Đã hoàn thiện
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            disabled={Boolean(busy) || stage !== 'ready'}
            onClick={() => {
              setSaveAsName(`${websiteId} Template`);
              setShowSaveAsModal((v) => !v);
            }}
            title={stage !== 'ready' ? 'Hoàn thiện đủ Template trước khi lưu vào Thư viện' : 'Lưu bộ Template vào Thư viện dùng chung cho nhiều site'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-40"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Lưu vào Thư viện
          </button>
          <button
            disabled={Boolean(busy)}
            onClick={handleSaveForWebsite}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Lưu Template (D1)
          </button>
          <button
            disabled={Boolean(busy) || stage !== 'ready' || !workflow?.sources.hasLocalFolder}
            onClick={handleBuildLocal}
            title={!workflow?.sources.hasLocalFolder ? 'Cần có Thư mục Static Local để Build Local' : 'Build ra Static Folder Local & mở Live Server'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Build Local
          </button>
          <button
            disabled={Boolean(busy) || stage !== 'ready'}
            onClick={handlePublishToBunny}
            title={stage !== 'ready' ? 'Hãy hoàn thành Bước 1 & Bước 2 trước khi đẩy lên Bunny' : 'Đẩy toàn bộ bài viết + Template + Trang Tin tức lên Bunny Live'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            Xuất bản Template Live
          </button>
        </div>
      </div>

      {/* Save-to-Library Drawer */}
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
              placeholder="VD: Layout 3 cột, Header/Footer Elysian"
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

      {/* Persistent Warning Banner when DB Template differs from Live Bunny CDN */}
      {currentSite?.storage_type === 'bunny' &&
        currentSite.bunny_storage_zone &&
        (needsBunnySync ||
          (liveBunnyTemplate?.activeTemplateId &&
            tpl.active_template_id &&
            liveBunnyTemplate.activeTemplateId !== tpl.active_template_id)) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-xs">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4.5 w-4.5 shrink-0 text-amber-600" />
              <div>
                <div className="font-extrabold">Template đã lưu trong CMS khác với bản đang Live trên Bunny CDN!</div>
                <div className="text-[11px] text-amber-800">
                  Web đang live vẫn dùng giao diện cũ ({liveBunnyTemplate?.activeTemplateName || 'chưa đồng bộ'}). Hãy bấm đồng bộ để cập nhật toàn bộ bài viết lên giao diện mới.
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void handleConfirmSyncLiveBunnyNow(activeTplName)}
              className="clay-btn clay-btn-mint px-3.5 py-1.5 text-xs disabled:opacity-50"
            >
              <Rocket className="h-3.5 w-3.5" /> Đồng bộ toàn bộ lên Bunny ngay
            </button>
          </div>
        )}

      {/* Smart Readiness & Missing-Info Checklist (Auto-guides new users & Bunny-first machines) */}
      {workflow?.readinessChecklist && workflow.readinessChecklist.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              Kiểm tra tình trạng đồng bộ &amp; sẵn sàng Template
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-500">Nguồn tải CSS/Ảnh Xem thử:</span>
              <button
                type="button"
                onClick={() => {
                  setPreviewSource('bunny');
                  setPreviewNonce((n) => n + 1);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                  previewSource === 'bunny'
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Cloud className="h-3 w-3" /> Ưu tiên Bunny CDN
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewSource('local');
                  setPreviewNonce((n) => n + 1);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                  previewSource === 'local'
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <HardDrive className="h-3 w-3" /> Local Static
              </button>
              {workflow.missingParts.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handleAutoFixSlots()}
                  className="ml-1 inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-0.5 font-bold text-white hover:bg-amber-600 disabled:opacity-50"
                >
                  <Wrench className="h-3 w-3" /> Tự điền {workflow.missingParts.length} phần thiếu
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
            {workflow.readinessChecklist.map((item) => (
              <div
                key={item.key}
                className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                  item.ok
                    ? 'border-emerald-200/80 bg-emerald-50/40 text-emerald-950'
                    : item.severity === 'error'
                      ? 'border-rose-200 bg-rose-50/60 text-rose-950'
                      : 'border-amber-200 bg-amber-50/60 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {item.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  )}
                  <span className="truncate">{item.label}</span>
                </div>
                <p className="mt-0.5 text-[10px] leading-snug opacity-85">{item.hint}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {busy && (
        <div className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-800">
          <img src="/brand/spinner-loading.svg" alt="Đang xử lý..." className="h-5 w-5 shrink-0" />
          <span>{busy}</span>
        </div>
      )}
      {!busy && msg && <SmartAlert message={msg} onDismiss={() => setMsg('')} compact />}

      {/* 2 PRIMARY CREATION MODE TABS (Big Cards — Each Mode Has Its Own Isolated Preview & Source HTML) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => {
            setPrimaryMode('workflow');
            setPreviewMode('live');
            setStudioTab('workflow');
          }}
          className={`group flex items-start gap-3.5 rounded-2xl border-2 p-4 text-left transition ${
            primaryMode === 'workflow'
              ? 'border-slate-900 bg-white shadow-md ring-2 ring-slate-900/10 dark:border-indigo-400 dark:ring-indigo-500/20'
              : 'border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white'
          }`}
        >
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition ${
              primaryMode === 'workflow'
                ? 'bg-slate-900 text-white shadow-xs dark:bg-indigo-600'
                : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
            }`}
          >
            <Compass className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-slate-900">1. Quy trình 3 Bước (Từ Web gốc)</span>
              {stage === 'ready' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" /> Đã hoàn thiện
                </span>
              ) : stage === 'need_extract' ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                  Bước 1/3: Tách Shell gốc
                </span>
              ) : (
                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold text-sky-900">
                  Bước 2/3: Chọn Preset
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Giữ nguyên <strong>Header, Footer, Font &amp; CSS</strong> từ Static Local / Bunny Storage. Có <strong>Xem thử Live</strong> &amp; <strong>Source HTML</strong> riêng.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setPrimaryMode('crawler');
            setPreviewMode('crawler');
            setStudioTab('crawler');
          }}
          className={`group flex items-start gap-3.5 rounded-2xl border-2 p-4 text-left transition ${
            primaryMode === 'crawler'
              ? 'border-indigo-600 bg-indigo-50/40 shadow-md ring-2 ring-indigo-500/15'
              : 'border-slate-200 bg-white/80 hover:border-indigo-300 hover:bg-indigo-50/20'
          }`}
        >
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition ${
              primaryMode === 'crawler'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-indigo-50 text-indigo-600 group-hover:bg-indigo-100'
            }`}
          >
            <Globe className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-slate-900">2. AI Crawl Web mẫu (Từ URL bất kỳ)</span>
              {crawlDraftTpl ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-bold text-purple-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-600" aria-hidden="true" /> Có bản nháp chưa duyệt
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                  <Sparkles className="h-3 w-3" /> Tách biệt hoàn toàn
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Dán link website tham khảo để AI dựng mẫu nháp. Có <strong>Xem thử Live</strong> &amp; <strong>Source HTML</strong> riêng — chỉ áp dụng khi bạn bấm duyệt xác nhận.
            </p>
          </div>
        </button>
      </div>

      {/* Main Workspace */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        {/* Per-Mode Sub-Tab Bar (Isolated Preview & Source HTML for the active big tab!) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50/80 px-4 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                primaryMode === 'crawler'
                  ? 'bg-indigo-100 text-indigo-800'
                  : primaryMode === 'library'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200 text-slate-800'
              }`}
            >
              {primaryMode === 'crawler' ? 'AI Crawl Web mẫu' : primaryMode === 'library' ? 'Thư viện' : 'Quy trình 3 Bước'}
            </span>

            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
              {primaryMode === 'workflow' && (
                <button
                  onClick={() => setStudioTab('workflow')}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                    studioTab === 'workflow' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" /> Các bước (1-2-3)
                </button>
              )}
              {primaryMode === 'crawler' && (
                <button
                  onClick={() => setStudioTab('crawler')}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                    studioTab === 'crawler' ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-700 hover:bg-indigo-50'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" /> Cấu hình &amp; Crawl URL
                </button>
              )}

              {primaryMode !== 'library' && (
                <>
                  <button
                    onClick={() => {
                      setPreviewMode(primaryMode === 'crawler' ? 'crawler' : 'live');
                      setStudioTab('preview');
                      setPreviewNonce((n) => n + 1);
                    }}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                      studioTab === 'preview'
                        ? primaryMode === 'crawler'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {primaryMode === 'crawler' ? 'Xem thử Live (Bản AI Crawl)' : 'Xem thử Live (Mẫu 3 Bước)'}
                  </button>
                  <button
                    onClick={() => setStudioTab('source')}
                    className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                      studioTab === 'source'
                        ? primaryMode === 'crawler'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    {primaryMode === 'crawler' ? 'Source HTML (Bản AI Crawl)' : 'Source HTML (Mẫu 3 Bước)'}
                  </button>
                </>
              )}
            </div>

            <button
              onClick={() => {
                setPrimaryMode('library');
                setStudioTab('library');
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                primaryMode === 'library'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Library className="h-3.5 w-3.5" /> Thư viện &amp; Gán Site ({library.length})
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            {workflow?.sources.hasLocalFolder && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-semibold text-sky-800 ring-1 ring-sky-200">
                <HardDrive className="h-3 w-3" /> Có Local Static
              </span>
            )}
            {workflow?.sources.hasBunnyStorage && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                <Cloud className="h-3 w-3" /> Bunny: {workflow.sources.bunnyZone}
              </span>
            )}
          </div>
        </div>

        {/* TAB 1: GUIDED 3-STEP WORKFLOW */}
        {studioTab === 'workflow' && workflow && (
          <div className="space-y-5 p-5">
            {/* Step Progress Indicator */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div
                className={`rounded-xl border p-3.5 ${
                  workflow.shell.ready
                    ? 'border-emerald-300 bg-emerald-50/50'
                    : 'border-amber-300 bg-amber-50/70 ring-2 ring-amber-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bước 1 (Bắt buộc)</span>
                  {workflow.shell.ready ? (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">✓ Xong</span>
                  ) : (
                    <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">Đang chờ</span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">Tách Header, Footer, CSS &amp; Font gốc</div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Lấy khung nền từ Local Static hoặc Bunny Storage để giữ nguyên nhận diện thương hiệu.
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  !workflow.shell.ready
                    ? 'border-slate-200 bg-slate-50 opacity-60'
                    : workflow.missingParts.length === 0
                      ? 'border-emerald-300 bg-emerald-50/50'
                      : 'border-indigo-400 bg-indigo-50/60 ring-2 ring-indigo-200'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bước 2</span>
                  {!workflow.shell.ready ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      <Lock className="h-2.5 w-2.5" /> Khóa
                    </span>
                  ) : workflow.missingParts.length === 0 ? (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">✓ Đủ hết</span>
                  ) : (
                    <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      Thiếu {workflow.missingParts.length} mục
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">Hoàn thiện bằng Cấu trúc gốc hoặc Preset</div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  {workflow.shell.ready && workflow.missingParts.length === 0
                    ? 'Trang gốc đã có sẵn Grid/Bài viết/Trang Tin tức — giữ nguyên thiết kế riêng của web!'
                    : 'Nếu trang gốc chưa có Grid, Bài viết hoặc Trang Tin tức → chọn Preset gắn vào khung Bước 1.'}
                </p>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  workflow.stage === 'ready'
                    ? 'border-emerald-400 bg-emerald-50/70 ring-1 ring-emerald-200'
                    : 'border-slate-200 bg-slate-50 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bước 3</span>
                  {workflow.stage === 'ready' ? (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">Sẵn sàng</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                      <Lock className="h-2.5 w-2.5" /> Khóa
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm font-bold text-slate-900">Xem thử Live, Lưu &amp; Đẩy Bunny</div>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Kiểm tra hiển thị Desktop/Tablet/Mobile, lưu vào Thư viện hoặc đẩy bài viết live lên CDN.
                </p>
              </div>
            </div>

            {/* STEP 1 CARD: SOURCE SELECTION & EXTRACT */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Bước 1: Chọn nguồn Static &amp; Bấm Tách nhanh (Header / Footer / CSS / Font Family)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Bắt buộc chạy Tách nhanh lần đầu để PostCMS trích xuất đúng CSS, Font, Header/Footer của site và kiểm tra các phần có sẵn.
                  </p>
                </div>
                {workflow.shell.ready && (
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <StatusPill ok={workflow.shell.hasHeader} label="Header" />
                    <StatusPill ok={workflow.shell.hasFooter} label="Footer" />
                    <StatusPill ok={workflow.shell.hasCss} label="CSS gốc" />
                    <StatusPill ok={workflow.shell.hasFontFamily} label="Font Family" />
                  </div>
                )}
              </div>

              {/* Source Switcher: Local Static vs Bunny Storage */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div
                  onClick={() => setExtractSource('local')}
                  className={`cursor-pointer rounded-xl border p-3.5 transition ${
                    extractSource === 'local'
                      ? 'border-sky-500 bg-sky-50/50 ring-1 ring-sky-300'
                      : 'border-slate-200 bg-slate-50/40 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-900">
                      <input
                        type="radio"
                        checked={extractSource === 'local'}
                        onChange={() => setExtractSource('local')}
                      />
                      <HardDrive className="h-4 w-4 text-sky-600" />
                      Nguồn A: Thư mục Static Local trên máy này
                    </label>
                    {workflow.sources.localHasIndex ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Có sẵn index.html</span>
                    ) : (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Chưa có folder</span>
                    )}
                  </div>
                  <div className="mt-2.5 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <input
                      value={tpl.static_folder_path}
                      onChange={(e) => setTpl({ ...tpl, static_folder_path: e.target.value })}
                      placeholder="VD: D:\PostCMS\local-cms\dist-sites\elysian-vn"
                      className="flex-1 rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                    <input
                      value={samplePostPath}
                      onChange={(e) => setSamplePostPath(e.target.value)}
                      placeholder="Bài mẫu (tùy chọn)"
                      className="w-36 rounded-lg border bg-white px-2 py-1.5 font-mono text-[11px]"
                    />
                  </div>
                </div>

                <div
                  onClick={() => workflow.sources.hasBunnyStorage && setExtractSource('bunny')}
                  className={`rounded-xl border p-3.5 transition ${
                    !workflow.sources.hasBunnyStorage
                      ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
                      : extractSource === 'bunny'
                        ? 'cursor-pointer border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-300'
                        : 'cursor-pointer border-slate-200 bg-slate-50/40 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <input
                        type="radio"
                        disabled={!workflow.sources.hasBunnyStorage}
                        checked={extractSource === 'bunny'}
                        onChange={() => setExtractSource('bunny')}
                      />
                      <Cloud className="h-4 w-4 text-emerald-600" />
                      Nguồn B: Kéo cấu trúc trực tiếp từ Bunny Storage
                    </label>
                    {workflow.sources.hasBunnyStorage ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        {workflow.sources.bunnyZone} ({workflow.sources.bunnyRegion})
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Chưa gắn Bunny</span>
                    )}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                    Dùng khi bạn mở PostCMS trên máy khác (Windows / macOS) hoặc website đã đẩy thẳng lên Bunny Storage mà chưa có thư mục Local — tự tải HTML đọc Header, Footer, CSS &amp; Font trong 1–2 giây.
                  </p>
                </div>
              </div>

              {/* Action Buttons for Step 1 */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  disabled={
                    Boolean(busy) ||
                    (extractSource === 'local' ? !tpl.static_folder_path.trim() : !workflow.sources.hasBunnyStorage)
                  }
                  onClick={() => void handleExtract(extractSource, false)}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-amber-700 disabled:opacity-45"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : extractSource === 'bunny' ? (
                    <Cloud className="h-4 w-4" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {extractSource === 'bunny'
                    ? 'Tách nhanh từ Bunny Storage (Bước 1)'
                    : 'Tách nhanh từ Local Static (Bước 1)'}
                </button>
                <button
                  disabled={
                    Boolean(busy) ||
                    (extractSource === 'local' ? !tpl.static_folder_path.trim() : !workflow.sources.hasBunnyStorage)
                  }
                  onClick={() => void handleExtract(extractSource, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-45"
                >
                  <Sparkles className="h-3.5 w-3.5" /> AI Nhận diện cấu trúc nâng cao
                </button>
                {workflow.shell.ready && (
                  <button
                    disabled={Boolean(busy)}
                    onClick={handleAutoFixSlots}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Wrench className="h-3.5 w-3.5" /> Tự kiểm tra &amp; bù Slot thiếu
                  </button>
                )}
              </div>

              {/* Component Detection Checklist after Step 1 */}
              {workflow.shell.ready && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-xs font-bold text-slate-800 mb-2">Kết quả kiểm tra thành phần sau khi Tách:</div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 text-xs">
                    <PartCard ok={workflow.parts.hasHomeGrid} title="Grid Trang chủ" desc="{{NEWS_GRID_CARDS}}" />
                    <PartCard ok={workflow.parts.hasCardTemplate} title="Card Bài viết" desc="card.template.html" />
                    <PartCard ok={workflow.parts.hasPostPage} title="Trang Bài viết" desc="{{POST_TITLE}} & CONTENT" />
                    <PartCard ok={workflow.parts.hasRelatedPosts} title="Bài liên quan" desc="{{RELATED_POSTS}}" />
                    <PartCard ok={workflow.parts.hasArchivePage} title="Trang Tin tức" desc={tpl.archive_path || '/tin-tuc/'} />
                  </div>
                </div>
              )}

              {extractReport.length > 0 && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-[11px] text-indigo-950 space-y-1">
                  <div className="font-bold flex items-center gap-1">
                    <FolderOpen className="h-3.5 w-3.5" /> Chi tiết quá trình phân tách:
                  </div>
                  {extractReport.map((line, idx) => (
                    <div key={idx}>• {line}</div>
                  ))}
                </div>
              )}
            </div>

            {/* STEP 2 CARD: PRESET SELECTION (Gated on Step 1) */}
            <div
              className={`rounded-2xl border p-5 shadow-xs space-y-4 ${
                !workflow.shell.ready
                  ? 'border-slate-200 bg-slate-50 opacity-75'
                  : workflow.stage === 'need_preset'
                    ? 'border-indigo-400 bg-white ring-2 ring-indigo-100'
                    : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Bước 2: Chọn Kiểu bố cục (Layout Preset) cho Bài viết &amp; Card — Giữ 100% Header, Footer, CSS &amp; Font Bước 1
                  </h2>
                  <p className="text-xs text-slate-500">
                    {!workflow.shell.ready
                      ? 'Đang khóa — hãy bấm Tách nhanh ở Bước 1 trước để lấy CSS & Header/Footer.'
                      : workflow.missingParts.length > 0
                        ? `Trang gốc đang thiếu: ${workflow.missingParts.map((m) => m.label).join(', ')}. Chọn 1 Preset bên dưới để ghép vào hoàn thiện!`
                        : 'Website gốc đã có đầy đủ Template riêng! Bạn không bắt buộc chọn Preset nữa (chỉ dùng bên dưới nếu muốn đổi kiểu bố cục khác).'}
                  </p>
                </div>
              </div>

              {!workflow.shell.ready ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                  Bạn cần hoàn thành <strong>Bước 1 (Tách nhanh)</strong> ở trên trước để hệ thống tách Header, Footer, CSS &amp; Font Family gốc.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
                    {PRESET_CARDS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPresetId(p.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          presetId === p.id
                            ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-300'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-slate-900">{p.title}</span>
                        </div>
                        <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {p.tag}
                        </span>
                        <p className="mt-1.5 text-[11px] leading-snug text-slate-600">{p.desc}</p>
                      </button>
                    ))}
                  </div>

                  {/* Archive path + Grid/Related limits + Scope */}
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 md:grid-cols-12 items-end text-xs">
                    <div className="md:col-span-3">
                      <label className="text-[11px] font-bold text-slate-700">Phạm vi áp dụng Preset</label>
                      <select
                        value={presetScope}
                        onChange={(e) =>
                          setPresetScope(e.target.value as 'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only')
                        }
                        className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <option value="missing_only">Chỉ điền phần còn thiếu (Khuyên dùng)</option>
                        <option value="both">Áp dụng tất cả (Post + Grid + Trang Tin tức)</option>
                        <option value="post_only">Chỉ Trang Bài viết + Related</option>
                        <option value="grid_only">Chỉ Grid Card Trang chủ</option>
                        <option value="archive_only">Chỉ Trang Tin tức tổng hợp</option>
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <label className="text-[11px] font-bold text-slate-700">Đường dẫn Trang Tin tức</label>
                      <input
                        value={tpl.archive_path}
                        onChange={(e) => setTpl({ ...tpl, archive_path: e.target.value })}
                        placeholder="/tin-tuc/"
                        className="mt-1 w-full rounded-lg border bg-white px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[11px] font-bold text-slate-700">Bài/trang</label>
                      <input
                        type="number"
                        min={3}
                        max={30}
                        value={tpl.archive_per_page || 9}
                        onChange={(e) => setTpl({ ...tpl, archive_per_page: Number(e.target.value) || 9 })}
                        className="mt-1 w-full rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[11px] font-bold text-slate-700">Grid Home</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={tpl.home_grid_limit}
                        onChange={(e) => setTpl({ ...tpl, home_grid_limit: Number(e.target.value) || 6 })}
                        className="mt-1 w-full rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div className="md:col-span-1">
                      <label className="text-[11px] font-bold text-slate-700">Liên quan</label>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={tpl.related_limit}
                        onChange={(e) => setTpl({ ...tpl, related_limit: Number(e.target.value) || 4 })}
                        className="mt-1 w-full rounded-lg border bg-white px-2 py-1.5 text-xs font-semibold"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <button
                        disabled={Boolean(busy)}
                        onClick={() => void handleApplyPreset()}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Áp dụng Preset &amp; Hoàn thiện <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* STEP 3 FOOTER CTA when ready */}
            {workflow.stage === 'ready' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50/70 p-4">
                <div className="text-xs">
                  <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Bước 3: Template đã hoàn chỉnh 100%!
                  </div>
                  <div className="text-emerald-800 mt-0.5">
                    Website đã có đủ Header, Footer, CSS, Font Family, Grid Trang chủ, Card, Trang Bài viết &amp; Trang Tin tức.
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setStudioTab('preview');
                      setPreviewNonce((n) => n + 1);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Eye className="h-3.5 w-3.5" /> Mở Xem thử Live ngay
                  </button>
                  <button
                    onClick={() => setStudioTab('source')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                  >
                    <Code2 className="h-3.5 w-3.5" /> Sửa Source HTML
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE PREVIEW (Strictly scoped to active primaryMode: Workflow vs AI Crawl!) */}
        {studioTab === 'preview' && (
          <div>
            {primaryMode === 'crawler' && !crawlDraftTpl ? (
              <div className="mx-auto max-w-xl px-6 py-14">
                <SmartAlert
                  severity="error"
                  message="Lỗi: Chưa có mẫu AI Crawl nào để Xem thử Live! Hãy nhập URL website mẫu ở tab Cấu hình & Crawl URL và bấm 'Bắt đầu AI Crawl' trước."
                />
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() => setStudioTab('crawler')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                  >
                    <Globe className="h-4 w-4" /> Quay lại Cấu hình &amp; Crawl URL
                  </button>
                </div>
              </div>
            ) : primaryMode === 'workflow' && stage !== 'ready' && !forceRawPreview ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900">
                  {stage === 'need_extract'
                    ? 'Chưa thể Xem thử — Hãy hoàn thành Bước 1 (Tách nhanh Shell gốc)'
                    : 'Template còn thiếu thành phần — Hãy hoàn thành Bước 2 trước khi Xem thử'}
                </h3>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-slate-600">
                  {stage === 'need_extract'
                    ? 'Nếu xem thử ngay khi chưa Tách nhanh từ Local Static hoặc Bunny Storage, trang sẽ thiếu CSS, Font Family và mất Header/Footer dẫn tới vỡ giao diện.'
                    : `Website đã tách được Header/Footer/CSS, nhưng vẫn đang thiếu: ${workflow?.missingParts.map((m) => m.label).join(', ')}. Hãy chọn 1 Preset ở Bước 2 để ghép vào hoàn thiện!`}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    onClick={() => setStudioTab('workflow')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                  >
                    <Compass className="h-4 w-4" />
                    {stage === 'need_extract' ? 'Đi tới Bước 1: Bấm Tách nhanh' : 'Đi tới Bước 2: Chọn Preset hoàn thiện'}
                  </button>
                  <button
                    onClick={() => setForceRawPreview(true)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50"
                  >
                    Vẫn xem thử bản thô (không khuyến nghị)
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-4 py-2 text-xs">
                  {primaryMode === 'crawler' ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-3 py-0.5 text-[11px] font-bold text-purple-900">
                        <span className="h-2 w-2 rounded-full bg-purple-600" aria-hidden="true" />
                        Đang xem thử Bản nháp AI Crawl (chưa duyệt — trang Live không bị ảnh hưởng)
                      </span>
                      {crawlDraftTpl && (
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => void handleApplyCrawlDraft()}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Xác nhận duyệt &amp; áp dụng mẫu AI Crawl này
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-500">Đang xem (Mẫu 3 Bước):</span>
                        <button
                          type="button"
                          onClick={() => setPreviewMode('live')}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                            previewMode === 'live'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${previewMode === 'live' ? 'bg-white' : 'bg-emerald-500'}`} aria-hidden="true" />
                          Template đang Live / Đã lưu ({liveBunnyTemplate?.activeTemplateName || activeTplName})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode('draft')}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                            previewMode === 'draft'
                              ? 'bg-amber-600 text-white'
                              : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${previewMode === 'draft' ? 'bg-white' : 'bg-amber-500'}`} aria-hidden="true" />
                          Bản nháp 3 Bước đang sửa (chưa lưu)
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void handleSaveForWebsite()}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Xác nhận duyệt &amp; áp dụng Mẫu 3 Bước
                      </button>
                    </>
                  )}
                </div>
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
                        aria-label="Xem thử giao diện Desktop"
                        className={`rounded-md p-1 ${previewDevice === 'desktop' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                      >
                        <Monitor className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setPreviewDevice('tablet')}
                        title="Tablet (768px)"
                        aria-label="Xem thử giao diện Tablet"
                        className={`rounded-md p-1 ${previewDevice === 'tablet' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'}`}
                      >
                        <Tablet className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setPreviewDevice('mobile')}
                        title="Mobile (390px)"
                        aria-label="Xem thử giao diện Mobile"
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
                  {previewMode === 'live' ? (
                    <iframe
                      key={previewUrl}
                      src={previewUrl}
                      title="Template Live Preview"
                      className={`h-full ${previewWidthClass} rounded-lg border border-slate-300 bg-white shadow-sm transition-all`}
                    />
                  ) : draftPreviewLoading ? (
                    <div className="flex h-full w-full items-center justify-center gap-2 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" /> Đang render bản xem thử (chưa áp dụng)...
                    </div>
                  ) : (
                    <iframe
                      key={`${previewMode}-${previewTarget}-${previewNonce}`}
                      srcDoc={draftPreviewHtml}
                      title="Template Draft Preview"
                      className={`h-full ${previewWidthClass} rounded-lg border border-purple-300 bg-white shadow-sm transition-all`}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: SOURCE EDITOR (Strictly scoped to active primaryMode: Workflow vs AI Crawl!) */}
        {studioTab === 'source' && (
          <div>
            {primaryMode === 'crawler' && !crawlDraftTpl ? (
              <div className="mx-auto max-w-xl px-6 py-14">
                <SmartAlert
                  severity="error"
                  message="Lỗi: Chưa có Source HTML của AI Crawl! Hãy nhập URL website mẫu và chạy 'Bắt đầu AI Crawl' trước khi xem hoặc chỉnh sửa Source HTML của mục này."
                />
                <div className="mt-4 text-center">
                  <button
                    type="button"
                    onClick={() => setStudioTab('crawler')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700"
                  >
                    <Globe className="h-4 w-4" /> Quay lại Cấu hình &amp; Crawl URL
                  </button>
                </div>
              </div>
            ) : (
              <>
                {primaryMode === 'crawler' && crawlDraftTpl && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-200 bg-purple-50/70 px-4 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-purple-900">
                      <span className="h-2 w-2 rounded-full bg-purple-600" aria-hidden="true" />
                      Đang sửa Source HTML của <strong>Bản nháp AI Crawl</strong> (chưa áp dụng — không ảnh hưởng Template đang Live).
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handleApplyCrawlDraft()}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Xác nhận duyệt &amp; áp dụng mẫu AI Crawl này
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-white px-4 py-2 text-xs font-semibold">
                  <div className="flex flex-wrap items-center gap-1.5">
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
                  <div className="flex items-center gap-2">
                    {sourceTab === 'post' && getMissingCriticalPostSlots(activeSourceValue).length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                        <AlertTriangle className="h-3 w-3" /> Thiếu: {getMissingCriticalPostSlots(activeSourceValue).join(', ')}
                      </span>
                    )}
                    {primaryMode !== 'crawler' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (savedSnapshot) {
                            setTpl(savedSnapshot);
                            setMsg('Đã hoàn tác Source HTML về bản đã lưu gần nhất!');
                          } else {
                            void loadTemplate(websiteId, false);
                            setMsg('Đã tải lại Source HTML gốc từ Database!');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                      >
                        <RefreshCw className="h-3 w-3" /> Hoàn tác Source (Undo)
                      </button>
                    )}
                  </div>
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
              </>
            )}
          </div>
        )}

        {/* TAB 4: LIBRARY & WEBSITE ASSIGNMENTS */}
        {studioTab === 'library' && (
          <div className="space-y-6 p-5">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">1. Gán Bản sao lưu / Mẫu đã lưu (Saved Snapshots) theo Website</h2>
                <span className="text-[11px] text-slate-500">
                  Khi gán mẫu từ website khác, hệ thống tự động giữ nguyên Header/Footer/CSS gốc của website đích (chỉ lấy bố cục bài viết &amp; card)
                </span>
              </div>
              <div className="mt-2.5 overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Website</th>
                      <th className="px-3 py-2.5">Nguồn Static / Bunny</th>
                      <th className="px-3 py-2.5">Template đang dùng</th>
                      <th className="px-4 py-2.5 text-right">Thao tác</th>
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
                          <td className="max-w-[240px] truncate px-3 py-2.5 font-mono text-[11px]">
                            {asgn?.static_folder_path ? (
                              <span className="inline-flex items-center gap-1 text-slate-600" title={asgn.static_folder_path}>
                                <FolderOpen className="h-3 w-3 shrink-0 text-slate-400" />
                                {asgn.static_folder_path}
                              </span>
                            ) : w.storage_type === 'bunny' && w.bunny_storage_zone ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-700">
                                <Cloud className="h-3 w-3 shrink-0" />
                                Bunny: {w.bunny_storage_zone}
                              </span>
                            ) : (
                              <span className="text-slate-400">(Chưa có nguồn)</span>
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
                                  setStudioTab('workflow');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100"
                              >
                                <Compass className="h-3 w-3" /> Quy trình
                              </button>
                              <button
                                onClick={() => {
                                  setWebsiteId(w.website_id);
                                  setStudioTab('preview');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" /> Xem thử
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

        {/* TAB: UNIVERSAL AI WEBSITE TEMPLATE CRAWLER (Static / WP / React / Next.js / Vue / Webflow) */}
        {studioTab === 'crawler' && (
          <div className="space-y-5 p-5">
            <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-white to-sky-50/70 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                    <Sparkles className="h-3 w-3" /> Universal AI Template Cloner
                  </div>
                  <h2 className="mt-1.5 text-base font-bold text-slate-900">
                    Crawl &amp; tạo bộ Template từ bất kỳ Website nào (Static HTML, WordPress, React, Next.js, Vue, Webflow...)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    AI sẽ tự động đọc DOM thực tế (tự kích hoạt Chrome Headless nếu là web React/SPA), trích xuất bảng màu, font chữ,
                    bố cục <strong>Card Grid Post Loop</strong>, <strong>Trang Tin tức + Phân trang JS/CSS</strong>,{' '}
                    <strong>Trang Bài viết chi tiết</strong> và <strong>Khối Tin liên quan</strong> rồi gắn đầy đủ các trường động chuẩn WordPress.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {/* Left 2 cols: Crawl Inputs */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-800">
                    1. URL Website mẫu chính (Trang chủ hoặc Trang Tin tức) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="url"
                    value={crawlSourceUrl}
                    onChange={(e) => setCrawlSourceUrl(e.target.value)}
                    placeholder="https://example.com hoặc https://example.com/tin-tuc"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      URL Trang Tin tức / Archive riêng (tùy chọn)
                    </label>
                    <input
                      type="url"
                      value={crawlArchiveUrl}
                      onChange={(e) => setCrawlArchiveUrl(e.target.value)}
                      placeholder="https://example.com/blog (để học Grid & Phân trang)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      URL 1 Bài viết mẫu chi tiết (tùy chọn)
                    </label>
                    <input
                      type="url"
                      value={crawlPostUrl}
                      onChange={(e) => setCrawlPostUrl(e.target.value)}
                      placeholder="https://example.com/bai-viet-mau (để học Bài chi tiết & Tin liên quan)"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Cơ chế đọc trang (hỗ trợ React / SPA)
                    </label>
                    <select
                      value={crawlRenderMode}
                      onChange={(e) => setCrawlRenderMode(e.target.value as CrawlRenderMode)}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="auto">Tự động (Static tải nhanh · React/Next/Vue tự bật Chrome Headless)</option>
                      <option value="headless_chrome">Bắt buộc Chrome Headless (Chạy full JS cho SPA phức tạp)</option>
                      <option value="fetch_only">Chỉ tải HTML trực tiếp (Nhanh cho Static / WordPress)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Ghi chú phong cách cho AI (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={crawlStyleNotes}
                      onChange={(e) => setCrawlStyleNotes(e.target.value)}
                      placeholder="VD: Card 3 cột bo góc 14px, phân trang tối giản, có thanh tìm kiếm..."
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    2. Thành phần Template cần AI sinh &amp; gắn trường động chuẩn WP
                  </label>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        { id: 'card', label: 'Card Post Loop', sub: 'Thẻ bài viết (Grid/Related)' },
                        { id: 'archive', label: 'Trang Tin tức', sub: 'Lọc chuyên mục + Phân trang JS' },
                        { id: 'post', label: 'Trang Bài viết', sub: 'Full WP fields + Tin liên quan' },
                        { id: 'home', label: 'Trang Chủ', sub: 'Header/Footer + Grid mới nhất' }
                      ] as Array<{ id: CrawlTargetPart; label: string; sub: string }>
                    ).map((item) => {
                      const active = crawlTargets.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleCrawlTarget(item.id)}
                          className={`rounded-lg border p-2.5 text-left transition ${
                            active
                              ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950'
                              : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span>{item.label}</span>
                            <span>{active ? '✓' : '+'}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] opacity-80">{item.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={crawlSaveToLib}
                        onChange={(e) => setCrawlSaveToLib(e.target.checked)}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                      Lưu bản sao vào Thư viện dùng chung (D1)
                    </label>
                    {crawlSaveToLib && (
                      <input
                        type="text"
                        value={crawlLibName}
                        onChange={(e) => setCrawlLibName(e.target.value)}
                        placeholder="Tên mẫu (để trống = tự đặt theo domain)"
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busy) || !crawlSourceUrl.trim()}
                    onClick={() => void handleCrawlFromUrl()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Bắt đầu AI Crawl &amp; Tạo Template
                  </button>
                </div>
              </div>

              {/* Right col: WP Dynamic Fields Coverage Guide */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="text-xs font-bold text-slate-900">
                  Trường dữ liệu động chuẩn WordPress được hỗ trợ tự động
                </div>
                <div className="space-y-2 text-[11px] text-slate-600">
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="font-bold text-slate-800">Bài viết chi tiết (Single Post)</div>
                    <div className="mt-1 font-mono text-[10px] leading-relaxed text-indigo-700">
                      {'{{POST_BREADCRUMBS}}, {{POST_TITLE}}, {{POST_EXCERPT}}, {{POST_CONTENT}}, {{POST_IMAGE}}, {{POST_IMAGE_CAPTION}}, {{POST_CATEGORY}}, {{POST_TAGS}}, {{POST_AUTHOR}}, {{POST_AUTHOR_ROLE}}, {{POST_DATE}}, {{POST_MODIFIED_DATE}}, {{POST_READING_TIME}}, {{RELATED_POSTS}}'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="font-bold text-slate-800">Thẻ Grid Card &amp; Tin liên quan</div>
                    <div className="mt-1 font-mono text-[10px] leading-relaxed text-sky-700">
                      {'{{CARD_URL}}, {{CARD_IMAGE}}, {{CARD_ALT}}, {{CARD_CATEGORY}}, {{CARD_TITLE}}, {{CARD_EXCERPT}}, {{CARD_AUTHOR}}, {{CARD_DATE}}, {{CARD_READING_TIME}}, {{CARD_TAGS}}'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                    <div className="font-bold text-slate-800">Trang Tin tức &amp; Phân trang JS/CSS</div>
                    <div className="mt-1 font-mono text-[10px] leading-relaxed text-emerald-700">
                      {'{{ARCHIVE_TITLE}}, {{ARCHIVE_TOTAL_POSTS}}, {{ARCHIVE_PAGE_CURRENT}}/{{ARCHIVE_PAGE_TOTAL}}, {{ARCHIVE_CATEGORIES}}, {{ARCHIVE_GRID_CARDS}}, {{ARCHIVE_PAGINATION}}'}
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">
                      Tự động nhúng bộ điều khiển lọc chuyên mục, tìm kiếm nhanh &amp; phân trang hoạt động ngay trên Static/Bunny CDN.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Crawl Result Summary */}
            {crawlResult && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <CheckCircle2 className="h-3 w-3" /> Crawl thành công
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-800 ring-1 ring-slate-200">
                      Công nghệ: {crawlResult.detectedTech.framework}
                    </span>
                    {crawlResult.detectedTech.usedHeadlessChrome && (
                      <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                        Chrome Headless JS
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                      Màu gốc:
                      <span
                        className="inline-block h-3 w-3 rounded-full border border-slate-300"
                        style={{ backgroundColor: crawlResult.detectedTech.primaryColor }}
                      />
                      <code>{crawlResult.detectedTech.primaryColor}</code>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewMode('crawler');
                        setPreviewTarget('archive');
                        setStudioTab('preview');
                        setPreviewNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" /> Xem thử bản AI Crawl (chưa áp dụng)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewMode('crawler');
                        setPreviewTarget('post');
                        setStudioTab('preview');
                        setPreviewNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> Xem thử Bài viết
                    </button>
                    {crawlDraftTpl && (
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void handleApplyCrawlDraft()}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Xác nhận áp dụng Template này
                      </button>
                    )}
                  </div>
                </div>

                <ul className="space-y-1 text-xs text-slate-700">
                  {crawlResult.report.map((line, idx) => (
                    <li key={idx}>• {line}</li>
                  ))}
                </ul>

                <div className="grid grid-cols-1 gap-2 pt-1 md:grid-cols-2 xl:grid-cols-4">
                  {(
                    [
                      ['Card Loop', crawlResult.dynamicFieldsMapped.card],
                      ['Trang Tin tức', crawlResult.dynamicFieldsMapped.archive],
                      ['Bài viết chi tiết', crawlResult.dynamicFieldsMapped.post],
                      ['Trang chủ', crawlResult.dynamicFieldsMapped.home]
                    ] as Array<[string, string[]]>
                  ).map(([label, tags]) => (
                    <div key={label} className="rounded-lg border border-emerald-200/80 bg-white p-2.5 text-[11px]">
                      <div className="font-bold text-slate-800">
                        {label} ({tags.length} trường động)
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {tags.slice(0, 8).map((t) => (
                          <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-700">
                            {t}
                          </span>
                        ))}
                        {tags.length > 8 && (
                          <span className="text-[10px] text-slate-400">+{tags.length - 8}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      {/* Confirm Sync Live Bunny Articles Modal after explicit template switch */}
      {pendingSyncConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Rocket className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Đồng bộ toàn bộ bài viết đang Live sang Template mới?
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Bạn đã xác nhận chuyển website <strong className="font-mono">{websiteId}</strong> sang Template{' '}
                  <strong>{pendingSyncConfirm.templateLabel}</strong>.
                  {pendingSyncConfirm.publishedCount > 0 ? (
                    <>
                      {' '}
                      Website hiện có <strong>{pendingSyncConfirm.publishedCount}</strong> bài viết đã duyệt / đang live trên Bunny. Bạn có muốn cập nhật giao diện mới cho tất cả các bài đang live + Trang chủ + Trang Tin tức ngay bây giờ không?
                    </>
                  ) : (
                    <> Bạn có muốn đẩy ngay Template mới lên Bunny Live và xóa cache CDN không?</>
                  )}
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSyncConfirm(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Chỉ lưu (không đổi bài đang live)
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSyncLiveBunnyNow()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
              >
                <Rocket className="h-3.5 w-3.5" /> Có, đồng bộ toàn bộ lên Bunny Live ngay
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />
      </div>
    </div>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
        ok ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
      }`}
    >
      {ok ? '✓' : '○'} {label}
    </span>
  );
}

function PartCard({ ok, title, desc }: { ok: boolean; title: string; desc: string }) {
  return (
    <div
      className={`rounded-lg border px-2.5 py-2 ${
        ok ? 'border-emerald-200 bg-white' : 'border-amber-300 bg-amber-50/70'
      }`}
    >
      <div className="flex items-center justify-between gap-1 font-bold text-slate-900">
        <span className="truncate">{title}</span>
        <span className={ok ? 'text-emerald-600' : 'text-amber-600'}>{ok ? '✓' : 'Thiếu'}</span>
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">{desc}</div>
    </div>
  );
}
