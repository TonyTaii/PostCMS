/**
 * Module B.2 & B.4 — AI Editorial Engine with:
 * - Rewrite toggle: 'rewrite' (biên tập lại text + tên file ảnh + alt/caption) vs 'keep_source'
 * - Per-article Tone / Style selection
 * - Re-rewrite support (viết lại lần nữa với văn phong mới, tăng Rewrite Count)
 * - Automatic placement of main-article images in order with rewritten filenames & alt text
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

  const candidateImages = safeJsonParse_(row['Candidate / Gallery Images (JSON)'], []);
  const imagesPromptText = candidateImages.length > 0
    ? ('--- MAIN ARTICLE IMAGES (in exact order; keep exact "url" as "src", rewrite filename/alt/caption) ---\n' +
      JSON.stringify(candidateImages.slice(0, 12)))
    : '';

  const systemPrompt = rewriteMode === REWRITE_MODES.KEEP_SOURCE
    ? DEFAULT_STRUCTURE_ONLY_PROMPT
    : settings.editorialPrompt;

  const userPromptParts = [
    'Language: ' + settings.defaultLanguage,
    'Mode: ' + (rewriteMode === REWRITE_MODES.KEEP_SOURCE ? 'NO_REWRITE (preserve original text, only structure into clean JSON blocks)' : 'REWRITE (rewrite article text AND rewrite image filename, alt, and caption)'),
    rewriteMode === REWRITE_MODES.REWRITE ? ('Requested Editorial Tone / Style: ' + tone) : '',
    isReRewrite ? 'This is a RE-REWRITE request: produce a fresh version strictly following the new tone/instructions while keeping all facts accurate.' : '',
    extraInstruction ? ('Additional Editor Instruction: ' + extraInstruction) : '',
    'Source Name: ' + (row['Source Name'] || 'External'),
    'Source URL: ' + (row['Source URL'] || ''),
    imagesPromptText,
    '--- MAIN ARTICLE SOURCE CONTENT ---',
    (sourceText || existingBlocks).slice(0, 18000)
  ].filter(Boolean);

  const aiResult = callAiJson_(systemPrompt, userPromptParts.join('\n'));

  const title = String(aiResult.title || row['Title'] || '').trim();
  const slug = slugify_(aiResult.slug || title);
  const excerpt = String(aiResult.excerpt || '').trim();
  const blocks = sanitizeAiBlocks_(aiResult.blocks || []);
  const category = String(aiResult.category || row['Category'] || 'Tin tức').trim();
  const tags = Array.isArray(aiResult.tags) ? aiResult.tags.join(', ') : String(aiResult.tags || '');

  // Merge rewritten image filenames, alt text, and captions
  const rewrittenImages = normalizeRewrittenImages_(aiResult.rewrittenImages, candidateImages, slug);
  const primaryImg = rewrittenImages[0] || null;
  const featAi = aiResult.featuredImage || {};
  const finalFilename = normalizeImageFilename_(featAi.filename || (primaryImg && primaryImg.filename) || (slug + '-01.webp'));
  const finalAlt = stripRawHtml_(featAi.alt || (primaryImg && primaryImg.alt) || title);
  const finalCaption = stripRawHtml_(featAi.caption || (primaryImg && primaryImg.caption) || '');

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

  const updates = {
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
    'Validation Report': '',
    'Image Filename': finalFilename,
    'Image Alt Text': finalAlt,
    'Image Caption': finalCaption
  };

  if (rewrittenImages.length > 0) {
    updates['Candidate / Gallery Images (JSON)'] = JSON.stringify(rewrittenImages, null, 2);
    if (primaryImg && primaryImg.url && !row['Original Image URL']) {
      updates['Original Image URL'] = primaryImg.url;
    }
  }

  upsertRowByColumn_(projectSheet, 'Article ID', articleId, updates);

  return {
    articleId: articleId,
    title: title,
    slug: slug,
    rewriteMode: rewriteMode,
    tone: tone,
    rewriteCount: nextCount,
    blockCount: blocks.length,
    imageFilename: finalFilename,
    imageAlt: finalAlt
  };
}

function normalizeRewrittenImages_(aiImages, originalCandidates, articleSlug) {
  const aiList = Array.isArray(aiImages) ? aiImages : [];
  const baseList = Array.isArray(originalCandidates) ? originalCandidates : [];
  const byUrl = {};
  aiList.forEach(function (img) {
    if (img && img.url) byUrl[String(img.url).trim()] = img;
  });

  if (baseList.length === 0) {
    return aiList.map(function (img, idx) {
      return {
        url: String(img.url || '').trim(),
        filename: normalizeImageFilename_(img.filename || (articleSlug + '-' + String(idx + 1).padStart(2, '0') + '.webp')),
        alt: stripRawHtml_(img.alt || ''),
        caption: stripRawHtml_(img.caption || '')
      };
    }).filter(function (img) { return Boolean(img.url); });
  }

  return baseList.map(function (orig, idx) {
    const url = String(orig.url || '').trim();
    const aiMatch = byUrl[url] || aiList[idx] || {};
    return {
      url: url,
      filename: normalizeImageFilename_(aiMatch.filename || (articleSlug + '-' + String(idx + 1).padStart(2, '0') + '.webp')),
      alt: stripRawHtml_(aiMatch.alt || orig.alt || ''),
      caption: stripRawHtml_(aiMatch.caption || orig.caption || '')
    };
  }).filter(function (img) { return Boolean(img.url); });
}

function normalizeImageFilename_(rawName) {
  const cleaned = String(rawName || '').trim();
  const extMatch = cleaned.match(/\.(webp|jpg|jpeg|png|avif)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
  const stem = slugify_(cleaned.replace(/\.[a-z0-9]+$/i, '')) || 'article-image';
  return stem.slice(0, 90) + '.' + ext;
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
        clean.src = String(b.src || '').trim();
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
