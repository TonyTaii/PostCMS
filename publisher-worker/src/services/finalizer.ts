import { resolveTemplate } from '../config/templates.js';
import { resolveWebsiteConfigWithStore } from '../config/websites.js';
import { PublisherError } from '../utils/errors.js';
import { escapeHtml } from '../utils/validation.js';
import { loadSitePartials } from './partials.js';
import type { StorageAdapter } from './storage.js';
import type { PublisherStore } from './store.js';
import type {
  FinalizeBatchRequest,
  PublishedArticleIndexEntry,
  PublishWebsitePayload,
  WebsiteRuntimeConfig,
  WorkerEnv
} from '../types.js';

export interface FinalizeWebsiteResult {
  website_id: string;
  batch_id: string | null;
  published_articles_count: number;
  affected_categories: string[];
  uploaded_files: string[];
  cdn_purged: boolean;
  cdn_warning?: string;
}

/**
 * Serialized Website Finalizer:
 * - Acquires a per-website lock so concurrent batches cannot overwrite listings/sitemap.
 * - Reads ONLY the persistent Published Article Index (never includes FAILED jobs, never re-parses Bunny HTML).
 * - Updates news/index.html, index.html, affected category/<slug>/index.html, sitemap.xml, and robots.txt.
 * - Optionally purges Bunny Pull Zone CDN cache.
 */
export async function finalizeWebsite(
  req: FinalizeBatchRequest,
  env: WorkerEnv,
  store: PublisherStore,
  storage: StorageAdapter
): Promise<FinalizeWebsiteResult> {
  const website = await resolveWebsiteConfigWithStore(req.website_id, req.website, env, store);
  const lockOwner = `${req.batch_id}:${Date.now()}`;
  const acquired = await store.acquireWebsiteLock(website.websiteId, lockOwner, 60);
  if (!acquired) {
    throw new PublisherError(
      'LOCK_CONFLICT',
      `Website "${website.websiteId}" is currently being finalized by another batch. Retry shortly.`,
      409,
      true
    );
  }

  try {
    const batchJobs = await store.getJobsByBatchAndWebsite(req.batch_id, website.websiteId);
    const publishedBatchArticleIds = new Set(
      batchJobs.filter((j) => j.status === 'PUBLISHED').map((j) => j.article_id)
    );
    const hasUpdateOrDelete = batchJobs.some(
      (j) => j.status === 'PUBLISHED' && (j.action === 'update' || j.action === 'delete')
    );

    const allPublished = await store.listPublishedArticles(website.websiteId);
    const affectedCategorySlugs = new Set<string>();
    for (const a of allPublished) {
      if (hasUpdateOrDelete || publishedBatchArticleIds.size === 0 || publishedBatchArticleIds.has(a.article_id)) {
        affectedCategorySlugs.add(a.category_slug);
      }
    }

    return await generateAndUploadSiteAssets(
      website,
      allPublished,
      Array.from(affectedCategorySlugs),
      req.batch_id,
      env,
      storage
    );
  } finally {
    await store.releaseWebsiteLock(website.websiteId, lockOwner);
  }
}

export async function rebuildWebsite(
  websiteId: string,
  payloadWebsite: PublishWebsitePayload | undefined,
  env: WorkerEnv,
  store: PublisherStore,
  storage: StorageAdapter
): Promise<FinalizeWebsiteResult> {
  const website = await resolveWebsiteConfigWithStore(websiteId, payloadWebsite, env, store);
  const lockOwner = `rebuild:${Date.now()}`;
  const acquired = await store.acquireWebsiteLock(website.websiteId, lockOwner, 90);
  if (!acquired) {
    throw new PublisherError(
      'LOCK_CONFLICT',
      `Website "${website.websiteId}" is currently locked by another finalize/rebuild operation.`,
      409,
      true
    );
  }

  try {
    const allPublished = await store.listPublishedArticles(website.websiteId);
    const allCategories = Array.from(new Set(allPublished.map((a) => a.category_slug)));
    return await generateAndUploadSiteAssets(website, allPublished, allCategories, null, env, storage);
  } finally {
    await store.releaseWebsiteLock(website.websiteId, lockOwner);
  }
}

