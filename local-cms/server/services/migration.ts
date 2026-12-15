import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  generateNextArticleId,
  getArticle,
  getWebsite,
  listArticles,
  updateArticleFields
} from '../db.js';
import { slugify, type WebsiteRecord } from '../types.js';
import { callAiJson, getAiUsageStats, type AiRateLimitOptions, type AiUsageStats } from './ai.js';
import { assertSafeUrl, extractMainArticleFromHtml, isLikelyJunkImageUrl } from './extractor.js';
import { buildWorkerWebsitePayload, callPublisherWorker, createBatch, processBatch } from './publisher.js';
import { buildUniversalJson, computeContentHash } from './universal.js';

export type MigrationSourceMode = 'wp_rest' | 'wp_urls' | 'local_static' | 'bunny_static' | 'web_news_crawl';
export type MigrationSeoPlugin = 'auto' | 'yoast' | 'rankmath';
export type MigrationActionMode = 'adopt' | 'rerender';
export type MigrationImageMode = 'keep_bunny' | 'migrate_media';

export interface ScanMigrationRequest {
  websiteId: string;
  sourceMode: MigrationSourceMode;
  wpBaseUrl?: string;
  wpJsonEnabled?: 'auto' | 'yes' | 'no';
  urls?: string[];
  localFolderPath?: string;
  newsListUrl?: string;
  urlFilterPattern?: string;
  maxPages?: number;
  useAiAssist?: boolean;
  aiRpmLimit?: number;
  aiTpmLimit?: number;
  aiRpdLimit?: number;
  aiMaxCharsPerArticle?: number;
  seoPlugin?: MigrationSeoPlugin;
  routePattern?: string;
  maxItems?: number;
}

export interface ScannedMigrationItem {
  slug: string;
  sourceUrl: string;
  title: string;
  excerpt: string;
  category: string;
  tags: string;
  author: string;
  publishedAt: string;
  modifiedAt: string;
  seoTitle: string;
  metaDescription: string;
  focusKeyphrase: string;
  canonical: string;
  ogTitle: string;
  ogDescription: string;
  schemaType: string;
  featuredImageUrl: string;
  featuredImageAlt: string;
  blocks: Array<Record<string, unknown>>;
  imageCount: number;
  oldPath: string;
  newPath: string;
  urlMismatch: boolean;
  duplicateStatus: 'new' | 'exists_local';
  existingArticleId: string;
  seoPluginDetected: string;
}

export interface ExecuteMigrationRequest {
  websiteId: string;
  actionMode: MigrationActionMode;
  imageMode: MigrationImageMode;
  publishNow?: boolean;
  items: ScannedMigrationItem[];
}

const IGNORED_DIRS = new Set([
  'assets',
  'partials',
  'media',
  'images',
  'wp-content',
  'wp-includes',
  'wp-admin',
  'wp-json',
  'category',
  'categories',
  'tag',
  'tags',
  'author',
  'page',
  'feed',
  'comments',
  'search',
  'static',
  '_next'
]);

const NON_POST_ROOT_SLUGS = new Set([
  'news',
  'tin-tuc',
  'blog',
  'bai-viet',
  'su-kien',
  'events',
  'lien-he',
  'contact',
  'gioi-thieu',
  'about',
  'about-us',
  'chinh-sach-bao-mat',
  'privacy-policy',
  'dieu-khoan',
  'terms'
]);

function isNonPostPath(rawPath: string): boolean {
  const clean = normalizePath(rawPath).replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!clean) return true;
  const segs = clean.split('/').filter(Boolean);
  if (segs.length === 0) return true;
  if (IGNORED_DIRS.has(segs[0])) return true;
  // Pagination pages: /tin-tuc/2/, /tin-tuc/3/, /news/4/, /page/2/, /2/
  if (/^\d+$/.test(segs[segs.length - 1])) return true;
  // Root archive / listing / utility pages (e.g. /tin-tuc/, /news/, /lien-he/)
  if (segs.length === 1 && NON_POST_ROOT_SLUGS.has(segs[0])) return true;
  return false;
}

function isArchiveOrNonPostHtml(html: string): boolean {
  const bodyM = html.match(/<body\b[^>]*\bclass=["']([^"']+)["']/i);
  if (bodyM) {
    const classes = bodyM[1].toLowerCase().split(/\s+/);
    const hasSinglePost =
      classes.includes('single-post') ||
      classes.includes('type-post') ||
      classes.some((c) => c.startsWith('single-format-'));
    if (!hasSinglePost) {
      if (
        classes.includes('page') ||
        classes.includes('page-template') ||
        classes.includes('page-template-default') ||
        classes.some((c) => /^page-id-\d+$/.test(c)) ||
        classes.includes('archive') ||
        classes.includes('paged') ||
        classes.includes('blog') ||
        classes.includes('category') ||
        classes.includes('tag') ||
        classes.includes('search') ||
        classes.includes('error404')
      ) {
        return true;
      }
    }
  }
  const hasNonPostSchema = /"@type"\s*:\s*"(?:CollectionPage|SearchResultsPage|ContactPage|AboutPage|FAQPage)"/i.test(html);
  const hasArticleSchema = /"@type"\s*:\s*"(?:Article|NewsArticle|BlogPosting)"/i.test(html);
  if (hasNonPostSchema && !hasArticleSchema) return true;
  return false;
}

function collectLocalPostSitemapPaths(folder: string, limit: number): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
  const postSitemaps = entries
    .filter((e) => e.isFile() && /^post-sitemap\d*\.xml$/i.test(e.name))
    .map((e) => e.name)
    .sort();

  for (const smName of postSitemaps) {
    try {
      const xml = fs.readFileSync(path.join(folder, smName), 'utf8');
      const locs = extractLocsFromSitemap(xml);
      for (const loc of locs) {
        if (results.length >= limit) break;
        const p = normalizePath(loc);
        if (isNonPostPath(p)) continue;
        const relFile = `${p.replace(/^\/+|\/+$/g, '')}/index.html`;
        if (seen.has(relFile)) continue;
        if (fs.existsSync(path.join(folder, relFile))) {
          seen.add(relFile);
          results.push(relFile);
        }
      }
    } catch {
      // ignore malformed sitemap
    }
  }
  return results;
}

function normalizePath(p: string): string {
  const clean = p.replace(/^https?:\/\/[^/]+/i, '').replace(/index\.html$/i, '').replace(/^\/+|\/+$/g, '');
  return clean ? `/${clean}/` : '/';
}

function computeTargetPath(routePattern: string, slug: string, category: string): string {
  const catSlug = slugify(category || 'tin-tuc') || 'tin-tuc';
  const r = (routePattern || '/news/{slug}')
    .replace('{slug}', slug)
    .replace('{category}', catSlug);
  return normalizePath(r);
}

