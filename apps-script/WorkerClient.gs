/**
 * HMAC-SHA256 Signed Client for the Cloudflare Publisher Worker (/api/v1/*).
 * Secrets (`PUBLISHER_WORKER_URL`, `PUBLISHER_HMAC_SECRET`) are stored ONLY in Script Properties.
 */

function getPublisherWorkerConfig_() {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = String(props.getProperty(SETTING_KEYS.PUBLISHER_WORKER_URL) || '').trim().replace(/\/+$/, '');
  const secret = String(props.getProperty(SECRET_KEYS.PUBLISHER_HMAC_SECRET) || '').trim();
  if (!baseUrl) {
    throw new Error('Chưa cấu hình PUBLISHER_WORKER_URL trong AI NEWSROOM -> Settings.');
  }
  if (!secret || secret.length < 16) {
    throw new Error('Chưa cấu hình PUBLISHER_HMAC_SECRET (tối thiểu 16 ký tự) trong AI NEWSROOM -> Settings.');
  }
  return { baseUrl: baseUrl, secret: secret };
}

function signWorkerRequest_(method, pathname, rawBody, secret) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = Utilities.getUuid();
  const signingInput = timestamp + '.' + nonce + '.' + method.toUpperCase() + '.' + pathname + '.' + rawBody;
  const sigBytes = Utilities.computeHmacSha256Signature(signingInput, secret, Utilities.Charset.UTF_8);
  const signature = sigBytes.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');

  return {
    'X-Publisher-Timestamp': timestamp,
    'X-Publisher-Nonce': nonce,
    'X-Publisher-Signature': signature
  };
}

function callPublisherWorker_(method, pathname, bodyObj) {
  const cfg = getPublisherWorkerConfig_();
  const rawBody = bodyObj ? JSON.stringify(bodyObj) : '';
  const maxRetries = 2;
  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // Generate a FRESH timestamp, nonce, and HMAC signature on EVERY retry attempt
    const headers = signWorkerRequest_(method, pathname, rawBody, cfg.secret);
    const opts = {
      method: method.toLowerCase(),
      contentType: 'application/json',
      headers: headers,
      muteHttpExceptions: true
    };
    if (rawBody) opts.payload = rawBody;

    let resp = null;
    try {
      resp = UrlFetchApp.fetch(cfg.baseUrl + pathname, opts);
    } catch (netErr) {
      lastErr = netErr;
      if (attempt < maxRetries) {
        Utilities.sleep(Math.min(8000, Math.pow(2, attempt + 1) * 1000) + Math.floor(Math.random() * 400));
        continue;
      }
      throw netErr;
    }

    const code = resp.getResponseCode();
    const text = resp.getContentText();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parsed = { ok: false, error: { code: 'INVALID_RESPONSE', message: text.slice(0, 300), retryable: code >= 500 } };
    }

    if (code >= 200 && code < 300 && parsed && parsed.ok) {
      return parsed;
    }

    const errMsg = (parsed && parsed.error && parsed.error.message) || ('HTTP ' + code + ': ' + text.slice(0, 250));
    const errCode = (parsed && parsed.error && parsed.error.code) || ('HTTP_' + code);
    const isRetryable = Boolean((parsed && parsed.error && parsed.error.retryable) || code === 429 || code >= 500);
    const err = new Error('[' + errCode + '] ' + errMsg);
    err.errorCode = errCode;
    err.retryable = isRetryable;
    lastErr = err;

    if (isRetryable && attempt < maxRetries) {
      Utilities.sleep(Math.min(8000, Math.pow(2, attempt + 1) * 1000) + Math.floor(Math.random() * 400));
      continue;
    }
    throw err;
  }

  throw lastErr || new Error('Publisher Worker request failed after retries.');
}

function workerHealthCheck_() {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = String(props.getProperty(SETTING_KEYS.PUBLISHER_WORKER_URL) || '').trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Chưa cấu hình PUBLISHER_WORKER_URL trong Settings.');
  const resp = fetchWithRetry_(baseUrl + '/api/v1/health', { method: 'get' }, 1);
  if (resp.getResponseCode() !== 200) {
    throw new Error('Worker health check failed (HTTP ' + resp.getResponseCode() + ')');
  }
  return JSON.parse(resp.getContentText());
}

function workerPublishArticle_(payload) {
  return callPublisherWorker_('POST', '/api/v1/articles/publish', payload);
}

function workerGetJob_(jobId) {
  return callPublisherWorker_('GET', '/api/v1/jobs/' + encodeURIComponent(jobId), null);
}

function workerGetBatch_(batchId) {
  return callPublisherWorker_('GET', '/api/v1/batches/' + encodeURIComponent(batchId), null);
}

function workerFinalizeBatch_(batchId, websiteId, websitePayload) {
  return callPublisherWorker_('POST', '/api/v1/batches/finalize', {
    batch_id: batchId,
    website_id: websiteId,
    action: 'finalize',
    website: websitePayload
  });
}

function workerRetryJob_(jobId) {
  return callPublisherWorker_('POST', '/api/v1/jobs/' + encodeURIComponent(jobId) + '/retry', {});
}

function workerRebuildWebsite_(websiteId, websitePayload) {
  return callPublisherWorker_('POST', '/api/v1/websites/' + encodeURIComponent(websiteId) + '/rebuild', {
    website_id: websiteId,
    website: websitePayload
  });
}
