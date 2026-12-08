/**
 * Project-Centric Google Spreadsheet CMS Initializer & Dashboard Sync.
 *
 * - DASHBOARD: Displays summary metrics + clickable list of all Website Projects.
 *   Clicking a project link jumps straight to that project's dedicated all-in-one sheet tab.
 * - WEBSITES: Directory of all target websites (Next.js, Static HTML/CSS/JS, Astro...)
 *   supporting both GitHub Repository and Bunny Storage publishing destinations.
 * - SITE: <websiteId>: All-in-one project sheet combining INBOX, REWRITE, EDITOR, SEO,
 *   MEDIA (JSON + Images), VALIDATION, and PUBLISH in one tab, with Row 1 quick-jump links.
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
  'Publishing Status'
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
  'Error Details'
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

  // --- SECTION 4: MEDIA - IMAGES (Col 32 - 42 / AF - AP) ---
  'Featured Image Path',
  'Original Image URL',
  'Image Filename',
  'Image Alt Text',
  'Image Caption',
  'Image Credit',
  'Image License / Rights',
  'Image Width',
  'Image Height',
  'Image MIME Type',
  'Candidate / Gallery Images (JSON)',

  // --- SECTION 5: VALIDATION & PUBLISH (Col 43 - 49 / AQ - AW) ---
  'Validation Status',
  'Validation Report',
  'Publication Date',
  'Last Commit / Upload ID',
  'Deployment / CDN Status',
  'Last Preview URL',
  'Notes'
];

const PROJECT_SECTIONS = {
  INBOX: { label: '📥 INBOX & REWRITE', startCol: 1, endCol: 11, colLetter: 'A', color: '#1e3a8a' },
  EDITOR: { label: '✍️ EDITOR', startCol: 12, endCol: 21, colLetter: 'L', color: '#065f46' },
  SEO: { label: '🔍 SEO', startCol: 22, endCol: 31, colLetter: 'V', color: '#5b21b6' },
  MEDIA: { label: '🖼️ MEDIA (JSON + ẢNH)', startCol: 32, endCol: 42, colLetter: 'AF', color: '#9a3412' },
  PUBLISH: { label: '🚀 VALIDATION & PUBLISH', startCol: 43, endCol: 49, colLetter: 'AQ', color: '#991b1b' }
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
      'active'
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
      'active'
    ]);
  }

  syncAllProjectSheetsAndDashboard_();
  SpreadsheetApp.getUi().alert(
    'PostCMS initialized!\n\n' +
    '- DASHBOARD shows all websites with clickable jump links.\n' +
    '- Each website has its own all-in-one tab ("SITE: <Website ID>") with Quick-Jump buttons for INBOX, EDITOR, SEO, MEDIA, and PUBLISH.'
  );
}

function ensureBaseSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (headers && sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#111827')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Creates/updates a dedicated all-in-one tab for every website in WEBSITES
 * and refreshes the DASHBOARD project directory with clickable #gid hyperlinks.
 */
