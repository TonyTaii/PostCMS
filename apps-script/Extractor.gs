/**
 * Module B.1 — Main-Article-Only Source Extraction (Project-Tab Aware, SSRF-safe).
 * Extracts ONLY the primary article body text and primary article images in order,
 * stripping navigation, headers, footers, sidebars, ads, and related/sub-article boxes.
 */

function extractSourceForArticle_(projectSheet, articleId) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article ID "' + articleId + '" not found in ' + projectSheet.getName() + '.');

  const sourceUrl = validateExternalUrl_(row['Source URL']);
  upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
    'Processing Status': 'extracting',
    'Error Message': ''
  });

  try {
    const settings = getSettings_();
    let extracted;

    if (settings.workerBaseUrl) {
      const headers = {};
      const workerToken = getSecret_(SECRET_KEYS.WORKER_AUTH_TOKEN);
      if (workerToken) headers['Authorization'] = 'Bearer ' + workerToken;

      const resp = fetchWithRetry_(settings.workerBaseUrl + '/extract', {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({ url: sourceUrl })
      });
      if (resp.getResponseCode() !== 200) {
        throw new Error('Worker extraction failed (HTTP ' + resp.getResponseCode() + '): ' + resp.getContentText().slice(0, 200));
      }
      extracted = JSON.parse(resp.getContentText());
    } else {
      extracted = extractMainArticleHtml_(sourceUrl);
    }

    const cleanText = String(extracted.text || '').slice(0, 45000);
    const images = Array.isArray(extracted.images) ? extracted.images.slice(0, 15) : [];
    const primaryImg = images[0] || null;

    const updates = {
      'Source Name': extracted.siteName || row['Source Name'],
      'Processing Status': 'extracted',
      'Extracted Text': cleanText,
      'Error Message': '',
      'Candidate / Gallery Images (JSON)': JSON.stringify(images, null, 2)
    };

    if (primaryImg) {
      updates['Original Image URL'] = primaryImg.url || '';
      if (!row['Image Alt Text']) updates['Image Alt Text'] = primaryImg.alt || '';
      if (!row['Image Caption']) updates['Image Caption'] = primaryImg.caption || '';
    }

    upsertRowByColumn_(projectSheet, 'Article ID', articleId, updates);

    return { textLength: cleanText.length, imageCount: images.length };
  } catch (err) {
    upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
      'Processing Status': 'error',
      'Error Message': err.message
    });
    throw err;
  }
}

/**
 * Isolates the main article container and strips all related/sub-article boxes,
 * sidebars, headers, footers, ads, and non-article images.
 */
function extractMainArticleHtml_(sourceUrl) {
  const resp = fetchWithRetry_(sourceUrl, {
    method: 'get',
    followRedirects: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    }
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Failed to fetch source URL (HTTP ' + resp.getResponseCode() + ').');
  }
  const html = resp.getContentText();

  const titleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities_(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  const ogSiteMatch = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);
  const hostMatch = sourceUrl.match(/^https?:\/\/([^\/]+)/i);
  const siteName = ogSiteMatch ? decodeHtmlEntities_(ogSiteMatch[1].trim()) : (hostMatch ? hostMatch[1].replace(/^www\./, '') : '');

  // Step 1: Remove scripts, styles, nav, header, footer, aside, comments, forms globally
  let working = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside|iframe|form|button)[\s\S]*?<\/(?:nav|header|footer|aside|iframe|form|button)>/gi, ' ');

  // Step 2: Isolate the main article container using balanced tag extraction
  const mainContainer = extractBestMainContainer_(working) || working;

  // Step 3: Strip related-news / sub-article / ads / share / tag / author / comment blocks INSIDE the container
  const cleanedMain = stripNoiseBlocks_(mainContainer);

  // Step 4: Extract ordered main-article images (skip icons, logos, trackers, related thumbs)
  const images = extractMainArticleImages_(cleanedMain, sourceUrl);

  // Step 5: Convert cleaned main article HTML to clean readable text (preserving paragraph breaks)
  const text = cleanedMain
    .replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote|figcaption)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const decodedText = decodeHtmlEntities_(text);
  const finalText = title ? (title + '\n\n' + decodedText) : decodedText;

  return {
    title: title,
    siteName: siteName,
    text: finalText,
    images: images
  };
}

/**
 * Finds the primary article body container by matching common semantic/CMS selectors
 * (Vietnamese & international news sites: CafeF, VnExpress, DanTri, TuoiTre, WordPress, etc.)
 * using balanced nested-tag counting so the entire article body is captured accurately.
 */
