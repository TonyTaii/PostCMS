import crypto from 'node:crypto';
import {
  db,
  deleteArticle,
  deleteWebsite,
  getArticle,
  getSetting,
  getWebsite,
  isSharedSyncSetting,
  listWebsites,
  onDbMutation,
  setSetting,
  upsertArticleFull,
  upsertWebsite,
  withMutationSuppressed,
  type DbMutationEntityType,
  type DbMutationEvent
} from '../db.js';
import type { ArticleRecord, WebsiteRecord } from '../types.js';
import { callPublisherWorker } from './publisher.js';

interface RemoteSyncRecord {
  entity_type: DbMutationEntityType;
  entity_key: string;
  payload_json: string;
  deleted: boolean;
  updated_at: string;
  updated_by: string;
}

export interface D1SyncStatus {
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
}

const SHARED_SETTING_KEYS = [
  'AUTHORS_JSON',
  'EDITORIAL_PROMPT',
  'SEO_PROMPT',
  'DEFAULT_LANGUAGE',
  'EDITORIAL_STYLE',
  'DEFAULT_REWRITE_MODE',
  'AI_PROVIDER',
  'AI_MODEL',
  'AI_TEMPERATURE'
];

const outbox = new Map<string, { entity_type: DbMutationEntityType; entity_key: string; deleted: boolean }>();

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let initialTimer: ReturnType<typeof setTimeout> | null = null;
let initialized = false;

const state = {
  syncing: false,
  lastSyncAt: '',
  lastPushAt: '',
  lastPullCount: 0,
  lastError: '',
  remoteChangeVersion: 0
};

function getOrCreateClientId(): string {
  let id = getSetting('D1_SYNC_CLIENT_ID').trim();
  if (!id) {
    id = `${process.platform}-${crypto.randomUUID().slice(0, 8)}`;
    withMutationSuppressed(() => setSetting('D1_SYNC_CLIENT_ID', id));
  }
  return id;
}

export function isD1SyncConfigured(): boolean {
  const url = getSetting('PUBLISHER_WORKER_URL').trim();
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  return Boolean(url && secret.length >= 16);
}

export function getD1SyncStatus(): D1SyncStatus {
  return {
    configured: isD1SyncConfigured(),
    syncing: state.syncing,
    clientId: getOrCreateClientId(),
    cursor: getSetting('D1_SYNC_CURSOR').trim(),
    lastSyncAt: state.lastSyncAt,
    lastPushAt: state.lastPushAt,
    lastPullCount: state.lastPullCount,
    pendingPushCount: outbox.size,
    lastError: state.lastError,
    remoteChangeVersion: state.remoteChangeVersion
  };
}

function serializeEntityForPush(entityType: DbMutationEntityType, entityKey: string): string | null {
  if (entityType === 'website') {
    const site = getWebsite(entityKey);
    return site ? JSON.stringify(site) : null;
  }
  if (entityType === 'article') {
    const sep = entityKey.indexOf('::');
    if (sep <= 0) return null;
    const websiteId = entityKey.slice(0, sep);
    const articleId = entityKey.slice(sep + 2);
    const art = getArticle(websiteId, articleId);
    if (!art) return null;
    const { id: _localId, ...rest } = art;
    return JSON.stringify(rest);
  }
  if (entityType === 'website_template') {
    const row = db
      .prepare('SELECT * FROM website_templates WHERE website_id = ?')
      .get(entityKey) as Record<string, unknown> | undefined;
    if (!row) return null;
    // Strip OS-specific static_folder_path so Windows paths never overwrite macOS paths
    const { static_folder_path: _localPath, ...rest } = row;
    return JSON.stringify(rest);
  }
  if (entityType === 'saved_template') {
    const row = db
      .prepare('SELECT * FROM saved_templates WHERE id = ?')
      .get(entityKey) as Record<string, unknown> | undefined;
    return row ? JSON.stringify(row) : null;
  }
  if (entityType === 'setting') {
    if (!isSharedSyncSetting(entityKey)) return null;
    return JSON.stringify({ key: entityKey, value: getSetting(entityKey) });
  }
  return null;
}

