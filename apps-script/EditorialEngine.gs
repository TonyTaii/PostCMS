/**
 * Module B.2 & B.4 — AI Editorial Engine with:
 * - Rewrite toggle: 'rewrite' (biên tập lại theo văn phong) vs 'keep_source' (không rewrite, chỉ cấu trúc hóa JSON blocks)
 * - Per-article Tone / Style selection
 * - Re-rewrite support (viết lại lần nữa với văn phong mới hoặc hướng dẫn bổ sung, tăng Rewrite Count)
 */

function generateEditorialArticle_(projectSheet, articleId, options) {
  const opts = options || {};
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article ID "' + articleId + '" not found in ' + projectSheet.getName() + '.');

  const sourceText = String(row['Extracted Text'] || '').trim();
  const existingBlocks = String(row['Structured Content Blocks (JSON)'] || '').trim();
  if (!sourceText && !existingBlocks) {
    throw new Error('Chưa có dữ liệu nguồn cho ' + articleId + '. Hãy chạy "Extract Source" trước.');
  }

  const settings = getSettings_();
  const rewriteMode = String(opts.rewriteMode || row['Rewrite Mode'] || settings.defaultRewriteMode || REWRITE_MODES.REWRITE).trim();
  const tone = String(opts.tone || row['Rewrite Tone / Style'] || settings.editorialStyle || REWRITE_TONES[0]).trim();
  const extraInstruction = String(opts.extraInstruction || '').trim();
  const isReRewrite = Boolean(opts.isReRewrite);

  const systemPrompt = rewriteMode === REWRITE_MODES.KEEP_SOURCE
    ? DEFAULT_STRUCTURE_ONLY_PROMPT
    : settings.editorialPrompt;

  const userPromptParts = [
    'Language: ' + settings.defaultLanguage,
    'Mode: ' + (rewriteMode === REWRITE_MODES.KEEP_SOURCE ? 'NO_REWRITE (preserve original text, only structure into clean JSON blocks)' : 'REWRITE'),
    rewriteMode === REWRITE_MODES.REWRITE ? ('Requested Editorial Tone / Style: ' + tone) : '',
    isReRewrite ? 'This is a RE-REWRITE request: produce a fresh version strictly following the new tone/instructions while keeping all facts accurate.' : '',
    extraInstruction ? ('Additional Editor Instruction: ' + extraInstruction) : '',
    'Source Name: ' + (row['Source Name'] || 'External'),
    'Source URL: ' + (row['Source URL'] || ''),
    '--- SOURCE CONTENT ---',
    (sourceText || existingBlocks).slice(0, 18000)
  ].filter(Boolean);

  const aiResult = callAiJson_(systemPrompt, userPromptParts.join('\n'));

  const title = String(aiResult.title || row['Title'] || '').trim();
  const slug = slugify_(aiResult.slug || title);
  const excerpt = String(aiResult.excerpt || '').trim();
  const blocks = sanitizeAiBlocks_(aiResult.blocks || []);
  const category = String(aiResult.category || row['Category'] || 'Tin tức').trim();
  const tags = Array.isArray(aiResult.tags) ? aiResult.tags.join(', ') : String(aiResult.tags || '');

  const sourceAttribution = JSON.stringify({
    name: row['Source Name'] || 'External',
    url: row['Source URL'] || '',
    type: row['Source Type'] || 'article',
    attribution: rewriteMode === REWRITE_MODES.KEEP_SOURCE
      ? ('Nguồn gốc: ' + (row['Source Name'] || 'nguồn tham khảo'))
      : ('Tổng hợp và biên tập từ ' + (row['Source Name'] || 'nguồn tham khảo'))
  });

  const currentCount = Number(row['Rewrite Count'] || 0);
  const nextCount = rewriteMode === REWRITE_MODES.REWRITE ? currentCount + 1 : currentCount;
  const now = new Date().toISOString();

  upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
    'Processing Status': 'generated',
    'Rewrite Mode': rewriteMode,
    'Rewrite Tone / Style': tone,
    'Rewrite Count': nextCount,
    'Error Message': '',
    'Title': title,
    'Slug': slug,
    'Excerpt': excerpt,
    'Structured Content Blocks (JSON)': JSON.stringify(blocks, null, 2),
    'Category': category,
    'Tags': tags,
    'Author': row['Author'] || 'Ban Biên Tập',
    'Source Attribution (JSON)': sourceAttribution,
    'Editorial Status': 'draft',
    'Modified Date': now,
    'Validation Status': 'PENDING',
    'Validation Report': ''
  });

  return {
    articleId: articleId,
    title: title,
    slug: slug,
    rewriteMode: rewriteMode,
    tone: tone,
    rewriteCount: nextCount,
    blockCount: blocks.length
  };
}

function sanitizeAiBlocks_(blocks) {
  if (!Array.isArray(blocks)) return [];
  const allowedTypes = ['paragraph', 'heading', 'image', 'gallery', 'quote', 'list', 'table', 'video', 'embed', 'separator'];
  return blocks
    .filter(function (b) { return b && allowedTypes.indexOf(b.type) !== -1; })
    .map(function (b) {
      const clean = { type: b.type };
      if (b.type === 'paragraph') {
        clean.text = stripRawHtml_(b.text);
      } else if (b.type === 'heading') {
        clean.level = Math.min(6, Math.max(2, Number(b.level) || 2));
        clean.text = stripRawHtml_(b.text);
        clean.anchor = slugify_(clean.text);
      } else if (b.type === 'quote') {
        clean.text = stripRawHtml_(b.text);
        if (b.attribution) clean.attribution = stripRawHtml_(b.attribution);
      } else if (b.type === 'list') {
        clean.style = b.style === 'ordered' ? 'ordered' : 'unordered';
        clean.items = (b.items || []).map(stripRawHtml_).filter(Boolean);
      } else if (b.type === 'table') {
        clean.headers = (b.headers || []).map(stripRawHtml_);
        clean.rows = (b.rows || []).map(function (row) { return (row || []).map(stripRawHtml_); });
        if (b.caption) clean.caption = stripRawHtml_(b.caption);
      } else if (b.type === 'image') {
        clean.src = String(b.src || '');
        clean.alt = stripRawHtml_(b.alt || '');
        if (b.caption) clean.caption = stripRawHtml_(b.caption);
      }
      return clean;
    });
}

function stripRawHtml_(val) {
  return String(val || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
