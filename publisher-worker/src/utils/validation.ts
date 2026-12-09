import { PublisherError } from './errors.js';
import type { PublishArticleRequest, UniversalContentJson } from '../types.js';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNSAFE_HTML_RE = /<\s*(script|iframe|object|embed|style)\b|\bon[a-z]+\s*=|javascript\s*:/i;

export function validatePublishRequest(payload: unknown): PublishArticleRequest {
  if (!payload || typeof payload !== 'object') {
    throw new PublisherError('VALIDATION_ERROR', 'Request body must be a JSON object', 400, false);
  }
  const req = payload as Partial<PublishArticleRequest>;

  if (req.api_version !== '1.0') {
    throw new PublisherError('VALIDATION_ERROR', 'api_version must be "1.0"', 400, false);
  }
  if (!req.batch_id || typeof req.batch_id !== 'string') {
    throw new PublisherError('VALIDATION_ERROR', 'batch_id is required', 400, false);
  }
  if (!req.job_id || typeof req.job_id !== 'string') {
    throw new PublisherError('VALIDATION_ERROR', 'job_id is required', 400, false);
  }
  if (req.action !== 'publish' && req.action !== 'update' && req.action !== 'delete') {
    throw new PublisherError('VALIDATION_ERROR', 'action must be publish, update, or delete', 400, false);
  }
  if (!req.website || !req.website.website_id) {
    throw new PublisherError('VALIDATION_ERROR', 'website.website_id is required', 400, false);
  }
  if (!req.article || !req.article.article_id || !req.article.slug) {
    throw new PublisherError('VALIDATION_ERROR', 'article.article_id and article.slug are required', 400, false);
  }
  if (!SLUG_RE.test(req.article.slug)) {
    throw new PublisherError('VALIDATION_ERROR', `Invalid slug format: "${req.article.slug}"`, 400, false);
  }
  if (req.action !== 'delete') {
    validateUniversalContentJson(req.article.content_json);
  }

  return req as PublishArticleRequest;
}

export function validateUniversalContentJson(article: unknown): UniversalContentJson {
  if (!article || typeof article !== 'object') {
    throw new PublisherError('VALIDATION_ERROR', 'article.content_json must be an object', 400, false);
  }
  const a = article as Partial<UniversalContentJson>;
  if (!a.schemaVersion || !/^\d+\.\d+\.\d+$/.test(a.schemaVersion)) {
    throw new PublisherError('VALIDATION_ERROR', 'Invalid or missing schemaVersion', 400, false);
  }
  if (!a.id || typeof a.id !== 'string') {
    throw new PublisherError('VALIDATION_ERROR', 'Universal JSON missing id', 400, false);
  }
  if (!a.content || !a.content.title || !a.content.slug || !Array.isArray(a.content.content) || a.content.content.length === 0) {
    throw new PublisherError('VALIDATION_ERROR', 'Universal JSON missing required content fields or blocks', 400, false);
  }
  if (!SLUG_RE.test(a.content.slug)) {
    throw new PublisherError('VALIDATION_ERROR', `Invalid content.slug: "${a.content.slug}"`, 400, false);
  }
  if (UNSAFE_HTML_RE.test(a.content.title) || UNSAFE_HTML_RE.test(a.content.excerpt || '')) {
    throw new PublisherError('VALIDATION_ERROR', 'Unsafe HTML/JS detected in title or excerpt', 400, false);
  }
  for (let i = 0; i < a.content.content.length; i++) {
    const block = a.content.content[i];
    if ('text' in block && typeof block.text === 'string' && UNSAFE_HTML_RE.test(block.text)) {
      throw new PublisherError('VALIDATION_ERROR', `Unsafe HTML/JS detected in content.content[${i}]`, 400, false);
    }
  }
  if (!a.seo || !a.seo.title || !a.seo.description) {
    throw new PublisherError('VALIDATION_ERROR', 'Universal JSON missing required seo.title or seo.description', 400, false);
  }
  return a as UniversalContentJson;
}

export function escapeHtml(value: string | undefined | null): string {
  if (!value) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
