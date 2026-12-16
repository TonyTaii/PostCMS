import crypto from 'node:crypto';
import {
  appendPublishLog,
  db,
  getArticle,
  getSetting,
  getWebsite,
  listArticles,
  listQueueJobs,
  listWebsites,
  recalculateBatchStats,
  setSetting,
  updateArticleFields,
  upsertWebsite
} from '../db.js';
import { slugify, type PublishQueueRecord, type WebsiteRecord } from '../types.js';
import fs from 'node:fs';
import { resolveBunnyStorageAccessKey } from './staticpress.js';
import {
  buildLocalStaticSite,
  getArticleMediaCacheRoot,
  getWebsiteTemplate,
  getWebsiteTemplateMeta,
  localizeArticleImagesToStaticFolder,
  renderWebsiteBundleForBunny
} from './templates.js';
import { buildUniversalJson, computeContentHash, validateArticle } from './universal.js';

export function isWorkerStaticBunnySite(site: WebsiteRecord): boolean {
  return site.framework.trim().toLowerCase() === 'static' && site.storage_type.trim().toLowerCase() === 'bunny';
}

function getWorkerConfig() {
  const baseUrl = getSetting('PUBLISHER_WORKER_URL').trim().replace(/\/+$/, '');
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  if (!baseUrl) throw new Error('Chưa cấu hình Static Publisher Worker URL trong Settings.');
  if (!secret || secret.length < 16) throw new Error('Chưa cấu hình Publisher HMAC Secret (>= 16 ký tự) trong Settings.');
  return { baseUrl, secret };
}

let workerClockOffsetSec = 0;

async function syncWorkerClockOffset(baseUrl: string): Promise<boolean> {
  try {
    const resp = await fetch(`${baseUrl}/api/v1/health`);
    if (!resp.ok) return false;
    const data = (await resp.json()) as { server_timestamp_sec?: number; server_time?: string };
    let serverSec = typeof data.server_timestamp_sec === 'number' ? data.server_timestamp_sec : 0;
    if (!serverSec && data.server_time) {
      const ms = Date.parse(data.server_time);
      if (Number.isFinite(ms)) serverSec = Math.floor(ms / 1000);
    }
    if (serverSec > 0) {
      const localSec = Math.floor(Date.now() / 1000);
      workerClockOffsetSec = serverSec - localSec;
      return true;
    }
  } catch {
    // ignore clock sync error
  }
  return false;
}

function signWorkerRequest(method: string, pathname: string, rawBody: string, secret: string) {
  const timestamp = String(Math.floor(Date.now() / 1000) + workerClockOffsetSec);
  const nonce = crypto.randomUUID();
  const signingInput = `${timestamp}.${nonce}.${method.toUpperCase()}.${pathname}.${rawBody}`;
  const signature = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest('hex');
  return {
    'X-Publisher-Timestamp': timestamp,
    'X-Publisher-Nonce': nonce,
    'X-Publisher-Signature': signature
  };
}

export interface PublishLiveProgress {
  active: boolean;
  step: string;
  progress: number;
  detail: string;
  startedAt: number;
  updatedAt: number;
}

let livePublishProgress: PublishLiveProgress = {
  active: false,
  step: '',
  progress: 0,
  detail: '',
  startedAt: 0,
  updatedAt: 0
};

export function getPublishLiveProgress(): PublishLiveProgress {
  return { ...livePublishProgress };
}

function setPublishProgress(step: string, progress: number, detail = '', active = true) {
  const now = Date.now();
  livePublishProgress = {
    active,
    step,
    progress,
    detail,
    startedAt: active ? livePublishProgress.startedAt || now : 0,
    updatedAt: now
  };
}

export async function callPublisherWorker<T>(method: string, pathname: string, bodyObj?: unknown): Promise<T> {
  const cfg = getWorkerConfig();
  const rawBody = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const maxRetries = 2;
  let lastErr: Error | null = null;
  let clockSynced = false;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = signWorkerRequest(method, pathname, rawBody, cfg.secret);
    try {
      const resp = await fetch(`${cfg.baseUrl}${pathname}`, {
        method: method.toUpperCase(),
        headers: { 'Content-Type': 'application/json', ...headers },
        signal: AbortSignal.timeout(30_000),
        ...(rawBody ? { body: rawBody } : {})
      });
      const text = await resp.text();
      let parsed: { ok?: boolean; error?: { code?: string; message?: string; retryable?: boolean } } = {};
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { ok: false, error: { code: 'INVALID_RESPONSE', message: text.slice(0, 300), retryable: resp.status >= 500 } };
      }

      if (resp.ok && parsed.ok) {
        return parsed as T;
      }

      const code = parsed.error?.code || `HTTP_${resp.status}`;
      const msg = parsed.error?.message || `HTTP ${resp.status}: ${text.slice(0, 250)}`;

      // Auto-correct clock drift on Windows/macOS machines across networks
      if (resp.status === 401 && /timestamp/i.test(msg) && !clockSynced) {
        clockSynced = true;
        if (await syncWorkerClockOffset(cfg.baseUrl)) {
          continue;
        }
      }

      const retryable = Boolean(parsed.error?.retryable || resp.status === 429 || resp.status >= 500);
      lastErr = new Error(`[${code}] ${msg}`);
      if (retryable && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, Math.pow(2, attempt + 1) * 1000));
        continue;
      }
      throw lastErr;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries && !lastErr.message.startsWith('[')) {
        await new Promise((r) => setTimeout(r, Math.pow(2, attempt + 1) * 1000));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr || new Error('Worker request failed');
}

export async function checkWorkerHealth() {
  const baseUrl = getSetting('PUBLISHER_WORKER_URL').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Chưa cấu hình Static Publisher Worker URL trong Settings.');
  const resp = await fetch(`${baseUrl}/api/v1/health`);
  if (!resp.ok) throw new Error(`Health check failed (HTTP ${resp.status})`);
  const data = (await resp.json()) as Record<string, unknown>;
  if (typeof data.server_timestamp_sec === 'number') {
    workerClockOffsetSec = data.server_timestamp_sec - Math.floor(Date.now() / 1000);
  }
  return { ...data, local_clock_offset_sec: workerClockOffsetSec };
}

export function buildWorkerWebsitePayload(site: WebsiteRecord) {
  // Cloudflare Worker template registry only contains built-in NEWS01 / NEWS02.
  // Custom Template Studio HTML is overlaid right after publish via publishWebsiteTemplateToBunny().
  const rawTpl = (site.template_id || '').trim().toUpperCase();
  const workerTemplateId = rawTpl === 'NEWS01' || rawTpl === 'NEWS02' ? rawTpl : 'NEWS01';
  return {
    website_id: site.website_id,
    site_name: site.website_name || site.website_id,
    site_url: site.domain || '',
    route_pattern: site.route_pattern || '/news/{slug}',
    template_id: workerTemplateId,
    template_version: site.template_version || '1.0.0',
    bunny_storage_zone: site.bunny_storage_zone || '',
    bunny_region: (site.bunny_region || 'sg').toLowerCase(),
    bunny_pull_zone_id: site.bunny_pull_zone_id || undefined,
    cdn_domain: (site.image_public_base_url || site.domain || '').replace(/\/(images\/posts|media)\/?$/, '')
  };
}

export async function rebuildWebsite(websiteId: string) {
  const site = getWebsite(websiteId);
  if (!site || !isWorkerStaticBunnySite(site)) {
    throw new Error('Rebuild Website chỉ áp dụng cho website Static + Bunny.');
  }
  return callPublisherWorker<{ ok: boolean; rebuild: { published_articles_count: number; uploaded_files: string[] } }>(
    'POST',
    `/api/v1/websites/${encodeURIComponent(websiteId)}/rebuild`,
    { website_id: websiteId, website: buildWorkerWebsitePayload(site) }
  );
}

/**
 * 1-Click Bunny Provisioning using Bunny Account API Key:
 * 1. Creates (or reuses existing) Bunny Storage Zone -> gets Password (AccessKey) directly from API
 * 2. Creates (or reuses existing) Bunny Pull Zone (CDN) linked to that Storage Zone -> gets PullZoneId & *.b-cdn.net
 * 3. Optionally attaches custom hostname
 * 4. Saves Storage AccessKey locally for StaticPress upload AND encrypts/syncs it straight to Cloudflare Worker D1!
 */
