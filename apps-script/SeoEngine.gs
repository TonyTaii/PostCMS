/**
 * Module B.3 — AI SEO Metadata Generator (Project-Tab Aware).
 * Strictly follows Universal Content Schema & SEO Specification without fabricating facts.
 * Sends a compact plain-text digest (instead of raw 12KB JSON) for faster, more reliable AI calls.
 */

function generateSeoForArticle_(projectSheet, articleId) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article ID "' + articleId + '" not found in ' + projectSheet.getName() + '.');
  if (!row['Title'] && !row['Structured Content Blocks (JSON)']) {
    throw new Error('Chưa có nội dung bài viết cho ' + articleId + '. Hãy chạy Generate / Rewrite Article trước.');
  }

  const settings = getSettings_();
  const blocks = safeJsonParse_(row['Structured Content Blocks (JSON)'], []);
  const plainDigest = blocks
    .map(function (b) {
      if (!b) return '';
      if (b.text) return b.text;
      if (Array.isArray(b.items)) return b.items.join('; ');
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);

  const userPrompt = [
    'Language: ' + settings.defaultLanguage,
    'Title: ' + (row['Title'] || ''),
    'Slug: ' + (row['Slug'] || ''),
    'Excerpt: ' + (row['Excerpt'] || ''),
    'Category: ' + (row['Category'] || ''),
    'Tags: ' + (row['Tags'] || ''),
    'Article Summary:',
    plainDigest
  ].join('\n');

  let aiSeo;
  try {
    aiSeo = callAiJson_(settings.seoPrompt, userPrompt);
  } catch (err) {
    if (String(err.message || '').indexOf('503') !== -1 || String(err.message || '').indexOf('UNAVAILABLE') !== -1) {
      throw new Error(
        'Model AI đang quá tải tạm thời (HTTP 503 - high demand). Hãy đợi 10-15 giây rồi bấm "Generate SEO" lại, hoặc chọn model khác trong AI NEWSROOM -> Settings.'
      );
    }
    throw err;
  }

  const featuredImage = String(row['Featured Image Path'] || row['Original Image URL'] || '');
  const seoTitle = String(aiSeo.title || row['Title']).trim();
  const seoDesc = String(aiSeo.description || row['Excerpt']).trim();
  const ogTitle = String(aiSeo.openGraphTitle || seoTitle).trim();
  const ogDesc = String(aiSeo.openGraphDescription || seoDesc).trim();
  const socialAlt = String(aiSeo.socialImageAlt || row['Image Alt Text'] || row['Title']).trim();
  const synonyms = Array.isArray(aiSeo.keyphraseSynonyms)
    ? aiSeo.keyphraseSynonyms.join(', ')
    : String(aiSeo.keyphraseSynonyms || '');

  const robotsJson = JSON.stringify({
    index: true,
    follow: true,
    maxImagePreview: 'large'
  });

  const ogJson = JSON.stringify({
    type: 'article',
    title: ogTitle,
    description: ogDesc,
    image: featuredImage,
    imageAlt: socialAlt,
    locale: settings.defaultLanguage.replace('-', '_')
  });

  const twitterJson = JSON.stringify({
    card: 'summary_large_image',
    title: ogTitle,
    description: ogDesc,
    image: featuredImage,
    imageAlt: socialAlt
  });

  const updates = {
    'SEO Title': seoTitle,
    'Meta Description': seoDesc,
    'Focus Keyphrase': String(aiSeo.focusKeyphrase || '').trim(),
    'Keyphrase Synonyms': synonyms,
    'Canonical': row['Canonical'] || '',
    'Robots Directives (JSON)': robotsJson,
    'Open Graph (JSON)': ogJson,
    'Twitter Card (JSON)': twitterJson,
    'Schema Type': aiSeo.articleType || 'NewsArticle',
    'Breadcrumb Title': String(aiSeo.breadcrumbsTitle || row['Title']).trim()
  };

  if (aiSeo.slug && !row['Slug']) {
    updates['Slug'] = slugify_(aiSeo.slug);
  }

  upsertRowByColumn_(projectSheet, 'Article ID', articleId, updates);
  return { title: seoTitle, focusKeyphrase: aiSeo.focusKeyphrase || '' };
}
