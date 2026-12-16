import { verifyHmacRequest } from './auth.js';
import { resolveWebsiteConfigWithStore } from './config/websites.js';
import { processPublishArticleJob } from './services/article.js';
import { getBatchSummaryOrThrow, getJobOrThrow, prepareJobRetry } from './services/batch.js';
import { finalizeWebsite, rebuildWebsite } from './services/finalizer.js';
import { buildArticlePaths } from './services/renderer.js';
import { BunnyStorageAdapter, type StorageAdapter } from './services/storage.js';
import { D1PublisherStore, MemoryPublisherStore, type PublisherStore } from './services/store.js';
import { PublisherError } from './utils/errors.js';
import { encryptSecret, sha256Hex } from './utils/hash.js';
import { validatePublishRequest, validateUniversalContentJson } from './utils/validation.js';
import type {
  CmsSyncEntityType,
  CmsSyncRecord,
  FinalizeBatchRequest,
  PublishedArticleIndexEntry,
  PublishWebsitePayload,
  RebuildWebsiteRequest,
  UniversalContentJson,
  WorkerEnv
} from './types.js';

export interface AppDependencies {
  store?: PublisherStore;
  storage?: StorageAdapter;
  fetcher?: typeof fetch;
}

const fallbackMemoryStore = new MemoryPublisherStore();

