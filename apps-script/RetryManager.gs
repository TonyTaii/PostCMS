/**
 * Retry Manager — Controlled retries for FAILED jobs and Finalize operations.
 * Max 3 attempts; never retries validation errors or already-PUBLISHED jobs.
 */

const MAX_JOB_RETRY_ATTEMPTS = 3;

function retryFailedJobs_(batchId) {
  const rows = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE);
  let requeued = 0;
  let skipped = 0;

  rows.forEach(function (r) {
    if (batchId && String(r['Batch ID']) !== String(batchId)) return;
    if (String(r['Status'] || '').toUpperCase() !== PUBLISH_STATE.FAILED) return;

    const attempts = Number(r['Attempts'] || 0);
    const errMsg = String(r['Error Message'] || '');
    if (attempts >= MAX_JOB_RETRY_ATTEMPTS || errMsg.indexOf('VALIDATION_ERROR') !== -1 || errMsg.indexOf('DUPLICATE_SLUG') !== -1) {
      skipped++;
      return;
    }

    // Check Worker job state before re-queuing (avoid re-sending already-succeeded jobs)
    const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', r['Website ID']);
    if (site && isWorkerStaticBunnySite_(site)) {
      try {
        const remote = workerGetJob_(r['Job ID']);
        if (remote && remote.job && remote.job.status === PUBLISH_STATE.PUBLISHED) {
          const ss = SpreadsheetApp.getActiveSpreadsheet();
          const projSheet = ss.getSheetByName(getProjectSheetName_(r['Website ID']));
          handleJobSuccess_(r, projSheet, {
            workerJobId: remote.job.job_id,
            articleUrl: remote.job.article_url,
            uploadedFiles: remote.job.uploaded_files || [],
            contentHash: remote.job.content_hash,
            storageType: 'bunny_worker',
            deploymentStatus: 'published_via_worker'
          });
          skipped++;
          return;
        }
      } catch (ignore) {
        // Job might not exist on Worker yet if previous call timed out before reaching Worker
      }
    }

    updateQueueJob_(r['Job ID'], {
      'Status': PUBLISH_STATE.RETRYING,
      'Error Message': ''
    });
    requeued++;
  });

  if (batchId) recalculateBatchStats_(batchId);
  return { requeued: requeued, skipped: skipped };
}
