/**
 * Module F — Built-in In-Sheet Article Review (Clean Text + Basic CSS + Ordered Images).
 * Opens directly inside Google Sheets as a modal dialog so editors can inspect
 * layout, text flow, ordered images, and SEO snippet without needing a live website.
 */

function getArticleReviewPayload_(projectSheet, websiteId, articleId) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) {
    throw new Error('Không tìm thấy bài viết "' + articleId + '" trong tab ' + projectSheet.getName() + '.');
  }

  const blocks = safeJsonParse_(row['Structured Content Blocks (JSON)'], []);
  const candidateImages = safeJsonParse_(row['Candidate / Gallery Images (JSON)'], []);
  const sourceObj = safeJsonParse_(row['Source Attribution (JSON)'], {
    name: row['Source Name'] || '',
    url: row['Source URL'] || ''
  });

  // For in-sheet review, prefer an absolute https:// URL so the image renders immediately in the modal
  const rawFeatured = String(row['Featured Image Path'] || '').trim();
  const originalUrl = String(row['Original Image URL'] || '').trim();
  const displayFeaturedUrl = /^https?:\/\//i.test(rawFeatured)
    ? rawFeatured
    : (/^https?:\/\//i.test(originalUrl) ? originalUrl : '');

  return {
    websiteId: websiteId,
    articleId: articleId,
    status: String(row['Editorial Status'] || 'draft'),
    rewriteMode: String(row['Rewrite Mode'] || ''),
    rewriteTone: String(row['Rewrite Tone / Style'] || ''),
    title: String(row['Title'] || '(Chưa có tiêu đề)'),
    slug: String(row['Slug'] || ''),
    excerpt: String(row['Excerpt'] || ''),
    category: String(row['Category'] || ''),
    tags: String(row['Tags'] || ''),
    author: String(row['Author'] || 'Ban Biên Tập'),
    modifiedDate: String(row['Modified Date'] || ''),
    seoTitle: String(row['SEO Title'] || ''),
    seoDescription: String(row['Meta Description'] || ''),
    focusKeyphrase: String(row['Focus Keyphrase'] || ''),
    featuredImage: {
      displayUrl: displayFeaturedUrl,
      path: rawFeatured,
      alt: String(row['Image Alt Text'] || ''),
      caption: String(row['Image Caption'] || ''),
      credit: String(row['Image Credit'] || ''),
      license: String(row['Image License / Rights'] || '')
    },
    blocks: Array.isArray(blocks) ? blocks : [],
    candidateImages: Array.isArray(candidateImages) ? candidateImages : [],
    source: sourceObj
  };
}

function openArticleReviewModal_(projectSheet, websiteId, articleId) {
  const payload = getArticleReviewPayload_(projectSheet, websiteId, articleId);
  const template = HtmlService.createTemplateFromFile('ReviewModal');
  template.payloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const html = template.evaluate()
    .setWidth(860)
    .setHeight(680);
  SpreadsheetApp.getUi().showModalDialog(html, '👁️ Review bài viết: ' + articleId);
}
