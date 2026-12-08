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

  ui.createMenu('AI NEWSROOM')
    .addItem('➕ Import Article URL (vào dự án đang mở)', 'menuImportArticleUrl')
    .addItem('📥 Extract Source', 'menuExtractSource')
    .addItem('✍️ Generate Article (theo chế độ Rewrite/Keep Source)', 'menuGenerateArticle')
    .addItem('🔄 Rewrite lại (Đổi văn phong / Viết lại)', 'menuReRewriteArticle')
    .addItem('🔍 Generate SEO', 'menuGenerateSeo')
    .addSeparator()
    .addItem('✅ Validate Article', 'menuValidateArticle')
    .addItem('👁️ Preview Website (Giao diện thật)', 'menuPreviewWebsite')
    .addItem('🚀 Publish Selected Article (GitHub / Bunny)', 'menuPublishSelectedArticle')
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
  const articleId = generateArticleId_();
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
  const preview = requestWebsitePreview_(ctx.sheet, ctx.websiteId, ctx.articleId);
  SpreadsheetApp.getUi().alert('Link xem trước trên giao diện thật của "' + ctx.websiteId + '" (hết hạn sau 15 phút, noindex):\n\n' + preview.previewUrl);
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
