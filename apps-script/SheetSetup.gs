/**
 * Project-Centric Google Spreadsheet CMS Initializer, Dashboard Sync & Table Styler.
 *
 * - DASHBOARD: Displays summary metrics + clickable list of all Website Projects.
 * - WEBSITES: Directory of all target websites (Next.js, Static HTML/CSS/JS, Astro...)
 *   supporting both GitHub Repository and Bunny Storage publishing destinations.
 * - SITE: <websiteId>: All-in-one project sheet combining INBOX, REWRITE, EDITOR, SEO,
 *   MEDIA (JSON + Images), VALIDATION, and PUBLISH in one tab, with Row 1 quick-jump links,
 *   section divider borders, full header wrapping, zebra striping, and status badges.
 * - PUBLISH LOG: Global immutable audit log of all GitHub commits & Bunny Storage uploads.
 */

const WEBSITES_HEADERS = [
  'Website ID',
  'Website Name',
  'Domain',
  'Framework',
  'Storage Type',
  'GitHub Repository',
  'Branch',
  'Bunny Storage Zone',
  'Bunny Region',
  'Bunny Pull Zone ID',
  'JSON Destination',
  'Image Destination',
  'Image Public Base URL',
  'Preview URL',
  'Cloudflare Pages Project',
  'Website Configuration (JSON)',
  'Publishing Status',
  'Template ID',
  'Template Version'
];

const WEBSITES_COL_WIDTHS = [
  150, 175, 220, 105, 115, 210, 95, 175, 110, 145, 155, 165, 230, 230, 185, 220, 130, 120, 120
];

const PUBLISH_QUEUE_HEADERS = [
  'Job ID',
  'Batch ID',
  'Article ID',
  'Website ID',
  'Action',
  'Status',
  'Attempts',
  'Worker Job ID',
  'Error Message',
  'Created At',
  'Completed At'
];

const PUBLISH_QUEUE_COL_WIDTHS = [
  205, 185, 130, 150, 100, 125, 90, 205, 270, 175, 175
];

const PUBLISH_BATCHES_HEADERS = [
  'Batch ID',
  'Total Articles',
  'Success Count',
  'Failed Count',
  'Pending Count',
  'Processing Count',
  'Website Count',
  'Batch Status',
  'Created At',
  'Completed At'
];

const PUBLISH_BATCHES_COL_WIDTHS = [
  185, 115, 115, 110, 115, 125, 115, 140, 175, 175
];

const PUBLISH_LOG_HEADERS = [
  'Timestamp',
  'Article ID',
  'Website ID',
  'Storage Type',
  'Commit SHA / Upload ID',
  'Published JSON Files',
  'Published Image Files',
  'Publication Time',
  'Deployment / CDN Result',
  'Error Details',
  'Batch ID',
  'Job ID',
  'Action',
  'Article URL'
];

const PUBLISH_LOG_COL_WIDTHS = [
  175, 155, 155, 115, 220, 230, 230, 175, 200, 260, 185, 205, 100, 240
];

/**
 * All-in-one Project Sheet headers (Row 2).
 * Row 1 is a frozen Quick-Jump Navigation Bar across sections!
 */
const PROJECT_HEADERS = [
  // --- SECTION 1: INBOX & REWRITE (Col 1 - 11 / A - K) ---
  'Article ID',
  'Source URL',
  'Source Name',
  'Source Type',
  'Date Added',
  'Processing Status',
  'Rewrite Mode',
  'Rewrite Tone / Style',
  'Rewrite Count',
  'Extracted Text',
  'Error Message',

  // --- SECTION 2: EDITOR (Col 12 - 21 / L - U) ---
  'Title',
  'Slug',
  'Excerpt',
  'Structured Content Blocks (JSON)',
  'Category',
  'Tags',
  'Author',
  'Source Attribution (JSON)',
  'Editorial Status',
  'Modified Date',

  // --- SECTION 3: SEO (Col 22 - 31 / V - AE) ---
  'SEO Title',
  'Meta Description',
  'Focus Keyphrase',
  'Keyphrase Synonyms',
  'Canonical',
  'Robots Directives (JSON)',
  'Open Graph (JSON)',
  'Twitter Card (JSON)',
  'Schema Type',
  'Breadcrumb Title',

  // --- SECTION 4: MEDIA - IMAGES (Col 32 - 41 / AF - AO) ---
  'Featured Image Path',
  'Original Image URL',
  'Image Filename',
  'Image Alt Text',
  'Image Caption',
  'Image Credit',
  'Image Width',
  'Image Height',
  'Image MIME Type',
  'Candidate / Gallery Images (JSON)',

  // --- SECTION 5: VALIDATION & PUBLISH (Col 42 - 53 / AP - BA) ---
  'Validation Status',
  'Validation Report',
  'Publication Date',
  'Last Commit / Upload ID',
  'Deployment / CDN Status',
  'Last Preview URL',
  'Notes',
  'Publish Status',
  'Published URL',
  'Content Hash',
  'Last Publish Error',
  'Last Job ID'
];