export async function scanMigration(
  req: ScanMigrationRequest
): Promise<{ items: ScannedMigrationItem[]; warnings: string[]; aiUsage?: AiUsageStats }> {
  const site = getWebsite(req.websiteId);
  if (!site) throw new Error(`Không tìm thấy website "${req.websiteId}".`);
  const routePattern = (req.routePattern || site.route_pattern || '/news/{slug}').trim();
  const limit = Math.min(Math.max(req.maxItems || 50, 1), 1000);
  const warnings: string[] = [];

  const existingArticles = listArticles(req.websiteId);
  const slugToArticleId = new Map<string, string>();
  for (const a of existingArticles) {
    if (a.slug) slugToArticleId.set(a.slug.toLowerCase(), a.article_id);
  }

  let rawItems: Array<Omit<ScannedMigrationItem, 'newPath' | 'urlMismatch' | 'duplicateStatus' | 'existingArticleId'>> = [];

  if (req.sourceMode === 'wp_rest') {
    const base = assertSafeUrl(req.wpBaseUrl || '').toString().replace(/\/+$/, '');
    if (req.wpJsonEnabled === 'no') {
      // Fallback: read sitemap.xml from WP site and scrape HTML
      const urls = await fetchSitemapPostUrls(`${base}/sitemap_index.xml`, `${base}/sitemap.xml`, limit);
      if (urls.length === 0) warnings.push('Không tìm thấy bài viết nào trong sitemap.xml của site WP.');
      for (const u of urls) {
        try {
          rawItems.push(await fetchAndParseHtmlPage(u, req.seoPlugin || 'auto'));
        } catch (err) {
          warnings.push(`Bỏ qua ${u}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } else {
      try {
        rawItems = await fetchFromWpRestApi(base, limit, req.seoPlugin || 'auto');
      } catch (err) {
        if (req.wpJsonEnabled === 'yes') throw err;
        warnings.push(`/wp-json/ không truy cập được (${err instanceof Error ? err.message : String(err)}), tự chuyển sang đọc sitemap.xml...`);
        const urls = await fetchSitemapPostUrls(`${base}/sitemap_index.xml`, `${base}/sitemap.xml`, limit);
        for (const u of urls) {
          try {
            rawItems.push(await fetchAndParseHtmlPage(u, req.seoPlugin || 'auto'));
          } catch (e) {
            warnings.push(`Bỏ qua ${u}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
    }
  } else if (req.sourceMode === 'wp_urls') {
    const urls = (req.urls || []).map((u) => u.trim()).filter(Boolean).slice(0, limit);
    for (const u of urls) {
      try {
        const safe = assertSafeUrl(u).toString();
        rawItems.push(await fetchAndParseHtmlPage(safe, req.seoPlugin || 'auto'));
      } catch (err) {
        warnings.push(`Lỗi ${u}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } else if (req.sourceMode === 'local_static') {
    const folder = (req.localFolderPath || '').trim();
    if (!folder || !fs.existsSync(folder)) {
      throw new Error(`Thư mục Local không tồn tại: "${folder}"`);
    }
    let htmlFiles: string[] = [];
    let effectiveSeoPlugin: MigrationSeoPlugin = req.seoPlugin || 'auto';
    const manifestPath = path.join(folder, 'staticpress.manifest.json');
    let spManifest: { postPaths?: string[]; seoPlugin?: string; routePattern?: string; builder?: string } | null = null;
    if (fs.existsSync(manifestPath)) {
      try {
        spManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (spManifest && effectiveSeoPlugin === 'auto' && (spManifest.seoPlugin === 'yoast' || spManifest.seoPlugin === 'rankmath')) {
          effectiveSeoPlugin = spManifest.seoPlugin;
        }
        if (spManifest?.routePattern && spManifest.routePattern !== routePattern) {
          warnings.push(
            `StaticPress Manifest phát hiện URL gốc dạng "${spManifest.routePattern}" (khác với cấu hình hiện tại "${routePattern}"). Nên chỉnh Route Pattern về "${spManifest.routePattern}" để giữ top SEO!`
          );
        }
      } catch {
        // ignore
      }
    }

    // Tier 1 (Most accurate): Read post-sitemap*.xml if present (100% WordPress Posts, excludes all Pages!)
    const sitemapPosts = collectLocalPostSitemapPaths(folder, limit);
    if (sitemapPosts.length > 0) {
      htmlFiles = sitemapPosts;
    } else if (spManifest && Array.isArray(spManifest.postPaths) && spManifest.postPaths.length > 0) {
      // Tier 2: StaticPress manifest postPaths
      htmlFiles = spManifest.postPaths
        .filter((p) => fs.existsSync(path.join(folder, p)))
        .slice(0, limit);
    }
    if (htmlFiles.length === 0) {
      // Tier 3: Directory crawl with strict HTML Page vs Post filter
      htmlFiles = collectLocalStaticPostFiles(folder, limit);
    }
    if (htmlFiles.length === 0) warnings.push('Không tìm thấy file bài viết index.html nào trong thư mục Local.');
    let skippedNonPosts = 0;
    for (const relPath of htmlFiles) {
      const oldPath = normalizePath(relPath.replace(/\\/g, '/'));
      if (isNonPostPath(oldPath)) {
        skippedNonPosts++;
        continue;
      }
      const html = fs.readFileSync(path.join(folder, relPath), 'utf8');
      if (isArchiveOrNonPostHtml(html)) {
        skippedNonPosts++;
        continue;
      }
      const baseOrigin = site.domain ? site.domain.replace(/\/+$/, '') : 'https://local-static.invalid';
      rawItems.push(parseStaticOrWpHtml(html, `${baseOrigin}${oldPath}`, oldPath, effectiveSeoPlugin));
    }
    if (skippedNonPosts > 0) {
      warnings.push(`Đã tự động bỏ qua ${skippedNonPosts} trang danh mục / phân trang (không phải bài viết).`);
    }
  } else if (req.sourceMode === 'bunny_static') {
    const paths = await discoverBunnyPostPaths(site, limit, warnings);
    let skippedNonPosts = 0;
    for (const relHtmlPath of paths) {
      const oldPath = normalizePath(relHtmlPath);
      if (isNonPostPath(oldPath)) {
        skippedNonPosts++;
        continue;
      }
      try {
        const fileRes = await callPublisherWorker<{ ok: boolean; found: boolean; content: string }>(
          'POST',
          `/api/v1/websites/${encodeURIComponent(site.website_id)}/bunny/read`,
          { path: relHtmlPath, website: buildWorkerWebsitePayload(site) }
        );
        if (!fileRes.found || !fileRes.content) continue;
        if (isArchiveOrNonPostHtml(fileRes.content)) {
          skippedNonPosts++;
          continue;
        }
        const baseOrigin = site.domain ? site.domain.replace(/\/+$/, '') : `https://${site.bunny_storage_zone}.b-cdn.net`;
        rawItems.push(parseStaticOrWpHtml(fileRes.content, `${baseOrigin}${oldPath}`, oldPath, req.seoPlugin || 'auto'));
      } catch (err) {
        warnings.push(`Lỗi đọc ${relHtmlPath}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (skippedNonPosts > 0) {
      warnings.push(`Đã tự động bỏ qua ${skippedNonPosts} trang danh mục / phân trang (không phải bài viết).`);
    }
  } else if (req.sourceMode === 'web_news_crawl') {
    const startUrl = assertSafeUrl(req.newsListUrl || '').toString();
    rawItems = await crawlNewsListingSite(startUrl, {
      limit,
      maxPages: Math.min(Math.max(Number(req.maxPages) || 5, 1), 15),
      urlFilterPattern: (req.urlFilterPattern || '').trim(),
      useAiAssist: Boolean(req.useAiAssist),
      aiRpmLimit: Math.min(Math.max(Number(req.aiRpmLimit) || 10, 1), 120),
      aiTpmLimit: Math.min(Math.max(Number(req.aiTpmLimit) || 40000, 2000), 1000000),
      aiRpdLimit: Math.min(Math.max(Number(req.aiRpdLimit) || 200, 1), 10000),
      aiMaxCharsPerArticle: Math.min(Math.max(Number(req.aiMaxCharsPerArticle) || 12000, 2000), 30000),
      warnings
    });
  }

  // Deduplicate scanned list by slug & compare oldPath vs newPath
  const seenScanned = new Set<string>();
  const items: ScannedMigrationItem[] = [];
  for (const r of rawItems) {
    const slug = slugify(r.slug || r.title);
    if (!slug || seenScanned.has(slug)) continue;
    seenScanned.add(slug);

    const newPath = computeTargetPath(routePattern, slug, r.category);
    const oldPath = normalizePath(r.oldPath);
    const existingId = slugToArticleId.get(slug.toLowerCase()) || '';

    items.push({
      ...r,
      slug,
      oldPath,
      newPath,
      urlMismatch: oldPath !== '/' && oldPath !== newPath,
      duplicateStatus: existingId ? 'exists_local' : 'new',
      existingArticleId: existingId
    });
  }

  return { items, warnings, aiUsage: getAiUsageStats() };
}

function toRootRelativeIfSiteAsset(url: string, siteDomain: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const u = new URL(trimmed);
    const isAssetPath = /^\/(?:wp-content|wp-includes|media|assets|images)\//i.test(u.pathname);
    if (!isAssetPath) return trimmed;
    if (!siteDomain) return u.pathname;
    const siteHost = new URL(siteDomain.startsWith('http') ? siteDomain : `https://${siteDomain}`).hostname.replace(/^www\./i, '').toLowerCase();
    const imgHost = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (imgHost === siteHost || imgHost === 'local-static.invalid') {
      return u.pathname;
    }
  } catch {
    // keep as-is
  }
  return trimmed;
}

export async function executeMigration(req: ExecuteMigrationRequest) {
  const site = getWebsite(req.websiteId);
  if (!site) throw new Error(`Không tìm thấy website "${req.websiteId}".`);

  const existingArticles = listArticles(req.websiteId);
  const slugToArticleId = new Map<string, string>();
  for (const a of existingArticles) {
    if (a.slug) slugToArticleId.set(a.slug.toLowerCase(), a.article_id);
  }

  const migratedIds: string[] = [];
  const adoptedUrls: string[] = [];
  const errors: string[] = [];

  for (const item of req.items || []) {
    try {
      const slug = slugify(item.slug || item.title);
      if (!slug) continue;

      let articleId = slugToArticleId.get(slug.toLowerCase()) || '';
      const now = new Date().toISOString();
      const targetUrl = `${site.domain.replace(/\/+$/, '')}${item.newPath || `/${slug}/`}`;

      // Handle image mode: keep_bunny converts same-site /wp-content/ or /media/ URLs to clean root-relative paths
      // so they load identically on Local Static Live Server (127.0.0.1) AND Bunny CDN without hotlink failures!
      const normalizedBlocks = (item.blocks || []).map((b) => {
        if (req.imageMode === 'keep_bunny' && String(b.type || '') === 'image' && typeof b.src === 'string') {
          return { ...b, src: toRootRelativeIfSiteAsset(b.src, site.domain) };
        }
        return b;
      });
      const normalizedFeatured =
        req.imageMode === 'keep_bunny'
          ? toRootRelativeIfSiteAsset(item.featuredImageUrl, site.domain)
          : item.featuredImageUrl;

      const featuredSrc = req.imageMode === 'keep_bunny' ? normalizedFeatured : '';
      const originalImgUrl = normalizedFeatured;

      const fields = {
        source_url: item.sourceUrl || targetUrl,
        source_name: site.website_name || site.website_id,
        source_type: 'wp_migration',
        processing_status: 'generated',
        rewrite_mode: 'keep_source' as const,
        rewrite_tone: 'WP Migration (Giữ nguyên nội dung & SEO)',
        title: item.title,
        slug,
        excerpt: item.excerpt,
        blocks_json: JSON.stringify(normalizedBlocks),
        category: item.category || 'Tin tức',
        tags: item.tags || '',
        author: item.author || 'Ban Biên Tập',
        source_attribution_json: JSON.stringify({
          name: site.website_name || site.website_id,
          url: item.sourceUrl || targetUrl,
          type: 'wp_migration'
        }),
        editorial_status: req.actionMode === 'adopt' ? ('published' as const) : ('approved' as const),
        modified_date: item.modifiedAt || now,
        publication_date: item.publishedAt || now,
        seo_title: item.seoTitle || item.title,
        meta_description: item.metaDescription || item.excerpt,
        focus_keyphrase: item.focusKeyphrase || '',
        canonical: targetUrl,
        og_json: JSON.stringify({
          type: 'article',
          title: item.ogTitle || item.seoTitle || item.title,
          description: item.ogDescription || item.metaDescription || item.excerpt,
          image: item.featuredImageUrl || '',
          imageAlt: item.featuredImageAlt || item.title
        }),
        twitter_json: JSON.stringify({
          card: 'summary_large_image',
          title: item.ogTitle || item.seoTitle || item.title,
          description: item.ogDescription || item.metaDescription || item.excerpt,
          image: item.featuredImageUrl || '',
          imageAlt: item.featuredImageAlt || item.title
        }),
        schema_type: item.schemaType || 'NewsArticle',
        breadcrumb_title: item.title,
        featured_image_path: featuredSrc,
        original_image_url: originalImgUrl,
        image_alt: item.featuredImageAlt || item.title,
        validation_status: 'PASS',
        validation_report: '',
        ...(req.actionMode === 'adopt'
          ? {
              publish_status: 'PUBLISHED',
              published_url: targetUrl,
              deployment_status: 'adopted_from_bunny'
            }
          : {})
      };

      if (articleId) {
        updateArticleFields(req.websiteId, articleId, fields);
      } else {
        articleId = generateNextArticleId(req.websiteId);
        db.prepare(`
          INSERT INTO articles (
            article_id, website_id, source_url, source_name, source_type, date_added,
            processing_status, rewrite_mode, rewrite_tone, editorial_status
          ) VALUES (?, ?, ?, ?, 'wp_migration', ?, 'generated', 'keep_source', 'WP Migration', ?)
        `).run(articleId, req.websiteId, fields.source_url, fields.source_name, item.publishedAt || now, fields.editorial_status);
        updateArticleFields(req.websiteId, articleId, fields);
        slugToArticleId.set(slug.toLowerCase(), articleId);
      }

      const savedRow = getArticle(req.websiteId, articleId)!;
      const universalJson = buildUniversalJson(savedRow, site);
      updateArticleFields(req.websiteId, articleId, { content_hash: computeContentHash(universalJson) });

      if (req.actionMode === 'adopt') {
        const adoptRes = await callPublisherWorker<{ ok: boolean; article_url: string }>(
          'POST',
          '/api/v1/articles/adopt',
          {
            website: buildWorkerWebsitePayload(site),
            article_id: articleId,
            article_url: targetUrl,
            content_json: universalJson
          }
        );
        adoptedUrls.push(adoptRes.article_url);
      }

      migratedIds.push(articleId);
    } catch (err) {
      errors.push(`${item.slug}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let batchResult: unknown = null;
  if (req.actionMode === 'rerender' && req.publishNow && migratedIds.length > 0) {
    const created = createBatch(req.websiteId, migratedIds);
    const run = await processBatch(created.batchId);
    batchResult = { created, run };
  }

  return {
    migratedCount: migratedIds.length,
    articleIds: migratedIds,
    adoptedCount: adoptedUrls.length,
    batchResult,
    errors
  };
}

// ---------------- HELPERS ----------------

async function fetchFromWpRestApi(baseUrl: string, limit: number, seoPlugin: MigrationSeoPlugin) {
  const perPage = Math.min(limit, 100);
  const resp = await fetch(`${baseUrl}/wp-json/wp/v2/posts?_embed&per_page=${perPage}`, {
    headers: { Accept: 'application/json', 'User-Agent': 'PostCMS-Migration/1.0' }
  });
  if (!resp.ok) throw new Error(`WP REST API HTTP ${resp.status}`);
  const posts = (await resp.json()) as Array<{
    slug: string;
    link: string;
    date_gmt?: string;
    modified_gmt?: string;
    title?: { rendered?: string };
    excerpt?: { rendered?: string };
    content?: { rendered?: string };
    yoast_head_json?: {
      title?: string;
      description?: string;
      canonical?: string;
      og_title?: string;
      og_description?: string;
      og_image?: Array<{ url?: string }>;
    };
    _embedded?: {
      author?: Array<{ name?: string }>;
      'wp:featuredmedia'?: Array<{ source_url?: string; alt_text?: string }>;
      'wp:term'?: Array<Array<{ taxonomy?: string; name?: string }>>;
    };
  }>;

  const out: Array<Omit<ScannedMigrationItem, 'newPath' | 'urlMismatch' | 'duplicateStatus' | 'existingArticleId'>> = [];
  for (const p of posts) {
    const title = decodeEntities(stripTags(p.title?.rendered || ''));
    const excerpt = decodeEntities(stripTags(p.excerpt?.rendered || ''));
    const terms = (p._embedded?.['wp:term'] || []).flat();
    const category = terms.find((t) => t.taxonomy === 'category')?.name || 'Tin tức';
    const tags = terms
      .filter((t) => t.taxonomy === 'post_tag' && t.name)
      .map((t) => t.name)
      .join(', ');
    const author = p._embedded?.author?.[0]?.name || 'Ban Biên Tập';
    const feat = p._embedded?.['wp:featuredmedia']?.[0];
    const blocks = htmlToBlocks(p.content?.rendered || '', p.link);
    const yoast = p.yoast_head_json;

    let seoTitle = yoast?.title || title;
    let metaDescription = yoast?.description || excerpt;
    let ogTitle = yoast?.og_title || seoTitle;
    let ogDescription = yoast?.og_description || metaDescription;
    let seoDetected = yoast ? 'Yoast REST JSON' : 'WP Default';

    // If RankMath selected or Yoast JSON absent, optionally peek HTML <head>
    if (!yoast && (seoPlugin === 'rankmath' || seoPlugin === 'auto') && p.link) {
      try {
        const headResp = await fetch(p.link, { headers: { 'User-Agent': 'PostCMS-Migration/1.0' } });
        if (headResp.ok) {
          const headMeta = extractHeadSeo(await headResp.text());
          if (headMeta.seoTitle) seoTitle = headMeta.seoTitle;
          if (headMeta.metaDescription) metaDescription = headMeta.metaDescription;
          if (headMeta.ogTitle) ogTitle = headMeta.ogTitle;
          if (headMeta.ogDescription) ogDescription = headMeta.ogDescription;
          seoDetected = headMeta.plugin;
        }
      } catch {
        // Fallback silently to WP REST fields
      }
    }

    const featuredImageUrl = feat?.source_url || yoast?.og_image?.[0]?.url || firstImageInBlocks(blocks);
    out.push({
      slug: p.slug,
      sourceUrl: p.link,
      title,
      excerpt,
      category,
      tags,
      author,
      publishedAt: p.date_gmt ? `${p.date_gmt}Z` : new Date().toISOString(),
      modifiedAt: p.modified_gmt ? `${p.modified_gmt}Z` : new Date().toISOString(),
      seoTitle,
      metaDescription,
      focusKeyphrase: '',
      canonical: yoast?.canonical || p.link,
      ogTitle,
      ogDescription,
      schemaType: 'NewsArticle',
      featuredImageUrl,
      featuredImageAlt: feat?.alt_text || title,
      blocks,
      imageCount: blocks.filter((b) => b.type === 'image').length + (featuredImageUrl ? 1 : 0),
      oldPath: normalizePath(p.link),
      seoPluginDetected: seoDetected
    });
  }
  return out;
}

async function fetchAndParseHtmlPage(url: string, seoPlugin: MigrationSeoPlugin) {
  const resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 PostCMS-Migration/1.0' } });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const html = await resp.text();
  return parseStaticOrWpHtml(html, url, normalizePath(url), seoPlugin);
}

function parseStaticOrWpHtml(html: string, pageUrl: string, oldPath: string, _seoPlugin: MigrationSeoPlugin) {
  const head = extractHeadSeo(html);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = h1Match ? decodeEntities(stripTags(h1Match[1])) : head.seoTitle;

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(header|footer|nav|aside|form)[\s\S]*?<\/\1>/gi, ' ');

  const mainHtml =
    extractMainContainer(cleaned) || cleaned;
  const blocks = htmlToBlocks(mainHtml, pageUrl);

  const pathSegs = oldPath.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const slugFromPath = pathSegs[pathSegs.length - 1] || slugify(title);
  const featuredImageUrl = head.ogImage || firstImageInBlocks(blocks);

  return {
    slug: slugify(slugFromPath),
    sourceUrl: pageUrl,
    title: title || slugFromPath,
    excerpt: head.metaDescription || firstParagraphText(blocks),
    category: head.category || 'Tin tức',
    tags: '',
    author: head.author || 'Ban Biên Tập',
    publishedAt: head.datePublished || new Date().toISOString(),
    modifiedAt: head.dateModified || head.datePublished || new Date().toISOString(),
    seoTitle: head.seoTitle || title || slugFromPath,
    metaDescription: head.metaDescription || firstParagraphText(blocks),
    focusKeyphrase: '',
    canonical: head.canonical || pageUrl,
    ogTitle: head.ogTitle || head.seoTitle || title,
    ogDescription: head.ogDescription || head.metaDescription,
    schemaType: head.schemaType || 'NewsArticle',
    featuredImageUrl,
    featuredImageAlt: title || slugFromPath,
    blocks,
    imageCount: blocks.filter((b) => b.type === 'image').length + (featuredImageUrl ? 1 : 0),
    oldPath,
    seoPluginDetected: head.plugin
  };
}

function extractHeadSeo(html: string) {
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descM = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const canonM = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
  const ogTitleM = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);
  const ogDescM = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);
  const ogImgM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']*)["']/i);

  let plugin = 'HTML Meta';
  if (/yoast/i.test(html)) plugin = 'Yoast SEO';
  else if (/rank-math|rankmath/i.test(html)) plugin = 'RankMath';

  let datePublished = '';
  let dateModified = '';
  let category = '';
  let author = '';
  let schemaType = 'NewsArticle';

  const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = ldRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]) as { '@graph'?: Array<Record<string, unknown>>; '@type'?: string; datePublished?: string; dateModified?: string };
      const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed as Record<string, unknown>];
      // Index Person nodes by @id for Yoast/RankMath `@graph` references (e.g. author: { "@id": "...#person" })
      const personById = new Map<string, string>();
      let firstPersonName = '';
      for (const n of nodes) {
        const t = Array.isArray(n['@type']) ? n['@type'].join(' ') : String(n['@type'] || '');
        if (/\bPerson\b/i.test(t) && typeof n.name === 'string' && n.name.trim()) {
          const cleanName = n.name.trim();
          if (!firstPersonName) firstPersonName = cleanName;
          if (typeof n['@id'] === 'string') personById.set(n['@id'], cleanName);
        }
      }
      for (const n of nodes) {
        const t = Array.isArray(n['@type']) ? n['@type'].join(' ') : String(n['@type'] || '');
        if (/Article|BlogPosting|NewsArticle|WebPage/i.test(t)) {
          if (/Article|BlogPosting|NewsArticle/i.test(t)) {
            schemaType = /NewsArticle/i.test(t) ? 'NewsArticle' : /BlogPosting/i.test(t) ? 'BlogPosting' : 'Article';
          }
          if (!datePublished && typeof n.datePublished === 'string') datePublished = n.datePublished;
          if (!dateModified && typeof n.dateModified === 'string') dateModified = n.dateModified;
          if (!category) {
            if (typeof n.articleSection === 'string') category = n.articleSection;
            else if (Array.isArray(n.articleSection) && n.articleSection[0]) category = String(n.articleSection[0]);
          }
          if (!author && n.author) {
            const authObj = Array.isArray(n.author) ? n.author[0] : n.author;
            if (typeof authObj === 'string' && authObj.trim()) {
              author = authObj.trim();
            } else if (authObj && typeof authObj === 'object') {
              const rec = authObj as { name?: string; '@id'?: string };
              if (rec.name && String(rec.name).trim()) {
                author = String(rec.name).trim();
              } else if (rec['@id'] && personById.has(rec['@id'])) {
                author = personById.get(rec['@id']) || '';
              }
            }
          }
        }
      }
      if (!author && firstPersonName) author = firstPersonName;
    } catch {
      // ignore malformed json-ld
    }
  }

  // Fallback to OpenGraph / HTML meta tags & <time datetime="..."> when JSON-LD omits them
  if (!datePublished) {
    const pubM =
      html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i) ||
      html.match(/<time[^>]+datetime=["'](\d{4}-\d{2}-\d{2}[^"']*)["']/i);
    if (pubM) datePublished = pubM[1].trim();
  }
  if (!dateModified) {
    const modM =
      html.match(/<meta[^>]+property=["']article:modified_time["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:modified_time["']/i);
    if (modM) dateModified = modM[1].trim();
  }
  if (!author) {
    const authM =
      html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']author["']/i);
    if (authM) author = decodeEntities(authM[1].trim());
  }

  return {
    seoTitle: titleM ? decodeEntities(stripTags(titleM[1])) : '',
    metaDescription: descM ? decodeEntities(descM[1].trim()) : '',
    canonical: canonM ? canonM[1].trim() : '',
    ogTitle: ogTitleM ? decodeEntities(ogTitleM[1].trim()) : '',
    ogDescription: ogDescM ? decodeEntities(ogDescM[1].trim()) : '',
    ogImage: ogImgM ? ogImgM[1].trim() : '',
    datePublished,
    dateModified,
    category,
    author,
    schemaType,
    plugin
  };
}

function extractMainContainer(html: string): string {
  const selectors = [
    /<div[^>]+class=["'][^"']*elementor-widget-theme-post-content[^"']*["'][^>]*>/i,
    /<div[^>]+class=["'][^"']*(?:entry-content|post-content|article-content|article-body)[^"']*["'][^>]*>/i,
    /<article\b[^>]*>/i,
    /<main\b[^>]*>/i
  ];
  for (const re of selectors) {
    const m = re.exec(html);
    if (!m) continue;
    const tagM = m[0].match(/^<([a-z0-9]+)/i);
    if (!tagM) continue;
    const tag = tagM[1].toLowerCase();
    const scanRe = new RegExp(`<\\/?${tag}\\b[^>]*>`, 'gi');
    scanRe.lastIndex = m.index;
    let depth = 0;
    let hit: RegExpExecArray | null;
    while ((hit = scanRe.exec(html)) !== null) {
      if (hit[0].startsWith('</')) {
        depth--;
        if (depth <= 0) {
          const slice = html.slice(m.index, scanRe.lastIndex);
          if (stripTags(slice).length > 120) return slice;
          break;
        }
      } else if (!hit[0].endsWith('/>')) {
        depth++;
      }
    }
  }
  return '';
}

function isEmojiOrTinyIconImg(imgTag: string, src: string, alt: string): boolean {
  if (/s\.w\.org\/images\/core\/emoji|twemoji|\/emoji\//i.test(src)) return true;
  if (/\bclass=["'][^"']*\b(?:emoji|wp-smiley|icon)\b[^"']*["']/i.test(imgTag)) return true;
  // Standalone .svg with short/emoji alt (e.g. 📞, 🌐, ✅)
  if (/\.svg(?:[?#]|$)/i.test(src) && Array.from(alt.trim()).length <= 3) return true;
  return false;
}

function htmlToBlocks(html: string, baseUrl: string): Array<Record<string, unknown>> {
  const blocks: Array<Record<string, unknown>> = [];
  const tokenRe = /<(h[2-6]|p|blockquote|ul|ol|figure|img)\b[^>]*>([\s\S]*?<\/\1>)?/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const full = m[0];

    if (tag === 'img' || tag === 'figure') {
      const imgM = full.match(/<img\b[^>]*>/i);
      if (imgM) {
        const srcM =
          imgM[0].match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
          imgM[0].match(/\bdata-src=["']([^"']+)["']/i) ||
          imgM[0].match(/\bsrc=["']([^"']+)["']/i);
        if (srcM && !srcM[1].startsWith('data:')) {
          let src = srcM[1].trim();
          try {
            src = new URL(src, baseUrl).toString();
          } catch {
            // keep relative
          }
          const altM = imgM[0].match(/\balt=["']([^"']*)["']/i);
          const alt = altM ? decodeEntities(altM[1].trim()) : '';
          if (isEmojiOrTinyIconImg(imgM[0], src, alt)) continue;
          const capM = full.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i);
          blocks.push({
            type: 'image',
            src,
            alt,
            ...(capM ? { caption: decodeEntities(stripTags(capM[1])) } : {})
          });
        }
      }
      continue;
    }

    if (tag.startsWith('h')) {
      const text = decodeEntities(stripTags(full));
      if (text) blocks.push({ type: 'heading', level: Number(tag.slice(1)), text });
    } else if (tag === 'p') {
      // Check if paragraph wraps a real content image (skip WordPress inline emoji SVGs!)
      if (/<img\b/i.test(full)) {
        const imgM = full.match(/<img\b[^>]*>/i);
        if (imgM) {
          const srcM = imgM[0].match(/\bsrc=["']([^"']+)["']/i);
          if (srcM && !srcM[1].startsWith('data:')) {
            let src = srcM[1].trim();
            try {
              src = new URL(src, baseUrl).toString();
            } catch {
              // keep relative
            }
            const altM = imgM[0].match(/\balt=["']([^"']*)["']/i);
            const alt = altM ? decodeEntities(altM[1].trim()) : '';
            if (!isEmojiOrTinyIconImg(imgM[0], src, alt)) {
              blocks.push({ type: 'image', src, alt });
            }
          }
        }
      }
      const text = decodeEntities(stripTags(full));
      if (text) blocks.push({ type: 'paragraph', text });
    } else if (tag === 'blockquote') {
      const text = decodeEntities(stripTags(full));
      if (text) blocks.push({ type: 'quote', text });
    } else if (tag === 'ul' || tag === 'ol') {
      const items: string[] = [];
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let li: RegExpExecArray | null;
      while ((li = liRe.exec(full)) !== null) {
        const t = decodeEntities(stripTags(li[1]));
        if (t) items.push(t);
      }
      if (items.length > 0) blocks.push({ type: 'list', style: tag === 'ol' ? 'ordered' : 'unordered', items });
    }
  }
  return blocks;
}

function collectLocalStaticPostFiles(rootDir: string, limit: number): string[] {
  const results: string[] = [];
  function walk(relDir: string) {
    if (results.length >= limit) return;
    const fullDir = relDir ? path.join(rootDir, relDir) : rootDir;
    const entries = fs.readdirSync(fullDir, { withFileTypes: true });
    for (const e of entries) {
      if (results.length >= limit) break;
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name.toLowerCase())) continue;
        walk(relDir ? `${relDir}/${e.name}` : e.name);
      } else if (e.isFile() && e.name.toLowerCase() === 'index.html' && relDir) {
        if (isNonPostPath(relDir)) continue;
        results.push(`${relDir}/index.html`);
      }
    }
  }
  walk('');
  return results;
}

async function discoverBunnyPostPaths(site: WebsiteRecord, limit: number, warnings: string[]): Promise<string[]> {
  // Strategy 1: Read post-sitemap.xml first (100% WP Posts), then fallback to sitemap.xml
  for (const smFile of ['post-sitemap.xml', 'sitemap.xml']) {
    try {
      const smRes = await callPublisherWorker<{ ok: boolean; found: boolean; content: string }>(
        'POST',
        `/api/v1/websites/${encodeURIComponent(site.website_id)}/bunny/read`,
        { path: smFile, website: buildWorkerWebsitePayload(site) }
      );
      if (smRes.found && smRes.content) {
        const locs = extractLocsFromSitemap(smRes.content)
          .map((loc) => normalizePath(loc))
          .filter((p) => !isNonPostPath(p) && !isIgnoredPath(p));
        if (locs.length > 0) {
          return locs.slice(0, limit).map((p) => `${p.replace(/^\/+|\/+$/g, '')}/index.html`);
        }
      }
    } catch {
      // try next
    }
  }
  warnings.push('Không đọc được post-sitemap.xml / sitemap.xml trên Bunny, chuyển sang quét thư mục...');

  // Strategy 2: Directory listing via Worker Bunny List API
  const found: string[] = [];
  async function scanDir(dir: string, depth: number) {
    if (found.length >= limit || depth > 2) return;
    const listRes = await callPublisherWorker<{
      ok: boolean;
      entries: Array<{ ObjectName: string; IsDirectory: boolean }>;
    }>('POST', `/api/v1/websites/${encodeURIComponent(site.website_id)}/bunny/list`, {
      path: dir,
      website: buildWorkerWebsitePayload(site)
    });
    for (const e of listRes.entries || []) {
      if (found.length >= limit) break;
      const name = e.ObjectName;
      if (e.IsDirectory) {
        if (IGNORED_DIRS.has(name.toLowerCase())) continue;
        await scanDir(dir ? `${dir}/${name}` : name, depth + 1);
      } else if (name.toLowerCase() === 'index.html' && dir) {
        if (isNonPostPath(dir)) continue;
        found.push(`${dir}/index.html`);
      }
    }
  }
  await scanDir('', 0);
  return found;
}

async function fetchSitemapPostUrls(indexUrl: string, fallbackUrl: string, limit: number): Promise<string[]> {
  for (const url of [indexUrl, fallbackUrl]) {
    try {
      const resp = await fetch(url, { headers: { 'User-Agent': 'PostCMS-Migration/1.0' } });
      if (!resp.ok) continue;
      const xml = await resp.text();
      const locs = extractLocsFromSitemap(xml);
      const postSitemap = locs.find((u) => /post-sitemap/i.test(u));
      if (postSitemap) {
        const r2 = await fetch(postSitemap, { headers: { 'User-Agent': 'PostCMS-Migration/1.0' } });
        if (r2.ok) {
          return extractLocsFromSitemap(await r2.text())
            .filter((u) => !isIgnoredPath(normalizePath(u)))
            .slice(0, limit);
        }
      }
      const filtered = locs.filter((u) => normalizePath(u) !== '/' && !isIgnoredPath(normalizePath(u)));
      if (filtered.length > 0) return filtered.slice(0, limit);
    } catch {
      // try next
    }
  }
  return [];
}

function extractLocsFromSitemap(xml: string): string[] {
  const out: string[] = [];
  const re = /<loc>([\s\S]*?)<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const u = decodeEntities(m[1].trim());
    if (u) out.push(u);
  }
  return out;
}

function isIgnoredPath(normPath: string): boolean {
  const firstSeg = normPath.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() || '';
  return IGNORED_DIRS.has(firstSeg);
}

function stripTags(str: string): string {
  return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#8211;/g, '–')
    .replace(/&#8212;/g, '—')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function firstImageInBlocks(blocks: Array<Record<string, unknown>>): string {
  const img = blocks.find((b) => b.type === 'image' && typeof b.src === 'string');
  return img ? String(img.src) : '';
}

function firstParagraphText(blocks: Array<Record<string, unknown>>): string {
  const p = blocks.find((b) => b.type === 'paragraph' && typeof b.text === 'string');
  return p ? String(p.text).slice(0, 160) : '';
}

const UTILITY_SLUG_RE =
  /(?:^|\/)(?:404|lien-he|contact|gioi-thieu|about|chinh-sach|policy|privacy|dieu-khoan|terms|quy-tac|trang-chu|home|san-pham|products|tien-ich|vi-tri|phap-ly|sap-ra-mat|dang-nhap|login|register|search|tim-kiem|cart|checkout|account|preview|llms\.txt)(?:-|\/|$)/i;

const ARTICLE_PATH_HINT_RE =
  /\/(?:posts?|tin-tuc|news|blog|bai-viet|articles?|su-kien|events?|kien-thuc|cam-nang|stories|insights|updates?|tien-do)\/[^/?#]+/i;

function detectLocalePrefix(urlObj: URL): string {
  const m = urlObj.pathname.match(/^\/([a-z]{2}(?:-[a-z]{2})?)(?:\/|$)/i);
  if (!m) return '';
  const candidate = m[1].toLowerCase();
  if (['vi', 'en', 'vn', 'jp', 'ja', 'ko', 'kr', 'zh', 'cn', 'fr', 'de', 'th'].includes(candidate)) {
    return `/${candidate}/`;
  }
  return '';
}

function isCandidateNewsArticleUrl(candidateUrl: string, origin: string, listingUrl: string, localePrefix: string, filterPattern: string): boolean {
  try {
    const u = new URL(candidateUrl, origin);
    if (u.origin !== origin) return false;
    const cleanTarget = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    const listingObj = new URL(listingUrl);
    const cleanListing = `${listingObj.origin}${listingObj.pathname.replace(/\/+$/, '')}`;
    if (cleanTarget === cleanListing) return false;

    const p = u.pathname;
    if (!p || p === '/' || /\.(?:jpg|jpeg|png|webp|gif|svg|pdf|zip|css|js|xml|json|ico|woff2?|ttf|mp4|mp3)$/i.test(p)) {
      return false;
    }
    if (localePrefix && !p.toLowerCase().startsWith(localePrefix)) {
      return false;
    }
    if (filterPattern) {
      return u.toString().toLowerCase().includes(filterPattern.toLowerCase());
    }
    if (UTILITY_SLUG_RE.test(p)) return false;
    if (isNonPostPath(p)) return false;

    // Strong positive match: /posts/slug, /tin-tuc/slug, /news/slug, etc.
    if (ARTICLE_PATH_HINT_RE.test(p)) return true;

    // Otherwise accept multi-word hyphenated slugs (at least 2 hyphens, length >= 14)
    const segs = p.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    const last = segs[segs.length - 1] || '';
    if (last.length >= 14 && (last.match(/-/g) || []).length >= 2) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function extractLinksFromNewsPageHtml(
  html: string,
  pageUrl: string,
  origin: string,
  listingUrl: string,
  localePrefix: string,
  filterPattern: string
): { articleUrls: string[]; nextPageUrl: string; allCandidates: Array<{ url: string; text: string }> } {
  const articleUrls: string[] = [];
  const seen = new Set<string>();
  const allCandidates: Array<{ url: string; text: string }> = [];
  const seenAll = new Set<string>();

  const addCandidate = (rawHref: string, text = '') => {
    try {
      const u = new URL(decodeEntities(rawHref.trim()), pageUrl);
      u.hash = '';
      if (u.origin !== origin) return;
      const str = u.toString();
      if (!seenAll.has(str)) {
        seenAll.add(str);
        allCandidates.push({ url: str, text: text.slice(0, 140) });
      }
      if (isCandidateNewsArticleUrl(str, origin, listingUrl, localePrefix, filterPattern) && !seen.has(str)) {
        seen.add(str);
        articleUrls.push(str);
      }
    } catch {
      // ignore invalid URL
    }
  };

  // Strip header/footer/nav so navigation menu links don't pollute article discovery
  const bodyOnly = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(header|footer|nav)[\s\S]*?<\/\1>/gi, ' ');

  const aRe = /<a\b[^>]*\bhref=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = aRe.exec(bodyOnly)) !== null) {
    addCandidate(m[1], stripTags(m[2]));
  }

  // JSON-LD ItemList / CollectionPage
  const ldRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  while ((m = ldRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const str = JSON.stringify(parsed);
      const urlMatches = str.match(/https?:\/\/[^"\\]+/g) || [];
      for (const u of urlMatches) addCandidate(u);
    } catch {
      // ignore
    }
  }

  // Next.js __NEXT_DATA__ or __next_f RSC payload path hints
  const rscPathRe = /["'](\/(?:[a-z]{2}\/)?(?:posts?|tin-tuc|news|blog|bai-viet|articles?)\/[a-z0-9][a-z0-9\-_]{5,})["']/gi;
  while ((m = rscPathRe.exec(html)) !== null) {
    addCandidate(m[1]);
  }

  // Pagination link detection
  let nextPageUrl = '';
  const relNext = html.match(/<link\b[^>]+rel=["']next["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<a\b[^>]+rel=["']next["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<a\b[^>]+class=["'][^"']*(?:next|page-next|pagination-next)[^"']*["'][^>]+href=["']([^"']+)["']/i);
  if (relNext?.[1]) {
    try {
      const nextU = new URL(decodeEntities(relNext[1].trim()), pageUrl);
      if (nextU.origin === origin && nextU.toString() !== pageUrl) {
        nextPageUrl = nextU.toString();
      }
    } catch {
      // ignore
    }
  }

  return { articleUrls, nextPageUrl, allCandidates };
}

async function fetchLocaleAwareSitemapUrls(
  origin: string,
  listingUrl: string,
  localePrefix: string,
  filterPattern: string,
  limit: number
): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const sitemapCandidates = [`${origin}/sitemap_index.xml`, `${origin}/sitemap.xml`, `${origin}/post-sitemap.xml`];

  const collectFromXml = async (xmlUrl: string, depth: number) => {
    if (out.length >= limit || depth > 2) return;
    try {
      const resp = await fetch(xmlUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36'
        }
      });
      if (!resp.ok) return;
      const xml = await resp.text();
      const locs = extractLocsFromSitemap(xml);
      const childSitemaps = locs.filter((u) => /\.xml(\?|$)/i.test(u));
      if (childSitemaps.length > 0 && depth < 2) {
        // Prioritize post/news sitemaps first
        const sorted = [...childSitemaps].sort((a, b) => {
          const scoreA = /post|news|tin-tuc|article|blog/i.test(a) ? 0 : 1;
          const scoreB = /post|news|tin-tuc|article|blog/i.test(b) ? 0 : 1;
          return scoreA - scoreB;
        });
        for (const child of sorted.slice(0, 6)) {
          if (out.length >= limit) break;
          await collectFromXml(child, depth + 1);
        }
        return;
      }

      const strongMatches: string[] = [];
      const fallbackMatches: string[] = [];
      for (const loc of locs) {
        if (seen.has(loc)) continue;
        if (isCandidateNewsArticleUrl(loc, origin, listingUrl, localePrefix, filterPattern)) {
          seen.add(loc);
          try {
            const p = new URL(loc).pathname;
            if (ARTICLE_PATH_HINT_RE.test(p)) strongMatches.push(loc);
            else fallbackMatches.push(loc);
          } catch {
            fallbackMatches.push(loc);
          }
        }
      }
      // If sitemap clearly has dedicated article path URLs (/posts/, /tin-tuc/, /news/, /blog/), prefer ONLY those!
      const chosen = strongMatches.length > 0 ? strongMatches : fallbackMatches;
      for (const loc of chosen) {
        if (out.length >= limit) break;
        out.push(loc);
      }
    } catch {
      // ignore unreachable sitemap
    }
  };

  for (const smUrl of sitemapCandidates) {
    if (out.length >= limit) break;
    await collectFromXml(smUrl, 0);
  }
  return out;
}

interface NewsCrawlOptions {
  limit: number;
  maxPages: number;
  urlFilterPattern: string;
  useAiAssist: boolean;
  aiRpmLimit: number;
  aiTpmLimit: number;
  aiRpdLimit: number;
  aiMaxCharsPerArticle: number;
  warnings: string[];
}

async function crawlNewsListingSite(
  startUrl: string,
  opts: NewsCrawlOptions
): Promise<Array<Omit<ScannedMigrationItem, 'newPath' | 'urlMismatch' | 'duplicateStatus' | 'existingArticleId'>>> {
  const startObj = new URL(startUrl);
  const origin = startObj.origin;
  const localePrefix = detectLocalePrefix(startObj);
  const rateLimit: AiRateLimitOptions = {
    rpmLimit: opts.aiRpmLimit,
    tpmLimit: opts.aiTpmLimit,
    rpdLimit: opts.aiRpdLimit
  };

  const discoveredUrls: string[] = [];
  const seenUrls = new Set<string>();
  const allLooseCandidates: Array<{ url: string; text: string }> = [];
  const visitedPages = new Set<string>();

  let currentUrl = startUrl;
  for (let page = 0; page < opts.maxPages && currentUrl && discoveredUrls.length < opts.limit; page++) {
    if (visitedPages.has(currentUrl)) break;
    visitedPages.add(currentUrl);
    try {
      const resp = await fetch(currentUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml'
        }
      });
      if (!resp.ok) {
        opts.warnings.push(`Không tải được trang danh sách ${currentUrl} (HTTP ${resp.status}).`);
        break;
      }
      const html = await resp.text();
      const { articleUrls, nextPageUrl, allCandidates } = extractLinksFromNewsPageHtml(
        html,
        currentUrl,
        origin,
        startUrl,
        localePrefix,
        opts.urlFilterPattern
      );
      for (const u of articleUrls) {
        if (!seenUrls.has(u) && discoveredUrls.length < opts.limit) {
          seenUrls.add(u);
          discoveredUrls.push(u);
        }
      }
      for (const c of allCandidates) {
        if (allLooseCandidates.length < 120) allLooseCandidates.push(c);
      }
      currentUrl = nextPageUrl;
    } catch (err) {
      opts.warnings.push(`Lỗi đọc trang danh sách ${currentUrl}: ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
  }

  // Tier 2: Locale-aware sitemap discovery (essential for Next.js / React / Vue SPA news pages)
  if (discoveredUrls.length < 3) {
    const sitemapUrls = await fetchLocaleAwareSitemapUrls(
      origin,
      startUrl,
      localePrefix,
      opts.urlFilterPattern,
      opts.limit
    );
    if (sitemapUrls.length > 0) {
      opts.warnings.push(
        `Trang tin tức render bằng JS/SPA (tìm thấy ${discoveredUrls.length} link trực tiếp) → đã tự động đối chiếu sitemap.xml${localePrefix ? ` (lọc ngôn ngữ ${localePrefix})` : ''} và phát hiện ${sitemapUrls.length} bài viết (0 token AI).`
      );
      for (const u of sitemapUrls) {
        if (!seenUrls.has(u) && discoveredUrls.length < opts.limit) {
          seenUrls.add(u);
          discoveredUrls.push(u);
        }
      }
    }
  }

  // Tier 3: Optional AI Link Classifier (1 compact call if still < 3 links and AI assist enabled)
  if (discoveredUrls.length < 3 && opts.useAiAssist && allLooseCandidates.length > 0) {
    try {
      const compactList = allLooseCandidates.slice(0, 80);
      const aiRes = await callAiJson<{ articleUrls?: string[] }>(
        'You identify news/blog article detail URLs from a website link list. Exclude navigation, homepage, contact, policy, category, or product pages. Return ONLY JSON: {"articleUrls": ["https://..."]}.',
        `Listing Page: ${startUrl}\nCandidate Links:\n${JSON.stringify(compactList)}`,
        rateLimit
      );
      for (const u of aiRes.articleUrls || []) {
        try {
          const safe = assertSafeUrl(u).toString();
          if (!seenUrls.has(safe) && discoveredUrls.length < opts.limit) {
            seenUrls.add(safe);
            discoveredUrls.push(safe);
          }
        } catch {
          // ignore unsafe
        }
      }
    } catch (err) {
      opts.warnings.push(`AI lọc link dừng an toàn: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (discoveredUrls.length === 0) {
    opts.warnings.push(
      'Không tìm thấy đường dẫn bài viết nào từ trang tin tức này. Hãy thử nhập thêm "Từ khóa/Prefix URL" (VD: /vi/posts/) hoặc bật "Hỗ trợ AI".'
    );
    return [];
  }

  // Fetch & extract articles with polite concurrency (3 parallel workers)
  const results: Array<Omit<ScannedMigrationItem, 'newPath' | 'urlMismatch' | 'duplicateStatus' | 'existingArticleId'>> = [];
  let aiQuotaStopped = false;
  const concurrency = 3;

  for (let i = 0; i < discoveredUrls.length; i += concurrency) {
    const chunk = discoveredUrls.slice(i, i + concurrency);
    const chunkResults = await Promise.all(
      chunk.map(async (articleUrl) => {
        try {
          const safeUrl = assertSafeUrl(articleUrl).toString();
          const resp = await fetch(safeUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
              Accept: 'text/html,application/xhtml+xml'
            }
          });
          if (!resp.ok) {
            opts.warnings.push(`Bỏ qua ${safeUrl}: HTTP ${resp.status}`);
            return null;
          }
          const html = await resp.text();
          const extracted = extractMainArticleFromHtml(html, safeUrl);
          let title = extracted.title;
          let excerpt = extracted.excerpt;
          let category = extracted.category || 'Tin tức';
          let blocks = extracted.blocks;
          let featuredImageUrl = extracted.featuredImageUrl && !isLikelyJunkImageUrl(extracted.featuredImageUrl)
            ? extracted.featuredImageUrl
            : '';

          // Optional AI cleanup ONLY when user opted in AND heuristic extraction is weak/sparse
          const needsAiCleanup = opts.useAiAssist && !aiQuotaStopped && (blocks.length < 2 || extracted.text.length < 220);
          if (needsAiCleanup) {
            try {
              const snippet = extracted.text.slice(0, opts.aiMaxCharsPerArticle);
              const candidateImgs = extracted.images
                .filter((im) => im.url && !isLikelyJunkImageUrl(im.url))
                .slice(0, 10);
              const aiClean = await callAiJson<{
                title?: string;
                excerpt?: string;
                category?: string;
                featuredImageUrl?: string;
                blocks?: Array<Record<string, unknown>>;
              }>(
                'You extract the main news article cleanly from raw webpage text. Exclude headers, footers, menus, and logos. Return ONLY JSON: {"title":"","excerpt":"","category":"","featuredImageUrl":"","blocks":[{"type":"paragraph","text":""}]}',
                `URL: ${safeUrl}\nTitle Hint: ${title}\nVerified Images: ${JSON.stringify(candidateImgs)}\n\nRAW TEXT:\n${snippet}`,
                rateLimit
              );
              if (aiClean.title?.trim()) title = aiClean.title.trim();
              if (aiClean.excerpt?.trim()) excerpt = aiClean.excerpt.trim();
              if (aiClean.category?.trim()) category = aiClean.category.trim();
              if (aiClean.featuredImageUrl && !isLikelyJunkImageUrl(aiClean.featuredImageUrl)) {
                featuredImageUrl = aiClean.featuredImageUrl;
              }
              if (Array.isArray(aiClean.blocks) && aiClean.blocks.length > 0) {
                blocks = aiClean.blocks;
              }
            } catch (aiErr) {
              const msg = aiErr instanceof Error ? aiErr.message : String(aiErr);
              if (/RPD|429|quota|limit/i.test(msg)) {
                aiQuotaStopped = true;
                opts.warnings.push(`Đã tạm dừng AI hỗ trợ để bảo vệ hạn mức: ${msg}`);
              } else {
                opts.warnings.push(`AI bóc tách ${safeUrl} lỗi (dùng kết quả DOM): ${msg}`);
              }
            }
          }

          if (!title && blocks.length === 0) return null;
          const parsedU = new URL(safeUrl);
          const oldPath = normalizePath(parsedU.pathname);
          const pathSegs = parsedU.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
          const slugFromPath = pathSegs[pathSegs.length - 1] || '';
          const slug = slugify(slugFromPath || title);
          const imageCount = blocks.filter((b) => b.type === 'image').length;

          return {
            slug,
            sourceUrl: safeUrl,
            title: title || slug,
            excerpt: excerpt || firstParagraphText(blocks),
            category,
            tags: extracted.tags.join(', '),
            author: extracted.author || 'Ban Biên Tập',
            publishedAt: extracted.publishedAt || new Date().toISOString(),
            modifiedAt: extracted.publishedAt || new Date().toISOString(),
            seoTitle: title || slug,
            metaDescription: excerpt || firstParagraphText(blocks),
            focusKeyphrase: '',
            canonical: safeUrl,
            ogTitle: title || slug,
            ogDescription: excerpt || firstParagraphText(blocks),
            schemaType: 'NewsArticle',
            featuredImageUrl,
            featuredImageAlt: title || slug,
            blocks,
            imageCount,
            oldPath,
            seoPluginDetected: opts.useAiAssist ? 'Web Crawler + AI' : 'Web Crawler (0 token)'
          };
        } catch (err) {
          opts.warnings.push(`Bỏ qua ${articleUrl}: ${err instanceof Error ? err.message : String(err)}`);
          return null;
        }
      })
    );

    for (const item of chunkResults) {
      if (item) results.push(item);
    }
    if (i + concurrency < discoveredUrls.length) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return results;
}
