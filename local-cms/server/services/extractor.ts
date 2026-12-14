import { getArticle, updateArticleFields } from '../db.js';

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

export async function extractSourceForArticle(websiteId: string, articleId: string) {
  const row = getArticle(websiteId, articleId);
  if (!row) throw new Error(`Không tìm thấy bài viết ${articleId}`);
  const url = assertSafeUrl(row.source_url).toString();

  updateArticleFields(websiteId, articleId, { processing_status: 'extracting', error_message: '' });

  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml'
      }
    });
    if (!resp.ok) throw new Error(`Tải trang nguồn thất bại (HTTP ${resp.status})`);
    const html = await resp.text();
    const extracted = extractMainArticleFromHtml(html, url);

    const firstImg = extracted.images[0] || null;
    updateArticleFields(websiteId, articleId, {
      processing_status: 'extracted',
      extracted_text: extracted.text.slice(0, 40000),
      source_attribution_json: JSON.stringify({
        name: row.source_name || extracted.siteName,
        url,
        type: row.source_type || 'article'
      }),
      candidate_images_json: JSON.stringify(extracted.images),
      original_image_url: row.original_image_url || (firstImg ? firstImg.url : ''),
      image_alt: row.image_alt || (firstImg ? firstImg.alt : ''),
      title: row.title || extracted.title,
      error_message: ''
    });

    return {
      title: extracted.title,
      textLength: extracted.text.length,
      imageCount: extracted.images.length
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
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function extractBalancedElement(html: string, startRegex: RegExp): string {
  const m = startRegex.exec(html);
  if (!m) return '';
  const openTagMatch = m[0].match(/^<([a-z0-9]+)/i);
  if (!openTagMatch) return '';
  const tagName = openTagMatch[1].toLowerCase();
  const tagRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = m.index;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    if (match[0].startsWith('</')) {
      depth--;
      if (depth <= 0) return html.slice(m.index, tagRe.lastIndex);
    } else if (!match[0].endsWith('/>')) {
      depth++;
    }
  }
  return '';
}

function extractMainArticleFromHtml(html: string, pageUrl: string) {
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) : '';

  const ogSite = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
  const siteName = ogSite ? decodeEntities(ogSite[1]) : new URL(pageUrl).hostname.replace(/^www\./, '');

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(header|footer|nav|aside|form)[\s\S]*?<\/\1>/gi, ' ');

  // Prioritize Elementor, WordPress Gutenberg, and semantic main-content containers
  const selectors = [
    /<div[^>]+class=["'][^"']*elementor-widget-theme-post-content[^"']*["'][^>]*>/i,
    /<div[^>]+class=["'][^"']*(?:entry-content|post-content|article-content|article-body|detail-content|fck_detail|cms-body)[^"']*["'][^>]*>/i,
    /<main\b[^>]*>/i,
    /<article\b[^>]*>/i
  ];

  let mainHtml = '';
  for (const sel of selectors) {
    const candidate = extractBalancedElement(cleaned, sel);
    if (candidate && candidate.replace(/<[^>]+>/g, '').trim().length > 200) {
      mainHtml = candidate;
      break;
    }
  }
  if (!mainHtml) mainHtml = cleaned;

  // Strip related/recommended post widgets inside mainHtml
  mainHtml = mainHtml.replace(
    /<(div|section)[^>]+class=["'][^"']*(?:related|recommend|most-read|tin-lien-quan|bai-viet-lien-quan|sidebar|comment|share|social)[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi,
    ' '
  );

  // Extract ordered images strictly from mainHtml
  const images: ExtractedImage[] = [];
  const seen = new Set<string>();
  const imgRe = /<img\b[^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  while ((imgMatch = imgRe.exec(mainHtml)) !== null) {
    const tag = imgMatch[0];
    const srcMatch =
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-src=["']([^"']+)["']/i) ||
      tag.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcMatch) continue;
    let rawSrc = srcMatch[1].trim();
    if (!rawSrc || rawSrc.startsWith('data:') || rawSrc.endsWith('.svg')) continue;
    try {
      rawSrc = new URL(rawSrc, pageUrl).toString();
    } catch {
      continue;
    }
    if (/(?:logo|icon|avatar|emoji|spinner|loading|banner-ad|\/ads\/|doubleclick)/i.test(rawSrc)) continue;
    if (seen.has(rawSrc)) continue;
    seen.add(rawSrc);

    const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
    images.push({
      url: rawSrc,
      alt: altMatch ? decodeEntities(altMatch[1].trim()) : '',
      caption: '',
      sourceUrl: pageUrl
    });
  }

  // Extract YouTube video links (from <iframe>, <a href>, or raw text) and keep original URLs
  const ytLinks: string[] = [];
  const seenYt = new Set<string>();
  const addYt = (rawUrl: string) => {
    let clean = decodeEntities((rawUrl || '').trim()).replace(/["'<>]+$/, '');
    if (!clean) return;
    if (clean.startsWith('//')) clean = `https:${clean}`;
    const embedM = clean.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{6,})/i);
    if (embedM) {
      clean = `https://www.youtube.com/watch?v=${embedM[1]}`;
    }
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

  const rawYtRe = /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s<"']+|shorts\/[^\s<"']+|embed\/[^\s<"']+)|youtu\.be\/[^\s<"']+)/gi;
  while ((ytM = rawYtRe.exec(mainHtml)) !== null) addYt(ytM[0]);

  // Extract readable text preserving paragraph breaks
  let text = decodeEntities(
    mainHtml
      .replace(/<\/(p|h1|h2|h3|h4|h5|h6|li|blockquote|tr|div)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );

  for (const yt of ytLinks) {
    if (!text.includes(yt)) {
      text += `\n\n[Video YouTube: ${yt}]`;
    }
  }

  return { title, siteName, text, images };
}
