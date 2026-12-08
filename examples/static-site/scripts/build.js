import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildJsonLd,
  buildRobotsTxt,
  buildSeoMetadata,
  buildSitemapXml,
  escapeHtml,
  mapArticleFields,
  renderContentBlocksToHtml,
  renderSeoHeadTags,
  resolveArticleForWebsite,
  validateArticle
} from '../../../packages/core/src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(SITE_ROOT, 'dist');

export function renderStaticPostHtml(rawArticle, config, templateHtml, { isPreview = false } = {}) {
  const article = resolveArticleForWebsite(rawArticle, config.siteId);
  const mapped = mapArticleFields(article, config.fieldMapping);
  const seoMeta = buildSeoMetadata(article, config, { isPreview });
  const jsonLd = buildJsonLd(article, config);
  const seoHeadTags = renderSeoHeadTags(seoMeta, jsonLd);
  const bodyHtml = renderContentBlocksToHtml(mapped.body_blocks || []);
  const previewBanner = isPreview
    ? '<div class="preview-banner">PREVIEW MODE (Draft — noindex, nofollow)</div>'
    : '';

  return templateHtml
    .replace('{{lang}}', escapeHtml(config.language || 'vi-VN'))
    .replace('{{seo_head_tags}}', seoHeadTags)
    .replace('{{preview_banner}}', previewBanner)
    .replace('{{section_name}}', escapeHtml(mapped.section_name || ''))
    .replace('{{headline}}', escapeHtml(mapped.headline || ''))
    .replace('{{summary}}', escapeHtml(mapped.summary || ''))
    .replace('{{reporter_name}}', escapeHtml(mapped.reporter_name || ''))
    .replace(/\{\{publish_time\}\}/g, escapeHtml(mapped.publish_time || ''))
    .replace('{{hero_src}}', escapeHtml(mapped.hero_src || ''))
    .replace('{{hero_alt}}', escapeHtml(mapped.hero_alt || ''))
    .replace('{{hero_caption}}', escapeHtml(mapped.hero_caption || ''))
    .replace('{{body_html}}', bodyHtml)
    .replace('{{source_name}}', escapeHtml(mapped.source_name || ''))
    .replace('{{source_url}}', escapeHtml(mapped.source_url || '#'));
}

export function buildStaticSite() {
  const config = JSON.parse(fs.readFileSync(path.join(SITE_ROOT, 'website.config.json'), 'utf8'));

  if (config.integration.renderMode === 'client') {
    console.warn(
      '[SEO WARNING] Static website is configured with renderMode="client". Pre-rendering static HTML at build-time is strongly recommended for SEO.'
    );
  }

  const templatePath = path.join(SITE_ROOT, config.postTemplate.templateFile || 'templates/post.html');
  const templateHtml = fs.readFileSync(templatePath, 'utf8');
  const sourceDir = path.resolve(SITE_ROOT, config.integration.contentSource);

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.copyFileSync(path.join(SITE_ROOT, 'public/styles.css'), path.join(DIST_DIR, 'styles.css'));

  const files = fs.readdirSync(sourceDir).filter((f) => f.endsWith('.json'));
  const publishedArticles = [];

  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(sourceDir, file), 'utf8'));
    const resolved = resolveArticleForWebsite(raw, config.siteId);
    const validation = validateArticle(resolved, { websiteConfig: config });

    if (!validation.canPublish) {
      console.error(`Skipping invalid article ${file}:`, validation.issues.filter((i) => i.severity === 'ERROR'));
      continue;
    }
    if (resolved.status !== 'published') {
      continue; // Never output drafts to static public dist
    }

    const html = renderStaticPostHtml(resolved, config, templateHtml, { isPreview: false });
    const outRel = (config.postTemplate.outputFilePattern || 'posts/{slug}/index.html')
      .replace('{slug}', resolved.content.slug);
    const outPath = path.join(DIST_DIR, outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
    publishedArticles.push(resolved);
  }

  // Generate sitemap.xml and robots.txt
  fs.writeFileSync(path.join(DIST_DIR, 'sitemap.xml'), buildSitemapXml(publishedArticles, config), 'utf8');
  fs.writeFileSync(path.join(DIST_DIR, 'robots.txt'), buildRobotsTxt(config), 'utf8');

  return { count: publishedArticles.length, distDir: DIST_DIR };
}

if (process.argv[1] === __filename) {
  const res = buildStaticSite();
  console.log(`Static site built: ${res.count} published page(s) in ${res.distDir}`);
}
