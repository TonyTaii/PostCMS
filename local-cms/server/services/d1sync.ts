import crypto from 'node:crypto';
import {
  clearAllSyncOutbox,
  clearSyncOutboxIfVersion,
  countSyncOutbox,
  db,
  deleteArticle,
  deleteWebsite,
  enqueueSyncOutbox,
  getArticle,
  getSetting,
  getWebsite,
  isSharedSyncSetting,
  listSyncOutbox,
  listWebsites,
  onDbMutation,
  setSetting,
  upsertArticleFull,
  upsertWebsite,
  withMutationSuppressed,
  type DbMutationEntityType,
  type DbMutationEvent
} from '../db.js';
import type { ArticleRecord, AuditLogRecord, UserRecord, WebsiteRecord } from '../types.js';
import { getUserRecordById, upsertAuditLogFromSync, upsertUserFromSync } from './auth.js';
import { callPublisherWorker, computeArticleLiveUrl } from './publisher.js';

interface RemoteSyncRecord {
  entity_type: DbMutationEntityType;
  entity_key: string;
  payload_json: string;
  deleted: boolean;
  updated_at: string;
  updated_by: string;
  seq?: number;
  rev?: number;
}

export interface D1SyncStatus {
  configured: boolean;
  syncing: boolean;
  clientId: string;
  cursor: string;
  seqCursor: number;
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

function getSeqCursor(): number {
  const raw = getSetting('D1_SYNC_SEQ_CURSOR').trim();
  if (!raw) return -1;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : -1;
}

function setSeqCursor(seq: number): void {
  if (!Number.isFinite(seq) || seq < 0) return;
  withMutationSuppressed(() => setSetting('D1_SYNC_SEQ_CURSOR', String(Math.floor(seq))));
}

export function isD1SyncConfigured(): boolean {
  const url = getSetting('PUBLISHER_WORKER_URL').trim();
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  return Boolean(url && secret.length >= 16);
}

export function hasEverSyncedD1(): boolean {
  return getSeqCursor() >= 0 || Boolean(getSetting('D1_SYNC_CURSOR').trim());
}

export function getD1SyncStatus(): D1SyncStatus {
  const seq = getSeqCursor();
  return {
    configured: isD1SyncConfigured(),
    syncing: state.syncing,
    clientId: getOrCreateClientId(),
    cursor: getSetting('D1_SYNC_CURSOR').trim(),
    seqCursor: seq >= 0 ? seq : 0,
    lastSyncAt: state.lastSyncAt,
    lastPushAt: state.lastPushAt,
    lastPullCount: state.lastPullCount,
    pendingPushCount: countSyncOutbox(),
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
  if (entityType === 'user') {
    const u = getUserRecordById(entityKey);
    return u ? JSON.stringify(u) : null;
  }
  if (entityType === 'audit_log') {
    const row = db
      .prepare('SELECT * FROM audit_logs WHERE log_id = ?')
      .get(entityKey) as Record<string, unknown> | undefined;
    return row ? JSON.stringify(row) : null;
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
      const normalized: ArticleRecord = { ...art };
      const isPublished =
        normalized.publish_status === 'PUBLISHED' ||
        normalized.editorial_status === 'published' ||
        Boolean(normalized.published_url?.trim()) ||
        normalized.deployment_status === 'adopted_from_bunny' ||
        normalized.deployment_status === 'bunny_direct';
      if (isPublished) {
        if (!normalized.publish_status) normalized.publish_status = 'PUBLISHED';
        if (!normalized.published_url && normalized.slug) {
          const site = getWebsite(normalized.website_id);
          if (site) {
            const liveUrl = computeArticleLiveUrl(site, normalized.slug);
            if (liveUrl) {
              normalized.published_url = liveUrl;
              if (!normalized.canonical) normalized.canonical = liveUrl;
            }
          }
        }
      }
      upsertArticleFull(normalized);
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
    return;
  }

  if (rec.entity_type === 'user') {
    if (rec.deleted) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(rec.entity_key);
      db.prepare('DELETE FROM users WHERE user_id = ?').run(rec.entity_key);
      return;
    }
    const u = JSON.parse(rec.payload_json) as UserRecord;
    if (u?.user_id) upsertUserFromSync(u);
    return;
  }

  if (rec.entity_type === 'audit_log') {
    if (rec.deleted) return;
    const log = JSON.parse(rec.payload_json) as AuditLogRecord;
    if (log?.log_id) upsertAuditLogFromSync(log);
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
  if (!isD1SyncConfigured()) return 0;
  const rows = listSyncOutbox();
  if (rows.length === 0) return 0;

  const payloadRecords: Array<{
    map_key: string;
    dirty_version: number;
    entity_type: DbMutationEntityType;
    entity_key: string;
    payload_json: string;
    deleted: boolean;
  }> = [];
  const emptyToClear: Array<{ map_key: string; dirty_version: number }> = [];

  for (const item of rows) {
    if (item.deleted) {
      payloadRecords.push({
        map_key: item.map_key,
        dirty_version: item.dirty_version,
        entity_type: item.entity_type,
        entity_key: item.entity_key,
        payload_json: '{}',
        deleted: true
      });
    } else {
      const json = serializeEntityForPush(item.entity_type, item.entity_key);
      if (json !== null) {
        payloadRecords.push({
          map_key: item.map_key,
          dirty_version: item.dirty_version,
          entity_type: item.entity_type,
          entity_key: item.entity_key,
          payload_json: json,
          deleted: false
        });
      } else {
        emptyToClear.push({ map_key: item.map_key, dirty_version: item.dirty_version });
      }
    }
  }

  if (emptyToClear.length > 0) {
    clearSyncOutboxIfVersion(emptyToClear);
  }
  if (payloadRecords.length === 0) {
    return 0;
  }

  const clientId = getOrCreateClientId();
  let totalAccepted = 0;
  for (const chunk of chunkRecordsByBytes(payloadRecords)) {
    const wireRecords = chunk.map(({ entity_type, entity_key, payload_json, deleted }) => ({
      entity_type,
      entity_key,
      payload_json,
      deleted
    }));
    const res = await callPublisherWorker<{ accepted: number; server_time: string; last_seq?: number }>(
      'POST',
      '/api/v1/cms/sync/push',
      {
        client_id: clientId,
        records: wireRecords
      }
    );
    totalAccepted += res.accepted || chunk.length;
    // Clear each chunk ONLY if dirty_version did not change while network request was in flight!
    clearSyncOutboxIfVersion(chunk.map((c) => ({ map_key: c.map_key, dirty_version: c.dirty_version })));
  }

  state.lastPushAt = new Date().toISOString();
  state.lastError = '';
  return totalAccepted;
}

export async function flushD1OutboxSafe(timeoutMs = 3500): Promise<void> {
  if (!isD1SyncConfigured() || countSyncOutbox() === 0) return;
  try {
    await Promise.race([
      flushD1Outbox(),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))
    ]);
  } catch {
    // Remaining items stay persisted in SQLite sync_outbox for next startup
  }
}

