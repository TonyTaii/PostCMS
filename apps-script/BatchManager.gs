/**
 * Batch Static Publishing Orchestrator.
 * - Creates Batches from selected APPROVED & valid articles.
 * - Processes max 5 jobs per Apps Script execution with time-budget safe stop + trigger continuation.
 * - Routes Static+Bunny sites to Cloudflare Worker; preserves GitHub Publishing & legacy Bunny intact.
 * - Calls Worker Finalize ONCE per website after all jobs for that website in the Batch complete.
 */

const MAX_JOBS_PER_RUN = 5;

function isWorkerStaticBunnySite_(site) {
  if (!site) return false;
  const fw = String(site['Framework'] || '').trim().toLowerCase();
  const storage = String(site['Storage Type'] || 'github').trim().toLowerCase();
  return fw === 'static' && storage === 'bunny';
}

function buildWorkerWebsitePayload_(site) {
  return {
    website_id: String(site['Website ID']).trim(),
    site_name: String(site['Website Name'] || site['Website ID']).trim(),
    site_url: String(site['Domain'] || '').trim(),
    template_id: String(site['Template ID'] || 'NEWS01').trim(),
    template_version: String(site['Template Version'] || '1.0.0').trim(),
    bunny_storage_zone: String(site['Bunny Storage Zone'] || '').trim(),
    bunny_region: String(site['Bunny Region'] || 'sg').trim().toLowerCase(),
    bunny_pull_zone_id: String(site['Bunny Pull Zone ID'] || '').trim() || undefined,
    cdn_domain: String(site['Image Public Base URL'] || site['Domain'] || '').trim().replace(/\/images\/posts\/?$/, '')
  };
}

/**
 * Creates a new Publishing Batch from the selected rows on the active project tab ("SITE: <websiteId>").
 */
function createPublishingBatchFromSelection_() {
  const sheet = SpreadsheetApp.getActiveSheet();
  if (!isProjectSheet_(sheet)) {
    throw new Error('Hãy mở một tab dự án ("SITE: <Website ID>") và bôi đen các dòng bài viết cần xuất bản.');
  }

  const websiteId = getWebsiteIdFromSheet_(sheet);
  const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId);
  if (!site) throw new Error('Website "' + websiteId + '" chưa được khai báo trong sheet WEBSITES.');
  if (String(site['Publishing Status'] || 'active').toLowerCase() === 'disabled') {
    throw new Error('Website "' + websiteId + '" đang ở trạng thái disabled.');
  }

  const range = sheet.getActiveRange();
  const startRow = Math.max(3, range.getRow());
  const endRow = range.getRow() + range.getNumRows() - 1;
  if (endRow < 3) throw new Error('Vui lòng chọn ít nhất một dòng bài viết (từ dòng 3 trở xuống).');

  const batchId = generateBatchId_();
  const queuedJobs = [];
  const skippedReasons = [];
  const seenSlugs = {};

  for (let r = startRow; r <= endRow; r++) {
    const articleId = String(sheet.getRange(r, 1).getValue() || '').trim();
    if (!articleId) continue;

    const row = findRowByColumn_(sheet, 'Article ID', articleId);
    if (!row) continue;

    const editorialStatus = String(row['Editorial Status'] || '').trim().toLowerCase();
    if (editorialStatus !== 'approved') {
      skippedReasons.push(articleId + ': Editorial Status phải là "approved" (hiện tại: ' + editorialStatus + ')');
      continue;
    }

    if (hasActiveJobForArticle_(articleId, websiteId)) {
      skippedReasons.push(articleId + ': Đã có job đang chờ/xử lý trong PUBLISH QUEUE');
      continue;
    }

    const validation = validateProjectArticle_(sheet, websiteId, articleId);
    if (!validation.canPublish) {
      skippedReasons.push(articleId + ': Có ' + validation.summary.errors + ' lỗi Validation ERROR');
      continue;
    }

    const articleJson = buildUniversalJsonFromProjectSheet_(sheet, articleId, site);
    const slug = articleJson.content.slug;
    if (seenSlugs[slug]) {
      skippedReasons.push(articleId + ': Trùng slug "' + slug + '" trong cùng Batch');
      continue;
    }
    seenSlugs[slug] = true;

    const contentHash = computeContentHash_(articleJson);
    const prevHash = String(row['Content Hash'] || '').trim();
    const prevPubStatus = String(row['Publish Status'] || '').trim().toUpperCase();
    if (prevPubStatus === PUBLISH_STATE.PUBLISHED && prevHash && prevHash === contentHash) {
      skippedReasons.push(articleId + ': Đã xuất bản và nội dung không thay đổi (skip)');
      continue;
    }

    const jobId = generateJobId_(batchId, queuedJobs.length + 1);
    const action = prevPubStatus === PUBLISH_STATE.PUBLISHED ? 'update' : 'publish';
    queuedJobs.push({ jobId: jobId, articleId: articleId, websiteId: websiteId, action: action, contentHash: contentHash });

    upsertRowByColumn_(sheet, 'Article ID', articleId, {
      'Publish Status': PUBLISH_STATE.QUEUED,
      'Content Hash': contentHash,
      'Last Job ID': jobId,
      'Last Publish Error': ''
    });
  }

  if (queuedJobs.length === 0) {
    throw new Error('Không có bài nào đủ điều kiện tạo Batch.\n' + skippedReasons.join('\n'));
  }

  enqueueJobsBatch_(batchId, queuedJobs);
  return { batchId: batchId, queuedCount: queuedJobs.length, skipped: skippedReasons };
}

