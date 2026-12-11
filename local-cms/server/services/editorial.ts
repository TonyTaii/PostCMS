import { getArticle, getPublicSettings, updateArticleFields } from '../db.js';
import { DEFAULT_STRUCTURE_ONLY_PROMPT, slugify } from '../types.js';
import { callAiJson } from './ai.js';
import { extractSourceForArticle, type ExtractedImage } from './extractor.js';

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
  const candidates = safeParse<ExtractedImage[]>(row.candidate_images_json, []);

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
    `Source URL: ${row.source_url}`,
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
  const blocks = (Array.isArray(out.blocks) ? out.blocks : []).map((raw) => {
    const b = { ...raw };
    if (!b.text && typeof b.content === 'string') {
      b.text = b.content;
      delete b.content;
    }
    return b;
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
    original_image_url: row.original_image_url || (firstCandidate ? firstCandidate.url : ''),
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

function safeParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
