import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildUniversalArticle,
  isSsrfSafeExternalUrl,
  validateArticle,
  validateArticleSchema,
  validateWebsiteConfig
} from '../packages/core/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleArticle = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/sample-article.json'), 'utf8')
);
const staticConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../examples/static-site/website.config.json'), 'utf8')
);
const nextConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../examples/nextjs-site/website.config.json'), 'utf8')
);

test('Sample article passes official CONTENT_SCHEMA.json and full validation', () => {
  const schemaRes = validateArticleSchema(sampleArticle);
  assert.equal(schemaRes.valid, true, JSON.stringify(schemaRes.errors));

  const valRes = validateArticle(sampleArticle, { websiteConfig: nextConfig });
  assert.equal(valRes.canPublish, true, JSON.stringify(valRes.issues));
  assert.equal(valRes.summary.errors, 0);
});

test('Both website.config.json profiles pass website.config.schema.json', () => {
  assert.equal(validateWebsiteConfig(staticConfig).valid, true);
  assert.equal(validateWebsiteConfig(nextConfig).valid, true);
});

test('Validator blocks unsafe XSS/HTML, H1 in blocks, and unverified external image rights', () => {
  const bad = structuredClone(sampleArticle);
  bad.content.content.push({ type: 'paragraph', text: 'Hello <script>alert(1)</script>' });
  bad.content.content.push({ type: 'heading', level: 1, text: 'Forbidden H1' });
  bad.media.featuredImage.originalUrl = 'https://thirdparty.example/photo.jpg';
  delete bad.media.featuredImage.license;
  delete bad.media.featuredImage.credit;

  const res = validateArticle(bad);
  assert.equal(res.canPublish, false);
  const codes = res.issues.map((i) => i.code);
  assert.ok(codes.includes('UNSAFE_BLOCK_CONTENT'));
  assert.ok(codes.includes('UNVERIFIED_IMAGE_RIGHTS'));
});

test('Validator emits WARNING for static client-side fetch renderMode and cross-domain canonical', () => {
  const clientStaticConfig = structuredClone(staticConfig);
  clientStaticConfig.integration.renderMode = 'client';

  const crossDomainArticle = structuredClone(sampleArticle);
  crossDomainArticle.seo.canonical = 'https://other-domain.example.com/post';

  const res = validateArticle(crossDomainArticle, { websiteConfig: clientStaticConfig });
  assert.equal(res.canPublish, true);
  const codes = res.issues.map((i) => i.code);
  assert.ok(codes.includes('STATIC_CLIENT_RENDER_SEO_RISK'));
  assert.ok(codes.includes('CROSS_DOMAIN_CANONICAL'));
});

test('SSRF guard blocks private/internal/metadata hosts and allows public HTTPS URLs', () => {
  assert.equal(isSsrfSafeExternalUrl('https://vnexpress.net/bai-viet-1'), true);
  assert.equal(isSsrfSafeExternalUrl('http://localhost:3000/admin'), false);
  assert.equal(isSsrfSafeExternalUrl('http://127.0.0.1/secret'), false);
  assert.equal(isSsrfSafeExternalUrl('http://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSsrfSafeExternalUrl('http://192.168.1.1/'), false);
  assert.equal(isSsrfSafeExternalUrl('javascript:alert(1)'), false);
});

test('buildUniversalArticle produces schema-valid Universal Content JSON', () => {
  const generated = buildUniversalArticle({
    id: 'art-20261207-9999',
    status: 'draft',
    title: 'Bài viết thử nghiệm từ Google Sheets CMS',
    excerpt: 'Tóm tắt ngắn gọn cho bài viết thử nghiệm kiểm chứng schema chuẩn.',
    blocks: [
      { type: 'paragraph', text: 'Nội dung đoạn mở đầu thuần dữ liệu không chứa HTML giao diện.' }
    ],
    categoryName: 'Công nghệ',
    tags: 'CMS, SEO',
    authorName: 'Biên tập viên',
    source: { name: 'Test Lab', url: 'https://example.org/source', type: 'article' },
    featuredImage: {
      src: '/images/posts/art-20261207-9999/hero.webp',
      alt: 'Ảnh minh họa thử nghiệm',
      mimeType: 'image/webp',
      license: 'CC-BY-4.0'
    },
    seo: {
      title: 'Bài viết thử nghiệm chuẩn SEO từ Google Sheets CMS',
      description: 'Mô tả SEO chuẩn hóa giúp kiểm thử bộ tạo Universal Content JSON v1.0.0 cho hệ thống đa website.',
      focusKeyphrase: 'Google Sheets CMS'
    }
  });

  const schemaRes = validateArticleSchema(generated);
  assert.equal(schemaRes.valid, true, JSON.stringify(schemaRes.errors));
});