/**
 * Processes up to MAX_JOBS_PER_RUN (5) pending jobs safely within Apps Script time budget.
 * Automatically triggers Finalize per website once all jobs for that website in a Batch finish,
 * and schedules a time-driven continuation trigger if more pending jobs remain.
 */
function processPublishingBatch_(optionalBatchId) {
  return withBatchLock_(function () {
    const budget = createExecutionBudget_(SAFE_EXECUTION_BUDGET_MS);
    const pendingJobs = getPendingJobs_(optionalBatchId || '', MAX_JOBS_PER_RUN);
    if (pendingJobs.length === 0) {
      clearBatchContinuationTriggers_();
      return { processed: 0, remaining: 0, finalizedWebsites: [] };
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const touchedBatches = {};
    let processed = 0;

    for (let i = 0; i < pendingJobs.length; i++) {
      if (!budget.hasTimeRemaining(25000)) {
        break;
      }
      const jobRow = pendingJobs[i];
      const jobId = String(jobRow['Job ID']);
      const batchId = String(jobRow['Batch ID']);
      const articleId = String(jobRow['Article ID']);
      const websiteId = String(jobRow['Website ID']);
      const attempts = Number(jobRow['Attempts'] || 0) + 1;

      touchedBatches[batchId] = touchedBatches[batchId] || {};
      touchedBatches[batchId][websiteId] = true;

      const projectSheet = ss.getSheetByName(getProjectSheetName_(websiteId));
      const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId);

      updateQueueJob_(jobId, { 'Status': PUBLISH_STATE.SENDING, 'Attempts': attempts });
      if (projectSheet) {
        upsertRowByColumn_(projectSheet, 'Article ID', articleId, { 'Publish Status': PUBLISH_STATE.SENDING });
      }

      try {
        if (!projectSheet || !site) {
          throw new Error('Không tìm thấy tab dự án hoặc cấu hình website "' + websiteId + '".');
        }

        if (isWorkerStaticBunnySite_(site)) {
          // Route Static + Bunny through Cloudflare Worker Static Publishing Engine
          const articleJson = buildUniversalJsonFromProjectSheet_(projectSheet, articleId, site);
          const contentHash = computeContentHash_(articleJson);
          const payload = {
            api_version: '1.0',
            batch_id: batchId,
            job_id: jobId,
            action: String(jobRow['Action'] || 'publish'),
            website: buildWorkerWebsitePayload_(site),
            article: {
              article_id: articleId,
              slug: articleJson.content.slug,
              content_hash: contentHash,
              content_json: articleJson,
              images: []
            }
          };

          const workerRes = workerPublishArticle_(payload);
          if (!workerRes || !workerRes.job || workerRes.job.status !== PUBLISH_STATE.PUBLISHED) {
            throw new Error(
              'Worker returned non-PUBLISHED job state: ' +
              (workerRes && workerRes.job ? workerRes.job.status : 'unknown')
            );
          }
          handleJobSuccess_(jobRow, projectSheet, {
            workerJobId: workerRes.job.job_id,
            articleUrl: workerRes.job.article_url,
            uploadedFiles: workerRes.job.uploaded_files || [],
            contentHash: contentHash,
            storageType: 'bunny_worker',
            deploymentStatus: 'published_via_worker'
          });
        } else {
          // Preserve existing GitHub Publishing (atomic commit + Cloudflare Pages) & legacy Bunny intact!
          const pub = publishProjectArticle_(projectSheet, websiteId, articleId);
          handleJobSuccess_(jobRow, projectSheet, {
            commitSha: pub.commitSha,
            uploadedFiles: pub.publishedFiles || [],
            imageFiles: pub.imageFiles || [],
            publishedAt: pub.publishedAt,
            storageType: pub.storageType,
            deploymentStatus: pub.deploymentStatus
          });
        }
      } catch (err) {
        handleJobFailure_(jobRow, projectSheet, err);
      }

      processed++;
    }

    // Check if any touched (batchId, websiteId) has finished all jobs -> run Finalize ONCE per website!
    const finalizedWebsites = [];
    Object.keys(touchedBatches).forEach(function (batchId) {
      Object.keys(touchedBatches[batchId]).forEach(function (websiteId) {
        const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', websiteId);
        if (!site || !isWorkerStaticBunnySite_(site)) return;

        const siteJobs = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE).filter(function (r) {
          return String(r['Batch ID']) === batchId && String(r['Website ID']) === websiteId;
        });
        const anyInFlight = siteJobs.some(function (j) {
          const st = String(j['Status'] || '').toUpperCase();
          return st === PUBLISH_STATE.QUEUED || st === PUBLISH_STATE.SENDING || st === PUBLISH_STATE.PROCESSING || st === PUBLISH_STATE.RETRYING;
        });
        const anySucceeded = siteJobs.some(function (j) {
          return String(j['Status'] || '').toUpperCase() === PUBLISH_STATE.PUBLISHED;
        });

        if (!anyInFlight && anySucceeded) {
          try {
            const fin = workerFinalizeBatch_(batchId, websiteId, buildWorkerWebsitePayload_(site));
            finalizedWebsites.push(websiteId + ' (' + (fin.finalize ? fin.finalize.uploaded_files.length : 0) + ' listing/sitemap files)');
            appendLog_({
              articleId: 'BATCH-FINALIZE',
              websiteId: websiteId,
              storageType: 'bunny_worker',
              commitSha: batchId,
              publishedFiles: fin.finalize ? fin.finalize.uploaded_files : [],
              deploymentResult: 'FINALIZED',
              batchId: batchId,
              jobId: 'FINALIZE-' + websiteId,
              action: 'finalize'
            });
          } catch (finErr) {
            appendLog_({
              articleId: 'BATCH-FINALIZE',
              websiteId: websiteId,
              storageType: 'bunny_worker',
              commitSha: batchId,
              deploymentResult: 'FINALIZE_FAILED',
              errorDetails: finErr.message,
              batchId: batchId,
              jobId: 'FINALIZE-' + websiteId,
              action: 'finalize'
            });
          }
        }
      });
    });

    const remaining = getPendingJobs_(optionalBatchId || '').length;
    if (remaining > 0) {
      scheduleBatchContinuation_(60000);
    } else {
      clearBatchContinuationTriggers_();
    }

    return { processed: processed, remaining: remaining, finalizedWebsites: finalizedWebsites };
  });
}

