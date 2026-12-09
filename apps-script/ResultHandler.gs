/**
 * Result Handler — Synchronizes Worker/GitHub/Bunny job results back to
 * PUBLISH QUEUE, SITE: <websiteId>, PUBLISH BATCHES, and PUBLISH LOG.
 */

function handleJobSuccess_(jobRow, projectSheet, resultInfo) {
  const now = new Date().toISOString();
  const jobId = String(jobRow['Job ID']);
  const batchId = String(jobRow['Batch ID']);
  const articleId = String(jobRow['Article ID']);
  const websiteId = String(jobRow['Website ID']);

  updateQueueJob_(jobId, {
    'Status': PUBLISH_STATE.PUBLISHED,
    'Worker Job ID': resultInfo.workerJobId || jobId,
    'Error Message': '',
    'Completed At': now
  });

  if (projectSheet) {
    upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
      'Editorial Status': 'published',
      'Publication Date': resultInfo.publishedAt || now,
      'Modified Date': now,
      'Last Commit / Upload ID': resultInfo.workerJobId || resultInfo.commitSha || jobId,
      'Deployment / CDN Status': resultInfo.deploymentStatus || 'published_via_worker',
      'Publish Status': PUBLISH_STATE.PUBLISHED,
      'Published URL': resultInfo.articleUrl || '',
      'Content Hash': resultInfo.contentHash || '',
      'Last Publish Error': '',
      'Last Job ID': jobId
    });
  }

  appendLog_({
    articleId: articleId,
    websiteId: websiteId,
    storageType: resultInfo.storageType || 'bunny_worker',
    commitSha: resultInfo.workerJobId || resultInfo.commitSha || jobId,
    publishedFiles: resultInfo.uploadedFiles || [],
    imageFiles: resultInfo.imageFiles || [],
    publicationTime: resultInfo.publishedAt || now,
    deploymentResult: 'PUBLISHED',
    errorDetails: '',
    batchId: batchId,
    jobId: jobId,
    action: jobRow['Action'] || 'publish',
    articleUrl: resultInfo.articleUrl || ''
  });

  recalculateBatchStats_(batchId);
}

function handleJobFailure_(jobRow, projectSheet, err) {
  const now = new Date().toISOString();
  const jobId = String(jobRow['Job ID']);
  const batchId = String(jobRow['Batch ID']);
  const articleId = String(jobRow['Article ID']);
  const websiteId = String(jobRow['Website ID']);
  const errMsg = err && err.message ? err.message : String(err);

  updateQueueJob_(jobId, {
    'Status': PUBLISH_STATE.FAILED,
    'Error Message': errMsg,
    'Completed At': now
  });

  if (projectSheet) {
    upsertRowByColumn_(projectSheet, 'Article ID', articleId, {
      'Publish Status': PUBLISH_STATE.FAILED,
      'Last Publish Error': errMsg,
      'Last Job ID': jobId
    });
  }

  appendLog_({
    articleId: articleId,
    websiteId: websiteId,
    storageType: 'bunny_worker',
    commitSha: jobId,
    publishedFiles: [],
    imageFiles: [],
    publicationTime: now,
    deploymentResult: 'FAILED',
    errorDetails: errMsg,
    batchId: batchId,
    jobId: jobId,
    action: jobRow['Action'] || 'publish',
    articleUrl: ''
  });

  recalculateBatchStats_(batchId);
}
