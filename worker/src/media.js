import { assertSsrfSafeUrl, jsonResponse } from './index.js';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function handleMediaProcess(request) {
  const body = await request.json();
  const sourceUrl = assertSsrfSafeUrl(body.url);
  const format = body.format === 'jpeg' ? 'jpeg' : 'webp';
  const maxWidth = Math.min(2400, Math.max(320, Number(body.maxWidth) || 1600));
  const quality = Math.min(95, Math.max(50, Number(body.quality) || 82));

  // Leverage Cloudflare Image Resizing when deployed on CF zone; safely falls back to direct fetch
  const resp = await fetch(sourceUrl, {
    cf: {
      image: {
        width: maxWidth,
        fit: 'scale-down',
        quality,
        format
      }
    }
  });

  if (!resp.ok) {
    return jsonResponse({ error: `Failed to fetch image (HTTP ${resp.status})` }, 502);
  }

  const contentType = (resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
  if (!contentType.startsWith('image/')) {
    return jsonResponse({ error: `URL did not return an image (got ${contentType})` }, 400);
  }

  const buf = await resp.arrayBuffer();
  if (buf.byteLength > MAX_IMAGE_BYTES) {
    return jsonResponse({ error: `Image exceeds ${MAX_IMAGE_BYTES} byte limit` }, 413);
  }

  const extension = contentType.includes('webp')
    ? 'webp'
    : contentType.includes('png')
      ? 'png'
      : contentType.includes('avif')
        ? 'avif'
        : 'jpg';

  return jsonResponse({
    ok: true,
    processedUrl: sourceUrl,
    mimeType: contentType,
    extension,
    byteLength: buf.byteLength,
    width: maxWidth,
    height: null
  });
}
