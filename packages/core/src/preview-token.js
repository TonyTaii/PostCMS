import crypto from 'node:crypto';

/**
 * Short-lived HMAC-SHA256 preview tokens.
 * Format: base64url(payload).base64url(hmacSha256(base64url(payload), secret))
 */

export function createPreviewToken(payload, secret, ttlSeconds = 900) {
  if (!secret || secret.length < 16) {
    throw new Error('Preview secret must be at least 16 characters.');
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyPreviewToken(token, secret) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'Malformed preview token' };
  }
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false, reason: 'Invalid token signature' };
  }
  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: 'Preview token expired' };
    }
    return { valid: true, payload: decoded };
  } catch {
    return { valid: false, reason: 'Corrupted token payload' };
  }
}
