import crypto from 'node:crypto';
import {
  appendPublishLog,
  db,
  getArticle,
  getSetting,
  getWebsite,
  listQueueJobs,
  recalculateBatchStats,
  setSetting,
  updateArticleFields,
  upsertWebsite
} from '../db.js';
import type { PublishQueueRecord, WebsiteRecord } from '../types.js';
import { getWebsiteTemplate, renderWebsiteBundleForBunny } from './templates.js';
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

function signWorkerRequest(method: string, pathname: string, rawBody: string, secret: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const signingInput = `${timestamp}.${nonce}.${method.toUpperCase()}.${pathname}.${rawBody}`;
  const signature = crypto.createHmac('sha256', secret).update(signingInput, 'utf8').digest('hex');
  return {
    'X-Publisher-Timestamp': timestamp,
    'X-Publisher-Nonce': nonce,
    'X-Publisher-Signature': signature
  };
}

export async function callPublisherWorker<T>(method: string, pathname: string, bodyObj?: unknown): Promise<T> {
  const cfg = getWorkerConfig();
  const rawBody = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const maxRetries = 2;
  let lastErr: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = signWorkerRequest(method, pathname, rawBody, cfg.secret);
    try {
      const resp = await fetch(`${cfg.baseUrl}${pathname}`, {
        method: method.toUpperCase(),
        headers: { 'Content-Type': 'application/json', ...headers },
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
  return resp.json();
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

  // Auto-sync preview_url to the authoritative Bunny default hostname
  if (site.preview_url !== defaultUrl) {
    upsertWebsite({ ...site, preview_url: defaultUrl });
  }

  const primaryClean = (site.domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  const usingCustomDomain = Boolean(
    customDomains.length > 0 && primaryClean && !primaryClean.endsWith('.b-cdn.net')
  );

  return {
    websiteId,
    pullZoneId: String(res.data.Id || pullZoneId),
    pullZoneName: res.data.Name || '',
    defaultHostname,
    defaultUrl,
    hostnames,
    customDomains,
    usingCustomDomain,
    primaryDomain: site.domain || defaultUrl
  };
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
export async function publishWebsiteTemplateToBunny(websiteId: string, onlyArticleIds?: string[]) {
  const site = getWebsite(websiteId);
  if (!site || !isWorkerStaticBunnySite(site)) {
    throw new Error('Chỉ áp dụng cho website Static + Bunny.');
  }

  const bundle = renderWebsiteBundleForBunny(websiteId, onlyArticleIds);
  // Upload binary images in smaller chunks (2 per request) and HTML/JSON in chunks of 8
  const binaryFiles = bundle.files.filter((f) => f.encoding === 'base64');
  const textFiles = bundle.files.filter((f) => f.encoding !== 'base64');
  const batches: Array<typeof bundle.files> = [];
  for (let i = 0; i < binaryFiles.length; i += 2) {
    batches.push(binaryFiles.slice(i, i + 2));
  }
  for (let i = 0; i < textFiles.length; i += 8) {
    batches.push(textFiles.slice(i, i + 8));
  }

  let totalUploaded = 0;
  let cdnPurged = false;

  for (let i = 0; i < batches.length; i++) {
    const chunk = batches[i];
    const isLast = i === batches.length - 1;
    const res = await callPublisherWorker<{ ok: boolean; uploaded_count: number; cdn_purged: boolean }>(
      'POST',
      `/api/v1/websites/${encodeURIComponent(websiteId)}/bunny/upload`,
      {
        website: buildWorkerWebsitePayload(site),
        files: chunk,
        purgeCache: isLast
      }
    );
    totalUploaded += res.uploaded_count || chunk.length;
    if (isLast) cdnPurged = Boolean(res.cdn_purged);
  }

  // Also trigger direct Bunny purge if user stored BUNNY_ACCOUNT_KEY locally and Worker didn't purge
  if (!cdnPurged && site.bunny_pull_zone_id && getSetting('BUNNY_ACCOUNT_KEY').trim()) {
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
    storage_type: 'bunny_worker',
    commit_sha: `TPL-${Date.now()}`,
    published_files: `${totalUploaded} files (${bundle.articleCount} articles)`,
    image_files: '',
    publication_time: new Date().toISOString(),
    deployment_result: 'PUBLISHED',
    error_details: '',
    batch_id: '',
    job_id: 'TEMPLATE-SYNC',
    action: 'template_publish',
    article_url: site.domain
  });

  return {
    websiteId,
    articleCount: bundle.articleCount,
    uploadedCount: totalUploaded,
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

export function createBatch(websiteId: string, articleIds: string[]) {
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website ${websiteId}`);

  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const batchId = `BATCH-${stamp}-${Math.floor(Math.random() * 900 + 100)}`;

  const queued: Array<{ jobId: string; articleId: string; action: string; contentHash: string }> = [];
  const skipped: string[] = [];
  const seenSlugs = new Set<string>();

  for (const articleId of articleIds) {
    const row = getArticle(websiteId, articleId);
    if (!row) continue;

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
    return { processed: 0, succeeded: 0, failed: 0, finalizedWebsites: [] as string[] };
  }

  const touched = new Map<string, Set<string>>();
  const syncedConfigSites = new Set<string>();
  let succeeded = 0;
  let failed = 0;

  for (const job of pending) {
    if (!touched.has(job.batch_id)) touched.set(job.batch_id, new Set());
    touched.get(job.batch_id)!.add(job.website_id);

    const attempts = job.attempts + 1;
    db.prepare('UPDATE publish_queue SET status = ?, attempts = ? WHERE job_id = ?').run('SENDING', attempts, job.job_id);
    updateArticleFields(job.website_id, job.article_id, { publish_status: 'SENDING' });

    try {
      const site = getWebsite(job.website_id);
      const article = getArticle(job.website_id, job.article_id);
      if (!site || !article) throw new Error('Không tìm thấy cấu hình website hoặc bài viết.');

      // Ensure Worker D1 website_configs has normalized template_id ('NEWS01'/'NEWS02') before publishing
      if (isWorkerStaticBunnySite(site) && !syncedConfigSites.has(site.website_id)) {
        syncedConfigSites.add(site.website_id);
        try {
          await syncWebsiteConfigToWorker(site);
        } catch {
          // non-fatal: publish request itself still sends normalized payload
        }
      }

      const universalJson = buildUniversalJson(article, site);
      const contentHash = computeContentHash(universalJson);

      if (isWorkerStaticBunnySite(site)) {
        const res = await callPublisherWorker<{
          ok: boolean;
          job: { job_id: string; status: string; article_url: string; uploaded_files: string[] };
        }>('POST', '/api/v1/articles/publish', {
          api_version: '1.0',
          batch_id: job.batch_id,
          job_id: job.job_id,
          action: job.action || 'publish',
          website: buildWorkerWebsitePayload(site),
          article: {
            article_id: job.article_id,
            slug: universalJson.content.slug,
            content_hash: contentHash,
            content_json: universalJson,
            images: []
          }
        });

        if (!res.job || res.job.status !== 'PUBLISHED') {
          throw new Error(`Worker trả về trạng thái chưa hoàn tất: ${res.job?.status || 'unknown'}`);
        }

        markJobSuccess(job, {
          workerJobId: res.job.job_id,
          articleUrl: res.job.article_url,
          uploadedFiles: res.job.uploaded_files || [],
          contentHash,
          storageType: 'bunny_worker',
          deploymentStatus: 'published_via_worker'
        });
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
      } else {
        throw new Error(`Storage type "${site.storage_type}" / framework "${site.framework}" chưa hỗ trợ batch.`);
      }
      succeeded++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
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
        storage_type: 'bunny_worker',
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
      failed++;
    }
  }

  // Finalize ONCE per touched (batchId, websiteId) for Static+Bunny sites
  const finalizedWebsites: string[] = [];
  for (const [batchId, siteIds] of touched.entries()) {
    for (const websiteId of siteIds) {
      const site = getWebsite(websiteId);
      if (!site || !isWorkerStaticBunnySite(site)) continue;
      const siteJobs = listQueueJobs(batchId).filter((j) => j.website_id === websiteId);
      const anySucceeded = siteJobs.some((j) => j.status === 'PUBLISHED');
      if (!anySucceeded) continue;

      try {
        const fin = await callPublisherWorker<{ ok: boolean; finalize: { uploaded_files: string[] } }>(
          'POST',
          '/api/v1/batches/finalize',
          {
            batch_id: batchId,
            website_id: websiteId,
            action: 'finalize',
            website: buildWorkerWebsitePayload(site)
          }
        );
        // If website uses a Custom Template Studio template, overlay the exact Custom Template HTML + Home Grid onto Bunny!
        const tpl = getWebsiteTemplate(websiteId);
        if (tpl.template_mode === 'custom_wp' || tpl.active_template_id !== 'TPL-NEWS01') {
          const publishedIds = siteJobs.filter((j) => j.status === 'PUBLISHED').map((j) => j.article_id);
          await publishWebsiteTemplateToBunny(websiteId, publishedIds);
        }
        finalizedWebsites.push(websiteId);
        appendPublishLog({
          article_id: 'BATCH-FINALIZE',
          website_id: websiteId,
          storage_type: 'bunny_worker',
          commit_sha: batchId,
          published_files: (fin.finalize?.uploaded_files || []).join(', '),
          image_files: '',
          publication_time: new Date().toISOString(),
          deployment_result: 'FINALIZED',
          error_details: '',
          batch_id: batchId,
          job_id: `FINALIZE-${websiteId}`,
          action: 'finalize',
          article_url: site.domain
        });
      } catch (finErr) {
        appendPublishLog({
          article_id: 'BATCH-FINALIZE',
          website_id: websiteId,
          storage_type: 'bunny_worker',
          commit_sha: batchId,
          published_files: '',
          image_files: '',
          publication_time: new Date().toISOString(),
          deployment_result: 'FINALIZE_FAILED',
          error_details: finErr instanceof Error ? finErr.message : String(finErr),
          batch_id: batchId,
          job_id: `FINALIZE-${websiteId}`,
          action: 'finalize',
          article_url: ''
        });
      }
    }
  }

  return { processed: pending.length, succeeded, failed, finalizedWebsites };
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
