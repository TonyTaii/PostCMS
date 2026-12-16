import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import {
  DATA_DIR,
  db,
  deleteArticle,
  deleteWebsite,
  clearAllSyncOutbox,
  emitDbMutation,
  generateNextArticleId,
  getArticle,
  getArticleStatsByWebsite,
  getPublicSettings,
  getSetting,
  getWebsite,
  getWorkspaceRole,
  listArticles,
  listBatches,
  listPublishLogs,
  listQueueJobs,
  listTrashedArticles,
  listWebsites,
  pruneOldLogs,
  restoreArticle,
  saveArticleVersion,
  setSetting,
  softDeleteArticle,
  updateArticleFields,
  upsertWebsite
} from './db.js';
import { fetchAvailableModels, getAiUsageStats } from './services/ai.js';
import {
  applyAppUpdateInApp,
  checkForAppUpdate,
  getAppUpdateJobStatus,
  triggerAppRestart
} from './services/appUpdater.js';
import { crawlAndSynthesizeTemplateFromUrl, type CrawlTemplateRequest } from './services/templateCrawler.js';
import {
  exportWorkspaceInviteToken,
  flushD1OutboxSafe,
  getD1SyncStatus,
  hasEverSyncedD1,
  importWorkspaceInviteToken,
  pushAllLocalToD1,
  startD1RealtimeSyncLoop,
  stopD1RealtimeSyncLoop,
  syncWithD1Now
} from './services/d1sync.js';
import { generateArticle, generateSeo, rewriteDraftInMemory, type RewriteDraftInput } from './services/editorial.js';
import { assertSafeUrl, extractSourceForArticle } from './services/extractor.js';
import { executeMigration, scanMigration, type ExecuteMigrationRequest, type ScanMigrationRequest } from './services/migration.js';
import {
  addBunnyCustomDomain,
  cancelPendingJobs,
  checkWorkerHealth,
  computeArticleLiveUrl,
  createBatch,
  deleteBunnyResourcesForWebsite,
  deleteWebsiteConfigOnWorker,
  getBunnyPullZoneInfo,
  getPublishLiveProgress,
  getWebsiteActiveLiveUrl,
  parseWebsiteMetaConfig,
  processBatch,
  provisionBunnyForWebsite,
  publishWebsiteTemplateToBunny,
  purgeWebsiteCache,
  rebuildWebsite,
  reconcileBunnyPublishedArticles,
  recoverStuckJobs,
  removeBunnyCustomDomain,
  retryFailedJobs,
  syncAllBunnySitesStatus,
  syncWebsiteConfigToWorker,
  unpublishArticleFromBunny,
  updateBunnyDomainSsl
} from './services/publisher.js';
import {
  startScheduledPublishLoop,
  stopScheduledPublishLoop,
  syncArticleScheduleToWorker
} from './services/scheduler.js';
import {
  cancelStaticPressJob,
  discoverWpUrls,
  getStaticPressJob,
  getStaticPressStatus,
  startStaticPressBunnyDownload,
  startStaticPressBunnyUpload,
  startStaticPressExport,
  startStaticPreviewServer,
  stopAllStaticPressProcesses,
  stopStaticPreviewServer,
  type StartBunnyDownloadRequest,
  type StartBunnyUploadRequest,
  type StartExportRequest
} from './services/staticpress.js';
import {
  analyzeWebsiteTemplateWorkflow,
  applyPresetWithStaticShell,
  assignSavedTemplateToWebsite,
  autoFillMissingTemplateSlots,
  buildLocalStaticSite,
  deleteSavedTemplate,
  extractTemplatesFromBunnyStorage,
  extractTemplatesFromStaticFolder,
  extractTemplatesWithAi,
  getWebsiteTemplate,
  getWebsiteTemplateAssignments,
  getWebsiteTemplateMeta,
  LAYOUT_PRESETS,
  listSavedTemplates,
  renderTemplatePreview,
  saveTemplateToLibrary,
  saveWebsiteTemplate,
  type LayoutPresetId,
  type WebsiteTemplateRecord
} from './services/templates.js';
import { buildUniversalJson, validateArticle } from './services/universal.js';
import {
  bootstrapFirstAdmin,
  canAccessWebsite,
  countUsers,
  createUser,
  deleteUser,
  formatActorLabel,
  getSessionUser,
  isAuthEnabled,
  listAuditLogs,
  listUsers,
  loginWithPassword,
  logoutSession,
  recordAuditLog,
  updateUser
} from './services/auth.js';
import { slugify, type ArticleRecord, type PublicUser, type UserRole, type WebsiteRecord } from './types.js';

const app = new Hono<{ Variables: { user: PublicUser | null } }>();

function extractSessionToken(c: { req: { header: (name: string) => string | undefined } }): string {
  const hdr = c.req.header('x-postcms-session');
  if (hdr && hdr.trim()) return hdr.trim();
  const auth = c.req.header('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  const cookie = c.req.header('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)postcms_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

function setSessionCookie(c: { header: (k: string, v: string) => void }, token: string, maxAgeSec = 30 * 24 * 3600): void {
  c.header('Set-Cookie', `postcms_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`);
}

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/status',
  '/api/auth/login',
  '/api/auth/bootstrap',
  '/api/auth/logout'
]);

const loginAttempts = new Map<string, number[]>();

function checkLoginRateLimit(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < 60_000);
  if (recent.length >= 5) {
    throw new Error('[RATE_LIMITED] Quá nhiều lần đăng nhập sai. Vui lòng thử lại sau 1 phút.');
  }
  loginAttempts.set(key, recent);
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < 60_000);
  recent.push(now);
  loginAttempts.set(key, recent);
}

app.use('/api/*', async (c, next) => {
  // Strict Origin/CSRF protection for local server (blocks malicious web pages calling 127.0.0.1)
  const origin = c.req.header('origin');
  if (origin) {
    try {
      const o = new URL(origin);
      const isLocalOrigin = o.hostname === '127.0.0.1' || o.hostname === 'localhost';
      if (!isLocalOrigin) {
        return c.json({ ok: false, error: '[CSRF_FORBIDDEN] Chặn yêu cầu cross-origin không hợp lệ.' }, 403);
      }
    } catch {
      return c.json({ ok: false, error: '[CSRF_FORBIDDEN] Header Origin không hợp lệ.' }, 403);
    }
  }

  const token = extractSessionToken(c);
  const user = token ? getSessionUser(token) : null;
  c.set('user', user);

  const reqPath = new URL(c.req.url).pathname;
  if (isAuthEnabled() && !PUBLIC_API_PATHS.has(reqPath)) {
    if (!user) {
      return c.json({ ok: false, code: 'AUTH_REQUIRED', error: 'Vui lòng đăng nhập để sử dụng PostCMS Studio.' }, 401);
    }
    const isReadOnlyPreview = c.req.method === 'POST' && /\/preview-draft\//.test(reqPath);
    if (user.role === 'viewer' && c.req.method !== 'GET' && !isReadOnlyPreview) {
      return c.json(
        { ok: false, error: '[RBAC_FORBIDDEN] Tài khoản Chỉ xem (Viewer) không có quyền thay đổi dữ liệu.' },
        403
      );
    }
  }
  await next();
});

function assertAdmin(actionLabel?: string, user?: PublicUser | null, allowChiefEditor = false): void {
  if (isAuthEnabled()) {
    const allowed: UserRole[] = allowChiefEditor ? ['admin', 'chief_editor'] : ['admin'];
    if (!user || !allowed.includes(user.role)) {
      throw new Error(
        `[RBAC_FORBIDDEN] Tính năng ${actionLabel ? `"${actionLabel}" ` : ''}chỉ dành cho ${allowChiefEditor ? 'Admin / Trưởng ban biên tập' : 'Quản trị viên (Admin)'}.`
      );
    }
    return;
  }
  if (getWorkspaceRole() !== 'admin') {
    throw new Error(
      `[RBAC_FORBIDDEN] Tính năng ${actionLabel ? `"${actionLabel}" ` : ''}chỉ dành cho Quản trị viên (Admin). Máy này đang hoạt động ở vai trò Biên tập viên (Editor).`
    );
  }
}

function assertWebsiteAccess(user: PublicUser | null, websiteId: string): void {
  if (!canAccessWebsite(user, websiteId)) {
    throw new Error(`[RBAC_FORBIDDEN] Tài khoản của bạn không được cấp quyền truy cập website "${websiteId}".`);
  }
}