function extractBestMainContainer_(html) {
  const containerPatterns = [
    // WordPress Elementor & Gutenberg main post body
    /<(?:div|section)[^>]+class=["'][^"']*(?:elementor-widget-theme-post-content|elementor-widget-post-content|wp-block-post-content)[^"']*["'][^>]*>/i,
    // Vietnamese & international news portals (CafeF/VCCorp, VnExpress, DanTri, TuoiTre, ThanhNien, Znews, WordPress)
    /<(?:div|article|section)[^>]+(?:class|id)=["'][^"']*(?:detail-content|contentdetail|fck_detail|singular-content|detail__content|article-content|article__body|cms-body|main-detail|entry-content|post-content|story-body|article-body|single-post-content|post-body)[^"']*["'][^>]*>/i,
    /<main\b[^>]*>/i
  ];

  for (let p = 0; p < containerPatterns.length; p++) {
    const match = containerPatterns[p].exec(html);
    if (match) {
      const startIdx = match.index;
      const tagMatch = match[0].match(/^<([a-z0-9]+)/i);
      const tagName = tagMatch ? tagMatch[1].toLowerCase() : 'div';
      const extracted = extractBalancedElement_(html, startIdx, tagName);
      if (extracted && extracted.length > 250) {
        return extracted;
      }
    }
  }

  // Fallback to <article> ONLY if it is not a small related/grid card item
  const articleRe = /<article\b([^>]*)>/gi;
  let artMatch;
  while ((artMatch = articleRe.exec(html)) !== null) {
    if (/(?:grid-item|post-card|related|teaser|card-item)/i.test(artMatch[1])) continue;
    const extracted = extractBalancedElement_(html, artMatch.index, 'article');
    if (extracted && extracted.length > 250) {
      return extracted;
    }
  }
  return '';
}

function extractBalancedElement_(html, startIdx, tagName) {
  const openRe = new RegExp('<' + tagName + '(?:\\s|>)', 'gi');
  const closeRe = new RegExp('</' + tagName + '\\s*>', 'gi');
  const tagRe = new RegExp('<(/?)' + tagName + '(?:\\s[^>]*)?>', 'gi');
  tagRe.lastIndex = startIdx;

  let depth = 0;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[1] === '/') {
      depth--;
      if (depth === 0) {
        return html.slice(startIdx, tagRe.lastIndex);
      }
    } else {
      depth++;
    }
  }
  return html.slice(startIdx, Math.min(html.length, startIdx + 60000));
}

/**
 * Removes sub-articles, related-news widgets, ads, comments, social share bars, and tags
 * that appear inside the main article container.
 */
function stripNoiseBlocks_(html) {
  let out = html;
  const noiseOpenRe = /<(div|section|aside|ul|p|table)\b[^>]*(?:(?:class|id)=["'][^"']*(?:related|relate|tin-lien-quan|tinlienquan|box-tin|more-news|recommend|suggest|comment|sidebar|widget-posts|elementor-posts-container|banner|advert|ads-|ad-|social|share|breadcrumb|tag-list|tags|author-box|newsletter|link-content-footer|box-embed-video-related|VCSortableInPreviewMode[^>]*Related)[^"']*["']|type=["'](?:RelatedOneNews|RelatedNewsBox|RelatedNews|ReadMore)["'])[^>]*>/gi;

  // Iteratively strip matching balanced blocks
  let safety = 0;
  while (safety < 40) {
    noiseOpenRe.lastIndex = 0;
    const m = noiseOpenRe.exec(out);
    if (!m) break;
    const tagName = m[1].toLowerCase();
    const block = extractBalancedElement_(out, m.index, tagName);
    if (!block) break;
    out = out.slice(0, m.index) + ' ' + out.slice(m.index + block.length);
    safety++;
  }
  return out;
}

function extractMainArticleImages_(mainHtml, sourceUrl) {
  const images = [];
  const seen = {};
  const originMatch = sourceUrl.match(/^(https?:\/\/[^\/]+)/i);
  const origin = originMatch ? originMatch[1] : '';

  const imgRegex = /<img\b[^>]*>/gi;
  let match;
  while ((match = imgRegex.exec(mainHtml)) !== null && images.length < 15) {
    const tag = match[0];
    // Prefer lazy-loaded full-res attributes over placeholder src
    const srcMatch =
      tag.match(/\bdata-original=["']([^"']+)["']/i) ||
      tag.match(/\bdata-src=["']([^"']+)["']/i) ||
      tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
      tag.match(/\bsrc=["']([^"']+)["']/i);
    if (!srcMatch) continue;

    let rawUrl = decodeHtmlEntities_(srcMatch[1].trim());
    if (!rawUrl || rawUrl.indexOf('data:') === 0) continue;
    if (rawUrl.indexOf('//') === 0) rawUrl = 'https:' + rawUrl;
    else if (rawUrl.indexOf('/') === 0 && origin) rawUrl = origin + rawUrl;
    if (!/^https?:\/\//i.test(rawUrl)) continue;

    // Filter out icons, logos, avatars, sprites, trackers, SVG, and ads (use boundary-safe matching so "uploads" is never matched)
    if (/(?:^|[\/_.-])(?:logo|icon|avatar|sprite|spacer|blank|loading|pixel|tracking|favicon|banner|ads?|button|share|1x1)(?:[\/_.-]|$)|\.svg(?:\?|$)/i.test(rawUrl)) {
      continue;
    }

    // Filter out tiny explicit width/height icons (< 120px)
    const wMatch = tag.match(/\bwidth=["']?(\d+)/i);
    const hMatch = tag.match(/\bheight=["']?(\d+)/i);
    if ((wMatch && Number(wMatch[1]) > 0 && Number(wMatch[1]) < 120) ||
        (hMatch && Number(hMatch[1]) > 0 && Number(hMatch[1]) < 80)) {
      continue;
    }

    if (seen[rawUrl]) continue;
    seen[rawUrl] = true;

    const altMatch = tag.match(/\balt=["']([^"']*)["']/i) || tag.match(/\btitle=["']([^"']*)["']/i);
    const alt = altMatch ? decodeHtmlEntities_(altMatch[1].trim()) : '';

    // Check nearby caption within next 350 chars (figcaption or PhotoCMS_Caption)
    const afterSnippet = mainHtml.slice(match.index + tag.length, match.index + tag.length + 350);
    const capMatch =
      afterSnippet.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i) ||
      afterSnippet.match(/<(?:div|p)[^>]+class=["'][^"']*(?:caption|PhotoCMS_Caption|Image_Caption)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/i);
    const caption = capMatch
      ? decodeHtmlEntities_(capMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
      : '';

    images.push({
      url: rawUrl,
      alt: alt,
      caption: caption
    });
  }

  return images;
}

function decodeHtmlEntities_(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, function (_, num) { return String.fromCharCode(Number(num)); });
}
