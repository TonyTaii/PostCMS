import { assertSsrfSafeUrl, jsonResponse } from './index.js';

/**
 * Main-Article-Only Extractor for Cloudflare Worker.
 * Isolates primary article container and strips related/sub-article boxes, sidebars, headers, footers, and ads.
 */
export async function handleExtract(request) {
  const body = await request.json();
  const targetUrl = assertSsrfSafeUrl(body.url);

  const resp = await fetch(targetUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    }
  });
  if (!resp.ok) {
    return jsonResponse({ error: `Upstream returned HTTP ${resp.status}` }, 502);
  }

  const html = await resp.text();
  const titleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogSiteMatch = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);

  let working = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside|iframe|form|button)[\s\S]*?<\/(?:nav|header|footer|aside|iframe|form|button)>/gi, ' ');

  const containerPatterns = [
    /<(?:div|section)[^>]+class=["'][^"']*(?:elementor-widget-theme-post-content|elementor-widget-post-content|wp-block-post-content)[^"']*["'][^>]*>/i,
    /<(?:div|article|section)[^>]+(?:class|id)=["'][^"']*(?:detail-content|contentdetail|fck_detail|singular-content|detail__content|article-content|article__body|cms-body|main-detail|entry-content|post-content|story-body|article-body|single-post-content|post-body)[^"']*["'][^>]*>/i,
    /<main\b[^>]*>/i
  ];

  let scope = '';
  for (const re of containerPatterns) {
    const m = re.exec(working);
    if (m) {
      const tagName = (m[0].match(/^<([a-z0-9]+)/i)?.[1] || 'div').toLowerCase();
      const extracted = extractBalanced(working, m.index, tagName);
      if (extracted && extracted.length > 250) {
        scope = extracted;
        break;
      }
    }
  }
  if (!scope) {
    const artRe = /<article\b([^>]*)>/gi;
    let am;
    while ((am = artRe.exec(working)) !== null) {
      if (/(?:grid-item|post-card|related|teaser|card-item)/i.test(am[1])) continue;
      const extracted = extractBalanced(working, am.index, 'article');
      if (extracted && extracted.length > 250) {
        scope = extracted;
        break;
      }
    }
  }
  if (!scope) scope = working;

  // Strip related/sub-article boxes inside main container
  const noiseRe = /<(div|section|aside|ul|p|table)\b[^>]*(?:(?:class|id)=["'][^"']*(?:related|relate|tin-lien-quan|tinlienquan|box-tin|more-news|recommend|suggest|comment|sidebar|widget-posts|elementor-posts-container|banner|advert|ads-|ad-|social|share|breadcrumb|tag-list|tags|author-box|newsletter|link-content-footer)[^"']*["']|type=["'](?:RelatedOneNews|RelatedNewsBox|RelatedNews|ReadMore)["'])[^>]*>/gi;
  for (let i = 0; i < 40; i++) {
    noiseRe.lastIndex = 0;
    const m = noiseRe.exec(scope);
    if (!m) break;
    const block = extractBalanced(scope, m.index, m[1].toLowerCase());
    if (!block) break;
    scope = scope.slice(0, m.index) + ' ' + scope.slice(m.index + block.length);
  }

  const images = [];
  const seen = new Set();
  const imgRegex = /<img\b[^>]*>/gi;
  let match;
  while ((match = imgRegex.exec(scope)) !== null && images.length < 15) {
    const tag = match[0];
    const srcMatch =
      tag.match(/\bdata-original=["']([^"']+)["']/i) ||
      tag.match(/\bdata-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
      tag.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcMatch) continue;
    try {
      const resolved = new URL(srcMatch[1].trim(), targetUrl).toString();
      if (!/^https?:\/\//i.test(resolved) || seen.has(resolved)) continue;
      if (/(?:^|[\/_.-])(?:logo|icon|avatar|sprite|spacer|blank|loading|pixel|tracking|favicon|banner|ads?|button|share|1x1)(?:[\/_.-]|$)|\.svg(?:\?|$)/i.test(resolved)) continue;
      seen.add(resolved);
      const altMatch = tag.match(/\balt=["']([^"']*)["']/i);
      images.push({ url: resolved, alt: altMatch ? altMatch[1].trim() : '' });
    } catch {
      // skip invalid image URL
    }
  }

  const text = scope
    .replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote|figcaption)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return jsonResponse({
    url: targetUrl,
    title: titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '',
    siteName: ogSiteMatch ? ogSiteMatch[1].trim() : new URL(targetUrl).hostname.replace(/^www\./, ''),
    text,
    images
  });
}

function extractBalanced(html, startIdx, tagName) {
  const tagRe = new RegExp(`<(/?)${tagName}(?:\\s[^>]*)?>`, 'gi');
  tagRe.lastIndex = startIdx;
  let depth = 0;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[1] === '/') {
      depth--;
      if (depth === 0) return html.slice(startIdx, tagRe.lastIndex);
    } else {
      depth++;
    }
  }
  return html.slice(startIdx, Math.min(html.length, startIdx + 60000));
}
