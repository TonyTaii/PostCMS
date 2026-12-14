import { createRouter } from './router.js';
import { processPublishArticleJob } from './services/article.js';
import { finalizeWebsite } from './services/finalizer.js';
import { BunnyStorageAdapter } from './services/storage.js';
import { D1PublisherStore } from './services/store.js';
import { validatePublishRequest } from './utils/validation.js';
import type { PublishWebsitePayload, WorkerEnv } from './types.js';

const router = createRouter();

async function runCronScheduledPublishes(env: WorkerEnv): Promise<void> {
  if (!env.DB) return;
  const nowIso = new Date().toISOString();
  let dueRows: Array<{
    schedule_id: string;
    website_id: string;
    article_id: string;
    payload_json: string;
  }> = [];

  try {
    const res = await env.DB.prepare(
      `SELECT schedule_id, website_id, article_id, payload_json
       FROM scheduled_publishes
       WHERE status = 'PENDING' AND scheduled_at <= ?
       ORDER BY scheduled_at ASC
       LIMIT 15`
    )
      .bind(nowIso)
      .all();
    dueRows = (res.results || []) as typeof dueRows;
  } catch {
    return;
  }

  if (dueRows.length === 0) return;

  const store = new D1PublisherStore(env.DB);
  const fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init);
  const storage = new BunnyStorageAdapter(fetcher);
  const websitesToFinalize = new Map<string, PublishWebsitePayload>();
  const batchId = `CRON-${Date.now()}`;

  for (const row of dueRows) {
    try {
      const payload = JSON.parse(row.payload_json) as {
        website: PublishWebsitePayload;
        article: Record<string, unknown>;
      };
      const req = validatePublishRequest({
        api_version: '1.0',
        batch_id: batchId,
        job_id: `JOB-${row.schedule_id}-${Date.now()}`,
        action: 'publish',
        website: payload.website,
        article: payload.article
      });
      await processPublishArticleJob(req, env, store, storage, fetcher);
      websitesToFinalize.set(row.website_id, payload.website);
      await env.DB.prepare(
        `UPDATE scheduled_publishes SET status = 'COMPLETED', last_error = '', updated_at = ? WHERE schedule_id = ?`
      )
        .bind(new Date().toISOString(), row.schedule_id)
        .run();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await env.DB.prepare(
        `UPDATE scheduled_publishes SET status = 'FAILED', last_error = ?, updated_at = ? WHERE schedule_id = ?`
      )
        .bind(msg.slice(0, 500), new Date().toISOString(), row.schedule_id)
        .run();
    }
  }

  for (const [websiteId, websitePayload] of websitesToFinalize.entries()) {
    try {
      await finalizeWebsite(
        { batch_id: batchId, website_id: websiteId, action: 'finalize', website: websitePayload },
        env,
        store,
        storage
      );
    } catch {
      // keep individual publish results intact
    }
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return router(request, env);
  },
  async scheduled(_event: ScheduledEvent, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runCronScheduledPublishes(env));
  }
};