app.onError((err, c) => {
  const status = err.message?.includes('[RBAC_FORBIDDEN]')
    ? 403
    : err.message?.includes('[RATE_LIMITED]')
      ? 429
      : 400;
  return c.json({ ok: false, error: err.message || 'Unexpected server error' }, status);
});

// --- AUTH, USERS & AUDIT LOGS ---
app.get('/api/auth/status', (c) => {
  return c.json({
    ok: true,
    authEnabled: isAuthEnabled(),
    userCount: countUsers(),
    user: c.get('user')
  });
});

app.post('/api/auth/bootstrap', async (c) => {
  if (getWorkspaceRole() !== 'admin') {
    throw new Error('[RBAC_FORBIDDEN] Máy Editor không có quyền khởi tạo tài khoản Quản trị viên (Admin). Hãy đồng bộ D1 để nhận tài khoản do Admin cấp.');
  }
  const body = (await c.req.json()) as { email: string; displayName: string; password: string };
  const admin = bootstrapFirstAdmin(body);
  const { token, user } = loginWithPassword(admin.email, body.password, c.req.header('user-agent') || '');
  setSessionCookie(c, token);
  recordAuditLog({
    actor: user,
    action: 'user.bootstrap_admin',
    entityType: 'user',
    entityId: user.user_id,
    summary: `Khởi tạo tài khoản Quản trị viên đầu tiên: ${user.display_name} (${user.email})`
  });
  return c.json({ ok: true, token, user });
});

app.post('/api/auth/login', async (c) => {
  const body = (await c.req.json()) as { email: string; password: string };
  const rateKey = (body.email || 'unknown').trim().toLowerCase();
  checkLoginRateLimit(rateKey);
  let loginRes: { token: string; user: PublicUser };
  try {
    loginRes = loginWithPassword(body.email || '', body.password || '', c.req.header('user-agent') || '');
  } catch (err) {
    recordFailedLogin(rateKey);
    throw err;
  }
  loginAttempts.delete(rateKey);
  const { token, user } = loginRes;
  setSessionCookie(c, token);
  recordAuditLog({
    actor: user,
    action: 'auth.login',
    entityType: 'user',
    entityId: user.user_id,
    summary: `Đăng nhập hệ thống (${user.role})`
  });
  return c.json({ ok: true, token, user });
});

app.post('/api/auth/logout', (c) => {
  const token = extractSessionToken(c);
  const user = c.get('user');
  if (token) logoutSession(token);
  setSessionCookie(c, '', 0);
  if (user) {
    recordAuditLog({
      actor: user,
      action: 'auth.logout',
      entityType: 'user',
      entityId: user.user_id,
      summary: 'Đăng xuất khỏi hệ thống'
    });
  }
  return c.json({ ok: true });
});

app.get('/api/users', (c) => {
  assertAdmin('Xem danh sách tài khoản', c.get('user'));
  return c.json({ ok: true, users: listUsers() });
});

app.post('/api/users', async (c) => {
  const actor = c.get('user');
  assertAdmin('Tạo tài khoản mới', actor);
  const body = (await c.req.json()) as {
    email: string;
    displayName: string;
    password: string;
    role: UserRole;
    allowedWebsites?: string[];
  };
  const created = createUser(body);
  recordAuditLog({
    actor,
    action: 'user.create',
    entityType: 'user',
    entityId: created.user_id,
    summary: `Tạo user ${created.display_name} (${created.email}) · Vai trò: ${created.role}`,
    changes: { role: created.role, allowed_websites: created.allowed_websites }
  });
  return c.json({ ok: true, user: created });
});

app.patch('/api/users/:userId', async (c) => {
  const actor = c.get('user');
  assertAdmin('Cập nhật phân quyền tài khoản', actor);
  const userId = c.req.param('userId');
  const body = (await c.req.json()) as {
    displayName?: string;
    role?: UserRole;
    allowedWebsites?: string[];
    status?: 'active' | 'disabled';
    password?: string;
  };
  const updated = updateUser(userId, body);
  recordAuditLog({
    actor,
    action: 'user.update',
    entityType: 'user',
    entityId: updated.user_id,
    summary: `Cập nhật user ${updated.display_name} (${updated.email}) · Vai trò: ${updated.role} · Trạng thái: ${updated.status}`,
    changes: {
      role: updated.role,
      status: updated.status,
      allowed_websites: updated.allowed_websites,
      passwordReset: Boolean(body.password)
    }
  });
  return c.json({ ok: true, user: updated });
});

app.delete('/api/users/:userId', (c) => {
  const actor = c.get('user');
  assertAdmin('Xóa tài khoản', actor);
  const userId = c.req.param('userId');
  deleteUser(userId);
  recordAuditLog({
    actor,
    action: 'user.delete',
    entityType: 'user',
    entityId: userId,
    summary: `Xóa tài khoản ${userId}`
  });
  return c.json({ ok: true });
});

app.get('/api/audit-logs', (c) => {
  const user = c.get('user');
  const url = new URL(c.req.url);
  const actorId = url.searchParams.get('actorId') || undefined;
  const websiteId = url.searchParams.get('websiteId') || undefined;
  const action = url.searchParams.get('action') || undefined;
  const search = url.searchParams.get('search') || undefined;
  const limit = Number(url.searchParams.get('limit') || '200');
  let logs = listAuditLogs({ actorId, websiteId, action, search, limit });
  if (user && user.role !== 'admin' && user.allowed_websites.length > 0) {
    const allowed = new Set(user.allowed_websites);
    logs = logs.filter((l) => !l.website_id || allowed.has(l.website_id));
  }
  return c.json({ ok: true, logs });
});

// --- SETTINGS ---
app.get('/api/settings', (c) => c.json({ ok: true, settings: getPublicSettings() }));

app.post('/api/settings', async (c) => {
  const actor = c.get('user');
  const body = (await c.req.json()) as Record<string, unknown>;
  const isAdminRole = isAuthEnabled() ? actor?.role === 'admin' : getWorkspaceRole() === 'admin';
  const hasAdminKeys = Object.keys(body).some((k) => k !== 'authors');
  if (!isAdminRole && hasAdminKeys) {
    assertAdmin('Thay đổi cấu hình hệ thống & khóa bảo mật', actor);
  }
  const map: Record<string, string> = {
    aiProvider: 'AI_PROVIDER',
    aiModel: 'AI_MODEL',
    aiTemperature: 'AI_TEMPERATURE',
    editorialPrompt: 'EDITORIAL_PROMPT',
    seoPrompt: 'SEO_PROMPT',
    defaultLanguage: 'DEFAULT_LANGUAGE',
    editorialStyle: 'EDITORIAL_STYLE',
    defaultRewriteMode: 'DEFAULT_REWRITE_MODE',
    publisherWorkerUrl: 'PUBLISHER_WORKER_URL',
    cloudflareAccountId: 'CLOUDFLARE_ACCOUNT_ID'
  };
  for (const [k, dbKey] of Object.entries(map)) {
    if (body[k] !== undefined) setSetting(dbKey, String(body[k]).trim());
  }
  if (Array.isArray(body.authors)) {
    setSetting('AUTHORS_JSON', JSON.stringify(body.authors));
  }
  const secretMap: Record<string, string> = {
    aiApiKey: 'AI_API_KEY',
    githubToken: 'GITHUB_TOKEN',
    bunnyStorageKey: 'BUNNY_STORAGE_KEY',
    bunnyAccountKey: 'BUNNY_ACCOUNT_KEY',
    cloudflareToken: 'CLOUDFLARE_TOKEN',
    publisherHmacSecret: 'PUBLISHER_HMAC_SECRET'
  };
  for (const [k, dbKey] of Object.entries(secretMap)) {
    const val = body[k];
    if (typeof val === 'string' && val.trim()) setSetting(dbKey, val.trim());
  }
  if (body.publisherWorkerUrl !== undefined || body.publisherHmacSecret !== undefined) {
    const isFreshJoin = !hasEverSyncedD1() && listWebsites().length === 0;
    if (isFreshJoin) {
      clearAllSyncOutbox();
      void syncWithD1Now(true, { pullOnly: true }).catch(() => { });
    } else {
      void syncWithD1Now(false).catch(() => { });
    }
  }
  return c.json({ ok: true, settings: getPublicSettings(), d1Sync: getD1SyncStatus() });
});

