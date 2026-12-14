import type {
  BatchSummary,
  CmsSyncEntityType,
  CmsSyncRecord,
  JobRecord,
  PublishedArticleIndexEntry,
  StoredWebsiteConfig,
  UniversalContentJson
} from '../types.js';

/**
 * Persistent storage abstraction supporting Cloudflare D1 in production
 * and an identical in-memory implementation for unit/integration tests.
 */
export interface PublisherStore {
  consumeNonce(nonce: string, expiresAtSec: number): Promise<boolean>;
  acquireWebsiteLock(websiteId: string, owner: string, ttlSeconds: number): Promise<boolean>;
  releaseWebsiteLock(websiteId: string, owner: string): Promise<void>;

  getJob(jobId: string): Promise<JobRecord | null>;
  upsertJob(job: JobRecord): Promise<void>;
  getJobsByBatch(batchId: string): Promise<JobRecord[]>;
  getJobsByBatchAndWebsite(batchId: string, websiteId: string): Promise<JobRecord[]>;

  getArticleBySlug(websiteId: string, slug: string): Promise<PublishedArticleIndexEntry | null>;
  upsertPublishedArticle(entry: PublishedArticleIndexEntry): Promise<void>;
  commitPublishedArticleAndJob(entry: PublishedArticleIndexEntry, job: JobRecord): Promise<void>;
  deletePublishedArticle(websiteId: string, articleId: string): Promise<void>;
  listPublishedArticles(websiteId: string): Promise<PublishedArticleIndexEntry[]>;
  getBatchSummary(batchId: string): Promise<BatchSummary | null>;

  getWebsiteConfig(websiteId: string): Promise<StoredWebsiteConfig | null>;
  upsertWebsiteConfig(cfg: StoredWebsiteConfig): Promise<void>;
  deleteWebsiteConfig(websiteId: string): Promise<void>;

  listCmsSyncRecords(
    since?: string,
    limit?: number,
    sinceSeq?: number
  ): Promise<{ records: CmsSyncRecord[]; has_more: boolean; last_seq: number }>;
  upsertCmsSyncRecords(records: CmsSyncRecord[]): Promise<{ accepted: number; server_time: string; last_seq: number }>;
}

interface RawJobRow {
  job_id: string;
  batch_id: string;
  article_id: string;
  website_id: string;
  slug: string;
  action: JobRecord['action'];
  status: JobRecord['status'];
  attempts: number;
  content_hash: string;
  article_url: string | null;
  uploaded_files_json: string | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface RawArticleRow {
  website_id: string;
  article_id: string;
  slug: string;
  title: string;
  excerpt: string;
  category_name: string;
  category_slug: string;
  author_name: string;
  featured_image_url: string | null;
  featured_image_alt: string | null;
  published_at: string;
  modified_at: string;
  article_url: string;
  content_hash: string;
  robots_index: number;
  template_id: string;
  template_version: string;
  content_json: string;
}

export function buildBatchSummary(batchId: string, jobs: JobRecord[]): BatchSummary | null {
  if (jobs.length === 0) return null;
  const published = jobs.filter((j) => j.status === 'PUBLISHED').length;
  const failed = jobs.filter((j) => j.status === 'FAILED').length;
  const processing = jobs.filter((j) => j.status === 'PROCESSING' || j.status === 'SENDING' || j.status === 'UPLOADING').length;
  const pending = jobs.filter((j) => j.status === 'QUEUED' || j.status === 'RETRYING').length;
  const websites = Array.from(new Set(jobs.map((j) => j.website_id)));

  let status: BatchSummary['status'] = 'QUEUED';
  if (processing > 0 || (pending > 0 && (published > 0 || failed > 0))) {
    status = 'PROCESSING';
  } else if (published === jobs.length) {
    status = 'COMPLETED';
  } else if (failed === jobs.length) {
    status = 'FAILED';
  } else if (failed > 0 && published > 0) {
    status = 'PARTIAL_FAILED';
  }

  return {
    batch_id: batchId,
    total_jobs: jobs.length,
    published_count: published,
    failed_count: failed,
    pending_count: pending,
    processing_count: processing,
    websites,
    status,
    jobs
  };
}

export class D1PublisherStore implements PublisherStore {
  private cmsSyncReady = false;
  constructor(private readonly db: D1Database) {}

