import { db, getArticle, getSetting, getWebsite, updateArticleFields } from '../db.js';
import type { ArticleRecord } from '../types.js';
import { buildWorkerWebsitePayload, callPublisherWorker, createBatch, isWorkerStaticBunnySite, processBatch } from './publisher.js';
import { buildUniversalJson, computeContentHash } from './universal.js';

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let runningTick = false;
const scheduleFailures = new Map<string, { attempts: number; nextRetryAt: number }>();
const MAX_SCHEDULE_RETRIES = 3;

export async function syncArticleScheduleToWorker(
  websiteId: string,
  articleId: string
): Promise<{ synced: boolean; warning?: string }> {
  const baseUrl = getSetting('PUBLISHER_WORKER_URL').trim();
  const secret = getSetting('PUBLISHER_HMAC_SECRET').trim();
  if (!baseUrl || secret.length < 16) {
    return { synced: false, warning: 'Worker chưa cấu hình (sẽ tự đăng khi máy đang mở).' };
  }

  const site = getWebsite(websiteId);
  const art = getArticle(websiteId, articleId);
  if (!site || !art) return { synced: false };

  const scheduleId = `SCH-${websiteId}-${articleId}`;

  // If schedule cleared or already published, cancel any pending schedule on Worker
  if (!art.scheduled_at?.trim() || art.publish_status === 'PUBLISHED' || art.editorial_status !== 'approved') {
    try {
      await callPublisherWorker('DELETE', `/api/v1/schedules/${encodeURIComponent(scheduleId)}`);
    } catch {
      // ignore if not found or worker not upgraded yet
    }
    return { synced: true };
  }

  if (!isWorkerStaticBunnySite(site)) {
    return { synced: false, warning: 'Cloudflare Cron chỉ áp dụng cho site Static + Bunny (local scheduler vẫn hoạt động).' };
  }

  try {
    const universalJson = buildUniversalJson(art, site);
    const contentHash = computeContentHash(universalJson);
    await callPublisherWorker('POST', '/api/v1/schedules', {
      schedule_id: scheduleId,
      website_id: websiteId,
      article_id: articleId,
      scheduled_at: art.scheduled_at,
      website: buildWorkerWebsitePayload(site),
      article: {
        article_id: art.article_id,
        slug: universalJson.content.slug,
        content_hash: contentHash,
        content_json: universalJson,
        images: []
      }
    });
    return { synced: true };
  } catch (err) {
    return { synced: false, warning: err instanceof Error ? err.message : String(err) };
  }
}

export async function runScheduledPublishTick(): Promise<number> {
  if (runningTick) return 0;
  runningTick = true;
  let triggered = 0;
  try {
    const nowIso = new Date().toISOString();
    const dueRows = db
      .prepare(
        `SELECT * FROM articles
         WHERE editorial_status = 'approved'
           AND scheduled_at != ''
           AND publish_status != 'PUBLISHED'
           AND scheduled_at <= ?
         ORDER BY scheduled_at ASC
         LIMIT 20`
      )
      .all(nowIso) as unknown as ArticleRecord[];

    if (dueRows.length === 0) return 0;

    const nowMs = Date.now();
    // Group due articles by website_id (skipping articles currently in failure backoff)
    const bySite = new Map<string, ArticleRecord[]>();
    for (const art of dueRows) {
      const failKey = `${art.website_id}::${art.article_id}`;
      const f = scheduleFailures.get(failKey);
      if (f && nowMs < f.nextRetryAt) continue;
      const list = bySite.get(art.website_id) || [];
      list.push(art);
      bySite.set(art.website_id, list);
    }

    for (const [websiteId, arts] of bySite.entries()) {
      const ids = arts.map((a) => a.article_id);
      const recordFail = (id: string, reason: string) => {
        const failKey = `${websiteId}::${id}`;
        const prev = scheduleFailures.get(failKey) || { attempts: 0, nextRetryAt: 0 };
        const attempts = prev.attempts + 1;
        if (attempts >= MAX_SCHEDULE_RETRIES) {
          scheduleFailures.delete(failKey);
          updateArticleFields(websiteId, id, {
            scheduled_at: '',
            last_publish_error: `[Hẹn giờ dừng sau ${MAX_SCHEDULE_RETRIES} lần lỗi] ${reason}`
          });
        } else {
          const backoffMs = attempts * 2 * 60_000; // 2m, 4m
          scheduleFailures.set(failKey, { attempts, nextRetryAt: Date.now() + backoffMs });
          updateArticleFields(websiteId, id, {
            last_publish_error: `[Hẹn giờ lỗi lần ${attempts}/${MAX_SCHEDULE_RETRIES}, thử lại sau ${attempts * 2}p] ${reason}`
          });
        }
      };

      try {
        const batch = createBatch(websiteId, ids);
        if (batch.queuedCount > 0) {
          await processBatch(batch.batchId);
          for (const id of ids) {
            const refreshed = getArticle(websiteId, id);
            if (refreshed?.publish_status === 'PUBLISHED') {
              scheduleFailures.delete(`${websiteId}::${id}`);
              updateArticleFields(websiteId, id, { scheduled_at: '' });
            } else {
              recordFail(id, refreshed?.last_publish_error || 'Xuất bản hẹn giờ thất bại');
            }
          }
          triggered += batch.queuedCount;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[Scheduler] Auto-publish failed for ${websiteId}:`, msg);
        for (const id of ids) recordFail(id, msg);
      }
    }
  } finally {
    runningTick = false;
  }
  return triggered;
}

export function startScheduledPublishLoop(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runScheduledPublishTick();
  }, 30_000);
}

export function stopScheduledPublishLoop(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
