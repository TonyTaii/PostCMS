import type { CrawlTemplateRequest, CrawlTemplateResult } from '../../server/services/templateCrawler.js';
import type {
  ArticleRecord,
  ArticleVersionRecord,
  AuditLogRecord,
  MediaAssetRecord,
  PublicSettings,
  PublicUser,
  PublishBatchRecord,
  PublishLogRecord,
  PublishQueueRecord,
  UserRole,
  WebsiteRecord
} from '../../server/types.js';
import type {
  ExecuteMigrationRequest,
  ScanMigrationRequest,
  ScannedMigrationItem
} from '../../server/services/migration.js';
import type {
  SavedTemplateRecord,
  TemplateWorkflowAnalysis,
  WebsiteTemplateRecord
} from '../../server/services/templates.js';

export interface LiveBunnyTemplateInfo {
  activeTemplateId: string;
  activeTemplateName: string;
  templateMode: string;
  syncedAt: string;
  articleCount: number;
}

export interface WebsiteWithStats extends WebsiteRecord {
  origin_type?: 'manual' | 'wp_convert';
  active_template_id?: string;
  active_template_name?: string;
  static_folder_path?: string;
  has_local_static?: boolean;
  has_bunny_key?: boolean;
  bunny_cdn_url?: string;
  bunny_live_mode?: 'custom' | 'default' | 'unconfigured';
  bunny_live_url?: string;
  bunny_default_url?: string;
  bunny_custom_domain?: string;
  bunny_ssl_enabled?: boolean;
  bunny_force_ssl?: boolean;
  bunny_status_synced_at?: string;
  live_bunny_template?: LiveBunnyTemplateInfo | null;
  template_ready?: boolean;
  template_missing_count?: number;
  stats: { total: number; published: number; approved: number; errors: number };
}

const SESSION_STORAGE_KEY = 'postcms_session_token';

