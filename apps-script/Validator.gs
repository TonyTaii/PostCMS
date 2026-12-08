/**
 * Module E — Validation Engine (Project-Tab Aware).
 * Classifies findings into ERROR (blocks publish), WARNING (confirm), SUGGESTION
 * and writes status/report directly into the active project tab row.
 */

function validateProjectArticle_(projectSheet, websiteId, articleId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const site = ss.getSheetByName(SHEETS.WEBSITES)
    ? findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId)
    : null;
  const article = buildUniversalJsonFromProjectSheet_(projectSheet, articleId, site);
  const issues = [];

  function add(severity, field, message) {
    issues.push({ severity: severity, field: field, message: message });
  }

  // 1. Required fields
  if (!article.id) add('ERROR', 'id', 'Missing Article ID.');
  if (!article.content.title || article.content.title.length < 5) add('ERROR', 'content.title', 'Title must be at least 5 characters.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.content.slug || '')) add('ERROR', 'content.slug', 'Invalid slug format (use lowercase letters, numbers, hyphens).');
  if (!article.content.excerpt || article.content.excerpt.length < 10) add('ERROR', 'content.excerpt', 'Excerpt must be at least 10 characters.');
  if (!Array.isArray(article.content.content) || article.content.content.length === 0) add('ERROR', 'content.content', 'Structured Content Blocks cannot be empty.');

  // 2. Content block safety & structure
  const unsafeRegex = /<\s*(script|iframe|style|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:/i;
  let headingCount = 0;
  (article.content.content || []).forEach(function (b, idx) {
    const p = 'content.content[' + idx + ']';
    if (b.text && unsafeRegex.test(b.text)) {
      add('ERROR', p, 'Unsafe HTML/JS detected in content block.');
    }
    if (b.type === 'heading') {
      headingCount++;
      if (b.level === 1) add('ERROR', p + '.level', 'Use H2–H6 in content blocks; H1 is reserved for title.');
    }
    if (b.type === 'image') {
      if (!b.src || !(/^\/|^https:\/\//i.test(b.src))) add('ERROR', p + '.src', 'Image block path must start with / or https://.');
      if (!b.alt) add('ERROR', p + '.alt', 'Image block missing alt text.');
    }
  });

  // 3. Featured Media & Rights
  const fi = article.media.featuredImage;
  if (!fi || !fi.src) {
    add('ERROR', 'media.featuredImage.src', 'Featured Image Path (hoặc Image Filename) là bắt buộc.');
  } else {
    if (!(/^\/|^https:\/\//i.test(fi.src))) add('ERROR', 'media.featuredImage.src', 'Featured image path must start with / or https://.');
    if (!fi.alt) add('ERROR', 'media.featuredImage.alt', 'Featured image alt text is required.');
    if (fi.license && String(fi.license).toUpperCase().indexOf('UNVERIFIED') !== -1) {
      add('ERROR', 'media.featuredImage.license', 'Quyền sử dụng ảnh đang UNVERIFIED. Hãy xác minh bản quyền/nguồn ảnh trước khi Publish.');
    }
    if (fi.mimeType && fi.mimeType !== 'image/webp' && fi.mimeType !== 'image/avif') {
      add('WARNING', 'media.featuredImage.mimeType', 'Khuyến nghị dùng định dạng image/webp để tối ưu tốc độ tải trang.');
    }
  }

  // 4. Source attribution
  if (article.content.source && article.content.source.type !== 'original') {
    if (!article.content.source.name || !article.content.source.url) {
      add('ERROR', 'content.source', 'Cần giữ nguyên Source Attribution (tên nguồn & URL).');
    }
  }

  // 5. SEO Metadata
  if (!article.seo.title) add('ERROR', 'seo.title', 'SEO title is required.');
  else if (article.seo.title.length < 30 || article.seo.title.length > 65) {
    add('WARNING', 'seo.title', 'SEO title length is ' + article.seo.title.length + ' chars (recommended 30–65).');
  }
  if (!article.seo.description) add('ERROR', 'seo.description', 'Meta description is required.');
  else if (article.seo.description.length < 70 || article.seo.description.length > 160) {
    add('WARNING', 'seo.description', 'Meta description length is ' + article.seo.description.length + ' chars (recommended 70–160).');
  }
  if (article.seo.canonical && !/^https:\/\//i.test(article.seo.canonical)) {
    add('ERROR', 'seo.canonical', 'Canonical must be an absolute https:// URL (or left blank for self-canonical).');
  }
  if (article.seo.robots && article.seo.robots.index === false) {
    add('WARNING', 'seo.robots.index', 'Article is set to noindex.');
  }
  if (!article.seo.focusKeyphrase) {
    add('WARNING', 'seo.focusKeyphrase', 'Focus keyphrase is empty.');
  }

  // 6. Website Storage Configuration (GitHub or Bunny Storage)
  if (!site) {
    add('ERROR', 'websites.' + websiteId, 'Website "' + websiteId + '" chưa có trong sheet WEBSITES.');
  } else {
    const storageType = String(site['Storage Type'] || 'github').toLowerCase();
    if (storageType === 'bunny') {
      if (!site['Bunny Storage Zone'] || !site['JSON Destination']) {
        add('ERROR', 'websites.' + websiteId, 'Website Bunny thiếu "Bunny Storage Zone" hoặc "JSON Destination".');
      }
    } else {
      if (!site['GitHub Repository'] || !site['Branch'] || !site['JSON Destination']) {
        add('ERROR', 'websites.' + websiteId, 'Website GitHub thiếu "GitHub Repository", "Branch", hoặc "JSON Destination".');
      }
    }
  }

  // 7. Suggestions
  if (headingCount === 0) add('SUGGESTION', 'content.content', 'Nên thêm heading H2/H3 để bài viết dễ đọc và chuẩn SEO.');
  if (!article.seo.keyphraseSynonyms || article.seo.keyphraseSynonyms.length === 0) {
    add('SUGGESTION', 'seo.keyphraseSynonyms', 'Nên bổ sung từ khóa đồng nghĩa (Keyphrase Synonyms).');
  }

  const errors = issues.filter(function (i) { return i.severity === 'ERROR'; });
  const warnings = issues.filter(function (i) { return i.severity === 'WARNING'; });
  const suggestions = issues.filter(function (i) { return i.severity === 'SUGGESTION'; });
  const status = errors.length > 0 ? 'ERROR' : (warnings.length > 0 ? 'WARNING' : 'PASS');

  const reportText = issues.map(function (i) {
    return '[' + i.severity + '] ' + i.field + ': ' + i.message;
  }).join('\n');

  upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
    'Validation Status': status,
    'Validation Report': reportText || 'All checks passed.'
  });

  return {
    canPublish: errors.length === 0,
    status: status,
    summary: { errors: errors.length, warnings: warnings.length, suggestions: suggestions.length },
    issues: issues
  };
}
