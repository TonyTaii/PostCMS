import { jsonResponse } from './index.js';

const memoryStore = new Map();
const DRAFT_TTL_SECONDS = 900; // 15 minutes

async function verifyHmacToken(token, secret) {
  if (!token || !secret || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const sigBytes = base64UrlToBytes(sig);
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    new TextEncoder().encode(body)
  );
  if (!valid) return null;

  const decoded = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body)));
  if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
  return decoded;
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function handleSavePreviewDraft(request, env) {
  const token = request.headers.get('X-Preview-Token') || '';
  if (env.PREVIEW_SECRET) {
    const payload = await verifyHmacToken(token, env.PREVIEW_SECRET);
    if (!payload) return jsonResponse({ error: 'Invalid or expired preview token' }, 401);
  }

  const body = await request.json();
  if (!body.article || !body.siteId) {
    return jsonResponse({ error: 'article and siteId are required' }, 400);
  }

  const draftId = crypto.randomUUID();
  const record = JSON.stringify({
    siteId: body.siteId,
    article: body.article,
    createdAt: new Date().toISOString()
  });

  if (env.PREVIEW_KV) {
    await env.PREVIEW_KV.put(`draft:${draftId}`, record, { expirationTtl: DRAFT_TTL_SECONDS });
  } else {
    memoryStore.set(draftId, { record, expiresAt: Date.now() + DRAFT_TTL_SECONDS * 1000 });
  }

  return jsonResponse({ draftId, ttlSeconds: DRAFT_TTL_SECONDS }, 200, {
    'Cache-Control': 'no-store'
  });
}

export async function handleGetPreviewDraft(request, env, draftId) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || request.headers.get('X-Preview-Token') || '';

  if (env.PREVIEW_SECRET) {
    const payload = await verifyHmacToken(token, env.PREVIEW_SECRET);
    if (!payload) return jsonResponse({ error: 'Unauthorized preview token' }, 401);
  }

  let raw = null;
  if (env.PREVIEW_KV) {
    raw = await env.PREVIEW_KV.get(`draft:${draftId}`);
  } else {
    const hit = memoryStore.get(draftId);
    if (hit && hit.expiresAt > Date.now()) raw = hit.record;
  }

  if (!raw) {
    return jsonResponse({ error: 'Preview draft not found or expired' }, 404);
  }

  return new Response(raw, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Cache-Control': 'no-store'
    }
  });
}
