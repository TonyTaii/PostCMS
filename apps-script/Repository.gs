/**
 * Spreadsheet Data Repository (Project-Centric All-in-One Tab + Global Sheets).
 * Automatically detects the active project tab ("SITE: <websiteId>") where headers are on Row 2
 * and data starts on Row 3, while global sheets (WEBSITES, PUBLISH LOG) have headers on Row 1.
 */

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new Error('Sheet "' + name + '" not found. Run AI NEWSROOM -> Setup / Sync CMS Sheets first.');
  }
  return sheet;
}

function getHeaderRowIndex_(sheet) {
  return isProjectSheet_(sheet) ? 2 : 1;
}

function getAllRowsAsObjects_(sheetOrName) {
  const sheet = typeof sheetOrName === 'string' ? getSheet_(sheetOrName) : sheetOrName;
  const headerRow = getHeaderRowIndex_(sheet);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= headerRow || lastCol < 1) return [];

  const data = sheet.getRange(headerRow, 1, lastRow - headerRow + 1, lastCol).getValues();
  const headers = data[0];
  const results = [];
  for (let r = 1; r < data.length; r++) {
    const obj = { _rowIndex: headerRow + r, _sheetName: sheet.getName() };
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = data[r][c];
      if (data[r][c] !== '' && data[r][c] !== null) hasValue = true;
    }
    if (hasValue) results.push(obj);
  }
  return results;
}

function findRowByColumn_(sheetOrName, columnHeader, value) {
  const rows = getAllRowsAsObjects_(sheetOrName);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][columnHeader]) === String(value)) {
      return rows[i];
    }
  }
  return null;
}

function upsertRowByColumn_(sheetOrName, keyColumn, keyValue, fields) {
  const sheet = typeof sheetOrName === 'string' ? getSheet_(sheetOrName) : sheetOrName;
  const headerRow = getHeaderRowIndex_(sheet);
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(headerRow, 1, 1, lastCol).getValues()[0];
  const existing = findRowByColumn_(sheet, keyColumn, keyValue);

  if (existing) {
    const rowValues = headers.map(function (h) {
      return fields.hasOwnProperty(h) ? fields[h] : existing[h];
    });
    sheet.getRange(existing._rowIndex, 1, 1, headers.length).setValues([rowValues]);
    return existing._rowIndex;
  } else {
    const rowValues = headers.map(function (h) {
      if (h === keyColumn) return keyValue;
      return fields.hasOwnProperty(h) ? fields[h] : '';
    });
    const targetRow = Math.max(sheet.getLastRow() + 1, headerRow + 1);
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
    return targetRow;
  }
}

function appendLog_(entry) {
  const sheet = getSheet_(SHEETS.PUBLISH_LOG);
  sheet.appendRow([
    new Date().toISOString(),
    entry.articleId || '',
    entry.websiteId || '',
    entry.storageType || 'github',
    entry.commitSha || '',
    Array.isArray(entry.publishedFiles) ? entry.publishedFiles.join(', ') : (entry.publishedFiles || ''),
    Array.isArray(entry.imageFiles) ? entry.imageFiles.join(', ') : (entry.imageFiles || ''),
    entry.publicationTime || new Date().toISOString(),
    entry.deploymentResult || '',
    entry.errorDetails || '',
    entry.batchId || '',
    entry.jobId || '',
    entry.action || 'publish',
    entry.articleUrl || ''
  ]);
}

/**
 * Returns the active Project Context: { sheet, websiteId, articleId, rowIndex }.
 * Ensures the user is standing on a valid article row inside a "SITE: <websiteId>" tab.
 */
function getActiveProjectContext_(requireArticleRow) {
  const sheet = SpreadsheetApp.getActiveSheet();
  if (!isProjectSheet_(sheet)) {
    throw new Error('Vui lòng mở tab dự án ("SITE: <Website ID>") từ DASHBOARD trước khi thao tác.');
  }
  const websiteId = getWebsiteIdFromSheet_(sheet);
  if (!requireArticleRow) {
    return { sheet: sheet, websiteId: websiteId, articleId: '', rowIndex: 0 };
  }

  const activeRow = sheet.getActiveCell().getRow();
  if (activeRow < 3) {
    throw new Error('Vui lòng chọn một dòng bài viết (từ dòng 3 trở xuống) trong tab "' + sheet.getName() + '".');
  }
  const articleId = String(sheet.getRange(activeRow, 1).getValue() || '').trim();
  if (!articleId) {
    throw new Error('Dòng đang chọn chưa có Article ID ở cột A.');
  }
  return { sheet: sheet, websiteId: websiteId, articleId: articleId, rowIndex: activeRow };
}

/**
 * Quick-jump helper: moves active cursor to a specific section on the current project tab
 * while keeping the editor on the SAME article row!
 */
function jumpToProjectSection(sectionKey) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (sectionKey === 'DASHBOARD') {
    const dash = getSheet_(SHEETS.DASHBOARD);
    ss.setActiveSheet(dash);
    dash.getRange('A1').activate();
    return { ok: true, target: 'DASHBOARD' };
  }

  const sheet = ss.getActiveSheet();
  if (!isProjectSheet_(sheet)) {
    throw new Error('Bạn đang không ở trong tab dự án ("SITE: ..."). Hãy chọn 1 dự án từ DASHBOARD.');
  }
  const sec = PROJECT_SECTIONS[sectionKey];
  if (!sec) throw new Error('Không tìm thấy khu vực: ' + sectionKey);

  const currentRow = Math.max(3, sheet.getActiveCell().getRow());
  sheet.getRange(currentRow, sec.startCol).activate();
  return { ok: true, target: sec.label, row: currentRow };
}