export function getStoredSessionToken(): string {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredSessionToken(token: string): void {
  try {
    if (token) localStorage.setItem(SESSION_STORAGE_KEY, token);
    else localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredSessionToken();
  const baseHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) baseHeaders['X-PostCMS-Session'] = token;
  const resp = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...baseHeaders,
      ...(init?.headers ? (init.headers as Record<string, string>) : {})
    }
  });
  const text = await resp.text();
  let data: ({ ok?: boolean; error?: string; code?: string } & T) | null = null;
  try {
    data = JSON.parse(text) as { ok?: boolean; error?: string; code?: string } & T;
  } catch {
    throw new Error(
      `HTTP ${resp.status}: ${text.slice(0, 120) || 'Phản hồi không phải JSON'} (nếu vừa cập nhật app, hãy khởi động lại server local-cms)`
    );
  }
  if (resp.status === 401 && data.code === 'AUTH_REQUIRED') {
    setStoredSessionToken('');
    window.dispatchEvent(new CustomEvent('postcms-auth-required'));
  }
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export const api = {
  getAuthStatus: () =>
    req<{ authEnabled: boolean; userCount: number; user: PublicUser | null }>('/api/auth/status'),
  bootstrapAdmin: async (payload: { email: string; displayName: string; password: string }) => {
    const res = await req<{ token: string; user: PublicUser }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.token) setStoredSessionToken(res.token);
    return res;
  },
  login: async (payload: { email: string; password: string }) => {
    const res = await req<{ token: string; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.token) setStoredSessionToken(res.token);
    return res;
  },
  logout: async () => {
    try {
      await req<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setStoredSessionToken('');
    }
  },
  listUsers: () => req<{ users: PublicUser[] }>('/api/users'),
  createUser: (payload: {
    email: string;
    displayName: string;
    password: string;
    role: UserRole;
    allowedWebsites?: string[];
  }) => req<{ user: PublicUser }>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (
    userId: string,
    payload: {
      displayName?: string;
      role?: UserRole;
      allowedWebsites?: string[];
      status?: 'active' | 'disabled';
      password?: string;
    }
  ) =>
    req<{ user: PublicUser }>(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    }),
  deleteUser: (userId: string) =>
    req<{ ok: boolean }>(`/api/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  listAuditLogs: (params?: { actorId?: string; websiteId?: string; action?: string; search?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.actorId) qs.set('actorId', params.actorId);
    if (params?.websiteId) qs.set('websiteId', params.websiteId);
    if (params?.action) qs.set('action', params.action);
    if (params?.search) qs.set('search', params.search);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ logs: AuditLogRecord[] }>(`/api/audit-logs${suffix}`);
  },

  getSettings: () => req<{ settings: PublicSettings }>('/api/settings'),
  checkAppUpdate: (refresh = false) =>
    req<{
      info: {
        currentVersion: string;
        currentCommit: string;
        mode: 'git' | 'packaged';
        platform: string;
        updateAvailable: boolean;
        latestVersion: string;
        latestCommit: string;
        commitsBehind: number;
        changelog: string[];
        releaseUrl: string;
        installerUrl: string;
        installerName: string;
        checkedAt: string;
        note?: string;
      };
      job: {
        state: 'idle' | 'checking' | 'updating' | 'ready_to_restart' | 'error';
        progress: number;
        step: string;
        error: string;
        downloadedInstallerPath?: string;
        updatedAt: number;
      };
    }>(`/api/app/update/check${refresh ? '?refresh=1' : ''}`),
  getAppUpdateStatus: () =>
    req<{
      job: {
        state: 'idle' | 'checking' | 'updating' | 'ready_to_restart' | 'error';
        progress: number;
        step: string;
        error: string;
        downloadedInstallerPath?: string;
        updatedAt: number;
      };
    }>('/api/app/update/status'),
  applyAppUpdate: () =>
    req<{
      job: {
        state: 'idle' | 'checking' | 'updating' | 'ready_to_restart' | 'error';
        progress: number;
        step: string;
        error: string;
        downloadedInstallerPath?: string;
        updatedAt: number;
      };
    }>('/api/app/update/apply', { method: 'POST' }),
  restartApp: () => req<{ mode: 'electron' | 'node'; message: string }>('/api/app/restart', { method: 'POST' }),
  saveSettings: (payload: Record<string, unknown>) =>
    req<{ settings: PublicSettings }>('/api/settings', { method: 'POST', body: JSON.stringify(payload) }),
  loadModels: (provider: string) => req<{ models: string[] }>(`/api/ai/models?provider=${encodeURIComponent(provider)}`),
  checkWorkerHealth: () => req<{ health: Record<string, unknown> }>('/api/worker/health'),

  listWebsites: () => req<{ websites: WebsiteWithStats[] }>('/api/websites'),
  syncAllBunnySites: () =>
    req<{
      results: Array<{
        websiteId: string;
        ok: boolean;
        activeLiveUrl?: string;
        usingCustomDomain?: boolean;
        hasSsl?: boolean;
        updatedArticlesCount?: number;
        error?: string;
      }>;
    }>('/api/websites/sync-bunny-all', { method: 'POST' }),
  syncWebsiteBunnyLive: (websiteId: string) =>
    req<{ checkedLiveSlugs: number; updatedArticlesCount: number }>(
      `/api/websites/${encodeURIComponent(websiteId)}/sync-bunny-live`,
      { method: 'POST' }
    ),
  saveWebsite: (site: WebsiteRecord & { bunny_storage_key?: string }) =>
    req<{ website: WebsiteRecord; workerSync?: { synced: boolean; hasKey?: boolean; warning?: string } }>('/api/websites', {
      method: 'POST',
      body: JSON.stringify(site)
    }),
  deleteWebsite: (websiteId: string, opts?: { deleteBunny?: boolean; deleteLocalStatic?: boolean }) =>
    req<{
      ok: boolean;
      cleanup?: {
        deletedPullZone: boolean;
        deletedStorageZone: boolean;
        deletedLocalStatic: boolean;
        localStaticPath: string;
        warnings: string[];
      };
    }>(`/api/websites/${encodeURIComponent(websiteId)}`, {
      method: 'DELETE',
      body: JSON.stringify(opts || {})
    }),
  rebuildWebsite: (websiteId: string) =>
    req<{ rebuild: { published_articles_count: number; uploaded_files: string[] } }>(
      `/api/websites/${encodeURIComponent(websiteId)}/rebuild`,
      { method: 'POST' }
    ),
  purgeWebsiteCache: (websiteId: string) =>
    req<{ purge: { pull_zone_id: string; purged: boolean; via: string } }>(
      `/api/websites/${encodeURIComponent(websiteId)}/purge-cache`,
      { method: 'POST' }
    ),
  provisionBunny: (
    websiteId: string,
    opts?: { zoneName?: string; region?: string; customHostname?: string }
  ) =>
    req<{
      provision: {
        websiteId: string;
        storageZone: string;
        storageRegion: string;
        createdStorage: boolean;
        pullZoneId: string;
        createdPullZone: boolean;
        cdnUrl: string;
        customHostnameAttached: string;
        customHostnameNote: string;
        workerSync: { synced: boolean; hasKey?: boolean; warning?: string };
      };
    }>(`/api/websites/${encodeURIComponent(websiteId)}/provision-bunny`, {
      method: 'POST',
      body: JSON.stringify(opts || {})
    }),

  listArticles: (websiteId: string, opts?: { trash?: boolean; slim?: boolean; page?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (opts?.trash) qs.set('trash', '1');
    if (opts?.slim) qs.set('slim', '1');
    if (opts?.page) qs.set('page', String(opts.page));
    if (opts?.limit) qs.set('limit', String(opts.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ articles: ArticleRecord[]; total?: number }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles${suffix}`
    );
  },
  getArticle: (websiteId: string, articleId: string) =>
    req<{ article: ArticleRecord }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}`
    ),
  bulkEditArticles: (
    websiteId: string,
    payload: {
      articleIds: string[];
      category?: string;
      author?: string;
      tags?: string;
      editorial_status?: ArticleRecord['editorial_status'];
    }
  ) =>
    req<{ updated: number }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/bulk-edit`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  restoreArticle: (websiteId: string, articleId: string) =>
    req<{ article: ArticleRecord }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/restore`,
      { method: 'POST' }
    ),
  listArticleVersions: (websiteId: string, articleId: string) =>
    req<{ versions: ArticleVersionRecord[] }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/versions`
    ),
  restoreArticleVersion: (websiteId: string, articleId: string, versionId: string) =>
    req<{ article: ArticleRecord }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST' }
    ),
  duplicateArticle: (websiteId: string, articleId: string, targetWebsiteId?: string) =>
    req<{ article: ArticleRecord }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/duplicate`,
      { method: 'POST', body: JSON.stringify({ targetWebsiteId }) }
    ),
  uploadMedia: (websiteId: string, payload: { dataUrl: string; filename?: string }) =>
    req<{ url: string; filename: string; assetId: string; mime: string; sizeBytes: number }>(
      `/api/websites/${encodeURIComponent(websiteId)}/media/upload`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  listMedia: (websiteId: string) =>
    req<{ assets: MediaAssetRecord[] }>(`/api/websites/${encodeURIComponent(websiteId)}/media`),
  importUrls: (websiteId: string, urls: string[]) =>
    req<{ created: string[] }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/import`, {
      method: 'POST',
      body: JSON.stringify({ urls })
    }),
  createManualArticle: (websiteId: string, fields?: Partial<ArticleRecord>) =>
    req<{ article: ArticleRecord }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/manual`, {
      method: 'POST',
      body: JSON.stringify(fields || {})
    }),
  rewriteDraft: (payload: {
    title?: string;
    extractedText?: string;
    blocks?: Array<Record<string, unknown>>;
    candidateImages?: Array<{ url: string; alt?: string; caption?: string }>;
    rewriteMode?: 'rewrite' | 'keep_source';
    tone?: string;
    isReRewrite?: boolean;
    sourceUrl?: string;
    category?: string;
    tags?: string;
  }) =>
    req<{
      draft: {
        title: string;
        slug: string;
        excerpt: string;
        category: string;
        tags: string;
        blocks: Array<Record<string, unknown>>;
        seo_title: string;
        meta_description: string;
        focus_keyphrase: string;
        keyphrase_synonyms: string;
        breadcrumb_title: string;
        schema_type: string;
        image_filename: string;
        image_alt: string;
        image_caption: string;
        original_image_url: string;
        candidate_images: Array<{ url: string; alt?: string; caption?: string; filename?: string }>;
      };
    }>('/api/ai/rewrite-draft', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateArticle: (websiteId: string, articleId: string, fields: Partial<ArticleRecord>) =>
    req<{ article: ArticleRecord }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(fields)
    }),
  deleteArticle: (websiteId: string, articleId: string, opts?: { permanent?: boolean; unpublish?: boolean }) => {
    const qs = new URLSearchParams();
    if (opts?.permanent) qs.set('permanent', '1');
    if (opts?.unpublish) qs.set('unpublish', '1');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<{ ok: boolean; unpublishResult?: { deletedFromBunny: boolean; cdnPurged: boolean; warning?: string } }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}${suffix}`,
      { method: 'DELETE' }
    );
  },
  extractArticle: (
    websiteId: string,
    articleId: string,
    opts?: { forceRefresh?: boolean; useAiVerify?: boolean }
  ) =>
    req<{ article: ArticleRecord; result: { title: string; textLength: number; imageCount: number; featuredImageUrl?: string } }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/extract`,
      { method: 'POST', body: JSON.stringify(opts || {}) }
    ),
  generateArticle: (
    websiteId: string,
    articleId: string,
    opts?: { rewriteMode?: 'rewrite' | 'keep_source'; tone?: string; isReRewrite?: boolean }
  ) =>
    req<{ article: ArticleRecord }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/generate`, {
      method: 'POST',
      body: JSON.stringify(opts || {})
    }),
  generateSeo: (websiteId: string, articleId: string) =>
    req<{ article: ArticleRecord }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/seo`, {
      method: 'POST'
    }),
  validateArticle: (websiteId: string, articleId: string) =>
    req<{ article: ArticleRecord; report: { canPublish: boolean; summary: { errors: number; warnings: number; suggestions: number } } }>(
      `/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/validate`,
      { method: 'POST' }
    ),
  getUniversalJson: (websiteId: string, articleId: string) =>
    req<{ json: unknown }>(`/api/websites/${encodeURIComponent(websiteId)}/articles/${encodeURIComponent(articleId)}/universal-json`),

  publishBatch: (websiteId: string, articleIds: string[]) =>
    req<{
      created: { batchId: string; queuedCount: number; skipped: string[] };
      run: {
        processed: number;
        succeeded: number;
        failed: number;
        finalizedWebsites: string[];
        localSyncedWebsites?: string[];
        cdnPurgedWebsites?: string[];
        finalizeWarnings?: string[];
      };
    }>('/api/publish/batch', {
      method: 'POST',
      body: JSON.stringify({ websiteId, articleIds, runImmediately: true })
    }),
  retryFailed: (batchId?: string) =>
    req<{ result: { requeued: number; succeeded: number; failed: number } }>('/api/publish/retry', {
      method: 'POST',
      body: JSON.stringify({ batchId })
    }),
  cancelPending: (batchId?: string) =>
    req<{ cancelled: number }>('/api/publish/cancel', { method: 'POST', body: JSON.stringify({ batchId }) }),
  getPublishLiveProgress: () =>
    req<{
      progress: {
        active: boolean;
        step: string;
        progress: number;
        detail: string;
        startedAt: number;
        updatedAt: number;
      };
    }>('/api/publish/live-progress'),
  listBatches: () => req<{ batches: PublishBatchRecord[]; queue: PublishQueueRecord[] }>('/api/publish/batches'),
  listLogs: () => req<{ logs: PublishLogRecord[] }>('/api/publish/logs'),

  getAiUsage: () =>
    req<{
      usage: {
        date: string;
        rpdUsed: number;
        tokensToday: number;
        rpmCurrent: number;
        tpmCurrent: number;
      };
    }>('/api/ai/usage'),

  scanMigration: (payload: ScanMigrationRequest) =>
    req<{ items: ScannedMigrationItem[]; warnings: string[]; aiUsage?: { rpdUsed: number; tokensToday: number; rpmCurrent: number; tpmCurrent: number } }>('/api/migration/scan', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  executeMigration: (payload: ExecuteMigrationRequest) =>
    req<{
      result: {
        migratedCount: number;
        articleIds: string[];
        adoptedCount: number;
        errors: string[];
      };
    }>('/api/migration/execute', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  getTemplate: (websiteId: string) =>
    req<{
      template: WebsiteTemplateRecord;
      workflow: TemplateWorkflowAnalysis;
      liveBunnyTemplate?: LiveBunnyTemplateInfo | null;
    }>(`/api/templates/${encodeURIComponent(websiteId)}`),
  previewTemplateDraft: async (
    websiteId: string,
    target: 'post' | 'home' | 'archive',
    draft?: Partial<WebsiteTemplateRecord>,
    source: 'auto' | 'bunny' | 'local' = 'bunny',
    article?: Partial<ArticleRecord>
  ): Promise<string> => {
    const resp = await fetch(`/api/templates/${encodeURIComponent(websiteId)}/preview-draft/${target}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, ...(draft ? { draft } : {}), ...(article ? { article } : {}) })
    });
    if (!resp.ok) throw new Error(`Preview draft failed (HTTP ${resp.status})`);
    return resp.text();
  },
  saveTemplate: (websiteId: string, payload: Partial<WebsiteTemplateRecord>) =>
    req<{ template: WebsiteTemplateRecord; workflow: TemplateWorkflowAnalysis }>(
      `/api/templates/${encodeURIComponent(websiteId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload)
      }
    ),
  extractTemplate: (
    websiteId: string,
    payload: {
      staticFolderPath?: string;
      samplePostRelPath?: string;
      useAi?: boolean;
      source?: 'local' | 'bunny';
    }
  ) =>
    req<{
      template: WebsiteTemplateRecord;
      report: string[];
      samplePostUsed: string;
      workflow: TemplateWorkflowAnalysis;
    }>(`/api/templates/${encodeURIComponent(websiteId)}/extract`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  buildLocalStatic: (websiteId: string) =>
    req<{
      build: {
        outDir: string;
        articleCount: number;
        writtenFiles: string[];
        downloadedImagesCount?: number;
        imageWarnings?: string[];
      };
    }>(`/api/templates/${encodeURIComponent(websiteId)}/build-local`, { method: 'POST' }),
  publishTemplateToBunny: (websiteId: string) =>
    req<{
      result: {
        websiteId: string;
        articleCount: number;
        uploadedCount: number;
        markedPublishedCount?: number;
        cdnPurged: boolean;
      };
    }>(`/api/templates/${encodeURIComponent(websiteId)}/publish-bunny`, { method: 'POST' }),
  autoFixTemplateSlots: (websiteId: string) =>
    req<{
      template: WebsiteTemplateRecord;
      added: string[];
      summary: string;
      workflow: TemplateWorkflowAnalysis;
    }>(`/api/templates/${encodeURIComponent(websiteId)}/auto-fix`, { method: 'POST' }),
  applyTemplatePreset: (
    websiteId: string,
    presetId: string,
    scope: 'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only'
  ) =>
    req<{ template: WebsiteTemplateRecord; report: string[]; workflow: TemplateWorkflowAnalysis }>(
      `/api/templates/${encodeURIComponent(websiteId)}/apply-preset`,
      { method: 'POST', body: JSON.stringify({ presetId, scope }) }
    ),
  crawlTemplateFromUrl: (websiteId: string, payload: CrawlTemplateRequest) =>
    req<CrawlTemplateResult>(
      `/api/templates/${encodeURIComponent(websiteId)}/crawl-url`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  listSavedTemplates: () =>
    req<{
      templates: SavedTemplateRecord[];
      assignments: Array<{ website_id: string; active_template_id: string; static_folder_path: string; updated_at: string }>;
    }>('/api/saved-templates'),
  saveTemplateToLibrary: (payload: {
    id?: string;
    name: string;
    description?: string;
    source_website_id?: string;
    post_template_html: string;
    card_template_html: string;
    home_template_html: string;
    archive_path?: string;
    archive_template_html?: string;
    archive_per_page?: number;
    home_grid_limit?: number;
    related_limit?: number;
  }) =>
    req<{ template: SavedTemplateRecord }>('/api/saved-templates', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteSavedTemplate: (id: string) =>
    req<{ ok: boolean }>(`/api/saved-templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  assignTemplateToWebsite: (websiteId: string, templateId: string) =>
    req<{ template: WebsiteTemplateRecord; workflow: TemplateWorkflowAnalysis }>(
      `/api/websites/${encodeURIComponent(websiteId)}/assign-template`,
      {
        method: 'POST',
        body: JSON.stringify({ templateId })
      }
    ),

  // Integrated StaticPress Engine
  getStaticPressStatus: () =>
    req<{
      available: boolean;
      binaryPath: string;
      defaultDistRoot: string;
      preview: {
        running: boolean;
        url: string;
        folder: string;
        port: number;
      };
      jobs: Array<{
        jobId: string;
        type: 'export' | 'bunny_upload' | 'bunny_download';
        websiteId: string;
        siteUrl?: string;
        outputDir: string;
        status: 'running' | 'completed' | 'failed' | 'cancelled';
        startedAt: string;
        finishedAt?: string;
        logs: string[];
        summary?: string;
        manifest?: {
          builder?: string;
          seoPlugin?: string;
          routePattern?: string;
          samplePostPath?: string | null;
          postCount?: number;
          pageCount?: number;
        } | null;
        autoActions?: string[];
      }>;
    }>('/api/staticpress/status'),
  discoverStaticPressUrls: (siteUrl: string) =>
    req<{ urls: string[] }>('/api/staticpress/discover', {
      method: 'POST',
      body: JSON.stringify({ siteUrl })
    }),
  startStaticPressExport: (payload: {
    websiteId: string;
    createNewWebsite?: {
      websiteId: string;
      websiteName?: string;
      domain?: string;
      bunnyStorageZone?: string;
      bunnyRegion?: string;
    };
    siteUrl: string;
    outputDir?: string;
    workers?: number;
    incremental?: boolean;
    postcmsSync?: boolean;
    onlyUrl?: string;
    autoLinkTemplate?: boolean;
    autoExtractTemplate?: boolean;
    autoUpdateRoute?: boolean;
  }) =>
    req<{ job: { jobId: string; websiteId: string; status: string; outputDir: string; logs: string[] } }>(
      '/api/staticpress/export',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    ),
  startStaticPressBunnyUpload: (payload: {
    websiteId: string;
    folderPath?: string;
    workers?: number;
    bunnyAccessKey?: string;
  }) =>
    req<{ job: { jobId: string; status: string; outputDir: string; logs: string[] } }>('/api/staticpress/bunny-upload', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  startStaticPressBunnyDownload: (payload: {
    websiteId: string;
    folderPath?: string;
    workers?: number;
    bunnyAccessKey?: string;
  }) =>
    req<{ job: { jobId: string; status: string; outputDir: string; logs: string[] } }>('/api/staticpress/bunny-download', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getStaticPressJob: (jobId: string) =>
    req<{
      job: {
        jobId: string;
        type: 'export' | 'bunny_upload' | 'bunny_download';
        websiteId: string;
        siteUrl?: string;
        outputDir: string;
        status: 'running' | 'completed' | 'failed' | 'cancelled';
        startedAt: string;
        finishedAt?: string;
        logs: string[];
        summary?: string;
        manifest?: {
          builder?: string;
          seoPlugin?: string;
          routePattern?: string;
          samplePostPath?: string | null;
          postCount?: number;
          pageCount?: number;
        } | null;
        autoActions?: string[];
      };
    }>(`/api/staticpress/jobs/${encodeURIComponent(jobId)}`),
  cancelStaticPressJob: (jobId: string) =>
    req<{ cancelled: boolean }>(`/api/staticpress/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }),
  startStaticPreview: (folderPath: string) =>
    req<{ preview: { running: boolean; url: string; folder: string; port: number } }>('/api/staticpress/preview/start', {
      method: 'POST',
      body: JSON.stringify({ folderPath })
    }),
  stopStaticPreview: () =>
    req<{ preview: { running: boolean; url: string; folder: string; port: number } }>('/api/staticpress/preview/stop', {
      method: 'POST'
    }),

  // Realtime Cloudflare D1 Sync
  getD1SyncStatus: () =>
    req<{
      status: {
        configured: boolean;
        syncing: boolean;
        clientId: string;
        cursor: string;
        lastSyncAt: string;
        lastPushAt: string;
        lastPullCount: number;
        pendingPushCount: number;
        lastError: string;
        remoteChangeVersion: number;
      };
    }>('/api/d1-sync/status'),
  syncD1Now: (fullResync = false) =>
    req<{
      pushed: number;
      pulled: number;
      applied: number;
      status: {
        configured: boolean;
        syncing: boolean;
        clientId: string;
        cursor: string;
        lastSyncAt: string;
        lastPushAt: string;
        lastPullCount: number;
        pendingPushCount: number;
        lastError: string;
        remoteChangeVersion: number;
      };
    }>('/api/d1-sync/sync', {
      method: 'POST',
      body: JSON.stringify({ fullResync })
    }),
  pushAllToD1: () =>
    req<{
      pushed: number;
      status: {
        configured: boolean;
        syncing: boolean;
        clientId: string;
        cursor: string;
        lastSyncAt: string;
        lastPushAt: string;
        lastPullCount: number;
        pendingPushCount: number;
        lastError: string;
        remoteChangeVersion: number;
      };
    }>('/api/d1-sync/push-all', { method: 'POST' }),
  exportWorkspaceInviteToken: (opts?: {
    includeBunnyAccountKey?: boolean;
    includeAiKey?: boolean;
    role?: 'admin' | 'editor';
  }) =>
    req<{ token: string; role: 'admin' | 'editor' }>('/api/workspace/invite-token', {
      method: 'POST',
      body: JSON.stringify(opts || {})
    }),
  joinWorkspace: (token: string) =>
    req<{
      workerUrl: string;
      role: 'admin' | 'editor';
      pulled: number;
      applied: number;
      hasBunnyAccountKey: boolean;
      hasAiApiKey: boolean;
    }>('/api/workspace/join', {
      method: 'POST',
      body: JSON.stringify({ token })
    }),

  // Bunny Pull Zone Hostnames & SSL/TLS
  getBunnyDomains: (websiteId: string) =>
    req<{
      info: {
        websiteId: string;
        pullZoneId: string;
        pullZoneName: string;
        defaultHostname: string;
        defaultUrl: string;
        hostnames: Array<{
          id: number;
          value: string;
          isSystemHostname: boolean;
          hasCertificate: boolean;
          forceSSL: boolean;
        }>;
        customDomains: Array<{
          id: number;
          value: string;
          isSystemHostname: boolean;
          hasCertificate: boolean;
          forceSSL: boolean;
        }>;
        usingCustomDomain: boolean;
        primaryDomain: string;
      };
    }>(`/api/websites/${encodeURIComponent(websiteId)}/bunny/domains`),
  addBunnyCustomDomain: (
    websiteId: string,
    payload: { hostname: string; enableSsl: boolean; setAsPrimaryDomain?: boolean }
  ) =>
    req<{
      info: Awaited<ReturnType<typeof api.getBunnyDomains>>['info'];
      hostname: string;
      sslNote: string;
    }>(`/api/websites/${encodeURIComponent(websiteId)}/bunny/domains`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  removeBunnyCustomDomain: (websiteId: string, hostname: string) =>
    req<{ info: Awaited<ReturnType<typeof api.getBunnyDomains>>['info'] }>(
      `/api/websites/${encodeURIComponent(websiteId)}/bunny/domains`,
      {
        method: 'DELETE',
        body: JSON.stringify({ hostname })
      }
    ),
  updateBunnyDomainSsl: (
    websiteId: string,
    payload: { hostname: string; forceSsl: boolean; requestFreeCert?: boolean }
  ) =>
    req<{
      info: Awaited<ReturnType<typeof api.getBunnyDomains>>['info'];
      certMsg: string;
    }>(`/api/websites/${encodeURIComponent(websiteId)}/bunny/domains/ssl`, {
      method: 'POST',
      body: JSON.stringify(payload)
    })
};