const PROJECT_COL_WIDTHS = [
  // INBOX & REWRITE (11)
  155, 230, 145, 115, 165, 135, 125, 220, 105, 220, 220,
  // EDITOR (10)
  260, 210, 260, 230, 130, 175, 135, 210, 130, 165,
  // SEO (10)
  240, 270, 175, 185, 210, 185, 200, 200, 130, 185,
  // MEDIA (10)
  220, 220, 175, 210, 200, 145, 100, 100, 120, 220,
  // VALIDATION & PUBLISH (12)
  135, 270, 165, 200, 185, 230, 200, 135, 240, 185, 240, 195
];

const PROJECT_SECTIONS = {
  INBOX: { label: '📥 INBOX & REWRITE', startCol: 1, endCol: 11, colLetter: 'A', color: '#1e3a8a' },
  EDITOR: { label: '✍️ EDITOR', startCol: 12, endCol: 21, colLetter: 'L', color: '#065f46' },
  SEO: { label: '🔍 SEO', startCol: 22, endCol: 31, colLetter: 'V', color: '#5b21b6' },
  MEDIA: { label: '🖼️ MEDIA (JSON + ẢNH)', startCol: 32, endCol: 41, colLetter: 'AF', color: '#9a3412' },
  PUBLISH: { label: '🚀 VALIDATION & PUBLISH', startCol: 42, endCol: 53, colLetter: 'AP', color: '#991b1b' }
};

function getProjectSheetName_(websiteId) {
  return PROJECT_SHEET_PREFIX + String(websiteId || '').trim();
}

function isProjectSheet_(sheet) {
  return Boolean(sheet && sheet.getName().indexOf(PROJECT_SHEET_PREFIX) === 0);
}

function getWebsiteIdFromSheet_(sheet) {
  if (!isProjectSheet_(sheet)) return '';
  return sheet.getName().slice(PROJECT_SHEET_PREFIX.length).trim();
}

function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureBaseSheet_(ss, SHEETS.DASHBOARD, null);
  ensureBaseSheet_(ss, SHEETS.WEBSITES, WEBSITES_HEADERS);
  ensureBaseSheet_(ss, SHEETS.PUBLISH_QUEUE, PUBLISH_QUEUE_HEADERS);
  ensureBaseSheet_(ss, SHEETS.PUBLISH_BATCHES, PUBLISH_BATCHES_HEADERS);
  ensureBaseSheet_(ss, SHEETS.PUBLISH_LOG, PUBLISH_LOG_HEADERS);

  // Add helpful dropdowns on WEBSITES sheet
  const sitesSheet = ss.getSheetByName(SHEETS.WEBSITES);
  sitesSheet.getRange('D2:D200').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['nextjs', 'static', 'astro', 'react', 'hugo', 'custom'], true).build()
  );
  sitesSheet.getRange('E2:E200').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['github', 'bunny'], true).build()
  );

  // Seed 2 example rows if WEBSITES is empty so user sees both GitHub & Bunny + Next.js & Static
  if (sitesSheet.getLastRow() === 1) {
    sitesSheet.appendRow([
      'tech-pulse-next',
      'TechPulse Next',
      'https://techpulse.example.com',
      'nextjs',
      'github',
      'your-org/techpulse-next',
      'main',
      '',
      '',
      '',
      'content/posts',
      'public/images/posts',
      '/images/posts',
      'https://techpulse.example.com/preview',
      'techpulse-next',
      '',
      'active',
      '',
      ''
    ]);
    sitesSheet.appendRow([
      'daily-brief-static',
      'Daily Brief Static',
      'https://dailybrief.example.com',
      'static',
      'bunny',
      '',
      '',
      'daily-brief-storage',
      'sg',
      '',
      'content/posts',
      'images/posts',
      'https://cdn.dailybrief.example.com/images/posts',
      'https://dailybrief.example.com/preview',
      '',
      '',
      'active',
      'NEWS01',
      '1.0.0'
    ]);
  }

  syncAllProjectSheetsAndDashboard_();
  SpreadsheetApp.getUi().alert(
    'PostCMS initialized & styled!\n\n' +
    '- DASHBOARD shows all websites with clickable jump links.\n' +
    '- Each website has its own all-in-one tab ("SITE: <Website ID>") with full borders, wrapped titles, section dividers, and Quick-Jump buttons.'
  );
}

function ensureBaseSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (headers && sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Creates/updates a dedicated all-in-one tab for every website in WEBSITES,
 * refreshes DASHBOARD hyperlinks, and applies clean visual table formatting to all sheets.
 */
function syncAllProjectSheetsAndDashboard_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const dashboardSheet = ss.getSheetByName(SHEETS.DASHBOARD) || ss.insertSheet(SHEETS.DASHBOARD);
  const dashboardGid = dashboardSheet.getSheetId();
  const websites = getAllRowsAsObjects_(SHEETS.WEBSITES);

  // Ensure & style global sheets (WEBSITES, PUBLISH QUEUE, PUBLISH BATCHES, PUBLISH LOG)
  const sitesSheet = ensureBaseSheet_(ss, SHEETS.WEBSITES, WEBSITES_HEADERS);
  ensureColumnsExist_(sitesSheet, 1, WEBSITES_HEADERS);
  styleStandardTable_(sitesSheet, WEBSITES_COL_WIDTHS, '#1e293b');

  const queueSheet = ensureBaseSheet_(ss, SHEETS.PUBLISH_QUEUE, PUBLISH_QUEUE_HEADERS);
  ensureColumnsExist_(queueSheet, 1, PUBLISH_QUEUE_HEADERS);
  styleStandardTable_(queueSheet, PUBLISH_QUEUE_COL_WIDTHS, '#1e3a8a');

  const batchesSheet = ensureBaseSheet_(ss, SHEETS.PUBLISH_BATCHES, PUBLISH_BATCHES_HEADERS);
  ensureColumnsExist_(batchesSheet, 1, PUBLISH_BATCHES_HEADERS);
  styleStandardTable_(batchesSheet, PUBLISH_BATCHES_COL_WIDTHS, '#065f46');

  const logSheet = ensureBaseSheet_(ss, SHEETS.PUBLISH_LOG, PUBLISH_LOG_HEADERS);
  ensureColumnsExist_(logSheet, 1, PUBLISH_LOG_HEADERS);
  styleStandardTable_(logSheet, PUBLISH_LOG_COL_WIDTHS, '#0f172a');

  websites.forEach(function (site) {
    const siteId = String(site['Website ID'] || '').trim();
    if (!siteId) return;
    ensureProjectSheet_(ss, site, dashboardGid);
  });

  renderDashboard_(ss, dashboardSheet, websites);
  return websites.length;
}

