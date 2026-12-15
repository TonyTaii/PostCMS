import { getArticle, getPublicSettings, updateArticleFields } from '../db.js';
import { DEFAULT_STRUCTURE_ONLY_PROMPT, slugify } from '../types.js';
import { callAiJson } from './ai.js';
import { extractSourceForArticle, isLikelyJunkImageUrl, type ExtractedImage } from './extractor.js';

interface AiArticleOutput {
  title?: string;
  slug?: string;
  excerpt?: string;
  category?: string;
  tags?: string[];
  featuredImage?: { filename?: string; alt?: string; caption?: string };
  rewrittenImages?: Array<{ url: string; filename?: string; alt?: string; caption?: string }>;
  blocks?: Array<Record<string, unknown>>;
}

interface AiSeoOutput {
  title?: string;
  description?: string;
  focusKeyphrase?: string;
  keyphraseSynonyms?: string[];
  slug?: string;
  breadcrumbsTitle?: string;
  openGraphTitle?: string;
  openGraphDescription?: string;
  socialImageAlt?: string;
  articleType?: string;
}

export async function generateArticle(
  websiteId: string,
  articleId: string,
  opts?: { rewriteMode?: 'rewrite' | 'keep_source'; tone?: string; isReRewrite?: boolean }
) {
  let row = getArticle(websiteId, articleId);
  if (!row) throw new Error(`Không tìm thấy bài viết ${articleId}`);

  if (!row.extracted_text) {
    if (row.source_url) {
      await extractSourceForArticle(websiteId, articleId);
      row = getArticle(websiteId, articleId)!;
    } else {
      const manualBlocks = safeParse<Array<{ text?: string; items?: string[] }>>(row.blocks_json, []);
      const fallbackText = manualBlocks
        .map((b) => (b.text ? b.text : Array.isArray(b.items) ? b.items.join('\n') : ''))
        .filter(Boolean)
        .join('\n\n');
      if (!fallbackText) throw new Error('Bài viết thủ công chưa có nội dung để AI xử lý.');
      updateArticleFields(websiteId, articleId, { extracted_text: fallbackText });
      row = getArticle(websiteId, articleId)!;
    }
  }

  const settings = getPublicSettings();
  const mode = opts?.rewriteMode || row.rewrite_mode || settings.defaultRewriteMode || 'rewrite';
  const tone = opts?.tone || row.rewrite_tone || settings.editorialStyle;
  const isReRewrite = Boolean(opts?.isReRewrite);
  const rawCandidates = safeParse<ExtractedImage[]>(row.candidate_images_json, []);
  const candidates = rawCandidates.filter((c) => c?.url && !isLikelyJunkImageUrl(c.url));
  const verifiedFeaturedUrl =
    row.original_image_url && !isLikelyJunkImageUrl(row.original_image_url)
      ? row.original_image_url
      : candidates[0]?.url || '';

  const systemPrompt = mode === 'keep_source' ? DEFAULT_STRUCTURE_ONLY_PROMPT : settings.editorialPrompt;
  const userPrompt = [
    `Language: ${settings.defaultLanguage}`,
    `Rewrite Mode: ${mode}`,
    mode === 'rewrite'
      ? [
        `Editorial Tone / Style: ${tone}`,
        'STRICT REWRITE REQUIREMENTS:',
        '- You MUST write a genuinely NEW, compelling headline (DO NOT copy or lightly tweak the original headline verbatim).',
        '- Create a matching NEW SEO slug from the new headline.',
        '- Completely rewrite the lead paragraph, subheadings, and body sentences with fresh structure, transitions, and phrasing in the requested editorial tone.',
        '- Preserve 100% of factual numbers, dates, project names, locations, and quotes accurately — never fabricate facts.'
      ].join('\n')
      : 'Preserve source wording faithfully (no rewrite).',
    isReRewrite
      ? 'This is a RE-REWRITE: choose a distinctly different angle, brand-new headline, and freshly restructured paragraphs.'
      : '',
    'BLOCK SCHEMA REQUIREMENT: Every paragraph, heading, and quote block MUST use the key `"text"` (NOT `"content"`), e.g. `{"type":"paragraph","text":"..."}`, `{"type":"heading","level":2,"text":"..."}`. If the source contains any YouTube video URL, preserve the exact original YouTube link using `{"type":"video","url":"https://..."}` or keeping the raw URL in a paragraph (do NOT drop or alter the YouTube URL).',
    'IMAGE RULES: ONLY use verified main-article image URLs from the list below. NEVER pick website logos, SVG icons, avatars, or decorative banners as featured or inline images.',
    `Source URL: ${row.source_url}`,
    verifiedFeaturedUrl ? `Verified Featured Image URL: ${verifiedFeaturedUrl}` : '',
    candidates.length > 0
      ? `Main Article Images (in order, rewrite filename/alt/caption and place them naturally in blocks):\n${JSON.stringify(candidates.slice(0, 12))}`
      : 'No extracted images.',
    '',
    'SOURCE ARTICLE TEXT:',
    row.extracted_text.slice(0, 22000)
  ]
    .filter(Boolean)
    .join('\n');

  const out = await callAiJson<AiArticleOutput>(systemPrompt, userPrompt);
  const title = (out.title || row.title || 'Untitled Article').trim();
  const slug = slugify(out.slug || title);
  const blocks = (Array.isArray(out.blocks) ? out.blocks : [])
    .map((raw) => {
      const b = { ...raw };
      if (!b.text && typeof b.content === 'string') {
        b.text = b.content;
        delete b.content;
      }
      return b;
    })
    .filter((b) => {
      if (String(b.type || '') === 'image') {
        const src = String(b.src || '').trim();
        return Boolean(src) && !isLikelyJunkImageUrl(src);
      }
      return true;
    });

  const firstCandidate = candidates[0];
  const featMeta = out.featuredImage || {};
  const rewrittenMap = new Map<string, { filename?: string; alt?: string; caption?: string }>();
  for (const ri of out.rewrittenImages || []) {
    if (ri.url) rewrittenMap.set(ri.url, ri);
  }
  const updatedCandidates = candidates.map((c) => {
    const rw = rewrittenMap.get(c.url);
    return rw
      ? { ...c, alt: rw.alt || c.alt, caption: rw.caption || c.caption, filename: rw.filename || '' }
      : c;
  });

  const nextRewriteCount = mode === 'rewrite' ? (row.rewrite_count || 0) + 1 : row.rewrite_count || 0;
  const now = new Date().toISOString();

  updateArticleFields(websiteId, articleId, {
    processing_status: 'generated',
    rewrite_mode: mode,
    rewrite_tone: tone,
    rewrite_count: nextRewriteCount,
    title,
    slug,
    excerpt: (out.excerpt || '').trim(),
    blocks_json: JSON.stringify(blocks),
    category: (out.category || row.category || 'Tin tức').trim(),
    tags: Array.isArray(out.tags) ? out.tags.join(', ') : row.tags,
    image_filename: featMeta.filename || row.image_filename || (slug ? `${slug}.webp` : ''),
    image_alt: featMeta.alt || row.image_alt || title,
    image_caption: featMeta.caption || row.image_caption || '',
    original_image_url: verifiedFeaturedUrl || (firstCandidate ? firstCandidate.url : ''),
    candidate_images_json: JSON.stringify(updatedCandidates),
    modified_date: now,
    error_message: ''
  });

  return { title, slug, rewriteMode: mode, tone, rewriteCount: nextRewriteCount, blockCount: blocks.length };
}

