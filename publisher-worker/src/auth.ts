import { PublisherError } from './utils/errors.js';
import { hmacSha256Hex, timingSafeEqualHex } from './utils/hash.js';
import type { WorkerEnv } from './types.js';
import type { PublisherStore } from './services/store.js';

/**
 * Verifies HMAC-SHA256 authentication with timestamp skew check and replay-nonce protection.
 * Signature payload: `${timestamp}.${nonce}.${method}.${pathname}.${rawBody}`
 */
export async function verifyHmacRequest(
  request: Request,
  rawBody: string,
  env: WorkerEnv,
  store: PublisherStore
): Promise<void> {
  const secret = env.PUBLISHER_HMAC_SECRET;
  if (!secret || secret.length < 16) {
    throw new PublisherError('UNAUTHORIZED', 'Worker HMAC secret is not configured', 500, false);
  }

  const timestampStr = request.headers.get('X-Publisher-Timestamp') || '';
  const nonce = request.headers.get('X-Publisher-Nonce') || '';
  const signature = request.headers.get('X-Publisher-Signature') || '';

  if (!timestampStr || !nonce || !signature) {
    throw new PublisherError('UNAUTHORIZED', 'Missing HMAC authentication headers', 401, false);
  }

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp)) {
    throw new PublisherError('UNAUTHORIZED', 'Invalid X-Publisher-Timestamp header', 401, false);
  }

  const maxSkew = Number(env.ALLOWED_TIMESTAMP_SKEW_SECONDS || '300');
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - timestamp) > maxSkew) {
    throw new PublisherError('UNAUTHORIZED', 'Request timestamp outside allowed window', 401, false);
  }

  const url = new URL(request.url);
  const signingInput = `${timestampStr}.${nonce}.${request.method.toUpperCase()}.${url.pathname}.${rawBody}`;
  const expectedSig = await hmacSha256Hex(signingInput, secret);

  if (!timingSafeEqualHex(signature.toLowerCase(), expectedSig.toLowerCase())) {
    throw new PublisherError('UNAUTHORIZED', 'Invalid HMAC signature', 401, false);
  }

  // Replay protection: reject if nonce was already consumed within window
  const accepted = await store.consumeNonce(nonce, nowSec + maxSkew);
  if (!accepted) {
    throw new PublisherError('REPLAY_DETECTED', 'Duplicate request nonce (replay rejected)', 409, false);
  }
}
