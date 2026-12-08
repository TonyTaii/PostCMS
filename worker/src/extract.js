import { assertSsrfSafeUrl, jsonResponse } from './index.js';

export async function handleExtract(request) {
  const body = await request.json();
  const targetUrl = assertSsrfSafeUrl(body.url);

  const resp = await fetch(targetUrl, {
    redirect: 'follow',
    headers: { 'User-Agent': 'PostCMS-Newsroom-Extractor/1.0' }
  });
  if (!resp.ok) {
    return jsonResponse({ error: `Upstream returned HTTP ${resp.status}` }, 502);
  }

  const html = await resp.text();
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogSiteMatch = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i);

  // Strip non-content elements (scripts, styles, navigation, ads, footers)
  const mainMatch = html.match(/<article[\s\S]*?<\/article>/i) || html.match(/<main[\s\S]*?<\/main>/i);
  const scope = mainMatch ? mainMatch[0] : html;
  const cleaned = scope
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside|noscript|iframe|form)[\s\S]*?<\/(?:nav|header|footer|aside|noscript|iframe|form)>/gi, ' ');

  const text = cleaned
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{2,}/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  const images = [];
  const imgRegex = /<img[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = imgRegex.exec(scope)) !== null && images.length < 10) {
    try {
      const resolved = new URL(match[1], targetUrl).toString();
      if (/^https?:\/\//i.test(resolved)) {
        const altMatch = match[0].match(/alt=["']([^"']*)["']/i);
        images.push({ url: resolved, alt: altMatch ? altMatch[1] : '' });
      }
    } catch {
      // skip invalid image URL
    }
  }

  return jsonResponse({
    url: targetUrl,
    title: titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '',
    siteName: ogSiteMatch ? ogSiteMatch[1].trim() : new URL(targetUrl).hostname.replace(/^www\./, ''),
    text,
    images
  });
}