export async function generateSeo(websiteId: string, articleId: string) {
  const row = getArticle(websiteId, articleId);
  if (!row) throw new Error(`Không tìm thấy bài viết ${articleId}`);
  if (!row.title) throw new Error('Bài viết chưa có tiêu đề. Hãy chạy Generate Article trước.');

  const settings = getPublicSettings();
  const blocks = safeParse<Array<{ type?: string; text?: string; items?: string[] }>>(row.blocks_json, []);
  const digest = blocks
    .map((b) => (b.text ? b.text : Array.isArray(b.items) ? b.items.join('; ') : ''))
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);

  const userPrompt = [
    `Language: ${settings.defaultLanguage}`,
    `Title: ${row.title}`,
    `Slug: ${row.slug}`,
    `Category: ${row.category}`,
    `Excerpt: ${row.excerpt}`,
    '',
    'Article Digest:',
    digest
  ].join('\n');

  const seo = await callAiJson<AiSeoOutput>(settings.seoPrompt, userPrompt);
  const seoTitle = (seo.title || row.title).trim();
  const metaDesc = (seo.description || row.excerpt).trim();
  const focusKeyphrase = (seo.focusKeyphrase || '').trim();
  const newSlug = slugify(seo.slug || row.slug || row.title);

  updateArticleFields(websiteId, articleId, {
    seo_title: seoTitle,
    meta_description: metaDesc,
    focus_keyphrase: focusKeyphrase,
    keyphrase_synonyms: Array.isArray(seo.keyphraseSynonyms) ? seo.keyphraseSynonyms.join(', ') : '',
    slug: newSlug,
    breadcrumb_title: (seo.breadcrumbsTitle || row.title).trim(),
    schema_type: seo.articleType || 'NewsArticle',
    og_json: JSON.stringify({
      type: 'article',
      title: seo.openGraphTitle || seoTitle,
      description: seo.openGraphDescription || metaDesc,
      image: row.featured_image_path || row.original_image_url || '',
      imageAlt: seo.socialImageAlt || row.image_alt || row.title,
      locale: settings.defaultLanguage.replace('-', '_')
    }),
    twitter_json: JSON.stringify({
      card: 'summary_large_image',
      title: seo.openGraphTitle || seoTitle,
      description: seo.openGraphDescription || metaDesc,
      image: row.featured_image_path || row.original_image_url || '',
      imageAlt: seo.socialImageAlt || row.image_alt || row.title
    }),
    modified_date: new Date().toISOString()
  });

  return { title: seoTitle, description: metaDesc, focusKeyphrase, slug: newSlug };
}