function applyRemoteRecord(rec: RemoteSyncRecord): void {
  if (rec.entity_type === 'website') {
    if (rec.deleted) {
      deleteWebsite(rec.entity_key);
      return;
    }
    const site = JSON.parse(rec.payload_json) as WebsiteRecord;
    if (site?.website_id) upsertWebsite(site);
    return;
  }

  if (rec.entity_type === 'article') {
    const sep = rec.entity_key.indexOf('::');
    if (sep <= 0) return;
    const websiteId = rec.entity_key.slice(0, sep);
    const articleId = rec.entity_key.slice(sep + 2);
    if (rec.deleted) {
      deleteArticle(websiteId, articleId);
      return;
    }
    const art = JSON.parse(rec.payload_json) as ArticleRecord;
    if (art?.website_id && art?.article_id) {
      upsertArticleFull(art);
    }
    return;
  }

  if (rec.entity_type === 'website_template') {
    if (rec.deleted) {
      db.prepare('DELETE FROM website_templates WHERE website_id = ?').run(rec.entity_key);
      return;
    }
    const tpl = JSON.parse(rec.payload_json) as Record<string, unknown>;
    const websiteId = String(tpl.website_id || rec.entity_key).trim();
    if (!websiteId) return;
    const existing = db
      .prepare('SELECT static_folder_path FROM website_templates WHERE website_id = ?')
      .get(websiteId) as { static_folder_path?: string } | undefined;
    const preservedLocalPath = existing?.static_folder_path || '';
    db.prepare(`
      INSERT INTO website_templates (
        website_id, template_mode, active_template_id, static_folder_path,
        post_template_html, card_template_html, home_template_html,
        archive_path, archive_template_html, archive_per_page,
        home_grid_limit, related_limit, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(website_id) DO UPDATE SET
        template_mode = excluded.template_mode,
        active_template_id = excluded.active_template_id,
        post_template_html = excluded.post_template_html,
        card_template_html = excluded.card_template_html,
        home_template_html = excluded.home_template_html,
        archive_path = excluded.archive_path,
        archive_template_html = excluded.archive_template_html,
        archive_per_page = excluded.archive_per_page,
        home_grid_limit = excluded.home_grid_limit,
        related_limit = excluded.related_limit,
        updated_at = excluded.updated_at
    `).run(
      websiteId,
      String(tpl.template_mode || 'NEWS01'),
      String(tpl.active_template_id || 'TPL-NEWS01'),
      preservedLocalPath,
      String(tpl.post_template_html || ''),
      String(tpl.card_template_html || ''),
      String(tpl.home_template_html || ''),
      String(tpl.archive_path || '/tin-tuc/'),
      String(tpl.archive_template_html || ''),
      Number(tpl.archive_per_page) || 9,
      Number(tpl.home_grid_limit) || 6,
      Number(tpl.related_limit) || 4,
      String(tpl.updated_at || rec.updated_at || new Date().toISOString())
    );
    return;
  }

  if (rec.entity_type === 'saved_template') {
    if (rec.deleted) {
      db.prepare('DELETE FROM saved_templates WHERE id = ?').run(rec.entity_key);
      return;
    }
    const st = JSON.parse(rec.payload_json) as Record<string, unknown>;
    const id = String(st.id || rec.entity_key).trim();
    if (!id) return;
    db.prepare(`
      INSERT INTO saved_templates (
        id, name, description, source_website_id,
        post_template_html, card_template_html, home_template_html,
        archive_path, archive_template_html, archive_per_page,
        home_grid_limit, related_limit, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        description = excluded.description,
        source_website_id = excluded.source_website_id,
        post_template_html = excluded.post_template_html,
        card_template_html = excluded.card_template_html,
        home_template_html = excluded.home_template_html,
        archive_path = excluded.archive_path,
        archive_template_html = excluded.archive_template_html,
        archive_per_page = excluded.archive_per_page,
        home_grid_limit = excluded.home_grid_limit,
        related_limit = excluded.related_limit,
        updated_at = excluded.updated_at
    `).run(
      id,
      String(st.name || id),
      String(st.description || ''),
      String(st.source_website_id || ''),
      String(st.post_template_html || ''),
      String(st.card_template_html || ''),
      String(st.home_template_html || ''),
      String(st.archive_path || '/tin-tuc/'),
      String(st.archive_template_html || ''),
      Number(st.archive_per_page) || 9,
      Number(st.home_grid_limit) || 6,
      Number(st.related_limit) || 4,
      String(st.updated_at || rec.updated_at || new Date().toISOString())
    );
    return;
  }

  if (rec.entity_type === 'setting') {
    if (!isSharedSyncSetting(rec.entity_key)) return;
    const parsed = JSON.parse(rec.payload_json) as { key?: string; value?: string };
    if (typeof parsed.value === 'string') {
      setSetting(rec.entity_key, parsed.value);
    }
  }
}