  private async ensureCmsSyncTable(): Promise<void> {
    if (this.cmsSyncReady) return;
    await this.db
      .prepare(
        `CREATE TABLE IF NOT EXISTS cms_sync_records (
          entity_type TEXT NOT NULL,
          entity_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          deleted INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          updated_by TEXT NOT NULL DEFAULT '',
          seq INTEGER NOT NULL DEFAULT 0,
          rev INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (entity_type, entity_key)
        )`
      )
      .run();
    for (const ddl of [
      'ALTER TABLE cms_sync_records ADD COLUMN seq INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE cms_sync_records ADD COLUMN rev INTEGER NOT NULL DEFAULT 1'
    ]) {
      try {
        await this.db.prepare(ddl).run();
      } catch {
        // column already exists
      }
    }
    await this.db
      .prepare(
        `CREATE TABLE IF NOT EXISTS cms_sync_meta (
          key TEXT PRIMARY KEY,
          int_value INTEGER NOT NULL DEFAULT 0
        )`
      )
      .run();
    await this.db
      .prepare("INSERT OR IGNORE INTO cms_sync_meta (key, int_value) VALUES ('sync_seq', 0)")
      .run();
    await this.db
      .prepare('CREATE INDEX IF NOT EXISTS idx_cms_sync_updated_at ON cms_sync_records(updated_at)')
      .run();
    await this.db
      .prepare('CREATE INDEX IF NOT EXISTS idx_cms_sync_seq ON cms_sync_records(seq)')
      .run();
    this.cmsSyncReady = true;
  }

  async consumeNonce(nonce: string, expiresAtSec: number): Promise<boolean> {
    const nowSec = Math.floor(Date.now() / 1000);
    await this.db.prepare('DELETE FROM replay_nonces WHERE expires_at < ?').bind(nowSec).run();
    const res = await this.db
      .prepare('INSERT OR IGNORE INTO replay_nonces (nonce, expires_at) VALUES (?, ?)')
      .bind(nonce, expiresAtSec)
      .run();
    return (res.meta.changes ?? 0) > 0;
  }

  async acquireWebsiteLock(websiteId: string, owner: string, ttlSeconds: number): Promise<boolean> {
    const nowSec = Math.floor(Date.now() / 1000);
    const results = await this.db.batch([
      this.db.prepare('DELETE FROM website_locks WHERE website_id = ? AND expires_at < ?').bind(websiteId, nowSec),
      this.db
        .prepare('INSERT OR IGNORE INTO website_locks (website_id, locked_by, expires_at) VALUES (?, ?, ?)')
        .bind(websiteId, owner, nowSec + ttlSeconds)
    ]);
    return (results[1]?.meta.changes ?? 0) > 0;
  }

  async releaseWebsiteLock(websiteId: string, owner: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM website_locks WHERE website_id = ? AND locked_by = ?')
      .bind(websiteId, owner)
      .run();
  }

  async getJob(jobId: string): Promise<JobRecord | null> {
    const row = await this.db.prepare('SELECT * FROM jobs WHERE job_id = ?').bind(jobId).first<RawJobRow>();
    return row ? mapJobRow(row) : null;
  }

