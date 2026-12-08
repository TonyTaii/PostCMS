import { handleExtract } from './extract.js';
import { handleMediaProcess } from './media.js';
import { handleSavePreviewDraft, handleGetPreviewDraft } from './preview.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Health check
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ status: 'ok', service: 'postcms-newsroom-worker' }, 200);
    }

    // Optional Bearer token check for CMS-to-Worker calls (GET /preview/draft/:id uses HMAC token)
    const isPublicPreviewRead = request.method === 'GET' && url.pathname.startsWith('/preview/draft/');
    if (!isPublicPreviewRead && env.WORKER_AUTH_TOKEN) {
      const auth = request.headers.get('Authorization') || '';
      if (auth !== `Bearer ${env.WORKER_AUTH_TOKEN}`) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
    }

    try {
      if (request.method === 'POST' && url.pathname === '/extract') {
        return await handleExtract(request);
      }
      if (request.method === 'POST' && url.pathname === '/media/process') {
        return await handleMediaProcess(request);
      }
      if (request.method === 'POST' && url.pathname === '/preview/draft') {
        return await handleSavePreviewDraft(request, env);
      }
      if (request.method === 'GET' && url.pathname.startsWith('/preview/draft/')) {
        const draftId = url.pathname.replace('/preview/draft/', '').trim();
        return await handleGetPreviewDraft(request, env, draftId);
      }
      return jsonResponse({ error: 'Not found' }, 404);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Internal error' }, 500);
    }
  }
};

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders
    }
  });
}

export function assertSsrfSafeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('Only http/https protocols are allowed.');
  }
  const host = parsed.hostname.toLowerCase();
  const blocked = [
    /^localhost$/,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^0\.0\.0\.0$/,
    /^::1$/,
    /^\[::1\]$/,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /\.local$/,
    /\.internal$/
  ];
  if (blocked.some((re) => re.test(host))) {
    throw new Error(`SSRF protection blocked private host: ${host}`);
  }
  return parsed.toString();
}
