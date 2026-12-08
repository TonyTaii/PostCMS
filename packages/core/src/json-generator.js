import { slugify } from './sanitizer.js';

export const SCHEMA_VERSION = '1.0.0';

/**
 * Builds a schema-compliant Universal Content JSON object from CMS records.
 */
export function buildUniversalArticle(input) {
  const now = new Date().toISOString();
  const title = (input.title || '').trim();
  const slug = input.slug ? slugify(input.slug) : slugify(title);
  const blocks = Array.isArray(input.blocks) ? input.blocks : [];

  const categoryName = input.category?.name || input.categoryName || 'Tin tức';
  const category = {
    name: categoryName,
    slug: input.category?.slug || slugify(categoryName)
  };
  if (input.category?.id) category.id = input.category.id;

  const rawTags = Array.isArray(input.tags)
    ? input.tags
    : String(input.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

  const tags = rawTags.map((tag) =>
    typeof tag === 'string'
      ? { name: tag, slug: slugify(tag) }
      : { name: tag.name, slug: tag.slug || slugify(tag.name) }
  );

  const featuredImage = normalizeMediaItem(input.featuredImage);
  const thumbnail = input.thumbnail ? normalizeMediaItem(input.thumbnail) : undefined;
  const gallery = Array.isArray(input.gallery)
    ? input.gallery.map(normalizeMediaItem).filter(Boolean)
    : [];

  const seoTitle = (input.seo?.title || title).trim();
  const seoDesc = (input.seo?.description || input.excerpt || '').trim();
  const ogImage = input.seo?.openGraph?.image || featuredImage?.src || '';
  const ogImageAlt = input.seo?.openGraph?.imageAlt || featuredImage?.alt || title;

  const wordCount = countBlockWords(blocks);
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 220));

  const article = {
    schemaVersion: SCHEMA_VERSION,
    id: input.id,
    status: input.status || 'draft',
    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,
    content: {
      title,
      slug,
      excerpt: (input.excerpt || '').trim(),
      content: blocks,
      category,
      tags,
      author: {
        name: input.author?.name || input.authorName || 'Ban Biên Tập',
        ...(input.author?.slug ? { slug: input.author.slug } : {}),
        ...(input.author?.url ? { url: input.author.url } : {})
      },
      source: {
        name: input.source?.name || 'Original',
        url: input.source?.url || 'https://example.com',
        type: input.source?.type || 'article',
        ...(input.source?.author ? { author: input.source.author } : {}),
        ...(input.source?.publishedAt ? { publishedAt: input.source.publishedAt } : {}),
        ...(input.source?.license ? { license: input.source.license } : {}),
        ...(input.source?.attribution ? { attribution: input.source.attribution } : {})
      }
    },
    media: {
      featuredImage,
      ...(thumbnail ? { thumbnail } : {}),
      ...(gallery.length > 0 ? { gallery } : {})
    },
    seo: {
      title: seoTitle,
      description: seoDesc,
      focusKeyphrase: (input.seo?.focusKeyphrase || '').trim(),
      keyphraseSynonyms: Array.isArray(input.seo?.keyphraseSynonyms)
        ? input.seo.keyphraseSynonyms
        : [],
      canonical: input.seo?.canonical || null,
      breadcrumbsTitle: (input.seo?.breadcrumbsTitle || title).trim(),
      robots: {
        index: input.seo?.robots?.index !== false,
        follow: input.seo?.robots?.follow !== false,
        ...(input.seo?.robots?.noarchive ? { noarchive: true } : {}),
        ...(input.seo?.robots?.nosnippet ? { nosnippet: true } : {}),
        ...(typeof input.seo?.robots?.maxSnippet === 'number'
          ? { maxSnippet: input.seo.robots.maxSnippet }
          : {}),
        maxImagePreview: input.seo?.robots?.maxImagePreview || 'large',
        ...(typeof input.seo?.robots?.maxVideoPreview === 'number'
          ? { maxVideoPreview: input.seo.robots.maxVideoPreview }
          : {})
      },
      openGraph: {
        type: input.seo?.openGraph?.type || 'article',
        title: input.seo?.openGraph?.title || seoTitle,
        description: input.seo?.openGraph?.description || seoDesc,
        image: ogImage,
        imageAlt: ogImageAlt,
        locale: input.seo?.openGraph?.locale || input.language || 'vi_VN',
        url: input.seo?.openGraph?.url || null,
        siteName: input.seo?.openGraph?.siteName || null
      },
      twitter: {
        card: input.seo?.twitter?.card || 'summary_large_image',
        title: input.seo?.twitter?.title || seoTitle,
        description: input.seo?.twitter?.description || seoDesc,
        image: input.seo?.twitter?.image || ogImage,
        imageAlt: input.seo?.twitter?.imageAlt || ogImageAlt
      },
      schema: {
        pageType: input.seo?.schema?.pageType || 'WebPage',
        articleType: input.seo?.schema?.articleType || 'NewsArticle'
      }
    },
    publication: {
      publishedAt: input.publishedAt || null,
      modifiedAt: input.modifiedAt || now,
      language: input.language || 'vi-VN',
      readingTimeMinutes
    }
  };

  if (input.distribution) {
    article.distribution = input.distribution;
  }

  return article;
}

/**
 * Applies website-specific overrides from distribution.overrides[siteId]
 * WITHOUT mutating the original Universal Content JSON.
 */
export function resolveArticleForWebsite(article, siteId) {
  const clone = structuredClone(article);
  const override = clone.distribution?.overrides?.[siteId];
  if (!override) return clone;

  if (override.title) clone.content.title = override.title;
  if (override.slug) clone.content.slug = override.slug;
  if (override.excerpt) clone.content.excerpt = override.excerpt;
  if (Array.isArray(override.content) && override.content.length > 0) {
    clone.content.content = override.content;
  }
  if (override.category) clone.content.category = override.category;
  if (Array.isArray(override.tags)) clone.content.tags = override.tags;
  if (override.thumbnail) clone.media.thumbnail = override.thumbnail;

  if (override.seo) {
    if (override.seo.title) {
      clone.seo.title = override.seo.title;
      clone.seo.openGraph.title = override.seo.title;
      clone.seo.twitter.title = override.seo.title;
    }
    if (override.seo.description) {
      clone.seo.description = override.seo.description;
      clone.seo.openGraph.description = override.seo.description;
      clone.seo.twitter.description = override.seo.description;
    }
    if (override.seo.canonical !== undefined) {
      clone.seo.canonical = override.seo.canonical;
    }
    if (override.seo.robots) {
      clone.seo.robots = { ...clone.seo.robots, ...override.seo.robots };
    }
  }

  if (override.publishedAt !== undefined) {
    clone.publication.publishedAt = override.publishedAt;
  }

  return clone;
}

function normalizeMediaItem(item) {
  if (!item || !item.src) return undefined;
  const out = {
    src: item.src,
    alt: item.alt || '',
    mimeType: item.mimeType || 'image/webp'
  };
  if (item.caption) out.caption = item.caption;
  if (item.credit) out.credit = item.credit;
  if (item.width) out.width = Number(item.width);
  if (item.height) out.height = Number(item.height);
  if (item.license) out.license = item.license;
  if (item.originalUrl) out.originalUrl = item.originalUrl;
  return out;
}

function countBlockWords(blocks) {
  let words = 0;
  for (const b of blocks) {
    if (typeof b?.text === 'string') {
      words += b.text.trim().split(/\s+/).filter(Boolean).length;
    }
    if (Array.isArray(b?.items)) {
      for (const item of b.items) {
        if (typeof item === 'string') {
          words += item.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }
  }
  return words;
}
