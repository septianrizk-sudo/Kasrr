/**
 * Entry point Apps Script Web App.
 * Routing berdasarkan parameter 'action'.
 */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'page';
  return route(action, e, 'GET');
}

function doPost(e) {
  const action = (e && e.parameter && e.parameter.action) || '';
  return route(action, e, 'POST');
}

/**
 * Routing utama.
 * @param {string} action
 * @param {Object} e - event object Apps Script
 * @param {string} method - 'GET' | 'POST'
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function route(action, e, method) {
  const userAgent = e && e.headers && e.headers['User-Agent'] ? e.headers['User-Agent'] : '';
  const params = getParams(e, method);

  let result;
  try {
    switch (action) {
      // Publik
      case 'config':
        result = getPublicConfig();
        break;
      case 'register':
        if (method !== 'POST') throw new Error('Method not allowed');
        result = registerCustomer({ ...params, userAgent });
        break;
      case 'card':
        result = getCardByToken(params.token);
        if (!result) result = { ok: false, error: 'Token tidak ditemukan' };
        else result = { ok: true, data: result };
        break;

      // Kasir
      case 'kasirLogin':
        if (method !== 'POST') throw new Error('Method not allowed');
        result = kasirLogin({ ...params, userAgent });
        break;
      case 'stamp':
        if (method !== 'POST') throw new Error('Method not allowed');
        result = addStamp({ ...params, userAgent });
        break;
      case 'redeem':
        if (method !== 'POST') throw new Error('Method not allowed');
        result = redeemReward({ ...params, userAgent });
        break;
      case 'kasirCustomers':
        result = { ok: true, data: searchCustomers(params.q) };
        break;
      case 'history':
        result = { ok: true, data: getHistory(params.id_pelanggan) };
        break;
      case 'kasirAdjust':
        if (method !== 'POST') throw new Error('Method not allowed');
        result = adjustStamp({ ...params, userAgent });
        break;
      case 'kasirLogout':
        if (method !== 'POST') throw new Error('Method not allowed');
        hapusSesi(params.sesi);
        result = { ok: true, data: { message: 'Logged out' } };
        break;

      // HTML pages (via HtmlService)
      case 'page':
      case 'kasir':
      default:
        return serveHtml(action, e);
    }
  } catch (err) {
    writeLog({ tipe: 'error', idAktor: '', aksi: 'route:' + action, detail: err.toString(), userAgent });
    result = { ok: false, error: 'Server error: ' + err.message };
  }

  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Ekstrak parameter dari event.
 * @param {Object} e
 * @param {string} method
 * @returns {Object}
 */
function getParams(e, method) {
  if (!e) return {};
  const p = {};
  // Query string params
  if (e.parameter) {
    Object.keys(e.parameter).forEach(k => {
      if (k !== 'action') p[k] = e.parameter[k];
    });
  }
  // POST body (form atau JSON)
  if (method === 'POST' && e.postData && e.postData.contents) {
    try {
      const contentType = e.postData.type || '';
      if (contentType.includes('application/json')) {
        const body = JSON.parse(e.postData.contents);
        Object.assign(p, body);
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        // Form data sudah di-parse oleh e.parameter
      }
    } catch (err) {
      // ignore parse error
    }
  }
  return p;
}

/**
 * Sajikan HTML via HtmlService.
 * @param {string} action
 * @param {Object} e
 * @returns {GoogleAppsScript.HTML.HtmlOutput}
 */
function serveHtml(action, e) {
  let templateName = 'index';
  if (action === 'kasir') templateName = 'kasir';

  const template = HtmlService.createTemplateFromFile('html/' + templateName);
  // Inject konfigurasi publik ke template
  template.config = getPublicConfig();
  template.scriptUrl = ScriptApp.getService().getUrl();

  return template.evaluate()
    .setTitle(templateName === 'kasir' ? 'Kasir - E Loyalty Card' : 'E Loyalty Card')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Helper untuk testing manual di Apps Script editor.
 */
function testSetup() {
  // Set SHEET_ID di script properties
  // PropertiesService.getScriptProperties().setProperty('SHEET_ID', 'YOUR_SPREADSHEET_ID');
  console.log('Set SHEET_ID di script properties, lalu jalankan initSheets()');
}

function initSheets() {
  const ss = getSpreadsheet();
  // Buat 6 sheet dengan header
  Object.values(SHEET_NAMES).forEach(name => {
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    ensureHeader(sheet, name);
  });

  // Isi pengaturan default
  setSetting('business_name', 'Toko Kami', 'Nama usaha');
  setSetting('stamp_per_transaksi', '1', 'Stamp per transaksi');
  setSetting('target_stamp', '10', 'Target stamp untuk hadiah');
  setSetting('pesan_selamat', 'Selamat! Anda mendapat hadiah.', 'Pesan saat mencapai target');
  setSetting('versi', '1.0.0', 'Versi aplikasi');

  // Buat admin default (username: admin, PIN: 123456 - GANTI SEGERA)
  const adminHash = hashPin('123456', PIN_SALT);
  const adminId = generateId('K');
  const now = new Date().toISOString();
  appendRow(SHEET_NAMES.KASIR, [
    adminId,
    'Administrator',
    'admin',
    adminHash,
    'admin',
    'aktif',
    now
  ]);

  console.log('Sheets initialized. Admin: admin / 123456 (GANTI PIN SEGERA)');
}