// --- IN-APP SELF-UPDATER (Git Fast-Forward + GitHub Releases) ---
app.get('/api/app/update/check', async (c) => {
  const refresh = c.req.query('refresh') === '1';
  const info = await checkForAppUpdate(refresh);
  return c.json({ ok: true, info, job: getAppUpdateJobStatus() });
});

app.get('/api/app/update/status', (c) => {
  return c.json({ ok: true, job: getAppUpdateJobStatus() });
});

app.post('/api/app/update/apply', async (c) => {
  assertAdmin('Cập nhật ứng dụng PostCMS', c.get('user'));
  const job = await applyAppUpdateInApp();
  return c.json({ ok: job.state !== 'error', job, ...(job.error ? { error: job.error } : {}) });
});

app.post('/api/app/restart', (c) => {
  assertAdmin('Khởi động lại ứng dụng PostCMS', c.get('user'));
  const res = triggerAppRestart();
  return c.json({ ok: true, ...res });
});

// --- REALTIME D1 SYNC ---
app.get('/api/d1-sync/status', (c) => c.json({ ok: true, status: getD1SyncStatus() }));

app.post('/api/d1-sync/sync', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { fullResync?: boolean };
  const result = await syncWithD1Now(Boolean(body.fullResync));
  return c.json({ ok: true, ...result });
});

app.post('/api/d1-sync/push-all', async (c) => {
  assertAdmin('Đẩy toàn bộ dữ liệu lên Cloud D1', c.get('user'));
  const result = await pushAllLocalToD1();
  return c.json({ ok: true, ...result });
});

app.post('/api/workspace/invite-token', async (c) => {
  assertAdmin('Tạo Mã mời Workspace', c.get('user'));
  const body = (await c.req.json().catch(() => ({}))) as {
    includeBunnyAccountKey?: boolean;
    includeAiKey?: boolean;
    role?: 'admin' | 'editor';
  };
  const token = exportWorkspaceInviteToken(body);
  return c.json({ ok: true, token, role: body.role === 'editor' ? 'editor' : 'admin' });
});

app.post('/api/workspace/join', async (c) => {
  const body = (await c.req.json()) as { token?: string };
  const result = await importWorkspaceInviteToken(body.token || '');
  return c.json({ ok: true, ...result });
});

app.get('/api/ai/models', async (c) => {
  const provider = c.req.query('provider');
  const models = await fetchAvailableModels(provider);
  return c.json({ ok: true, models });
});

app.get('/api/worker/health', async (c) => {
  const health = await checkWorkerHealth();
  return c.json({ ok: true, health });
});

// --- WEBSITES ---
app.use('/api/websites/:websiteId/*', async (c, next) => {
  const websiteId = c.req.param('websiteId');
  if (websiteId && websiteId !== 'sync-bunny-all') {
    assertWebsiteAccess(c.get('user'), websiteId);
  }
  await next();
});

app.get('/api/websites', (c) => {
  const actor = c.get('user');
  const statsMap = getArticleStatsByWebsite();
  const sites = listWebsites()
    .filter((s) => canAccessWebsite(actor, s.website_id))
    .map((s) => {
    const tplMeta = getWebsiteTemplateMeta(s.website_id);
    const wf = analyzeWebsiteTemplateWorkflow(s.website_id);
    const hasLocalStatic = Boolean(tplMeta.static_folder_path && fs.existsSync(tplMeta.static_folder_path));
    const hasBunnyKey = Boolean(getSetting(`BUNNY_STORAGE_KEY_${s.website_id}`).trim() || getSetting('BUNNY_STORAGE_KEY').trim());
    const metaCfg = parseWebsiteMetaConfig(s);
    const liveSnap = metaCfg.bunnyLiveStatus;
    const bunnyDefaultUrl =
      liveSnap?.defaultUrl ||
      (s.preview_url && /\.b-cdn\.net/i.test(s.preview_url) ? s.preview_url.replace(/\/+$/, '') : '') ||
      (s.bunny_storage_zone ? `https://${s.bunny_storage_zone}.b-cdn.net` : '');
    const activeLiveUrl = getWebsiteActiveLiveUrl(s);
    // Only mark as 'custom' when confirmed by Bunny API (liveSnap.mode === 'custom').
    // Never guess 'custom' from an old WordPress domain!
    const bunnyLiveMode: 'custom' | 'default' | 'unconfigured' =
      s.storage_type !== 'bunny' || !s.bunny_storage_zone
        ? 'unconfigured'
        : liveSnap?.mode === 'custom'
          ? 'custom'
          : 'default';
    const bunnyCustomDomain = bunnyLiveMode === 'custom' ? liveSnap?.customDomain || '' : '';
    const bunnySslEnabled =
      bunnyLiveMode === 'custom'
        ? Boolean(liveSnap?.hasSsl)
        : bunnyLiveMode === 'default';
    const bunnyForceSsl =
      bunnyLiveMode === 'custom'
        ? Boolean(liveSnap?.forceSsl)
        : bunnyLiveMode === 'default';
    const inferredOrigin = s.origin_type === 'wp_convert' || hasLocalStatic ? 'wp_convert' : 'manual';
    return {
      ...s,
      origin_type: inferredOrigin as 'manual' | 'wp_convert',
      template_id: tplMeta.active_template_name || s.template_id,
      active_template_id: tplMeta.active_template_id,
      active_template_name: tplMeta.active_template_name,
      static_folder_path: tplMeta.static_folder_path,
      has_local_static: hasLocalStatic,
      has_bunny_key: hasBunnyKey,
      bunny_cdn_url: bunnyDefaultUrl,
      bunny_live_mode: bunnyLiveMode,
      bunny_live_url: activeLiveUrl,
      bunny_default_url: bunnyDefaultUrl,
      bunny_custom_domain: bunnyCustomDomain,
      bunny_ssl_enabled: bunnySslEnabled,
      bunny_force_ssl: bunnyForceSsl,
      bunny_status_synced_at: liveSnap?.syncedAt || '',
      live_bunny_template: metaCfg.liveBunnyTemplate || null,
      template_ready: wf.stage === 'ready',
      template_missing_count: wf.missingParts.length,
      stats: statsMap.get(s.website_id) || { total: 0, published: 0, approved: 0, errors: 0, trashed: 0 }
    };
  });
  return c.json({ ok: true, websites: sites });
});

app.post('/api/websites/sync-bunny-all', async (c) => {
  const results = await syncAllBunnySitesStatus();
  return c.json({ ok: true, results });
});

app.post('/api/websites/:websiteId/sync-bunny-live', async (c) => {
  const websiteId = c.req.param('websiteId');
  let domainInfo = null;
  try {
    domainInfo = await getBunnyPullZoneInfo(websiteId);
  } catch {
    // Allow live article reconciliation even if Bunny Account API Key isn't configured on this machine
  }
  const reconciled = await reconcileBunnyPublishedArticles(websiteId);
  return c.json({ ok: true, domainInfo, ...reconciled });
});

app.post('/api/websites', async (c) => {
  const actor = c.get('user');
  assertAdmin('Lưu cấu hình Website', actor);
  const body = (await c.req.json()) as WebsiteRecord & { bunny_storage_key?: string };
  const cleanId = (body.website_id || '').trim();
  if (!cleanId) throw new Error('Website ID là bắt buộc.');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(cleanId) || cleanId.includes('..')) {
    return c.json(
      { ok: false, error: 'Website ID không hợp lệ (chỉ dùng chữ cái, số, dấu gạch ngang/dưới/chấm và không chứa "..").' },
      400
    );
  }
  body.website_id = cleanId;
  upsertWebsite(body);
  recordAuditLog({
    actor,
    action: 'website.save',
    entityType: 'website',
    entityId: cleanId,
    websiteId: cleanId,
    summary: `Lưu cấu hình website "${body.website_name || cleanId}" (${body.domain || ''})`
  });
  const saved = getWebsite(body.website_id.trim())!;

  let workerSync: { synced: boolean; hasKey?: boolean; warning?: string } = { synced: false };
  try {
    const syncRes = await syncWebsiteConfigToWorker(saved, body.bunny_storage_key);
    workerSync = { synced: syncRes.synced, hasKey: syncRes.hasKey };
  } catch (err) {
    workerSync = { synced: false, warning: err instanceof Error ? err.message : String(err) };
  }

  return c.json({ ok: true, website: saved, workerSync });
});

