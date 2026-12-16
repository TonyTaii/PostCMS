import { getArticle, updateArticleFields } from '../db.js';
import { slugify } from '../types.js';
import { callAiJson } from './ai.js';

const BLOCKED_HOSTS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::$/,
  /^::1$/,
  /^::ffff:/i,
  /^f[cd][0-9a-f]{2}:/i,
  /^fe[89ab][0-9a-f]:/i,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.local$/i,
  /\.internal$/i
];

export function assertSafeUrl(raw: string): URL {
  const parsed = new URL(raw.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ cho phép URL http:// hoặc https://');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  for (const re of BLOCKED_HOSTS) {
    if (re.test(host)) throw new Error(`Chặn host nội bộ/SSRF: ${host}`);
  }
  return parsed;
}

export interface ExtractedImage {
  url: string;
  alt: string;
  caption: string;
  sourceUrl: string;
}

export interface ExtractedArticleData {
  title: string;
  excerpt: string;
  siteName: string;
  author: string;
  category: string;
  tags: string[];
  publishedAt: string;
  featuredImageUrl: string;
  text: string;
  blocks: Array<Record<string, unknown>>;
  images: ExtractedImage[];
}

export interface ExtractSourceOptions {
  forceRefresh?: boolean;
  useAiVerify?: boolean;
}