  private prepareUpsertBatchStmt(batchId: string, createdAt: string): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO batches (batch_id, status, created_at)
         VALUES (?, 'PROCESSING', ?)
         ON CONFLICT(batch_id) DO NOTHING`
      )
      .bind(batchId, createdAt);
  }

  private prepareUpsertJobStmt(job: JobRecord): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO jobs (
          job_id, batch_id, article_id, website_id, slug, action, status, attempts,
          content_hash, article_url, uploaded_files_json, error_code, error_message,
          created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(job_id) DO UPDATE SET
          status = excluded.status,
          attempts = excluded.attempts,
          content_hash = excluded.content_hash,
          article_url = excluded.article_url,
          uploaded_files_json = excluded.uploaded_files_json,
          error_code = excluded.error_code,
          error_message = excluded.error_message,
          updated_at = excluded.updated_at,
          completed_at = excluded.completed_at`
      )
      .bind(
        job.job_id,
        job.batch_id,
        job.article_id,
        job.website_id,
        job.slug,
        job.action,
        job.status,
        job.attempts,
        job.content_hash,
        job.article_url,
        JSON.stringify(job.uploaded_files),
        job.error_code,
        job.error_message,
        job.created_at,
        job.updated_at,
        job.completed_at
      );
  }

  private prepareUpsertArticleStmt(entry: PublishedArticleIndexEntry): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO published_articles (
          website_id, article_id, slug, title, excerpt, category_name, category_slug,
          author_name, featured_image_url, featured_image_alt, published_at, modified_at,
          article_url, content_hash, robots_index, template_id, template_version, content_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(website_id, article_id) DO UPDATE SET
          slug = excluded.slug,
          title = excluded.title,
          excerpt = excluded.excerpt,
          category_name = excluded.category_name,
          category_slug = excluded.category_slug,
          author_name = excluded.author_name,
          featured_image_url = excluded.featured_image_url,
          featured_image_alt = excluded.featured_image_alt,
          published_at = excluded.published_at,
          modified_at = excluded.modified_at,
          article_url = excluded.article_url,
          content_hash = excluded.content_hash,
          robots_index = excluded.robots_index,
          template_id = excluded.template_id,
          template_version = excluded.template_version,
          content_json = excluded.content_json`
      )
      .bind(
        entry.website_id,
        entry.article_id,
        entry.slug,
        entry.title,
        entry.excerpt,
        entry.category_name,
        entry.category_slug,
        entry.author_name,
        entry.featured_image_url,
        entry.featured_image_alt,
        entry.published_at,
        entry.modified_at,
        entry.article_url,
        entry.content_hash,
        entry.robots_index ? 1 : 0,
        entry.template_id,
        entry.template_version,
        JSON.stringify(entry.content_json)
      );
  }

  async upsertJob(job: JobRecord): Promise<void> {
    await this.db.batch([
      this.prepareUpsertBatchStmt(job.batch_id, job.created_at),
      this.prepareUpsertJobStmt(job)
    ]);
  }

  async getJobsByBatch(batchId: string): Promise<JobRecord[]> {
    const res = await this.db.prepare('SELECT * FROM jobs WHERE batch_id = ? ORDER BY created_at ASC').bind(batchId).all<RawJobRow>();
    return (res.results || []).map(mapJobRow);
  }

  async getJobsByBatchAndWebsite(batchId: string, websiteId: string): Promise<JobRecord[]> {
    const res = await this.db
      .prepare('SELECT * FROM jobs WHERE batch_id = ? AND website_id = ? ORDER BY created_at ASC')
      .bind(batchId, websiteId)
      .all<RawJobRow>();
    return (res.results || []).map(mapJobRow);
  }

  async getArticleBySlug(websiteId: string, slug: string): Promise<PublishedArticleIndexEntry | null> {
    const row = await this.db
      .prepare('SELECT * FROM published_articles WHERE website_id = ? AND slug = ?')
      .bind(websiteId, slug)
      .first<RawArticleRow>();
    return row ? mapArticleRow(row) : null;
  }

  async upsertPublishedArticle(entry: PublishedArticleIndexEntry): Promise<void> {
    await this.prepareUpsertArticleStmt(entry).run();
  }

  async commitPublishedArticleAndJob(entry: PublishedArticleIndexEntry, job: JobRecord): Promise<void> {
    await this.db.batch([
      this.prepareUpsertBatchStmt(job.batch_id, job.created_at),
      this.prepareUpsertArticleStmt(entry),
      this.prepareUpsertJobStmt(job)
    ]);
  }

  async deletePublishedArticle(websiteId: string, articleId: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM published_articles WHERE website_id = ? AND article_id = ?')
      .bind(websiteId, articleId)
      .run();
  }

  async listPublishedArticles(websiteId: string): Promise<PublishedArticleIndexEntry[]> {
    const res = await this.db
      .prepare('SELECT * FROM published_articles WHERE website_id = ? ORDER BY published_at DESC')
      .bind(websiteId)
      .all<RawArticleRow>();
    return (res.results || []).map(mapArticleRow);
  }

  async getBatchSummary(batchId: string): Promise<BatchSummary | null> {
    const jobs = await this.getJobsByBatch(batchId);
    return buildBatchSummary(batchId, jobs);
  }

  async getWebsiteConfig(websiteId: string): Promise<StoredWebsiteConfig | null> {
    try {
      const row = await this.db
        .prepare('SELECT * FROM website_configs WHERE website_id = ?')
        .bind(websiteId)
        .first<StoredWebsiteConfig>();
      return row || null;
    } catch {
      return null;
    }
  }

  async upsertWebsiteConfig(cfg: StoredWebsiteConfig): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO website_configs (
          website_id, site_name, site_url, route_pattern, bunny_storage_zone, bunny_region,
          bunny_pull_zone_id, cdn_domain, template_id, template_version,
          bunny_storage_key_enc, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(website_id) DO UPDATE SET
          site_name = excluded.site_name,
          site_url = excluded.site_url,
          route_pattern = excluded.route_pattern,
          bunny_storage_zone = excluded.bunny_storage_zone,
          bunny_region = excluded.bunny_region,
          bunny_pull_zone_id = excluded.bunny_pull_zone_id,
          cdn_domain = excluded.cdn_domain,
          template_id = excluded.template_id,
          template_version = excluded.template_version,
          bunny_storage_key_enc = CASE
            WHEN excluded.bunny_storage_key_enc <> '' THEN excluded.bunny_storage_key_enc
            ELSE website_configs.bunny_storage_key_enc
          END,
          updated_at = excluded.updated_at`
      )
      .bind(
        cfg.website_id,
        cfg.site_name,
        cfg.site_url,
        cfg.route_pattern || '/news/{slug}',
        cfg.bunny_storage_zone,
        cfg.bunny_region,
        cfg.bunny_pull_zone_id,
        cfg.cdn_domain,
        cfg.template_id,
        cfg.template_version,
        cfg.bunny_storage_key_enc,
        cfg.updated_at
      )
      .run();
  }

  async deleteWebsiteConfig(websiteId: string): Promise<void> {
    await this.db.prepare('DELETE FROM website_configs WHERE website_id = ?').bind(websiteId).run();
  }

  async listCmsSyncRecords(
    since = '',
    limit = 200,
    sinceSeq?: number
  ): Promise<{ records: CmsSyncRecord[]; has_more: boolean; last_seq: number }> {
    await this.ensureCmsSyncTable();
    const safeLimit = Math.min(Math.max(limit || 200, 1), 500);
    const useSeq = typeof sinceSeq === 'number' && Number.isFinite(sinceSeq) && sinceSeq >= 0;

    const query = useSeq
      ? this.db
          .prepare(
            `SELECT entity_type, entity_key, payload_json, deleted, updated_at, updated_by, seq, rev
             FROM cms_sync_records
             WHERE seq > ? OR (seq = 0 AND ? = 0)
             ORDER BY seq ASC, updated_at ASC, entity_type ASC, entity_key ASC
             LIMIT ?`
          )
          .bind(sinceSeq, sinceSeq, safeLimit + 1)
      : since
        ? this.db
            .prepare(
              `SELECT entity_type, entity_key, payload_json, deleted, updated_at, updated_by, seq, rev
               FROM cms_sync_records
               WHERE updated_at > ?
               ORDER BY updated_at ASC, seq ASC, entity_type ASC, entity_key ASC
               LIMIT ?`
            )
            .bind(since, safeLimit + 1)
        : this.db
            .prepare(
              `SELECT entity_type, entity_key, payload_json, deleted, updated_at, updated_by, seq, rev
               FROM cms_sync_records
               ORDER BY seq ASC, updated_at ASC, entity_type ASC, entity_key ASC
               LIMIT ?`
            )
            .bind(safeLimit + 1);

    const rows = await query.all<{
      entity_type: CmsSyncEntityType;
      entity_key: string;
      payload_json: string;
      deleted: number;
      updated_at: string;
      updated_by: string;
      seq?: number;
      rev?: number;
    }>();
    const raw = rows.results || [];
    const has_more = raw.length > safeLimit;
    const sliced = has_more ? raw.slice(0, safeLimit) : raw;

    const metaRow = await this.db
      .prepare("SELECT int_value FROM cms_sync_meta WHERE key = 'sync_seq'")
      .first<{ int_value?: number }>();
    const maxRowSeq = sliced.reduce((acc, r) => Math.max(acc, Number(r.seq || 0)), 0);
    const last_seq = has_more ? maxRowSeq : Math.max(Number(metaRow?.int_value || 0), maxRowSeq, sinceSeq || 0);

    return {
      has_more,
      last_seq,
      records: sliced.map((r) => ({
        entity_type: r.entity_type,
        entity_key: r.entity_key,
        payload_json: r.payload_json,
        deleted: r.deleted !== 0,
        updated_at: r.updated_at,
        updated_by: r.updated_by || '',
        seq: Number(r.seq || 0),
        rev: Number(r.rev || 1)
      }))
    };
  }

  async upsertCmsSyncRecords(records: CmsSyncRecord[]): Promise<{ accepted: number; server_time: string; last_seq: number }> {
    await this.ensureCmsSyncTable();
    const serverTime = new Date().toISOString();
    const metaRow = await this.db
      .prepare("SELECT int_value FROM cms_sync_meta WHERE key = 'sync_seq'")
      .first<{ int_value?: number }>();
    const maxExistingRow = await this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM cms_sync_records')
      .first<{ max_seq?: number }>();
    let currentSeq = Math.max(Number(metaRow?.int_value || 0), Number(maxExistingRow?.max_seq || 0));

    if (records.length === 0) {
      return { accepted: 0, server_time: serverTime, last_seq: currentSeq };
    }

    // Reserve a strictly monotonic range of sequence numbers for this push batch
    const endSeq = currentSeq + records.length;
    await this.db
      .prepare("INSERT INTO cms_sync_meta (key, int_value) VALUES ('sync_seq', ?) ON CONFLICT(key) DO UPDATE SET int_value = MAX(cms_sync_meta.int_value, excluded.int_value)")
      .bind(endSeq)
      .run();

    const stmt = this.db.prepare(
      `INSERT INTO cms_sync_records (entity_type, entity_key, payload_json, deleted, updated_at, updated_by, seq, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(entity_type, entity_key) DO UPDATE SET
         payload_json = excluded.payload_json,
         deleted = excluded.deleted,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by,
         seq = excluded.seq,
         rev = cms_sync_records.rev + 1`
    );
    const smallBatch: D1PreparedStatement[] = [];
    for (const r of records) {
      currentSeq += 1;
      const bound = stmt.bind(
        r.entity_type,
        r.entity_key,
        r.payload_json,
        r.deleted ? 1 : 0,
        serverTime,
        r.updated_by || '',
        currentSeq
      );
      // Execute large HTML template payloads individually to avoid D1 batch payload limits
      if (r.payload_json.length > 40_000) {
        await bound.run();
      } else {
        smallBatch.push(bound);
        if (smallBatch.length >= 25) {
          await this.db.batch(smallBatch.splice(0, smallBatch.length));
        }
      }
    }
    if (smallBatch.length > 0) {
      await this.db.batch(smallBatch);
    }
    return { accepted: records.length, server_time: serverTime, last_seq: currentSeq };
  }
}