export interface RewriteDraftInput {
  title?: string;
  extractedText?: string;
  blocks?: Array<Record<string, unknown>>;
  candidateImages?: ExtractedImage[];
  rewriteMode?: 'rewrite' | 'keep_source';
  tone?: string;
  isReRewrite?: boolean;
  sourceUrl?: string;
  category?: string;
  tags?: string;
}

/**
 * Pure in-memory AI Rewrite + SEO for manual/unsaved drafts.
 * Does NOT write anything to SQLite — caller persists only when user clicks Save.
 */
export async function rewriteDraftInMemory(input: RewriteDraftInput) {
  const settings = getPublicSettings();
  const mode = input.rewriteMode || settings.defaultRewriteMode || 'rewrite';
  const tone = input.tone || settings.editorialStyle;
  const isReRewrite = Boolean(input.isReRewrite);
  const candidates = Array.isArray(input.candidateImages) ? input.candidateImages : [];

  let sourceText = (input.extractedText || '').trim();
  if (!sourceText && Array.isArray(input.blocks)) {
    sourceText = input.blocks
      .map((b) => {
        const t = String(b.text ?? b.content ?? '').trim();
        if (t) return t;
        if (Array.isArray(b.items)) return b.items.map(String).join('\n');
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
  }
  if (!sourceText) {
    throw new Error('Chưa có nội dung trong ô dán để AI xử lý. Hãy dán bài viết vào trước.');
  }

  // KEEP_SOURCE MODE with existing blocks: NEVER alter a single character of blocks!
  // Only ask AI to accurately generate Title (if missing), Slug, Excerpt, Category, Tags & full SEO metadata.
  if (mode === 'keep_source' && Array.isArray(input.blocks) && input.blocks.length > 0) {
    const preservedBlocks = input.blocks.map((raw) => {
      const b = { ...raw };
      if (!b.text && typeof b.content === 'string') {
        b.text = b.content;
        delete b.content;
      }
      return b;
    });

    const metaSystemPrompt = [
      'You are an expert Vietnamese SEO & Newsroom Metadata Editor.',
      'Your job is to read the article content and generate ACCURATE metadata & SEO fields ONLY.',
      'DO NOT rewrite or output the article body. Return ONLY valid JSON with these exact keys:',
      '{',
      '  "title": "concise accurate headline (keep user title if already good)",',
      '  "slug": "lowercase-hyphenated-seo-slug-no-accents",',
      '  "excerpt": "engaging 1-2 sentence summary (120-165 chars) accurately reflecting the article",',
      '  "category": "short Vietnamese category name (e.g. Tin tức, Tiến độ, Thị trường, Phân tích)",',
      '  "tags": ["tag 1", "tag 2", "tag 3", "tag 4"],',
      '  "seo_title": "SEO title <= 60 chars",',
      '  "meta_description": "SEO meta description 130-155 chars",',
      '  "focus_keyphrase": "primary focus keyword",',
      '  "keyphrase_synonyms": ["synonym 1", "synonym 2"],',
      '  "breadcrumb_title": "short breadcrumb title",',
      '  "schema_type": "NewsArticle",',
      '  "image_alt": "descriptive Vietnamese alt text for featured image",',
      '  "image_filename": "seo-friendly-filename.webp"',
      '}'
    ].join('\n');

    const metaUserPrompt = [
      `Language: ${settings.defaultLanguage}`,
      input.title?.trim() ? `Current Title: ${input.title.trim()}` : 'Current Title: (empty — generate an accurate headline)',
      input.category?.trim() ? `Current Category: ${input.category.trim()}` : '',
      '',
      'ARTICLE CONTENT:',
      sourceText.slice(0, 12000)
    ]
      .filter(Boolean)
      .join('\n');

    type MetaOnlyOut = {
      title?: string;
      slug?: string;
      excerpt?: string;
      category?: string;
      tags?: string[];
      seo_title?: string;
      meta_description?: string;
      focus_keyphrase?: string;
      keyphrase_synonyms?: string[];
      breadcrumb_title?: string;
      schema_type?: string;
      image_alt?: string;
      image_filename?: string;
    };
    const meta = await callAiJson<MetaOnlyOut>(metaSystemPrompt, metaUserPrompt);
    const finalTitle = (input.title?.trim() || meta.title || 'Untitled Article').trim();
    const finalSlug = slugify(meta.slug || finalTitle);
    const finalExcerpt = (meta.excerpt || '').trim();
    const firstCandidate = candidates[0];

    return {
      title: finalTitle,
      slug: finalSlug,
      excerpt: finalExcerpt,
      category: (meta.category || input.category || 'Tin tức').trim(),
      tags: Array.isArray(meta.tags) ? meta.tags.join(', ') : input.tags || '',
      blocks: preservedBlocks,
      seo_title: (meta.seo_title || finalTitle).trim(),
      meta_description: (meta.meta_description || finalExcerpt).trim(),
      focus_keyphrase: (meta.focus_keyphrase || '').trim(),
      keyphrase_synonyms: Array.isArray(meta.keyphrase_synonyms) ? meta.keyphrase_synonyms.join(', ') : '',
      breadcrumb_title: (meta.breadcrumb_title || finalTitle).trim(),
      schema_type: meta.schema_type || 'NewsArticle',
      image_filename: (meta.image_filename || (finalSlug ? `${finalSlug}.webp` : '')).trim(),
      image_alt: (meta.image_alt || finalTitle).trim(),
      image_caption: firstCandidate?.caption || '',
      original_image_url: firstCandidate ? firstCandidate.url : '',
      candidate_images: candidates
    };
  }

  const systemPrompt = mode === 'keep_source' ? DEFAULT_STRUCTURE_ONLY_PROMPT : settings.editorialPrompt;
  const userPrompt = [
    `Language: ${settings.defaultLanguage}`,
    `Rewrite Mode: ${mode}`,
    mode === 'rewrite'
      ? [
        `Editorial Tone / Style: ${tone}`,
        'STRICT REWRITE REQUIREMENTS:',
        '- You MUST write a genuinely NEW, compelling headline (DO NOT copy or lightly tweak the original headline verbatim).',
        '- Create a matching NEW SEO slug from the new headline.',
        '- Completely rewrite the lead paragraph, subheadings, and body sentences with fresh structure, transitions, and phrasing in the requested editorial tone.',
        '- Preserve 100% of factual numbers, dates, project names, locations, and quotes accurately — never fabricate facts.'
      ].join('\n')
      : 'Preserve source wording faithfully (no rewrite).',
    isReRewrite
      ? 'This is a RE-REWRITE: choose a distinctly different angle, brand-new headline, and freshly restructured paragraphs.'
      : '',
    'BLOCK SCHEMA REQUIREMENT: Every paragraph, heading, and quote block MUST use the key `"text"` (NOT `"content"`), e.g. `{"type":"paragraph","text":"..."}`, `{"type":"heading","level":2,"text":"..."}`.',
    input.sourceUrl ? `Source URL: ${input.sourceUrl}` : '',
    candidates.length > 0
      ? `Main Article Images (in order, rewrite filename/alt/caption and place them naturally in blocks):\n${JSON.stringify(candidates.slice(0, 12))}`
      : 'No extracted images.',
    '',
    'SOURCE ARTICLE TEXT:',
    sourceText.slice(0, 22000)
  ]
    .filter(Boolean)
    .join('\n');

  const out = await callAiJson<AiArticleOutput>(systemPrompt, userPrompt);
  const title = (out.title || input.title || 'Untitled Article').trim();
  const slug = slugify(out.slug || title);
  const excerpt = (out.excerpt || '').trim();
  const category = (out.category || input.category || 'Tin tức').trim();
  const tags = Array.isArray(out.tags) ? out.tags.join(', ') : input.tags || '';
  const blocks = (Array.isArray(out.blocks) ? out.blocks : [])
    .map((raw) => {
      const b = { ...raw };
      if (!b.text && typeof b.content === 'string') {
        b.text = b.content;
        delete b.content;
      }
      return b;
    })
    .filter((b) => {
      if (String(b.type || '') === 'image') {
        const src = String(b.src || '').trim();
        return Boolean(src) && !isLikelyJunkImageUrl(src);
      }
      return true;
    });

  const rewrittenMap = new Map<string, { filename?: string; alt?: string; caption?: string }>();
  for (const ri of out.rewrittenImages || []) {
    if (ri.url) rewrittenMap.set(ri.url, ri);
  }
  const updatedCandidates = candidates.map((c) => {
    const rw = rewrittenMap.get(c.url);
    return rw ? { ...c, alt: rw.alt || c.alt, caption: rw.caption || c.caption, filename: rw.filename || '' } : c;
  });
  const featMeta = out.featuredImage || {};
  const firstCandidate = updatedCandidates[0];

  const digest = blocks
    .map((b) => (b.text ? String(b.text) : Array.isArray(b.items) ? b.items.map(String).join('; ') : ''))
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);

  let seoTitle = title;
  let metaDescription = excerpt;
  let focusKeyphrase = '';
  let keyphraseSynonyms = '';
  let breadcrumbTitle = title;
  let schemaType = 'NewsArticle';
  let finalSlug = slug;

  try {
    const seo = await callAiJson<AiSeoOutput>(
      settings.seoPrompt,
      [
        `Language: ${settings.defaultLanguage}`,
        `Title: ${title}`,
        `Slug: ${slug}`,
        `Category: ${category}`,
        `Excerpt: ${excerpt}`,
        '',
        'Article Digest:',
        digest
      ].join('\n')
    );
    seoTitle = (seo.title || title).trim();
    metaDescription = (seo.description || excerpt).trim();
    focusKeyphrase = (seo.focusKeyphrase || '').trim();
    keyphraseSynonyms = Array.isArray(seo.keyphraseSynonyms) ? seo.keyphraseSynonyms.join(', ') : '';
    breadcrumbTitle = (seo.breadcrumbsTitle || title).trim();
    schemaType = seo.articleType || 'NewsArticle';
    finalSlug = slugify(seo.slug || slug || title);
  } catch {
    // Non-fatal: keep defaults if SEO generation fails
  }

  return {
    title,
    slug: finalSlug,
    excerpt,
    category,
    tags,
    blocks,
    seo_title: seoTitle,
    meta_description: metaDescription,
    focus_keyphrase: focusKeyphrase,
    keyphrase_synonyms: keyphraseSynonyms,
    breadcrumb_title: breadcrumbTitle,
    schema_type: schemaType,
    image_filename: featMeta.filename || (finalSlug ? `${finalSlug}.webp` : ''),
    image_alt: featMeta.alt || title,
    image_caption: featMeta.caption || '',
    original_image_url: firstCandidate ? firstCandidate.url : '',
    candidate_images: updatedCandidates
  };
}

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