export async function provisionBunnyForWebsite(
  websiteId: string,
  opts?: { zoneName?: string; region?: string; customHostname?: string }
) {
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website "${websiteId}".`);

  const accountKey = getSetting('BUNNY_ACCOUNT_KEY').trim();
  if (!accountKey) {
    throw new Error(
      'Chưa cấu hình "Bunny Account API Key" trong tab Cài đặt & Keys. Hãy dán Account API Key (từ Bunny Dashboard → Account Settings → API) để tạo tự động.'
    );
  }

  const rawZone = (opts?.zoneName || site.bunny_storage_zone || site.website_id)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (rawZone.length < 4) {
    throw new Error(`Tên Storage Zone "${rawZone}" quá ngắn (Bunny yêu cầu tối thiểu 4 ký tự a-z, 0-9, -).`);
  }
  const regionCode = (opts?.region || site.bunny_region || 'sg').trim().toUpperCase();

  const bunnyFetch = async <T>(method: string, urlPath: string, body?: unknown): Promise<{ status: number; data: T; text: string }> => {
    const resp = await fetch(`https://api.bunny.net${urlPath}`, {
      method,
      headers: {
        AccessKey: accountKey,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const text = await resp.text();
    let data = {} as T;
    try {
      data = JSON.parse(text) as T;
    } catch {
      // keep empty
    }
    return { status: resp.status, data, text };
  };

  // 1. Check existing Storage Zones first (idempotent!)
  type BunnyStorageZone = { Id: number; Name: string; Password: string; Region: string };
  let storageZone: BunnyStorageZone | undefined;
  let createdStorage = false;

  const listSz = await bunnyFetch<BunnyStorageZone[]>('GET', '/storagezone');
  if (listSz.status === 200 && Array.isArray(listSz.data)) {
    storageZone = listSz.data.find((z) => z.Name?.toLowerCase() === rawZone);
  } else if (listSz.status === 401) {
    throw new Error('Bunny Account API Key không hợp lệ (HTTP 401). Hãy kiểm tra lại trong tab Cài đặt & Keys.');
  }

  if (!storageZone) {
    const createSz = await bunnyFetch<BunnyStorageZone & { Message?: string }>('POST', '/storagezone', {
      Name: rawZone,
      Region: regionCode,
      ReplicationRegions: []
    });
    if (createSz.status !== 200 && createSz.status !== 201) {
      throw new Error(
        `Không tạo được Storage Zone "${rawZone}" (HTTP ${createSz.status}): ${createSz.data?.Message || createSz.text.slice(0, 250)}`
      );
    }
    storageZone = createSz.data;
    createdStorage = true;
  }

  if (!storageZone?.Id || !storageZone?.Password) {
    throw new Error('Bunny API không trả về Id/Password của Storage Zone.');
  }

  // 2. Check existing Pull Zones linked to this StorageZoneId or Name
  type BunnyPullZone = { Id: number; Name: string; StorageZoneId?: number; Hostnames?: Array<{ Value: string }> };
  let pullZone: BunnyPullZone | undefined;
  let createdPullZone = false;

  const listPz = await bunnyFetch<BunnyPullZone[]>('GET', '/pullzone');
  if (listPz.status === 200 && Array.isArray(listPz.data)) {
    pullZone =
      listPz.data.find((p) => p.StorageZoneId === storageZone!.Id) ||
      listPz.data.find((p) => p.Name?.toLowerCase() === rawZone);
  }

  if (!pullZone) {
    const createPz = await bunnyFetch<BunnyPullZone & { Message?: string }>('POST', '/pullzone', {
      Name: rawZone,
      OriginType: 2,
      StorageZoneId: storageZone.Id
    });
    if (createPz.status !== 200 && createPz.status !== 201) {
      throw new Error(
        `Đã tạo Storage Zone "${rawZone}" nhưng lỗi tạo Pull Zone (HTTP ${createPz.status}): ${createPz.data?.Message || createPz.text.slice(0, 250)}`
      );
    }
    pullZone = createPz.data;
    createdPullZone = true;
  }

  const cdnHost =
    pullZone.Hostnames?.find((h) => h.Value.endsWith('.b-cdn.net'))?.Value || `${pullZone.Name || rawZone}.b-cdn.net`;
  const cdnUrl = `https://${cdnHost}`;

  // 3. Optionally attach custom hostname if provided and not a .b-cdn.net domain
  let customHostnameAttached = '';
  let customHostnameNote = '';
  const candidateHost = (opts?.customHostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (candidateHost && !candidateHost.endsWith('.b-cdn.net')) {
    const addHost = await bunnyFetch<{ Message?: string }>('POST', `/pullzone/${pullZone.Id}/addHostname`, {
      Hostname: candidateHost
    });
    if (addHost.status === 200 || addHost.status === 204) {
      customHostnameAttached = candidateHost;
    } else {
      customHostnameNote = `Hostname ${candidateHost}: ${addHost.data?.Message || `HTTP ${addHost.status}`}`;
    }
  }

  // 4. Persist Storage Password locally (for StaticPress full upload) + update Website record + sync encrypted key to Worker D1!
  setSetting(`BUNNY_STORAGE_KEY_${site.website_id}`, storageZone.Password);

  const updatedSite: WebsiteRecord = {
    ...site,
    framework: 'static',
    storage_type: 'bunny',
    bunny_storage_zone: storageZone.Name,
    bunny_region: (storageZone.Region || regionCode).toLowerCase(),
    bunny_pull_zone_id: String(pullZone.Id),
    domain: site.domain || cdnUrl,
    preview_url: site.preview_url || cdnUrl,
    image_public_base_url: site.image_public_base_url || `${(site.domain || cdnUrl).replace(/\/+$/, '')}/media`
  };
  upsertWebsite(updatedSite);

  let workerSync: { synced: boolean; hasKey?: boolean; warning?: string } = { synced: false };
  try {
    const syncRes = await syncWebsiteConfigToWorker(updatedSite, storageZone.Password);
    workerSync = { synced: syncRes.synced, hasKey: syncRes.hasKey };
  } catch (err) {
    workerSync = { synced: false, warning: err instanceof Error ? err.message : String(err) };
  }

  return {
    websiteId: site.website_id,
    storageZone: storageZone.Name,
    storageRegion: updatedSite.bunny_region,
    createdStorage,
    pullZoneId: String(pullZone.Id),
    createdPullZone,
    cdnUrl,
    customHostnameAttached,
    customHostnameNote,
    workerSync
  };
}

export interface BunnyPullZoneHostname {
  id: number;
  value: string;
  isSystemHostname: boolean;
  hasCertificate: boolean;
  forceSSL: boolean;
}

export interface BunnyLiveStatusSnapshot {
  mode: 'custom' | 'default' | 'unconfigured';
  defaultHostname: string;
  defaultUrl: string;
  customDomain: string;
  customDomains: BunnyPullZoneHostname[];
  activeLiveUrl: string;
  hasSsl: boolean;
  forceSsl: boolean;
  syncedAt: string;
}

export interface LiveBunnyTemplateMeta {
  activeTemplateId: string;
  activeTemplateName: string;
  templateMode: string;
  syncedAt: string;
  articleCount: number;
}

export interface WebsiteMetaConfig {
  bunnyLiveStatus?: BunnyLiveStatusSnapshot;
  liveBunnyTemplate?: LiveBunnyTemplateMeta;
  [key: string]: unknown;
}

export function parseWebsiteMetaConfig(site: WebsiteRecord | undefined): WebsiteMetaConfig {
  if (!site?.website_config_json?.trim()) return {};
  try {
    const parsed = JSON.parse(site.website_config_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as WebsiteMetaConfig;
    }
  } catch {
    // ignore malformed json
  }
  return {};
}

export function mergeWebsiteMetaConfig(site: WebsiteRecord, patch: Partial<WebsiteMetaConfig>): WebsiteRecord {
  const current = parseWebsiteMetaConfig(site);
  const merged = { ...current, ...patch };
  return {
    ...site,
    website_config_json: JSON.stringify(merged)
  };
}

export function getWebsiteActiveLiveUrl(site: WebsiteRecord): string {
  const meta = parseWebsiteMetaConfig(site);
  if (meta.bunnyLiveStatus?.activeLiveUrl) {
    return meta.bunnyLiveStatus.activeLiveUrl.replace(/\/+$/, '');
  }
  // For Bunny websites without a synced Bunny API snapshot yet, ALWAYS default to the authoritative *.b-cdn.net URL
  // (never wrongly assume an unverified WordPress source domain is already attached on Bunny!)
  if (site.storage_type === 'bunny') {
    const preview = (site.preview_url || '').trim().replace(/\/+$/, '');
    if (preview && /\.b-cdn\.net/i.test(preview)) return preview;
    if (site.bunny_storage_zone?.trim()) {
      return `https://${site.bunny_storage_zone.trim()}.b-cdn.net`;
    }
  }
  const domain = (site.domain || '').trim().replace(/\/+$/, '');
  if (domain && /^https?:\/\//i.test(domain)) return domain;
  return domain ? `https://${domain}` : '';
}

export function computeArticleLiveUrl(site: WebsiteRecord, slug: string): string {
  const cleanSlug = (slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return '';
  const base = getWebsiteActiveLiveUrl(site).replace(/\/+$/, '');
  if (!base) return '';
  const pattern = (site.route_pattern || '/news/{slug}').trim();
  const rel = pattern.includes('{slug}')
    ? pattern.replace(/\{slug\}/g, cleanSlug)
    : `/${pattern.replace(/^\/+|\/+$/g, '')}/${cleanSlug}`;
  const normalizedRel = `/${rel.replace(/^\/+|\/+$/g, '')}/`;
  return `${base}${normalizedRel}`;
}

export async function reconcileBunnyPublishedArticles(websiteId: string): Promise<{
  checkedLiveSlugs: number;
  updatedArticlesCount: number;
}> {
  const site = getWebsite(websiteId);
  if (!site || site.storage_type !== 'bunny') {
    return { checkedLiveSlugs: 0, updatedArticlesCount: 0 };
  }

  const origins = Array.from(
    new Set(
      [
        site.bunny_storage_zone ? `https://${site.bunny_storage_zone}.b-cdn.net` : '',
        site.preview_url ? site.preview_url.replace(/\/+$/, '') : '',
        getWebsiteActiveLiveUrl(site)
      ].filter((u) => /^https?:\/\//i.test(u))
    )
  );
  if (origins.length === 0) return { checkedLiveSlugs: 0, updatedArticlesCount: 0 };

  const liveSlugs = new Set<string>();
  const bust = `?t=${Date.now()}`;

  // 1. Fetch posts-index.json from Bunny CDN
  for (const origin of origins) {
    try {
      const resp = await fetch(`${origin}/posts-index.json${bust}`, {
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (resp.ok) {
        const data = (await resp.json()) as unknown;
        const list = Array.isArray(data)
          ? data
          : data && typeof data === 'object' && Array.isArray((data as { posts?: unknown[] }).posts)
            ? (data as { posts: unknown[] }).posts
            : [];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as { slug?: string; relPath?: string; url?: string };
          const slug = String(rec.slug || '').trim().toLowerCase();
          if (slug) liveSlugs.add(slug);
          const rel = String(rec.relPath || rec.url || '').trim();
          const m = rel.match(/\/([^/?#]+)\/?$/);
          if (m && m[1]) liveSlugs.add(m[1].toLowerCase());
        }
        if (liveSlugs.size > 0) break;
      }
    } catch {
      // try next origin
    }
  }

  // 2. Also merge slugs from sitemap.xml / post-sitemap.xml
  for (const sitemapFile of ['post-sitemap.xml', 'sitemap.xml']) {
    for (const origin of origins) {
      try {
        const resp = await fetch(`${origin}/${sitemapFile}${bust}`, {
          headers: { 'Cache-Control': 'no-cache' }
        });
        if (!resp.ok) continue;
        const xml = await resp.text();
        const locRe = /<loc>([^<]+)<\/loc>/gi;
        let m: RegExpExecArray | null;
        while ((m = locRe.exec(xml)) !== null) {
          try {
            const u = new URL(m[1].trim());
            const segs = u.pathname.split('/').filter(Boolean);
            const last = segs[segs.length - 1];
            if (last && !/\.(xml|html|json)$/i.test(last)) {
              liveSlugs.add(decodeURIComponent(last).toLowerCase());
            }
          } catch {
            // ignore invalid loc
          }
        }
        break;
      } catch {
        // try next origin
      }
    }
  }

  if (liveSlugs.size === 0) {
    return { checkedLiveSlugs: 0, updatedArticlesCount: 0 };
  }

  const articles = listArticles(websiteId);
  let updatedArticlesCount = 0;
  for (const art of articles) {
    const slugLower = (art.slug || '').trim().toLowerCase();
    if (!slugLower || !liveSlugs.has(slugLower)) continue;
    const liveUrl = computeArticleLiveUrl(site, art.slug);
    const needsUpdate =
      art.publish_status !== 'PUBLISHED' ||
      art.editorial_status !== 'published' ||
      (liveUrl && art.published_url !== liveUrl) ||
      (liveUrl && art.canonical !== liveUrl);
    if (needsUpdate) {
      updateArticleFields(websiteId, art.article_id, {
        editorial_status: 'published',
        publish_status: 'PUBLISHED',
        published_url: liveUrl || art.published_url,
        canonical: liveUrl || art.canonical,
        deployment_status: art.deployment_status || 'bunny_live_verified'
      });
      updatedArticlesCount++;
    }
  }

  return { checkedLiveSlugs: liveSlugs.size, updatedArticlesCount };
}

export function syncPublishedArticleUrlsForWebsite(site: WebsiteRecord): number {
  const articles = listArticles(site.website_id);
  let updated = 0;
  for (const art of articles) {
    if (!art.slug?.trim()) continue;
    const nextUrl = computeArticleLiveUrl(site, art.slug);
    if (!nextUrl) continue;
    const isLive =
      art.publish_status === 'PUBLISHED' ||
      art.editorial_status === 'published' ||
      Boolean(art.published_url?.trim());

    if (isLive) {
      const needsUpdate =
        art.published_url !== nextUrl ||
        art.canonical !== nextUrl ||
        art.publish_status !== 'PUBLISHED';
      if (needsUpdate) {
        updateArticleFields(site.website_id, art.article_id, {
          published_url: nextUrl,
          canonical: nextUrl,
          publish_status: 'PUBLISHED'
        });
        updated++;
      }
    } else if (art.canonical !== nextUrl) {
      // Also keep SEO canonical in sync with active domain (custom domain or default *.b-cdn.net) for draft/approved posts
      updateArticleFields(site.website_id, art.article_id, {
        canonical: nextUrl
      });
      updated++;
    }
  }
  return updated;
}

export interface BunnyPullZoneDomainInfo {
  websiteId: string;
  pullZoneId: string;
  pullZoneName: string;
  defaultHostname: string;
  defaultUrl: string;
  hostnames: BunnyPullZoneHostname[];
  customDomains: BunnyPullZoneHostname[];
  usingCustomDomain: boolean;
  primaryDomain: string;
  activeLiveUrl: string;
  hasSsl: boolean;
  forceSsl: boolean;
  updatedArticlesCount: number;
  syncedAt: string;
}

function getBunnyAccountKeyOrThrow(): string {
  const key = getSetting('BUNNY_ACCOUNT_KEY').trim();
  if (!key) {
    throw new Error('Chưa cấu hình "Bunny Account API Key" trong tab Cài đặt & Keys → Mục 3.');
  }
  return key;
}

async function bunnyAccountRequest<T>(method: string, apiPath: string, body?: unknown) {
  const accountKey = getBunnyAccountKeyOrThrow();
  const resp = await fetch(`https://api.bunny.net${apiPath}`, {
    method,
    headers: {
      AccessKey: accountKey,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const text = await resp.text();
  let data = {} as T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    // non-json response
  }
  return { status: resp.status, data, text };
}

export async function getBunnyPullZoneInfo(websiteId: string): Promise<BunnyPullZoneDomainInfo> {
  const site = getWebsite(websiteId);
  if (!site || site.storage_type !== 'bunny') {
    throw new Error('Chỉ áp dụng cho website dùng Bunny.');
  }
  const pullZoneId = (site.bunny_pull_zone_id || '').trim();
  if (!pullZoneId) {
    throw new Error(`Website "${websiteId}" chưa có Bunny Pull Zone ID. Hãy bấm "Tạo Bunny Auto" trước.`);
  }

  type RawPz = {
    Id: number;
    Name: string;
    Hostnames?: Array<{
      Id: number;
      Value: string;
      IsSystemHostname?: boolean;
      HasCertificate?: boolean;
      ForceSSL?: boolean;
    }>;
    Message?: string;
  };
  const res = await bunnyAccountRequest<RawPz>('GET', `/pullzone/${encodeURIComponent(pullZoneId)}`);
  if (res.status !== 200) {
    throw new Error(`Không đọc được Bunny Pull Zone ${pullZoneId} (HTTP ${res.status}): ${res.data?.Message || res.text.slice(0, 200)}`);
  }

  const hostnames: BunnyPullZoneHostname[] = (res.data.Hostnames || []).map((h) => ({
    id: h.Id,
    value: h.Value,
    isSystemHostname: Boolean(h.IsSystemHostname || h.Value.endsWith('.b-cdn.net')),
    hasCertificate: Boolean(h.HasCertificate),
    forceSSL: Boolean(h.ForceSSL)
  }));
  const defaultHostObj = hostnames.find((h) => h.isSystemHostname) || hostnames[0];
  const defaultHostname = defaultHostObj?.value || `${res.data.Name || site.bunny_storage_zone || websiteId}.b-cdn.net`;
  const defaultUrl = `https://${defaultHostname}`;
  const customDomains = hostnames.filter((h) => !h.isSystemHostname);

  const currentDomainHost = (site.domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  const activeCustom =
    customDomains.find((c) => c.value.toLowerCase() === currentDomainHost && c.hasCertificate) ||
    customDomains.find((c) => c.hasCertificate) ||
    customDomains.find((c) => c.value.toLowerCase() === currentDomainHost) ||
    customDomains[0];

  const usingCustomDomain = Boolean(activeCustom);
  const hasSsl = activeCustom ? Boolean(activeCustom.hasCertificate) : true;
  const forceSsl = activeCustom ? Boolean(activeCustom.forceSSL) : true;
  const activeLiveUrl = activeCustom
    ? `${hasSsl || forceSsl ? 'https' : 'http'}://${activeCustom.value}`
    : defaultUrl;
  const syncedAt = new Date().toISOString();

  const liveSnapshot: BunnyLiveStatusSnapshot = {
    mode: usingCustomDomain ? 'custom' : 'default',
    defaultHostname,
    defaultUrl,
    customDomain: activeCustom?.value || '',
    customDomains,
    activeLiveUrl,
    hasSsl,
    forceSsl,
    syncedAt
  };

  // Auto-sync website domain, preview_url, image_public_base_url, and persisted bunnyLiveStatus
  const nextSite = mergeWebsiteMetaConfig(
    {
      ...site,
      domain: activeLiveUrl,
      preview_url: defaultUrl,
      image_public_base_url: `${activeLiveUrl}/media`
    },
    { bunnyLiveStatus: liveSnapshot }
  );
  upsertWebsite(nextSite);
  try {
    await syncWebsiteConfigToWorker(nextSite);
  } catch {
    // non-fatal
  }
  const reconciled = await reconcileBunnyPublishedArticles(websiteId);
  const updatedArticlesCount = Math.max(syncPublishedArticleUrlsForWebsite(nextSite), reconciled.updatedArticlesCount);

  return {
    websiteId,
    pullZoneId: String(res.data.Id || pullZoneId),
    pullZoneName: res.data.Name || '',
    defaultHostname,
    defaultUrl,
    hostnames,
    customDomains,
    usingCustomDomain,
    primaryDomain: activeLiveUrl,
    activeLiveUrl,
    hasSsl,
    forceSsl,
    updatedArticlesCount,
    syncedAt
  };
}

export async function syncAllBunnySitesStatus() {
  const sites = listWebsites().filter((s) => s.storage_type === 'bunny' && Boolean(s.bunny_pull_zone_id?.trim()));
  const results: Array<{
    websiteId: string;
    ok: boolean;
    activeLiveUrl?: string;
    usingCustomDomain?: boolean;
    hasSsl?: boolean;
    updatedArticlesCount?: number;
    error?: string;
  }> = [];

  for (const s of sites) {
    try {
      const info = await getBunnyPullZoneInfo(s.website_id);
      results.push({
        websiteId: s.website_id,
        ok: true,
        activeLiveUrl: info.activeLiveUrl,
        usingCustomDomain: info.usingCustomDomain,
        hasSsl: info.hasSsl,
        updatedArticlesCount: info.updatedArticlesCount
      });
    } catch (err) {
      results.push({
        websiteId: s.website_id,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
  return results;
}

export async function addBunnyCustomDomain(
  websiteId: string,
  opts: { hostname: string; enableSsl: boolean; setAsPrimaryDomain?: boolean }
) {
  const site = getWebsite(websiteId);
  if (!site || site.storage_type !== 'bunny') {
    throw new Error('Chỉ áp dụng cho website dùng Bunny.');
  }
  const pullZoneId = (site.bunny_pull_zone_id || '').trim();
  if (!pullZoneId) {
    throw new Error(`Website "${websiteId}" chưa có Bunny Pull Zone ID.`);
  }
  const cleanHost = (opts.hostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  if (!cleanHost || !cleanHost.includes('.')) {
    throw new Error('Tên miền Custom Domain không hợp lệ (ví dụ: elysian.vn hoặc www.elysian.vn).');
  }

  const addRes = await bunnyAccountRequest<{ Message?: string }>(
    'POST',
    `/pullzone/${encodeURIComponent(pullZoneId)}/addHostname`,
    { Hostname: cleanHost }
  );
  if (addRes.status !== 200 && addRes.status !== 204 && !String(addRes.data?.Message || '').toLowerCase().includes('already')) {
    throw new Error(`Không thêm được hostname "${cleanHost}" (HTTP ${addRes.status}): ${addRes.data?.Message || addRes.text.slice(0, 200)}`);
  }

  let sslNote = 'Chưa bật SSL/HTTPS (theo lựa chọn của bạn).';
  if (opts.enableSsl) {
    const certRes = await bunnyAccountRequest<{ Message?: string }>(
      'GET',
      `/pullzone/loadFreeCertificate?hostname=${encodeURIComponent(cleanHost)}`
    );
    const forceRes = await bunnyAccountRequest<{ Message?: string }>(
      'POST',
      `/pullzone/${encodeURIComponent(pullZoneId)}/setForceSSL`,
      { Hostname: cleanHost, ForceSSL: true }
    );
    if (certRes.status === 200 || certRes.status === 204) {
      sslNote = `Đã cấp chứng chỉ SSL/HTTPS miễn phí & bật Force SSL (${forceRes.status === 200 || forceRes.status === 204 ? 'OK' : 'chờ kích hoạt'}).`;
    } else {
      sslNote = `Đã gắn domain, nhưng cấp Free SSL báo HTTP ${certRes.status}: ${certRes.data?.Message || 'Hãy trỏ DNS CNAME về trang gốc .b-cdn.net trước rồi bấm Cấp SSL lại.'}`;
    }
  }

  if (opts.setAsPrimaryDomain !== false) {
    const nextDomain = `${opts.enableSsl ? 'https' : 'http'}://${cleanHost}`;
    const updated: WebsiteRecord = {
      ...site,
      domain: nextDomain,
      image_public_base_url: `${nextDomain}/media`
    };
    upsertWebsite(updated);
    try {
      await syncWebsiteConfigToWorker(updated);
    } catch {
      // non-fatal
    }
  }

  const info = await getBunnyPullZoneInfo(websiteId);
  return { info, hostname: cleanHost, sslNote };
}

export async function removeBunnyCustomDomain(websiteId: string, hostname: string) {
  const site = getWebsite(websiteId);
  if (!site || !site.bunny_pull_zone_id) {
    throw new Error('Website chưa có Bunny Pull Zone ID.');
  }
  const cleanHost = (hostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const res = await bunnyAccountRequest<{ Message?: string }>(
    'DELETE',
    `/pullzone/${encodeURIComponent(site.bunny_pull_zone_id)}/removeHostname`,
    { Hostname: cleanHost }
  );
  if (res.status !== 200 && res.status !== 204) {
    throw new Error(`Không xóa được hostname "${cleanHost}" (HTTP ${res.status}): ${res.data?.Message || res.text.slice(0, 200)}`);
  }
  const info = await getBunnyPullZoneInfo(websiteId);
  return { info };
}

export async function updateBunnyDomainSsl(
  websiteId: string,
  opts: { hostname: string; forceSsl: boolean; requestFreeCert?: boolean }
) {
  const site = getWebsite(websiteId);
  if (!site || !site.bunny_pull_zone_id) {
    throw new Error('Website chưa có Bunny Pull Zone ID.');
  }
  const cleanHost = (opts.hostname || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  let certMsg = '';
  if (opts.requestFreeCert) {
    const certRes = await bunnyAccountRequest<{ Message?: string }>(
      'GET',
      `/pullzone/loadFreeCertificate?hostname=${encodeURIComponent(cleanHost)}`
    );
    if (certRes.status === 200 || certRes.status === 204) {
      certMsg = 'Đã cấp chứng chỉ SSL miễn phí thành công.';
    } else {
      certMsg = `Cấp SSL báo HTTP ${certRes.status}: ${certRes.data?.Message || 'Kiểm tra lại DNS CNAME.'}`;
    }
  }
  const forceRes = await bunnyAccountRequest<{ Message?: string }>(
    'POST',
    `/pullzone/${encodeURIComponent(site.bunny_pull_zone_id)}/setForceSSL`,
    { Hostname: cleanHost, ForceSSL: Boolean(opts.forceSsl) }
  );
  if (forceRes.status !== 200 && forceRes.status !== 204) {
    throw new Error(`Cập nhật Force SSL thất bại (HTTP ${forceRes.status}): ${forceRes.data?.Message || forceRes.text.slice(0, 200)}`);
  }
  const info = await getBunnyPullZoneInfo(websiteId);
  return { info, certMsg };
}

export async function purgeWebsiteCache(websiteId: string) {
  const site = getWebsite(websiteId);
  if (!site || site.storage_type !== 'bunny') {
    throw new Error('Purge Cache chỉ áp dụng cho website dùng Bunny.');
  }
  const pullZoneId = (site.bunny_pull_zone_id || '').trim();
  if (!pullZoneId) {
    throw new Error(`Website "${websiteId}" chưa điền "Bunny Pull Zone ID" trong Quản lý Websites.`);
  }

  // Option 1: Direct Bunny CDN Purge if BUNNY_ACCOUNT_KEY is saved in Local CMS Settings
  const localBunnyAccountKey = getSetting('BUNNY_ACCOUNT_KEY').trim();
  if (localBunnyAccountKey) {
    const resp = await fetch(`https://api.bunny.net/pullzone/${encodeURIComponent(pullZoneId)}/purgeCache`, {
      method: 'POST',
      headers: { AccessKey: localBunnyAccountKey }
    });
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`Bunny Purge Cache thất bại (HTTP ${resp.status}): ${txt.slice(0, 200)}`);
    }
    return { ok: true, website_id: websiteId, pull_zone_id: pullZoneId, purged: true, via: 'direct_bunny' };
  }

  // Option 2: Proxy through Cloudflare Worker (uses BUNNY_ACCOUNT_API_KEY secret on Worker)
  const res = await callPublisherWorker<{ ok: boolean; website_id: string; pull_zone_id: string; purged: boolean }>(
    'POST',
    `/api/v1/websites/${encodeURIComponent(websiteId)}/purge-cache`,
    { pull_zone_id: pullZoneId, website: buildWorkerWebsitePayload(site) }
  );
  return { ...res, via: 'cloudflare_worker' };
}

/**
 * Re-renders ALL approved/published articles + Homepage Grid + sitemap.xml using the website's
 * active Template Studio template and uploads them straight to Bunny Storage + purges Bunny CDN!
 */
async function uploadSingleFileDirectToBunny(
  endpoint: string,
  accessKey: string,
  relPath: string,
  body: Buffer,
  contentType: string
): Promise<void> {
  const cleanRel = relPath.replace(/^\/+/, '');
  const url = `${endpoint}/${cleanRel.split('/').map((s) => encodeURIComponent(s)).join('/')}`;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const resp = await fetch(url, {
        method: 'PUT',
        signal: controller.signal,
        headers: {
          AccessKey: accessKey,
          'Content-Type': contentType || 'application/octet-stream'
        },
        body: new Uint8Array(body)
      });
      if (resp.ok) return;
      const errText = await resp.text().catch(() => '');
      const err = new Error(`Bunny PUT ${cleanRel} thất bại (HTTP ${resp.status}): ${errText.slice(0, 160)}`);
      if ((resp.status === 429 || resp.status >= 500) && attempt < 2) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
        continue;
      }
      throw err;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error(`Upload ${cleanRel} thất bại`);
}

export async function publishWebsiteTemplateToBunny(websiteId: string, onlyArticleIds?: string[]) {
  const site = getWebsite(websiteId);
  if (!site || !isWorkerStaticBunnySite(site)) {
    throw new Error('Chỉ áp dụng cho website Static + Bunny.');
  }

  const zone = (site.bunny_storage_zone || '').trim();
  if (!zone) {
    throw new Error(`Website "${websiteId}" chưa cấu hình Bunny Storage Zone.`);
  }
  const accessKey = await resolveBunnyStorageAccessKey(websiteId, zone);
  if (!accessKey) {
    throw new Error(
      `Thiếu Bunny Storage AccessKey cho "${websiteId}". Hãy nhập Bunny Account API Key / Storage Key trong Cài đặt hoặc nhập lại Mã mời Workspace.`
    );
  }
  const region = (site.bunny_region || 'sg').trim().toLowerCase();
  const host = !region || region === 'de' ? 'storage.bunnycdn.com' : `${region}.storage.bunnycdn.com`;
  const endpoint = `https://${host}/${zone}`;

  const bundle = renderWebsiteBundleForBunny(websiteId, onlyArticleIds);
  const files = bundle.files;
  let totalUploaded = 0;

  // Direct parallel upload from local-cms to Bunny Storage (concurrency = 6)
  const concurrency = 6;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, files.length)) }, async () => {
    while (cursor < files.length) {
      const idx = cursor++;
      const f = files[idx];
      const buf = f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : Buffer.from(f.content, 'utf8');
      await uploadSingleFileDirectToBunny(endpoint, accessKey, f.path, buf, f.contentType);
      totalUploaded++;
    }
  });
  await Promise.all(workers);

  // Mark all uploaded approved/published articles as PUBLISHED with authoritative live URL so D1 sync propagates across all machines
  const nowIso = new Date().toISOString();
  const targetIdSet = onlyArticleIds && onlyArticleIds.length > 0 ? new Set(onlyArticleIds) : null;
  const siteArticles = listArticles(websiteId);
  let markedPublishedCount = 0;
  for (const art of siteArticles) {
    if (!art.slug?.trim()) continue;
    if (art.editorial_status !== 'approved' && art.editorial_status !== 'published') continue;
    if (targetIdSet && !targetIdSet.has(art.article_id)) continue;
    const liveUrl = computeArticleLiveUrl(site, art.slug);
    const needsMark =
      art.publish_status !== 'PUBLISHED' ||
      art.editorial_status !== 'published' ||
      (liveUrl && art.published_url !== liveUrl);
    if (needsMark) {
      updateArticleFields(websiteId, art.article_id, {
        editorial_status: 'published',
        publish_status: 'PUBLISHED',
        deployment_status: 'bunny_direct',
        published_url: liveUrl || art.published_url,
        canonical: liveUrl || art.canonical,
        publication_date: art.publication_date || nowIso,
        modified_date: nowIso
      });
      markedPublishedCount++;
    }
  }

  // Record which template is currently LIVE on Bunny (synced via D1 in website_config_json)
  const tplRecord = getWebsiteTemplate(websiteId);
  const tplMeta = getWebsiteTemplateMeta(websiteId);
  const updatedSiteWithTpl = mergeWebsiteMetaConfig(getWebsite(websiteId) || site, {
    liveBunnyTemplate: {
      activeTemplateId: tplMeta.active_template_id || tplRecord.active_template_id || 'CUSTOM',
      activeTemplateName: tplMeta.active_template_name || tplRecord.template_mode || 'Custom',
      templateMode: tplRecord.template_mode || 'custom_wp',
      syncedAt: nowIso,
      articleCount: bundle.articleCount
    }
  });
  upsertWebsite(updatedSiteWithTpl);

  // Purge Bunny CDN directly if BUNNY_ACCOUNT_KEY is present; fall back to Worker purge only if needed
  let cdnPurged = false;
  if (site.bunny_pull_zone_id) {
    try {
      await purgeWebsiteCache(websiteId);
      cdnPurged = true;
    } catch {
      // non-fatal warning
    }
  }

  appendPublishLog({
    article_id: 'TEMPLATE-SYNC',
    website_id: websiteId,
    storage_type: 'bunny_direct',
    commit_sha: `TPL-${Date.now()}`,
    published_files: `${totalUploaded} files (${bundle.articleCount} articles)`,
    image_files: '',
    publication_time: nowIso,
    deployment_result: 'PUBLISHED',
    error_details: '',
    batch_id: '',
    job_id: 'TEMPLATE-SYNC',
    action: 'template_publish',
    article_url: getWebsiteActiveLiveUrl(updatedSiteWithTpl)
  });

  return {
    websiteId,
    articleCount: bundle.articleCount,
    uploadedCount: totalUploaded,
    markedPublishedCount,
    cdnPurged
  };
}

export async function syncWebsiteConfigToWorker(site: WebsiteRecord, bunnyStorageKey?: string) {
  if (!isWorkerStaticBunnySite(site)) return { synced: false, reason: 'not_static_bunny' };
  const baseUrl = getSetting('PUBLISHER_WORKER_URL').trim();
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  if (!baseUrl || secret.length < 16) {
    return { synced: false, reason: 'worker_not_configured' };
  }

  const payload = buildWorkerWebsitePayload(site);
  const res = await callPublisherWorker<{ ok: boolean; has_bunny_storage_key: boolean }>(
    'PUT',
    `/api/v1/websites/${encodeURIComponent(site.website_id)}/config`,
    {
      ...payload,
      ...(bunnyStorageKey && bunnyStorageKey.trim() ? { bunny_storage_key: bunnyStorageKey.trim() } : {})
    }
  );
  return { synced: true, hasKey: res.has_bunny_storage_key };
}

export async function unpublishArticleFromBunny(
  websiteId: string,
  articleId: string
): Promise<{ deletedFromBunny: boolean; cdnPurged: boolean; warning?: string }> {
  const site = getWebsite(websiteId);
  const article = getArticle(websiteId, articleId);
  if (!site || !article) return { deletedFromBunny: false, cdnPurged: false };
  if (!isWorkerStaticBunnySite(site)) {
    return { deletedFromBunny: false, cdnPurged: false, warning: 'Website không dùng Bunny Static.' };
  }
  const zone = (site.bunny_storage_zone || '').trim();
  const accessKey = zone ? await resolveBunnyStorageAccessKey(websiteId, zone) : '';
  if (!zone || !accessKey) {
    return { deletedFromBunny: false, cdnPurged: false, warning: 'Thiếu Bunny Storage Key nên chưa xóa được file HTML trên Bunny.' };
  }

  const region = (site.bunny_region || 'sg').trim().toLowerCase();
  const host = !region || region === 'de' ? 'storage.bunnycdn.com' : `${region}.storage.bunnycdn.com`;
  const slug = (article.slug || '').trim();
  let deletedFromBunny = false;

  if (slug) {
    const relPath = (site.route_pattern || '/news/{slug}')
      .replace('{slug}', slug)
      .replace('{category}', slugify(article.category || 'tin-tuc') || 'tin-tuc')
      .replace(/^\/+|\/+$/g, '');
    const deleteUrl = `https://${host}/${zone}/${relPath}/index.html`;
    try {
      const resp = await fetch(deleteUrl, {
        method: 'DELETE',
        headers: { AccessKey: accessKey }
      });
      if (resp.ok || resp.status === 404) {
        deletedFromBunny = true;
      }
    } catch (err) {
      return {
        deletedFromBunny: false,
        cdnPurged: false,
        warning: `Không thể xóa file HTML trên Bunny: ${err instanceof Error ? err.message : String(err)}`
      };
    }
  }

  // Mark unpublished locally first, then rebuild index/archive/sitemap + purge CDN
  updateArticleFields(websiteId, articleId, {
    publish_status: '',
    editorial_status: 'draft',
    published_url: ''
  });

  let cdnPurged = false;
  try {
    const res = await publishWebsiteTemplateToBunny(websiteId, []);
    cdnPurged = res.cdnPurged;
  } catch {
    // non-fatal if rebuild fails; at least HTML file is deleted
  }
  return { deletedFromBunny, cdnPurged };
}

export async function deleteBunnyResourcesForWebsite(site: WebsiteRecord): Promise<{
  deletedPullZone: boolean;
  deletedStorageZone: boolean;
  warnings: string[];
}> {
  const warnings: string[] = [];
  let deletedPullZone = false;
  let deletedStorageZone = false;

  const accountKey = getSetting('BUNNY_ACCOUNT_KEY').trim();
  if (!accountKey) {
    warnings.push('Chưa cấu hình Bunny Account API Key trong Cài đặt nên không thể xóa Storage Zone / Pull Zone trên Bunny.net.');
    return { deletedPullZone, deletedStorageZone, warnings };
  }

  // 1. Delete Pull Zone CDN first (must be removed before or independently of Storage Zone)
  const pullZoneId = (site.bunny_pull_zone_id || '').trim();
  if (pullZoneId) {
    try {
      const resp = await fetch(`https://api.bunny.net/pullzone/${encodeURIComponent(pullZoneId)}`, {
        method: 'DELETE',
        headers: { AccessKey: accountKey, Accept: 'application/json' }
      });
      if (resp.ok || resp.status === 404) {
        deletedPullZone = true;
      } else {
        const txt = await resp.text().catch(() => '');
        warnings.push(`Xóa Bunny Pull Zone #${pullZoneId} thất bại (HTTP ${resp.status}): ${txt.slice(0, 140)}`);
      }
    } catch (err) {
      warnings.push(`Lỗi kết nối xóa Bunny Pull Zone #${pullZoneId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Lookup & delete Storage Zone by name
  const storageZoneName = (site.bunny_storage_zone || '').trim();
  if (storageZoneName) {
    try {
      const listResp = await fetch('https://api.bunny.net/storagezone', {
        headers: { AccessKey: accountKey, Accept: 'application/json' }
      });
      if (!listResp.ok) {
        warnings.push(`Không thể tra cứu danh sách Storage Zone trên Bunny (HTTP ${listResp.status}).`);
      } else {
        const zones = (await listResp.json()) as Array<{ Id?: number; Name?: string; Deleted?: boolean }>;
        const target = (Array.isArray(zones) ? zones : []).find(
          (z) => !z.Deleted && String(z.Name || '').toLowerCase() === storageZoneName.toLowerCase()
        );
        if (!target?.Id) {
          deletedStorageZone = true; // Already absent on Bunny
        } else {
          const delResp = await fetch(`https://api.bunny.net/storagezone/${encodeURIComponent(String(target.Id))}`, {
            method: 'DELETE',
            headers: { AccessKey: accountKey, Accept: 'application/json' }
          });
          if (delResp.ok || delResp.status === 404) {
            deletedStorageZone = true;
          } else {
            const txt = await delResp.text().catch(() => '');
            warnings.push(`Xóa Bunny Storage Zone "${storageZoneName}" thất bại (HTTP ${delResp.status}): ${txt.slice(0, 140)}`);
          }
        }
      }
    } catch (err) {
      warnings.push(`Lỗi kết nối xóa Bunny Storage Zone "${storageZoneName}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { deletedPullZone, deletedStorageZone, warnings };
}

export async function deleteWebsiteConfigOnWorker(websiteId: string) {
  const baseUrl = getSetting('PUBLISHER_WORKER_URL').trim();
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  if (!baseUrl || secret.length < 16) return;
  try {
    await callPublisherWorker('DELETE', `/api/v1/websites/${encodeURIComponent(websiteId)}/config`);
  } catch {
    // Ignore if Worker is unreachable on local delete
  }
}

const activePublishWebsites = new Set<string>();

export function isWebsitePublishing(websiteId: string): boolean {
  return activePublishWebsites.has(websiteId);
}

/**
 * Crash recovery on server startup: any jobs left in SENDING/PROCESSING/UPLOADING
 * from an abrupt shutdown/crash are transitioned to FAILED so users can immediately Retry.
 */
export function recoverStuckJobs(): number {
  const stuck = db
    .prepare("SELECT job_id, batch_id, website_id, article_id FROM publish_queue WHERE status IN ('SENDING', 'PROCESSING', 'UPLOADING')")
    .all() as Array<{ job_id: string; batch_id: string; website_id: string; article_id: string }>;
  if (stuck.length === 0) return 0;

  const nowIso = new Date().toISOString();
  const reason = 'Ứng dụng bị đóng đột ngột giữa lúc xuất bản — bấm Thử lại (Retry) để tiếp tục.';
  const touchedBatches = new Set<string>();
  for (const s of stuck) {
    db.prepare('UPDATE publish_queue SET status = ?, error_message = ?, completed_at = ? WHERE job_id = ?').run(
      'FAILED',
      reason,
      nowIso,
      s.job_id
    );
    updateArticleFields(s.website_id, s.article_id, {
      publish_status: 'FAILED',
      last_publish_error: reason
    });
    touchedBatches.add(s.batch_id);
  }
  for (const bid of touchedBatches) {
    recalculateBatchStats(bid);
  }
  return stuck.length;
}

export function createBatch(websiteId: string, articleIds: string[]) {
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website ${websiteId}`);

  const activeJobs = db
    .prepare("SELECT article_id FROM publish_queue WHERE website_id = ? AND status IN ('QUEUED', 'SENDING', 'RETRYING')")
    .all(websiteId) as Array<{ article_id: string }>;
  const activeArticleSet = new Set(activeJobs.map((j) => j.article_id));

  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const batchId = `BATCH-${stamp}-${Math.floor(Math.random() * 900 + 100)}`;

  const queued: Array<{ jobId: string; articleId: string; action: string; contentHash: string }> = [];
  const skipped: string[] = [];
  const seenSlugs = new Set<string>();

  for (const articleId of articleIds) {
    const row = getArticle(websiteId, articleId);
    if (!row) continue;

    if (activeArticleSet.has(articleId)) {
      skipped.push(`${articleId}: Đang có job xuất bản hoạt động (QUEUED/SENDING), bỏ qua để tránh trùng`);
      continue;
    }

    if (row.editorial_status !== 'approved' && row.editorial_status !== 'published') {
      skipped.push(`${articleId}: Editorial Status phải là "approved" (hiện tại: ${row.editorial_status})`);
      continue;
    }

    const val = validateArticle(websiteId, articleId);
    if (!val.canPublish) {
      skipped.push(`${articleId}: Có ${val.summary.errors} lỗi Validation ERROR`);
      continue;
    }

    const json = buildUniversalJson(row, site);
    if (seenSlugs.has(json.content.slug)) {
      skipped.push(`${articleId}: Trùng slug "${json.content.slug}" trong cùng Batch`);
      continue;
    }
    seenSlugs.add(json.content.slug);

    const contentHash = computeContentHash(json);
    const action = row.publish_status === 'PUBLISHED' ? 'update' : 'publish';
    const jobId = `JOB-${batchId.replace(/^BATCH-/, '')}-${String(queued.length + 1).padStart(3, '0')}`;
    queued.push({ jobId, articleId, action, contentHash });
  }

  if (queued.length === 0) {
    throw new Error(`Không có bài nào đủ điều kiện tạo Batch.\n${skipped.join('\n')}`);
  }

  const insertJob = db.prepare(`
    INSERT INTO publish_queue (job_id, batch_id, article_id, website_id, action, status, attempts, worker_job_id, error_message, created_at, completed_at)
    VALUES (?, ?, ?, ?, ?, 'QUEUED', 0, '', '', ?, '')
  `);

  for (const q of queued) {
    insertJob.run(q.jobId, batchId, q.articleId, websiteId, q.action, now.toISOString());
    updateArticleFields(websiteId, q.articleId, {
      publish_status: 'QUEUED',
      content_hash: q.contentHash,
      last_job_id: q.jobId,
      last_publish_error: ''
    });
  }

  recalculateBatchStats(batchId);
  return { batchId, queuedCount: queued.length, skipped };
}

export async function processBatch(optionalBatchId?: string) {
  const pending = listQueueJobs(optionalBatchId).filter((j) => j.status === 'QUEUED' || j.status === 'RETRYING');
  if (pending.length === 0) {
    return {
      processed: 0,
      succeeded: 0,
      failed: 0,
      finalizedWebsites: [] as string[],
      localSyncedWebsites: [] as string[],
      cdnPurgedWebsites: [] as string[],
      finalizeWarnings: [] as string[]
    };
  }

  const batchWebsiteIds = [...new Set(pending.map((j) => j.website_id))];
  const busySites = batchWebsiteIds.filter((wid) => activePublishWebsites.has(wid));
  if (busySites.length > 0) {
    throw new Error(
      `Website "${busySites.join(', ')}" đang có tiến trình xuất bản khác đang chạy. Vui lòng chờ hoàn tất trước khi bấm Publish lần nữa.`
    );
  }
  for (const wid of batchWebsiteIds) activePublishWebsites.add(wid);

  interface StagedBunnyJob {
    job: (typeof pending)[number];
    articleUrl: string;
    uploadedFiles: string[];
    contentHash: string;
  }

  const touched = new Map<string, Set<string>>();
  const stagedBunnyJobs = new Map<string, StagedBunnyJob[]>();
  const imageWarningsBySite = new Map<string, string[]>();
  let succeeded = 0;
  let failed = 0;
  livePublishProgress.startedAt = Date.now();
  setPublishProgress('Bước 1/4: Chuẩn bị & tối ưu ảnh bài viết', 12, `${pending.length} bài trong hàng đợi`);

  const markJobFailedNow = (job: (typeof pending)[number], msg: string) => {
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE publish_queue SET status = ?, error_message = ?, completed_at = ? WHERE job_id = ?').run(
      'FAILED',
      msg,
      nowIso,
      job.job_id
    );
    updateArticleFields(job.website_id, job.article_id, {
      publish_status: 'FAILED',
      last_publish_error: msg,
      last_job_id: job.job_id
    });
    appendPublishLog({
      article_id: job.article_id,
      website_id: job.website_id,
      storage_type: 'bunny_direct',
      commit_sha: job.job_id,
      published_files: '',
      image_files: '',
      publication_time: nowIso,
      deployment_result: 'FAILED',
      error_details: msg,
      batch_id: job.batch_id,
      job_id: job.job_id,
      action: job.action,
      article_url: ''
    });
    recalculateBatchStats(job.batch_id);
  };

  try {
    for (let jobIdx = 0; jobIdx < pending.length; jobIdx++) {
      const job = pending[jobIdx];
      if (!touched.has(job.batch_id)) touched.set(job.batch_id, new Set());
      touched.get(job.batch_id)!.add(job.website_id);

      const attempts = job.attempts + 1;
      db.prepare('UPDATE publish_queue SET status = ?, attempts = ? WHERE job_id = ?').run('SENDING', attempts, job.job_id);
      updateArticleFields(job.website_id, job.article_id, { publish_status: 'SENDING' });
      const jobPct = 15 + Math.round(((jobIdx + 1) / Math.max(1, pending.length)) * 30);
      setPublishProgress(
        `Bước 1/4: Đang tải ảnh & xử lý bài ${job.article_id} (${jobIdx + 1}/${pending.length})`,
        jobPct,
        job.website_id
      );

      try {
        const site = getWebsite(job.website_id);
        const article = getArticle(job.website_id, job.article_id);
        if (!site || !article) throw new Error('Không tìm thấy cấu hình website hoặc bài viết.');

        let localizedArticle = article;
        if (isWorkerStaticBunnySite(site)) {
          const mediaRoot = getArticleMediaCacheRoot(site.website_id);
          const loc = await localizeArticleImagesToStaticFolder(article, site, mediaRoot);
          localizedArticle = loc.article;
          if (loc.warnings.length > 0) {
            imageWarningsBySite.set(site.website_id, [
              ...(imageWarningsBySite.get(site.website_id) || []),
              ...loc.warnings
            ]);
          }
        }

        const universalJson = buildUniversalJson(localizedArticle, site);
        const contentHash = computeContentHash(universalJson);

        if (isWorkerStaticBunnySite(site)) {
          const zone = (site.bunny_storage_zone || '').trim();
          if (!zone) {
            throw new Error(`Website "${site.website_id}" chưa cấu hình Bunny Storage Zone.`);
          }
          const accessKey = await resolveBunnyStorageAccessKey(site.website_id, zone);
          if (!accessKey) {
            throw new Error(
              `Thiếu Bunny Storage AccessKey cho "${site.website_id}". Hãy nhập Bunny Account API Key hoặc Storage Key trong Cài đặt.`
            );
          }
          const domain = (site.domain || '').replace(/\/+$/, '');
          const relPath = universalJson.seo.canonical && domain && universalJson.seo.canonical.startsWith(domain)
            ? universalJson.seo.canonical.slice(domain.length)
            : `/${(site.route_pattern || '/news/{slug}').replace('{slug}', universalJson.content.slug).replace('{category}', universalJson.content.category?.slug || 'tin-tuc').replace(/^\/+|\/+$/g, '')}/`;
          const articleUrl = domain ? `${domain}${relPath.startsWith('/') ? relPath : `/${relPath}`}` : relPath;

          // IMPORTANT (PUB-01): Defer markJobSuccess until publishWebsiteTemplateToBunny succeeds!
          const stageKey = `${job.batch_id}::${job.website_id}`;
          const list = stagedBunnyJobs.get(stageKey) || [];
          list.push({
            job,
            articleUrl,
            uploadedFiles: [`${relPath.replace(/^\/+|\/+$/g, '')}/index.html`],
            contentHash
          });
          stagedBunnyJobs.set(stageKey, list);
        } else if (site.storage_type === 'github') {
          const gh = await publishToGitHub(site, universalJson);
          markJobSuccess(job, {
            workerJobId: gh.commitSha,
            articleUrl: `${site.domain.replace(/\/+$/, '')}/news/${universalJson.content.slug}/`,
            uploadedFiles: [gh.filePath],
            contentHash,
            storageType: 'github',
            deploymentStatus: 'committed_to_github'
          });
          succeeded++;
        } else {
          throw new Error(`Storage type "${site.storage_type}" / framework "${site.framework}" chưa hỗ trợ batch.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        markJobFailedNow(job, msg);
        failed++;
      }
    }

    // Finalize ONCE per touched (batchId, websiteId) for Static+Bunny sites
    const finalizedWebsites: string[] = [];
    const localSyncedWebsites: string[] = [];
    const cdnPurgedWebsites: string[] = [];
    const finalizeWarnings: string[] = [];

    for (const [batchId, siteIds] of touched.entries()) {
      for (const websiteId of siteIds) {
        const site = getWebsite(websiteId);
        if (!site || !isWorkerStaticBunnySite(site)) continue;
        const stageKey = `${batchId}::${websiteId}`;
        const staged = stagedBunnyJobs.get(stageKey) || [];
        if (staged.length === 0) continue;
        const stagedIds = staged.map((s) => s.job.article_id);

        const tpl = getWebsiteTemplate(websiteId);
        if (tpl.static_folder_path && fs.existsSync(tpl.static_folder_path)) {
          setPublishProgress(
            `Bước 2/4: Đang đồng bộ nhanh thư mục Static Local (${websiteId})`,
            55,
            `${stagedIds.length} bài mới`
          );
          try {
            await buildLocalStaticSite(websiteId, stagedIds);
            localSyncedWebsites.push(websiteId);
          } catch (localErr) {
            finalizeWarnings.push(
              `[${websiteId}] Đồng bộ Local Static lỗi (vẫn tiếp tục đẩy Bunny): ${localErr instanceof Error ? localErr.message : String(localErr)}`
            );
          }
        }

        try {
          setPublishProgress(
            `Bước 3/4: Đang đẩy HTML, ảnh & Sitemap lên Bunny Storage (${websiteId})`,
            74,
            `${stagedIds.length} bài viết`
          );
          const tplRes = await publishWebsiteTemplateToBunny(websiteId, stagedIds);
          setPublishProgress(`Bước 4/4: Hoàn tất Bunny Storage & Xóa Cache CDN (${websiteId})`, 95, `${tplRes.uploadedCount} files`);
          if (tplRes.cdnPurged) {
            cdnPurgedWebsites.push(websiteId);
          } else {
            finalizeWarnings.push(`[${websiteId}] Đã đẩy file lên Bunny Storage nhưng chưa xóa được Cache CDN (kiểm tra Bunny Account Key / Pull Zone ID).`);
          }
          finalizedWebsites.push(websiteId);

          // ONLY NOW mark staged jobs & articles as PUBLISHED!
          for (const st of staged) {
            markJobSuccess(st.job, {
              workerJobId: st.job.job_id,
              articleUrl: st.articleUrl,
              uploadedFiles: st.uploadedFiles,
              contentHash: st.contentHash,
              storageType: 'bunny_direct',
              deploymentStatus: 'published_direct_bunny'
            });
            succeeded++;
          }

          const siteImgWarnings = imageWarningsBySite.get(websiteId) || [];
          for (const w of siteImgWarnings) {
            finalizeWarnings.push(`${w} (đã giữ link ảnh gốc để bài vẫn xuất bản)`);
          }

          appendPublishLog({
            article_id: 'BATCH-FINALIZE',
            website_id: websiteId,
            storage_type: 'bunny_direct',
            commit_sha: batchId,
            published_files: `${tplRes.uploadedCount} files (${stagedIds.length} bài mới + index/archive/sitemap)`,
            image_files: '',
            publication_time: new Date().toISOString(),
            deployment_result: 'FINALIZED',
            error_details: siteImgWarnings.join(' | '),
            batch_id: batchId,
            job_id: `FINALIZE-${websiteId}`,
            action: 'finalize',
            article_url: site.domain
          });
        } catch (finErr) {
          const errMsg = finErr instanceof Error ? finErr.message : String(finErr);
          finalizeWarnings.push(`[${websiteId}] Đẩy trực tiếp Bunny/Purge CDN lỗi: ${errMsg}`);
          // Mark ALL staged jobs for this website FAILED so user sees true state & can Retry!
          for (const st of staged) {
            markJobFailedNow(st.job, `Upload Bunny thất bại: ${errMsg}`);
            failed++;
          }
          appendPublishLog({
            article_id: 'BATCH-FINALIZE',
            website_id: websiteId,
            storage_type: 'bunny_direct',
            commit_sha: batchId,
            published_files: '',
            image_files: '',
            publication_time: new Date().toISOString(),
            deployment_result: 'FINALIZE_FAILED',
            error_details: errMsg,
            batch_id: batchId,
            job_id: `FINALIZE-${websiteId}`,
            action: 'finalize',
            article_url: ''
          });
        }
      }
    }

    setPublishProgress('Hoàn tất xuất bản!', 100, '', false);

    return {
      processed: pending.length,
      succeeded,
      failed,
      finalizedWebsites,
      localSyncedWebsites,
      cdnPurgedWebsites,
      finalizeWarnings
    };
  } finally {
    for (const wid of batchWebsiteIds) activePublishWebsites.delete(wid);
    setPublishProgress('', 0, '', false);
  }
}

function markJobSuccess(
  job: PublishQueueRecord,
  info: {
    workerJobId: string;
    articleUrl: string;
    uploadedFiles: string[];
    contentHash: string;
    storageType: string;
    deploymentStatus: string;
  }
) {
  const nowIso = new Date().toISOString();
  db.prepare(
    'UPDATE publish_queue SET status = ?, worker_job_id = ?, error_message = ?, completed_at = ? WHERE job_id = ?'
  ).run('PUBLISHED', info.workerJobId, '', nowIso, job.job_id);

  updateArticleFields(job.website_id, job.article_id, {
    editorial_status: 'published',
    publication_date: nowIso,
    modified_date: nowIso,
    last_commit_id: info.workerJobId,
    deployment_status: info.deploymentStatus,
    publish_status: 'PUBLISHED',
    published_url: info.articleUrl,
    content_hash: info.contentHash,
    last_publish_error: '',
    last_job_id: job.job_id
  });

  appendPublishLog({
    article_id: job.article_id,
    website_id: job.website_id,
    storage_type: info.storageType,
    commit_sha: info.workerJobId,
    published_files: info.uploadedFiles.join(', '),
    image_files: '',
    publication_time: nowIso,
    deployment_result: 'PUBLISHED',
    error_details: '',
    batch_id: job.batch_id,
    job_id: job.job_id,
    action: job.action,
    article_url: info.articleUrl
  });

  recalculateBatchStats(job.batch_id);
}

async function publishToGitHub(site: WebsiteRecord, universalJson: ReturnType<typeof buildUniversalJson>) {
  const token = getSetting('GITHUB_TOKEN').trim();
  if (!token) throw new Error('Chưa cấu hình GitHub Personal Access Token trong Settings.');
  const repo = site.github_repo.trim();
  const branch = site.github_branch.trim() || 'main';
  const destDir = (site.json_destination || 'content/posts').replace(/^\/+|\/+$/g, '');
  const filePath = `${destDir}/${universalJson.content.slug}.json`;
  const contentBase64 = Buffer.from(JSON.stringify(universalJson, null, 2), 'utf8').toString('base64');

  // Check if file exists to get sha
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
  let existingSha: string | undefined;
  const checkResp = await fetch(apiUrl, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
  });
  if (checkResp.ok) {
    const existing = (await checkResp.json()) as { sha?: string };
    existingSha = existing.sha;
  }

  const putResp = await fetch(`https://api.github.com/repos/${repo}/contents/${filePath}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      message: `chore(cms): publish ${universalJson.id} (${universalJson.content.slug})`,
      content: contentBase64,
      branch,
      ...(existingSha ? { sha: existingSha } : {})
    })
  });
  if (!putResp.ok) {
    const errTxt = await putResp.text();
    throw new Error(`GitHub commit failed (HTTP ${putResp.status}): ${errTxt.slice(0, 250)}`);
  }
  const putJson = (await putResp.json()) as { commit?: { sha?: string } };
  return { commitSha: putJson.commit?.sha || '', filePath };
}

export async function retryFailedJobs(batchId?: string) {
  const failedJobs = listQueueJobs(batchId).filter((j) => j.status === 'FAILED' && j.attempts < 3);
  let requeued = 0;
  for (const j of failedJobs) {
    if (j.error_message.includes('VALIDATION_ERROR') || j.error_message.includes('DUPLICATE_SLUG')) continue;
    db.prepare('UPDATE publish_queue SET status = ?, error_message = ? WHERE job_id = ?').run('RETRYING', '', j.job_id);
    recalculateBatchStats(j.batch_id);
    requeued++;
  }
  if (requeued === 0) return { requeued: 0, processed: 0, succeeded: 0, failed: 0 };
  const run = await processBatch(batchId);
  return { requeued, ...run };
}

export function cancelPendingJobs(batchId?: string) {
  const pending = listQueueJobs(batchId).filter((j) => j.status === 'QUEUED' || j.status === 'RETRYING');
  const nowIso = new Date().toISOString();
  const batches = new Set<string>();
  for (const j of pending) {
    db.prepare('UPDATE publish_queue SET status = ?, completed_at = ? WHERE job_id = ?').run('CANCELLED', nowIso, j.job_id);
    batches.add(j.batch_id);
  }
  for (const b of batches) recalculateBatchStats(b);
  return pending.length;
}
