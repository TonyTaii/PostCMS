import { resolveWebsiteConfigWithStore } from '../config/websites.js';
import { PublisherError } from '../utils/errors.js';
import { sha256Hex } from '../utils/hash.js';
import { processArticleImages } from './images.js';
import { loadSitePartials } from './partials.js';
import { buildArticlePaths, renderArticleHtml } from './renderer.js';
import type { StorageAdapter } from './storage.js';
import type { PublisherStore } from './store.js';
import type {
  JobRecord,
  PublishArticleRequest,
  PublishedArticleIndexEntry,
  WorkerEnv
} from '../types.js';

const MAX_ATTEMPTS = 3;
const IN_FLIGHT_TTL_MS = 120_000; // 2 minutes stale takeover window

export interface PublishArticleResult {
  idempotent_replay: boolean;
  job: JobRecord;
}

export async function processPublishArticleJob(
  req: PublishArticleRequest,
  env: WorkerEnv,
  store: PublisherStore,
  storage: StorageAdapter,
  fetcher: typeof fetch = fetch
): Promise<PublishArticleResult> {
  const existing = await store.getJob(req.job_id);

  // Strict Job Idempotency by Job ID
  if (existing) {
    if (existing.status === 'PUBLISHED') {
      return { idempotent_replay: true, job: existing };
    }
    if (existing.status === 'PROCESSING' || existing.status === 'UPLOADING') {
      const updatedMs = Date.parse(existing.updated_at);
      const isFresh = Number.isFinite(updatedMs) && Date.now() - updatedMs < IN_FLIGHT_TTL_MS;
      if (isFresh) {
        throw new PublisherError(
          'JOB_IN_PROGRESS',
          `Job "${req.job_id}" is currently ${existing.status}. Retry shortly.`,
          409,
          true
        );
      }
      // Stale in-flight job (> 2 min without progress) -> allow safe takeover retry below
    }
    if (existing.status === 'FAILED' && existing.attempts >= MAX_ATTEMPTS) {
      throw new PublisherError(
        'RETRY_LIMIT_EXCEEDED',
        `Job "${req.job_id}" reached maximum retry attempts (${MAX_ATTEMPTS})`,
        409,
        false
      );
    }
  }

  const now = new Date().toISOString();
  const contentHash =
    req.article.content_hash || (await sha256Hex(JSON.stringify(req.article.content_json)));

  const job: JobRecord = existing
    ? {
        ...existing,
        status: 'PROCESSING',
        attempts: existing.attempts + 1,
        error_code: null,
        error_message: null,
        updated_at: now
      }
    : {
        job_id: req.job_id,
        batch_id: req.batch_id,
        article_id: req.article.article_id,
        website_id: req.website.website_id,
        slug: req.article.slug,
        action: req.action,
        status: 'PROCESSING',
        attempts: 1,
        content_hash: contentHash,
        article_url: null,
        uploaded_files: [],
        error_code: null,
        error_message: null,
        created_at: now,
        updated_at: now,
        completed_at: null
      };

  await store.upsertJob(job);

  try {
    const website = await resolveWebsiteConfigWithStore(req.website.website_id, req.website, env, store);

    // Handle delete action cleanly
    if (req.action === 'delete') {
      const dummyPaths = buildArticlePaths(req.article.content_json, website);
      await storage.deleteFile(website, dummyPaths.storageHtmlPath);
      await store.deletePublishedArticle(website.websiteId, req.article.article_id);

      const doneAt = new Date().toISOString();
      const completed: JobRecord = {
        ...job,
        status: 'PUBLISHED',
        article_url: dummyPaths.articleUrl,
        uploaded_files: [],
        updated_at: doneAt,
        completed_at: doneAt
      };
      await store.upsertJob(completed);
      return { idempotent_replay: false, job: completed };
    }

    // Check duplicate slug collision against a DIFFERENT article_id on the same website
    const slugOwner = await store.getArticleBySlug(website.websiteId, req.article.slug);
    if (slugOwner && slugOwner.article_id !== req.article.article_id) {
      throw new PublisherError(
        'DUPLICATE_SLUG',
        `Slug "${req.article.slug}" is already used by article "${slugOwner.article_id}" on website "${website.websiteId}"`,
        409,
        false
      );
    }

    // 1. Download & upload images to Bunny Storage, replacing URLs with CDN URLs
    const { article: hydratedArticle, uploadedFiles } = await processArticleImages(
      req.article.content_json,
      website,
      storage,
      fetcher
    );

    // 2. Load per-website partials & render static HTML using versioned website template
    const partials = await loadSitePartials(website, storage);
    const rendered = renderArticleHtml(hydratedArticle, website, partials);

    // 3. Upload rendered HTML to Bunny Storage
    job.status = 'UPLOADING';
    job.updated_at = new Date().toISOString();
    await store.upsertJob(job);

    await storage.putFile(website, rendered.storageHtmlPath, rendered.html, 'text/html; charset=utf-8');
    const allUploaded = [...uploadedFiles, rendered.storageHtmlPath];

    // 4. Persist to Article Index (for Website Finalizer)
    const publishedAt = hydratedArticle.publication.publishedAt || now;
    const modifiedAt = hydratedArticle.publication.modifiedAt || now;
    const indexEntry: PublishedArticleIndexEntry = {
      website_id: website.websiteId,
      article_id: req.article.article_id,
      slug: hydratedArticle.content.slug,
      title: hydratedArticle.content.title,
      excerpt: hydratedArticle.content.excerpt,
      category_name: hydratedArticle.content.category.name,
      category_slug: hydratedArticle.content.category.slug,
      author_name: hydratedArticle.content.author.name,
      featured_image_url: hydratedArticle.media.featuredImage?.src || '',
      featured_image_alt: hydratedArticle.media.featuredImage?.alt || hydratedArticle.content.title,
      published_at: publishedAt,
      modified_at: modifiedAt,
      article_url: rendered.articleUrl,
      content_hash: contentHash,
      robots_index: hydratedArticle.seo.robots.index !== false,
      template_id: website.templateId,
      template_version: website.templateVersion,
      content_json: hydratedArticle
    };
    // 4 & 5. Atomically persist Article Index + mark Job PUBLISHED in one transaction
    const doneAt = new Date().toISOString();
    const completed: JobRecord = {
      ...job,
      status: 'PUBLISHED',
      article_url: rendered.articleUrl,
      uploaded_files: allUploaded,
      updated_at: doneAt,
      completed_at: doneAt
    };
    await store.commitPublishedArticleAndJob(indexEntry, completed);

    return { idempotent_replay: false, job: completed };
  } catch (err) {
    const pubErr =
      err instanceof PublisherError
        ? err
        : new PublisherError('INTERNAL_ERROR', err instanceof Error ? err.message : 'Unknown error', 500, true);

    const failedJob: JobRecord = {
      ...job,
      status: 'FAILED',
      error_code: pubErr.code,
      error_message: pubErr.message,
      updated_at: new Date().toISOString()
    };
    await store.upsertJob(failedJob);
    throw pubErr;
  }
}
