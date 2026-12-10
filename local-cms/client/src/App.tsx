import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FolderKanban,
  Globe,
  Hammer,
  LayoutDashboard,
  ListChecks,
  Plus,
  RefreshCw,
  Rocket,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Trash2
} from 'lucide-react';
import type { ArticleRecord, PublishBatchRecord, PublishLogRecord, PublishQueueRecord } from '../../server/types.js';
import { REWRITE_TONES } from '../../server/types.js';
import { api, type WebsiteWithStats } from './api.js';
import { ArticleModal } from './components/ArticleModal.js';
import { SettingsView } from './components/SettingsView.js';
import { WebsitesView } from './components/WebsitesView.js';

type NavView = 'dashboard' | 'project' | 'websites' | 'batches' | 'logs' | 'settings';

export function App() {
  const [view, setView] = useState<NavView>('dashboard');
  const [websites, setWebsites] = useState<WebsiteWithStats[]>([]);
  const [activeSiteId, setActiveSiteId] = useState<string>('');
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingArticle, setEditingArticle] = useState<ArticleRecord | null>(null);
  const [bulkUrls, setBulkUrls] = useState('');
  const [bulkRewriteMode, setBulkRewriteMode] = useState<'rewrite' | 'keep_source'>('rewrite');
  const [bulkTone, setBulkTone] = useState<string>(REWRITE_TONES[0]);
  const [batches, setBatches] = useState<PublishBatchRecord[]>([]);
  const [queue, setQueue] = useState<PublishQueueRecord[]>([]);
  const [logs, setLogs] = useState<PublishLogRecord[]>([]);
  const [busyText, setBusyText] = useState('');
  const [toast, setToast] = useState('');

  const loadWebsites = useCallback(async () => {
    const res = await api.listWebsites();
    setWebsites(res.websites);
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
  }, [loadWebsites]);

  useEffect(() => {
    if (view === 'project' && activeSiteId) void loadArticles(activeSiteId);
    if (view === 'batches') void loadBatches();
    if (view === 'logs') void loadLogs();
  }, [view, activeSiteId, loadArticles, loadBatches, loadLogs]);

  function openProject(siteId: string) {
    setActiveSiteId(siteId);
    setSelectedIds(new Set());
    setView('project');
  }

  function showToast(msg: string) {
    setToast(msg);
  }

  async function handleImportUrls() {
    if (!activeSiteId || !bulkUrls.trim()) return;
    const urls = bulkUrls
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    setBusyText(`Đang nhập ${urls.length} URL...`);
    try {
      const res = await api.importUrls(activeSiteId, urls);
      setBulkUrls('');
      await loadArticles(activeSiteId);
      await loadWebsites();
      showToast(`Đã nhập ${res.created.length} bài viết: ${res.created.join(', ')}`);
    } catch (err) {
      showToast(`Lỗi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyText('');
    }
  }

  async function runBulk(label: string, fn: (articleId: string) => Promise<void>) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      showToast('Hãy tích chọn ít nhất 1 bài viết trước.');
      return;
    }
    let ok = 0;
    let fail = 0;
    for (let i = 0; i < ids.length; i++) {
      setBusyText(`${label} (${i + 1}/${ids.length}): ${ids[i]}...`);
      try {
        await fn(ids[i]);
        ok++;
      } catch {
        fail++;
      }
    }
    await loadArticles(activeSiteId);
    await loadWebsites();
    setBusyText('');
    showToast(`${label} hoàn tất: ${ok} thành công, ${fail} lỗi.`);
  }

  async function handlePublishBatch() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      showToast('Hãy tích chọn các bài đã approved cần xuất bản.');
      return;
    }
    if (!confirm(`Xuất bản ${ids.length} bài viết đã chọn lên "${activeSiteId}"?`)) return;
    setBusyText(`Đang xuất bản Batch (${ids.length} bài) lên ${activeSiteId}...`);
    try {
      const res = await api.publishBatch(activeSiteId, ids);
      await loadArticles(activeSiteId);
      await loadWebsites();
      showToast(
        `Batch ${res.created.batchId}: ${res.run.succeeded} thành công, ${res.run.failed} lỗi` +
          (res.run.finalizedWebsites.length ? ` | Đã Finalize: ${res.run.finalizedWebsites.join(', ')}` : '') +
          (res.created.skipped.length ? ` | Bỏ qua: ${res.created.skipped.length}` : '')
      );
    } catch (err) {
      showToast(`Lỗi Publish Batch: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyText('');
    }
  }

  async function handleRebuild() {
    if (!activeSiteId) return;
    if (!confirm(`Rebuild toàn bộ index, category, sitemap.xml và robots.txt cho "${activeSiteId}"?`)) return;
    setBusyText(`Đang Rebuild website ${activeSiteId}...`);
    try {
      const res = await api.rebuildWebsite(activeSiteId);
      showToast(`Rebuild thành công! ${res.rebuild.published_articles_count} bài, ${res.rebuild.uploaded_files.length} files cập nhật.`);
    } catch (err) {
      showToast(`Lỗi Rebuild: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyText('');
    }
  }

  const activeSite = websites.find((w) => w.website_id === activeSiteId);

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col bg-slate-950 text-slate-200">
        <div className="border-b border-slate-800 px-5 py-4">
          <div className="text-base font-bold tracking-tight text-white">📰 PostCMS Local</div>
          <div className="text-[11px] text-slate-400">SQLite + AI Newsroom + Worker</div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3 text-xs font-medium">
          <NavBtn active={view === 'dashboard'} onClick={() => setView('dashboard')} icon={<LayoutDashboard className="h-4 w-4" />} label="Dashboard" />
          <NavBtn active={view === 'websites'} onClick={() => setView('websites')} icon={<Globe className="h-4 w-4" />} label="Quản lý Websites" />
          <NavBtn active={view === 'batches'} onClick={() => setView('batches')} icon={<ListChecks className="h-4 w-4" />} label="Publish Queue & Batches" />
          <NavBtn active={view === 'logs'} onClick={() => setView('logs')} icon={<ScrollText className="h-4 w-4" />} label="Publish Logs" />
          <NavBtn active={view === 'settings'} onClick={() => setView('settings')} icon={<Settings className="h-4 w-4" />} label="Settings & Keys" />

          <div className="px-2 pt-4 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Dự án (Websites)</div>
          {websites.map((w) => (
            <button
              key={w.website_id}
              onClick={() => openProject(w.website_id)}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                view === 'project' && activeSiteId === w.website_id ? 'bg-blue-600 text-white' : 'hover:bg-slate-800/80'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{w.website_name || w.website_id}</span>
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px]">{w.stats.total}</span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {(busyText || toast) && (
          <div className={`flex items-center justify-between border-b px-6 py-2 text-xs font-medium ${toast.startsWith('Lỗi') ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-800'}`}>
            <span>{busyText || toast}</span>
            {!busyText && (
              <button onClick={() => setToast('')} className="text-slate-500 hover:text-slate-800">
                Đóng
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {view === 'dashboard' && (
            <div className="space-y-6 p-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">Project Dashboard</h1>
                <p className="text-xs text-slate-500">Chọn một dự án bên dưới để quản lý bài viết, AI Rewrite, SEO và xuất bản hàng loạt.</p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {websites.map((w) => (
                  <div
                    key={w.website_id}
                    onClick={() => openProject(w.website_id)}
                    className="cursor-pointer rounded-xl border bg-white p-5 shadow-sm transition hover:border-blue-500 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-blue-700">{w.website_id}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase">
                        {w.framework} · {w.storage_type}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-slate-900">{w.website_name}</h3>
                    <p className="truncate text-xs text-slate-500">{w.domain}</p>
                    <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-center text-xs">
                      <div>
                        <div className="text-lg font-bold text-slate-900">{w.stats.total}</div>
                        <div className="text-[11px] text-slate-500">Tổng bài</div>
                      </div>
                      <div>
                        <div className="text-lg font-bold text-emerald-600">{w.stats.published}</div>
                        <div className="text-[11px] text-slate-500">Đã xuất bản</div>
                      </div>
                      <div>
                        <div className="text-lg font-bold text-red-600">{w.stats.errors}</div>
                        <div className="text-[11px] text-slate-500">Lỗi</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {view === 'project' && activeSite && (
            <div className="space-y-4 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">{activeSite.website_name}</h1>
                  <p className="text-xs text-slate-500">
                    {activeSite.website_id} · {activeSite.framework}/{activeSite.storage_type} · {activeSite.domain}
                  </p>
                </div>
                {activeSite.framework === 'static' && activeSite.storage_type === 'bunny' && (
                  <button
                    disabled={Boolean(busyText)}
                    onClick={handleRebuild}
                    className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Hammer className="h-3.5 w-3.5" /> Rebuild Website
                  </button>
                )}
              </div>

              {/* Bulk URL Import */}
              <div className="flex gap-2 rounded-xl border bg-white p-3 shadow-sm">
                <textarea
                  rows={2}
                  value={bulkUrls}
                  onChange={(e) => setBulkUrls(e.target.value)}
                  placeholder="Dán 1 hoặc nhiều URL bài báo nguồn (mỗi dòng 1 link) để tạo ART-0001, ART-0002..."
                  className="flex-1 resize-none rounded border px-3 py-1.5 text-xs"
                />
                <button
                  disabled={Boolean(busyText) || !bulkUrls.trim()}
                  onClick={handleImportUrls}
                  className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" /> Nhập URL
                </button>
              </div>

              {/* Bulk Actions Bar: Rewrite Mode + Tone + 1-Click Pipeline + Re-Rewrite + Approve + Publish */}
              <div className="space-y-2.5 rounded-xl border bg-white px-4 py-3 text-xs shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-600">Chế độ:</span>
                  <select
                    value={bulkRewriteMode}
                    onChange={(e) => setBulkRewriteMode(e.target.value as 'rewrite' | 'keep_source')}
                    className="rounded border bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
                  >
                    <option value="rewrite">Có Rewrite (viết lại)</option>
                    <option value="keep_source">Không Rewrite (giữ nguồn)</option>
                  </select>

                  <span className="ml-1 font-semibold text-slate-600">Văn phong:</span>
                  <select
                    value={bulkTone}
                    onChange={(e) => setBulkTone(e.target.value)}
                    className="max-w-xs rounded border bg-slate-50 px-2.5 py-1.5 text-xs font-medium"
                  >
                    {REWRITE_TONES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t pt-2.5">
                  <span className="font-semibold text-slate-600">Đã chọn: {selectedIds.size}</span>

                  <button
                    disabled={Boolean(busyText)}
                    onClick={() =>
                      runBulk('Chạy AI trọn gói', async (id) => {
                        setBusyText(`[${id}] 1/4 Extract Source...`);
                        await api.extractArticle(activeSiteId, id);
                        setBusyText(`[${id}] 2/4 Generate Article (${bulkRewriteMode})...`);
                        await api.generateArticle(activeSiteId, id, {
                          rewriteMode: bulkRewriteMode,
                          tone: bulkTone,
                          isReRewrite: false
                        });
                        setBusyText(`[${id}] 3/4 Generate SEO...`);
                        await api.generateSeo(activeSiteId, id);
                        setBusyText(`[${id}] 4/4 Validate...`);
                        await api.validateArticle(activeSiteId, id);
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Chạy AI trọn gói (Extract → Viết → SEO → Validate)
                  </button>

                  <button
                    disabled={Boolean(busyText)}
                    onClick={() =>
                      runBulk('Rewrite lại', async (id) => {
                        setBusyText(`[${id}] Đang Rewrite lại (${bulkTone})...`);
                        await api.generateArticle(activeSiteId, id, {
                          rewriteMode: 'rewrite',
                          tone: bulkTone,
                          isReRewrite: true
                        });
                        setBusyText(`[${id}] Cập nhật SEO & Validate...`);
                        await api.generateSeo(activeSiteId, id);
                        await api.validateArticle(activeSiteId, id);
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Rewrite lại
                  </button>

                  <button
                    disabled={Boolean(busyText)}
                    onClick={() =>
                      runBulk('Duyệt bài', async (id) => {
                        await api.updateArticle(activeSiteId, id, { editorial_status: 'approved' });
                      })
                    }
                    className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Duyệt (Approved)
                  </button>

                  <button
                    disabled={Boolean(busyText)}
                    onClick={handlePublishBatch}
                    className="ml-auto flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    <Rocket className="h-3.5 w-3.5" /> Publish Batch
                  </button>
                </div>
              </div>

              {/* Articles Table */}
              <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={articles.length > 0 && selectedIds.size === articles.length}
                          onChange={(e) =>
                            setSelectedIds(e.target.checked ? new Set(articles.map((a) => a.article_id)) : new Set())
                          }
                        />
                      </th>
                      <th className="px-3 py-3">ID</th>
                      <th className="px-3 py-3">Tiêu đề / Nguồn</th>
                      <th className="px-3 py-3">Xử lý</th>
                      <th className="px-3 py-3">Biên tập</th>
                      <th className="px-3 py-3">Validate</th>
                      <th className="px-3 py-3">Xuất bản</th>
                      <th className="px-3 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {articles.map((a) => (
                      <tr key={a.article_id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(a.article_id)}
                            onChange={(e) => {
                              const next = new Set(selectedIds);
                              if (e.target.checked) next.add(a.article_id);
                              else next.delete(a.article_id);
                              setSelectedIds(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-800">{a.article_id}</td>
                        <td className="max-w-md px-3 py-2.5">
                          <button
                            onClick={() => setEditingArticle(a)}
                            className="line-clamp-1 text-left font-semibold text-blue-700 hover:underline"
                          >
                            {a.title || '(Chưa có tiêu đề — bấm để biên tập)'}
                          </button>
                          <div className="truncate text-[11px] text-slate-400">{a.source_url}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge text={a.processing_status} />
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge text={a.editorial_status} />
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge text={a.validation_status || '—'} />
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge text={a.publish_status || '—'} />
                          {a.published_url && (
                            <a
                              href={a.published_url}
                              target="_blank"
                              rel="noreferrer"
                              className="ml-1.5 inline-flex text-blue-600 hover:underline"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            onClick={() => setEditingArticle(a)}
                            className="mr-1.5 rounded bg-slate-100 px-2.5 py-1 font-semibold hover:bg-slate-200"
                          >
                            Mở
                          </button>
                          <button
                            onClick={async () => {
                              if (!confirm(`Xóa bài ${a.article_id}?`)) return;
                              await api.deleteArticle(activeSiteId, a.article_id);
                              await loadArticles(activeSiteId);
                              await loadWebsites();
                            }}
                            className="rounded bg-red-50 p-1 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {articles.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                          Chưa có bài viết nào. Dán URL nguồn ở ô phía trên để bắt đầu!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'websites' && <WebsitesView websites={websites} onChanged={() => void loadWebsites()} />}

          {view === 'batches' && (
            <div className="space-y-5 p-6">
              <div className="flex items-center justify-between">
                <h1 className="text-xl font-bold">Publish Queue &amp; Batches</h1>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      setBusyText('Đang retry các job lỗi...');
                      try {
                        const r = await api.retryFailed();
                        await loadBatches();
                        showToast(`Retry xong: ${r.result.succeeded} thành công, ${r.result.failed} lỗi.`);
                      } finally {
                        setBusyText('');
                      }
                    }}
                    className="flex items-center gap-1 rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry Failed
                  </button>
                  <button
                    onClick={() => void loadBatches()}
                    className="rounded border bg-white px-3 py-1.5 text-xs font-semibold"
                  >
                    Làm mới
                  </button>
                </div>
              </div>

              <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5">Batch ID</th>
                      <th className="px-3 py-2.5">Tổng</th>
                      <th className="px-3 py-2.5">Thành công</th>
                      <th className="px-3 py-2.5">Lỗi</th>
                      <th className="px-3 py-2.5">Trạng thái</th>
                      <th className="px-3 py-2.5">Tạo lúc</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {batches.map((b) => (
                      <tr key={b.batch_id}>
                        <td className="px-3 py-2 font-mono font-bold">{b.batch_id}</td>
                        <td className="px-3 py-2">{b.total_articles}</td>
                        <td className="px-3 py-2 font-bold text-emerald-600">{b.success_count}</td>
                        <td className="px-3 py-2 font-bold text-red-600">{b.failed_count}</td>
                        <td className="px-3 py-2"><Badge text={b.batch_status} /></td>
                        <td className="px-3 py-2 text-slate-500">{b.created_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800 text-white">
                    <tr>
                      <th className="px-3 py-2.5">Job ID</th>
                      <th className="px-3 py-2.5">Article</th>
                      <th className="px-3 py-2.5">Website</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Attempts</th>
                      <th className="px-3 py-2.5">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {queue.map((q) => (
                      <tr key={q.job_id}>
                        <td className="px-3 py-2 font-mono">{q.job_id}</td>
                        <td className="px-3 py-2 font-mono">{q.article_id}</td>
                        <td className="px-3 py-2">{q.website_id}</td>
                        <td className="px-3 py-2"><Badge text={q.status} /></td>
                        <td className="px-3 py-2">{q.attempts}</td>
                        <td className="max-w-sm truncate px-3 py-2 text-red-600">{q.error_message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'logs' && (
            <div className="space-y-4 p-6">
              <h1 className="text-xl font-bold">Publish Logs</h1>
              <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-white">
                    <tr>
                      <th className="px-3 py-2.5">Thời gian</th>
                      <th className="px-3 py-2.5">Article</th>
                      <th className="px-3 py-2.5">Website</th>
                      <th className="px-3 py-2.5">Action</th>
                      <th className="px-3 py-2.5">Kết quả</th>
                      <th className="px-3 py-2.5">Chi tiết / URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 text-slate-500">{l.timestamp}</td>
                        <td className="px-3 py-2 font-mono font-bold">{l.article_id}</td>
                        <td className="px-3 py-2">{l.website_id}</td>
                        <td className="px-3 py-2">{l.action}</td>
                        <td className="px-3 py-2"><Badge text={l.deployment_result} /></td>
                        <td className="max-w-md truncate px-3 py-2">
                          {l.error_details ? (
                            <span className="text-red-600">{l.error_details}</span>
                          ) : l.article_url ? (
                            <a href={l.article_url} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">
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

      {editingArticle && (
        <ArticleModal
          article={editingArticle}
          onClose={() => setEditingArticle(null)}
          onUpdated={(updated) => {
            setEditingArticle(updated);
            setArticles((prev) => prev.map((a) => (a.article_id === updated.article_id ? updated : a)));
            void loadWebsites();
          }}
        />
      )}
    </div>
  );
}

function NavBtn({
  active,
  onClick,
  icon,
  label
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 transition ${
        active ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-900'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function Badge({ text }: { text: string }) {
  const up = text.toUpperCase();
  let cls = 'bg-slate-100 text-slate-700';
  if (['PUBLISHED', 'PASS', 'COMPLETED', 'FINALIZED', 'GENERATED'].includes(up)) cls = 'bg-emerald-100 text-emerald-800';
  else if (['APPROVED'].includes(up)) cls = 'bg-blue-100 text-blue-800';
  else if (['ERROR', 'FAILED', 'FINALIZE_FAILED'].includes(up)) cls = 'bg-red-100 text-red-800';
  else if (['WARNING', 'QUEUED', 'SENDING', 'PROCESSING', 'IN_REVIEW'].includes(up)) cls = 'bg-amber-100 text-amber-800';
  return <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold uppercase ${cls}`}>{text}</span>;
}
