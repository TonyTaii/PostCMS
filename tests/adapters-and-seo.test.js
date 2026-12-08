import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPreviewToken,
  resolveArticleForWebsite,
  verifyPreviewToken
} from '../packages/core/src/index.js';
import { buildStaticSite } from '../examples/static-site/scripts/build.js';
import {
  adaptArticleForTemplate,
  getArticleBySlug,
  loadWebsiteConfig
} from '../examples/nextjs-site/lib/cms-adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleArticle = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/sample-article.json'), 'utf8')
);

test('Multi-website distribution overrides do not mutate original article or leak across sites', () => {
  const originalTitle = sampleArticle.content.title;
  const forStatic = resolveArticleForWebsite(sampleArticle, 'daily-brief-static');
  const forNext = resolveArticleForWebsite(sampleArticle, 'tech-pulse-next');

  assert.equal(sampleArticle.content.title, originalTitle);
  assert.notEqual(forStatic.content.title, originalTitle);
  assert.equal(forNext.content.title, originalTitle);
});

test('Static Website Adapter builds real pre-rendered HTML, SEO metadata, JSON-LD, sitemap & robots', () => {
  const buildRes = buildStaticSite();
  assert.equal(buildRes.count, 1);

  const htmlPath = path.join(
    buildRes.distDir,
    'tin-tuc',
    sampleArticle.content.slug,
    'index.html'
  );
  assert.equal(fs.existsSync(htmlPath), true, 'Expected static HTML file to be generated');

  const html = fs.readFileSync(htmlPath, 'utf8');
  // Overridden SEO title for daily-brief-static
  assert.ok(html.includes('<title>Phân phối bài viết chuẩn SEO cho nhiều website tĩnh</title>'));
  // Self-referencing canonical specific to dailybrief.example.com
  assert.ok(
    html.includes(
      `<link rel="canonical" href="https://dailybrief.example.com/tin-tuc/${sampleArticle.content.slug}" />`
    )
  );
  // Open Graph & Twitter Card
  assert.ok(html.includes('property="og:site_name" content="Daily Brief Static"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  // Valid Schema.org JSON-LD with site's own Organization
  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'Expected JSON-LD script in static HTML');
  const jsonLd = JSON.parse(ldMatch[1]);
  assert.equal(jsonLd['@context'], 'https://schema.org');
  const types = jsonLd['@graph'].map((n) => n['@type']);
  assert.ok(types.includes('Organization'));
  assert.ok(types.includes('WebSite'));
  assert.ok(types.includes('WebPage'));
  assert.ok(types.includes('BreadcrumbList'));
  assert.ok(types.includes('NewsArticle'));
  const org = jsonLd['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org.name, 'Daily Brief Newsroom');

  // Sitemap & robots.txt
  const sitemap = fs.readFileSync(path.join(buildRes.distDir, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes(`https://dailybrief.example.com/tin-tuc/${sampleArticle.content.slug}`));
  const robots = fs.readFileSync(path.join(buildRes.distDir, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Disallow: /preview'));
  assert.ok(robots.includes('Sitemap: https://dailybrief.example.com/sitemap.xml'));
});

test('Next.js Website Adapter reads the SAME JSON with independent canonical, Organization, and fieldMapping', () => {
  const adapted = getArticleBySlug(sampleArticle.content.slug);
  assert.ok(adapted);

  // Independent field mapping names for TechPulse Next
  assert.equal(adapted.fields.postTitle, sampleArticle.content.title);
  assert.equal(adapted.fields.categoryLabel, 'Công nghệ');
  assert.equal(adapted.fields.authorName, 'Minh Khôi');

  // Independent self-referencing canonical for techpulse.example.com (NOT dailybrief.example.com)
  assert.equal(
    adapted.nextMetadata.alternates.canonical,
    `https://techpulse.example.com/bai-viet/${sampleArticle.content.slug}`
  );
  assert.equal(adapted.nextMetadata.openGraph.siteName, 'TechPulse Next');

  const org = adapted.jsonLd['@graph'].find((n) => n['@type'] === 'Organization');
  assert.equal(org.name, 'TechPulse Media');

  // Preview mode enforces noindex, nofollow
  const preview = adaptArticleForTemplate(sampleArticle, loadWebsiteConfig(), { isPreview: true });
  assert.equal(preview.nextMetadata.robots.index, false);
  assert.equal(preview.nextMetadata.robots.follow, false);
});

test('Preview HMAC-SHA256 token validates authentic tokens and rejects tampered or expired ones', () => {
  const secret = 'super-secret-preview-key-2026';
  const token = createPreviewToken({ articleId: 'art-1', siteId: 'tech-pulse-next' }, secret, 600);

  const ok = verifyPreviewToken(token, secret);
  assert.equal(ok.valid, true);
  assert.equal(ok.payload.articleId, 'art-1');

  const tampered = verifyPreviewToken(token + 'x', secret);
  assert.equal(tampered.valid, false);

  const expired = createPreviewToken({ articleId: 'art-1', siteId: 'tech-pulse-next' }, secret, -5);
  assert.equal(verifyPreviewToken(expired, secret).valid, false);
});
