/**
 * Custom Google Sheets Menu (AI NEWSROOM) — Project-Centric Workspace,
 * Rewrite Options (Toggle + Tone + Re-rewrite), Quick Navigation, GitHub & Bunny Publishing.
 */

function onOpen() {
  const ui = SpreadsheetApp.getUi();
  const navMenu = ui.createMenu('⚡ Quick Jump (Chuyển khu vực)')
    .addItem('🏠 Về DASHBOARD', 'menuJumpDashboard')
    .addItem('📥 Nhảy tới INBOX & REWRITE', 'menuJumpInbox')
    .addItem('✍️ Nhảy tới EDITOR', 'menuJumpEditor')
    .addItem('🔍 Nhảy tới SEO', 'menuJumpSeo')
    .addItem('🖼️ Nhảy tới MEDIA (Ảnh)', 'menuJumpMedia')
    .addItem('🚀 Nhảy tới VALIDATION & PUBLISH', 'menuJumpPublish');

  const publishingMenu = ui.createMenu('📦 PUBLISHING (Batch Static / Multi-Site)')
    .addItem('✅ Validate Selected Articles', 'menuValidateSelectedArticles')
    .addItem('📥 Create Publishing Batch (từ các dòng đang chọn)', 'menuCreatePublishingBatch')
    .addItem('🚀 Publish Batch (chạy hàng đợi)', 'menuPublishBatch')
    .addItem('📊 View Batch Status', 'menuViewBatchStatus')
    .addItem('🔁 Retry Failed Jobs', 'menuRetryFailedJobs')
    .addItem('⛔ Cancel Pending Jobs', 'menuCancelPendingJobs')
    .addItem('🔄 Sync Publishing Status (từ Worker)', 'menuSyncPublishingStatus');

  const websiteMgmtMenu = ui.createMenu('🌐 WEBSITE MANAGEMENT')
    .addItem('🏗️ Rebuild Website (Index + Sitemap)', 'menuRebuildWebsite')
    .addItem('🩺 Check Worker Connection', 'menuCheckWorkerConnection');

  ui.createMenu('AI NEWSROOM')
    .addItem('➕ Import Article URL (vào dự án đang mở)', 'menuImportArticleUrl')
    .addItem('📥 Extract Source', 'menuExtractSource')
    .addItem('✍️ Generate Article (theo chế độ Rewrite/Keep Source)', 'menuGenerateArticle')
    .addItem('🔄 Rewrite lại (Đổi văn phong / Viết lại)', 'menuReRewriteArticle')
    .addItem('🔍 Generate SEO', 'menuGenerateSeo')
    .addSeparator()
    .addItem('✅ Validate Article', 'menuValidateArticle')
    .addItem('👁️ Review bài viết (Text + Hình ảnh)', 'menuPreviewWebsite')
    .addItem('🚀 Publish Selected Article (GitHub / Bunny)', 'menuPublishSelectedArticle')
    .addSubMenu(publishingMenu)
    .addSubMenu(websiteMgmtMenu)
    .addItem('🔄 Refresh Cloudflare Deployments', 'menuRefreshDeployments')
    .addItem('📜 View Publishing Logs', 'menuViewPublishingLogs')
    .addSeparator()
    .addSubMenu(navMenu)
    .addItem('🧩 Open Editorial & Rewrite Sidebar', 'openEditorialSidebar')
    .addItem('⚙️ Settings (AI / GitHub / Bunny / Cloudflare)', 'openSettingsSidebar')
    .addItem('🗂️ Sync Project Tabs & DASHBOARD', 'menuSyncProjects')
    .addItem('🛠️ Setup / Initialize CMS Sheets', 'setupSpreadsheet')
    .addToUi();
}

/**
 * Auto-generates sequential Article ID (ART-0001, ART-0002, ...) when a Source URL
 * is pasted or typed into Column B ("Source URL") of any project tab ("SITE: ...").
 */
function onEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (!isProjectSheet_(sheet)) return;

  const startCol = e.range.getColumn();
  const endCol = startCol + e.range.getNumColumns() - 1;
  // Only trigger when Column B (col 2 = Source URL) is edited
  if (startCol > 2 || endCol < 2) return;

  const startRow = Math.max(3, e.range.getRow());
  const endRow = e.range.getRow() + e.range.getNumRows() - 1;
  if (endRow < 3) return;

  const settings = getSettings_();
  for (let r = startRow; r <= endRow; r++) {
    const urlVal = String(sheet.getRange(r, 2).getValue() || '').trim();
    if (!urlVal) continue;

    const existingId = String(sheet.getRange(r, 1).getValue() || '').trim();
    if (!existingId) {
      const nextId = generateNextArticleId_(sheet);
      sheet.getRange(r, 1).setValue(nextId);

      // Auto-fill helpful defaults on that row if blank
      const hostMatch = urlVal.match(/^https?:\/\/([^\/]+)/i);
      const sourceName = hostMatch ? hostMatch[1].replace(/^www\./, '') : '';
      if (!sheet.getRange(r, 3).getValue() && sourceName) sheet.getRange(r, 3).setValue(sourceName);
      if (!sheet.getRange(r, 4).getValue()) sheet.getRange(r, 4).setValue('article');
      if (!sheet.getRange(r, 5).getValue()) sheet.getRange(r, 5).setValue(new Date().toISOString());
      if (!sheet.getRange(r, 6).getValue()) sheet.getRange(r, 6).setValue('new');
      if (!sheet.getRange(r, 7).getValue()) sheet.getRange(r, 7).setValue(settings.defaultRewriteMode || REWRITE_MODES.REWRITE);
      if (!sheet.getRange(r, 8).getValue()) sheet.getRange(r, 8).setValue(settings.editorialStyle || REWRITE_TONES[0]);
      if (sheet.getRange(r, 9).getValue() === '') sheet.getRange(r, 9).setValue(0);
      if (!sheet.getRange(r, 20).getValue()) sheet.getRange(r, 20).setValue('draft');
    }
  }
}

function menuJumpDashboard() { jumpToProjectSection('DASHBOARD'); }
function menuJumpInbox() { jumpToProjectSection('INBOX'); }
function menuJumpEditor() { jumpToProjectSection('EDITOR'); }
function menuJumpSeo() { jumpToProjectSection('SEO'); }
function menuJumpMedia() { jumpToProjectSection('MEDIA'); }
function menuJumpPublish() { jumpToProjectSection('PUBLISH'); }

function menuSyncProjects() {
  const count = syncAllProjectSheetsAndDashboard_();
  SpreadsheetApp.getUi().alert('Đã đồng bộ ' + count + ' tab dự án và cập nhật link trên DASHBOARD.');
}

