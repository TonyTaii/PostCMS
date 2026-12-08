/**
 * Module B.1 — Source URL Content Extraction (Project-Tab Aware, SSRF-safe).
 * Saves extracted text & candidate images right into the active project tab row.
 */

function extractSourceForArticle_(projectSheet, articleId) {
  const row = findRowByColumn_(projectSheet, 'Article ID', articleId);
  if (!row) throw new Error('Article ID "' + articleId + '" not found in ' + projectSheet.getName() + '.');

  const sourceUrl = validateExternalUrl_(row['Source URL']);
  upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
    'Processing Status': 'extracting',
    'Error Message': ''
  });

  try {
    const settings = getSettings_();
    let extracted;

    if (settings.workerBaseUrl) {
      const headers = {};
      const workerToken = getSecret_(SECRET_KEYS.WORKER_AUTH_TOKEN);
      if (workerToken) headers['Authorization'] = 'Bearer ' + workerToken;

      const resp = fetchWithRetry_(settings.workerBaseUrl + '/extract', {
        method: 'post',
        contentType: 'application/json',
        headers: headers,
        payload: JSON.stringify({ url: sourceUrl })
      });
      if (resp.getResponseCode() !== 200) {
        throw new Error('Worker extraction failed (HTTP ' + resp.getResponseCode() + '): ' + resp.getContentText().slice(0, 200));
      }
      extracted = JSON.parse(resp.getContentText());
    } else {
      extracted = extractViaAppsScriptFallback_(sourceUrl);
    }

    const cleanText = String(extracted.text || '').slice(0, 45000);
    const images = Array.isArray(extracted.images) ? extracted.images.slice(0, 10) : [];
    const primaryCandidate = images[0] || null;

    const updates = {
      'Source Name': extracted.siteName || row['Source Name'],
      'Processing Status': 'extracted',
      'Extracted Text': cleanText,
      'Error Message': '',
      'Candidate / Gallery Images (JSON)': JSON.stringify(images, null, 2)
    };

    // Populate candidate featured image metadata as UNVERIFIED (editor must verify rights)
    if (primaryCandidate && !row['Original Image URL']) {
      updates['Original Image URL'] = primaryCandidate.url || '';
      updates['Image Alt Text'] = primaryCandidate.alt || '';
      updates['Image License / Rights'] = 'UNVERIFIED — Confirm rights before publishing';
    }

    upsertRowByColumn_(projectSheet, 'Article ID', articleId, updates);

    return { textLength: cleanText.length, imageCount: images.length };
  } catch (err) {
    upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
      'Processing Status': 'error',
      'Error Message': err.message
    });
    throw err;
  }
}

function extractViaAppsScriptFallback_(sourceUrl) {
  const resp = fetchWithRetry_(sourceUrl, {
    method: 'get',
    followRedirects: true,
    headers: { 'User-Agent': 'PostCMS-Newsroom-Extractor/1.0' }
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Failed to fetch source URL (HTTP ' + resp.getResponseCode() + ').');
  }
  const html = resp.getContentText();

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:nav|header|footer|aside|noscript|iframe|form)[\s\S]*?<\/(?:nav|header|footer|aside|noscript|iframe|form)>/gi, ' ');

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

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
  while ((match = imgRegex.exec(html)) !== null && images.length < 10) {
    const rawSrc = match[1];
    if (/^https?:\/\//i.test(rawSrc)) {
      const altMatch = match[0].match(/alt=["']([^"']*)["']/i);
      images.push({ url: rawSrc, alt: altMatch ? altMatch[1] : '' });
    }
  }

  return { title: title, text: text, images: images };
}
