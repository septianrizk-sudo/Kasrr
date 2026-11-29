/**
 * Entry point Apps Script Web App.
 * Routing berdasarkan parameter 'action'.
 */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'page';
  const result = dispatch(action, e, 'GET');
  return contentJson(result);
}

function doPost(e) {
  const action = (e && e.parameter && e.parameter.action) || '';
  const result = dispatch(action, e, 'POST');
  return contentJson(result);
}

/**
 * Dispatch utama berdasarkan action + method + event.
 * @param {string} action
 * @param {Object} e
 * @param {string} method
 * @returns {Object} { ok, data, error }
 */
function dispatch(action, e, method) {
  const params = getParams(e, method);
  const userAgent = (e && e.headers && e.headers['User-Agent']) ? e.headers['User-Agent'] : '';
  const base = { ...params, userAgent };

  let result;
  try {
    switch (action) {
      // Publik
      case 'config':
        result = getPublicConfig();
        break;
      case 'register':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        result = registerCustomer(base);
        break;
      case 'card':
        result = getCardByToken(params.token);
        if (!result) result = { ok: false, error: 'Token tidak ditemukan' };
        else result = { ok: true, data: result };
        break;
      // Kasir
      case 'kasirLogin':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        result = kasirLogin(base);
        break;
      case 'stamp':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        result = addStamp(base);
        break;
      case 'redeem':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        result = redeemReward(base);
        break;
      case 'kasirCustomers':
        result = { ok: true, data: searchCustomers(params.q) };
        break;
      case 'history':
        result = { ok: true, data: getHistory(params.id_pelanggan) };
        break;
      case 'kasirAdjust':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        result = adjustStamp(base);
        break;
      case 'kasirLogout':
        if (method !== 'POST') return { ok: false, error: 'Method not allowed' };
        hapusSesi(params.sesi);
        result = { ok: true, data: { message: 'Logged out' } };
        break;
      // HTML pages
      case 'page':
      case 'kasir':
      default:
        return { html: action === 'kasir' ? 'kasir' : 'index' };
    }
  } catch (err) {
    writeLog({ tipe: 'error', idAktor: '', aksi: 'route:' + action, detail: err.toString(), userAgent });
    result = { ok: false, error: 'Server error: ' + err.message };
  }

  if (result && result.html) {
    return { html: result.html };
  }
  if (result && result.ok === true) {
    return result;
  }
  if (result && result.ok === false) {
    return result;
  }
  // hasil fungsional
  return { ok: true, data: result };
}

/**
 * Ambil parameter dari event.
 * @param {Object} e
 * @param {string} method
 * @returns {Object}
 */
function getParams(e, method) {
  const p = {};
  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(k => {
      if (k !== 'action') p[k] = e.parameter[k];
    });
  }
  if (method === 'POST' && e && e.postData && e.postData.contents) {
    try {
      const ct = (e.postData && e.postData.type) || '';
      if (ct.includes('application/json')) {
        Object.assign(p, JSON.parse(e.postData.contents));
      }
    } catch (err) { }
  }
  return p;
}

/**
 * Ubah hasil handler menjadi JSON response.
 * Handler berupa {ok, data} atau {html: 'pageName'}.
 * @param {Object} result
 * @returns {Object}
 */
function contentJson(result) {
  if (result && result.html) {
    const templateName = result.html;
    const template = HtmlService.createTemplateFromFile('html/' + templateName);
    template.config = getPublicConfig();
    template.scriptUrl = ScriptApp.getService().getUrl();
    const out = template.evaluate()
      .setTitle(templateName === 'kasir' ? 'Kasir - E Loyalty Card' : 'E Loyalty Card')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    return out;
  }
  const body = { ok: result.ok !== false, data: result.data || null, error: result.error || '' };
  if (!result.ok) body.error = result.error || 'Error';
  const textOut = ContentService.createTextOutput(JSON.stringify(body)).setMimeType(ContentService.MimeType.JSON);
  return textOut;
}

/**
 * API call untuk google.script.run (dipakai frontend HtmlService).
 * @param {string} action
 * @param {Object} params
 * @returns {Object} { ok, data, error }
 */
function apiCall(action, params) {
  const method = 'GET';
  const e = { parameter: Object.assign({ action }, params || {}) };
  const result = dispatch(action, e, method);
  return result;
}

/**
 * Cek sesi kasir (untuk google.script.run).
 * @returns {Object|null}
 */
function kasirCheckSesi() {
  const e = { parameter: {} };
  // Sesi token tidak ada, kembalikan null
  return null;
}

/**
 * Helper untuk testing manual di Apps Script editor.
 */
function testSetup() {
  console.log('Set SHEET_ID di script properties, lalu jalankan initSheets()');
}

function initSheets() {
  const ss = getSpreadsheet();
  Object.values(SHEET_NAMES).forEach(name => {
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    ensureHeader(sheet, name);
  });
  setSetting('business_name', 'Toko Kami', 'Nama usaha');
  setSetting('stamp_per_transaksi', '1', 'Stamp per transaksi');
  setSetting('target_stamp', '10', 'Target stamp untuk hadiah');
  setSetting('pesan_selamat', 'Selamat! Anda mendapat hadiah.', 'Pesan saat mencapai target');
  setSetting('versi', '1.0.0', 'Versi aplikasi');
  const adminHash = hashPin('123456', PIN_SALT);
  const adminId = generateId('K');
  const now = new Date().toISOString();
  appendRow(SHEET_NAMES.KASIR, [adminId, 'Administrator', 'admin', adminHash, 'admin', 'aktif', now]);
  console.log('Sheets initialized. Admin: admin / 123456 (GANTI PIN SEGERA)');
}