function styleStandardTable_(sheet, colWidths, headerBg) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const totalRows = Math.max(sheet.getLastRow() + 12, 20);

  // Header row (Row 1)
  const headerRange = sheet.getRange(1, 1, 1, lastCol);
  headerRange
    .setBackground(headerBg || '#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(10)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeight(1, 38);
  sheet.setFrozenRows(1);

  // Data rows (Row 2..totalRows)
  const dataRowCount = totalRows - 1;
  const dataRange = sheet.getRange(2, 1, dataRowCount, lastCol);
  dataRange
    .setVerticalAlignment('middle')
    .setFontSize(10)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeights(2, dataRowCount, 30);

  // Zebra striping on data rows
  const bgs = [];
  for (let r = 0; r < dataRowCount; r++) {
    const bg = r % 2 === 0 ? '#ffffff' : '#f8fafc';
    bgs.push(new Array(lastCol).fill(bg));
  }
  dataRange.setBackgrounds(bgs);

  // Full clean grid borders + thicker header bottom border
  sheet.getRange(1, 1, totalRows, lastCol).setBorder(
    true, true, true, true, true, true,
    '#cbd5e1', SpreadsheetApp.BorderStyle.SOLID
  );
  headerRange.setBorder(
    true, true, true, true, true, false,
    '#0f172a', SpreadsheetApp.BorderStyle.SOLID_MEDIUM
  );

  // Set generous column widths
  for (let c = 0; c < lastCol; c++) {
    sheet.setColumnWidth(c + 1, (colWidths && colWidths[c]) ? colWidths[c] : 165);
  }
}

function ensureProjectSheet_(ss, site, dashboardGid) {
  const siteId = String(site['Website ID']).trim();
  const tabName = getProjectSheetName_(siteId);
  let sheet = ss.getSheetByName(tabName);
  const isNew = !sheet;
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
  }

  const gid = sheet.getSheetId();
  const totalCols = PROJECT_HEADERS.length;

  // Row 1: Quick-Jump Navigation Bar (use ';' separator for universal locale compatibility, incl. vi_VN)
  const navValues = new Array(totalCols).fill('');
  const navBg = new Array(totalCols).fill('#f1f5f9');
  const navFontColors = new Array(totalCols).fill('#1e293b');

  function setNavPill(idx, formula) {
    navValues[idx] = formula;
    navBg[idx] = '#e0f2fe';
    navFontColors[idx] = '#0369a1';
  }

  setNavPill(0, '=HYPERLINK("#gid=' + dashboardGid + '&range=A1";"⬅ DASHBOARD")');
  navValues[1] = 'Dự án: ' + (site['Website Name'] || siteId) + ' (' + (site['Framework'] || 'static') + ' / ' + (site['Storage Type'] || 'github') + ')';
  navBg[1] = '#e2e8f0';
  setNavPill(2, '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.INBOX.colLetter + '3";"📥 INBOX")');
  setNavPill(3, '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.EDITOR.colLetter + '3";"✍️ EDITOR")');
  setNavPill(4, '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.SEO.colLetter + '3";"🔍 SEO")');
  setNavPill(5, '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.MEDIA.colLetter + '3";"🖼️ MEDIA")');
  setNavPill(6, '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.PUBLISH.colLetter + '3";"🚀 PUBLISH")');

  // Repeat section jump links at each section start so editors can jump back from anywhere!
  Object.keys(PROJECT_SECTIONS).forEach(function (key) {
    const sec = PROJECT_SECTIONS[key];
    if (sec.startCol > 1) {
      navValues[sec.startCol - 1] = sec.label;
      navBg[sec.startCol - 1] = sec.color;
      navFontColors[sec.startCol - 1] = '#ffffff';
      setNavPill(sec.startCol, '=HYPERLINK("#gid=' + dashboardGid + '&range=A1";"⬅ DASHBOARD")');
      setNavPill(sec.startCol + 1, '=HYPERLINK("#gid=' + gid + '&range=A3";"📥 INBOX")');
      setNavPill(sec.startCol + 2, '=HYPERLINK("#gid=' + gid + '&range=L3";"✍️ EDITOR")');
      setNavPill(sec.startCol + 3, '=HYPERLINK("#gid=' + gid + '&range=V3";"🔍 SEO")');
      setNavPill(sec.startCol + 4, '=HYPERLINK("#gid=' + gid + '&range=AF3";"🖼️ MEDIA")');
      setNavPill(sec.startCol + 5, '=HYPERLINK("#gid=' + gid + '&range=AP3";"🚀 PUBLISH")');
    }
  });

  const navRange = sheet.getRange(1, 1, 1, totalCols);
  navRange
    .setValues([navValues])
    .setBackgrounds([navBg])
    .setFontColors([navFontColors])
    .setFontWeight('bold')
    .setFontSize(10)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sheet.setRowHeight(1, 34);

  if (isNew || sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, totalCols).setValues([PROJECT_HEADERS]);
    sheet.setFrozenRows(2);
    sheet.setFrozenColumns(1);

    // Data validations for dropdown columns (starting Row 3)
    sheet.getRange('F3:F500').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['new', 'extracting', 'extracted', 'generated', 'error'], true).build()
    );
    sheet.getRange('G3:G500').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList([REWRITE_MODES.REWRITE, REWRITE_MODES.KEEP_SOURCE], true).build()
    );
    sheet.getRange('H3:H500').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(REWRITE_TONES, true).setAllowInvalid(true).build()
    );
    sheet.getRange('T3:T500').setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['draft', 'in_review', 'approved', 'published', 'archived'], true).build()
    );
  } else {
    // Non-destructively append any newly added headers (e.g., Batch Publishing columns)
    ensureColumnsExist_(sheet, 2, PROJECT_HEADERS);
  }

  styleProjectSheet_(sheet);
  return sheet;
}

