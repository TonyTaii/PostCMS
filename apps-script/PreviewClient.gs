/**
 * Module F — Authenticated Website Preview Client (Project-Tab Aware).
 * Generates a short-lived HMAC-SHA256 token and sends the Draft JSON to the Worker/Website Preview Adapter.
 * Renders using the target website's REAL template (Next.js or Static); Draft is never public or indexed.
 */

function requestWebsitePreview_(projectSheet, websiteId, articleId) {
  const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId);
  if (!site) throw new Error('Website "' + websiteId + '" not found in WEBSITES sheet.');

  const previewBaseUrl = String(site['Preview URL'] || '').trim().replace(/\/+$/, '');
  if (!previewBaseUrl) {
    throw new Error('Website "' + websiteId + '" chưa cấu hình Preview URL trong sheet WEBSITES.');
  }

  const secret = getSecret_(SECRET_KEYS.PREVIEW_SECRET);
  if (!secret || secret.length < 16) {
    throw new Error('Preview HMAC Secret (tối thiểu 16 ký tự) phải được cấu hình trong Settings.');
  }

  const settings = getSettings_();
  const draftArticle = buildUniversalJsonFromProjectSheet_(projectSheet, articleId, site);
  draftArticle.status = 'draft';
  draftArticle.seo.robots = Object.assign({}, draftArticle.seo.robots, { index: false, follow: false });

  const token = signPreviewToken_({ articleId: articleId, siteId: websiteId }, secret, 900);
  let previewUrl = '';

  if (settings.workerBaseUrl) {
    const headers = { 'X-Preview-Token': token };
    const workerToken = getSecret_(SECRET_KEYS.WORKER_AUTH_TOKEN);
    if (workerToken) headers['Authorization'] = 'Bearer ' + workerToken;

    const resp = fetchWithRetry_(settings.workerBaseUrl + '/preview/draft', {
      method: 'post',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify({
        articleId: articleId,
        siteId: websiteId,
        article: draftArticle
      })
    });
    if (resp.getResponseCode() !== 200) {
      throw new Error('Failed to store preview draft (HTTP ' + resp.getResponseCode() + ').');
    }
    const stored = JSON.parse(resp.getContentText());
    previewUrl = previewBaseUrl + '?draftId=' + encodeURIComponent(stored.draftId) + '&token=' + encodeURIComponent(token);
  } else {
    previewUrl = previewBaseUrl + '?articleId=' + encodeURIComponent(articleId) + '&token=' + encodeURIComponent(token);
  }

  upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
    'Last Preview URL': previewUrl
  });

  return { previewUrl: previewUrl };
}

function signPreviewToken_(payload, secret, ttlSeconds) {
  const exp = Math.floor(Date.now() / 1000) + (ttlSeconds || 900);
  const bodyObj = Object.assign({}, payload, { exp: exp });
  const body = base64UrlEncode_(Utilities.newBlob(JSON.stringify(bodyObj)).getBytes());
  const sigBytes = Utilities.computeHmacSha256Signature(body, secret);
  const sig = base64UrlEncode_(sigBytes);
  return body + '.' + sig;
}

function base64UrlEncode_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}
