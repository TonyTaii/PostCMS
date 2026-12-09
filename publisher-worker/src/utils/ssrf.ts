import { PublisherError } from './errors.js';

const BLOCKED_HOST_PATTERNS: RegExp[] = [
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
  /\.internal$/i,
  /\.localhost$/i
];

export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new PublisherError('SSRF_BLOCKED', `Invalid URL format: ${rawUrl}`, 400, false);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new PublisherError('SSRF_BLOCKED', `Disallowed URL protocol: ${parsed.protocol}`, 400, false);
  }

  // Strip IPv6 brackets from URL.hostname (e.g. "[fe80::1]" -> "fe80::1")
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  for (const pattern of BLOCKED_HOST_PATTERNS) {
    if (pattern.test(host)) {
      throw new PublisherError('SSRF_BLOCKED', `Blocked private or internal host: ${host}`, 400, false);
    }
  }
  return parsed;
}

export interface DetectedImageType {
  mimeType: 'image/webp' | 'image/jpeg' | 'image/png' | 'image/gif' | 'image/avif';
  extension: 'webp' | 'jpg' | 'png' | 'gif' | 'avif';
}

/**
 * Verifies real image binary magic bytes instead of trusting upstream Content-Type headers.
 * Rejects HTML, SVG, scripts, or executables disguised as images.
 */
export function detectImageMagicBytes(bytes: Uint8Array): DetectedImageType | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // GIF: GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: 'image/gif', extension: 'gif' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  // AVIF: ....ftypavif / ftypavis
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    (bytes[11] === 0x66 || bytes[11] === 0x73)
  ) {
    return { mimeType: 'image/avif', extension: 'avif' };
  }

  return null;
}

/**
 * Fetches an external URL while validating EVERY redirect hop against SSRF rules.
 */
export async function fetchWithSafeRedirects(
  initialUrl: string,
  fetcher: typeof fetch = fetch,
  maxRedirects = 3
): Promise<Response> {
  let currentUrl = assertSafeExternalUrl(initialUrl).toString();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const resp = await fetcher(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'PostCMS-StaticPublisher-Worker/1.0' }
    });
    if (resp.status >= 300 && resp.status < 400) {
      const location = resp.headers.get('Location');
      if (!location) {
        throw new PublisherError('IMAGE_DOWNLOAD_ERROR', 'Redirect without Location header', 502, true);
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = assertSafeExternalUrl(nextUrl).toString();
      continue;
    }
    return resp;
  }
  throw new PublisherError('IMAGE_DOWNLOAD_ERROR', 'Too many redirects while downloading image', 502, false);
}