function styleProjectSheet_(sheet) {
  const totalCols = PROJECT_HEADERS.length;
  const totalRows = Math.max(sheet.getLastRow() + 18, 25);
  const dataRowCount = totalRows - 2;

  // Row 2: Color-coded wrapped headers (show 100% of column title text!)
  const headerRange = sheet.getRange(2, 1, 1, totalCols);
  headerRange
    .setFontWeight('bold')
    .setFontColor('#ffffff')
    .setFontSize(10)
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeight(2, 42);

  Object.keys(PROJECT_SECTIONS).forEach(function (key) {
    const sec = PROJECT_SECTIONS[key];
    sheet.getRange(2, sec.startCol, 1, sec.endCol - sec.startCol + 1).setBackground(sec.color);
  });

  // Data rows (Row 3..totalRows): Zebra striping + comfortable padding
  const dataRange = sheet.getRange(3, 1, dataRowCount, totalCols);
  dataRange
    .setVerticalAlignment('middle')
    .setFontSize(10)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeights(3, dataRowCount, 30);

  // Clip ultra-long raw JSON / Extracted Text columns so rows stay compact and clean
  [10, 15, 19, 27, 28, 29, 41].forEach(function (colIdx) {
    sheet.getRange(3, colIdx, dataRowCount, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  });

  // Center short badge/number columns
  [4, 6, 7, 9, 20, 30, 38, 39, 40, 42].forEach(function (colIdx) {
    sheet.getRange(3, colIdx, dataRowCount, 1).setHorizontalAlignment('center');
  });

  const bgs = [];
  for (let r = 0; r < dataRowCount; r++) {
    const bg = r % 2 === 0 ? '#ffffff' : '#f8fafc';
    bgs.push(new Array(totalCols).fill(bg));
  }
  dataRange.setBackgrounds(bgs);

  // Full grid borders across entire table
  sheet.getRange(1, 1, totalRows, totalCols).setBorder(
    true, true, true, true, true, true,
    '#cbd5e1', SpreadsheetApp.BorderStyle.SOLID
  );
  // Crisp medium bottom border under Row 1 nav bar and Row 2 header
  sheet.getRange(1, 1, 1, totalCols).setBorder(
    null, null, true, null, null, null,
    '#94a3b8', SpreadsheetApp.BorderStyle.SOLID_MEDIUM
  );
  headerRange.setBorder(
    null, null, true, null, null, null,
    '#0f172a', SpreadsheetApp.BorderStyle.SOLID_MEDIUM
  );

  // Thick vertical divider border at the start of each section (EDITOR, SEO, MEDIA, PUBLISH)
  Object.keys(PROJECT_SECTIONS).forEach(function (key) {
    const sec = PROJECT_SECTIONS[key];
    if (sec.startCol > 1) {
      sheet.getRange(1, sec.startCol, totalRows, 1).setBorder(
        null, true, null, null, null, null,
        '#334155', SpreadsheetApp.BorderStyle.SOLID_THICK
      );
    }
  });

  // Set generous column widths so every title and value is readable
  for (let c = 0; c < totalCols; c++) {
    sheet.setColumnWidth(c + 1, PROJECT_COL_WIDTHS[c] || 165);
  }

  // Conditional formatting badges for statuses
  const rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('published').setBackground('#dcfce7').setFontColor('#166534').setBold(true)
      .setRanges([sheet.getRange('T3:T500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('approved').setBackground('#dbeafe').setFontColor('#1e40af').setBold(true)
      .setRanges([sheet.getRange('T3:T500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('in_review').setBackground('#fef3c7').setFontColor('#92400e').setBold(true)
      .setRanges([sheet.getRange('T3:T500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('PASS').setBackground('#dcfce7').setFontColor('#166534').setBold(true)
      .setRanges([sheet.getRange('AP3:AP500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('WARNING').setBackground('#fef9c3').setFontColor('#854d0e').setBold(true)
      .setRanges([sheet.getRange('AP3:AP500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('ERROR').setBackground('#fee2e2').setFontColor('#991b1b').setBold(true)
      .setRanges([sheet.getRange('AP3:AP500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('error').setBackground('#fee2e2').setFontColor('#991b1b').setBold(true)
      .setRanges([sheet.getRange('F3:F500')]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('generated').setBackground('#dcfce7').setFontColor('#166534').setBold(true)
      .setRanges([sheet.getRange('F3:F500')]).build()
  ];
  sheet.setConditionalFormatRules(rules);
}

function ensureColumnsExist_(sheet, headerRow, expectedHeaders) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const current = sheet.getRange(headerRow, 1, 1, lastCol).getValues()[0];
  const existingSet = {};
  current.forEach(function (h) {
    if (h) existingSet[String(h).trim()] = true;
  });
  let nextCol = lastCol;
  expectedHeaders.forEach(function (h) {
    if (!existingSet[h]) {
      nextCol++;
      sheet.getRange(headerRow, nextCol).setValue(h);
    }
  });
}

function renderDashboard_(ss, sheet, websites) {
  sheet.clear();
  sheet.clearConditionalFormatRules();
  const websitesSheet = ss.getSheetByName(SHEETS.WEBSITES);
  const logSheet = ss.getSheetByName(SHEETS.PUBLISH_LOG);

  // Row 1: Main Banner
  sheet.getRange('A1:I1').merge()
    .setValue('📰 GOOGLE SHEETS CMS + AI NEWSROOM — PROJECT DASHBOARD')
    .setFontWeight('bold')
    .setFontSize(14)
    .setBackground('#0f172a')
    .setFontColor('#ffffff')
    .setVerticalAlignment('middle')
    .setHorizontalAlignment('left');
  sheet.setRowHeight(1, 44);

  // Row 2: Quick Action Bar
  sheet.getRange('A2:I2').setValues([[
    '=HYPERLINK("#gid=' + websitesSheet.getSheetId() + '&range=A1";"⚙️ QUẢN LÝ DANH SÁCH WEBSITES")',
    '=HYPERLINK("#gid=' + logSheet.getSheetId() + '&range=A1";"📜 XEM PUBLISH LOG")',
    'Tổng số dự án: ' + websites.length,
    'Cập nhật: ' + new Date().toLocaleString(),
    '', '', '', '', ''
  ]]);
  sheet.getRange('A2:I2')
    .setFontWeight('bold')
    .setFontSize(10)
    .setBackground('#f1f5f9')
    .setVerticalAlignment('middle');
  sheet.getRange('A2:B2')
    .setBackground('#e0f2fe')
    .setHorizontalAlignment('center')
    .setBorder(true, true, true, true, true, true, '#7dd3fc', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange('C2:I2')
    .setBorder(true, true, true, true, false, false, '#cbd5e1', SpreadsheetApp.BorderStyle.SOLID);
  sheet.setRowHeight(2, 36);

  // Row 3: Clean visual spacer
  sheet.setRowHeight(3, 14);

  // Row 4: Project Directory Table Headers
  const dirHeaders = [
    'Website ID',
    'Tên Dự Án / Website',
    'Mở Tab Dự Án\n(Nhấp để nhảy tới)',
    'Framework',
    'Storage\n(Đích xuất bản)',
    'Đích lưu\n(GitHub Repo / Bunny Zone)',
    'Tổng\nbài viết',
    'Đã\nxuất bản',
    'Bài lỗi /\nCần sửa'
  ];
  const headerRange = sheet.getRange(4, 1, 1, dirHeaders.length);
  headerRange.setValues([dirHeaders])
    .setFontWeight('bold')
    .setFontSize(10)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
  sheet.setRowHeight(4, 42);

  const rows = websites.map(function (site) {
    const siteId = String(site['Website ID'] || '').trim();
    const tabName = getProjectSheetName_(siteId);
    const tabSheet = ss.getSheetByName(tabName);
    const tabGid = tabSheet ? tabSheet.getSheetId() : 0;
    const escapedTab = "'" + tabName.replace(/'/g, "''") + "'";
    const storageType = String(site['Storage Type'] || 'github').toLowerCase();
    const targetAddr = storageType === 'bunny'
      ? ('Bunny: ' + (site['Bunny Storage Zone'] || '(chưa điền)'))
      : ('GitHub: ' + (site['GitHub Repository'] || '(chưa điền)'));

    return [
      siteId,
      site['Website Name'] || siteId,
      tabGid ? '=HYPERLINK("#gid=' + tabGid + '&range=A3";"👉 Mở ' + (site['Website Name'] || siteId) + '")' : '(Chưa tạo tab)',
      site['Framework'] || 'static',
      storageType.toUpperCase(),
      targetAddr,
      '=COUNTA(' + escapedTab + '!A3:A)',
      '=COUNTIF(' + escapedTab + '!T3:T;"published")',
      '=COUNTIF(' + escapedTab + '!F3:F;"error")+COUNTIF(' + escapedTab + '!AP3:AP;"ERROR")'
    ];
  });

  if (rows.length > 0) {
    const dataRange = sheet.getRange(5, 1, rows.length, dirHeaders.length);
    dataRange.setValues(rows)
      .setFontSize(10)
      .setVerticalAlignment('middle')
      .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);
    sheet.setRowHeights(5, rows.length, 36);

    // Zebra striping + styled jump button column
    const bgs = [];
    for (let r = 0; r < rows.length; r++) {
      const baseBg = r % 2 === 0 ? '#ffffff' : '#f8fafc';
      const rowBg = new Array(dirHeaders.length).fill(baseBg);
      rowBg[2] = '#eff6ff'; // Soft blue button highlight for "Mở Tab Dự Án"
      bgs.push(rowBg);
    }
    dataRange.setBackgrounds(bgs);

    sheet.getRange(5, 1, rows.length, 1).setFontWeight('bold');
    sheet.getRange(5, 3, rows.length, 1).setFontWeight('bold').setHorizontalAlignment('center');
    sheet.getRange(5, 4, rows.length, 2).setHorizontalAlignment('center').setFontWeight('bold');
    sheet.getRange(5, 7, rows.length, 3).setHorizontalAlignment('center').setFontWeight('bold').setFontSize(11);

    // Full borders for the entire Dashboard Project table
    sheet.getRange(4, 1, rows.length + 1, dirHeaders.length).setBorder(
      true, true, true, true, true, true,
      '#cbd5e1', SpreadsheetApp.BorderStyle.SOLID
    );
    headerRange.setBorder(
      true, true, true, true, true, false,
      '#0f172a', SpreadsheetApp.BorderStyle.SOLID_MEDIUM
    );

    // Conditional formatting: green for published > 0, red for errors > 0
    sheet.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule()
        .whenNumberGreaterThan(0).setBackground('#dcfce7').setFontColor('#166534')
        .setRanges([sheet.getRange(5, 8, rows.length, 1)]).build(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenNumberGreaterThan(0).setBackground('#fee2e2').setFontColor('#991b1b')
        .setRanges([sheet.getRange(5, 9, rows.length, 1)]).build()
    ]);
  }

  // Generous column widths so EVERY title and link fits completely
  [160, 210, 240, 115, 145, 270, 105, 105, 115].forEach(function (w, idx) {
    sheet.setColumnWidth(idx + 1, w);
  });
  sheet.setFrozenRows(4);
}