export class MemoryPublisherStore implements PublisherStore {
  private readonly nonces = new Map<string, number>();
  private readonly locks = new Map<string, { owner: string; expiresAt: number }>();
  private readonly jobs = new Map<string, JobRecord>();
  private readonly articles = new Map<string, PublishedArticleIndexEntry>();
  private readonly websiteConfigs = new Map<string, StoredWebsiteConfig>();
  private readonly cmsSync = new Map<string, CmsSyncRecord>();
  private cmsSyncSeq = 0;

  async consumeNonce(nonce: string, expiresAtSec: number): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);
    for (const [k, exp] of this.nonces.entries()) {
      if (exp < now) this.nonces.delete(k);
    }
    if (this.nonces.has(nonce)) return false;
    this.nonces.set(nonce, expiresAtSec);
    return true;
  }

  async acquireWebsiteLock(websiteId: string, owner: string, ttlSeconds: number): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);
    const existing = this.locks.get(websiteId);
    if (existing && existing.expiresAt >= now && existing.owner !== owner) return false;
    this.locks.set(websiteId, { owner, expiresAt: now + ttlSeconds });
    return true;
  }

  async releaseWebsiteLock(websiteId: string, owner: string): Promise<void> {
    const existing = this.locks.get(websiteId);
    if (existing && existing.owner === owner) this.locks.delete(websiteId);
  }

  async getJob(jobId: string): Promise<JobRecord | null> {
    const j = this.jobs.get(jobId);
    return j ? structuredClone(j) : null;
  }

  async upsertJob(job: JobRecord): Promise<void> {
    this.jobs.set(job.job_id, structuredClone(job));
  }

  async getJobsByBatch(batchId: string): Promise<JobRecord[]> {
    return Array.from(this.jobs.values())
      .filter((j) => j.batch_id === batchId)
      .map((j) => structuredClone(j));
  }

  async getJobsByBatchAndWebsite(batchId: string, websiteId: string): Promise<JobRecord[]> {
    return Array.from(this.jobs.values())
      .filter((j) => j.batch_id === batchId && j.website_id === websiteId)
      .map((j) => structuredClone(j));
  }

  async getArticleBySlug(websiteId: string, slug: string): Promise<PublishedArticleIndexEntry | null> {
    for (const a of this.articles.values()) {
      if (a.website_id === websiteId && a.slug === slug) return structuredClone(a);
    }
    return null;
  }

  async upsertPublishedArticle(entry: PublishedArticleIndexEntry): Promise<void> {
    this.articles.set(`${entry.website_id}::${entry.article_id}`, structuredClone(entry));
  }

  async commitPublishedArticleAndJob(entry: PublishedArticleIndexEntry, job: JobRecord): Promise<void> {
    this.articles.set(`${entry.website_id}::${entry.article_id}`, structuredClone(entry));
    this.jobs.set(job.job_id, structuredClone(job));
  }

  async deletePublishedArticle(websiteId: string, articleId: string): Promise<void> {
    this.articles.delete(`${websiteId}::${articleId}`);
  }

  async listPublishedArticles(websiteId: string): Promise<PublishedArticleIndexEntry[]> {
    return Array.from(this.articles.values())
      .filter((a) => a.website_id === websiteId)
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .map((a) => structuredClone(a));
  }

  async getBatchSummary(batchId: string): Promise<BatchSummary | null> {
    const jobs = await this.getJobsByBatch(batchId);
    return buildBatchSummary(batchId, jobs);
  }

  async getWebsiteConfig(websiteId: string): Promise<StoredWebsiteConfig | null> {
    const cfg = this.websiteConfigs.get(websiteId);
    return cfg ? structuredClone(cfg) : null;
  }

  async upsertWebsiteConfig(cfg: StoredWebsiteConfig): Promise<void> {
    const existing = this.websiteConfigs.get(cfg.website_id);
    const merged: StoredWebsiteConfig = {
      ...cfg,
      bunny_storage_key_enc: cfg.bunny_storage_key_enc || existing?.bunny_storage_key_enc || ''
    };
    this.websiteConfigs.set(cfg.website_id, structuredClone(merged));
  }

  async deleteWebsiteConfig(websiteId: string): Promise<void> {
    this.websiteConfigs.delete(websiteId);
  }

  async listCmsSyncRecords(
    since = '',
    limit = 200,
    sinceSeq?: number
  ): Promise<{ records: CmsSyncRecord[]; has_more: boolean; last_seq: number }> {
    const safeLimit = Math.min(Math.max(limit || 200, 1), 500);
    const useSeq = typeof sinceSeq === 'number' && Number.isFinite(sinceSeq) && sinceSeq >= 0;
    const filtered = Array.from(this.cmsSync.values())
      .filter((r) => (useSeq ? (r.seq || 0) > sinceSeq : !since || r.updated_at > since))
      .sort((a, b) =>
        (a.seq || 0) - (b.seq || 0) ||
        a.updated_at.localeCompare(b.updated_at) ||
        a.entity_type.localeCompare(b.entity_type) ||
        a.entity_key.localeCompare(b.entity_key)
      );
    const has_more = filtered.length > safeLimit;
    const records = (has_more ? filtered.slice(0, safeLimit) : filtered).map((r) => structuredClone(r));
    const maxRowSeq = records.reduce((acc, r) => Math.max(acc, Number(r.seq || 0)), 0);
    const last_seq = has_more ? maxRowSeq : Math.max(this.cmsSyncSeq, maxRowSeq, sinceSeq || 0);
    return { records, has_more, last_seq };
  }

  async upsertCmsSyncRecords(records: CmsSyncRecord[]): Promise<{ accepted: number; server_time: string; last_seq: number }> {
    const serverTime = new Date().toISOString();
    for (const r of records) {
      const k = `${r.entity_type}::${r.entity_key}`;
      const prev = this.cmsSync.get(k);
      this.cmsSyncSeq += 1;
      this.cmsSync.set(k, {
        ...structuredClone(r),
        updated_at: serverTime,
        seq: this.cmsSyncSeq,
        rev: (prev?.rev || 0) + 1
      });
    }
    return { accepted: records.length, server_time: serverTime, last_seq: this.cmsSyncSeq };
  }
}