function chunkRecordsByBytes<T extends { payload_json: string }>(
  records: T[],
  maxBytes = 240_000,
  maxItems = 25
): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentBytes = 0;

  for (const rec of records) {
    const recBytes = Buffer.byteLength(rec.payload_json || '', 'utf8') + 256;
    if (current.length > 0 && (current.length >= maxItems || currentBytes + recBytes > maxBytes)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(rec);
    currentBytes += recBytes;
    if (currentBytes >= maxBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export async function flushD1Outbox(): Promise<number> {
  if (!isD1SyncConfigured() || outbox.size === 0) return 0;

  const entries = Array.from(outbox.entries());
  const payloadRecords: Array<{
    entity_type: DbMutationEntityType;
    entity_key: string;
    payload_json: string;
    deleted: boolean;
  }> = [];
  const keysToClear: string[] = [];

  for (const [mapKey, item] of entries) {
    keysToClear.push(mapKey);
    if (item.deleted) {
      payloadRecords.push({
        entity_type: item.entity_type,
        entity_key: item.entity_key,
        payload_json: '{}',
        deleted: true
      });
    } else {
      const json = serializeEntityForPush(item.entity_type, item.entity_key);
      if (json !== null) {
        payloadRecords.push({
          entity_type: item.entity_type,
          entity_key: item.entity_key,
          payload_json: json,
          deleted: false
        });
      }
    }
  }

  if (payloadRecords.length === 0) {
    for (const k of keysToClear) outbox.delete(k);
    return 0;
  }

  const clientId = getOrCreateClientId();
  let totalAccepted = 0;
  for (const chunk of chunkRecordsByBytes(payloadRecords)) {
    const res = await callPublisherWorker<{ accepted: number; server_time: string }>('POST', '/api/v1/cms/sync/push', {
      client_id: clientId,
      records: chunk
    });
    totalAccepted += res.accepted || chunk.length;
  }

  for (const k of keysToClear) outbox.delete(k);
  state.lastPushAt = new Date().toISOString();
  state.lastError = '';
  return totalAccepted;
}

export async function pullFromD1(fullResync = false): Promise<{ pulled: number; applied: number }> {
  if (!isD1SyncConfigured()) return { pulled: 0, applied: 0 };

  const clientId = getOrCreateClientId();
  let cursor = fullResync ? '' : getSetting('D1_SYNC_CURSOR').trim();
  let pulled = 0;
  let applied = 0;
  let safetyLoops = 0;

  while (safetyLoops < 50) {
    safetyLoops++;
    const res = await callPublisherWorker<{
      records: RemoteSyncRecord[];
      has_more: boolean;
      server_time: string;
    }>('POST', '/api/v1/cms/sync/pull', { since: cursor, limit: 200 });

    const records = res.records || [];
    if (records.length === 0) {
      if (!cursor && res.server_time) {
        cursor = res.server_time;
      }
      break;
    }

    pulled += records.length;
    withMutationSuppressed(() => {
      for (const rec of records) {
        // Skip applying our own echo if we already have it, unless fullResync
        if (!fullResync && rec.updated_by && rec.updated_by === clientId) {
          continue;
        }
        try {
          applyRemoteRecord(rec);
          applied++;
        } catch {
          // keep applying remaining records
        }
      }
    });

    const lastRecordTime = records[records.length - 1]?.updated_at;
    if (lastRecordTime && lastRecordTime !== cursor) {
      cursor = lastRecordTime;
    } else {
      break;
    }
    if (!res.has_more) break;
  }

  if (cursor) {
    withMutationSuppressed(() => setSetting('D1_SYNC_CURSOR', cursor));
  }
  if (applied > 0) {
    state.remoteChangeVersion++;
  }
  state.lastPullCount = applied;
  state.lastSyncAt = new Date().toISOString();
  state.lastError = '';
  return { pulled, applied };
}

export async function syncWithD1Now(fullResync = false): Promise<{
  pushed: number;
  pulled: number;
  applied: number;
  status: D1SyncStatus;
}> {
  if (!isD1SyncConfigured()) {
    return { pushed: 0, pulled: 0, applied: 0, status: getD1SyncStatus() };
  }
  if (state.syncing) {
    return { pushed: 0, pulled: 0, applied: 0, status: getD1SyncStatus() };
  }
  state.syncing = true;
  try {
    const pushed = await flushD1Outbox();
    const { pulled, applied } = await pullFromD1(fullResync);
    return { pushed, pulled, applied, status: getD1SyncStatus() };
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    state.syncing = false;
  }
}

export async function pushAllLocalToD1(): Promise<{ pushed: number; status: D1SyncStatus }> {
  if (!isD1SyncConfigured()) {
    throw new Error('Chưa cấu hình Publisher Worker URL & HMAC Secret trong tab Cài đặt.');
  }
  state.syncing = true;
  try {
    const records: Array<{
      entity_type: DbMutationEntityType;
      entity_key: string;
      payload_json: string;
      deleted: boolean;
    }> = [];

    for (const site of listWebsites()) {
      records.push({
        entity_type: 'website',
        entity_key: site.website_id,
        payload_json: JSON.stringify(site),
        deleted: false
      });
    }

    const articles = db.prepare('SELECT * FROM articles ORDER BY id ASC').all() as unknown as ArticleRecord[];
    for (const art of articles) {
      const { id: _localId, ...rest } = art;
      records.push({
        entity_type: 'article',
        entity_key: `${art.website_id}::${art.article_id}`,
        payload_json: JSON.stringify(rest),
        deleted: false
      });
    }

    const websiteTemplates = db.prepare('SELECT * FROM website_templates').all() as Array<Record<string, unknown>>;
    for (const tpl of websiteTemplates) {
      const { static_folder_path: _localPath, ...rest } = tpl;
      records.push({
        entity_type: 'website_template',
        entity_key: String(tpl.website_id),
        payload_json: JSON.stringify(rest),
        deleted: false
      });
    }

    const savedTemplates = db.prepare('SELECT * FROM saved_templates').all() as Array<Record<string, unknown>>;
    for (const st of savedTemplates) {
      records.push({
        entity_type: 'saved_template',
        entity_key: String(st.id),
        payload_json: JSON.stringify(st),
        deleted: false
      });
    }

    for (const key of SHARED_SETTING_KEYS) {
      const val = getSetting(key);
      if (val) {
        records.push({
          entity_type: 'setting',
          entity_key: key,
          payload_json: JSON.stringify({ key, value: val }),
          deleted: false
        });
      }
    }

    const clientId = getOrCreateClientId();
    let pushed = 0;
    let lastServerTime = '';
    for (const chunk of chunkRecordsByBytes(records)) {
      const res = await callPublisherWorker<{ accepted: number; server_time: string }>('POST', '/api/v1/cms/sync/push', {
        client_id: clientId,
        records: chunk
      });
      pushed += res.accepted || chunk.length;
      if (res.server_time) lastServerTime = res.server_time;
    }

    outbox.clear();
    if (lastServerTime) {
      withMutationSuppressed(() => setSetting('D1_SYNC_CURSOR', lastServerTime));
    }
    state.lastPushAt = new Date().toISOString();
    state.lastSyncAt = state.lastPushAt;
    state.lastError = '';
    return { pushed, status: getD1SyncStatus() };
  } catch (err) {
    state.lastError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    state.syncing = false;
  }
}

function handleLocalMutation(evt: DbMutationEvent) {
  const mapKey = `${evt.entityType}::${evt.entityKey}`;
  outbox.set(mapKey, {
    entity_type: evt.entityType,
    entity_key: evt.entityKey,
    deleted: Boolean(evt.deleted)
  });

  if (!isD1SyncConfigured()) return;

  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    if (!state.syncing) {
      void flushD1Outbox().catch((err) => {
        state.lastError = err instanceof Error ? err.message : String(err);
      });
    }
  }, 400);
}

export function startD1RealtimeSyncLoop(): void {
  if (initialized) return;
  initialized = true;

  onDbMutation(handleLocalMutation);

  // Initial pull shortly after startup so fresh Windows/macOS machines hydrate automatically
  initialTimer = setTimeout(() => {
    initialTimer = null;
    if (isD1SyncConfigured()) {
      void syncWithD1Now(false).catch((err) => {
        state.lastError = err instanceof Error ? err.message : String(err);
      });
    }
  }, 1500);

  // Realtime incremental sync every 15s
  pollTimer = setInterval(() => {
    if (isD1SyncConfigured() && !state.syncing) {
      void syncWithD1Now(false).catch((err) => {
        state.lastError = err instanceof Error ? err.message : String(err);
      });
    }
  }, 15_000);
}

export function stopD1RealtimeSyncLoop(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