export async function pullFromD1(fullResync = false): Promise<{ pulled: number; applied: number }> {
  if (!isD1SyncConfigured()) return { pulled: 0, applied: 0 };

  const clientId = getOrCreateClientId();
  let seqCursor = fullResync ? 0 : getSeqCursor();
  let timeCursor = fullResync ? '' : getSetting('D1_SYNC_CURSOR').trim();
  const useSeqMode = fullResync || seqCursor >= 0;

  let pulled = 0;
  let applied = 0;
  let safetyLoops = 0;

  // Build set of currently dirty local keys so pull never silently clobbers unsynced local work
  const pendingLocalKeys = new Set(listSyncOutbox().map((r) => r.map_key));

  while (safetyLoops < 80) {
    safetyLoops++;
    const body = useSeqMode
      ? { since_seq: Math.max(0, seqCursor), limit: 200 }
      : { since: timeCursor, limit: 200 };

    const res = await callPublisherWorker<{
      records: RemoteSyncRecord[];
      has_more: boolean;
      last_seq?: number;
      server_time: string;
    }>('POST', '/api/v1/cms/sync/pull', body);

    const records = res.records || [];
    if (records.length === 0) {
      if (typeof res.last_seq === 'number' && Number.isFinite(res.last_seq)) {
        seqCursor = Math.max(seqCursor, res.last_seq);
      }
      if (!timeCursor && res.server_time) {
        timeCursor = res.server_time;
      }
      break;
    }

    pulled += records.length;
    withMutationSuppressed(() => {
      for (const rec of records) {
        // Skip applying our own echo unless fullResync
        if (!fullResync && rec.updated_by && rec.updated_by === clientId) {
          continue;
        }
        // Protect locally edited unsynced record from being clobbered mid-flight
        const mapKey = `${rec.entity_type}::${rec.entity_key}`;
        if (!fullResync && pendingLocalKeys.has(mapKey)) {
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

    if (typeof res.last_seq === 'number' && Number.isFinite(res.last_seq)) {
      const nextSeq = res.last_seq;
      if (nextSeq > seqCursor) {
        seqCursor = nextSeq;
      } else if (res.has_more) {
        // Legacy worker without seq populated yet: advance via updated_at
        const lastRecordTime = records[records.length - 1]?.updated_at;
        if (lastRecordTime && lastRecordTime !== timeCursor) {
          timeCursor = lastRecordTime;
        } else {
          break;
        }
      }
    } else {
      const lastRecordTime = records[records.length - 1]?.updated_at;
      if (lastRecordTime && lastRecordTime !== timeCursor) {
        timeCursor = lastRecordTime;
      } else {
        break;
      }
    }

    const lastTime = records[records.length - 1]?.updated_at;
    if (lastTime) timeCursor = lastTime;

    if (!res.has_more) break;
  }

  if (seqCursor >= 0) {
    setSeqCursor(seqCursor);
  }
  if (timeCursor) {
    withMutationSuppressed(() => setSetting('D1_SYNC_CURSOR', timeCursor));
  }
  if (applied > 0) {
    state.remoteChangeVersion++;
  }
  state.lastPullCount = applied;
  state.lastSyncAt = new Date().toISOString();
  state.lastError = '';
  return { pulled, applied };
}

export async function syncWithD1Now(
  fullResync = false,
  opts?: { pullOnly?: boolean }
): Promise<{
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
    const pullOnly = Boolean(opts?.pullOnly);
    const pushed = pullOnly ? 0 : await flushD1Outbox();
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

    const allUsers = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as unknown as UserRecord[];
    for (const u of allUsers) {
      records.push({
        entity_type: 'user',
        entity_key: u.user_id,
        payload_json: JSON.stringify(u),
        deleted: false
      });
    }

    const recentAudits = db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 500')
      .all() as unknown as AuditLogRecord[];
    for (const log of recentAudits) {
      records.push({
        entity_type: 'audit_log',
        entity_key: log.log_id,
        payload_json: JSON.stringify(log),
        deleted: false
      });
    }

    const clientId = getOrCreateClientId();
    let pushed = 0;
    for (const chunk of chunkRecordsByBytes(records)) {
      const res = await callPublisherWorker<{ accepted: number; server_time: string; last_seq?: number }>(
        'POST',
        '/api/v1/cms/sync/push',
        {
          client_id: clientId,
          records: chunk
        }
      );
      pushed += res.accepted || chunk.length;
    }

    clearAllSyncOutbox();
    // Do NOT jump cursor past concurrent remote edits; let the next pull merge any concurrent changes cleanly.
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

/**
 * Generates a single-line Workspace Invite Token so a new team member on another machine/network
 * can join and pull all websites, articles, templates & Bunny settings in 1 click.
 */
export function exportWorkspaceInviteToken(opts?: {
  includeBunnyAccountKey?: boolean;
  includeAiKey?: boolean;
  role?: 'admin' | 'editor';
}): string {
  const workerUrl = getSetting('PUBLISHER_WORKER_URL').trim().replace(/\/+$/, '');
  const hmacSecret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  if (!workerUrl || hmacSecret.length < 16) {
    throw new Error('Cần cấu hình Publisher Worker URL & HMAC Secret trước khi tạo Mã mời Workspace.');
  }
  const role: 'admin' | 'editor' = opts?.role === 'editor' ? 'editor' : 'admin';
  const payload: Record<string, string | number> = {
    v: '2',
    role,
    workerUrl,
    hmacSecret,
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000 // 24-hour TTL
  };
  // Only include Bunny Account Key for Admin invites (or if explicitly requested)
  if (opts?.includeBunnyAccountKey && role === 'admin') {
    const bunnyAcc = getSetting('BUNNY_ACCOUNT_KEY').trim();
    if (bunnyAcc) payload.bunnyAccountKey = bunnyAcc;
  }
  if (opts?.includeAiKey) {
    const aiKey = getSetting('AI_API_KEY').trim();
    if (aiKey) payload.aiApiKey = aiKey;
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', hmacSecret).update(encoded).digest('base64url');
  return `POSTCMS-WS2-${encoded}.${sig}`;
}

export async function importWorkspaceInviteToken(rawToken: string): Promise<{
  workerUrl: string;
  role: 'admin' | 'editor';
  pulled: number;
  applied: number;
  hasBunnyAccountKey: boolean;
  hasAiApiKey: boolean;
  status: D1SyncStatus;
}> {
  const trimmed = (rawToken || '').trim();
  let encoded = trimmed;
  let providedSig = '';
  const isV2 = trimmed.startsWith('POSTCMS-WS2-');
  if (isV2) {
    const rest = trimmed.slice('POSTCMS-WS2-'.length);
    const dot = rest.lastIndexOf('.');
    if (dot <= 0) {
      throw new Error('Mã mời Workspace v2 thiếu chữ ký bảo mật HMAC.');
    }
    encoded = rest.slice(0, dot);
    providedSig = rest.slice(dot + 1);
  } else if (trimmed.startsWith('POSTCMS-WS1-')) {
    encoded = trimmed.slice('POSTCMS-WS1-'.length);
  }

  let parsed: {
    workerUrl?: string;
    hmacSecret?: string;
    bunnyAccountKey?: string;
    aiApiKey?: string;
    role?: string;
    exp?: number;
  };
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as typeof parsed;
  } catch {
    throw new Error('Mã mời Workspace không hợp lệ. Hãy sao chép nguyên vẹn chuỗi bắt đầu bằng POSTCMS-WS2-.');
  }
  const workerUrl = (parsed.workerUrl || '').trim().replace(/\/+$/, '');
  const hmacSecret = (parsed.hmacSecret || '').trim();
  if (!workerUrl || hmacSecret.length < 16) {
    throw new Error('Mã mời Workspace bị thiếu Worker URL hoặc HMAC Secret.');
  }
  if (isV2) {
    const expectedSig = crypto.createHmac('sha256', hmacSecret).update(encoded).digest('base64url');
    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Error('Mã mời Workspace đã bị chỉnh sửa trái phép (chữ ký HMAC không khớp).');
    }
    if (parsed.exp && Date.now() > Number(parsed.exp)) {
      throw new Error('Mã mời Workspace đã hết hạn (quá 24 giờ). Vui lòng nhờ Admin tạo mã mời mới.');
    }
  }
  const role: 'admin' | 'editor' = parsed.role === 'editor' ? 'editor' : 'admin';

  // Save credentials & role locally WITHOUT emitting default settings into outbox, then PULL-ONLY from D1!
  withMutationSuppressed(() => {
    setSetting('PUBLISHER_WORKER_URL', workerUrl);
    setSetting('PUBLISHER_HMAC_SECRET', hmacSecret);
    setSetting('WORKSPACE_ROLE', role);
    if (parsed.bunnyAccountKey?.trim() && role === 'admin') {
      setSetting('BUNNY_ACCOUNT_KEY', parsed.bunnyAccountKey.trim());
    }
    if (parsed.aiApiKey?.trim()) {
      setSetting('AI_API_KEY', parsed.aiApiKey.trim());
    }
    setSetting('D1_SYNC_SEQ_CURSOR', '');
    setSetting('D1_SYNC_CURSOR', '');
  });
  clearAllSyncOutbox();

  const res = await syncWithD1Now(true, { pullOnly: true });
  return {
    workerUrl,
    role,
    pulled: res.pulled,
    applied: res.applied,
    hasBunnyAccountKey: Boolean(parsed.bunnyAccountKey?.trim() && role === 'admin'),
    hasAiApiKey: Boolean(parsed.aiApiKey?.trim()),
    status: res.status
  };
}

function handleLocalMutation(evt: DbMutationEvent) {
  enqueueSyncOutbox(evt.entityType, evt.entityKey, Boolean(evt.deleted));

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
      const pullOnly = !hasEverSyncedD1() && listWebsites().length === 0;
      void syncWithD1Now(pullOnly, { pullOnly }).catch((err) => {
        state.lastError = err instanceof Error ? err.message : String(err);
      });
    }
  }, 1200);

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