async function generateAndUploadSiteAssets(
  website: WebsiteRuntimeConfig,
  allPublished: PublishedArticleIndexEntry[],
  affectedCategories: string[],
  batchId: string | null,
  env: WorkerEnv,
  storage: StorageAdapter
): Promise<FinalizeWebsiteResult> {
  const template = resolveTemplate(website.templateId, website.templateVersion);
  const partials = await loadSitePartials(website, storage);
  const uploadedFiles: string[] = [];

  // 1. News listing page (news/index.html)
  const newsHtml = template.renderListingPage({
    website,
    pageTitle: `Tin tức — ${website.siteName}`,
    pageDescription: `Cập nhật tin tức mới nhất từ ${website.siteName}`,
    canonicalUrl: `${website.siteUrl}/news/`,
    heading: 'Tin tức mới nhất',
    articles: allPublished.slice(0, 50),
    partials
  });
  await storage.putFile(website, 'news/index.html', newsHtml, 'text/html; charset=utf-8');
  uploadedFiles.push('news/index.html');

  // 2. Homepage listing (index.html)
  const homeHtml = template.renderListingPage({
    website,
    pageTitle: website.siteName,
    pageDescription: `Trang chủ ${website.siteName}`,
    canonicalUrl: `${website.siteUrl}/`,
    heading: website.siteName,
    articles: allPublished.slice(0, 24),
    partials
  });
  await storage.putFile(website, 'index.html', homeHtml, 'text/html; charset=utf-8');
  uploadedFiles.push('index.html');

  // 3. Only affected category pages (category/{slug}/index.html)
  for (const catSlug of affectedCategories) {
    const catArticles = allPublished.filter((a) => a.category_slug === catSlug);
    const catName = catArticles[0]?.category_name || catSlug;
    const catHtml = template.renderListingPage({
      website,
      pageTitle: `${catName} — ${website.siteName}`,
      pageDescription: `Bài viết chuyên mục ${catName} trên ${website.siteName}`,
      canonicalUrl: `${website.siteUrl}/category/${encodeURIComponent(catSlug)}/`,
      heading: catName,
      articles: catArticles,
      partials
    });
    const catPath = `category/${catSlug}/index.html`;
    await storage.putFile(website, catPath, catHtml, 'text/html; charset=utf-8');
    uploadedFiles.push(catPath);
  }

  // 4. Sitemap.xml (published + indexable only)
  const sitemapXml = buildSitemapXml(website, allPublished);
  await storage.putFile(website, 'sitemap.xml', sitemapXml, 'application/xml; charset=utf-8');
  uploadedFiles.push('sitemap.xml');

  // 5. Robots.txt
  const robotsTxt = `User-agent: *\nAllow: /\nDisallow: /preview\n\nSitemap: ${website.siteUrl}/sitemap.xml\n`;
  await storage.putFile(website, 'robots.txt', robotsTxt, 'text/plain; charset=utf-8');
  uploadedFiles.push('robots.txt');

  // 6. Optional Bunny CDN Pull Zone purge (warning only on failure)
  let cdnPurged = false;
  let cdnWarning: string | undefined;
  if (website.bunnyPullZoneId && env.BUNNY_ACCOUNT_API_KEY) {
    const purgeRes = await storage.purgePullZone(website.bunnyPullZoneId, env.BUNNY_ACCOUNT_API_KEY);
    cdnPurged = purgeRes.purged;
    cdnWarning = purgeRes.warning;
  }

  return {
    website_id: website.websiteId,
    batch_id: batchId,
    published_articles_count: allPublished.length,
    affected_categories: affectedCategories,
    uploaded_files: uploadedFiles,
    cdn_purged: cdnPurged,
    ...(cdnWarning ? { cdn_warning: cdnWarning } : {})
  };
}

function buildSitemapXml(website: WebsiteRuntimeConfig, articles: PublishedArticleIndexEntry[]): string {
  const indexable = articles.filter((a) => a.robots_index);
  const items = [
    `  <url>\n    <loc>${escapeHtml(website.siteUrl)}/</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
    ...indexable.map(
      (a) =>
        `  <url>\n    <loc>${escapeHtml(a.article_url)}</loc>\n    <lastmod>${escapeHtml(a.modified_at || a.published_at)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
    )
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join('\n')}\n</urlset>\n`;
}