export function createRouter(deps: AppDependencies = {}) {
  return async function handleRequest(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    // Public health check (no secret exposure)
    if (method === 'GET' && pathname === '/api/v1/health') {
      return jsonResp({
        ok: true,
        service: 'postcms-publisher-worker',
        api_version: '1.1',
        persistence: env.DB ? 'd1' : 'memory',
        server_time: new Date().toISOString(),
        server_timestamp_sec: Math.floor(Date.now() / 1000)
      });
    }

    const store: PublisherStore = deps.store || (env.DB ? new D1PublisherStore(env.DB) : fallbackMemoryStore);
    const fetcher: typeof fetch = deps.fetcher || ((input, init) => globalThis.fetch(input, init));
    const storage: StorageAdapter = deps.storage || new BunnyStorageAdapter(fetcher);

    try {
      const rawBody = method === 'GET' || method === 'HEAD' ? '' : await request.text();
      await verifyHmacRequest(request, rawBody, env, store);

      // POST /api/v1/articles/publish
      if (method === 'POST' && pathname === '/api/v1/articles/publish') {
        const parsed = parseJsonBody(rawBody);
        const validated = validatePublishRequest(parsed);
        const result = await processPublishArticleJob(validated, env, store, storage, fetcher);
        return jsonResp({ ok: true, ...result }, 200);
      }

      // GET /api/v1/jobs/:id
      const jobGetMatch = method === 'GET' ? pathname.match(/^\/api\/v1\/jobs\/([^/]+)$/) : null;
      if (jobGetMatch) {
        const job = await getJobOrThrow(decodeURIComponent(jobGetMatch[1]), store);
        return jsonResp({ ok: true, job }, 200);
      }

      // POST /api/v1/jobs/:id/retry
      const jobRetryMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/jobs\/([^/]+)\/retry$/) : null;
      if (jobRetryMatch) {
        const job = await prepareJobRetry(decodeURIComponent(jobRetryMatch[1]), store);
        return jsonResp({ ok: true, job }, 200);
      }

      // GET /api/v1/batches/:id
      const batchGetMatch = method === 'GET' ? pathname.match(/^\/api\/v1\/batches\/([^/]+)$/) : null;
      if (batchGetMatch) {
        const batch = await getBatchSummaryOrThrow(decodeURIComponent(batchGetMatch[1]), store);
        return jsonResp({ ok: true, batch }, 200);
      }

      // POST /api/v1/batches/finalize
      if (method === 'POST' && pathname === '/api/v1/batches/finalize') {
        const parsed = parseJsonBody(rawBody) as Partial<FinalizeBatchRequest>;
        if (!parsed.batch_id || !parsed.website_id) {
          throw new PublisherError('VALIDATION_ERROR', 'batch_id and website_id are required', 400, false);
        }
        const result = await finalizeWebsite(
          {
            batch_id: parsed.batch_id,
            website_id: parsed.website_id,
            action: 'finalize',
            website: parsed.website
          },
          env,
          store,
          storage
        );
        return jsonResp({ ok: true, finalize: result }, 200);
      }

      // POST /api/v1/websites/:id/purge-cache (Purge Bunny CDN Pull Zone cache)
      const purgeMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/purge-cache$/) : null;
      if (purgeMatch) {
        const websiteId = decodeURIComponent(purgeMatch[1]);
        const parsed = rawBody ? (parseJsonBody(rawBody) as { website?: PublishWebsitePayload; pull_zone_id?: string }) : {};
        const website = await resolveWebsiteConfigWithStore(websiteId, parsed.website, env, store);
        const pullZoneId = (parsed.pull_zone_id || website.bunnyPullZoneId || '').trim();
        if (!pullZoneId) {
          throw new PublisherError('VALIDATION_ERROR', `Website "${websiteId}" chưa có Bunny Pull Zone ID`, 400, false);
        }
        if (!env.BUNNY_ACCOUNT_API_KEY) {
          throw new PublisherError('BUNNY_AUTH_ERROR', 'Chưa cấu hình BUNNY_ACCOUNT_API_KEY trên Worker', 500, false);
        }
        const purgeRes = await storage.purgePullZone(pullZoneId, env.BUNNY_ACCOUNT_API_KEY);
        if (!purgeRes.purged) {
          throw new PublisherError('BUNNY_PURGE_WARNING', purgeRes.warning || 'Purge cache thất bại', 502, true);
        }
        return jsonResp({ ok: true, website_id: websiteId, pull_zone_id: pullZoneId, purged: true }, 200);
      }

      // POST /api/v1/websites/:id/rebuild
      const rebuildMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/rebuild$/) : null;
      if (rebuildMatch) {
        const websiteId = decodeURIComponent(rebuildMatch[1]);
        const parsed = rawBody ? (parseJsonBody(rawBody) as Partial<RebuildWebsiteRequest>) : {};
        const result = await rebuildWebsite(websiteId, parsed.website, env, store, storage);
        return jsonResp({ ok: true, rebuild: result }, 200);
      }

      // PUT /api/v1/websites/:id/config (sync per-website config + encrypted Bunny Storage AccessKey into D1)
      const siteCfgPutMatch = method === 'PUT' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/config$/) : null;
      if (siteCfgPutMatch) {
        const websiteId = decodeURIComponent(siteCfgPutMatch[1]);
        const parsed = parseJsonBody(rawBody) as Record<string, string | undefined>;
        const rawKey = (parsed.bunny_storage_key || '').trim();
        const encryptedKey = rawKey ? await encryptSecret(rawKey, env.PUBLISHER_HMAC_SECRET) : '';
        const now = new Date().toISOString();
        await store.upsertWebsiteConfig({
          website_id: websiteId,
          site_name: (parsed.site_name || websiteId).trim(),
          site_url: (parsed.site_url || '').trim().replace(/\/+$/, ''),
          route_pattern: (parsed.route_pattern || '/news/{slug}').trim(),
          bunny_storage_zone: (parsed.bunny_storage_zone || '').trim(),
          bunny_region: (parsed.bunny_region || 'sg').trim().toLowerCase(),
          bunny_pull_zone_id: (parsed.bunny_pull_zone_id || '').trim(),
          cdn_domain: (parsed.cdn_domain || '').trim().replace(/\/+$/, ''),
          template_id: (parsed.template_id || 'NEWS01').trim(),
          template_version: (parsed.template_version || '1.0.0').trim(),
          bunny_storage_key_enc: encryptedKey,
          updated_at: now
        });
        const saved = await store.getWebsiteConfig(websiteId);
        return jsonResp(
          {
            ok: true,
            website_id: websiteId,
            has_bunny_storage_key: Boolean(saved?.bunny_storage_key_enc),
            updated_at: now
          },
          200
        );
      }

      // DELETE /api/v1/websites/:id/config
      const siteCfgDelMatch = method === 'DELETE' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/config$/) : null;
      if (siteCfgDelMatch) {
        const websiteId = decodeURIComponent(siteCfgDelMatch[1]);
        await store.deleteWebsiteConfig(websiteId);
        return jsonResp({ ok: true, website_id: websiteId, deleted: true }, 200);
      }

      // POST /api/v1/articles/adopt (Register an already-hosted static article on Bunny into D1 index WITHOUT overwriting HTML)
      if (method === 'POST' && pathname === '/api/v1/articles/adopt') {
        const parsed = parseJsonBody(rawBody) as {
          website?: PublishWebsitePayload;
          article_id?: string;
          article_url?: string;
          content_json?: UniversalContentJson;
        };
        if (!parsed.website?.website_id || !parsed.article_id || !parsed.content_json) {
          throw new PublisherError('VALIDATION_ERROR', 'website.website_id, article_id, and content_json are required', 400, false);
        }
        const article = validateUniversalContentJson(parsed.content_json);
        const website = await resolveWebsiteConfigWithStore(parsed.website.website_id, parsed.website, env, store);
        const slugOwner = await store.getArticleBySlug(website.websiteId, article.content.slug);
        const targetArticleId = slugOwner ? slugOwner.article_id : parsed.article_id;
        const paths = buildArticlePaths(article, website);
        const now = new Date().toISOString();
        const entry: PublishedArticleIndexEntry = {
          website_id: website.websiteId,
          article_id: targetArticleId,
          slug: article.content.slug,
          title: article.content.title,
          excerpt: article.content.excerpt,
          category_name: article.content.category.name,
          category_slug: article.content.category.slug,
          author_name: article.content.author.name,
          featured_image_url: article.media.featuredImage?.src || '',
          featured_image_alt: article.media.featuredImage?.alt || article.content.title,
          published_at: article.publication.publishedAt || article.createdAt || now,
          modified_at: article.publication.modifiedAt || article.updatedAt || now,
          article_url: parsed.article_url || paths.articleUrl,
          content_hash: await sha256Hex(JSON.stringify(article)),
          robots_index: article.seo.robots.index !== false,
          template_id: website.templateId,
          template_version: website.templateVersion,
          content_json: article
        };
        await store.upsertPublishedArticle(entry);
        return jsonResp(
          {
            ok: true,
            adopted: true,
            article_id: targetArticleId,
            article_url: entry.article_url,
            deduplicated: Boolean(slugOwner)
          },
          200
        );
      }

      // POST /api/v1/websites/:id/bunny/list (List directory in website's Bunny Storage)
      const bunnyListMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/bunny\/list$/) : null;
      if (bunnyListMatch) {
        const websiteId = decodeURIComponent(bunnyListMatch[1]);
        const parsed = rawBody ? (parseJsonBody(rawBody) as { path?: string; website?: PublishWebsitePayload }) : {};
        const website = await resolveWebsiteConfigWithStore(websiteId, parsed.website, env, store);
        const entries = storage.listDirectory ? await storage.listDirectory(website, parsed.path || '') : [];
        return jsonResp({ ok: true, path: parsed.path || '', entries }, 200);
      }

      // POST /api/v1/websites/:id/bunny/read (Read text file from website's Bunny Storage)
      const bunnyReadMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/bunny\/read$/) : null;
      if (bunnyReadMatch) {
        const websiteId = decodeURIComponent(bunnyReadMatch[1]);
        const parsed = parseJsonBody(rawBody) as { path?: string; website?: PublishWebsitePayload };
        if (!parsed.path) throw new PublisherError('VALIDATION_ERROR', 'path is required', 400, false);
        const website = await resolveWebsiteConfigWithStore(websiteId, parsed.website, env, store);
        const content = await storage.getFileText(website, parsed.path);
        return jsonResp({ ok: true, found: content !== null, path: parsed.path, content: content ?? '' }, 200);
      }

      // POST /api/v1/websites/:id/bunny/upload (Upload rendered Custom Template HTML / index / sitemap / binary media directly to Bunny)
      const bunnyUploadMatch = method === 'POST' ? pathname.match(/^\/api\/v1\/websites\/([^/]+)\/bunny\/upload$/) : null;
      if (bunnyUploadMatch) {
        const websiteId = decodeURIComponent(bunnyUploadMatch[1]);
        const parsed = parseJsonBody(rawBody) as {
          website?: PublishWebsitePayload;
          files?: Array<{ path: string; content: string; contentType?: string; encoding?: 'utf8' | 'base64' }>;
          purgeCache?: boolean;
        };
        if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
          throw new PublisherError('VALIDATION_ERROR', 'files array is required', 400, false);
        }
        const website = await resolveWebsiteConfigWithStore(websiteId, parsed.website, env, store);
        const uploadedUrls: string[] = [];
        for (const f of parsed.files) {
          if (!f.path || typeof f.content !== 'string') continue;
          const cleanPath = f.path.replace(/^\/+/, '');
          let body: string | Uint8Array = f.content;
          if (f.encoding === 'base64') {
            const bin = atob(f.content);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) {
              bytes[i] = bin.charCodeAt(i);
            }
            body = bytes;
          }
          const url = await storage.putFile(
            website,
            cleanPath,
            body,
            f.contentType || (f.encoding === 'base64' ? 'application/octet-stream' : 'text/html; charset=utf-8')
          );
          uploadedUrls.push(url);
        }
        let cdnPurged = false;
        if (parsed.purgeCache && website.bunnyPullZoneId && env.BUNNY_ACCOUNT_API_KEY) {
          const purgeRes = await storage.purgePullZone(website.bunnyPullZoneId, env.BUNNY_ACCOUNT_API_KEY);
          cdnPurged = purgeRes.purged;
        }
        return jsonResp({ ok: true, website_id: websiteId, uploaded_count: uploadedUrls.length, uploaded_urls: uploadedUrls, cdn_purged: cdnPurged }, 200);
      }

      // POST /api/v1/cms/sync/pull (Realtime multi-device D1 CMS pull — HMAC-signed body)
      if (method === 'POST' && pathname === '/api/v1/cms/sync/pull') {
        const parsed = rawBody ? (parseJsonBody(rawBody) as { since?: string; since_seq?: number; limit?: number }) : {};
        const since = String(parsed.since || '').trim();
        const sinceSeq = typeof parsed.since_seq === 'number' && Number.isFinite(parsed.since_seq) ? parsed.since_seq : undefined;
        const limit = Number(parsed.limit || 200);
        const result = await store.listCmsSyncRecords(since, limit, sinceSeq);
        return jsonResp(
          {
            ok: true,
            records: result.records,
            has_more: result.has_more,
            last_seq: result.last_seq,
            server_time: new Date().toISOString()
          },
          200
        );
      }

      // GET /api/v1/cms/sync?since=<iso>&since_seq=<n>&limit=<n> (Alias)
      if (method === 'GET' && pathname === '/api/v1/cms/sync') {
        const since = (url.searchParams.get('since') || '').trim();
        const rawSeq = url.searchParams.get('since_seq');
        const sinceSeq = rawSeq !== null && rawSeq !== '' && Number.isFinite(Number(rawSeq)) ? Number(rawSeq) : undefined;
        const limit = Number(url.searchParams.get('limit') || '200');
        const result = await store.listCmsSyncRecords(since, limit, sinceSeq);
        return jsonResp(
          {
            ok: true,
            records: result.records,
            has_more: result.has_more,
            last_seq: result.last_seq,
            server_time: new Date().toISOString()
          },
          200
        );
      }

      // POST /api/v1/cms/sync/push (Realtime multi-device D1 CMS push)
      if (method === 'POST' && pathname === '/api/v1/cms/sync/push') {
        const parsed = parseJsonBody(rawBody) as {
          client_id?: string;
          records?: Array<{
            entity_type?: string;
            entity_key?: string;
            payload_json?: string;
            deleted?: boolean;
          }>;
        };
        if (!Array.isArray(parsed.records)) {
          throw new PublisherError('VALIDATION_ERROR', 'records array is required', 400, false);
        }
        const allowedTypes = new Set<CmsSyncEntityType>([
          'website',
          'article',
          'website_template',
          'saved_template',
          'setting',
          'user',
          'audit_log'
        ]);
        const clientId = String(parsed.client_id || '').slice(0, 80);
        const now = new Date().toISOString();
        const valid: CmsSyncRecord[] = [];
        for (const r of parsed.records) {
          if (!r || !r.entity_type || !allowedTypes.has(r.entity_type as CmsSyncEntityType)) continue;
          const key = String(r.entity_key || '').trim();
          if (!key) continue;
          valid.push({
            entity_type: r.entity_type as CmsSyncEntityType,
            entity_key: key,
            payload_json: typeof r.payload_json === 'string' ? r.payload_json : '{}',
            deleted: Boolean(r.deleted),
            updated_at: now,
            updated_by: clientId
          });
        }
        const result = await store.upsertCmsSyncRecords(valid);
        return jsonResp({ ok: true, accepted: result.accepted, server_time: result.server_time, last_seq: result.last_seq }, 200);
      }

      // POST /api/v1/schedules (Register or update a scheduled article publish for Cron Trigger)
      if (method === 'POST' && pathname === '/api/v1/schedules') {
        const parsed = parseJsonBody(rawBody) as {
          schedule_id?: string;
          website_id?: string;
          article_id?: string;
          scheduled_at?: string;
          website?: PublishWebsitePayload;
          article?: unknown;
        };
        if (!parsed.schedule_id || !parsed.website_id || !parsed.article_id || !parsed.scheduled_at || !parsed.website || !parsed.article) {
          throw new PublisherError('VALIDATION_ERROR', 'schedule_id, website_id, article_id, scheduled_at, website, and article are required', 400, false);
        }
        if (env.DB) {
          await env.DB.exec(
            `CREATE TABLE IF NOT EXISTS scheduled_publishes (
              schedule_id TEXT PRIMARY KEY,
              website_id TEXT NOT NULL,
              article_id TEXT NOT NULL,
              scheduled_at TEXT NOT NULL,
              payload_json TEXT NOT NULL,
              status TEXT NOT NULL DEFAULT 'PENDING',
              last_error TEXT NOT NULL DEFAULT '',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            )`
          );
          const now = new Date().toISOString();
          await env.DB.prepare(
            `INSERT INTO scheduled_publishes (schedule_id, website_id, article_id, scheduled_at, payload_json, status, last_error, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'PENDING', '', ?, ?)
             ON CONFLICT(schedule_id) DO UPDATE SET
               scheduled_at = excluded.scheduled_at,
               payload_json = excluded.payload_json,
               status = 'PENDING',
               last_error = '',
               updated_at = excluded.updated_at`
          )
            .bind(
              parsed.schedule_id,
              parsed.website_id,
              parsed.article_id,
              parsed.scheduled_at,
              JSON.stringify({ website: parsed.website, article: parsed.article }),
              now,
              now
            )
            .run();
        }
        return jsonResp({ ok: true, schedule_id: parsed.schedule_id, scheduled_at: parsed.scheduled_at, status: 'PENDING' }, 200);
      }

      // GET /api/v1/schedules (List scheduled publishes)
      if (method === 'GET' && pathname === '/api/v1/schedules') {
        if (!env.DB) return jsonResp({ ok: true, schedules: [] }, 200);
        try {
          const rows = await env.DB.prepare(
            `SELECT schedule_id, website_id, article_id, scheduled_at, status, last_error, created_at, updated_at
             FROM scheduled_publishes ORDER BY scheduled_at ASC LIMIT 100`
          ).all();
          return jsonResp({ ok: true, schedules: rows.results || [] }, 200);
        } catch {
          return jsonResp({ ok: true, schedules: [] }, 200);
        }
      }

      // DELETE /api/v1/schedules/:id (Cancel a scheduled publish)
      const schDelMatch = method === 'DELETE' ? pathname.match(/^\/api\/v1\/schedules\/([^/]+)$/) : null;
      if (schDelMatch) {
        const scheduleId = decodeURIComponent(schDelMatch[1]);
        if (env.DB) {
          try {
            await env.DB.prepare('DELETE FROM scheduled_publishes WHERE schedule_id = ?').bind(scheduleId).run();
          } catch {
            // table may not exist yet
          }
        }
        return jsonResp({ ok: true, schedule_id: scheduleId, deleted: true }, 200);
      }

      return jsonResp({ ok: false, error: { code: 'NOT_FOUND', message: `Route ${method} ${pathname} not found` } }, 404);
    } catch (err) {
      if (err instanceof PublisherError) {
        return jsonResp(
          {
            ok: false,
            error: {
              code: err.code,
              message: err.message,
              retryable: err.retryable
            }
          },
          err.statusCode
        );
      }
      return jsonResp(
        {
          ok: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: err instanceof Error ? err.message : 'Unexpected worker error',
            retryable: true
          }
        },
        500
      );
    }
  };
}

function parseJsonBody(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new PublisherError('VALIDATION_ERROR', 'Invalid JSON request body', 400, false);
  }
}

function jsonResp(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'no-store'
    }
  });
}
