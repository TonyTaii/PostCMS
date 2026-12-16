import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_EDITORIAL_PROMPT,
  DEFAULT_SEO_PROMPT,
  REWRITE_TONES,
  type ArticleRecord,
  type PublicSettings,
  type PublishBatchRecord,
  type PublishLogRecord,
  type PublishQueueRecord,
  type WebsiteRecord,
  type WorkspaceRole
} from './types.js';

export const DATA_ROOT = process.env.POSTCMS_DATA_DIR
  ? path.resolve(process.env.POSTCMS_DATA_DIR)
  : process.cwd();
export const DATA_DIR = path.join(DATA_ROOT, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'cms.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS websites (
  website_id TEXT PRIMARY KEY,
  website_name TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  framework TEXT NOT NULL DEFAULT 'static',
  storage_type TEXT NOT NULL DEFAULT 'bunny',
  github_repo TEXT NOT NULL DEFAULT '',
  github_branch TEXT NOT NULL DEFAULT 'main',
  bunny_storage_zone TEXT NOT NULL DEFAULT '',
  bunny_region TEXT NOT NULL DEFAULT 'sg',
  bunny_pull_zone_id TEXT NOT NULL DEFAULT '',
  json_destination TEXT NOT NULL DEFAULT 'content/posts',
  image_destination TEXT NOT NULL DEFAULT 'media',
  image_public_base_url TEXT NOT NULL DEFAULT '',
  preview_url TEXT NOT NULL DEFAULT '',
  cloudflare_pages_project TEXT NOT NULL DEFAULT '',
  website_config_json TEXT NOT NULL DEFAULT '',
  publishing_status TEXT NOT NULL DEFAULT 'active',
  template_id TEXT NOT NULL DEFAULT 'NEWS01',
  template_version TEXT NOT NULL DEFAULT '1.0.0',
  route_pattern TEXT NOT NULL DEFAULT '/news/{slug}',
  origin_type TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  source_url TEXT NOT NULL DEFAULT '',
  source_name TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'article',
  date_added TEXT NOT NULL DEFAULT '',
  processing_status TEXT NOT NULL DEFAULT 'new',
  rewrite_mode TEXT NOT NULL DEFAULT 'rewrite',
  rewrite_tone TEXT NOT NULL DEFAULT '',
  rewrite_count INTEGER NOT NULL DEFAULT 0,
  extracted_text TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT 'Ban Biên Tập',
  source_attribution_json TEXT NOT NULL DEFAULT '{}',
  editorial_status TEXT NOT NULL DEFAULT 'draft',
  modified_date TEXT NOT NULL DEFAULT '',
  seo_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  focus_keyphrase TEXT NOT NULL DEFAULT '',
  keyphrase_synonyms TEXT NOT NULL DEFAULT '',
  canonical TEXT NOT NULL DEFAULT '',
  robots_json TEXT NOT NULL DEFAULT '{"index":true,"follow":true,"maxImagePreview":"large"}',
  og_json TEXT NOT NULL DEFAULT '{}',
  twitter_json TEXT NOT NULL DEFAULT '{}',
  schema_type TEXT NOT NULL DEFAULT 'NewsArticle',
  breadcrumb_title TEXT NOT NULL DEFAULT '',
  featured_image_path TEXT NOT NULL DEFAULT '',
  original_image_url TEXT NOT NULL DEFAULT '',
  image_filename TEXT NOT NULL DEFAULT '',
  image_alt TEXT NOT NULL DEFAULT '',
  image_caption TEXT NOT NULL DEFAULT '',
  image_credit TEXT NOT NULL DEFAULT '',
  image_width INTEGER NOT NULL DEFAULT 0,
  image_height INTEGER NOT NULL DEFAULT 0,
  image_mime_type TEXT NOT NULL DEFAULT 'image/webp',
  candidate_images_json TEXT NOT NULL DEFAULT '[]',
  validation_status TEXT NOT NULL DEFAULT '',
  validation_report TEXT NOT NULL DEFAULT '',
  publication_date TEXT NOT NULL DEFAULT '',
  scheduled_at TEXT NOT NULL DEFAULT '',
  last_commit_id TEXT NOT NULL DEFAULT '',
  deployment_status TEXT NOT NULL DEFAULT '',
  publish_status TEXT NOT NULL DEFAULT '',
  published_url TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  last_publish_error TEXT NOT NULL DEFAULT '',
  last_job_id TEXT NOT NULL DEFAULT '',
  UNIQUE(website_id, article_id)
);

