/**
 * Server-side RPC endpoints called by SidebarEditor.html and SidebarSettings.html.
 */

function getSettingsForSidebar() {
  return getSettings_();
}

function getSelectedArticleForSidebar() {
  const ctx = getActiveProjectContext_(true);
  const row = findRowByColumn_(ctx.sheet, 'Article ID', ctx.articleId);
  if (!row) {
    throw new Error('Article "' + ctx.articleId + '" not found in ' + ctx.sheet.getName() + '.');
  }
  const settings = getSettings_();
  return {
    websiteId: ctx.websiteId,
    articleId: ctx.articleId,
    rewriteMode: row['Rewrite Mode'] || settings.defaultRewriteMode || REWRITE_MODES.REWRITE,
    rewriteTone: row['Rewrite Tone / Style'] || settings.editorialStyle || REWRITE_TONES[0],
    rewriteCount: Number(row['Rewrite Count'] || 0),
    availableTones: REWRITE_TONES,
    title: row['Title'] || '',
    slug: row['Slug'] || '',
    excerpt: row['Excerpt'] || '',
    category: row['Category'] || '',
    tags: row['Tags'] || '',
    status: row['Editorial Status'] || 'draft',
    seoTitle: row['SEO Title'] || '',
    seoDescription: row['Meta Description'] || '',
    focusKeyphrase: row['Focus Keyphrase'] || '',
    validationStatus: row['Validation Status'] || 'PENDING',
    validationReport: row['Validation Report'] || ''
  };
}

function runRewriteFromSidebar(payload) {
  return withLock_(function () {
    const ctx = getActiveProjectContext_(true);
    const tone = (payload.customTone && payload.customTone.trim())
      ? payload.customTone.trim()
      : payload.rewriteTone;
    const res = generateEditorialArticle_(ctx.sheet, ctx.articleId, {
      rewriteMode: payload.rewriteMode || REWRITE_MODES.REWRITE,
      tone: tone,
      extraInstruction: payload.extraInstruction || '',
      isReRewrite: Boolean(payload.isReRewrite)
    });
    return {
      result: res,
      article: getSelectedArticleForSidebar()
    };
  });
}

function saveArticleFromSidebar(data) {
  const ctx = getActiveProjectContext_(true);
  const tone = (data.customTone && data.customTone.trim()) ? data.customTone.trim() : data.rewriteTone;
  upsertRowByColumn_(ctx.sheet, 'Article ID', ctx.articleId, {
    'Rewrite Mode': data.rewriteMode || REWRITE_MODES.REWRITE,
    'Rewrite Tone / Style': tone || REWRITE_TONES[0],
    'Title': data.title,
    'Slug': slugify_(data.slug || data.title),
    'Excerpt': data.excerpt,
    'Category': data.category,
    'Tags': data.tags,
    'Editorial Status': data.status,
    'Modified Date': new Date().toISOString(),
    'SEO Title': data.seoTitle,
    'Meta Description': data.seoDescription,
    'Focus Keyphrase': data.focusKeyphrase
  });
  return validateProjectArticle_(ctx.sheet, ctx.websiteId, ctx.articleId);
}
