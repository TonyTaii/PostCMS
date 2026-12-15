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
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 transition-colors duration-200 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`flex shrink-0 flex-col border-r border-slate-200 bg-white text-slate-700 transition-all duration-200 dark:border-slate-800/80 dark:bg-[#0B1120] dark:text-slate-300 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`flex items-center border-b border-slate-200 py-3.5 dark:border-slate-800/80 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {sidebarCollapsed ? (
            <button
              onClick={toggleSidebar}
              aria-label="Mở rộng thanh điều hướng"
              title="Mở rộng thanh bên — PostCMS Studio"
              className="flex h-10 w-10 items-center justify-center rounded-xl transition hover:scale-105"
            >
              <img src="/brand/favicon.svg" alt="PostCMS" className="h-9 w-9 rounded-xl shadow-sm" />
            </button>
          ) : (
            <>
              <button
                onClick={() => setView('dashboard')}
                aria-label="Về trang Tổng quan PostCMS Studio"
                className="flex items-center text-left"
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
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        <nav aria-label="Điều hướng chính" className={`flex-1 space-y-1 overflow-y-auto py-4 text-[13px] font-medium ${sidebarCollapsed ? 'px-2' : 'px-3'}`}>
          {!sidebarCollapsed && (
            <div className="mb-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/70">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Vai trò</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  isAdmin ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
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
            <div className="flex items-center justify-between px-3 pt-6 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              <span>Dự án Websites ({websites.length})</span>
            </div>
          )}
          <div className={`space-y-0.5 ${sidebarCollapsed ? 'pt-4' : ''}`}>
            {websites.map((w) => {
              const isActive = view === 'project' && activeSiteId === w.website_id;
              return (
                <button
                  key={w.website_id}
                  onClick={() => openProject(w.website_id)}
                  title={`${w.website_name || w.website_id} (${w.stats.total} bài)`}
                  className={`group flex w-full items-center rounded-lg py-2 text-left transition ${
                    sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                  } ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        w.storage_type === 'bunny' ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-sky-500 dark:bg-sky-400'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate text-xs font-medium">{w.website_name || w.website_id}</span>}
                  </span>
                  {!sidebarCollapsed && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-500 group-hover:text-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200'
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
        <div className={`space-y-2 border-t border-slate-200 py-3 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400 ${sidebarCollapsed ? 'px-2' : 'px-4'}`}>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
            title={theme === 'dark' ? 'Chuyển sang Giao diện Sáng (Light Mode)' : 'Chuyển sang Giao diện Tối (Dark Mode)'}
            className={`flex w-full items-center rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800 ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            }`}
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
              )}
              {!sidebarCollapsed && <span>{theme === 'dark' ? 'Giao diện Tối' : 'Giao diện Sáng'}</span>}
            </span>
            {!sidebarCollapsed && (
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  theme === 'dark' ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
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
        {/* Commercial Frosted Top Header Bar */}
        <header className="pcms-topbar sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 px-6 dark:border-slate-800/80">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="font-semibold text-slate-400">PostCMS Studio</span>
            <span className="text-slate-300 dark:text-slate-600">/</span>
            <span className="truncate font-bold text-slate-900 dark:text-white">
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
              <span className="hidden rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 sm:inline-block">
                {activeSite.website_id}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleManualD1Sync()}
              disabled={!d1Sync?.configured || d1Sync?.syncing}
              title={
                d1Sync?.configured
                  ? `Cloudflare D1 Realtime Sync (${d1Sync.clientId}). Bấm để đồng bộ ngay.`
                  : 'Chưa nối Cloudflare D1'
              }
              className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700 shadow-2xs transition hover:border-indigo-300 disabled:opacity-70 sm:inline-flex"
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
              className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold md:inline-flex ${
                isAdmin ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80'
              }`}
            >
              {isAdmin ? <Crown className="h-3 w-3" /> : <PenLine className="h-3 w-3" />}
              {isAdmin ? 'Admin' : 'Editor'}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang Giao diện Sáng' : 'Chuyển sang Giao diện Tối'}
              title={theme === 'dark' ? 'Giao diện Sáng (Light Mode)' : 'Giao diện Tối (Dark Mode)'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-2xs transition hover:border-indigo-300 hover:text-indigo-600"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-indigo-600" />}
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
          {/* DASHBOARD */}
          {view === 'dashboard' && (
            <div className="mx-auto max-w-[1360px] space-y-6 p-6">
              {/* Commercial Hero Header Card */}
              <div className="pcms-hero-card relative overflow-hidden rounded-2xl border border-indigo-200/70 p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                      <Sparkles className="h-3 w-3" /> PostCMS Studio · AI Newsroom &amp; StaticPress
                    </div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                      Tổng quan hệ thống xuất bản
                    </h1>
                    <p className="max-w-2xl text-xs leading-relaxed text-slate-600">
                      Quản lý đồng bộ <strong>{totalKpis.sites}</strong> dự án website, biên tập AI chuẩn SEO, đồng bộ thời gian thực qua Cloudflare D1 và xuất bản tốc độ cao lên Bunny CDN.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {isAdmin && (
                      <button
                        onClick={() => setView('staticpress')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-indigo-300 hover:text-indigo-700"
                      >
                        <Zap className="h-3.5 w-3.5 text-indigo-600" /> Convert WP → Static
                      </button>
                    )}
                    <button
                      onClick={() => setView('websites')}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                    >
                      <Plus className="h-4 w-4" /> Quản lý Websites
                    </button>
                  </div>
                </div>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <KpiCard
                  label="Website Dự án"
                  value={totalKpis.sites}
                  accent="text-slate-900"
                  sub="Đang hoạt động"
                  icon={<Globe className="h-4.5 w-4.5 text-indigo-600" />}
                  iconBg="bg-indigo-50"
                />
                <KpiCard
                  label="Tổng bài viết"
                  value={totalKpis.total}
                  accent="text-indigo-600"
                  sub={`${totalKpis.approved} bài chờ xuất bản`}
                  icon={<FileText className="h-4.5 w-4.5 text-sky-600" />}
                  iconBg="bg-sky-50"
                />
                <KpiCard
                  label="Đã xuất bản Live"
                  value={totalKpis.published}
                  accent="text-emerald-600"
                  sub="Live trên Bunny CDN / GitHub"
                  icon={<CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />}
                  iconBg="bg-emerald-50"
                />
                <KpiCard
                  label="Bài lỗi / Cần sửa"
                  value={totalKpis.errors}
                  accent={totalKpis.errors > 0 ? 'text-rose-600' : 'text-slate-400'}
                  sub="Kiểm tra Validation"
                  icon={<AlertCircle className={`h-4.5 w-4.5 ${totalKpis.errors > 0 ? 'text-rose-600' : 'text-slate-400'}`} />}
                  iconBg={totalKpis.errors > 0 ? 'bg-rose-50' : 'bg-slate-100'}
                />
              </div>

              {/* Project Cards */}
              <div>
                <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Chọn dự án để làm việc</h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {websites.map((w) => {
                    const pct = w.stats.total > 0 ? Math.round((w.stats.published / w.stats.total) * 100) : 0;
                    return (
                      <div
                        key={w.website_id}
                        onClick={() => openProject(w.website_id)}
                        className="group cursor-pointer rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-md"
                      >
                        <div className="flex items-center justify-between">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            {w.website_id}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              w.storage_type === 'bunny'
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                : 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                            }`}
                          >
                            {w.framework} · {w.storage_type}
                          </span>
                        </div>
                        <h3 className="mt-3 text-base font-bold text-slate-900 group-hover:text-indigo-600">
                          {w.website_name}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-slate-500">{w.domain || 'Chưa cấu hình domain'}</p>

                        <div className="mt-4">
                          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                            <span>Tiến độ xuất bản</span>
                            <span className="font-semibold text-slate-700">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center">
                          <div>
                            <div className="text-base font-bold text-slate-900">{w.stats.total}</div>
                            <div className="text-[11px] text-slate-500">Tổng bài</div>
                          </div>
                          <div>
                            <div className="text-base font-bold text-emerald-600">{w.stats.published}</div>
                            <div className="text-[11px] text-slate-500">Published</div>
                          </div>
                          <div>
                            <div className="text-base font-bold text-rose-600">{w.stats.errors}</div>
                            <div className="text-[11px] text-slate-500">Lỗi</div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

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
  iconBg = 'bg-slate-100'
}: {
  label: string;
  value: number;
  accent: string;
  sub: string;
  icon?: React.ReactNode;
  iconBg?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition duration-150 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-500">{label}</div>
        {icon && <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${iconBg}`}>{icon}</div>}
      </div>
      <div className={`mt-2.5 text-3xl font-extrabold tracking-tight tabular-nums ${accent}`}>{value}</div>
      <div className="mt-1 text-xs text-slate-400">{sub}</div>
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
      className={`flex w-full items-center rounded-lg py-2 transition ${
        collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
      } ${
        active
          ? 'bg-indigo-50 font-semibold text-indigo-700 shadow-xs dark:bg-slate-800/90 dark:text-white'
          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-200'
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
