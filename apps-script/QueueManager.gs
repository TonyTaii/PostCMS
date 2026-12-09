/**
 * Queue & Batch State Manager (PUBLISH QUEUE & PUBLISH BATCHES).
 * Enforces Publishing State Machine:
 *   QUEUED -> SENDING -> PROCESSING -> UPLOADING -> PUBLISHED
 *   Error states: FAILED, RETRYING, CANCELLED
 */

const PUBLISH_STATE = {
  QUEUED: 'QUEUED',
  SENDING: 'SENDING',
  PROCESSING: 'PROCESSING',
  UPLOADING: 'UPLOADING',
  PUBLISHED: 'PUBLISHED',
  FAILED: 'FAILED',
  RETRYING: 'RETRYING',
  CANCELLED: 'CANCELLED'
};

function computeContentHash_(universalJson) {
  const stableStr = JSON.stringify({
    content: universalJson.content,
    media: universalJson.media,
    seo: universalJson.seo
  });
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, stableStr, Utilities.Charset.UTF_8);
  return digest.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function generateBatchId_() {
  const now = new Date();
  const stamp = Utilities.formatDate(now, 'Asia/Ho_Chi_Minh', 'yyyyMMdd-HHmmss');
  return 'BATCH-' + stamp;
}

function generateJobId_(batchId, seq) {
  return 'JOB-' + batchId.replace(/^BATCH-/, '') + '-' + String(seq).padStart(3, '0');
}

function hasActiveJobForArticle_(articleId, websiteId) {
  const rows = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (String(r['Article ID']) === String(articleId) && String(r['Website ID']) === String(websiteId)) {
      const st = String(r['Status'] || '').toUpperCase();
      if (st === PUBLISH_STATE.QUEUED || st === PUBLISH_STATE.SENDING || st === PUBLISH_STATE.PROCESSING || st === PUBLISH_STATE.UPLOADING || st === PUBLISH_STATE.RETRYING) {
        return true;
      }
    }
  }
  return false;
}

function enqueueJobsBatch_(batchId, jobs) {
  const queueSheet = getSheet_(SHEETS.PUBLISH_QUEUE);
  const now = new Date().toISOString();
  const values = jobs.map(function (j) {
    return [
      j.jobId,
      batchId,
      j.articleId,
      j.websiteId,
      j.action || 'publish',
      PUBLISH_STATE.QUEUED,
      0,
      '',
      '',
      now,
      ''
    ];
  });
  if (values.length > 0) {
    const startRow = Math.max(queueSheet.getLastRow() + 1, 2);
    queueSheet.getRange(startRow, 1, values.length, values[0].length).setValues(values);
  }
  recalculateBatchStats_(batchId);
}

function getPendingJobs_(batchId, limit) {
  const rows = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE);
  const matched = rows.filter(function (r) {
    if (batchId && String(r['Batch ID']) !== String(batchId)) return false;
    const st = String(r['Status'] || '').toUpperCase();
    return st === PUBLISH_STATE.QUEUED || st === PUBLISH_STATE.RETRYING;
  });
  return typeof limit === 'number' ? matched.slice(0, limit) : matched;
}

function updateQueueJob_(jobId, fields) {
  upsertRowByColumn_(SHEETS.PUBLISH_QUEUE, 'Job ID', jobId, fields);
}

function recalculateBatchStats_(batchId) {
  const jobs = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE).filter(function (r) {
    return String(r['Batch ID']) === String(batchId);
  });
  if (jobs.length === 0) return null;

  let success = 0;
  let failed = 0;
  let pending = 0;
  let processing = 0;
  const siteSet = {};

  jobs.forEach(function (j) {
    siteSet[String(j['Website ID'])] = true;
    const st = String(j['Status'] || '').toUpperCase();
    if (st === PUBLISH_STATE.PUBLISHED) success++;
    else if (st === PUBLISH_STATE.FAILED) failed++;
    else if (st === PUBLISH_STATE.QUEUED || st === PUBLISH_STATE.RETRYING) pending++;
    else if (st === PUBLISH_STATE.SENDING || st === PUBLISH_STATE.PROCESSING || st === PUBLISH_STATE.UPLOADING) processing++;
  });

  let batchStatus = 'QUEUED';
  let completedAt = '';
  if (processing > 0 || (pending > 0 && (success > 0 || failed > 0))) {
    batchStatus = 'PROCESSING';
  } else if (pending === 0 && processing === 0) {
    completedAt = new Date().toISOString();
    if (failed === 0 && success > 0) batchStatus = 'COMPLETED';
    else if (success === 0 && failed > 0) batchStatus = 'FAILED';
    else if (success > 0 && failed > 0) batchStatus = 'PARTIAL_FAILED';
    else batchStatus = 'CANCELLED';
  }

  const existing = findRowByColumn_(SHEETS.PUBLISH_BATCHES, 'Batch ID', batchId);
  const stats = {
    'Total Articles': jobs.length,
    'Success Count': success,
    'Failed Count': failed,
    'Pending Count': pending,
    'Processing Count': processing,
    'Website Count': Object.keys(siteSet).length,
    'Batch Status': batchStatus,
    'Created At': existing ? existing['Created At'] : new Date().toISOString(),
    'Completed At': completedAt || (existing ? existing['Completed At'] : '')
  };
  upsertRowByColumn_(SHEETS.PUBLISH_BATCHES, 'Batch ID', batchId, stats);
  return stats;
}
