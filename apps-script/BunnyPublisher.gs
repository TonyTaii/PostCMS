/**
 * Module G (Bunny Storage) — Publishes Universal Content JSON + Images to a Bunny Storage Zone.
 * Enables any Next.js or Static Website to fetch/map JSON + Images directly from Bunny Storage / CDN.
 *
 * Security: Bunny Storage AccessKey is stored ONLY in PropertiesService (per-site or global), never in Sheets.
 */

function publishSingleWebsiteToBunny_(projectSheet, articleId, site) {
  const websiteId = String(site['Website ID']).trim();
  const storageZone = String(site['Bunny Storage Zone'] || '').trim();
  const region = String(site['Bunny Region'] || '').trim().toLowerCase(); // '', 'de', 'ny', 'la', 'sg', 'syd', 'uk', 'se', 'br', 'jh'
  const pullZoneId = String(site['Bunny Pull Zone ID'] || '').trim();
  const jsonDest = String(site['JSON Destination'] || 'content/posts').replace(/^\/+|\/+$/g, '');
  const imgDest = String(site['Image Destination'] || 'images/posts').replace(/^\/+|\/+$/g, '');

  if (!storageZone) {
    throw new Error('Website "' + websiteId + '" chưa điền "Bunny Storage Zone" trong sheet WEBSITES.');
  }

  const accessKey = getBunnyStorageKeyForSite_(websiteId);
  if (!accessKey) {
    throw new Error('Chưa cấu hình Bunny Storage Access Key trong AI NEWSROOM -> Settings.');
  }

  const hostPrefix = (!region || region === 'de' || region === 'falkenstein') ? '' : (region + '.');
  const storageBase = 'https://' + hostPrefix + 'storage.bunnycdn.com/' + encodeURIComponent(storageZone);

  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  const now = new Date().toISOString();
  const article = buildUniversalJsonFromProjectSheet_(projectSheet, articleId, site);
  article.status = 'published';
  if (!article.publication.publishedAt) article.publication.publishedAt = now;
  article.publication.modifiedAt = now;

  const uploadedImages = [];

  // 1. Upload Featured Image (if Original Image URL is provided and rights verified)
  const originalImgUrl = String(row['Original Image URL'] || '').trim();
  const filename = String(row['Image Filename'] || '').trim();
  if (originalImgUrl && filename) {
    validateExternalUrl_(originalImgUrl);
    const imgResp = fetchWithRetry_(originalImgUrl, { method: 'get' }, 1);
    if (imgResp.getResponseCode() !== 200) {
      throw new Error('Không tải được ảnh nguồn để đẩy lên Bunny Storage: ' + filename);
    }
    const imgBytes = imgResp.getBlob().getBytes();
    const imgRemotePath = imgDest + '/' + articleId + '/' + filename;
    bunnyPut_(storageBase + '/' + imgRemotePath, accessKey, imgBytes, row['Image MIME Type'] || 'application/octet-stream');
    uploadedImages.push(imgRemotePath);
  }

  // 2. Upload Universal Content JSON
  const jsonRemotePath = jsonDest + '/' + article.content.slug + '.json';
  const jsonPayload = JSON.stringify(article, null, 2) + '\n';
  bunnyPut_(storageBase + '/' + jsonRemotePath, accessKey, Utilities.newBlob(jsonPayload, 'application/json').getBytes(), 'application/json');

  // 3. Optional Bunny Pull Zone CDN Purge
  let cdnStatus = 'uploaded_to_bunny';
  const accountApiKey = getSecret_(SECRET_KEYS.BUNNY_ACCOUNT_API_KEY);
  if (pullZoneId && accountApiKey) {
    const purgeResp = fetchWithRetry_('https://api.bunny.net/pullzone/' + encodeURIComponent(pullZoneId) + '/purgeCache', {
      method: 'post',
      headers: { AccessKey: accountApiKey }
    }, 1);
    cdnStatus = purgeResp.getResponseCode() >= 200 && purgeResp.getResponseCode() < 300
      ? 'uploaded_and_cdn_purged'
      : 'uploaded_cdn_purge_warning_' + purgeResp.getResponseCode();
  }

  const uploadId = 'bunny:' + storageZone + ':' + Date.now();
  return {
    storageType: 'bunny',
    commitSha: uploadId,
    publishedFiles: [jsonRemotePath],
    imageFiles: uploadedImages,
    publishedAt: now,
    deploymentStatus: cdnStatus
  };
}

function bunnyPut_(url, accessKey, bytes, contentType) {
  const resp = fetchWithRetry_(url, {
    method: 'put',
    contentType: contentType || 'application/octet-stream',
    headers: {
      AccessKey: accessKey
    },
    payload: bytes
  }, 2);

  const code = resp.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error('Bunny Storage PUT failed (HTTP ' + code + '): ' + resp.getContentText().slice(0, 250));
  }
}
