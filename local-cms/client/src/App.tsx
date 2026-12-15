import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  FileText,
  FolderKanban,
  Globe,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  PenLine,
  RefreshCw,
  Rocket,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Zap
} from 'lucide-react';
import type { ArticleRecord, PublishBatchRecord, PublishLogRecord, PublishQueueRecord } from '../../server/types.js';
import { REWRITE_TONES } from '../../server/types.js';
import { api, type WebsiteWithStats } from './api.js';
import { ArticleModal } from './components/ArticleModal.js';
import { MigrationView } from './components/MigrationView.js';
import { OnboardingWizard } from './components/OnboardingWizard.js';
import { SettingsView } from './components/SettingsView.js';
import { SmartAlert } from './components/SmartAlert.js';
import { StaticPressView } from './components/StaticPressView.js';
import { TemplateStudioView } from './components/TemplateStudioView.js';
import { ConfirmDialog, type ConfirmDialogState } from './components/ui/index.js';
import { WebsitesView } from './components/WebsitesView.js';

type NavView = 'dashboard' | 'project' | 'websites' | 'staticpress' | 'templates' | 'migration' | 'batches' | 'logs' | 'settings';
type StatusFilter = 'all' | 'draft' | 'approved' | 'published' | 'error';

export function App() {
  const [view, setView] = useState<NavView>('dashboard');
  const [websites, setWebsites] = useState<WebsiteWithStats[]>([]);
  const [activeSiteId, setActiveSiteId] = useState<string>('');
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingArticle, setEditingArticle] = useState<ArticleRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [bulkUrls, setBulkUrls] = useState('');
  const [showImportBox, setShowImportBox] = useState(true);
  const [bulkRewriteMode, setBulkRewriteMode] = useState<'rewrite' | 'keep_source'>('rewrite');
  const [bulkTone, setBulkTone] = useState<string>(REWRITE_TONES[0]);
  const [batches, setBatches] = useState<PublishBatchRecord[]>([]);
  const [queue, setQueue] = useState<PublishQueueRecord[]>([]);
  const [logs, setLogs] = useState<PublishLogRecord[]>([]);
  const [busyState, setBusyState] = useState<{ text: string; progress?: number } | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [d1Sync, setD1Sync] = useState<Awaited<ReturnType<typeof api.getD1SyncStatus>>['status'] | null>(null);
  const lastRemoteVersionRef = useRef<number>(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | null>(null);
  const [workspaceRole, setWorkspaceRole] = useState<'admin' | 'editor'>('admin');
  const isAdmin = workspaceRole === 'admin';
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('postcms_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('postcms_theme', theme);
    } catch {
      // ignore storage error
    }
  }, [theme]);

  function toggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('postcms_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }

  const loadWebsites = useCallback(async () => {
    const res = await api.listWebsites();
    setWebsites(res.websites);
    if (!onboardingCheckedRef.current) {
      onboardingCheckedRef.current = true;
      if (res.websites.length === 0) {
        setShowOnboarding(true);
      }
    }
  }, []);

  const loadArticles = useCallback(async (siteId: string) => {
    if (!siteId) return;
    const res = await api.listArticles(siteId);
    setArticles(res.articles);
  }, []);

  const loadBatches = useCallback(async () => {
    const res = await api.listBatches();
    setBatches(res.batches);
    setQueue(res.queue);
  }, []);

  const loadLogs = useCallback(async () => {
    const res = await api.listLogs();
    setLogs(res.logs);
  }, []);

  useEffect(() => {
    void loadWebsites();
    void api
      .getSettings()
      .then((res) => {
        if (res.settings?.workspaceRole) setWorkspaceRole(res.settings.workspaceRole);
      })
      .catch(() => {});
  }, [loadWebsites]);

  // Poll D1 Realtime Sync status every 10s (local memory read, 0 D1 cost); auto-refresh UI when remote changes arrive
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.getD1SyncStatus();
        if (cancelled) return;
        setD1Sync(res.status);
        if (res.status.remoteChangeVersion > lastRemoteVersionRef.current) {
          lastRemoteVersionRef.current = res.status.remoteChangeVersion;
          await loadWebsites();
          if (activeSiteId) {
            await loadArticles(activeSiteId);
          }
        }
      } catch {
        // ignore transient poll error
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 10_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [loadWebsites, loadArticles, activeSiteId]);

  async function handleManualD1Sync() {
    try {
      const res = await api.syncD1Now(false);
      setD1Sync(res.status);
      lastRemoteVersionRef.current = res.status.remoteChangeVersion;
      await loadWebsites();
      if (activeSiteId) await loadArticles(activeSiteId);
      notify(
        'success',
        `Đồng bộ D1 xong: đẩy ${res.pushed} thay đổi, nhận ${res.applied} cập nhật mới.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    if (view === 'dashboard') void loadLogs();
    if (view === 'project' && activeSiteId) void loadArticles(activeSiteId);
    if (view === 'batches') void loadBatches();
    if (view === 'logs') void loadLogs();
  }, [view, activeSiteId, loadArticles, loadBatches, loadLogs]);

  function notify(type: 'success' | 'error' | 'info', text: string) {
    setToast({ type, text });
  }

  function openProject(siteId: string) {
    setActiveSiteId(siteId);
    setSelectedIds(new Set());
    setSearchQuery('');
    setStatusFilter('all');
    setView('project');
  }

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (statusFilter === 'draft' && a.editorial_status !== 'draft' && a.editorial_status !== 'in_review') return false;
      if (statusFilter === 'approved' && a.editorial_status !== 'approved') return false;
      if (statusFilter === 'published' && a.editorial_status !== 'published') return false;
      if (statusFilter === 'error' && a.processing_status !== 'error' && a.validation_status !== 'ERROR' && a.publish_status !== 'FAILED') {
        return false;
      }
      if (!q) return true;
      return (
        a.article_id.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.source_url.toLowerCase().includes(q)
      );
    });
  }, [articles, searchQuery, statusFilter]);

  const totalKpis = useMemo(() => {
    return websites.reduce(
      (acc, w) => ({
        sites: acc.sites + 1,
        total: acc.total + w.stats.total,
        published: acc.published + w.stats.published,
        approved: acc.approved + w.stats.approved,
        errors: acc.errors + w.stats.errors
      }),
      { sites: 0, total: 0, published: 0, approved: 0, errors: 0 }
    );
  }, [websites]);

  async function handleImportUrls() {
    if (!activeSiteId || !bulkUrls.trim()) return;
    const urls = bulkUrls
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    setBusyState({ text: `Đang nhập ${urls.length} URL vào ${activeSiteId}...` });
    try {
      const res = await api.importUrls(activeSiteId, urls);
      setBulkUrls('');
      await loadArticles(activeSiteId);
      await loadWebsites();
      setSelectedIds(new Set(res.created));
      notify('success', `Đã nhập ${res.created.length} bài viết (${res.created.join(', ')}) và tự động chọn sẵn.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyState(null);
    }
  }

  async function runBulk(label: string, fn: (articleId: string, idx: number, total: number) => Promise<void>) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      notify('info', 'Hãy tích chọn ít nhất 1 bài viết trước khi chạy.');
      return;
    }
    let ok = 0;
    let fail = 0;
    for (let i = 0; i < ids.length; i++) {
      setBusyState({ text: `${label} (${i + 1}/${ids.length}): ${ids[i]}...`, progress: Math.round((i / ids.length) * 100) });
      try {
        await fn(ids[i], i, ids.length);
        ok++;
      } catch {
        fail++;
      }
    }
    await loadArticles(activeSiteId);
    await loadWebsites();
    setBusyState(null);
    notify(fail > 0 ? 'error' : 'success', `${label} hoàn tất: ${ok} thành công, ${fail} lỗi.`);
  }

  function handlePublishBatch() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      notify('info', 'Hãy tích chọn các bài đã Duyệt (Approved) hoặc Đã đăng (Published) cần xuất bản/cập nhật.');
      return;
    }
    const currentSite = websites.find((w) => w.website_id === activeSiteId);
    const modeNote = currentSite?.has_local_static
      ? 'App sẽ tự động cập nhật đồng thời Thư mục Static Local + đẩy Bunny Live + Xóa Cache CDN.'
      : 'Máy này chạy chế độ Bunny Cloud: App sẽ render theo Template Studio + đẩy thẳng lên Bunny Live + Xóa Cache CDN.';

    setConfirmDlg({
      title: `Xuất bản ${ids.length} bài viết lên Web Live?`,
      description: `Website đích: ${activeSiteId}\n\n${modeNote}`,
      confirmLabel: 'Xuất bản ngay',
      tone: 'success',
      onConfirm: async () => {
        setBusyState({
          text: `Đang xuất bản ${ids.length} bài lên Web Live (${activeSiteId}) & cập nhật Trang chủ/Sitemap/CDN...`,
          progress: 55
        });
        try {
          const res = await api.publishBatch(activeSiteId, ids);
          await loadArticles(activeSiteId);
          await loadWebsites();
          const warnings = res.run.finalizeWarnings || [];
          const hasIssue = res.run.failed > 0 || warnings.length > 0;
          const parts = [
            `Xuất bản xong (${res.created.batchId}): ${res.run.succeeded} thành công, ${res.run.failed} lỗi`
          ];
          if (res.run.localSyncedWebsites?.length) parts.push('Local Static: đã đồng bộ');
          if (res.run.cdnPurgedWebsites?.length) parts.push('CDN Cache: đã xóa');
          if (res.created.skipped.length) parts.push(`Bỏ qua: ${res.created.skipped.length}`);
          if (warnings.length) parts.push(`Cảnh báo Live Web: ${warnings.join(' | ')}`);
          notify(hasIssue ? 'error' : 'success', parts.join(' · '));
        } catch (err) {
          notify('error', err instanceof Error ? err.message : String(err));
        } finally {
          setBusyState(null);
        }
      }
    });
  }

  function handleCreateManualArticle() {
    if (!activeSiteId) return;
    const now = new Date().toISOString();
    const unsavedDraft: ArticleRecord = {
      id: 0,
      article_id: '',
      website_id: activeSiteId,
      source_url: '',
      source_name: 'Manual',
      source_type: 'manual',
      date_added: now,
      processing_status: 'new',
      rewrite_mode: bulkRewriteMode,
      rewrite_tone: bulkTone,
      rewrite_count: 0,
      extracted_text: '',
      error_message: '',
      title: '',
      slug: '',
      excerpt: '',
      blocks_json: '[]',
      category: 'Tin tức',
      tags: '',
      author: 'Ban Biên Tập',
      source_attribution_json: '{}',
      editorial_status: 'draft',
      modified_date: now,
      seo_title: '',
      meta_description: '',
      focus_keyphrase: '',
      keyphrase_synonyms: '',
      canonical: '',
      robots_json: '{"index":true,"follow":true,"maxImagePreview":"large"}',
      og_json: '{}',
      twitter_json: '{}',
      schema_type: 'NewsArticle',
      breadcrumb_title: '',
      featured_image_path: '',
      original_image_url: '',
      image_filename: '',
      image_alt: '',
      image_caption: '',
      image_credit: '',
      image_width: 0,
      image_height: 0,
      image_mime_type: 'image/webp',
      candidate_images_json: '[]',
      validation_status: '',
      validation_report: '',
      publication_date: '',
      scheduled_at: '',
      last_commit_id: '',
      deployment_status: '',
      publish_status: '',
      published_url: '',
      content_hash: '',
      last_publish_error: '',
      last_job_id: ''
    };
    setEditingArticle(unsavedDraft);
  }

  async function handlePurgeCache() {
    if (!activeSiteId) return;
    setBusyState({ text: `Đang xóa cache Bunny CDN cho "${activeSiteId}"...`, progress: 70 });
    try {
      const res = await api.purgeWebsiteCache(activeSiteId);
      notify('success', `Đã Purge Cache Bunny CDN thành công (Pull Zone ID: ${res.purge.pull_zone_id})!`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyState(null);
    }
  }

  function computeArticleRelPath(a: ArticleRecord): string {
    const slug = (a.slug || '').trim().replace(/^\/+|\/+$/g, '');
    if (!slug) return '';
    const pattern = (activeSite?.route_pattern || '/news/{slug}').trim();
    const cat = (a.category || 'tin-tuc')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'tin-tuc';
    const raw = pattern.replace('{slug}', slug).replace('{category}', cat).replace(/^\/+|\/+$/g, '');
    return `/${raw}/`;
  }

  async function handleOpenArticleLocal(a: ArticleRecord) {
    if (!activeSite?.static_folder_path) return;
    const relPath = computeArticleRelPath(a);
    if (!relPath) {
      notify('error', 'Bài viết chưa có slug để mở link Local.');
      return;
    }
    try {
      const prev = await api.startStaticPreview(activeSite.static_folder_path);
      const base = prev.preview.url.replace(/\/+$/, '');
      const fullUrl = `${base}${relPath}`;
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    }
  }

  async function handleBuildLocalAndPreview() {
    if (!activeSiteId || !activeSite?.static_folder_path) return;
    setBusyState({
      text: `Đang tải ảnh về /media/ & xuất bài Approved vào Local Static (${activeSite.static_folder_path})...`,
      progress: 45
    });
    try {
      const res = await api.buildLocalStatic(activeSiteId);
      await loadArticles(activeSiteId);
      setBusyState({ text: 'Đang khởi chạy Live Server cục bộ để xem thử...', progress: 85 });
      const prev = await api.startStaticPreview(res.build.outDir);
      const imgCount = res.build.downloadedImagesCount ?? 0;
      const warnSuffix =
        res.build.imageWarnings && res.build.imageWarnings.length > 0
          ? ` (${res.build.imageWarnings.length} ảnh lỗi tải)`
          : '';
      notify(
        'success',
        `Đã build ${res.build.articleCount} bài + tải ${imgCount} ảnh vào /media/${warnSuffix} & mở Live Server tại ${prev.preview.url}`
      );
      window.open(prev.preview.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyState(null);
    }
  }

  const activeSite = websites.find((w) => w.website_id === activeSiteId);
  const urlCountPreview = bulkUrls
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean).length;

  return (
    <div className="flex h-screen overflow-hidden bg-[#FFF7ED] text-[#2D1B12] transition-colors duration-200 dark:bg-[#1A1412] dark:text-[#FFF5EB]">
      {/* Claymorphism Sidebar */}
      <aside
        className={`clay-sidebar flex shrink-0 flex-col text-[#5C3D2E] transition-all duration-200 dark:text-[#E7D5C7] ${
          sidebarCollapsed ? 'w-[78px]' : 'w-68'
        }`}
      >
        <div
          className={`flex items-center border-b-2 border-orange-200/80 py-3.5 dark:border-[#3F3029] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {sidebarCollapsed ? (
            <button
              onClick={toggleSidebar}
              aria-label="Mở rộng thanh điều hướng"
              title="Mở rộng thanh bên — PostCMS Studio"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-orange-200 bg-white shadow-sm transition hover:scale-105"
            >
              <img src="/brand/favicon.svg" alt="PostCMS" className="h-8 w-8 rounded-xl" />
            </button>
          ) : (
            <>
              <button
                onClick={() => setView('dashboard')}
                aria-label="Về trang Tổng quan PostCMS Studio"
                className="flex items-center text-left transition hover:scale-[1.02]"
                title="PostCMS Studio — Tổng quan"
              >
                <img
                  src={theme === 'dark' ? '/brand/logo-dark.svg' : '/brand/logo-light.svg'}
                  alt="PostCMS Studio"
                  className="h-9 w-auto select-none"
                />
              </button>
              <button
                onClick={toggleSidebar}
                aria-label="Thu gọn thanh điều hướng"
                title="Thu gọn thanh bên"
                className="rounded-xl border-2 border-orange-200/80 bg-white/80 p-1.5 text-orange-700 transition hover:bg-orange-100 dark:border-[#44342D] dark:bg-[#271F1C] dark:text-orange-300"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        <nav aria-label="Điều hướng chính" className={`flex-1 space-y-1.5 overflow-y-auto py-4 text-[13px] font-bold ${sidebarCollapsed ? 'px-2' : 'px-3.5'}`}>
          {!sidebarCollapsed && (
            <div className="mb-3 flex items-center justify-between rounded-2xl border-2 border-orange-200 bg-white/90 px-3 py-2 text-xs shadow-xs dark:border-[#44342D] dark:bg-[#271F1C]">
              <span className="font-bold text-[#8A6450]">Vai trò</span>
              <span
                className={`clay-pill inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-extrabold ${
                  isAdmin
                    ? 'border-orange-300 bg-orange-100 text-orange-800'
                    : 'border-amber-300 bg-amber-100 text-amber-800'
                }`}
              >
                {isAdmin ? <Crown className="h-3 w-3" /> : <PenLine className="h-3 w-3" />}
                {isAdmin ? 'Admin' : 'Editor'}
              </span>
            </div>
          )}
          <NavBtn collapsed={sidebarCollapsed} active={view === 'dashboard'} onClick={() => setView('dashboard')} icon={<LayoutDashboard className="h-4 w-4 shrink-0" />} label="Tổng quan" />
          <NavBtn collapsed={sidebarCollapsed} active={view === 'websites'} onClick={() => setView('websites')} icon={<Globe className="h-4 w-4 shrink-0" />} label="Quản lý Websites" />
          {isAdmin && (
            <NavBtn collapsed={sidebarCollapsed} active={view === 'staticpress'} onClick={() => setView('staticpress')} icon={<Zap className="h-4 w-4 shrink-0" />} label="Convert WP → Static" />
          )}
          {isAdmin && (
            <NavBtn collapsed={sidebarCollapsed} active={view === 'templates'} onClick={() => setView('templates')} icon={<LayoutTemplate className="h-4 w-4 shrink-0" />} label="Template Studio" />
          )}
          {isAdmin && (
            <NavBtn collapsed={sidebarCollapsed} active={view === 'migration'} onClick={() => setView('migration')} icon={<ArrowRightLeft className="h-4 w-4 shrink-0" />} label="WP / Static Migration" />
          )}
          <NavBtn collapsed={sidebarCollapsed} active={view === 'batches'} onClick={() => setView('batches')} icon={<ListChecks className="h-4 w-4 shrink-0" />} label="Publish Queue" />
          <NavBtn collapsed={sidebarCollapsed} active={view === 'logs'} onClick={() => setView('logs')} icon={<ScrollText className="h-4 w-4 shrink-0" />} label="Lịch sử Publish" />
          <NavBtn collapsed={sidebarCollapsed} active={view === 'settings'} onClick={() => setView('settings')} icon={<Settings className="h-4 w-4 shrink-0" />} label="Cài đặt & Keys" />

          {!sidebarCollapsed && (
            <div className="flex items-center justify-between px-3 pt-5 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#8A6450]">
              <span>Dự án Websites ({websites.length})</span>
            </div>
          )}
          <div className={`space-y-1.5 ${sidebarCollapsed ? 'pt-4' : ''}`}>
            {websites.map((w) => {
              const isActive = view === 'project' && activeSiteId === w.website_id;
              return (
                <button
                  key={w.website_id}
                  onClick={() => openProject(w.website_id)}
                  title={`${w.website_name || w.website_id} (${w.stats.total} bài)`}
                  className={`group flex w-full items-center rounded-2xl py-2.5 text-left transition ${
                    sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } ${
                    isActive
                      ? 'clay-nav-active'
                      : 'border-2 border-transparent text-[#5C3D2E] hover:border-orange-200 hover:bg-white/90 hover:text-[#2D1B12] dark:text-[#E7D5C7] dark:hover:bg-[#312622]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/80 ${
                        w.storage_type === 'bunny' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-sky-500 dark:bg-sky-400'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate text-xs font-bold">{w.website_name || w.website_id}</span>}
                  </span>
                  {!sidebarCollapsed && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        isActive
                          ? 'bg-white/25 text-white'
                          : 'bg-orange-100 text-orange-800 dark:bg-[#3A2D28] dark:text-orange-200'
                      }`}
                    >
                      {w.stats.total}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        {/* Theme Switch + D1 Sync Footer */}
        <div className={`space-y-2.5 border-t-2 border-orange-200/80 py-3.5 text-[11px] text-[#8A6450] dark:border-[#3F3029] ${sidebarCollapsed ? 'px-2' : 'px-4'}`}>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
            title={theme === 'dark' ? 'Chuyển sang Giao diện Sáng (Light Mode)' : 'Chuyển sang Giao diện Tối (Dark Mode)'}
            className={`clay-btn clay-btn-soft w-full py-2 text-xs ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            }`}
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-orange-500" />
              )}
              {!sidebarCollapsed && <span>{theme === 'dark' ? 'Giao diện Tối' : 'Giao diện Sáng'}</span>}
            </span>
            {!sidebarCollapsed && (
              <span
                className={`relative inline-flex h-5 w-8 items-center rounded-full border-2 border-orange-200 transition-colors ${
                  theme === 'dark' ? 'bg-orange-500 border-orange-400' : 'bg-orange-100'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                    theme === 'dark' ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            )}
          </button>

          {sidebarCollapsed ? (
            <button
              onClick={toggleSidebar}
              aria-label="Mở rộng thanh điều hướng"
              title="Mở rộng thanh bên"
              className="flex w-full items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between pt-0.5">
              <button
                onClick={() => void handleManualD1Sync()}
                disabled={!d1Sync?.configured || d1Sync?.syncing}
                title={
                  d1Sync?.configured
                    ? `Cloudflare D1 Realtime Sync (máy: ${d1Sync.clientId}). Bấm để đồng bộ ngay.`
                    : 'Nhập Worker URL & HMAC Secret trong Cài đặt để bật đồng bộ Realtime D1 giữa nhiều máy.'
                }
                className="flex w-full items-center justify-between text-left hover:text-slate-900 disabled:opacity-70 dark:hover:text-white"
              >
                <span className="inline-flex items-center gap-1.5">
                  <BrandMonochromeIcon className="h-3.5 w-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>
                    {d1Sync?.configured
                      ? `Cloud D1${d1Sync.pendingPushCount > 0 ? ` (${d1Sync.pendingPushCount} chờ)` : ''}`
                      : 'Chế độ Local'}
                  </span>
                </span>
                <span
                  className={`flex items-center gap-1 ${
                    d1Sync?.lastError
                      ? 'text-amber-500 dark:text-amber-400'
                      : d1Sync?.configured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      d1Sync?.syncing
                        ? 'animate-ping bg-sky-400'
                        : d1Sync?.lastError
                          ? 'bg-amber-400'
                          : d1Sync?.configured
                            ? 'bg-emerald-500'
                            : 'bg-slate-400'
                    }`}
                  />
                  {d1Sync?.syncing
                    ? 'Syncing...'
                    : d1Sync?.lastError
                      ? 'Lỗi sync'
                      : d1Sync?.configured
                        ? 'Synced'
                        : 'Local'}
                </span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="pcms-canvas-bg flex flex-1 flex-col overflow-hidden">
        {/* Claymorphism Frosted Top Header Bar */}
        <header className="pcms-topbar sticky top-0 z-20 flex h-15 shrink-0 items-center justify-between gap-3 px-6">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="rounded-full bg-orange-100 px-2.5 py-0.5 font-extrabold text-orange-800 dark:bg-orange-500/20 dark:text-orange-200">
              PostCMS Studio
            </span>
            <span className="text-orange-300 dark:text-orange-700">/</span>
            <span className="font-display truncate text-sm font-extrabold text-[#2D1B12] dark:text-[#FFF5EB]">
              {view === 'dashboard'
                ? 'Tổng quan Newsroom'
                : view === 'project'
                  ? activeSite?.website_name || 'Quản lý bài viết'
                  : view === 'websites'
                    ? 'Quản lý Websites'
                    : view === 'staticpress'
                      ? 'Convert WP → Static'
                      : view === 'templates'
                        ? 'Template Studio'
                        : view === 'migration'
                          ? 'WP / Static Migration'
                          : view === 'batches'
                            ? 'Publish Queue'
                            : view === 'logs'
                              ? 'Lịch sử Publish'
                              : 'Cài đặt & Keys'}
            </span>
            {view === 'project' && activeSite && (
              <span className="clay-pill hidden border-orange-200 bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold text-orange-700 sm:inline-block">
                {activeSite.website_id}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleManualD1Sync()}
              disabled={!d1Sync?.configured || d1Sync?.syncing}
              title={
                d1Sync?.configured
                  ? `Cloudflare D1 Realtime Sync (${d1Sync.clientId}). Bấm để đồng bộ ngay.`
                  : 'Chưa nối Cloudflare D1'
              }
              className="clay-pill hidden items-center gap-1.5 border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-[11px] font-extrabold text-emerald-800 transition hover:-translate-y-0.5 disabled:opacity-70 sm:inline-flex"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  d1Sync?.syncing
                    ? 'animate-ping bg-sky-500'
                    : d1Sync?.lastError
                      ? 'bg-amber-500'
                      : d1Sync?.configured
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                }`}
              />
              <span>
                {d1Sync?.syncing
                  ? 'Đang đồng bộ D1...'
                  : d1Sync?.configured
                    ? `Cloud D1${d1Sync.pendingPushCount > 0 ? ` · ${d1Sync.pendingPushCount} chờ` : ' · Synced'}`
                    : 'Local Mode'}
              </span>
            </button>

            <span
              className={`clay-pill hidden items-center gap-1 px-3 py-1.5 text-[11px] font-extrabold md:inline-flex ${
                isAdmin
                  ? 'border-orange-300 bg-orange-50 text-orange-800'
                  : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              {isAdmin ? <Crown className="h-3.5 w-3.5" /> : <PenLine className="h-3.5 w-3.5" />}
              {isAdmin ? 'Admin' : 'Editor'}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
              title={theme === 'dark' ? 'Giao diện Sáng (Light Mode)' : 'Giao diện Tối (Dark Mode)'}
              className="clay-btn clay-btn-soft h-9 w-9 rounded-2xl p-0"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-orange-500" />}
            </button>
          </div>
        </header>

        {/* Progress bar when busy (using PostCMS animated brand spinner!) */}
        {busyState && (
          <div className="border-b border-indigo-200 bg-indigo-50/90 px-6 py-2.5 dark:border-indigo-500/30 dark:bg-indigo-950/60">
            <div className="flex items-center justify-between text-xs font-semibold text-indigo-900 dark:text-indigo-200">
              <span className="flex items-center gap-2.5">
                <img src="/brand/spinner-loading.svg" alt="Đang xử lý..." className="h-6 w-6 shrink-0" />
                {busyState.text}
              </span>
              {typeof busyState.progress === 'number' && <span>{busyState.progress}%</span>}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200 dark:bg-indigo-900/60">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300 dark:bg-indigo-400"
                style={{ width: `${busyState.progress ?? 40}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {/* CLAYMORPHISM FULL-WIDTH BENTO DASHBOARD */}
          {view === 'dashboard' && (() => {
            const publishRate = totalKpis.total > 0 ? Math.round((totalKpis.published / totalKpis.total) * 100) : 0;
            const draftCount = Math.max(0, totalKpis.total - totalKpis.published - totalKpis.approved - totalKpis.errors);
            const donutRadius = 46;
            const donutCirc = 2 * Math.PI * donutRadius;
            const pubLen = totalKpis.total > 0 ? (totalKpis.published / totalKpis.total) * donutCirc : 0;
            const appLen = totalKpis.total > 0 ? (totalKpis.approved / totalKpis.total) * donutCirc : 0;
            const errLen = totalKpis.total > 0 ? (totalKpis.errors / totalKpis.total) * donutCirc : 0;

            return (
              <div className="mx-auto w-full max-w-[1680px] space-y-6 p-6 lg:p-8">
                {/* Playful Warm Clay Hero Banner */}
                <div className="clay-hero-card relative overflow-hidden p-6 lg:p-8">
                  <div className="pointer-events-none absolute -top-10 -right-10 h-44 w-44 rounded-full bg-orange-300/35 blur-2xl" aria-hidden="true" />
                  <div className="pointer-events-none absolute -bottom-12 right-44 h-36 w-36 rounded-full bg-amber-300/35 blur-2xl" aria-hidden="true" />
                  <div className="relative flex flex-wrap items-center justify-between gap-6">
                    <div className="space-y-2">
                      <div className="clay-pill inline-flex items-center gap-1.5 border-orange-300 bg-white/90 px-3.5 py-1 text-[11px] font-extrabold text-orange-700">
                        <Sparkles className="h-3.5 w-3.5 text-orange-500" /> PostCMS Studio · AI Newsroom &amp; StaticPress
                      </div>
                      <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#2D1B12] lg:text-4xl">
                        Tổng quan hệ thống xuất bản
                      </h1>
                      <p className="max-w-2xl text-sm font-medium leading-relaxed text-[#5C3D2E]">
                        Quản lý đồng bộ <strong className="font-extrabold text-orange-700">{totalKpis.sites}</strong> dự án website, biên tập AI chuẩn SEO, đồng bộ thời gian thực qua Cloudflare D1 và xuất bản tốc độ cao lên Bunny CDN.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {isAdmin && (
                        <button
                          onClick={() => setView('templates')}
                          className="clay-btn clay-btn-sky px-4 py-2.5 text-xs"
                        >
                          <LayoutTemplate className="h-4 w-4" /> Template Studio
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          onClick={() => setView('staticpress')}
                          className="clay-btn clay-btn-soft px-4 py-2.5 text-xs"
                        >
                          <Zap className="h-4 w-4 text-orange-500" /> Convert WP → Static
                        </button>
                      )}
                      <button
                        onClick={() => setView('websites')}
                        className="clay-btn clay-btn-primary px-5 py-2.5 text-xs"
                      >
                        <Plus className="h-4 w-4" /> Quản lý Websites
                      </button>
                    </div>
                  </div>
                </div>

                {/* Pastel 3D Clay KPI Strip */}
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label="Website Dự án"
                    value={totalKpis.sites}
                    accent="text-orange-700"
                    sub="Đang hoạt động ổn định"
                    variant="peach"
                    icon={<Globe className="h-6 w-6 text-orange-600" />}
                    onClick={() => setView('websites')}
                  />
                  <KpiCard
                    label="Tổng bài viết"
                    value={totalKpis.total}
                    accent="text-sky-700"
                    sub={`${totalKpis.approved} bài chờ xuất bản`}
                    variant="sky"
                    icon={<FileText className="h-6 w-6 text-sky-600" />}
                  />
                  <KpiCard
                    label="Đã xuất bản Live"
                    value={totalKpis.published}
                    accent="text-emerald-700"
                    sub={`${publishRate}% tổng kho nội dung`}
                    variant="mint"
                    icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
                  />
                  <KpiCard
                    label="Bài lỗi / Cần sửa"
                    value={totalKpis.errors}
                    accent={totalKpis.errors > 0 ? 'text-rose-700' : 'text-slate-500'}
                    sub={totalKpis.errors > 0 ? 'Cần kiểm tra Validation' : 'Tất cả bài viết sạch lỗi'}
                    variant="rose"
                    icon={<AlertCircle className={`h-6 w-6 ${totalKpis.errors > 0 ? 'text-rose-600' : 'text-slate-400'}`} />}
                  />
                </div>

                {/* 12-Column Full-Width Clay Bento Workspace */}
                <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                  {/* Left 8 cols: Website Project Clay Cards + Recent Publish Activity */}
                  <div className="space-y-6 xl:col-span-8">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display text-lg font-extrabold text-[#2D1B12]">Dự án Websites của bạn</h2>
                        <p className="text-xs font-semibold text-[#8A6450]">Chọn dự án để mở trình quản lý bài viết hoặc thao tác nhanh</p>
                      </div>
                      <button
                        onClick={() => setView('websites')}
                        className="clay-btn clay-btn-soft px-3.5 py-1.5 text-xs"
                      >
                        Xem tất cả ({websites.length})
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      {websites.map((w) => {
                        const pct = w.stats.total > 0 ? Math.round((w.stats.published / w.stats.total) * 100) : 0;
                        const liveUrl = w.bunny_live_url || w.domain;
                        return (
                          <div
                            key={w.website_id}
                            onClick={() => openProject(w.website_id)}
                            className="clay-card clay-card-interactive group cursor-pointer p-5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="clay-pill border-orange-200 bg-orange-50 px-3 py-0.5 font-mono text-[11px] font-extrabold text-orange-800">
                                {w.website_id}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {w.storage_type === 'bunny' && w.bunny_live_mode === 'custom' && (
                                  <span className="clay-pill border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                                    {w.bunny_ssl_enabled ? 'SSL Live' : 'Custom Domain'}
                                  </span>
                                )}
                                <span
                                  className={`clay-pill px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                                    w.storage_type === 'bunny'
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                      : 'border-sky-300 bg-sky-50 text-sky-700'
                                  }`}
                                >
                                  {w.framework} · {w.storage_type}
                                </span>
                              </div>
                            </div>

                            <div className="mt-3.5">
                              <h3 className="font-display text-xl font-extrabold text-[#2D1B12] transition group-hover:text-orange-600">
                                {w.website_name}
                              </h3>
                              <p className="mt-0.5 truncate text-xs font-semibold text-[#8A6450]">
                                {liveUrl || 'Chưa cấu hình domain'}
                              </p>
                            </div>

                            <div className="mt-4">
                              <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-[#5C3D2E]">
                                <span>Tiến độ xuất bản</span>
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-extrabold text-emerald-800">
                                  {pct}%
                                </span>
                              </div>
                              <div className="h-3 w-full overflow-hidden rounded-full border-2 border-orange-200/80 bg-orange-50 p-0.5">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 transition-all duration-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>

                            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
                              <div className="rounded-2xl border-2 border-orange-200/80 bg-orange-50/70 py-2">
                                <div className="font-display text-lg font-extrabold text-[#2D1B12]">{w.stats.total}</div>
                                <div className="text-[11px] font-bold text-[#8A6450]">Tổng bài</div>
                              </div>
                              <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 py-2">
                                <div className="font-display text-lg font-extrabold text-emerald-700">{w.stats.published}</div>
                                <div className="text-[11px] font-bold text-emerald-700/80">Published</div>
                              </div>
                              <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/70 py-2">
                                <div className="font-display text-lg font-extrabold text-rose-600">{w.stats.errors}</div>
                                <div className="text-[11px] font-bold text-rose-600/80">Lỗi</div>
                              </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-2 border-t-2 border-orange-100 pt-3.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openProject(w.website_id);
                                }}
                                className="clay-btn clay-btn-primary flex-1 px-3 py-2 text-xs"
                              >
                                <FileText className="h-3.5 w-3.5" /> Mở bài viết
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveSiteId(w.website_id);
                                    setView('templates');
                                  }}
                                  className="clay-btn clay-btn-soft px-3 py-2 text-xs"
                                >
                                  <LayoutTemplate className="h-3.5 w-3.5 text-orange-600" /> Template
                                </button>
                              )}
                              {liveUrl && (
                                <a
                                  href={liveUrl.startsWith('http') ? liveUrl : `https://${liveUrl}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title="Mở website đang Live"
                                  aria-label={`Mở website ${w.website_name}`}
                                  className="clay-btn clay-btn-soft px-3 py-2 text-xs"
                                >
                                  <ExternalLink className="h-3.5 w-3.5 text-sky-600" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Recent Publish Activity Clay Card */}
                    <div className="clay-card p-5">
                      <div className="mb-3.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-2xl border-2 border-violet-200 bg-violet-50 text-violet-600">
                            <Clock className="h-4.5 w-4.5" />
                          </div>
                          <div>
                            <h3 className="font-display text-base font-extrabold text-[#2D1B12]">Hoạt động xuất bản gần đây</h3>
                            <p className="text-[11px] font-semibold text-[#8A6450]">Theo dõi lịch sử đẩy bài lên Bunny CDN / GitHub</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setView('logs')}
                          className="clay-btn clay-btn-soft px-3 py-1.5 text-xs"
                        >
                          Xem nhật ký
                        </button>
                      </div>
                      {logs.length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-orange-200 bg-orange-50/50 px-4 py-6 text-center text-xs font-semibold text-[#8A6450]">
                          Chưa có lịch sử xuất bản nào gần đây. Khi bạn bấm Xuất bản bài viết, nhật ký sẽ hiển thị ngay tại đây.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {logs.slice(0, 5).map((log, i) => (
                            <div
                              key={log.id ?? `${log.article_id}-${i}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-orange-100 bg-orange-50/40 px-3.5 py-2.5 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-[10px] font-bold text-orange-700 border border-orange-200">
                                    {log.website_id}
                                  </span>
                                  <span className="truncate font-bold text-[#2D1B12]">{log.article_id}</span>
                                </div>
                                {(log.error_details || log.article_url) && (
                                  <p className="mt-0.5 truncate text-[11px] text-[#8A6450]">
                                    {log.error_details || log.article_url}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <StatusPill text={log.deployment_result || 'COMPLETED'} />
                                <span className="font-mono text-[10px] font-semibold text-[#8A6450]">
                                  {log.timestamp ? new Date(log.timestamp).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : ''}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right 4 cols: Content Distribution Donut + System Health & Quick Actions */}
                  <div className="space-y-6 xl:col-span-4">
                    {/* Clay Donut Chart Card */}
                    <div className="clay-card p-5">
                      <h3 className="font-display text-base font-extrabold text-[#2D1B12]">Phân bổ trạng thái nội dung</h3>
                      <p className="text-[11px] font-semibold text-[#8A6450]">Tỷ lệ hoàn thiện trên toàn bộ {totalKpis.total} bài viết</p>

                      <div className="my-5 flex items-center justify-center">
                        <div className="relative flex h-40 w-40 items-center justify-center">
                          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                            <circle cx="60" cy="60" r={donutRadius} fill="none" stroke="#FFEDD5" strokeWidth="14" />
                            {pubLen > 0 && (
                              <circle
                                cx="60"
                                cy="60"
                                r={donutRadius}
                                fill="none"
                                stroke="#10B981"
                                strokeWidth="14"
                                strokeLinecap="round"
                                strokeDasharray={`${pubLen} ${donutCirc}`}
                                strokeDashoffset={0}
                              />
                            )}
                            {appLen > 0 && (
                              <circle
                                cx="60"
                                cy="60"
                                r={donutRadius}
                                fill="none"
                                stroke="#38BDF8"
                                strokeWidth="14"
                                strokeDasharray={`${appLen} ${donutCirc}`}
                                strokeDashoffset={-pubLen}
                              />
                            )}
                            {errLen > 0 && (
                              <circle
                                cx="60"
                                cy="60"
                                r={donutRadius}
                                fill="none"
                                stroke="#F43F5E"
                                strokeWidth="14"
                                strokeDasharray={`${errLen} ${donutCirc}`}
                                strokeDashoffset={-(pubLen + appLen)}
                              />
                            )}
                          </svg>
                          <div className="absolute text-center">
                            <div className="font-display text-3xl font-extrabold text-[#2D1B12]">{publishRate}%</div>
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">Đã Live</div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="flex items-center justify-between rounded-2xl border-2 border-emerald-200 bg-emerald-50/70 px-3 py-2">
                          <span className="font-bold text-emerald-800">Published</span>
                          <span className="font-display text-sm font-extrabold text-emerald-700">{totalKpis.published}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-2xl border-2 border-sky-200 bg-sky-50/70 px-3 py-2">
                          <span className="font-bold text-sky-800">Chờ đăng</span>
                          <span className="font-display text-sm font-extrabold text-sky-700">{totalKpis.approved}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-2xl border-2 border-orange-200 bg-orange-50/70 px-3 py-2">
                          <span className="font-bold text-orange-800">Bản nháp</span>
                          <span className="font-display text-sm font-extrabold text-orange-700">{draftCount}</span>
                        </div>
                        <div className="flex items-center justify-between rounded-2xl border-2 border-rose-200 bg-rose-50/70 px-3 py-2">
                          <span className="font-bold text-rose-800">Cần sửa</span>
                          <span className="font-display text-sm font-extrabold text-rose-700">{totalKpis.errors}</span>
                        </div>
                      </div>
                    </div>

                    {/* System Health & Quick Actions Clay Card */}
                    <div className="clay-card-lilac p-5">
                      <h3 className="font-display text-base font-extrabold text-[#2D1B12]">Trạng thái &amp; Lối tắt nhanh</h3>
                      <p className="text-[11px] font-semibold text-[#5C3D2E]">Đồng bộ đám mây Cloudflare D1 &amp; Bunny CDN</p>

                      <div className="mt-4 space-y-2.5">
                        <div className="flex items-center justify-between rounded-2xl border-2 border-white/80 bg-white/80 px-3.5 py-2.5 text-xs">
                          <span className="font-bold text-[#2D1B12]">Cloudflare D1 Sync</span>
                          <span className={`font-extrabold ${d1Sync?.configured ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {d1Sync?.configured ? 'Đã kết nối' : 'Local Only'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between rounded-2xl border-2 border-white/80 bg-white/80 px-3.5 py-2.5 text-xs">
                          <span className="font-bold text-[#2D1B12]">Thay đổi chờ đẩy</span>
                          <span className="font-display text-sm font-extrabold text-violet-700">
                            {d1Sync?.pendingPushCount ?? 0}
                          </span>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleManualD1Sync()}
                          disabled={!d1Sync?.configured || d1Sync?.syncing}
                          className="clay-btn clay-btn-mint w-full py-2.5 text-xs disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${d1Sync?.syncing ? 'animate-spin' : ''}`} /> Đồng bộ Cloud D1 ngay
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setView('batches')}
                            className="clay-btn clay-btn-soft py-2 text-xs"
                          >
                            <ListChecks className="h-3.5 w-3.5 text-orange-600" /> Queue
                          </button>
                          <button
                            type="button"
                            onClick={() => setView('settings')}
                            className="clay-btn clay-btn-soft py-2 text-xs"
                          >
                            <Settings className="h-3.5 w-3.5 text-violet-600" /> Cài đặt
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* PROJECT ARTICLES WORKSPACE */}
          {view === 'project' && activeSite && (
            <div className="mx-auto max-w-[1400px] space-y-4 p-6">
              {/* Header */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
                    <FolderKanban className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-lg font-bold text-slate-900">{activeSite.website_name}</h1>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                        {activeSite.website_id}
                      </span>
                      {activeSite.storage_type === 'bunny' && activeSite.bunny_live_mode === 'custom' && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                          ✓ Custom Domain · {activeSite.bunny_ssl_enabled ? 'SSL ✓' : 'Chưa SSL'}
                        </span>
                      )}
                      {activeSite.storage_type === 'bunny' && activeSite.bunny_live_mode === 'default' && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
                          Chưa có Custom Domain · Mặc định Bunny
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {activeSite.framework.toUpperCase()} / {activeSite.storage_type.toUpperCase()} ·{' '}
                      {activeSite.bunny_live_url || activeSite.domain ? (
                        <a
                          href={activeSite.bunny_live_url || activeSite.domain}
                          target="_blank"
                          rel="noreferrer"
                          className="font-medium text-indigo-600 hover:underline"
                        >
                          {activeSite.bunny_live_url || activeSite.domain}
                        </a>
                      ) : (
                        'Chưa có domain'
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={Boolean(busyState)}
                    onClick={handleCreateManualArticle}
                    className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <PenLine className="h-3.5 w-3.5" /> Viết bài thủ công
                  </button>
                  <button
                    onClick={() => setShowImportBox((v) => !v)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> {showImportBox ? 'Ẩn ô nhập URL' : 'Nhập URL mới'}
                  </button>
                  {activeSite.storage_type === 'bunny' && (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={async () => {
                        setBusyState({ text: `Đang đối chiếu bài đang Live & Domain/SSL trên Bunny cho ${activeSite.website_id}...` });
                        try {
                          const r = await api.syncWebsiteBunnyLive(activeSite.website_id);
                          await loadWebsites();
                          await loadArticles(activeSite.website_id);
                          notify(
                            'success',
                            `Đã đối chiếu ${r.checkedLiveSlugs} bài live trên Bunny → cập nhật ${r.updatedArticlesCount} bài sang PUBLISHED & đồng bộ link!`
                          );
                        } catch (err) {
                          notify('error', `Lỗi đồng bộ Bunny Live: ${err instanceof Error ? err.message : String(err)}`);
                        } finally {
                          setBusyState(null);
                        }
                      }}
                      title="Đối chiếu trực tiếp posts-index.json / sitemap.xml trên Bunny để cập nhật trạng thái PUBLISHED & link bài viết"
                      className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 shadow-xs hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Đồng bộ bài Live
                    </button>
                  )}
                  {activeSite.storage_type === 'bunny' && (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={handlePurgeCache}
                      title="Xóa toàn bộ cache Bunny CDN Pull Zone của website này"
                      className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 shadow-xs hover:bg-amber-100 disabled:opacity-50"
                    >
                      <Zap className="h-3.5 w-3.5" /> Purge Cache
                    </button>
                  )}
                  {activeSite.framework === 'static' && activeSite.storage_type === 'bunny' && (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={() => setView('templates')}
                      title="Mở Template Studio để chỉnh giao diện, xem thử Live và đồng bộ toàn bộ bài viết lên Bunny"
                      className="flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 shadow-xs hover:bg-indigo-100 disabled:opacity-50"
                    >
                      <LayoutTemplate className="h-3.5 w-3.5" /> Template Studio
                    </button>
                  )}
                </div>
              </div>

              {/* Bulk URL Import Card */}
              {showImportBox && (
                <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-xs">
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700">Nhập nhanh URL bài báo nguồn (mỗi dòng 1 link)</label>
                    {urlCountPreview > 0 && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        {urlCountPreview} link sẵn sàng
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2.5">
                    <textarea
                      rows={2}
                      value={bulkUrls}
                      onChange={(e) => setBulkUrls(e.target.value)}
                      placeholder="https://example.com/bai-viet-1&#10;https://example.com/bai-viet-2"
                      className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                    <button
                      disabled={Boolean(busyState) || urlCountPreview === 0}
                      onClick={handleImportUrls}
                      className="flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-40"
                    >
                      <Plus className="h-4 w-4" /> Nhập URL
                    </button>
                  </div>
                </div>
              )}

              {/* Unified Editorial Command Bar */}
              <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={bulkRewriteMode}
                      onChange={(e) => setBulkRewriteMode(e.target.value as 'rewrite' | 'keep_source')}
                      aria-label="Chế độ Rewrite"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      <option value="rewrite">Có Rewrite (viết lại)</option>
                      <option value="keep_source">Giữ nguồn (không rewrite)</option>
                    </select>
                    <select
                      value={bulkTone}
                      onChange={(e) => setBulkTone(e.target.value)}
                      className="max-w-[260px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      {REWRITE_TONES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Search & Filter */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Tìm bài viết, ID, slug..."
                        className="w-48 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                      {(
                        [
                          ['all', 'Tất cả'],
                          ['draft', 'Nháp'],
                          ['approved', 'Đã duyệt'],
                          ['published', 'Đã đăng'],
                          ['error', 'Lỗi']
                        ] as Array<[StatusFilter, string]>
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          onClick={() => setStatusFilter(k)}
                          className={`rounded-md px-2.5 py-1 transition ${
                            statusFilter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 4-Step Guided Editorial & Live Publishing Workflow Bar */}
                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-[11px] lg:grid-cols-4">
                  <div className="flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 shadow-2xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">1</span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">Nhập / Viết bài</div>
                      <div className="truncate text-[10px] text-slate-500">Dán URL hoặc Viết thủ công</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 shadow-2xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">2</span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">AI &amp; Biên tập SEO</div>
                      <div className="truncate text-[10px] text-slate-500">Tích chọn bài → Chạy AI trọn gói</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 shadow-2xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">3</span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">Duyệt bài (Approved)</div>
                      <div className="truncate text-[10px] text-slate-500">Kiểm tra &amp; chuyển trạng thái Duyệt</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 shadow-2xs">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white">4</span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800">Xuất bản Web Live</div>
                      <div className="truncate text-[10px] text-slate-500">
                        {activeSite.has_local_static ? 'Tự đồng bộ Local + Bunny + Xóa Cache' : 'Ưu tiên Bunny Cloud + Xóa Cache'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                    Đã chọn: <span className="text-indigo-600">{selectedIds.size}</span>
                  </span>

                  <button
                    disabled={Boolean(busyState)}
                    onClick={() =>
                      runBulk('Chạy AI trọn gói', async (id, idx, total) => {
                        const basePct = (idx / total) * 100;
                        setBusyState({ text: `[${id}] 1/4 Extract Source...`, progress: Math.round(basePct + 5) });
                        await api.extractArticle(activeSiteId, id);
                        setBusyState({ text: `[${id}] 2/4 Generate Article...`, progress: Math.round(basePct + 35) });
                        await api.generateArticle(activeSiteId, id, {
                          rewriteMode: bulkRewriteMode,
                          tone: bulkTone,
                          isReRewrite: false
                        });
                        setBusyState({ text: `[${id}] 3/4 Generate SEO...`, progress: Math.round(basePct + 70) });
                        await api.generateSeo(activeSiteId, id);
                        setBusyState({ text: `[${id}] 4/4 Validate...`, progress: Math.round(basePct + 90) });
                        await api.validateArticle(activeSiteId, id);
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Chạy AI trọn gói (Extract → Viết → SEO → Validate)
                  </button>

                  <button
                    disabled={Boolean(busyState)}
                    onClick={() =>
                      runBulk('Rewrite lại', async (id) => {
                        setBusyState({ text: `[${id}] Đang Rewrite lại (${bulkTone})...`, progress: 45 });
                        await api.generateArticle(activeSiteId, id, {
                          rewriteMode: 'rewrite',
                          tone: bulkTone,
                          isReRewrite: true
                        });
                        setBusyState({ text: `[${id}] Cập nhật SEO & Validate...`, progress: 85 });
                        await api.generateSeo(activeSiteId, id);
                        await api.validateArticle(activeSiteId, id);
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Rewrite lại
                  </button>

                  {isAdmin ? (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={() =>
                        runBulk('Duyệt bài', async (id) => {
                          await api.updateArticle(activeSiteId, id, { editorial_status: 'approved' });
                        })
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt (Approved)
                    </button>
                  ) : (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={() =>
                        runBulk('Gửi duyệt', async (id) => {
                          await api.updateArticle(activeSiteId, id, { editorial_status: 'in_review' });
                        })
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Gửi duyệt (In Review)
                    </button>
                  )}

                  {isAdmin && activeSite.static_folder_path && (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={() => void handleBuildLocalAndPreview()}
                      title={`Xuất toàn bộ bài Approved/Published + Grid trang chủ + Trang Tin tức + ảnh /media/ vào Local Static (${activeSite.static_folder_path}) và tự mở Live Server (127.0.0.1:4173) kiểm tra trước khi đẩy lên Bunny`}
                      className="flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 font-semibold text-sky-800 transition hover:bg-sky-100 disabled:opacity-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Build Local &amp; Xem thử
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      disabled={Boolean(busyState)}
                      onClick={handlePublishBatch}
                      title="Chỉ đẩy các bài đã tích chọn (+ ảnh /media/ + cập nhật Grid trang chủ, Trang Tin tức & sitemap.xml) lên Bunny và tự Purge Cache"
                      className="ml-auto flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Rocket className="h-3.5 w-3.5" /> Xuất bản / Cập nhật Web Live
                    </button>
                  )}
                </div>
              </div>

              {/* Production Articles Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-[11px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur-xs">
                    <tr>
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          checked={filteredArticles.length > 0 && selectedIds.size === filteredArticles.length}
                          onChange={(e) =>
                            setSelectedIds(e.target.checked ? new Set(filteredArticles.map((a) => a.article_id)) : new Set())
                          }
                        />
                      </th>
                      <th className="px-3 py-3">Bài viết</th>
                      <th className="px-3 py-3">Chuyên mục</th>
                      <th className="px-3 py-3">AI / Xử lý</th>
                      <th className="px-3 py-3">Biên tập</th>
                      <th className="px-3 py-3">Validate</th>
                      <th className="px-3 py-3">Xuất bản</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredArticles.map((a) => {
                      const isSelected = selectedIds.has(a.article_id);
                      return (
                        <tr
                          key={a.article_id}
                          className={`transition ${isSelected ? 'bg-indigo-50/40' : 'hover:bg-slate-50/80'}`}
                        >
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                              checked={isSelected}
                              onChange={(e) => {
                                const next = new Set(selectedIds);
                                if (e.target.checked) next.add(a.article_id);
                                else next.delete(a.article_id);
                                setSelectedIds(next);
                              }}
                            />
                          </td>
                          <td className="max-w-lg px-3 py-3">
                            <div className="flex items-center gap-3">
                              {(a.featured_image_path || a.original_image_url) ? (
                                <img
                                  src={
                                    (a.featured_image_path || a.original_image_url).startsWith('/')
                                      ? `/api/templates/${encodeURIComponent(a.website_id)}/static/${(a.featured_image_path || a.original_image_url).replace(/^\/+/, '')}`
                                      : a.featured_image_path || a.original_image_url
                                  }
                                  alt=""
                                  className="h-11 w-16 shrink-0 rounded-lg border border-slate-200 object-cover"
                                />
                              ) : (
                                <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-300">
                                  <FileText className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-[11px] font-bold text-slate-500">{a.article_id}</span>
                                  {a.rewrite_count > 0 && (
                                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                      RW×{a.rewrite_count}
                                    </span>
                                  )}
                                  {a.scheduled_at && a.publish_status !== 'PUBLISHED' && (
                                    <span
                                      title={`Tự động xuất bản lúc ${new Date(a.scheduled_at).toLocaleString('vi-VN')}`}
                                      className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200"
                                    >
                                      <Clock className="h-3 w-3" />
                                      {new Date(a.scheduled_at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                  )}
                                </div>
                                <button
                                  onClick={() => setEditingArticle(a)}
                                  className="mt-0.5 line-clamp-1 text-left text-[13px] font-semibold text-slate-900 hover:text-indigo-600"
                                >
                                  {a.title || '(Chưa có tiêu đề — bấm để xem)'}
                                </button>
                                <div className="truncate text-[11px] text-slate-400">{a.source_name || a.source_url}</div>
                                {activeSite.static_folder_path && a.slug && (a.editorial_status === 'approved' || a.editorial_status === 'published') && (
                                  <button
                                    onClick={() => void handleOpenArticleLocal(a)}
                                    title="Mở link bài viết này trực tiếp trên Local Live Server"
                                    className="mt-1 inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-700 hover:bg-sky-100"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5" /> Local: {computeArticleRelPath(a)}
                                  </button>
                                )}
                                {(a.error_message || a.last_publish_error) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      notify(
                                        'error',
                                        `[${a.article_id}] ${a.last_publish_error || a.error_message}`
                                      )
                                    }
                                    title="Nhấp để xem chi tiết lỗi & hướng dẫn khắc phục"
                                    className="mt-1 inline-flex max-w-full items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                                  >
                                    <AlertCircle className="h-3 w-3 shrink-0" />
                                    <span className="truncate">
                                      Lỗi: {(a.last_publish_error || a.error_message).slice(0, 70)} (bấm xem cách sửa)
                                    </span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-slate-600">{a.category || '—'}</td>
                          <td className="px-3 py-3">
                            <StatusPill text={a.processing_status} />
                          </td>
                          <td className="px-3 py-3">
                            <StatusPill text={a.editorial_status} />
                          </td>
                          <td className="px-3 py-3">
                            <StatusPill text={a.validation_status || '—'} />
                          </td>
                          <td className="px-3 py-3">
                            {(() => {
                              const effStatus =
                                a.publish_status ||
                                (a.editorial_status === 'published' || a.published_url ? 'PUBLISHED' : '—');
                              const liveOrigin = (activeSite.bunny_live_url || activeSite.domain || '').replace(/\/+$/, '');
                              const liveUrl =
                                a.published_url ||
                                (effStatus === 'PUBLISHED' && liveOrigin && a.slug
                                  ? `${liveOrigin}${computeArticleRelPath(a)}`
                                  : '');
                              return (
                                <div className="flex items-center gap-1.5">
                                  <StatusPill text={effStatus} />
                                  {liveUrl && (
                                    <a
                                      href={liveUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      title={`Mở bài đang live: ${liveUrl}`}
                                      className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => setEditingArticle(a)}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
                              >
                                Biên tập
                              </button>
                              <button
                                onClick={() => {
                                  setConfirmDlg({
                                    title: `Xóa bài viết ${a.article_id}?`,
                                    description: `Bạn có chắc muốn xóa bài "${a.title || a.article_id}" khỏi dự án ${activeSiteId}? Thao tác này sẽ đồng bộ xóa lên Cloud D1.`,
                                    confirmLabel: 'Xóa bài viết',
                                    tone: 'danger',
                                    onConfirm: async () => {
                                      await api.deleteArticle(activeSiteId, a.article_id);
                                      await loadArticles(activeSiteId);
                                      await loadWebsites();
                                    }
                                  });
                                }}
                                aria-label={`Xóa bài ${a.article_id}`}
                                title="Xóa bài"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredArticles.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-12 text-center">
                          <FileText className="mx-auto h-8 w-8 text-slate-300" />
                          <p className="mt-2 text-sm font-medium text-slate-500">Không có bài viết nào phù hợp</p>
                          <p className="text-xs text-slate-400">Dán URL nguồn ở ô phía trên hoặc đổi bộ lọc tìm kiếm.</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'websites' && (
            <WebsitesView
              websites={websites}
              onChanged={() => void loadWebsites()}
              onOpenWebsite={(id) => {
                setActiveSiteId(id);
                setView('project');
              }}
            />
          )}

          {view === 'staticpress' && (
            <div className="mx-auto max-w-6xl p-8">
              <StaticPressView
                websites={websites}
                onNotify={notify}
                onRefreshWebsites={loadWebsites}
                onGoToTemplates={() => setView('templates')}
                onGoToMigration={() => setView('migration')}
              />
            </div>
          )}

          {view === 'templates' && (
            <TemplateStudioView
              websites={websites}
              initialWebsiteId={activeSiteId}
              onWebsitesChanged={() => void loadWebsites()}
              remoteChangeVersion={d1Sync?.remoteChangeVersion || 0}
            />
          )}

          {view === 'migration' && <MigrationView websites={websites} onDone={() => void loadWebsites()} />}

          {view === 'batches' && (
            <div className="mx-auto max-w-6xl space-y-5 p-8">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">Publish Queue &amp; Batches</h1>
                  <p className="text-xs text-slate-500">Theo dõi trạng thái xuất bản hàng loạt và retry các job lỗi.</p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      setBusyState({ text: 'Đang retry các job lỗi...' });
                      try {
                        const r = await api.retryFailed();
                        await loadBatches();
                        notify('success', `Retry xong: ${r.result.succeeded} thành công, ${r.result.failed} lỗi.`);
                      } finally {
                        setBusyState(null);
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry Failed
                  </button>
                  <button
                    onClick={() => void loadBatches()}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50"
                  >
                    Làm mới
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Batch ID</th>
                      <th className="px-3 py-3">Tổng</th>
                      <th className="px-3 py-3">Thành công</th>
                      <th className="px-3 py-3">Lỗi</th>
                      <th className="px-3 py-3">Trạng thái</th>
                      <th className="px-3 py-3">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.map((b) => (
                      <tr key={b.batch_id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{b.batch_id}</td>
                        <td className="px-3 py-2.5 font-semibold">{b.total_articles}</td>
                        <td className="px-3 py-2.5 font-bold text-emerald-600">{b.success_count}</td>
                        <td className="px-3 py-2.5 font-bold text-rose-600">{b.failed_count}</td>
                        <td className="px-3 py-2.5"><StatusPill text={b.batch_status} /></td>
                        <td className="px-3 py-2.5 text-slate-500">{b.created_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Job ID</th>
                      <th className="px-3 py-3">Article</th>
                      <th className="px-3 py-3">Website</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Attempts</th>
                      <th className="px-3 py-3">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {queue.map((q) => (
                      <tr key={q.job_id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-slate-700">{q.job_id}</td>
                        <td className="px-3 py-2.5 font-mono font-semibold">{q.article_id}</td>
                        <td className="px-3 py-2.5">{q.website_id}</td>
                        <td className="px-3 py-2.5"><StatusPill text={q.status} /></td>
                        <td className="px-3 py-2.5">{q.attempts}</td>
                        <td className="max-w-sm truncate px-3 py-2.5 text-rose-600">{q.error_message || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'logs' && (
            <div className="mx-auto max-w-6xl space-y-4 p-8">
              <div>
                <h1 className="text-xl font-bold text-slate-900">Lịch sử Publish</h1>
                <p className="text-xs text-slate-500">Nhật ký toàn bộ thao tác xuất bản bài viết và Finalize website.</p>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Thời gian</th>
                      <th className="px-3 py-3">Article</th>
                      <th className="px-3 py-3">Website</th>
                      <th className="px-3 py-3">Action</th>
                      <th className="px-3 py-3">Kết quả</th>
                      <th className="px-3 py-3">URL / Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-500">{l.timestamp}</td>
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-800">{l.article_id}</td>
                        <td className="px-3 py-2.5">{l.website_id}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">{l.action}</td>
                        <td className="px-3 py-2.5"><StatusPill text={l.deployment_result} /></td>
                        <td className="max-w-md truncate px-3 py-2.5">
                          {l.error_details ? (
                            <span className="text-rose-600">{l.error_details}</span>
                          ) : l.article_url ? (
                            <a href={l.article_url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                              {l.article_url}
                            </a>
                          ) : (
                            l.published_files
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'settings' && <SettingsView />}
        </div>
      </main>

      {/* Floating Smart Toast (with visual error/warning diagnosis & fix guidance) */}
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 w-full max-w-md shadow-2xl">
          <SmartAlert
            message={toast.text}
            severity={toast.type === 'error' ? 'error' : toast.type === 'success' ? 'success' : undefined}
            compact
            onDismiss={() => setToast(null)}
            onAction={(target) => {
              setView(target);
              setToast(null);
            }}
          />
        </div>
      )}

      <OnboardingWizard
        open={showOnboarding}
        onClose={() => setShowOnboarding(false)}
        onJoined={async () => {
          await loadWebsites();
          const st = await api.getD1SyncStatus();
          setD1Sync(st.status);
          lastRemoteVersionRef.current = st.status.remoteChangeVersion;
        }}
        onGoToSettings={() => setView('settings')}
        onGoToWebsites={() => setView('websites')}
        onGoToStaticPress={() => setView('staticpress')}
      />

      <ConfirmDialog dialog={confirmDlg} onClose={() => setConfirmDlg(null)} />

      {editingArticle && (
        <ArticleModal
          article={editingArticle}
          onClose={() => setEditingArticle(null)}
          onUpdated={(updated) => {
            setEditingArticle(updated);
            setArticles((prev) =>
              prev.some((a) => a.article_id === updated.article_id)
                ? prev.map((a) => (a.article_id === updated.article_id ? updated : a))
                : [updated, ...prev]
            );
            void loadWebsites();
          }}
        />
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  accent,
  sub,
  icon,
  variant = 'peach',
  onClick
}: {
  label: string;
  value: number;
  accent: string;
  sub: string;
  icon?: React.ReactNode;
  variant?: 'peach' | 'sky' | 'mint' | 'rose' | 'lilac';
  onClick?: () => void;
}) {
  const variantClass = `clay-card-${variant}`;
  return (
    <div
      onClick={onClick}
      className={`${variantClass} p-5 ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-extrabold uppercase tracking-wide text-[#5C3D2E]">{label}</div>
        {icon && (
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-white/90 bg-white/90 shadow-sm dark:border-white/10 dark:bg-white/10">
            {icon}
          </div>
        )}
      </div>
      <div className={`font-display mt-3 text-4xl font-extrabold tracking-tight tabular-nums ${accent}`}>{value}</div>
      <div className="mt-1.5 inline-block rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-bold text-[#5C3D2E] dark:bg-black/20">
        {sub}
      </div>
    </div>
  );
}

function BrandMonochromeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="8" stroke="currentColor" strokeWidth="2" />
      <path d="M8 15.8L23.5 8.5L18.2 23.5L14.8 17.8L8 15.8Z" fill="currentColor" />
      <path d="M14.8 17.8L23.5 8.5L16.5 19.2L14.8 17.8Z" fill="currentColor" fillOpacity="0.45" />
    </svg>
  );
}

function NavBtn({
  active,
  collapsed,
  onClick,
  icon,
  label
}: {
  active: boolean;
  collapsed?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      title={collapsed ? label : undefined}
      className={`flex w-full items-center rounded-2xl py-2.5 transition ${
        collapsed ? 'justify-center px-2' : 'gap-2.5 px-3.5'
      } ${
        active
          ? 'clay-nav-active font-extrabold'
          : 'border-2 border-transparent font-bold text-[#5C3D2E] hover:border-orange-200 hover:bg-white/90 hover:text-[#2D1B12] dark:text-[#E7D5C7] dark:hover:bg-[#312622] dark:hover:text-white'
      }`}
    >
      {icon}
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}

function StatusPill({ text }: { text: string }) {
  const up = text.toUpperCase();
  let cls = 'bg-slate-100 text-slate-600';
  let dot = 'bg-slate-400';
  if (['PUBLISHED', 'PASS', 'COMPLETED', 'FINALIZED', 'GENERATED'].includes(up)) {
    cls = 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80';
    dot = 'bg-emerald-500';
  } else if (['APPROVED'].includes(up)) {
    cls = 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80';
    dot = 'bg-blue-500';
  } else if (['ERROR', 'FAILED', 'FINALIZE_FAILED'].includes(up)) {
    cls = 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80';
    dot = 'bg-rose-500';
  } else if (['WARNING', 'QUEUED', 'SENDING', 'PROCESSING', 'IN_REVIEW', 'EXTRACTING'].includes(up)) {
    cls = 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80';
    dot = 'bg-amber-500';
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${cls}`}>
      {text !== '—' && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
      {text}
    </span>
  );
}
