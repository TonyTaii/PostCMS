import { validateArticleSchema, validateWebsiteConfig } from './schema-validator.js';
import { ALLOWED_EMBED_PROVIDERS, detectUnsafeMarkup, isSafeUrl } from './sanitizer.js';

/**
 * Full Content, Media, SEO, and Distribution Validator.
 * Classifies findings into ERROR (blocks publish), WARNING (requires confirmation), and SUGGESTION.
 */
export function validateArticle(article, options = {}) {
  const { websiteConfig = null, existingSlugs = [] } = options;
  const issues = [];

  const push = (severity, code, field, message) => {
    issues.push({ severity, code, field, message });
  };

  // 1. Official JSON Schema validation
  const schemaResult = validateArticleSchema(article);
  if (!schemaResult.valid) {
    for (const err of schemaResult.errors) {
      push('ERROR', 'SCHEMA_VIOLATION', err.path, `${err.path}: ${err.message}`);
    }
  }

  // 2. Website configuration validation (if provided)
  if (websiteConfig) {
    const siteResult = validateWebsiteConfig(websiteConfig);
    if (!siteResult.valid) {
      for (const err of siteResult.errors) {
        push('ERROR', 'WEBSITE_CONFIG_INVALID', `websiteConfig${err.path}`, err.message);
      }
    }
    if (
      websiteConfig.framework === 'static' &&
      websiteConfig.integration?.renderMode === 'client'
    ) {
      push(
        'WARNING',
        'STATIC_CLIENT_RENDER_SEO_RISK',
        'websiteConfig.integration.renderMode',
        'Static website uses client-side JS fetch instead of build-time pre-rendering; this is not optimal for SEO.'
      );
    }
  }

  // Guard if article is not an object
  if (!article || typeof article !== 'object') {
    push('ERROR', 'INVALID_PAYLOAD', '/', 'Article payload must be a JSON object.');
    return summarize(issues);
  }

  const content = article.content || {};
  const media = article.media || {};
  const seo = article.seo || {};

  // 3. Slug uniqueness check
  if (content.slug && existingSlugs.includes(content.slug)) {
    push('ERROR', 'DUPLICATE_SLUG', 'content.slug', `Slug "${content.slug}" already exists on the target website.`);
  }

  // 4. Unsafe HTML/JS check across text fields and Structured Content Blocks
  const textFields = [
    ['content.title', content.title],
    ['content.excerpt', content.excerpt],
    ['seo.title', seo.title],
    ['seo.description', seo.description]
  ];
  for (const [field, val] of textFields) {
    const unsafe = detectUnsafeMarkup(val);
    if (unsafe) push('ERROR', 'UNSAFE_MARKUP', field, unsafe);
  }

  const blocks = Array.isArray(content.content) ? content.content : [];
  let headingCount = 0;
  let totalWords = 0;

  blocks.forEach((block, index) => {
    const base = `content.content[${index}]`;
    if (!block || typeof block !== 'object') return;

    if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote') {
      const unsafe = detectUnsafeMarkup(block.text);
      if (unsafe) push('ERROR', 'UNSAFE_BLOCK_CONTENT', `${base}.text`, unsafe);
      if (typeof block.text === 'string') {
        totalWords += block.text.trim().split(/\s+/).filter(Boolean).length;
      }
    }

    if (block.type === 'heading') {
      headingCount += 1;
      if (block.level === 1) {
        push('ERROR', 'INVALID_HEADING_LEVEL', `${base}.level`, 'Use H2–H6 inside content blocks; H1 is reserved for article title.');
      }
    }

    if (block.type === 'list' && Array.isArray(block.items)) {
      block.items.forEach((item, i) => {
        const unsafe = detectUnsafeMarkup(item);
        if (unsafe) push('ERROR', 'UNSAFE_LIST_ITEM', `${base}.items[${i}]`, unsafe);
        if (typeof item === 'string') totalWords += item.trim().split(/\s+/).filter(Boolean).length;
      });
    }

    if (block.type === 'table') {
      (block.headers || []).forEach((h, i) => {
        const unsafe = detectUnsafeMarkup(h);
        if (unsafe) push('ERROR', 'UNSAFE_TABLE_HEADER', `${base}.headers[${i}]`, unsafe);
      });
      (block.rows || []).forEach((row, r) => {
        (row || []).forEach((cell, c) => {
          const unsafe = detectUnsafeMarkup(cell);
          if (unsafe) push('ERROR', 'UNSAFE_TABLE_CELL', `${base}.rows[${r}][${c}]`, unsafe);
        });
      });
    }

    if (block.type === 'image') {
      if (!isSafeUrl(block.src, { allowRelative: true })) {
        push('ERROR', 'INVALID_IMAGE_PATH', `${base}.src`, 'Image src must be a valid relative path (/) or https:// URL.');
      }
      if (!block.alt || !block.alt.trim()) {
        push('ERROR', 'MISSING_IMAGE_ALT', `${base}.alt`, 'Image block requires non-empty alt text.');
      }
      if (!block.caption && !block.credit) {
        push('SUGGESTION', 'MISSING_IMAGE_CAPTION', `${base}.caption`, 'Consider adding a caption or credit for this image.');
      }
    }

    if (block.type === 'embed') {
      if (!ALLOWED_EMBED_PROVIDERS.has(block.provider)) {
        push('ERROR', 'UNSUPPORTED_EMBED_PROVIDER', `${base}.provider`, `Embed provider "${block.provider}" is not in the allowlist.`);
      }
      if (!isSafeUrl(block.url, { allowRelative: false })) {
        push('ERROR', 'INVALID_EMBED_URL', `${base}.url`, 'Embed URL must be a valid https:// URL.');
      }
    }

    if (block.type === 'video' && !isSafeUrl(block.url, { allowRelative: false })) {
      push('ERROR', 'INVALID_VIDEO_URL', `${base}.url`, 'Video URL must be a valid https:// URL.');
    }
  });

  // 5. Featured Media checks
  const featured = media.featuredImage;
  if (featured) {
    if (!isSafeUrl(featured.src, { allowRelative: true })) {
      push('ERROR', 'INVALID_FEATURED_IMAGE', 'media.featuredImage.src', 'Featured image src must be a valid relative path (/) or https:// URL.');
    }
    if (featured.originalUrl && !featured.license && !featured.credit) {
      push(
        'ERROR',
        'UNVERIFIED_IMAGE_RIGHTS',
        'media.featuredImage.license',
        'External image must include verified license or credit attribution before publishing.'
      );
    }
    if (featured.mimeType && !['image/webp', 'image/avif'].includes(featured.mimeType)) {
      push('WARNING', 'NON_OPTIMIZED_IMAGE_FORMAT', 'media.featuredImage.mimeType', `Consider converting featured image from ${featured.mimeType} to image/webp.`);
    }
    if (!featured.width || !featured.height) {
      push('WARNING', 'MISSING_IMAGE_DIMENSIONS', 'media.featuredImage', 'Width and height are recommended for CLS optimization and Schema.org ImageObject.');
    }
  }

  // 6. Source Attribution checks
  const source = content.source;
  if (source && source.type !== 'original') {
    if (!source.name || !source.url || !isSafeUrl(source.url, { allowRelative: false, allowHttp: true })) {
      push('ERROR', 'MISSING_SOURCE_ATTRIBUTION', 'content.source', 'External or synthesized articles must preserve valid source name and URL.');
    }
  }

  // 7. SEO checks
  if (seo.title) {
    if (seo.title.length < 30 || seo.title.length > 65) {
      push('WARNING', 'SEO_TITLE_LENGTH', 'seo.title', `SEO title length is ${seo.title.length} chars (recommended 30–65 chars).`);
    }
  }
  if (seo.description) {
    if (seo.description.length < 70 || seo.description.length > 160) {
      push('WARNING', 'SEO_DESCRIPTION_LENGTH', 'seo.description', `Meta description length is ${seo.description.length} chars (recommended 70–160 chars).`);
    }
  }
  if (seo.canonical) {
    if (!isSafeUrl(seo.canonical, { allowRelative: false })) {
      push('ERROR', 'INVALID_CANONICAL_URL', 'seo.canonical', 'Canonical URL must be a valid absolute https:// URL.');
    } else if (websiteConfig?.siteUrl) {
      try {
        const canonicalHost = new URL(seo.canonical).host;
        const siteHost = new URL(websiteConfig.siteUrl).host;
        if (canonicalHost !== siteHost) {
          push(
            'WARNING',
            'CROSS_DOMAIN_CANONICAL',
            'seo.canonical',
            `Canonical points to "${canonicalHost}" instead of target website "${siteHost}". Confirm this is intentional.`
          );
        }
      } catch {
        // already handled above
      }
    }
  }

  if (seo.robots && seo.robots.index === false) {
    push('WARNING', 'ROBOTS_NOINDEX', 'seo.robots.index', 'Article is marked noindex and will be excluded from search engines and sitemap.');
  }

  if (seo.focusKeyphrase && seo.title) {
    const kp = seo.focusKeyphrase.toLowerCase();
    if (!seo.title.toLowerCase().includes(kp) && !(content.title || '').toLowerCase().includes(kp)) {
      push('WARNING', 'KEYPHRASE_NOT_IN_TITLE', 'seo.focusKeyphrase', 'Focus keyphrase does not appear in SEO title or article title.');
    }
  }

  // 8. Editorial Suggestions
  if (headingCount === 0 && blocks.length >= 3) {
    push('SUGGESTION', 'NO_HEADINGS', 'content.content', 'Add H2/H3 heading blocks to improve readability and SEO structure.');
  }
  if (!seo.keyphraseSynonyms || seo.keyphraseSynonyms.length === 0) {
    push('SUGGESTION', 'NO_SYNONYMS', 'seo.keyphraseSynonyms', 'Add keyphrase synonyms for richer semantic coverage.');
  }
  if (!seo.breadcrumbsTitle) {
    push('SUGGESTION', 'NO_BREADCRUMBS_TITLE', 'seo.breadcrumbsTitle', 'Set a concise breadcrumbsTitle for BreadcrumbList schema.');
  }
  if (totalWords < 300) {
    push('SUGGESTION', 'SHORT_CONTENT', 'content.content', `Article body has ~${totalWords} words; consider expanding for depth.`);
  }

  return summarize(issues);
}

function summarize(issues) {
  const errors = issues.filter((i) => i.severity === 'ERROR');
  const warnings = issues.filter((i) => i.severity === 'WARNING');
  const suggestions = issues.filter((i) => i.severity === 'SUGGESTION');
  return {
    canPublish: errors.length === 0,
    summary: {
      errors: errors.length,
      warnings: warnings.length,
      suggestions: suggestions.length
    },
    issues
  };
}
