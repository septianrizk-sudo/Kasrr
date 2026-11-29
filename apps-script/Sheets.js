/**
 * Helper baca/tulis Google Sheets untuk E Loyalty Card.
 * Spreadsheet ID di-set via PropertiesService (script properties) dengan key 'SHEET_ID'.
 *
 * Skema enam sheet:
 * 1. Pelanggan
 * 2. Stamp
 * 3. Hadiah
 * 4. Kasir
 * 5. Pengaturan
 * 6. Log
 */

const SHEET_NAMES = {
  PELANGGAN: 'Pelanggan',
  STAMP: 'Stamp',
  HADIAH: 'Hadiah',
  KASIR: 'Kasir',
  PENGATURAN: 'Pengaturan',
  LOG: 'Log'
};

/**
 * Mendapatkan Spreadsheet object.
 * @returns {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getSpreadsheet() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const sheetId = scriptProperties.getProperty('SHEET_ID');
  if (!sheetId) {
    throw new Error('SHEET_ID belum di-set di script properties');
  }
  return SpreadsheetApp.openById(sheetId);
}

/**
 * Mendapatkan sheet by name, membuat header jika sheet kosong.
 * @param {string} name
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getSheet(name) {
  const ss = getSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  ensureHeader(sheet, name);
  return sheet;
}

/**
 * Memastikan header sheet sesuai skema.
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {string} name
 */
function ensureHeader(sheet, name) {
  const headers = getHeaders(name);
  const firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const isEmpty = firstRow.every(cell => cell === '');
  if (isEmpty || JSON.stringify(firstRow) !== JSON.stringify(headers)) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
}

/**
 * Mendapatkan header array untuk sheet tertentu.
 * @param {string} name
 * @returns {string[]}
 */
function getHeaders(name) {
  switch (name) {
    case SHEET_NAMES.PELANGGAN:
      return ['id_pelanggan', 'no_wa', 'nama', 'token_qr', 'stamp_tersedia', 'total_stamp', 'total_hadiah', 'status', 'created_at', 'updated_at'];
    case SHEET_NAMES.STAMP:
      return ['id_stamp', 'id_pelanggan', 'id_kasir', 'jumlah', 'tipe', 'id_hadiah', 'keterangan', 'created_at'];
    case SHEET_NAMES.HADIAH:
      return ['id_hadiah', 'nama', 'deskripsi', 'biaya_stamp', 'stok', 'status', 'created_at'];
    case SHEET_NAMES.KASIR:
      return ['id_kasir', 'nama', 'username', 'password_hash', 'role', 'status', 'created_at'];
    case SHEET_NAMES.PENGATURAN:
      return ['key', 'value', 'description'];
    case SHEET_NAMES.LOG:
      return ['id_log', 'timestamp', 'tipe', 'id_aktor', 'aksi', 'detail', 'user_agent'];
    default:
      return [];
  }
}

/**
 * Menambahkan satu baris data ke sheet.
 * @param {string} name
 * @param {any[]} row
 * @returns {string} id baris (kolom pertama)
 */
function appendRow(name, row) {
  const sheet = getSheet(name);
  sheet.appendRow(row);
  return row[0];
}

/**
 * Mencari baris berdasarkan nilai kolom tertentu.
 * @param {string} name
 * @param {number} colIndex 1-based
 * @param {string} value
 * @returns {Object|null} { rowIndex, data }
 */
function findRow(name, colIndex, value) {
  const sheet = getSheet(name);
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][colIndex - 1]) === String(value)) {
      return { rowIndex: i + 1, data: data[i] };
    }
  }
  return null;
}

/**
 * Memperbarui sel tertentu.
 * @param {string} name
 * @param {number} rowIndex 1-based
 * @param {number} colIndex 1-based
 * @param {any} value
 */
function updateCell(name, rowIndex, colIndex, value) {
  const sheet = getSheet(name);
  sheet.getRange(rowIndex, colIndex).setValue(value);
}

/**
 * Memperbarui beberapa kolom pada satu baris.
 * @param {string} name
 * @param {number} rowIndex 1-based
 * @param {Object} updates { colIndex: value }
 */
function updateRow(name, rowIndex, updates) {
  const sheet = getSheet(name);
  Object.entries(updates).forEach(([colIndex, value]) => {
    sheet.getRange(rowIndex, parseInt(colIndex, 10)).setValue(value);
  });
}

/**
 * Mendapatkan semua baris data (tanpa header) sebagai array of objects.
 * @param {string} name
 * @returns {Object[]}
 */
function getAllRows(name) {
  const sheet = getSheet(name);
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  const headers = data[0];
  return data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });
}

/**
 * Mendapatkan nilai pengaturan.
 * @param {string} key
 * @returns {string|null}
 */
function getSetting(key) {
  const res = findRow(SHEET_NAMES.PENGATURAN, 1, key);
  return res ? res.data[1] : null;
}

/**
 * Menyetel nilai pengaturan (upsert).
 * @param {string} key
 * @param {string} value
 * @param {string} description
 */
function setSetting(key, value, description = '') {
  const res = findRow(SHEET_NAMES.PENGATURAN, 1, key);
  const now = new Date().toISOString();
  if (res) {
    updateRow(SHEET_NAMES.PENGATURAN, res.rowIndex, { 2: value, 3: description });
  } else {
    appendRow(SHEET_NAMES.PENGATURAN, [key, value, description]);
  }
}

/**
 * Generate ID unik sederhana.
 * @param {string} prefix
 * @returns {string}
 */
function generateId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}