function syncAllProjectSheetsAndDashboard_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const dashboardSheet = ss.getSheetByName(SHEETS.DASHBOARD) || ss.insertSheet(SHEETS.DASHBOARD);
  const dashboardGid = dashboardSheet.getSheetId();
  const websites = getAllRowsAsObjects_(SHEETS.WEBSITES);

  websites.forEach(function (site) {
    const siteId = String(site['Website ID'] || '').trim();
    if (!siteId) return;
    ensureProjectSheet_(ss, site, dashboardGid);
  });

  renderDashboard_(ss, dashboardSheet, websites);
  return websites.length;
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

  // Row 1: Quick-Jump Navigation Bar (use ';' separator for universal locale compatibility, incl. vi_VN)
  const navValues = new Array(PROJECT_HEADERS.length).fill('');
  navValues[0] = '=HYPERLINK("#gid=' + dashboardGid + '&range=A1";"⬅ DASHBOARD")';
  navValues[1] = 'Dự án: ' + (site['Website Name'] || siteId) + ' (' + (site['Framework'] || 'static') + ' / ' + (site['Storage Type'] || 'github') + ')';
  navValues[2] = '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.INBOX.colLetter + '3";"📥 INBOX & REWRITE")';
  navValues[3] = '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.EDITOR.colLetter + '3";"✍️ EDITOR")';
  navValues[4] = '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.SEO.colLetter + '3";"🔍 SEO")';
  navValues[5] = '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.MEDIA.colLetter + '3";"🖼️ MEDIA")';
  navValues[6] = '=HYPERLINK("#gid=' + gid + '&range=' + PROJECT_SECTIONS.PUBLISH.colLetter + '3";"🚀 PUBLISH")';

  // Repeat section jump links at each section start so editors can jump back from anywhere on the sheet!
  Object.keys(PROJECT_SECTIONS).forEach(function (key) {
    const sec = PROJECT_SECTIONS[key];
    if (sec.startCol > 1) {
      navValues[sec.startCol - 1] = sec.label;
      navValues[sec.startCol] = '=HYPERLINK("#gid=' + dashboardGid + '&range=A1";"⬅ DASHBOARD")';
      navValues[sec.startCol + 1] = '=HYPERLINK("#gid=' + gid + '&range=A3";"📥 INBOX")';
      navValues[sec.startCol + 2] = '=HYPERLINK("#gid=' + gid + '&range=L3";"✍️ EDITOR")';
      navValues[sec.startCol + 3] = '=HYPERLINK("#gid=' + gid + '&range=V3";"🔍 SEO")';
      navValues[sec.startCol + 4] = '=HYPERLINK("#gid=' + gid + '&range=AF3";"🖼️ MEDIA")';
      navValues[sec.startCol + 5] = '=HYPERLINK("#gid=' + gid + '&range=AQ3";"🚀 PUBLISH")';
    }
  });

  sheet.getRange(1, 1, 1, PROJECT_HEADERS.length).setValues([navValues]);
  sheet.getRange(1, 1, 1, PROJECT_HEADERS.length)
    .setBackground('#f3f4f6')
    .setFontWeight('bold')
    .setFontSize(10);
  sheet.setRowHeight(1, 30);

  if (isNew || sheet.getLastRow() < 2) {
    sheet.getRange(2, 1, 1, PROJECT_HEADERS.length).setValues([PROJECT_HEADERS]);
    sheet.getRange(2, 1, 1, PROJECT_HEADERS.length)
      .setFontWeight('bold')
      .setFontColor('#ffffff');

    // Color-code section headers on Row 2
    Object.keys(PROJECT_SECTIONS).forEach(function (key) {
      const sec = PROJECT_SECTIONS[key];
      sheet.getRange(2, sec.startCol, 1, sec.endCol - sec.startCol + 1).setBackground(sec.color);
    });

    sheet.setFrozenRows(2);
    sheet.setFrozenColumns(1); // Keep Article ID visible while scrolling horizontally!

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
  }

  return sheet;
}

function renderDashboard_(ss, sheet, websites) {
  sheet.clear();
  const websitesSheet = ss.getSheetByName(SHEETS.WEBSITES);
  const logSheet = ss.getSheetByName(SHEETS.PUBLISH_LOG);

  sheet.getRange('A1:I1').merge()
    .setValue('GOOGLE SHEETS CMS + AI NEWSROOM — PROJECT DASHBOARD')
    .setFontWeight('bold')
    .setFontSize(14)
    .setBackground('#111827')
    .setFontColor('#ffffff');
  sheet.setRowHeight(1, 36);

  // Quick links to global sheets (use ';' separator for universal locale compatibility)
  sheet.getRange('A2:D2').setValues([[
    '=HYPERLINK("#gid=' + websitesSheet.getSheetId() + '&range=A1";"⚙️ QUẢN LÝ DANH SÁCH WEBSITES")',
    '=HYPERLINK("#gid=' + logSheet.getSheetId() + '&range=A1";"📜 XEM PUBLISH LOG")',
    'Tổng số dự án: ' + websites.length,
    'Cập nhật: ' + new Date().toLocaleString()
  ]]);
  sheet.getRange('A2:D2').setFontWeight('bold').setBackground('#e5e7eb');

  // Project Directory Table (Row 4 header)
  const dirHeaders = [
    'Website ID',
    'Tên Dự Án / Website',
    'Mở Tab Dự Án (Nhấp để nhảy tới)',
    'Framework',
    'Storage (Đích xuất bản)',
    'Đích lưu (Repo / Bunny Zone)',
    'Tổng bài viết',
    'Đã xuất bản',
    'Bài lỗi / Cần sửa'
  ];
  sheet.getRange(4, 1, 1, dirHeaders.length).setValues([dirHeaders])
    .setFontWeight('bold')
    .setBackground('#1f2937')
    .setFontColor('#ffffff');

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
      '=COUNTIF(' + escapedTab + '!F3:F;"error")+COUNTIF(' + escapedTab + '!AQ3:AQ;"ERROR")'
    ];
  });

  if (rows.length > 0) {
    sheet.getRange(5, 1, rows.length, dirHeaders.length).setValues(rows);
    sheet.getRange(5, 3, rows.length, 1).setFontWeight('bold').setBackground('#eff6ff');
  }

  // Column widths for readability
  [140, 180, 220, 95, 130, 230, 105, 105, 120].forEach(function (w, idx) {
    sheet.setColumnWidth(idx + 1, w);
  });
  sheet.setFrozenRows(4);
}