function processPublishingBatchTrigger_() {
  processPublishingBatch_('');
}

function cancelPendingJobs_(optionalBatchId) {
  const rows = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE);
  let count = 0;
  const touched = {};
  rows.forEach(function (r) {
    if (optionalBatchId && String(r['Batch ID']) !== String(optionalBatchId)) return;
    const st = String(r['Status'] || '').toUpperCase();
    if (st === PUBLISH_STATE.QUEUED || st === PUBLISH_STATE.RETRYING) {
      updateQueueJob_(r['Job ID'], {
        'Status': PUBLISH_STATE.CANCELLED,
        'Completed At': new Date().toISOString()
      });
      touched[String(r['Batch ID'])] = true;
      count++;
    }
  });
  Object.keys(touched).forEach(recalculateBatchStats_);
  clearBatchContinuationTriggers_();
  return count;
}

function syncPublishingStatusFromWorker_(optionalBatchId) {
  const rows = getAllRowsAsObjects_(SHEETS.PUBLISH_QUEUE);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let synced = 0;

  rows.forEach(function (r) {
    if (optionalBatchId && String(r['Batch ID']) !== String(optionalBatchId)) return;
    const st = String(r['Status'] || '').toUpperCase();
    if (st === PUBLISH_STATE.PUBLISHED || st === PUBLISH_STATE.CANCELLED) return;

    const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', r['Website ID']);
    if (!site || !isWorkerStaticBunnySite_(site)) return;

    try {
      const res = workerGetJob_(r['Job ID']);
      if (res && res.job) {
        const projSheet = ss.getSheetByName(getProjectSheetName_(r['Website ID']));
        if (res.job.status === PUBLISH_STATE.PUBLISHED) {
          handleJobSuccess_(r, projSheet, {
            workerJobId: res.job.job_id,
            articleUrl: res.job.article_url,
            uploadedFiles: res.job.uploaded_files || [],
            contentHash: res.job.content_hash,
            storageType: 'bunny_worker',
            deploymentStatus: 'published_via_worker'
          });
          synced++;
        } else if (res.job.status === PUBLISH_STATE.FAILED) {
          handleJobFailure_(r, projSheet, new Error(res.job.error_message || 'Failed on Worker'));
          synced++;
        }
      }
    } catch (ignore) {
      // Job not yet submitted to Worker
    }
  });

  return synced;
}
