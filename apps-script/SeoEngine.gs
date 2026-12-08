/**
 * Module B.3 — AI SEO Metadata Generator (Project-Tab Aware).
 * Strictly follows Universal Content Schema & SEO Specification without fabricating facts.
 */

function generateSeoForArticle_(projectSheet, articleId) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article ID "' + articleId + '" not found in ' + projectSheet.getName() + '.');
  if (!row['Title'] && !row['Structured Content Blocks (JSON)']) {
    throw new Error('Chưa có nội dung bài viết cho ' + articleId + '. Hãy chạy Generate / Rewrite Article trước.');
  }

  const settings = getSettings_();
  const userPrompt = [
    'Language: ' + settings.defaultLanguage,
    'Title: ' + row['Title'],
    'Slug: ' + row['Slug'],
    'Excerpt: ' + row['Excerpt'],
    'Category: ' + row['Category'],
    'Tags: ' + row['Tags'],
    'Content Blocks JSON:',
    String(row['Structured Content Blocks (JSON)'] || '').slice(0, 12000)
  ].join('\n');

  const aiSeo = callAiJson_(settings.seoPrompt, userPrompt);

  const featuredImage = String(row['Featured Image Path'] || '');
  const seoTitle = String(aiSeo.title || row['Title']).trim();
  const seoDesc = String(aiSeo.description || row['Excerpt']).trim();
  const ogTitle = String(aiSeo.openGraphTitle || seoTitle).trim();
  const ogDesc = String(aiSeo.openGraphDescription || seoDesc).trim();
  const socialAlt = String(aiSeo.socialImageAlt || row['Image Alt Text'] || row['Title']).trim();
  const synonyms = Array.isArray(aiSeo.keyphraseSynonyms) ? aiSeo.keyphraseSynonyms.join(', ') : '';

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