export async function safeFetchHtml(rawUrl: string, maxBytes = 5_000_000, timeoutMs = 15_000): Promise<{ html: string; finalUrl: string }> {
  let currentUrl = assertSafeUrl(rawUrl).toString();
  for (let hop = 0; hop <= 5; hop++) {
    const resp = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      }
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) throw new Error(`Trang nguồn trả về redirect (${resp.status}) nhưng thiếu Location.`);
      currentUrl = assertSafeUrl(new URL(loc, currentUrl).toString()).toString();
      continue;
    }
    if (!resp.ok) throw new Error(`Tải trang nguồn thất bại (HTTP ${resp.status})`);
    const cl = Number(resp.headers.get('content-length') || '0');
    if (cl > maxBytes) {
      throw new Error(`Trang nguồn quá lớn (${Math.round(cl / 1024 / 1024)}MB > giới hạn 5MB).`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Nội dung trang nguồn vượt quá giới hạn 5MB.`);
    }
    return { html: buf.toString('utf8'), finalUrl: currentUrl };
  }
  throw new Error('Quá nhiều chuyển hướng (redirect > 5 lần).');
}

export async function extractSourceForArticle(
  websiteId: string,
  articleId: string,
  opts?: ExtractSourceOptions
) {
  const row = getArticle(websiteId, articleId);
  if (!row) throw new Error(`Không tìm thấy bài viết ${articleId}`);
  const initialUrl = assertSafeUrl(row.source_url).toString();
  const forceRefresh = Boolean(opts?.forceRefresh);

  updateArticleFields(websiteId, articleId, { processing_status: 'extracting', error_message: '' });

  try {
    const { html, finalUrl: url } = await safeFetchHtml(initialUrl);
    const extracted = extractMainArticleFromHtml(html, url);

    let verifiedTitle = extracted.title;
    let verifiedExcerpt = extracted.excerpt;
    let verifiedFeaturedUrl = extracted.featuredImageUrl;
    let verifiedImages = extracted.images;
    let verifiedText = extracted.text;
    let verifiedBlocks = extracted.blocks;

    // Optional AI verification: triggers when explicitly requested OR when DOM extraction confidence is low
    const lowConfidence = verifiedBlocks.length < 2 || verifiedText.length < 280 || (!verifiedFeaturedUrl && verifiedImages.length > 1);
    if (opts?.useAiVerify || lowConfidence) {
      try {
        const imgSummary = verifiedImages.slice(0, 15).map((im, idx) => ({
          idx,
          url: im.url,
          alt: im.alt.slice(0, 120),
          caption: im.caption.slice(0, 120)
        }));
        const aiCheck = await callAiJson<{
          featuredImageUrl?: string;
          mainImageUrls?: string[];
          cleanedMainText?: string;
          title?: string;
          excerpt?: string;
        }>(
          [
            'You are a strict Newsroom Extraction Verifier.',
            'Given raw extracted article text and candidate image list from a webpage:',
            '1. Pick the BEST real photo as featuredImageUrl from the candidate list (MUST be a genuine article photo, NEVER a logo, SVG, icon, avatar, badge, or ad banner; return "" if none qualify).',
            '2. Return mainImageUrls containing ONLY images that genuinely illustrate the main article.',
            '3. Clean out any leftover navigation, sidebar, related-post lists, cookie notices, or footer text from cleanedMainText while keeping 100% of the real article paragraphs.',
            'Return ONLY valid JSON: {"title":"","excerpt":"","featuredImageUrl":"","mainImageUrls":[],"cleanedMainText":""}'
          ].join('\n'),
          `Source URL: ${url}\nTitle: ${verifiedTitle}\nCandidate Images:\n${JSON.stringify(imgSummary)}\n\nEXTRACTED TEXT:\n${verifiedText.slice(0, 14000)}`,
          { rpmLimit: 15, rpdLimit: 500 }
        );
        const allowedUrls = new Set(verifiedImages.map((im) => im.url));
        if (aiCheck.featuredImageUrl && allowedUrls.has(aiCheck.featuredImageUrl) && !isLikelyJunkImageUrl(aiCheck.featuredImageUrl)) {
          verifiedFeaturedUrl = aiCheck.featuredImageUrl;
        }
        if (Array.isArray(aiCheck.mainImageUrls) && aiCheck.mainImageUrls.length > 0) {
          const keepSet = new Set(aiCheck.mainImageUrls.filter((u) => allowedUrls.has(u) && !isLikelyJunkImageUrl(u)));
          if (verifiedFeaturedUrl) keepSet.add(verifiedFeaturedUrl);
          if (keepSet.size > 0) {
            verifiedImages = verifiedImages.filter((im) => keepSet.has(im.url));
            verifiedBlocks = verifiedBlocks.filter(
              (b) => b.type !== 'image' || (typeof b.src === 'string' && keepSet.has(b.src))
            );
          }
        }
        if (aiCheck.cleanedMainText && aiCheck.cleanedMainText.trim().length >= 160) {
          verifiedText = aiCheck.cleanedMainText.trim();
        }
        if (aiCheck.title?.trim() && (!verifiedTitle || forceRefresh)) {
          verifiedTitle = aiCheck.title.trim();
        }
        if (aiCheck.excerpt?.trim() && (!verifiedExcerpt || forceRefresh)) {
          verifiedExcerpt = aiCheck.excerpt.trim();
        }
      } catch {
        // Non-fatal: fallback gracefully to deterministic DOM extraction (e.g. if AI key not configured)
      }
    }

    const firstImg = verifiedImages[0] || null;
    const nextTitle = (!forceRefresh && row.title.trim()) || verifiedTitle;
    const nextSlug = (!forceRefresh && row.slug.trim()) || (nextTitle ? slugify(nextTitle) : '');
    const nextExcerpt = (!forceRefresh && row.excerpt.trim()) || verifiedExcerpt;
    const existingBlocks = (() => {
      try {
        const parsed = JSON.parse(row.blocks_json || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    })();

    // Always replace stale/junk original_image_url (e.g. old SVG/logo) or when forceRefresh is true
    const keepExistingImg =
      !forceRefresh && row.original_image_url.trim() && !isLikelyJunkImageUrl(row.original_image_url);
    const nextFeaturedUrl =
      (keepExistingImg ? row.original_image_url.trim() : '') ||
      verifiedFeaturedUrl ||
      (firstImg ? firstImg.url : '');

    updateArticleFields(websiteId, articleId, {
      processing_status: 'extracted',
      extracted_text: verifiedText.slice(0, 45000),
      source_attribution_json: JSON.stringify({
        name: row.source_name || extracted.siteName,
        url,
        type: row.source_type || 'article'
      }),
      candidate_images_json: JSON.stringify(verifiedImages),
      original_image_url: nextFeaturedUrl,
      image_alt: (!forceRefresh && row.image_alt) || (firstImg?.alt || nextTitle),
      image_caption: (!forceRefresh && row.image_caption) || (firstImg?.caption || ''),
      image_filename: (!forceRefresh && row.image_filename) || (nextSlug ? `${nextSlug}.webp` : ''),
      title: nextTitle,
      slug: nextSlug,
      excerpt: nextExcerpt,
      category: (!forceRefresh && row.category.trim()) || extracted.category,
      tags: (!forceRefresh && row.tags.trim()) || extracted.tags.join(', '),
      author: row.author && row.author !== 'Ban Biên Tập' ? row.author : extracted.author || row.author || 'Ban Biên Tập',
      publication_date: row.publication_date || extracted.publishedAt,
      seo_title: (!forceRefresh && row.seo_title.trim()) || nextTitle,
      meta_description: (!forceRefresh && row.meta_description.trim()) || nextExcerpt,
      breadcrumb_title: (!forceRefresh && row.breadcrumb_title.trim()) || nextTitle,
      ...((forceRefresh || existingBlocks.length === 0) && verifiedBlocks.length > 0
        ? { blocks_json: JSON.stringify(verifiedBlocks, null, 2) }
        : {}),
      error_message: ''
    });

    return {
      title: verifiedTitle,
      textLength: verifiedText.length,
      imageCount: verifiedImages.length,
      blockCount: verifiedBlocks.length,
      featuredImageUrl: nextFeaturedUrl
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateArticleFields(websiteId, articleId, { processing_status: 'error', error_message: msg });
    throw err;
  }
}

function decodeEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '…')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

function extractMetaContent(html: string, keys: string[]): string {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const r1 = new RegExp(
      `<meta\\b[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      'i'
    );
    const r2 = new RegExp(
      `<meta\\b[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      'i'
    );
    const m = html.match(r1) || html.match(r2);
    if (m && m[1]?.trim()) return decodeEntities(m[1].trim());
  }
  return '';
}

function extractJsonLdArticle(html: string): Record<string, unknown> | null {
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const cur = queue.shift();
        if (!cur || typeof cur !== 'object') continue;
        const obj = cur as Record<string, unknown>;
        if (Array.isArray(obj['@graph'])) {
          queue.push(...(obj['@graph'] as unknown[]));
        }
        const t = Array.isArray(obj['@type']) ? obj['@type'].join(' ') : String(obj['@type'] || '');
        if (/Article|BlogPosting|Report|WebPage/i.test(t) && (obj.headline || obj.articleBody || obj.description)) {
          return obj;
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return null;
}

function extractAllBalancedElements(html: string, startRegex: RegExp): string[] {
  const results: string[] = [];
  const flags = startRegex.flags.includes('g') ? startRegex.flags : `${startRegex.flags}g`;
  const globalRe = new RegExp(startRegex.source, flags);
  let m: RegExpExecArray | null;
  while ((m = globalRe.exec(html)) !== null) {
    const openTagMatch = m[0].match(/^<([a-z0-9]+)/i);
    if (!openTagMatch) continue;
    const tagName = openTagMatch[1].toLowerCase();
    const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
    tagRe.lastIndex = m.index;
    let depth = 0;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(html)) !== null) {
      if (match[0].startsWith('</')) {
        depth--;
        if (depth <= 0) {
          results.push(html.slice(m.index, tagRe.lastIndex));
          break;
        }
      } else if (!match[0].endsWith('/>')) {
        depth++;
      }
    }
    if (results.length >= 6) break;
  }
  return results;
}

function removeNoiseBlocks(html: string): string {
  let out = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(header|footer|nav|aside|form)[\s\S]*?<\/\1>/gi, ' ');

  const noiseClassRe =
    /<(div|section|ul|aside)\b[^>]+(?:class|id)=["'][^"']*(?:related|recommend|most-read|tin-lien-quan|bai-viet-lien-quan|bai-lien-quan|tin-khac|other-news|sidebar|comment|respond|share|social|breadcrumb|author-box|newsletter|subscribe|ez-toc|toc_container|banner|advert|ads-|google-auto-placed|tags-list|post-navigation|nav-links|cookie|popup|modal|mega-menu|site-header|site-footer|consultation|contact-form|floating|hotline|zalo|messenger|preloader|loading-screen|skeleton)[^"']*["'][^>]*>/i;

  for (let i = 0; i < 30; i++) {
    const match = noiseClassRe.exec(out);
    if (!match) break;
    const tagMatch = match[0].match(/^<([a-z0-9]+)/i);
    if (!tagMatch) break;
    const tagName = tagMatch[1].toLowerCase();
    const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
    tagRe.lastIndex = match.index;
    let depth = 0;
    let endIdx = -1;
    let t: RegExpExecArray | null;
    while ((t = tagRe.exec(out)) !== null) {
      if (t[0].startsWith('</')) {
        depth--;
        if (depth <= 0) {
          endIdx = tagRe.lastIndex;
          break;
        }
      } else if (!t[0].endsWith('/>')) {
        depth++;
      }
    }
    if (endIdx > match.index) {
      out = `${out.slice(0, match.index)} ${out.slice(endIdx)}`;
    } else {
      break;
    }
  }
  return out;
}

function scoreContentCandidate(candidateHtml: string, priorityBonus: number): number {
  const cleaned = removeNoiseBlocks(candidateHtml);
  const plain = stripTags(cleaned);
  if (plain.length < 150) return -1;
  const pMatches = cleaned.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [];
  const pCount = pMatches.filter((p) => stripTags(p).length > 30).length;
  const brCount = (cleaned.match(/<br\s*\/?>/gi) || []).length;
  const hCount = (cleaned.match(/<h[2-4]\b[^>]*>/gi) || []).length;
  const linkMatches = cleaned.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
  const linkTextLen = linkMatches.reduce((sum, a) => sum + stripTags(a).length, 0);
  const linkRatio = plain.length > 0 ? linkTextLen / plain.length : 1;
  if (linkRatio > 0.6 && pCount < 3) return -1;
  if (/(?:all rights reserved|chính sách bảo mật|điều khoản\s*&\s*điều kiện)/i.test(plain) && pCount < 4) {
    return -1;
  }
  return plain.length * 0.5 + pCount * 180 + Math.min(brCount, 12) * 20 + hCount * 70 - linkRatio * 900 + priorityBonus;
}

const JUNK_IMAGE_URL_RE =
  /(?:logo|icon|favicon|avatar|emoji|spinner|loading|loader|placeholder|spacer|blank|pixel|1x1|banner-ad|\/ads\/|doubleclick|gravatar|badge|sprite|arrow|caret|chevron|zalo|messenger|facebook-icon|youtube-icon|tiktok|instagram|hotline|qr-code|qrcode|watermark|decorate|pattern|bg-footer|bg-header)/i;

const JUNK_IMAGE_ATTR_RE =
  /(?:^|\b)(?:logo|icon|favicon|avatar|emoji|spinner|loading|loader|placeholder|social|share|decorate|form\s+decorate|badge|qr|hotline|zalo|messenger|custom|brand-mark|site-logo|header-logo|footer-logo)(?:\b|$)/i;

function unwrapProxyImageUrl(rawUrl: string, pageUrl: string): string {
  try {
    const u = new URL(rawUrl, pageUrl);
    if (/\/_next\/image$/i.test(u.pathname) && u.searchParams.get('url')) {
      const inner = u.searchParams.get('url')!;
      return new URL(inner, pageUrl).toString();
    }
    return u.toString();
  } catch {
    return '';
  }
}

export function isLikelyJunkImageUrl(url: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase().trim();
  if (lower.startsWith('data:') || lower.startsWith('blob:')) return true;
  if (/\.(?:svg|ico|cur|woff2?|ttf|eot)(\?|$|#)/i.test(lower)) return true;
  if (/\.gif(\?|$|#)/i.test(lower) && /(?:load|spin|blank|pixel|spacer|track|1x1)/i.test(lower)) return true;
  if (JUNK_IMAGE_URL_RE.test(lower)) return true;
  return false;
}

function pickBestSrcFromSrcset(srcset: string): string {
  const parts = srcset
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  let bestUrl = '';
  let bestWidth = -1;
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const u = tokens[0];
    if (!u || u.startsWith('data:')) continue;
    const desc = tokens[1] || '';
    const wMatch = desc.match(/^(\d+)w$/i);
    const xMatch = desc.match(/^(\d+(?:\.\d+)?)x$/i);
    const score = wMatch ? Number(wMatch[1]) : xMatch ? Number(xMatch[1]) * 800 : 100;
    if (score >= bestWidth) {
      bestWidth = score;
      bestUrl = u;
    }
  }
  return bestUrl;
}

function resolveImgUrlFromTag(tag: string, pageUrl: string, siteName = ''): { url: string; width: number; height: number; score: number } | null {
  const alt = decodeEntities(tag.match(/\balt=["']([^"']*)["']/i)?.[1]?.trim() || '');
  const cls = tag.match(/\bclass=["']([^"']*)["']/i)?.[1] || '';
  const idAttr = tag.match(/\bid=["']([^"']*)["']/i)?.[1] || '';
  const roleAttr = tag.match(/\brole=["']([^"']*)["']/i)?.[1] || '';

  if (roleAttr.toLowerCase() === 'presentation') return null;
  if (JUNK_IMAGE_ATTR_RE.test(alt) || JUNK_IMAGE_ATTR_RE.test(cls) || JUNK_IMAGE_ATTR_RE.test(idAttr)) {
    return null;
  }
  if (siteName && alt && alt.toLowerCase().trim() === siteName.toLowerCase().trim()) {
    return null;
  }

  const wMatch = tag.match(/\bwidth=["']?(\d+)(?:px)?["']?/i);
  const hMatch = tag.match(/\bheight=["']?(\d+)(?:px)?["']?/i);
  const width = wMatch ? Number(wMatch[1]) : 0;
  const height = hMatch ? Number(hMatch[1]) : 0;
  if ((width > 0 && width < 180) || (height > 0 && height < 110)) {
    return null;
  }

  const srcsetMatch =
    tag.match(/\bdata-lazy-srcset=["']([^"']+)["']/i) ||
    tag.match(/\bdata-srcset=["']([^"']+)["']/i) ||
    tag.match(/\bsrcset=["']([^"']+)["']/i);
  const srcMatch =
    tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
    tag.match(/\bdata-original=["']([^"']+)["']/i) ||
    tag.match(/\bdata-src=["']([^"']+)["']/i) ||
    tag.match(/\bdata-full-url=["']([^"']+)["']/i) ||
    tag.match(/\bsrc=["']([^"']+)["']/i);

  let rawSrc = '';
  if (srcsetMatch?.[1]) {
    rawSrc = pickBestSrcFromSrcset(decodeEntities(srcsetMatch[1]));
  }
  if (!rawSrc && srcMatch?.[1]) {
    rawSrc = decodeEntities(srcMatch[1].trim());
  }
  if (!rawSrc) return null;

  const resolved = unwrapProxyImageUrl(rawSrc, pageUrl);
  if (!resolved || isLikelyJunkImageUrl(resolved)) return null;

  let score = 50;
  if (width >= 600) score += 30;
  else if (width >= 350) score += 15;
  if (height >= 350) score += 20;
  if (width > 0 && height > 0 && width / height >= 1.15 && width / height <= 2.4) score += 15;
  if (alt.length >= 10) score += 12;
  if (/\.(?:jpe?g|webp|avif)(\?|$)/i.test(resolved)) score += 10;
  if (/\.png(\?|$)/i.test(resolved)) score += 4;
  return { url: resolved, width, height, score };
}

function normalizeImgKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

function collectChromeImageUrls(html: string, pageUrl: string): Set<string> {
  const chromeUrls = new Set<string>();
  const chromeRegions = html.match(/<(header|footer|nav)\b[\s\S]*?<\/\1>/gi) || [];
  for (const region of chromeRegions) {
    const imgTags = region.match(/<img\b[^>]*>/gi) || [];
    for (const tag of imgTags) {
      const m =
        tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
        tag.match(/\bdata-src=["']([^"']+)["']/i) ||
        tag.match(/\bsrc=["']([^"']+)["']/i);
      if (m?.[1]) {
        const resolved = unwrapProxyImageUrl(decodeEntities(m[1].trim()), pageUrl);
        if (resolved) {
          chromeUrls.add(resolved);
          chromeUrls.add(normalizeImgKey(resolved));
        }
      }
    }
  }
  return chromeUrls;
}

function htmlToStructuredBlocks(
  mainHtml: string,
  pageUrl: string,
  siteName = '',
  chromeImageUrls?: Set<string>
): { blocks: Array<Record<string, unknown>>; images: ExtractedImage[]; bestImageUrl: string } {
  const blocks: Array<Record<string, unknown>> = [];
  const images: ExtractedImage[] = [];
  const seenImg = new Set<string>();
  let bestImageUrl = '';
  let bestImageScore = -1;

  const registerImg = (resolved: { url: string; score: number } | null, alt: string, caption: string) => {
    if (!resolved || !resolved.url) return;
    const src = resolved.url;
    if (chromeImageUrls && (chromeImageUrls.has(src) || chromeImageUrls.has(normalizeImgKey(src)))) {
      return;
    }
    const finalScore = resolved.score + (caption ? 15 : 0) + (images.length === 0 ? 10 : 0);
    if (finalScore > bestImageScore) {
      bestImageScore = finalScore;
      bestImageUrl = src;
    }
    if (!seenImg.has(src)) {
      seenImg.add(src);
      images.push({ url: src, alt, caption, sourceUrl: pageUrl });
    }
    blocks.push({ type: 'image', src, alt, ...(caption ? { caption } : {}) });
  };

  const tokenRe =
    /<(h[2-6])\b[^>]*>([\s\S]*?)<\/\1>|<figure\b[^>]*>([\s\S]*?)<\/figure>|<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>|<(ul|ol)\b[^>]*>([\s\S]*?)<\/\5>|<p\b[^>]*>([\s\S]*?)<\/p>|<img\b[^>]*>/gi;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(mainHtml)) !== null) {
    if (m[1]) {
      const level = Math.min(6, Math.max(2, Number(m[1].slice(1)) || 2));
      const text = stripTags(m[2]);
      if (text.length >= 2) blocks.push({ type: 'heading', level, text });
    } else if (m[3] !== undefined) {
      const figHtml = m[3];
      const imgTag = figHtml.match(/<img\b[^>]*>/i)?.[0] || '';
      const capMatch = figHtml.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
      const caption = capMatch ? stripTags(capMatch[1]) : '';
      if (imgTag) {
        const resolved = resolveImgUrlFromTag(imgTag, pageUrl, siteName);
        const alt = decodeEntities(imgTag.match(/\balt=["']([^"']*)["']/i)?.[1]?.trim() || '') || caption;
        registerImg(resolved, alt, caption);
      }
    } else if (m[4] !== undefined) {
      const text = stripTags(m[4]);
      if (text.length >= 8) blocks.push({ type: 'quote', text });
    } else if (m[5]) {
      const style = m[5].toLowerCase() === 'ol' ? 'ordered' : 'unordered';
      const items: string[] = [];
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let li: RegExpExecArray | null;
      while ((li = liRe.exec(m[6])) !== null) {
        const t = stripTags(li[1]);
        if (t) items.push(t);
      }
      if (items.length > 0) blocks.push({ type: 'list', style, items });
    } else if (m[7] !== undefined) {
      const pHtml = m[7];
      const innerImg = pHtml.match(/<img\b[^>]*>/i)?.[0];
      if (innerImg) {
        const resolved = resolveImgUrlFromTag(innerImg, pageUrl, siteName);
        const alt = decodeEntities(innerImg.match(/\balt=["']([^"']*)["']/i)?.[1]?.trim() || '');
        const pText = stripTags(pHtml);
        registerImg(resolved, alt, pText.length > 0 && pText.length < 180 ? pText : '');
        if (pText.length >= 180) blocks.push({ type: 'paragraph', text: pText });
      } else {
        const normalizedHtml = pHtml.replace(/<br\s*\/?>/gi, '\n');
        const text = decodeEntities(normalizedHtml.replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim());
        if (text.length >= 10) blocks.push({ type: 'paragraph', text });
      }
    } else {
      const resolved = resolveImgUrlFromTag(m[0], pageUrl, siteName);
      const alt = decodeEntities(m[0].match(/\balt=["']([^"']*)["']/i)?.[1]?.trim() || '');
      if (resolved && !seenImg.has(resolved.url)) {
        registerImg(resolved, alt, '');
      }
    }
  }

  return { blocks, images, bestImageUrl };
}

export function extractMainArticleFromHtml(html: string, pageUrl: string): ExtractedArticleData {
  const ld = extractJsonLdArticle(html);

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle =
    (typeof ld?.headline === 'string' && ld.headline.trim()) ||
    (h1Match ? stripTags(h1Match[1]) : '') ||
    extractMetaContent(html, ['og:title', 'twitter:title']) ||
    (titleTagMatch ? stripTags(titleTagMatch[1]) : '');
  const title = decodeEntities(rawTitle).replace(/\s*[|\-–—]\s*[^|\-–—]{2,40}$/, '').trim() || rawTitle.trim();

  const siteName =
    extractMetaContent(html, ['og:site_name']) ||
    new URL(pageUrl).hostname.replace(/^www\./, '');

  const metaDesc =
    (typeof ld?.description === 'string' && ld.description.trim()) ||
    extractMetaContent(html, ['og:description', 'description', 'twitter:description']);

  let author = '';
  if (ld?.author) {
    const a = Array.isArray(ld.author) ? ld.author[0] : ld.author;
    if (typeof a === 'string') author = a.trim();
    else if (a && typeof a === 'object' && typeof (a as Record<string, unknown>).name === 'string') {
      author = String((a as Record<string, unknown>).name).trim();
    }
  }
  if (!author) author = extractMetaContent(html, ['author', 'article:author']);

  let category = '';
  if (typeof ld?.articleSection === 'string') category = ld.articleSection.trim();
  else if (Array.isArray(ld?.articleSection) && typeof ld.articleSection[0] === 'string') {
    category = ld.articleSection[0].trim();
  }
  if (!category) category = extractMetaContent(html, ['article:section']);

  const tags: string[] = [];
  if (typeof ld?.keywords === 'string') {
    tags.push(...ld.keywords.split(',').map((s) => s.trim()).filter(Boolean));
  } else if (Array.isArray(ld?.keywords)) {
    tags.push(...ld.keywords.map((s) => String(s).trim()).filter(Boolean));
  }
  const tagMeta = extractMetaContent(html, ['article:tag', 'news_keywords']);
  if (tagMeta && tags.length === 0) {
    tags.push(...tagMeta.split(',').map((s) => s.trim()).filter(Boolean));
  }

  const publishedAt =
    (typeof ld?.datePublished === 'string' && ld.datePublished.trim()) ||
    extractMetaContent(html, ['article:published_time', 'og:updated_time', 'pubdate']);

  const chromeImageUrls = collectChromeImageUrls(html, pageUrl);

  let rawMetaFeatured = extractMetaContent(html, ['og:image', 'twitter:image', 'og:image:secure_url']);
  if (!rawMetaFeatured && ld?.image) {
    const imgObj = Array.isArray(ld.image) ? ld.image[0] : ld.image;
    if (typeof imgObj === 'string') rawMetaFeatured = imgObj;
    else if (imgObj && typeof imgObj === 'object' && typeof (imgObj as Record<string, unknown>).url === 'string') {
      rawMetaFeatured = String((imgObj as Record<string, unknown>).url);
    }
  }
  let featuredImageUrl = '';
  if (rawMetaFeatured) {
    const resolvedMeta = unwrapProxyImageUrl(rawMetaFeatured, pageUrl);
    const isChromeLogo =
      resolvedMeta && (chromeImageUrls.has(resolvedMeta) || chromeImageUrls.has(normalizeImgKey(resolvedMeta)));
    if (resolvedMeta && !isLikelyJunkImageUrl(resolvedMeta) && !isChromeLogo) {
      featuredImageUrl = resolvedMeta;
    }
  }

  const cleanedDoc = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  const candidateRules: Array<{ re: RegExp; bonus: number }> = [
    { re: /<div\b[^>]+class=["'][^"']*(?:elementor-widget-theme-post-content|wb-post-body-content)[^"']*["'][^>]*>/i, bonus: 600 },
    { re: /<(?:div|section|article)\b[^>]+itemprop=["']articleBody["'][^>]*>/i, bonus: 550 },
    {
      re: /<(?:div|section)\b[^>]+(?:class|id)=["'][^"']*(?:entry-content|post-content|post-body|article-content|article-body|detail-content|fck_detail|cms-body|singular-content|content-detail|article__body|main-content-body|news-content|news-detail|blog-content|content-post|single-content|story-body|ck-content|ql-editor|rich-text|prose)[^"']*["'][^>]*>/i,
      bonus: 420
    },
    { re: /<article\b[^>]*>/i, bonus: 250 },
    { re: /<main\b[^>]*>/i, bonus: 150 }
  ];

  let bestHtml = '';
  let bestScore = -1;
  for (const rule of candidateRules) {
    const matches = extractAllBalancedElements(cleanedDoc, rule.re);
    for (const cand of matches) {
      const score = scoreContentCandidate(cand, rule.bonus);
      if (score > bestScore) {
        bestScore = score;
        bestHtml = cand;
      }
    }
  }

  if (bestScore < 300) {
    const genericContainers = extractAllBalancedElements(
      cleanedDoc,
      /<(?:div|section)\b[^>]*(?:id=["']S:\d+["']|class=["'][^"']*(?:content|detail|body|post|article|news|text)[^"']*["'])[^>]*>/i
    );
    for (const cand of genericContainers) {
      const score = scoreContentCandidate(cand, 100);
      if (score > bestScore) {
        bestScore = score;
        bestHtml = cand;
      }
    }
  }

  const mainHtml = removeNoiseBlocks(bestHtml || cleanedDoc);
  const { blocks, images, bestImageUrl } = htmlToStructuredBlocks(mainHtml, pageUrl, siteName, chromeImageUrls);

  if (!featuredImageUrl && bestImageUrl) {
    featuredImageUrl = bestImageUrl;
  }
  if (featuredImageUrl && !images.some((im) => im.url === featuredImageUrl)) {
    images.unshift({ url: featuredImageUrl, alt: title, caption: '', sourceUrl: pageUrl });
  }

  // Extract YouTube video links and preserve original URLs
  const ytLinks: string[] = [];
  const seenYt = new Set<string>();
  const addYt = (rawUrl: string) => {
    let clean = decodeEntities((rawUrl || '').trim()).replace(/["'<>]+$/, '');
    if (!clean) return;
    if (clean.startsWith('//')) clean = `https:${clean}`;
    const embedM = clean.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{6,})/i);
    if (embedM) clean = `https://www.youtube.com/watch?v=${embedM[1]}`;
    if (!/https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/|youtu\.be\/)/i.test(clean)) return;
    if (!seenYt.has(clean)) {
      seenYt.add(clean);
      ytLinks.push(clean);
    }
  };
  let ytM: RegExpExecArray | null;
  const iframeYtRe = /<iframe\b[^>]*\b(?:src|data-src)=["']([^"']*(?:youtube(?:-nocookie)?\.com|youtu\.be)[^"']*)["'][^>]*>/gi;
  while ((ytM = iframeYtRe.exec(mainHtml)) !== null) addYt(ytM[1]);
  const anchorYtRe = /<a\b[^>]*\bhref=["']([^"']*(?:youtube\.com|youtu\.be)[^"']*)["'][^>]*>/gi;
  while ((ytM = anchorYtRe.exec(mainHtml)) !== null) addYt(ytM[1]);

  let text = blocks
    .map((b) => {
      if (b.type === 'list' && Array.isArray(b.items)) return (b.items as string[]).map((i) => `- ${i}`).join('\n');
      if (b.type === 'image') return '';
      return String(b.text || '');
    })
    .filter(Boolean)
    .join('\n\n');

  if (text.length < 150) {
    text = decodeEntities(
      mainHtml
        .replace(/<\/(p|h1|h2|h3|h4|h5|h6|li|blockquote|tr|div)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    );
  }

  for (const yt of ytLinks) {
    if (!text.includes(yt)) text += `\n\n[Video YouTube: ${yt}]`;
  }

  const firstPara = blocks.find((b) => b.type === 'paragraph' && String(b.text || '').length > 40);
  const excerpt = metaDesc || (firstPara ? String(firstPara.text).slice(0, 220) : text.slice(0, 220));

  return {
    title,
    excerpt,
    siteName,
    author,
    category,
    tags: tags.slice(0, 12),
    publishedAt,
    featuredImageUrl,
    text,
    blocks,
    images
  };
}