function mapJobRow(row: RawJobRow): JobRecord {
  return {
    job_id: row.job_id,
    batch_id: row.batch_id,
    article_id: row.article_id,
    website_id: row.website_id,
    slug: row.slug,
    action: row.action,
    status: row.status,
    attempts: row.attempts,
    content_hash: row.content_hash,
    article_url: row.article_url,
    uploaded_files: row.uploaded_files_json ? (JSON.parse(row.uploaded_files_json) as string[]) : [],
    error_code: row.error_code,
    error_message: row.error_message,
    created_at: row.created_at,
    updated_at: row.updated_at,
    completed_at: row.completed_at
  };
}

function mapArticleRow(row: RawArticleRow): PublishedArticleIndexEntry {
  return {
    website_id: row.website_id,
    article_id: row.article_id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    category_name: row.category_name,
    category_slug: row.category_slug,
    author_name: row.author_name,
    featured_image_url: row.featured_image_url || '',
    featured_image_alt: row.featured_image_alt || '',
    published_at: row.published_at,
    modified_at: row.modified_at,
    article_url: row.article_url,
    content_hash: row.content_hash,
    robots_index: row.robots_index !== 0,
    template_id: row.template_id,
    template_version: row.template_version,
    content_json: JSON.parse(row.content_json) as UniversalContentJson
  };
}
