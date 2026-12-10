import crypto from 'node:crypto';
import { getArticle, getPublicSettings, getWebsite, updateArticleFields } from '../db.js';
import { SCHEMA_VERSION, slugify, type ArticleRecord, type WebsiteRecord } from '../types.js';

export interface ValidationIssue {
  severity: 'ERROR' | 'WARNING' | 'SUGGESTION';
  field: string;
  message: string;
}

export interface ValidationReport {
  canPublish: boolean;
  summary: { errors: number; warnings: number; suggestions: number };
  issues: ValidationIssue[];
}

export function buildUniversalJson(article: ArticleRecord, site: WebsiteRecord) {
  const settings = getPublicSettings();
  const blocks = safeParse<Array<Record<string, unknown>>>(article.blocks_json, []);
  const sourceObj = safeParse<Record<string, unknown>>(article.source_attribution_json, {
    name: article.source_name || 'Original',
    url: article.source_url || 'https://example.com',
    type: article.source_type || 'article'
  });

  let featuredSrc = (article.featured_image_path || '').trim();
  if (!featuredSrc && article.image_filename && site.image_public_base_url) {
    featuredSrc = `${site.image_public_base_url.replace(/\/+$/, '')}/${article.article_id}/${article.image_filename}`;
  }
  if (!featuredSrc && article.original_image_url) {
    featuredSrc = article.original_image_url;
  }

  const featuredImage: Record<string, unknown> = {
    src: featuredSrc,
    alt: (article.image_alt || article.title || '').trim(),
    mimeType: article.image_mime_type || 'image/webp'
  };
  if (article.image_caption) featuredImage.caption = article.image_caption;
  if (article.image_credit) featuredImage.credit = article.image_credit;
  if (article.image_width) featuredImage.width = article.image_width;
  if (article.image_height) featuredImage.height = article.image_height;
  if (article.original_image_url) featuredImage.originalUrl = article.original_image_url;

  const categoryName = (article.category || 'Tin tức').trim();
  const tags = (article.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({ name: t, slug: slugify(t) }));

  const robots = safeParse<Record<string, unknown>>(article.robots_json, {
    index: true,
    follow: true,
    maxImagePreview: 'large'
  });

  const og = safeParse<Record<string, unknown>>(article.og_json, {
    type: 'article',
    title: article.seo_title || article.title,
    description: article.meta_description || article.excerpt,
    image: featuredSrc,
    imageAlt: featuredImage.alt,
    locale: settings.defaultLanguage.replace('-', '_')
  });
  if (!og.image) og.image = featuredSrc;
  if (!og.imageAlt) og.imageAlt = featuredImage.alt;

  const twitter = safeParse<Record<string, unknown>>(article.twitter_json, {
    card: 'summary_large_image',
    title: article.seo_title || article.title,
    description: article.meta_description || article.excerpt,
    image: featuredSrc,
    imageAlt: featuredImage.alt
  });
  if (!twitter.image) twitter.image = featuredSrc;
  if (!twitter.imageAlt) twitter.imageAlt = featuredImage.alt;

  const now = new Date().toISOString();
  const slug = slugify(article.slug || article.title);

  return {
    schemaVersion: SCHEMA_VERSION,
    id: article.article_id,
    status: article.editorial_status || 'draft',
    createdAt: article.date_added || now,
    updatedAt: article.modified_date || now,
    content: {
      title: (article.title || '').trim(),
      slug,
      excerpt: (article.excerpt || '').trim(),
      content: blocks,
      category: { name: categoryName, slug: slugify(categoryName) },
      tags,
      author: { name: (article.author || 'Ban Biên Tập').trim() },
      source: sourceObj
    },
    media: {
      featuredImage
    },
    seo: {
      title: (article.seo_title || article.title || '').trim(),
      description: (article.meta_description || article.excerpt || '').trim(),
      focusKeyphrase: (article.focus_keyphrase || '').trim(),
      keyphraseSynonyms: (article.keyphrase_synonyms || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      canonical: article.canonical ? article.canonical.trim() : null,
      breadcrumbsTitle: (article.breadcrumb_title || article.title || '').trim(),
      robots,
      openGraph: og,
      twitter,
      schema: {
        pageType: 'WebPage',
        articleType: article.schema_type || 'NewsArticle'
      }
    },
    publication: {
      publishedAt: article.publication_date || null,
      modifiedAt: article.modified_date || now,
      language: settings.defaultLanguage
    },
    distribution: {
      targets: [site.website_id],
      overrides: {}
    }
  };
}

export function computeContentHash(universalJson: ReturnType<typeof buildUniversalJson>): string {
  const stable = JSON.stringify({
    content: universalJson.content,
    media: universalJson.media,
    seo: universalJson.seo
  });
  return crypto.createHash('sha256').update(stable, 'utf8').digest('hex');
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNSAFE_HTML_RE = /<\s*(script|iframe|object|embed|style)\b|\bon[a-z]+\s*=|javascript\s*:/i;

export function validateArticle(websiteId: string, articleId: string): ValidationReport {
  const article = getArticle(websiteId, articleId);
  if (!article) throw new Error(`Không tìm thấy bài viết ${articleId}`);
  const site = getWebsite(websiteId);
  if (!site) throw new Error(`Không tìm thấy website ${websiteId}`);

  const json = buildUniversalJson(article, site);
  const issues: ValidationIssue[] = [];

  if (!json.content.title) issues.push({ severity: 'ERROR', field: 'content.title', message: 'Thiếu tiêu đề bài viết' });
  if (!json.content.slug || !SLUG_RE.test(json.content.slug)) {
    issues.push({ severity: 'ERROR', field: 'content.slug', message: `Slug không hợp lệ: "${json.content.slug}"` });
  }
  if (!json.content.excerpt) issues.push({ severity: 'WARNING', field: 'content.excerpt', message: 'Nên có đoạn mô tả ngắn (Excerpt)' });
  if (!Array.isArray(json.content.content) || json.content.content.length === 0) {
    issues.push({ severity: 'ERROR', field: 'content.content', message: 'Bài viết chưa có nội dung (Content Blocks rỗng)' });
  }
  if (!json.seo.title) issues.push({ severity: 'ERROR', field: 'seo.title', message: 'Thiếu SEO Title' });
  if (!json.seo.description) issues.push({ severity: 'ERROR', field: 'seo.description', message: 'Thiếu Meta Description' });
  if (json.seo.title && json.seo.title.length > 70) {
    issues.push({ severity: 'SUGGESTION', field: 'seo.title', message: 'SEO Title dài hơn 70 ký tự' });
  }
  if (json.seo.description && json.seo.description.length > 165) {
    issues.push({ severity: 'SUGGESTION', field: 'seo.description', message: 'Meta Description dài hơn 165 ký tự' });
  }
  if (!json.seo.focusKeyphrase) {
    issues.push({ severity: 'WARNING', field: 'seo.focusKeyphrase', message: 'Chưa có Focus Keyphrase' });
  }

  if (UNSAFE_HTML_RE.test(json.content.title) || UNSAFE_HTML_RE.test(json.content.excerpt)) {
    issues.push({ severity: 'ERROR', field: 'content', message: 'Phát hiện mã HTML/JS không an toàn trong tiêu đề/mô tả' });
  }

  for (let i = 0; i < json.content.content.length; i++) {
    const b = json.content.content[i];
    if (b.type === 'heading' && Number(b.level) === 1) {
      issues.push({ severity: 'ERROR', field: `content.content[${i}]`, message: 'Không dùng H1 trong nội dung blocks (chỉ H2–H6)' });
    }
    if (typeof b.text === 'string' && UNSAFE_HTML_RE.test(b.text)) {
      issues.push({ severity: 'ERROR', field: `content.content[${i}]`, message: 'Phát hiện mã HTML/JS không an toàn trong block' });
    }
  }

  if (site.storage_type === 'bunny' && !site.bunny_storage_zone) {
    issues.push({ severity: 'ERROR', field: `websites.${websiteId}`, message: 'Website Bunny thiếu Bunny Storage Zone' });
  }
  if (site.storage_type === 'github' && !site.github_repo) {
    issues.push({ severity: 'ERROR', field: `websites.${websiteId}`, message: 'Website GitHub thiếu GitHub Repository' });
  }

  const errors = issues.filter((i) => i.severity === 'ERROR').length;
  const warnings = issues.filter((i) => i.severity === 'WARNING').length;
  const suggestions = issues.filter((i) => i.severity === 'SUGGESTION').length;
  const status = errors > 0 ? 'ERROR' : warnings > 0 ? 'WARNING' : 'PASS';

  updateArticleFields(websiteId, articleId, {
    validation_status: status,
    validation_report: issues.map((i) => `[${i.severity}] ${i.field}: ${i.message}`).join('\n')
  });

  return { canPublish: errors === 0, summary: { errors, warnings, suggestions }, issues };
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