function isSafeDeletableStaticDir(rawDir: string): boolean {
  const trimmed = (rawDir || '').trim();
  if (!trimmed) return false;
  const resolved = path.resolve(trimmed);
  const root = path.parse(resolved).root;
  if (resolved === root) return false;
  const segs = resolved
    .slice(root.length)
    .split(path.sep)
    .filter(Boolean);
  if (segs.length < 2) return false;
  const lower = resolved.toLowerCase();
  if (lower === path.resolve(process.cwd()).toLowerCase() || lower === path.resolve(DATA_DIR).toLowerCase()) {
    return false;
  }
  return true;
}

app.delete('/api/websites/:websiteId', async (c) => {
  const actor = c.get('user');
  assertAdmin('Xóa Website', actor);
  const id = c.req.param('websiteId');
  const body = (await c.req.json().catch(() => ({}))) as {
    deleteBunny?: boolean;
    deleteLocalStatic?: boolean;
  };
  const deleteBunny = Boolean(body.deleteBunny) || c.req.query('deleteBunny') === '1';
  const deleteLocalStatic = Boolean(body.deleteLocalStatic) || c.req.query('deleteLocalStatic') === '1';

  const site = getWebsite(id);
  const tplMeta = getWebsiteTemplateMeta(id);
  const staticPath = (tplMeta.static_folder_path || '').trim();
  const warnings: string[] = [];

  let deletedPullZone = false;
  let deletedStorageZone = false;
  if (deleteBunny && site) {
    const bunnyRes = await deleteBunnyResourcesForWebsite(site);
    deletedPullZone = bunnyRes.deletedPullZone;
    deletedStorageZone = bunnyRes.deletedStorageZone;
    warnings.push(...bunnyRes.warnings);
  }

  let deletedLocalStatic = false;
  if (deleteLocalStatic && staticPath) {
    if (!isSafeDeletableStaticDir(staticPath)) {
      warnings.push(`Từ chối xóa thư mục "${staticPath}" vì đường dẫn quá gần thư mục gốc hệ thống.`);
    } else if (fs.existsSync(staticPath)) {
      try {
        fs.rmSync(staticPath, { recursive: true, force: true });
        deletedLocalStatic = true;
      } catch (err) {
        warnings.push(`Không thể xóa thư mục Local Static "${staticPath}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  const siteMediaCache = path.join(DATA_DIR, 'media_cache', id);
  if (isPathInsideRoot(DATA_DIR, siteMediaCache) && fs.existsSync(siteMediaCache)) {
    try {
      fs.rmSync(siteMediaCache, { recursive: true, force: true });
    } catch {
      // non-fatal
    }
  }

  deleteWebsite(id);
  recordAuditLog({
    actor,
    action: 'website.delete',
    entityType: 'website',
    entityId: id,
    websiteId: id,
    summary: `Xóa website "${site?.website_name || id}"${deleteBunny ? ' (+ Bunny Storage/CDN)' : ''}${deleteLocalStatic ? ' (+ Local Static Folder)' : ''}`,
    changes: {
      deleteBunny,
      deletedPullZone,
      deletedStorageZone,
      deleteLocalStatic,
      deletedLocalStatic,
      staticPath
    }
  });
  await deleteWebsiteConfigOnWorker(id);
  return c.json({
    ok: true,
    cleanup: {
      deletedPullZone,
      deletedStorageZone,
      deletedLocalStatic,
      localStaticPath: staticPath,
      warnings
    }
  });
});

app.post('/api/websites/:websiteId/rebuild', async (c) => {
  assertAdmin('Rebuild Website', c.get('user'), true);
  const res = await rebuildWebsite(c.req.param('websiteId'));
  return c.json({ ok: true, rebuild: res.rebuild });
});

app.post('/api/websites/:websiteId/purge-cache', async (c) => {
  assertAdmin('Xóa Cache CDN', c.get('user'), true);
  const res = await purgeWebsiteCache(c.req.param('websiteId'));
  return c.json({ ok: true, purge: res });
});

app.post('/api/websites/:websiteId/provision-bunny', async (c) => {
  assertAdmin('Khởi tạo Bunny tự động', c.get('user'));
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json().catch(() => ({}))) as {
    zoneName?: string;
    region?: string;
    customHostname?: string;
  };
  const res = await provisionBunnyForWebsite(websiteId, body);
  return c.json({ ok: true, provision: res });
});

app.get('/api/websites/:websiteId/bunny/domains', async (c) => {
  const info = await getBunnyPullZoneInfo(c.req.param('websiteId'));
  return c.json({ ok: true, info });
});

app.post('/api/websites/:websiteId/bunny/domains', async (c) => {
  assertAdmin('Thêm Custom Domain Bunny', c.get('user'));
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as {
    hostname: string;
    enableSsl?: boolean;
    setAsPrimaryDomain?: boolean;
  };
  const result = await addBunnyCustomDomain(websiteId, {
    hostname: body.hostname || '',
    enableSsl: body.enableSsl !== false,
    setAsPrimaryDomain: body.setAsPrimaryDomain !== false
  });
  return c.json({ ok: true, ...result });
});

app.delete('/api/websites/:websiteId/bunny/domains', async (c) => {
  assertAdmin('Gỡ Custom Domain Bunny', c.get('user'));
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as { hostname: string };
  const result = await removeBunnyCustomDomain(websiteId, body.hostname || '');
  return c.json({ ok: true, ...result });
});

app.post('/api/websites/:websiteId/bunny/domains/ssl', async (c) => {
  assertAdmin('Cấu hình SSL Bunny', c.get('user'));
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as { hostname: string; forceSsl: boolean; requestFreeCert?: boolean };
  const result = await updateBunnyDomainSsl(websiteId, body);
  return c.json({ ok: true, ...result });
});

// --- ARTICLES ---
app.get('/api/websites/:websiteId/articles', (c) => {
  const websiteId = c.req.param('websiteId');
  const site = getWebsite(websiteId);
  const trashOnly = c.req.query('trash') === '1';
  const slim = c.req.query('slim') === '1';
  const page = Number(c.req.query('page') || '0');
  const limit = Number(c.req.query('limit') || '0');
  const rawList = trashOnly ? listTrashedArticles(websiteId) : listArticles(websiteId);
  let articles = rawList.map((a) => {
    const isLive =
      a.publish_status === 'PUBLISHED' ||
      a.editorial_status === 'published' ||
      Boolean(a.published_url?.trim()) ||
      a.deployment_status === 'adopted_from_bunny' ||
      a.deployment_status === 'bunny_direct';
    const effectiveStatus = a.publish_status || (isLive ? 'PUBLISHED' : '');
    const effectiveUrl =
      isLive && site && a.slug
        ? computeArticleLiveUrl(site, a.slug) || a.published_url
        : a.published_url;
    const next = effectiveStatus !== a.publish_status || effectiveUrl !== a.published_url
      ? { ...a, publish_status: effectiveStatus, published_url: effectiveUrl }
      : a;
    if (slim) {
      return { ...next, extracted_text: '', candidate_images_json: '[]' };
    }
    return next;
  });
  const total = articles.length;
  if (page > 0 && limit > 0) {
    const start = (page - 1) * limit;
    articles = articles.slice(start, start + limit);
  }
  return c.json({ ok: true, articles, total });
});

app.get('/api/websites/:websiteId/articles/:articleId', (c) => {
  const art = getArticle(c.req.param('websiteId'), c.req.param('articleId'));
  if (!art) return c.json({ ok: false, error: 'Không tìm thấy bài viết.' }, 404);
  return c.json({ ok: true, article: art });
});

app.post('/api/websites/:websiteId/articles/bulk-edit', async (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as {
    articleIds: string[];
    category?: string;
    author?: string;
    tags?: string;
    editorial_status?: ArticleRecord['editorial_status'];
  };
  const ids = Array.isArray(body.articleIds) ? body.articleIds : [];
  let updated = 0;
  const now = new Date().toISOString();
  const canApprove = isAuthEnabled()
    ? actor?.role === 'admin' || actor?.role === 'chief_editor'
    : getWorkspaceRole() === 'admin';
  for (const id of ids) {
    const patch: Partial<ArticleRecord> = { updated_by: actorLabel, modified_date: now };
    if (body.category !== undefined && body.category.trim()) patch.category = body.category.trim();
    if (body.author !== undefined && body.author.trim()) patch.author = body.author.trim();
    if (body.tags !== undefined && body.tags.trim()) patch.tags = body.tags.trim();
    if (body.editorial_status) {
      patch.editorial_status = !canApprove && body.editorial_status === 'approved' ? 'in_review' : body.editorial_status;
      if (patch.editorial_status === 'approved' && canApprove) patch.approved_by = actorLabel;
    }
    updateArticleFields(websiteId, id, patch);
    updated++;
  }
  if (updated > 0) {
    recordAuditLog({
      actor,
      action: 'article.bulk_edit',
      entityType: 'article',
      entityId: `${updated} articles`,
      websiteId,
      summary: `Chỉnh sửa hàng loạt ${updated} bài viết (${[body.category && 'chuyên mục', body.author && 'tác giả', body.tags && 'tags', body.editorial_status && 'trạng thái'].filter(Boolean).join(', ')})`
    });
  }
  return c.json({ ok: true, updated });
});

app.post('/api/websites/:websiteId/articles/:articleId/restore', (c) => {
  const actor = c.get('user');
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  restoreArticle(websiteId, articleId);
  recordAuditLog({
    actor,
    action: 'article.restore',
    entityType: 'article',
    entityId: articleId,
    websiteId,
    summary: `Khôi phục bài viết ${articleId} từ Thùng rác`
  });
  return c.json({ ok: true, article: getArticle(websiteId, articleId) });
});

app.get('/api/websites/:websiteId/articles/:articleId/versions', (c) => {
  const rows = db
    .prepare('SELECT * FROM article_versions WHERE website_id = ? AND article_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(c.req.param('websiteId'), c.req.param('articleId'));
  return c.json({ ok: true, versions: rows });
});

app.post('/api/websites/:websiteId/articles/:articleId/versions/:versionId/restore', (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  const versionId = c.req.param('versionId');
  const ver = db
    .prepare('SELECT * FROM article_versions WHERE website_id = ? AND article_id = ? AND version_id = ?')
    .get(websiteId, articleId, versionId) as Record<string, string> | undefined;
  if (!ver) return c.json({ ok: false, error: 'Không tìm thấy phiên bản bài viết.' }, 404);
  const current = getArticle(websiteId, articleId);
  if (current) saveArticleVersion(current, 'Trước khi khôi phục phiên bản cũ', actorLabel);
  updateArticleFields(websiteId, articleId, {
    title: ver.title,
    slug: ver.slug,
    excerpt: ver.excerpt,
    blocks_json: ver.blocks_json,
    seo_title: ver.seo_title,
    meta_description: ver.meta_description,
    updated_by: actorLabel,
    modified_date: new Date().toISOString()
  });
  recordAuditLog({
    actor,
    action: 'article.restore_version',
    entityType: 'article',
    entityId: articleId,
    websiteId,
    summary: `Khôi phục phiên bản ${versionId} cho bài ${articleId}`
  });
  return c.json({ ok: true, article: getArticle(websiteId, articleId) });
});

app.post('/api/websites/:websiteId/articles/:articleId/duplicate', async (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const srcSiteId = c.req.param('websiteId');
  const srcArticleId = c.req.param('articleId');
  const body = (await c.req.json().catch(() => ({}))) as { targetWebsiteId?: string };
  const targetSiteId = (body.targetWebsiteId || srcSiteId).trim();
  assertWebsiteAccess(actor, targetSiteId);
  const src = getArticle(srcSiteId, srcArticleId);
  if (!src) return c.json({ ok: false, error: 'Không tìm thấy bài viết nguồn.' }, 404);

  const newId = generateNextArticleId(targetSiteId);
  const now = new Date().toISOString();
  const newTitle = targetSiteId === srcSiteId ? `${src.title} (Bản sao)` : src.title;
  const newSlug = slugify(targetSiteId === srcSiteId ? `${src.slug || src.title}-copy-${Date.now().toString(36).slice(-3)}` : src.slug || src.title);

  db.prepare(`
    INSERT INTO articles (
      article_id, website_id, source_url, source_name, source_type, date_added,
      processing_status, rewrite_mode, rewrite_tone, author, editorial_status, title, slug, excerpt,
      blocks_json, category, tags, seo_title, meta_description, focus_keyphrase, keyphrase_synonyms,
      schema_type, breadcrumb_title, original_image_url, image_filename, image_alt, image_caption,
      candidate_images_json, publication_date, modified_date, created_by, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, 'generated', ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId,
    targetSiteId,
    src.source_url,
    src.source_name,
    src.source_type,
    now,
    src.rewrite_mode,
    src.rewrite_tone,
    src.author,
    newTitle,
    newSlug,
    src.excerpt,
    src.blocks_json,
    src.category,
    src.tags,
    newTitle,
    src.meta_description,
    src.focus_keyphrase,
    src.keyphrase_synonyms,
    src.schema_type,
    newTitle,
    src.original_image_url,
    `${newSlug}.webp`,
    src.image_alt,
    src.image_caption,
    src.candidate_images_json,
    now,
    now,
    actorLabel,
    actorLabel
  );
  emitDbMutation({ entityType: 'article', entityKey: `${targetSiteId}::${newId}` });
  recordAuditLog({
    actor,
    action: 'article.duplicate',
    entityType: 'article',
    entityId: newId,
    websiteId: targetSiteId,
    summary: `Nhân bản bài ${srcArticleId} (${srcSiteId}) → ${newId} (${targetSiteId})`
  });
  return c.json({ ok: true, article: getArticle(targetSiteId, newId) });
});

// --- LOCAL MEDIA UPLOAD & LIBRARY (IMP-09 & IMP-14) ---
function detectImageExtFromMagicBytes(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: '.png', mime: 'image/png' };
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: '.jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return { ext: '.gif', mime: 'image/gif' };
  return null;
}

app.post('/api/websites/:websiteId/media/upload', async (c) => {
  const actor = c.get('user');
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as { dataUrl?: string; base64?: string; filename?: string };
  let rawB64 = (body.base64 || '').trim();
  if (!rawB64 && body.dataUrl) {
    const comma = body.dataUrl.indexOf(',');
    rawB64 = comma > -1 ? body.dataUrl.slice(comma + 1) : body.dataUrl;
  }
  if (!rawB64) throw new Error('Thiếu dữ liệu ảnh upload.');
  const buf = Buffer.from(rawB64, 'base64');
  if (buf.byteLength > 10 * 1024 * 1024) {
    throw new Error('Ảnh vượt quá giới hạn 10MB.');
  }
  const detected = detectImageExtFromMagicBytes(buf);
  if (!detected) {
    throw new Error('Định dạng ảnh không hợp lệ (chỉ chấp nhận PNG, JPG, WebP, GIF thật).');
  }
  const safeBase = slugify((body.filename || 'upload').replace(/\.[^.]+$/, '')) || 'image';
  const fileName = `${safeBase}-${Date.now().toString(36)}${detected.ext}`;
  const mediaDir = path.join(DATA_DIR, 'media_cache', websiteId, 'uploads');
  fs.mkdirSync(mediaDir, { recursive: true });
  const fullPath = path.join(mediaDir, fileName);
  fs.writeFileSync(fullPath, buf);

  const publicUrl = `/api/media/${encodeURIComponent(websiteId)}/${encodeURIComponent(fileName)}`;
  const assetId = `MED-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
  db.prepare(`
    INSERT INTO media_assets (asset_id, website_id, filename, mime_type, size_bytes, local_path, public_url, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(assetId, websiteId, fileName, detected.mime, buf.byteLength, fullPath, publicUrl, formatActorLabel(actor), new Date().toISOString());

  return c.json({ ok: true, url: publicUrl, filename: fileName, assetId, mime: detected.mime, sizeBytes: buf.byteLength });
});

app.get('/api/websites/:websiteId/media', (c) => {
  const websiteId = c.req.param('websiteId');
  const assets = db
    .prepare('SELECT * FROM media_assets WHERE website_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(websiteId);
  return c.json({ ok: true, assets });
});

app.get('/api/media/:websiteId/:filename', (c) => {
  const websiteId = c.req.param('websiteId');
  const filename = path.basename(c.req.param('filename'));
  const mediaDir = path.join(DATA_DIR, 'media_cache', websiteId, 'uploads');
  const fullPath = path.join(mediaDir, filename);
  if (!isPathInsideRoot(mediaDir, fullPath) || !fs.existsSync(fullPath)) {
    return c.text('Not found', 404);
  }
  const ext = path.extname(filename).toLowerCase();
  return c.body(fs.readFileSync(fullPath), 200, {
    'Content-Type': CLIENT_MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=31536000'
  });
});

app.post('/api/websites/:websiteId/articles/import', async (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as { urls: string[] };
  const settings = getPublicSettings();
  const created: string[] = [];

  for (const raw of body.urls || []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parsed = assertSafeUrl(trimmed);
    const articleId = generateNextArticleId(websiteId);
    const sourceName = parsed.hostname.replace(/^www\./, '');
    db.prepare(`
      INSERT INTO articles (
        article_id, website_id, source_url, source_name, source_type, date_added,
        processing_status, rewrite_mode, rewrite_tone, author, editorial_status, created_by, updated_by
      ) VALUES (?, ?, ?, ?, 'article', ?, 'new', ?, ?, ?, 'draft', ?, ?)
    `).run(
      articleId,
      websiteId,
      parsed.toString(),
      sourceName,
      new Date().toISOString(),
      settings.defaultRewriteMode,
      settings.editorialStyle,
      settings.defaultAuthor,
      actorLabel,
      actorLabel
    );
    emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}` });
    created.push(articleId);
  }
  if (created.length > 0) {
    recordAuditLog({
      actor,
      action: 'article.import',
      entityType: 'article',
      entityId: created.join(', '),
      websiteId,
      summary: `Nhập ${created.length} URL bài viết vào ${websiteId}`
    });
  }
  return c.json({ ok: true, created });
});

app.post('/api/ai/rewrite-draft', async (c) => {
  const body = (await c.req.json()) as RewriteDraftInput;
  const draft = await rewriteDraftInMemory(body);
  return c.json({ ok: true, draft });
});

app.get('/api/ai/usage', (c) => {
  return c.json({ ok: true, usage: getAiUsageStats() });
});

app.post('/api/websites/:websiteId/articles/manual', async (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json().catch(() => ({}))) as Partial<ArticleRecord>;
  const settings = getPublicSettings();
  const articleId = generateNextArticleId(websiteId);
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO articles (
      article_id, website_id, source_url, source_name, source_type, date_added,
      processing_status, rewrite_mode, rewrite_tone, author, editorial_status, title, publication_date, modified_date,
      created_by, updated_by
    ) VALUES (?, ?, '', 'Manual', 'manual', ?, 'generated', ?, ?, ?, 'draft', ?, ?, ?, ?, ?)
  `).run(
    articleId,
    websiteId,
    now,
    body.rewrite_mode || settings.defaultRewriteMode,
    body.rewrite_tone || settings.editorialStyle,
    (body.author || settings.defaultAuthor || 'Ban Biên Tập').trim(),
    (body.title || '').trim(),
    body.publication_date || now,
    now,
    actorLabel,
    actorLabel
  );
  const { article_id: _a, website_id: _w, id: _id, ...rest } = body;
  const autoSlug = !String(rest.slug || '').trim() && String(body.title || '').trim() ? slugify(String(body.title)) : '';
  const mergedRest: Partial<ArticleRecord> = {
    ...rest,
    ...(autoSlug ? { slug: autoSlug } : {})
  };
  if (Object.keys(mergedRest).length > 0) {
    updateArticleFields(websiteId, articleId, { ...mergedRest, updated_by: actorLabel, modified_date: now });
  } else {
    emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}` });
  }
  recordAuditLog({
    actor,
    action: 'article.create',
    entityType: 'article',
    entityId: articleId,
    websiteId,
    summary: `Tạo bài viết mới ${articleId}${body.title ? `: "${String(body.title).slice(0, 80)}"` : ''}`
  });
  return c.json({ ok: true, article: getArticle(websiteId, articleId) });
});

const USER_EDITABLE_ARTICLE_FIELDS = new Set([
  'source_url',
  'source_name',
  'source_type',
  'rewrite_mode',
  'rewrite_tone',
  'rewrite_count',
  'extracted_text',
  'title',
  'slug',
  'excerpt',
  'blocks_json',
  'category',
  'tags',
  'author',
  'source_attribution_json',
  'editorial_status',
  'seo_title',
  'meta_description',
  'focus_keyphrase',
  'keyphrase_synonyms',
  'canonical',
  'robots_json',
  'og_json',
  'twitter_json',
  'schema_type',
  'breadcrumb_title',
  'featured_image_path',
  'original_image_url',
  'image_filename',
  'image_alt',
  'image_caption',
  'image_credit',
  'candidate_images_json',
  'publication_date',
  'scheduled_at'
]);

function isPathInsideRoot(rootDir: string, targetPath: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

app.patch('/api/websites/:websiteId/articles/:articleId', async (c) => {
  const actor = c.get('user');
  const actorLabel = formatActorLabel(actor);
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  const prev = getArticle(websiteId, articleId);
  const rawFields = (await c.req.json()) as Record<string, unknown>;
  const fields: Partial<ArticleRecord> = {};
  for (const [k, v] of Object.entries(rawFields || {})) {
    if (USER_EDITABLE_ARTICLE_FIELDS.has(k)) {
      (fields as Record<string, unknown>)[k] = v;
    }
  }
  const canApprove = isAuthEnabled()
    ? actor?.role === 'admin' || actor?.role === 'chief_editor'
    : getWorkspaceRole() === 'admin';
  if (!canApprove && fields.editorial_status === 'approved') {
    // Editors submit articles to 'in_review' instead of self-approving for live publish
    fields.editorial_status = 'in_review';
  }
  const patch: Partial<ArticleRecord> = {
    ...fields,
    updated_by: actorLabel,
    modified_date: new Date().toISOString()
  };
  if (fields.editorial_status === 'approved' && canApprove) {
    patch.approved_by = actorLabel;
  }
  updateArticleFields(websiteId, articleId, patch);
  const changedKeys = Object.keys(fields).filter((k) => k !== 'modified_date');
  recordAuditLog({
    actor,
    action: fields.editorial_status === 'approved' && canApprove ? 'article.approve' : 'article.update',
    entityType: 'article',
    entityId: articleId,
    websiteId,
    summary:
      fields.editorial_status === 'approved' && canApprove
        ? `Duyệt bài ${articleId}${prev?.title ? `: "${prev.title.slice(0, 70)}"` : ''}`
        : `Chỉnh sửa bài ${articleId} (${changedKeys.slice(0, 6).join(', ')})`,
    changes: { fields: changedKeys }
  });
  let scheduleSync: { synced: boolean; warning?: string } | undefined;
  if ('scheduled_at' in fields || 'editorial_status' in fields) {
    scheduleSync = await syncArticleScheduleToWorker(websiteId, articleId);
  }
  return c.json({ ok: true, article: getArticle(websiteId, articleId), scheduleSync });
});

app.delete('/api/websites/:websiteId/articles/:articleId', async (c) => {
  const actor = c.get('user');
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  const permanent = c.req.query('permanent') === '1';
  const unpublish = c.req.query('unpublish') === '1';
  const prev = getArticle(websiteId, articleId);

  let unpublishResult: { deletedFromBunny: boolean; cdnPurged: boolean; warning?: string } | undefined;
  if (unpublish && prev && (prev.publish_status === 'PUBLISHED' || prev.editorial_status === 'published')) {
    unpublishResult = await unpublishArticleFromBunny(websiteId, articleId);
  }

  if (permanent) {
    deleteArticle(websiteId, articleId);
  } else {
    softDeleteArticle(websiteId, articleId);
  }
  recordAuditLog({
    actor,
    action: permanent ? 'article.delete_permanent' : unpublish ? 'article.unpublish_trash' : 'article.trash',
    entityType: 'article',
    entityId: articleId,
    websiteId,
    summary: `${permanent ? 'Xóa vĩnh viễn' : unpublish ? 'Gỡ khỏi Bunny Live & chuyển Thùng rác' : 'Chuyển vào Thùng rác'} bài ${articleId}${prev?.title ? `: "${prev.title.slice(0, 70)}"` : ''}`
  });
  return c.json({ ok: true, unpublishResult });
});

app.post('/api/websites/:websiteId/articles/:articleId/extract', async (c) => {
  const opts = (await c.req.json().catch(() => ({}))) as {
    forceRefresh?: boolean;
    useAiVerify?: boolean;
  };
  const res = await extractSourceForArticle(c.req.param('websiteId'), c.req.param('articleId'), opts);
  return c.json({ ok: true, result: res, article: getArticle(c.req.param('websiteId'), c.req.param('articleId')) });
});

app.post('/api/websites/:websiteId/articles/:articleId/generate', async (c) => {
  const actor = c.get('user');
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  const prev = getArticle(websiteId, articleId);
  if (prev && prev.title) {
    saveArticleVersion(prev, 'Trước khi AI Rewrite', formatActorLabel(actor));
  }
  const opts = (await c.req.json().catch(() => ({}))) as {
    rewriteMode?: 'rewrite' | 'keep_source';
    tone?: string;
    isReRewrite?: boolean;
  };
  const res = await generateArticle(websiteId, articleId, opts);
  return c.json({ ok: true, result: res, article: getArticle(websiteId, articleId) });
});

app.post('/api/websites/:websiteId/articles/:articleId/seo', async (c) => {
  const res = await generateSeo(c.req.param('websiteId'), c.req.param('articleId'));
  return c.json({ ok: true, result: res, article: getArticle(c.req.param('websiteId'), c.req.param('articleId')) });
});

app.post('/api/websites/:websiteId/articles/:articleId/validate', (c) => {
  const report = validateArticle(c.req.param('websiteId'), c.req.param('articleId'));
  return c.json({ ok: true, report, article: getArticle(c.req.param('websiteId'), c.req.param('articleId')) });
});

app.get('/api/websites/:websiteId/articles/:articleId/universal-json', (c) => {
  const websiteId = c.req.param('websiteId');
  const articleId = c.req.param('articleId');
  const article = getArticle(websiteId, articleId);
  const site = getWebsite(websiteId);
  if (!article || !site) throw new Error('Không tìm thấy bài viết hoặc website');
  return c.json({ ok: true, json: buildUniversalJson(article, site) });
});

// --- BATCH PUBLISHING & LOGS ---
app.post('/api/publish/batch', async (c) => {
  const actor = c.get('user');
  assertAdmin('Xuất bản Web Live', actor, true);
  const body = (await c.req.json()) as { websiteId: string; articleIds: string[]; runImmediately?: boolean };
  assertWebsiteAccess(actor, body.websiteId);
  const created = createBatch(body.websiteId, body.articleIds);
  const run = body.runImmediately !== false ? await processBatch(created.batchId) : null;
  const actorLabel = formatActorLabel(actor);
  for (const id of body.articleIds || []) {
    try {
      const a = getArticle(body.websiteId, id);
      if (a && (a.publish_status === 'PUBLISHED' || a.editorial_status === 'published')) {
        updateArticleFields(body.websiteId, id, { published_by: actorLabel });
      }
    } catch {
      // non-fatal
    }
  }
  recordAuditLog({
    actor,
    action: 'publish.batch',
    entityType: 'publish_batch',
    entityId: created.batchId,
    websiteId: body.websiteId,
    summary: `Xuất bản ${created.queuedCount} bài lên Web Live (${body.websiteId})`,
    changes: { articleIds: body.articleIds, succeeded: run?.succeeded ?? 0, failed: run?.failed ?? 0 }
  });
  return c.json({ ok: true, created, run });
});

app.post('/api/publish/run', async (c) => {
  assertAdmin('Chạy hàng đợi xuất bản Web Live', c.get('user'), true);
  const body = (await c.req.json().catch(() => ({}))) as { batchId?: string };
  const run = await processBatch(body.batchId);
  return c.json({ ok: true, run });
});

app.post('/api/publish/retry', async (c) => {
  assertAdmin('Thử lại các job xuất bản lỗi', c.get('user'), true);
  const body = (await c.req.json().catch(() => ({}))) as { batchId?: string };
  const res = await retryFailedJobs(body.batchId);
  return c.json({ ok: true, result: res });
});

app.post('/api/publish/cancel', async (c) => {
  assertAdmin('Hủy các job đang chờ', c.get('user'), true);
  const body = (await c.req.json().catch(() => ({}))) as { batchId?: string };
  const cancelled = cancelPendingJobs(body.batchId);
  return c.json({ ok: true, cancelled });
});

app.get('/api/publish/live-progress', (c) => {
  return c.json({ ok: true, progress: getPublishLiveProgress() });
});

app.get('/api/publish/batches', (c) => {
  return c.json({ ok: true, batches: listBatches(), queue: listQueueJobs() });
});

app.get('/api/publish/logs', (c) => {
  return c.json({ ok: true, logs: listPublishLogs(250) });
});

// --- WP & STATIC MIGRATION CENTER ---
app.post('/api/migration/scan', async (c) => {
  const body = (await c.req.json()) as ScanMigrationRequest;
  const result = await scanMigration(body);
  return c.json({ ok: true, ...result });
});

app.post('/api/migration/execute', async (c) => {
  assertAdmin('Thực thi WP / Static Migration', c.get('user'));
  const body = (await c.req.json()) as ExecuteMigrationRequest;
  const result = await executeMigration(body);
  return c.json({ ok: true, result });
});

// --- TEMPLATE STUDIO & LOCAL STATIC BUILDER ---
app.get('/api/templates/:websiteId', (c) => {
  const websiteId = c.req.param('websiteId');
  const template = getWebsiteTemplate(websiteId);
  const workflow = analyzeWebsiteTemplateWorkflow(websiteId);
  const site = getWebsite(websiteId);
  const liveBunnyTemplate = parseWebsiteMetaConfig(site).liveBunnyTemplate || null;
  return c.json({ ok: true, template, workflow, liveBunnyTemplate });
});

app.put('/api/templates/:websiteId', async (c) => {
  assertAdmin('Lưu Template Website', c.get('user'), true);
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as Partial<WebsiteTemplateRecord>;
  const current = getWebsiteTemplate(websiteId);
  const saved = saveWebsiteTemplate({ ...current, ...body, website_id: websiteId });
  const workflow = analyzeWebsiteTemplateWorkflow(websiteId);
  return c.json({ ok: true, template: saved, workflow });
});

app.post('/api/templates/:websiteId/extract', async (c) => {
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as {
    staticFolderPath?: string;
    samplePostRelPath?: string;
    useAi?: boolean;
    source?: 'local' | 'bunny';
  };
  if (body.source === 'bunny') {
    const res = await extractTemplatesFromBunnyStorage(websiteId, {
      samplePostRelPath: body.samplePostRelPath,
      useAi: body.useAi
    });
    return c.json({ ok: true, ...res });
  }
  const folder = (body.staticFolderPath || getWebsiteTemplate(websiteId).static_folder_path || '').trim();
  const res = body.useAi
    ? await extractTemplatesWithAi(websiteId, folder, body.samplePostRelPath)
    : extractTemplatesFromStaticFolder(websiteId, folder, body.samplePostRelPath);
  return c.json({ ok: true, ...res });
});

app.get('/api/templates/:websiteId/preview/:target', (c) => {
  const websiteId = c.req.param('websiteId');
  const raw = c.req.param('target');
  const target = raw === 'home' ? 'home' : raw === 'archive' ? 'archive' : 'post';
  const srcParam = c.req.query('source');
  const preferSource = srcParam === 'bunny' ? 'bunny' : srcParam === 'local' ? 'local' : 'auto';
  const html = renderTemplatePreview(websiteId, target, preferSource);
  return c.html(html);
});

app.post('/api/templates/:websiteId/preview-draft/:target', async (c) => {
  const websiteId = c.req.param('websiteId');
  const raw = c.req.param('target');
  const target = raw === 'home' ? 'home' : raw === 'archive' ? 'archive' : 'post';
  const body = (await c.req.json()) as {
    source?: 'auto' | 'bunny' | 'local';
    draft?: Partial<WebsiteTemplateRecord>;
    article?: Partial<ArticleRecord>;
  };
  const preferSource = body.source === 'bunny' ? 'bunny' : body.source === 'local' ? 'local' : 'auto';
  const html = renderTemplatePreview(websiteId, target, preferSource, body.draft, body.article);
  return c.html(html);
});

// Serves local static assets if present; automatically redirects to Bunny CDN on secondary machines without local static folder!
app.get('/api/templates/:websiteId/static/*', (c) => {
  const websiteId = c.req.param('websiteId');
  const tpl = getWebsiteTemplate(websiteId);
  const site = getWebsite(websiteId);
  const prefix = `/api/templates/${encodeURIComponent(websiteId)}/static/`;
  const rawRel = decodeURIComponent(c.req.path.slice(prefix.length)).replace(/^\/+/, '');

  const fallbackBunnyRedirect = () => {
    const origin = (
      (site?.bunny_storage_zone ? `https://${site.bunny_storage_zone}.b-cdn.net` : '') ||
      site?.preview_url ||
      site?.domain ||
      ''
    )
      .trim()
      .replace(/\/+$/, '');
    if (origin && rawRel) {
      return c.redirect(`${origin}/${rawRel}`, 302);
    }
    return c.text('Static asset not found locally and Bunny CDN not configured', 404);
  };

  if (!tpl.static_folder_path || !fs.existsSync(tpl.static_folder_path)) {
    return fallbackBunnyRedirect();
  }
  const resolvedRoot = path.resolve(tpl.static_folder_path);
  const fullPath = path.resolve(resolvedRoot, rawRel);
  if (!fullPath.startsWith(resolvedRoot) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return fallbackBunnyRedirect();
  }
  const ext = path.extname(fullPath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.json': 'application/json'
  };
  const buf = fs.readFileSync(fullPath);
  return new Response(buf, { headers: { 'Content-Type': mimeMap[ext] || 'application/octet-stream' } });
});

app.post('/api/templates/:websiteId/build-local', async (c) => {
  const res = await buildLocalStaticSite(c.req.param('websiteId'));
  return c.json({ ok: true, build: res });
});

app.post('/api/templates/:websiteId/publish-bunny', async (c) => {
  assertAdmin('Xuất bản Template lên Bunny Live', c.get('user'), true);
  const res = await publishWebsiteTemplateToBunny(c.req.param('websiteId'));
  return c.json({ ok: true, result: res });
});

app.post('/api/templates/:websiteId/auto-fix', (c) => {
  const res = autoFillMissingTemplateSlots(c.req.param('websiteId'));
  return c.json({ ok: true, ...res });
});

app.get('/api/template-presets', (c) => {
  const list = Object.entries(LAYOUT_PRESETS).map(([id, p]) => ({
    id,
    name: p.name,
    description: p.description
  }));
  return c.json({ ok: true, presets: list });
});

app.post('/api/templates/:websiteId/apply-preset', async (c) => {
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as {
    presetId: LayoutPresetId;
    scope: 'both' | 'post_only' | 'grid_only' | 'archive_only' | 'missing_only';
  };
  const res = applyPresetWithStaticShell(websiteId, body.presetId, body.scope || 'missing_only');
  return c.json({ ok: true, ...res });
});

app.post('/api/templates/:websiteId/crawl-url', async (c) => {
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as CrawlTemplateRequest;
  const res = await crawlAndSynthesizeTemplateFromUrl(websiteId, body);
  return c.json({ ok: true, ...res });
});

// --- SAVED TEMPLATE LIBRARY & WEBSITE ASSIGNMENTS ---
app.get('/api/saved-templates', (c) => {
  return c.json({
    ok: true,
    templates: listSavedTemplates(),
    assignments: getWebsiteTemplateAssignments()
  });
});

app.post('/api/saved-templates', async (c) => {
  const body = (await c.req.json()) as {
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
  };
  const saved = saveTemplateToLibrary(body);
  return c.json({ ok: true, template: saved });
});

app.delete('/api/saved-templates/:id', (c) => {
  assertAdmin('Xóa mẫu trong Thư viện Template', c.get('user'));
  deleteSavedTemplate(c.req.param('id'));
  return c.json({ ok: true });
});

app.post('/api/websites/:websiteId/assign-template', async (c) => {
  assertAdmin('Gán Template cho Website', c.get('user'), true);
  const websiteId = c.req.param('websiteId');
  const body = (await c.req.json()) as { templateId: string };
  const template = assignSavedTemplateToWebsite(websiteId, body.templateId);
  const workflow = analyzeWebsiteTemplateWorkflow(websiteId);
  return c.json({ ok: true, template, workflow });
});

// --- INTEGRATED STATICPRESS ENGINE (WP -> STATIC & BUNNY UPLOAD) ---
app.get('/api/staticpress/status', (c) => {
  return c.json({ ok: true, ...getStaticPressStatus() });
});

app.post('/api/staticpress/discover', async (c) => {
  const body = (await c.req.json()) as { siteUrl: string };
  const urls = await discoverWpUrls(body.siteUrl || '');
  return c.json({ ok: true, urls });
});

app.post('/api/staticpress/export', async (c) => {
  assertAdmin('Convert WP sang Static', c.get('user'));
  const body = (await c.req.json()) as StartExportRequest;
  const job = startStaticPressExport(body);
  return c.json({ ok: true, job });
});

app.post('/api/staticpress/bunny-upload', async (c) => {
  assertAdmin('Upload Static lên Bunny', c.get('user'));
  const body = (await c.req.json()) as StartBunnyUploadRequest;
  const job = await startStaticPressBunnyUpload(body);
  return c.json({ ok: true, job });
});

app.post('/api/staticpress/bunny-download', async (c) => {
  assertAdmin('Tải Static từ Bunny về Local', c.get('user'));
  const body = (await c.req.json()) as StartBunnyDownloadRequest;
  const job = await startStaticPressBunnyDownload(body);
  return c.json({ ok: true, job });
});

app.get('/api/staticpress/jobs/:jobId', (c) => {
  const job = getStaticPressJob(c.req.param('jobId'));
  if (!job) return c.json({ ok: false, error: 'Không tìm thấy tiến trình StaticPress.' }, 404);
  return c.json({ ok: true, job });
});

app.post('/api/staticpress/jobs/:jobId/cancel', (c) => {
  const cancelled = cancelStaticPressJob(c.req.param('jobId'));
  return c.json({ ok: true, cancelled });
});

app.post('/api/staticpress/preview/start', async (c) => {
  const body = (await c.req.json()) as { folderPath: string };
  const preview = await startStaticPreviewServer(body.folderPath || '');
  return c.json({ ok: true, preview });
});

app.post('/api/staticpress/preview/stop', async (c) => {
  const preview = await stopStaticPreviewServer();
  return c.json({ ok: true, preview });
});

// Serve production Vite build when running `npm start` or inside Electron
const CLIENT_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

const distDir = path.resolve(process.env.POSTCMS_CLIENT_DIST || path.join(process.cwd(), 'dist'));
if (fs.existsSync(distDir)) {
  app.get('*', (c) => {
    const reqPath = c.req.path || '/';
    if (reqPath.startsWith('/api/')) {
      return c.json({ ok: false, error: `API route not found: ${reqPath}` }, 404);
    }
    const rel = reqPath.replace(/^\/+/, '');
    const candidate = path.resolve(distDir, rel);
    if (rel && isPathInsideRoot(distDir, candidate) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const ext = path.extname(candidate).toLowerCase();
      const body = fs.readFileSync(candidate);
      return c.body(body, 200, {
        'Content-Type': CLIENT_MIME[ext] || 'application/octet-stream'
      });
    }
    const indexPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      return c.html(fs.readFileSync(indexPath, 'utf8'));
    }
    return c.text('PostCMS frontend build not found.', 404);
  });
}

export async function startServer(preferredPort = Number(process.env.PORT || '3000')): Promise<{
  port: number;
  close: () => Promise<void>;
}> {
  const tryListen = (port: number) =>
    new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolve, reject) => {
      const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
        resolve({ server, port: info.port });
      });
      server.once('error', reject);
    });

  let bound: { server: ReturnType<typeof serve>; port: number };
  try {
    bound = await tryListen(preferredPort);
  } catch {
    bound = await tryListen(0);
  }

  const recovered = recoverStuckJobs();
  if (recovered > 0) {
    console.log(`[PostCMS] Recovered ${recovered} stuck publish job(s) from previous shutdown.`);
  }
  pruneOldLogs(90);
  startD1RealtimeSyncLoop();
  startScheduledPublishLoop();
  // Auto-sync live Bunny Pull Zone domain & SSL status in background on startup (if Bunny Account API Key is configured)
  if (getSetting('BUNNY_ACCOUNT_KEY').trim()) {
    void syncAllBunnySitesStatus().catch(() => {
      // non-fatal on offline startup
    });
  }
  console.log(`PostCMS Local Newsroom running at http://127.0.0.1:${bound.port}`);
  return {
    port: bound.port,
    close: async () => {
      stopScheduledPublishLoop();
      stopD1RealtimeSyncLoop();
      await flushD1OutboxSafe(3000);
      stopAllStaticPressProcesses();
      await stopStaticPreviewServer();
      await new Promise<void>((resolve) => bound.server.close(() => resolve()));
    }
  };
}

if (process.env.POSTCMS_NO_AUTOSTART !== '1') {
  void startServer();
}
