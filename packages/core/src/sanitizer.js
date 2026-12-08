/**
 * Sanitization, URL safety (SSRF/XSS prevention), and slug utilities.
 */

const UNSAFE_PATTERNS = [
  /<\s*script\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*style\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i
];

const RAW_HTML_TAG_PATTERN = /<\/?(?:div|span|section|article|header|footer|nav|aside|table|tr|td|p|h[1-6]|img|a|link|meta|form|input|button)\b[^>]*>/i;

const PRIVATE_IP_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^\[::1\]$/,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /\.local$/i,
  /\.internal$/i
];

export const ALLOWED_EMBED_PROVIDERS = new Set([
  'youtube',
  'vimeo',
  'x',
  'twitter',
  'instagram',
  'tiktok',
  'spotify',
  'codepen'
]);

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function detectUnsafeMarkup(text) {
  if (typeof text !== 'string' || !text) return null;
  for (const pattern of UNSAFE_PATTERNS) {
    if (pattern.test(text)) {
      return `Unsafe executable or script pattern detected (${pattern.source})`;
    }
  }
  if (RAW_HTML_TAG_PATTERN.test(text)) {
    return 'Raw presentation HTML tags are not allowed inside structured content blocks';
  }
  return null;
}

export function isSafeUrl(url, { allowRelative = false, allowHttp = false } = {}) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript|data):/i.test(trimmed)) return false;

  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return !/[<>"'`]/.test(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    const allowedProtocols = allowHttp ? ['https:', 'http:'] : ['https:'];
    if (!allowedProtocols.includes(parsed.protocol)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSsrfSafeExternalUrl(url) {
  if (!isSafeUrl(url, { allowRelative: false, allowHttp: true })) return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    for (const pattern of PRIVATE_IP_PATTERNS) {
      if (pattern.test(host)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function slugify(input) {
  if (!input) return '';
  return String(input)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 160);
}

export function stripHtmlTags(input) {
  if (!input) return '';
  return String(input)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