function menuImportArticleUrl() {
  const ctx = getActiveProjectContext_(false);
  const ui = SpreadsheetApp.getUi();
  const resp = ui.prompt(
    'Import Article URL vào dự án "' + ctx.websiteId + '"',
    'Nhập URL bài viết nguồn (https://...):',
    ui.ButtonSet.OK_CANCEL
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;

  const url = validateExternalUrl_(resp.getResponseText());
  const articleId = generateNextArticleId_(ctx.sheet);
  const hostMatch = url.match(/^https?:\/\/([^\/]+)/i);
  const sourceName = hostMatch ? hostMatch[1].replace(/^www\./, '') : 'External Source';
  const settings = getSettings_();

  const rowIdx = upsertRowByColumn_(ctx.sheet, 'Article ID', articleId, {
    'Source URL': url,
    'Source Name': sourceName,
    'Source Type': 'article',
    'Date Added': new Date().toISOString(),
    'Processing Status': 'new',
    'Rewrite Mode': settings.defaultRewriteMode || REWRITE_MODES.REWRITE,
    'Rewrite Tone / Style': settings.editorialStyle || REWRITE_TONES[0],
    'Rewrite Count': 0,
    'Editorial Status': 'draft',
    'Error Message': ''
  });

  ctx.sheet.getRange(rowIdx, 1).activate();
  ui.alert(
    'Đã nhập ' + articleId + ' vào tab "' + ctx.sheet.getName() + '" (dòng ' + rowIdx + ').\n' +
    'Bạn có thể chỉnh cột "Rewrite Mode" (rewrite / keep_source) và "Rewrite Tone / Style", rồi chạy "Extract Source".'
  );
}

function menuExtractSource() {
  return withLock_(function () {
    const ctx = getActiveProjectContext_(true);
    const result = extractSourceForArticle_(ctx.sheet, ctx.articleId);
    SpreadsheetApp.getUi().alert(
      'Đã trích xuất nguồn cho ' + ctx.articleId + '.\nKý tự văn bản: ' + result.textLength + '\nẢnh ứng viên tìm thấy: ' + result.imageCount
    );
  });
}

function menuGenerateArticle() {
  return withLock_(function () {
    const ctx = getActiveProjectContext_(true);
    const res = generateEditorialArticle_(ctx.sheet, ctx.articleId, { isReRewrite: false });
    jumpToProjectSection('EDITOR');
    SpreadsheetApp.getUi().alert(
      'Hoàn tất xử lý bài viết ' + ctx.articleId + '!\n' +
      'Chế độ: ' + res.rewriteMode + '\n' +
      'Văn phong: ' + res.tone + '\n' +
      'Tiêu đề: ' + res.title + '\n' +
      'Số content blocks: ' + res.blockCount
    );
  });
}

function menuReRewriteArticle() {
  return withLock_(function () {
    const ctx = getActiveProjectContext_(true);
    const ui = SpreadsheetApp.getUi();
    const toneList = REWRITE_TONES.map(function (t, i) { return (i + 1) + '. ' + t; }).join('\n');
    const prompt = ui.prompt(
      'Rewrite lại bài viết ' + ctx.articleId,
      'Nhập số thứ tự (1-' + REWRITE_TONES.length + ') hoặc gõ văn phong tùy chỉnh (để trống để giữ văn phong hiện tại):\n\n' + toneList,
      ui.ButtonSet.OK_CANCEL
    );
    if (prompt.getSelectedButton() !== ui.Button.OK) return;

    const rawInput = prompt.getResponseText().trim();
    let chosenTone = '';
    if (rawInput) {
      const idx = parseInt(rawInput, 10);
      if (!isNaN(idx) && idx >= 1 && idx <= REWRITE_TONES.length && String(idx) === rawInput) {
        chosenTone = REWRITE_TONES[idx - 1];
      } else {
        chosenTone = rawInput;
      }
    }

    const res = generateEditorialArticle_(ctx.sheet, ctx.articleId, {
      rewriteMode: REWRITE_MODES.REWRITE,
      tone: chosenTone || undefined,
      isReRewrite: true
    });
    jumpToProjectSection('EDITOR');
    ui.alert(
      'Đã Rewrite lại bài ' + ctx.articleId + ' (lần thứ ' + res.rewriteCount + ')!\n' +
      'Văn phong: ' + res.tone + '\nTiêu đề mới: ' + res.title
    );
  });
}

function menuGenerateSeo() {
  return withLock_(function () {
    const ctx = getActiveProjectContext_(true);
    const res = generateSeoForArticle_(ctx.sheet, ctx.articleId);
    jumpToProjectSection('SEO');
    SpreadsheetApp.getUi().alert('Đã tạo SEO cho ' + ctx.articleId + ':\nSEO Title: ' + res.title + '\nKeyphrase: ' + res.focusKeyphrase);
  });
}

function menuValidateArticle() {
  const ctx = getActiveProjectContext_(true);
  const report = validateProjectArticle_(ctx.sheet, ctx.websiteId, ctx.articleId);
  jumpToProjectSection('PUBLISH');
  const msg = [
    'Validation Result cho ' + ctx.articleId + ' (' + ctx.websiteId + '):',
    'Được phép Publish: ' + (report.canPublish ? 'CÓ' : 'KHÔNG (Cần sửa lỗi ERROR trước)'),
    'Errors: ' + report.summary.errors + ' | Warnings: ' + report.summary.warnings + ' | Suggestions: ' + report.summary.suggestions,
    '',
    report.issues.slice(0, 12).map(function (i) { return '[' + i.severity + '] ' + i.field + ': ' + i.message; }).join('\n')
  ].join('\n');
  SpreadsheetApp.getUi().alert(msg);
}

function menuPreviewWebsite() {
  const ctx = getActiveProjectContext_(true);
  openArticleReviewModal_(ctx.sheet, ctx.websiteId, ctx.articleId);
}

function menuPublishSelectedArticle() {
  return withLock_(function () {
    const ui = SpreadsheetApp.getUi();
    const ctx = getActiveProjectContext_(true);
    const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', ctx.websiteId);
    const storageType = site ? String(site['Storage Type'] || 'github').toUpperCase() : 'GITHUB';

    const report = validateProjectArticle_(ctx.sheet, ctx.websiteId, ctx.articleId);
    if (!report.canPublish) {
      jumpToProjectSection('PUBLISH');
      ui.alert('Publish BỊ CHẶN cho ' + ctx.articleId + ': có ' + report.summary.errors + ' lỗi ERROR. Xem cột Validation Report.');
      return;
    }

    const warningNote = report.summary.warnings > 0
      ? '\nCẢNH BÁO: Có ' + report.summary.warnings + ' WARNING. Vui lòng kiểm tra trước khi xác nhận.'
      : '';

    const confirm = ui.alert(
      'Xác nhận Publish (' + storageType + ')',
      'Xuất bản JSON + Ảnh của bài "' + ctx.articleId + '" lên dự án "' + ctx.websiteId + '" qua ' + storageType + '?' + warningNote,
      ui.ButtonSet.YES_NO
    );
    if (confirm !== ui.Button.YES) return;

    const pub = publishProjectArticle_(ctx.sheet, ctx.websiteId, ctx.articleId);
    jumpToProjectSection('PUBLISH');
    ui.alert(
      'Xuất bản thành công lên ' + ctx.websiteId + ' (' + pub.storageType.toUpperCase() + ')!\n' +
      'ID/Commit: ' + pub.commitSha + '\n' +
      'JSON: ' + pub.publishedFiles.join(', ') + '\n' +
      'Ảnh: ' + (pub.imageFiles.length > 0 ? pub.imageFiles.join(', ') : '(dùng đường dẫn ảnh sẵn có)') + '\n' +
      'Trạng thái: ' + pub.deploymentStatus
    );
  });
}

function menuRefreshDeployments() {
  return withLock_(function () {
    const updated = refreshPendingCloudflareDeployments_();
    SpreadsheetApp.getUi().alert('Đã cập nhật trạng thái Cloudflare Pages deployment cho ' + updated + ' bài viết.');
  });
}

function menuViewPublishingLogs() {
  SpreadsheetApp.getActiveSpreadsheet().setActiveSheet(getSheet_(SHEETS.PUBLISH_LOG));
}

function openEditorialSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('SidebarEditor').setTitle('AI Newsroom — Editor & Rewrite');
  SpreadsheetApp.getUi().showSidebar(html);
}

function openSettingsSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('SidebarSettings').setTitle('AI Newsroom Settings');
  SpreadsheetApp.getUi().showSidebar(html);
}

// --- BATCH STATIC PUBLISHING & WEBSITE MANAGEMENT MENU HANDLERS ---

function menuValidateSelectedArticles() {
  const sheet = SpreadsheetApp.getActiveSheet();
  if (!isProjectSheet_(sheet)) {
    throw new Error('Vui lòng mở tab dự án ("SITE: <Website ID>") và chọn các dòng bài viết.');
  }
  const websiteId = getWebsiteIdFromSheet_(sheet);
  const range = sheet.getActiveRange();
  const startRow = Math.max(3, range.getRow());
  const endRow = range.getRow() + range.getNumRows() - 1;
  let pass = 0;
  let fail = 0;
  const details = [];

  for (let r = startRow; r <= endRow; r++) {
    const articleId = String(sheet.getRange(r, 1).getValue() || '').trim();
    if (!articleId) continue;
    const report = validateProjectArticle_(sheet, websiteId, articleId);
    if (report.canPublish) {
      pass++;
    } else {
      fail++;
      details.push(articleId + ': ' + report.summary.errors + ' ERROR(s)');
    }
  }
  SpreadsheetApp.getUi().alert(
    'Batch Validation (' + websiteId + '):\n' +
    'PASS: ' + pass + ' | BLOCKED (ERROR): ' + fail +
    (details.length ? '\n\nChi tiết lỗi:\n' + details.slice(0, 15).join('\n') : '')
  );
}

function menuCreatePublishingBatch() {
  const res = createPublishingBatchFromSelection_();
  SpreadsheetApp.getUi().alert(
    'Đã tạo Batch: ' + res.batchId + '\n' +
    'Số bài đưa vào PUBLISH QUEUE: ' + res.queuedCount + '\n' +
    (res.skipped.length ? '\nBỏ qua (' + res.skipped.length + '):\n' + res.skipped.slice(0, 10).join('\n') : '') +
    '\n\nChạy "AI NEWSROOM -> PUBLISHING -> Publish Batch" để bắt đầu xuất bản.'
  );
}

