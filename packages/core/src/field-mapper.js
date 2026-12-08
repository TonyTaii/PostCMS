/**
 * Dynamic Field Mapping Engine.
 * Maps Universal Content JSON paths into any website template's own field names.
 */

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_FIELD_MAPPING = {
  post_title: 'content.title',
  post_slug: 'content.slug',
  post_excerpt: 'content.excerpt',
  post_content: 'content.content',
  post_thumbnail: 'media.thumbnail.src|media.featuredImage.src',
  post_thumbnail_alt: 'media.thumbnail.alt|media.featuredImage.alt',
  post_category: 'content.category.name',
  post_author: 'content.author.name',
  post_date: 'publication.publishedAt',
  seo_title: 'seo.title',
  seo_description: 'seo.description',
  seo_canonical: 'seo.canonical',
  og_image: 'seo.openGraph.image'
};

export function getByPath(obj, pathExpr) {
  if (!obj || typeof pathExpr !== 'string' || !pathExpr.trim()) return undefined;

  const candidates = pathExpr.split('|').map((p) => p.trim()).filter(Boolean);
  for (const candidate of candidates) {
    const parts = candidate.split('.');
    let current = obj;
    let found = true;
    for (const part of parts) {
      if (FORBIDDEN_KEYS.has(part)) {
        found = false;
        break;
      }
      if (current === null || current === undefined || typeof current !== 'object') {
        found = false;
        break;
      }
      current = current[part];
    }
    if (found && current !== undefined && current !== null && current !== '') {
      return current;
    }
  }
  return undefined;
}

export function mapArticleFields(article, fieldMapping = DEFAULT_FIELD_MAPPING) {
  const mapped = {};
  for (const [templateField, cmsPath] of Object.entries(fieldMapping || {})) {
    if (FORBIDDEN_KEYS.has(templateField)) continue;
    mapped[templateField] = getByPath(article, cmsPath);
  }
  return mapped;
}
