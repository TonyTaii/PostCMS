import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildArticleUrl,
  buildJsonLd,
  buildSeoMetadata,
  mapArticleFields,
  resolveArticleForWebsite,
  verifyPreviewToken
} from '../../../packages/core/src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

export function loadWebsiteConfig() {
  return JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'website.config.json'), 'utf8'));
}

export function getAllPublishedArticles() {
  const config = loadWebsiteConfig();
  const dir = path.resolve(SITE_ROOT, config.integration.contentSource);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .map((raw) => resolveArticleForWebsite(raw, config.siteId))
    .filter((a) => a.status === 'published');
}

export function getArticleBySlug(slug) {
  const config = loadWebsiteConfig();
  const article = getAllPublishedArticles().find((a) => a.content.slug === slug);
  if (!article) return null;
  return adaptArticleForTemplate(article, config, { isPreview: false });
}

export function adaptArticleForTemplate(article, config = loadWebsiteConfig(), { isPreview = false } = {}) {
  const resolved = resolveArticleForWebsite(article, config.siteId);
  const fields = mapArticleFields(resolved, config.fieldMapping);
  const seo = buildSeoMetadata(resolved, config, { isPreview });
  const jsonLd = buildJsonLd(resolved, config);

  // Convert framework-agnostic SEO metadata into Next.js Metadata API object
  const nextMetadata = {
    title: seo.title,
    description: seo.description,
    alternates: { canonical: seo.canonical },
    robots: isPreview
      ? { index: false, follow: false, nocache: true }
      : {
          index: resolved.seo?.robots?.index !== false,
          follow: resolved.seo?.robots?.follow !== false
        },
    openGraph: {
      type: seo.openGraph.type,
      title: seo.openGraph.title,
      description: seo.openGraph.description,
      url: seo.openGraph.url,
      siteName: seo.openGraph.siteName,
      locale: seo.openGraph.locale,
      images: [{ url: seo.openGraph.image, alt: seo.openGraph.imageAlt }]
    },
    twitter: {
      card: seo.twitter.card,
      title: seo.twitter.title,
      description: seo.twitter.description,
      images: [seo.twitter.image]
    }
  };

  return {
    article: resolved,
    fields,
    seo,
    nextMetadata,
    jsonLd,
    url: buildArticleUrl(resolved, config)
  };
}

export function verifyNextPreviewRequest(token, secret) {
  return verifyPreviewToken(token, secret);
}