function menuPublishBatch() {
  const ui = SpreadsheetApp.getUi();
  const pending = getPendingJobs_('');
  if (pending.length === 0) {
    ui.alert('Không có job nào đang chờ (QUEUED/RETRYING) trong PUBLISH QUEUE.');
    return;
  }
  const confirm = ui.alert(
    'Xác nhận Publish Batch',
    'Hiện có ' + pending.length + ' job đang chờ trong PUBLISH QUEUE.\n' +
    'Hệ thống sẽ xử lý tối đa ' + MAX_JOBS_PER_RUN + ' job mỗi đợt và tự động chạy tiếp cho đến khi hoàn tất + Finalize website.\n\nTiếp tục?',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  const res = processPublishingBatch_('');
  ui.alert(
    'Đã xử lý đợt đầu tiên:\n' +
    '- Đã xử lý: ' + res.processed + ' job\n' +
    '- Còn lại (đã đặt trigger chạy tiếp): ' + res.remaining + ' job\n' +
    (res.finalizedWebsites.length ? '- Đã Finalize website: ' + res.finalizedWebsites.join(', ') : '')
  );
}

function menuViewBatchStatus() {
  SpreadsheetApp.getActiveSpreadsheet().setActiveSheet(getSheet_(SHEETS.PUBLISH_BATCHES));
}

function menuRetryFailedJobs() {
  const res = retryFailedJobs_('');
  if (res.requeued === 0) {
    SpreadsheetApp.getUi().alert('Không có job FAILED nào hợp lệ để retry (bỏ qua: ' + res.skipped + ').');
    return;
  }
  const run = processPublishingBatch_('');
  SpreadsheetApp.getUi().alert(
    'Đã đưa lại ' + res.requeued + ' job vào hàng đợi (bỏ qua: ' + res.skipped + ').\n' +
    'Đã xử lý ngay: ' + run.processed + ' job | Còn lại: ' + run.remaining + ' job.'
  );
}

function menuCancelPendingJobs() {
  const ui = SpreadsheetApp.getUi();
  const confirm = ui.alert('Xác nhận hủy', 'Hủy toàn bộ job QUEUED/RETRYING trong PUBLISH QUEUE?', ui.ButtonSet.YES_NO);
  if (confirm !== ui.Button.YES) return;
  const count = cancelPendingJobs_('');
  ui.alert('Đã hủy ' + count + ' job đang chờ và gỡ trigger nền.');
}

function menuSyncPublishingStatus() {
  const synced = syncPublishingStatusFromWorker_('');
  SpreadsheetApp.getUi().alert('Đã đồng bộ trạng thái của ' + synced + ' job từ Cloudflare Publisher Worker.');
}

function menuRebuildWebsite() {
  const ui = SpreadsheetApp.getUi();
  const ctx = getActiveProjectContext_(false);
  const site = findRowByColumn_(SHEETS.WEBSITES, 'Website ID', ctx.websiteId);
  if (!site || !isWorkerStaticBunnySite_(site)) {
    throw new Error('Rebuild Website chỉ áp dụng cho website Static + Bunny (Framework = static, Storage Type = bunny).');
  }
  const confirm = ui.alert(
    'Xác nhận Rebuild Website',
    'Tái tạo toàn bộ news/index.html, index.html, category pages, sitemap.xml và robots.txt cho "' + ctx.websiteId + '"?',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  const res = workerRebuildWebsite_(ctx.websiteId, buildWorkerWebsitePayload_(site));
  ui.alert(
    'Rebuild thành công cho ' + ctx.websiteId + '!\n' +
    'Tổng số bài trong index: ' + (res.rebuild ? res.rebuild.article_count : 0) + '\n' +
    'Số file đã cập nhật: ' + (res.rebuild ? res.rebuild.uploaded_files.length : 0)
  );
}

function menuCheckWorkerConnection() {
  const health = workerHealthCheck_();
  SpreadsheetApp.getUi().alert(
    'Kết nối Cloudflare Publisher Worker THÀNH CÔNG!\n' +
    'Service: ' + (health.service || 'publisher-worker') + '\n' +
    'API Version: ' + (health.api_version || '1.0') + '\n' +
    'Storage: ' + (health.storage_backend || 'ok') + '\n' +
    'Time: ' + (health.timestamp || '')
  );
}