CREATE INDEX IF NOT EXISTS idx_articles_website ON articles(website_id, id DESC);

CREATE TABLE IF NOT EXISTS publish_batches (
  batch_id TEXT PRIMARY KEY,
  total_articles INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  pending_count INTEGER NOT NULL DEFAULT 0,
  processing_count INTEGER NOT NULL DEFAULT 0,
  website_count INTEGER NOT NULL DEFAULT 0,
  batch_status TEXT NOT NULL DEFAULT 'QUEUED',
  created_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS publish_queue (
  job_id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  website_id TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'publish',
  status TEXT NOT NULL DEFAULT 'QUEUED',
  attempts INTEGER NOT NULL DEFAULT 0,
  worker_job_id TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  completed_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_queue_batch ON publish_queue(batch_id);

CREATE TABLE IF NOT EXISTS publish_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  article_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  storage_type TEXT NOT NULL DEFAULT '',
  commit_sha TEXT NOT NULL DEFAULT '',
  published_files TEXT NOT NULL DEFAULT '',
  image_files TEXT NOT NULL DEFAULT '',
  publication_time TEXT NOT NULL DEFAULT '',
  deployment_result TEXT NOT NULL DEFAULT '',
  error_details TEXT NOT NULL DEFAULT '',
  batch_id TEXT NOT NULL DEFAULT '',
  job_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT 'publish',
  article_url TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS website_templates (
  website_id TEXT PRIMARY KEY,
  template_mode TEXT NOT NULL DEFAULT 'NEWS01',
  active_template_id TEXT NOT NULL DEFAULT 'TPL-NEWS01',
  static_folder_path TEXT NOT NULL DEFAULT '',
  post_template_html TEXT NOT NULL DEFAULT '',
  card_template_html TEXT NOT NULL DEFAULT '',
  home_template_html TEXT NOT NULL DEFAULT '',
  archive_path TEXT NOT NULL DEFAULT '/tin-tuc/',
  archive_template_html TEXT NOT NULL DEFAULT '',
  archive_per_page INTEGER NOT NULL DEFAULT 9,
  home_grid_limit INTEGER NOT NULL DEFAULT 6,
  related_limit INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS saved_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source_website_id TEXT NOT NULL DEFAULT '',
  post_template_html TEXT NOT NULL DEFAULT '',
  card_template_html TEXT NOT NULL DEFAULT '',
  home_template_html TEXT NOT NULL DEFAULT '',
  archive_path TEXT NOT NULL DEFAULT '/tin-tuc/',
  archive_template_html TEXT NOT NULL DEFAULT '',
  archive_per_page INTEGER NOT NULL DEFAULT 9,
  home_grid_limit INTEGER NOT NULL DEFAULT 6,
  related_limit INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_outbox (
  map_key TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  dirty_version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  allowed_websites_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  last_login_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit_logs (
  log_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  website_id TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  changes_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_website ON audit_logs(website_id, created_at DESC);

CREATE TABLE IF NOT EXISTS article_versions (
  version_id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL,
  article_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  blocks_json TEXT NOT NULL DEFAULT '[]',
  seo_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_article_versions_lookup ON article_versions(website_id, article_id, created_at DESC);

CREATE TABLE IF NOT EXISTS media_assets (
  asset_id TEXT PRIMARY KEY,
  website_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/webp',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  local_path TEXT NOT NULL DEFAULT '',
  public_url TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_media_assets_site ON media_assets(website_id, created_at DESC);
`);

// Safe schema upgrade for existing local cms.db
for (const wddl of [
  "ALTER TABLE websites ADD COLUMN route_pattern TEXT NOT NULL DEFAULT '/news/{slug}';",
  "ALTER TABLE websites ADD COLUMN origin_type TEXT NOT NULL DEFAULT 'manual';"
]) {
  try {
    db.exec(wddl);
  } catch {
    // Column already exists
  }
}
for (const ddl of [
  "ALTER TABLE website_templates ADD COLUMN archive_path TEXT NOT NULL DEFAULT '/tin-tuc/';",
  "ALTER TABLE website_templates ADD COLUMN archive_template_html TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE website_templates ADD COLUMN archive_per_page INTEGER NOT NULL DEFAULT 9;",
  "ALTER TABLE saved_templates ADD COLUMN archive_path TEXT NOT NULL DEFAULT '/tin-tuc/';",
  "ALTER TABLE saved_templates ADD COLUMN archive_template_html TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE saved_templates ADD COLUMN archive_per_page INTEGER NOT NULL DEFAULT 9;"
]) {
  try {
    db.exec(ddl);
  } catch {
    // Column already exists
  }
}
try {
  db.exec("ALTER TABLE website_templates ADD COLUMN active_template_id TEXT NOT NULL DEFAULT 'TPL-NEWS01';");
} catch {
  // Column already exists
}
for (const addl of [
  "ALTER TABLE articles ADD COLUMN scheduled_at TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE articles ADD COLUMN created_by TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE articles ADD COLUMN updated_by TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE articles ADD COLUMN approved_by TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE articles ADD COLUMN published_by TEXT NOT NULL DEFAULT '';",
  "ALTER TABLE articles ADD COLUMN deleted_at TEXT NOT NULL DEFAULT '';"
]) {
  try {
    db.exec(addl);
  } catch {
    // Column already exists
  }
}

db.exec(`
CREATE INDEX IF NOT EXISTS idx_articles_site_status ON articles(website_id, editorial_status);
CREATE INDEX IF NOT EXISTS idx_articles_site_slug ON articles(website_id, slug);
CREATE INDEX IF NOT EXISTS idx_articles_site_publish ON articles(website_id, publish_status);
CREATE INDEX IF NOT EXISTS idx_articles_deleted ON articles(website_id, deleted_at);
`);

// Fresh installations start clean (no auto-seeded dummy sites that could pollute team D1 sync).

export type DbMutationEntityType = 'website' | 'article' | 'website_template' | 'saved_template' | 'setting' | 'user' | 'audit_log';

export interface DbMutationEvent {
  entityType: DbMutationEntityType;
  entityKey: string;
  deleted?: boolean;
}

const SHARED_SYNC_SETTINGS = new Set([
  'AUTHORS_JSON',
  'EDITORIAL_PROMPT',
  'SEO_PROMPT',
  'DEFAULT_LANGUAGE',
  'EDITORIAL_STYLE',
  'DEFAULT_REWRITE_MODE',
  'AI_PROVIDER',
  'AI_MODEL',
  'AI_TEMPERATURE'
]);

const mutationListeners = new Set<(evt: DbMutationEvent) => void>();
let suppressMutationsDepth = 0;

export function onDbMutation(listener: (evt: DbMutationEvent) => void): () => void {
  mutationListeners.add(listener);
  return () => mutationListeners.delete(listener);
}

export function withMutationSuppressed<T>(fn: () => T): T {
  suppressMutationsDepth++;
  try {
    return fn();
  } finally {
    suppressMutationsDepth = Math.max(0, suppressMutationsDepth - 1);
  }
}

export function emitDbMutation(evt: DbMutationEvent): void {
  if (suppressMutationsDepth > 0) return;
  for (const listener of mutationListeners) {
    try {
      listener(evt);
    } catch {
      // keep DB writes resilient
    }
  }
}

export function isSharedSyncSetting(key: string): boolean {
  return SHARED_SYNC_SETTINGS.has(key);
}

export interface SyncOutboxRow {
  map_key: string;
  entity_type: DbMutationEntityType;
  entity_key: string;
  deleted: number;
  dirty_version: number;
  updated_at: string;
}

export function enqueueSyncOutbox(entityType: DbMutationEntityType, entityKey: string, deleted = false): void {
  const mapKey = `${entityType}::${entityKey}`;
  db.prepare(`
    INSERT INTO sync_outbox (map_key, entity_type, entity_key, deleted, dirty_version, updated_at)
    VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT(map_key) DO UPDATE SET
      deleted = excluded.deleted,
      dirty_version = sync_outbox.dirty_version + 1,
      updated_at = excluded.updated_at
  `).run(mapKey, entityType, entityKey, deleted ? 1 : 0, new Date().toISOString());
}

export function listSyncOutbox(): SyncOutboxRow[] {
  return db
    .prepare('SELECT map_key, entity_type, entity_key, deleted, dirty_version, updated_at FROM sync_outbox ORDER BY updated_at ASC')
    .all() as unknown as SyncOutboxRow[];
}

export function clearSyncOutboxIfVersion(entries: Array<{ map_key: string; dirty_version: number }>): void {
  const stmt = db.prepare('DELETE FROM sync_outbox WHERE map_key = ? AND dirty_version = ?');
  for (const e of entries) {
    stmt.run(e.map_key, e.dirty_version);
  }
}

export function countSyncOutbox(): number {
  const row = db.prepare('SELECT COUNT(*) AS c FROM sync_outbox').get() as { c: number } | undefined;
  return Number(row?.c || 0);
}

export function clearAllSyncOutbox(): void {
  db.prepare('DELETE FROM sync_outbox').run();
}

const SENSITIVE_SETTING_KEYS = new Set([
  'AI_API_KEY',
  'BUNNY_STORAGE_KEY',
  'BUNNY_ACCOUNT_KEY',
  'GITHUB_TOKEN',
  'PUBLISHER_HMAC_SECRET'
]);

function isSensitiveSetting(key: string): boolean {
  return SENSITIVE_SETTING_KEYS.has(key) || key.startsWith('BUNNY_KEY_');
}

function getLocalSecretKey(): Buffer {
  const seed = `postcms-v1|${os.hostname()}|${os.userInfo().username}|${DATA_DIR}`;
  return crypto.scryptSync(seed, 'postcms-local-vault-salt-v1', 32);
}

function encryptSecretValue(plain: string): string {
  if (!plain || plain.startsWith('enc:v1:')) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getLocalSecretKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecretValue(stored: string): string {
  if (!stored || !stored.startsWith('enc:v1:')) return stored;
  try {
    const [, , ivHex, tagHex, dataHex] = stored.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getLocalSecretKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function getSetting(key: string): string {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return '';
  return isSensitiveSetting(key) ? decryptSecretValue(row.value) : row.value;
}

export function setSetting(key: string, value: string): void {
  const storedValue = isSensitiveSetting(key) && value ? encryptSecretValue(value) : value;
  const prevRow = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  const prevPlain = prevRow ? (isSensitiveSetting(key) ? decryptSecretValue(prevRow.value) : prevRow.value) : '';
  const changed = !prevRow || prevPlain !== value;
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    storedValue
  );
  if (changed && SHARED_SYNC_SETTINGS.has(key)) {
    emitDbMutation({ entityType: 'setting', entityKey: key });
  }
}

export function getWorkspaceRole(): WorkspaceRole {
  const raw = getSetting('WORKSPACE_ROLE').trim().toLowerCase();
  return raw === 'editor' ? 'editor' : 'admin';
}

export function getPublicSettings(): PublicSettings {
  let authors: Array<{ id: string; name: string; role?: string; isDefault?: boolean }> = [
    { id: 'author-default', name: 'Ban Biên Tập', role: 'Biên tập viên', isDefault: true }
  ];
  const rawAuthors = getSetting('AUTHORS_JSON');
  if (rawAuthors) {
    try {
      const parsed = JSON.parse(rawAuthors);
      if (Array.isArray(parsed) && parsed.length > 0) {
        authors = parsed;
      }
    } catch {
      // keep default
    }
  }
  const defaultAuthor = (authors.find((a) => a.isDefault) || authors[0])?.name || 'Ban Biên Tập';

  return {
    aiProvider: getSetting('AI_PROVIDER') || 'gemini',
    aiModel: getSetting('AI_MODEL') || 'gemini-2.5-flash',
    aiTemperature: Number(getSetting('AI_TEMPERATURE') || '0.4'),
    editorialPrompt: getSetting('EDITORIAL_PROMPT') || DEFAULT_EDITORIAL_PROMPT,
    seoPrompt: getSetting('SEO_PROMPT') || DEFAULT_SEO_PROMPT,
    defaultLanguage: getSetting('DEFAULT_LANGUAGE') || 'vi-VN',
    editorialStyle: getSetting('EDITORIAL_STYLE') || REWRITE_TONES[0],
    defaultRewriteMode: (getSetting('DEFAULT_REWRITE_MODE') || 'rewrite') as 'rewrite' | 'keep_source',
    publisherWorkerUrl: getSetting('PUBLISHER_WORKER_URL').replace(/\/+$/, ''),
    cloudflareAccountId: getSetting('CLOUDFLARE_ACCOUNT_ID'),
    hasAiApiKey: Boolean(getSetting('AI_API_KEY')),
    hasGithubToken: Boolean(getSetting('GITHUB_TOKEN')),
    hasBunnyStorageKey: Boolean(getSetting('BUNNY_STORAGE_KEY')),
    hasBunnyAccountKey: Boolean(getSetting('BUNNY_ACCOUNT_KEY')),
    hasCloudflareToken: Boolean(getSetting('CLOUDFLARE_TOKEN')),
    hasPublisherHmacSecret: Boolean(getSetting('PUBLISHER_HMAC_SECRET')),
    availableTones: REWRITE_TONES,
    authors,
    defaultAuthor,
    workspaceRole: getWorkspaceRole()
  };
}

export function listWebsites(): WebsiteRecord[] {
  return db.prepare('SELECT * FROM websites ORDER BY website_id ASC').all() as unknown as WebsiteRecord[];
}

export function getWebsite(websiteId: string): WebsiteRecord | undefined {
  return db.prepare('SELECT * FROM websites WHERE website_id = ?').get(websiteId) as unknown as WebsiteRecord | undefined;
}

export function upsertWebsite(site: WebsiteRecord): void {
  db.prepare(`
    INSERT INTO websites (
      website_id, website_name, domain, framework, storage_type,
      github_repo, github_branch, bunny_storage_zone, bunny_region, bunny_pull_zone_id,
      json_destination, image_destination, image_public_base_url, preview_url,
      cloudflare_pages_project, website_config_json, publishing_status, template_id, template_version, route_pattern, origin_type
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(website_id) DO UPDATE SET
      website_name = excluded.website_name,
      domain = excluded.domain,
      framework = excluded.framework,
      storage_type = excluded.storage_type,
      github_repo = excluded.github_repo,
      github_branch = excluded.github_branch,
      bunny_storage_zone = excluded.bunny_storage_zone,
      bunny_region = excluded.bunny_region,
      bunny_pull_zone_id = excluded.bunny_pull_zone_id,
      json_destination = excluded.json_destination,
      image_destination = excluded.image_destination,
      image_public_base_url = excluded.image_public_base_url,
      preview_url = excluded.preview_url,
      cloudflare_pages_project = excluded.cloudflare_pages_project,
      website_config_json = excluded.website_config_json,
      publishing_status = excluded.publishing_status,
      template_id = excluded.template_id,
      template_version = excluded.template_version,
      route_pattern = excluded.route_pattern,
      origin_type = CASE
        WHEN excluded.origin_type = 'wp_convert' THEN 'wp_convert'
        WHEN websites.origin_type = 'wp_convert' THEN 'wp_convert'
        ELSE excluded.origin_type
      END
  `).run(
    site.website_id.trim(),
    site.website_name || site.website_id,
    site.domain || '',
    site.framework || 'static',
    site.storage_type || 'bunny',
    site.github_repo || '',
    site.github_branch || 'main',
    site.bunny_storage_zone || '',
    site.bunny_region || 'sg',
    site.bunny_pull_zone_id || '',
    site.json_destination || 'content/posts',
    site.image_destination || 'media',
    site.image_public_base_url || '',
    site.preview_url || '',
    site.cloudflare_pages_project || '',
    site.website_config_json || '',
    site.publishing_status || 'active',
    site.template_id || 'NEWS01',
    site.template_version || '1.0.0',
    site.route_pattern || '/news/{slug}',
    site.origin_type === 'wp_convert' ? 'wp_convert' : 'manual'
  );
  emitDbMutation({ entityType: 'website', entityKey: site.website_id.trim() });
}

export function deleteWebsite(websiteId: string): void {
  db.prepare('DELETE FROM articles WHERE website_id = ?').run(websiteId);
  db.prepare('DELETE FROM website_templates WHERE website_id = ?').run(websiteId);
  db.prepare('DELETE FROM article_versions WHERE website_id = ?').run(websiteId);
  db.prepare('DELETE FROM media_assets WHERE website_id = ?').run(websiteId);
  db.prepare('DELETE FROM publish_queue WHERE website_id = ?').run(websiteId);
  db.prepare('DELETE FROM settings WHERE key = ?').run(`BUNNY_STORAGE_KEY_${websiteId}`);
  db.prepare('DELETE FROM websites WHERE website_id = ?').run(websiteId);
  emitDbMutation({ entityType: 'website', entityKey: websiteId, deleted: true });
}

export function generateNextArticleId(_websiteId: string): string {
  // Distributed collision-free ID (sortable base36 timestamp + 4-char crypto random)
  // Prevents two users on different machines/networks from generating the same ART-xxxx ID.
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ART-${ts}-${rnd}`;
}

export function listArticles(websiteId: string, opts?: { includeTrash?: boolean }): ArticleRecord[] {
  if (opts?.includeTrash) {
    return db
      .prepare('SELECT * FROM articles WHERE website_id = ? ORDER BY id DESC')
      .all(websiteId) as unknown as ArticleRecord[];
  }
  return db
    .prepare("SELECT * FROM articles WHERE website_id = ? AND deleted_at = '' ORDER BY id DESC")
    .all(websiteId) as unknown as ArticleRecord[];
}

export function listTrashedArticles(websiteId: string): ArticleRecord[] {
  return db
    .prepare("SELECT * FROM articles WHERE website_id = ? AND deleted_at != '' ORDER BY deleted_at DESC")
    .all(websiteId) as unknown as ArticleRecord[];
}

export function getArticleStatsByWebsite(): Map<
  string,
  { total: number; published: number; approved: number; errors: number; trashed: number }
> {
  const rows = db
    .prepare(
      `SELECT
         website_id,
         SUM(CASE WHEN deleted_at = '' THEN 1 ELSE 0 END) AS total,
         SUM(CASE WHEN deleted_at = '' AND (editorial_status = 'published' OR publish_status = 'PUBLISHED') THEN 1 ELSE 0 END) AS published,
         SUM(CASE WHEN deleted_at = '' AND editorial_status = 'approved' THEN 1 ELSE 0 END) AS approved,
         SUM(CASE WHEN deleted_at = '' AND (processing_status = 'error' OR validation_status = 'ERROR') THEN 1 ELSE 0 END) AS errors,
         SUM(CASE WHEN deleted_at != '' THEN 1 ELSE 0 END) AS trashed
       FROM articles
       GROUP BY website_id`
    )
    .all() as Array<{
    website_id: string;
    total: number;
    published: number;
    approved: number;
    errors: number;
    trashed: number;
  }>;
  const map = new Map<string, { total: number; published: number; approved: number; errors: number; trashed: number }>();
  for (const r of rows) {
    map.set(r.website_id, {
      total: Number(r.total || 0),
      published: Number(r.published || 0),
      approved: Number(r.approved || 0),
      errors: Number(r.errors || 0),
      trashed: Number(r.trashed || 0)
    });
  }
  return map;
}

export function softDeleteArticle(websiteId: string, articleId: string): void {
  const now = new Date().toISOString();
  db.prepare('UPDATE articles SET deleted_at = ?, modified_date = ? WHERE website_id = ? AND article_id = ?').run(
    now,
    now,
    websiteId,
    articleId
  );
  emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}` });
}

export function restoreArticle(websiteId: string, articleId: string): void {
  const now = new Date().toISOString();
  db.prepare("UPDATE articles SET deleted_at = '', modified_date = ? WHERE website_id = ? AND article_id = ?").run(
    now,
    websiteId,
    articleId
  );
  emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}` });
}

export function saveArticleVersion(art: ArticleRecord, reason: string, createdBy: string): void {
  const versionId = `VER-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO article_versions (
      version_id, website_id, article_id, title, slug, excerpt, blocks_json,
      seo_title, meta_description, reason, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    versionId,
    art.website_id,
    art.article_id,
    art.title || '',
    art.slug || '',
    art.excerpt || '',
    art.blocks_json || '[]',
    art.seo_title || '',
    art.meta_description || '',
    reason,
    createdBy,
    now
  );
  // Keep latest 10 versions per article
  db.prepare(`
    DELETE FROM article_versions
    WHERE website_id = ? AND article_id = ? AND version_id NOT IN (
      SELECT version_id FROM article_versions
      WHERE website_id = ? AND article_id = ?
      ORDER BY created_at DESC LIMIT 10
    )
  `).run(art.website_id, art.article_id, art.website_id, art.article_id);
}

export function pruneOldLogs(days = 90): { auditDeleted: number; publishDeleted: number } {
  const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
  const r1 = db.prepare("DELETE FROM audit_logs WHERE created_at != '' AND created_at < ?").run(cutoff);
  const r2 = db.prepare("DELETE FROM publish_logs WHERE publication_time != '' AND publication_time < ?").run(cutoff);
  return { auditDeleted: Number(r1.changes || 0), publishDeleted: Number(r2.changes || 0) };
}

export function getArticle(websiteId: string, articleId: string): ArticleRecord | undefined {
  return db
    .prepare('SELECT * FROM articles WHERE website_id = ? AND article_id = ?')
    .get(websiteId, articleId) as unknown as ArticleRecord | undefined;
}

const ALLOWED_ARTICLE_COLUMNS = new Set([
  'source_url',
  'source_name',
  'source_type',
  'date_added',
  'processing_status',
  'rewrite_mode',
  'rewrite_tone',
  'rewrite_count',
  'extracted_text',
  'error_message',
  'title',
  'slug',
  'excerpt',
  'blocks_json',
  'category',
  'tags',
  'author',
  'source_attribution_json',
  'editorial_status',
  'modified_date',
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
  'image_width',
  'image_height',
  'image_mime_type',
  'candidate_images_json',
  'validation_status',
  'validation_report',
  'publication_date',
  'scheduled_at',
  'last_commit_id',
  'deployment_status',
  'publish_status',
  'published_url',
  'content_hash',
  'last_publish_error',
  'last_job_id',
  'created_by',
  'updated_by',
  'approved_by',
  'published_by',
  'deleted_at'
]);

export function updateArticleFields(websiteId: string, articleId: string, fields: Partial<ArticleRecord>): void {
  const keys = Object.keys(fields).filter((k) => ALLOWED_ARTICLE_COLUMNS.has(k));
  if (keys.length === 0) return;
  const setClause = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => (fields as Record<string, string | number>)[k]);
  db.prepare(`UPDATE articles SET ${setClause} WHERE website_id = ? AND article_id = ?`).run(
    ...values,
    websiteId,
    articleId
  );
  emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}` });
}

export function upsertArticleFull(article: ArticleRecord): void {
  const cols = [
    'article_id',
    'website_id',
    'source_url',
    'source_name',
    'source_type',
    'date_added',
    'processing_status',
    'rewrite_mode',
    'rewrite_tone',
    'rewrite_count',
    'extracted_text',
    'error_message',
    'title',
    'slug',
    'excerpt',
    'blocks_json',
    'category',
    'tags',
    'author',
    'source_attribution_json',
    'editorial_status',
    'modified_date',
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
    'image_width',
    'image_height',
    'image_mime_type',
    'candidate_images_json',
    'validation_status',
    'validation_report',
    'publication_date',
    'scheduled_at',
    'last_commit_id',
    'deployment_status',
    'publish_status',
    'published_url',
    'content_hash',
    'last_publish_error',
    'last_job_id',
    'created_by',
    'updated_by',
    'approved_by',
    'published_by',
    'deleted_at'
  ] as const;

  const placeholders = cols.map(() => '?').join(', ');
  const updates = cols
    .filter((c) => c !== 'article_id' && c !== 'website_id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');
  const rec = article as unknown as Record<string, string | number | undefined>;
  const values = cols.map((c) => {
    const v = rec[c];
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return v;
    return c === 'rewrite_count' || c === 'image_width' || c === 'image_height' ? 0 : '';
  });

  db.prepare(
    `INSERT INTO articles (${cols.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(website_id, article_id) DO UPDATE SET ${updates}`
  ).run(...values);
}

export function deleteArticle(websiteId: string, articleId: string): void {
  db.prepare('DELETE FROM articles WHERE website_id = ? AND article_id = ?').run(websiteId, articleId);
  emitDbMutation({ entityType: 'article', entityKey: `${websiteId}::${articleId}`, deleted: true });
}

export function appendPublishLog(entry: Omit<PublishLogRecord, 'id' | 'timestamp'>): void {
  db.prepare(`
    INSERT INTO publish_logs (
      timestamp, article_id, website_id, storage_type, commit_sha,
      published_files, image_files, publication_time, deployment_result,
      error_details, batch_id, job_id, action, article_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    new Date().toISOString(),
    entry.article_id,
    entry.website_id,
    entry.storage_type,
    entry.commit_sha,
    entry.published_files,
    entry.image_files,
    entry.publication_time,
    entry.deployment_result,
    entry.error_details,
    entry.batch_id,
    entry.job_id,
    entry.action,
    entry.article_url
  );
}

export function listPublishLogs(limit = 200): PublishLogRecord[] {
  return db.prepare('SELECT * FROM publish_logs ORDER BY id DESC LIMIT ?').all(limit) as unknown as PublishLogRecord[];
}

export function listBatches(): PublishBatchRecord[] {
  return db.prepare('SELECT * FROM publish_batches ORDER BY created_at DESC LIMIT 100').all() as unknown as PublishBatchRecord[];
}

export function listQueueJobs(batchId?: string): PublishQueueRecord[] {
  if (batchId) {
    return db
      .prepare('SELECT * FROM publish_queue WHERE batch_id = ? ORDER BY created_at DESC')
      .all(batchId) as unknown as PublishQueueRecord[];
  }
  return db.prepare('SELECT * FROM publish_queue ORDER BY created_at DESC LIMIT 200').all() as unknown as PublishQueueRecord[];
}

export function recalculateBatchStats(batchId: string): void {
  const jobs = listQueueJobs(batchId);
  if (jobs.length === 0) return;

  let success = 0;
  let failed = 0;
  let pending = 0;
  let processing = 0;
  const siteSet = new Set<string>();

  for (const j of jobs) {
    siteSet.add(j.website_id);
    const st = j.status.toUpperCase();
    if (st === 'PUBLISHED') success++;
    else if (st === 'FAILED') failed++;
    else if (st === 'QUEUED' || st === 'RETRYING') pending++;
    else if (st === 'SENDING' || st === 'PROCESSING' || st === 'UPLOADING') processing++;
  }

  let status = 'QUEUED';
  let completedAt = '';
  if (processing > 0 || (pending > 0 && (success > 0 || failed > 0))) {
    status = 'PROCESSING';
  } else if (pending === 0 && processing === 0) {
    completedAt = new Date().toISOString();
    if (failed === 0 && success > 0) status = 'COMPLETED';
    else if (success === 0 && failed > 0) status = 'FAILED';
    else if (success > 0 && failed > 0) status = 'PARTIAL_FAILED';
    else status = 'CANCELLED';
  }

  const existing = db.prepare('SELECT created_at, completed_at FROM publish_batches WHERE batch_id = ?').get(batchId) as
    | { created_at: string; completed_at: string }
    | undefined;

  db.prepare(`
    INSERT INTO publish_batches (
      batch_id, total_articles, success_count, failed_count, pending_count,
      processing_count, website_count, batch_status, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(batch_id) DO UPDATE SET
      total_articles = excluded.total_articles,
      success_count = excluded.success_count,
      failed_count = excluded.failed_count,
      pending_count = excluded.pending_count,
      processing_count = excluded.processing_count,
      website_count = excluded.website_count,
      batch_status = excluded.batch_status,
      completed_at = excluded.completed_at
  `).run(
    batchId,
    jobs.length,
    success,
    failed,
    pending,
    processing,
    siteSet.size,
    status,
    existing?.created_at || new Date().toISOString(),
    completedAt || existing?.completed_at || ''
  );
}
