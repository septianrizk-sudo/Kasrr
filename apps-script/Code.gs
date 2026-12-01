/**
 * E Loyalty Card - Apps Script Web App (fase 2: database + API)
 * Implementasi tunggal file: setup sheet, routing doGet/doPost, dan seluruh endpoint.
 * Database: Google Sheets dengan 7 sheet: Pelanggan, Stamp, Hadiah, Kasir, Pengaturan, Log, Menu.
 * Semua respons JSON via ContentService: { ok, data, error }.
 * timeZone: Asia/Jakarta (diset di appsscript.json).
 */

const SHEET_NAMES = {
  PELANGGAN: 'Pelanggan',
  STAMP: 'Stamp',
  HADIAH: 'Hadiah',
  KASIR: 'Kasir',
  PENGATURAN: 'Pengaturan',
  LOG: 'Log',
  MENU: 'Menu'
};

const HEADERS = {
  Pelanggan: ['id_pelanggan', 'no_wa', 'nama', 'token_qr', 'stamp_tersedia', 'total_stamp', 'total_hadiah', 'status', 'created_at', 'updated_at', 'terakhir_datang', 'device_id'],
  Stamp: ['id_stamp', 'id_pelanggan', 'id_kasir', 'id_menu', 'jumlah', 'tipe', 'id_hadiah', 'keterangan', 'created_at', 'id_cabang', 'status'],
  Hadiah: ['id_hadiah', 'nama', 'deskripsi', 'biaya_stamp', 'stok', 'status', 'created_at'],
  Kasir: ['id_kasir', 'nama', 'username', 'password_hash', 'role', 'status', 'id_cabang', 'created_at'],
  Pengaturan: ['key', 'value', 'description'],
  Log: ['id_log', 'timestamp', 'tipe', 'id_aktor', 'aksi', 'detail', 'user_agent'],
  Menu: ['id_menu', 'nama', 'is_default', 'status', 'created_at']
};

const WA_NORMALIZED_REGEX = /^628[0-9]{8,11}$/;

const PIN_SALT = 'e-loyalty-card-kasir-salt-v1';
const SESSION_PREFIX = 'kasir_sesi_';
const SESSION_TTL_SECONDS = 60 * 30; // 30 menit
const LOCK_TIMEOUT_MS = 5000;

const DEFAULT_SETTINGS = [
  ['business_name', 'Toko Kami', 'Nama usaha'],
  ['stamp_per_transaksi', '1', 'Stamp yang ditambah per transaksi'],
  ['target_stamp', '10', 'Target stamp untuk hadiah'],
  ['pesan_selamat', 'Selamat! Anda mendapat hadiah.', 'Pesan saat mencapai target'],
  ['versi', '1.0.0', 'Versi aplikasi'],
  ['cooldown_menit', '5', 'Cooldown stamp per pelanggan (menit)'],
  ['undo_menit', '5', 'Batas waktu undo stamp (menit)'],
  ['max_pin_salah', '3', 'Maksimal percobaan PIN salah'],
  ['durasi_kunci_menit', '15', 'Durasi kunci akun kasir (menit)'],
  ['tema_warna', '#4f46e5', 'Warna tema default'],
  ['logo_url', '', 'URL logo usaha'],
  ['ikon_stamp', '\u2605', 'Ikon stamp'],
  ['template', 'default', 'Template kartu default',],
];

const DEFAULT_MENU = [
  ['M001', 'Stamp Biasa', true, 'aktif']
];

const DEFAULT_ADMIN = {
  id_kasir: 'K001',
  nama: 'Administrator',
  username: 'admin',
  pin: '123456',
  role: 'admin',
  status: 'aktif',
  id_cabang: ''
};

/**
 * ============================ SETUP ============================
 */

function setup() {
  const ss = getSpreadsheet();
  const created = [];
  const existed = [];

  Object.values(SHEET_NAMES).forEach(name => {
    const headers = HEADERS[name];
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      created.push(name);
    } else {
      existed.push(name);
    }
    ensureHeader(sheet, name);
  });

  DEFAULT_SETTINGS.forEach(row => setSetting(row[0], row[1], row[2]));

  const allMenu = getAllRows(SHEET_NAMES.MENU);
  if (allMenu.length === 0) {
    const now = new Date().toISOString();
    DEFAULT_MENU.forEach(row => {
      appendRow(SHEET_NAMES.MENU, [row[0], row[1], row[2], row[3], now]);
    });
  }

  const adminByUser = findRow(SHEET_NAMES.KASIR, 3, DEFAULT_ADMIN.username);
  if (!adminByUser) {
    const now = new Date().toISOString();
    const passwordHash = hashPin(DEFAULT_ADMIN.pin, PIN_SALT);
    appendRow(SHEET_NAMES.KASIR, [
      DEFAULT_ADMIN.id_kasir,
      DEFAULT_ADMIN.nama,
      DEFAULT_ADMIN.username,
      passwordHash,
      DEFAULT_ADMIN.role,
      DEFAULT_ADMIN.status,
      DEFAULT_ADMIN.id_cabang,
      now
    ]);
  }

  console.log('Setup selesai. Sheet dibuat: ' + created.join(', ') + ' | sudah ada: ' + existed.join(', '));
  console.log('Admin default: admin / 123456 (GANTI PIN SEGERA)');

  return {
    ok: true,
    data: {
      sheets_created: created,
      sheets_existed: existed,
      admin: { username: DEFAULT_ADMIN.username, pin: DEFAULT_ADMIN.pin, peringatan: 'GANTI PIN SEGERA' }
    }
  };
}

function getOrCreateSpreadsheet() {
  const scriptProperties = PropertiesService.getScriptProperties();
  let sheetId = scriptProperties.getProperty('SHEET_ID');
  if (!sheetId) {
    const ss = SpreadsheetApp.create('E Loyalty Card DB');
    sheetId = ss.getId();
    scriptProperties.setProperty('SHEET_ID', sheetId);
    console.log('Spreadsheet baru dibuat: ' + sheetId);
  }
  return SpreadsheetApp.openById(sheetId);
}

function getSpreadsheet() {
  const scriptProperties = PropertiesService.getScriptProperties();
  const sheetId = scriptProperties.getProperty('SHEET_ID');
  if (!sheetId) {
    throw new Error('SHEET_ID belum di-set di script properties. Jalankan setup() terlebih dahulu.');
  }
  return SpreadsheetApp.openById(sheetId);
}

/**
 * Diagnosa database yang sedang digunakan aplikasi.
 * Mengambil spreadsheet yang sama persis dengan yang dipakai doGet/doPost
 * (melalui SHEET_ID di Script Properties) tanpa membuat spreadsheet baru.
 * Jika SHEET_ID belum diset, lempar error yang jelas.
 * Hasil: URL spreadsheet, daftar nama sheet, dan jumlah baris tiap sheet di-log.
 */
function cekDatabase() {
  const ss = getSpreadsheet(); // throws jika SHEET_ID belum diset
  const sheets = ss.getSheets();
  const rows = sheets.map(s => ({ name: s.getName(), rows: s.getLastRow() }));
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Sheet: ' + sheets.map(s => s.getName()).join(', '));
  rows.forEach(r => Logger.log('  - ' + r.name + ': ' + r.rows + ' baris'));
}

/**
 * Buat kasir baru dengan validasi PIN 6 digit dan username unik.
 * @param {string} nama Nama kasir
 * @param {string} username Username kasir
 * @param {string} pin PIN 6 digit
 * @param {string} role Role kasir (misal 'admin' atau 'kasir')
 * @returns {Object} { ok: boolean, data: {id_kasir, nama, username, role} } atau error
 */
function buatKasir(nama, username, pin, role) {
  const PIN_SALT = 'e-loyalty-card-kasir-salt-v1';
  const pinStr = String(pin);
  if (!/^\d{6}$/.test(pinStr)) {
    return { ok: false, error: 'PIN harus 6 digit' };
  }

  const existing = findRow(SHEET_NAMES.KASIR, 3, username); // kolom 3 = username
  if (existing) {
    return { ok: false, error: 'Username sudah ada' };
  }

  const id_kasir = generateId('K');
  const password_hash = hashPin(pinStr, PIN_SALT);
  const now = new Date().toISOString();

  const row = [
    id_kasir,
    nama,
    username,
    password_hash,
    role,
    'aktif',
    '',
    now
  ];

  appendRow(SHEET_NAMES.KASIR, row);

  writeLogSafe({ tipe: 'buatKasir', idAktor: id_kasir, aksi: 'buatKasir', detail: 'Buat kasir ' + nama + ' (' + username + ') dengan role ' + role, userAgent: '' });

  return { ok: true, data: { id_kasir: id_kasir, nama: nama, username: username, role: role } };
}

/**
 * Wrapper mudah dari editor: jalankan buatKasir Admin.
 */
function jalankanBuatKasir() {
  buatKasir('Admin', 'admin', 'GANTI_PIN', 'admin');
}

/**
 * Isi data awal (Hadiah, Menu, Pengaturan) jika kosong; aman dijalankan ulang tanpa duplikat.
 */
function isiDataAwal() {
  const ss = getSpreadsheet();
  const now = new Date().toISOString();

  const hadiahSheet = getSheet(SHEET_NAMES.HADIAH);
  const hadiahHeader = getHeaderRow(SHEET_NAMES.HADIAH);
  const hadiahIdCol = hadiahHeader.indexOf('id_hadiah') + 1;
  const hadiahRows = [
    ['H001', 'Diskon 10%', 'Diskon 10% dengan 5 stamp', 5, -1, 'aktif', now],
    ['H002', 'Gratis 1 menu', 'Gratis 1 menu dengan 10 stamp', 10, -1, 'aktif', now]
  ];
  hadiahRows.forEach(r => {
    if (findRow(SHEET_NAMES.HADIAH, hadiahIdCol, r[0]) === null) {
      hadiahSheet.appendRow(r);
    }
  });

  const menuSheet = getSheet(SHEET_NAMES.MENU);
  const menuHeader = getHeaderRow(SHEET_NAMES.MENU);
  const menuIdCol = menuHeader.indexOf('id_menu') + 1;
  const menuRow = ['M001', 'Menu Default', true, 'aktif', now];
  if (findRow(SHEET_NAMES.MENU, menuIdCol, menuRow[0]) === null) {
    menuSheet.appendRow(menuRow);
  }

  DEFAULT_SETTINGS.forEach(rowData => {
    const key = String(rowData[0] || '');
    const value = rowData[1];
    const description = rowData[2] || '';
    if (findRow(SHEET_NAMES.PENGATURAN, 1, key) === null) {
      getSheet(SHEET_NAMES.PENGATURAN).appendRow([key, value, description]);
    }
  });
}

function getSheet(name) {
  const ss = getSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    ensureHeader(sheet, name);
  }
  return sheet;
}

/**
 * Helper: dapatkan header row (baris 1) dari sheet
 */
function getHeaderRow(sheetName) {
  const sheet = getSheet(sheetName);
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
}

/**
 * Helper: dapatkan indeks kolom (1-based) dari header
 */
function headerIndex(headerRow, key) {
  const headers = headerRow.map(h => String(h).trim());
  const idx = headers.indexOf(String(key).trim());
  return idx + 1;
}

/**
 * Helper: cek duplikat baris berdasarkan nilai di kolom 1 (id)
 */
function appendIfNotExists(sheetName, row) {
  const sheet = getSheet(sheetName);
  const idCol = 1;
  const exists = findRow(sheet, 1, row[0]) !== null;
  if (!exists) {
    appendRow(sheet, row);
  }
}

function ensureHeader(sheet, name) {
  const headers = HEADERS[name];
  const firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  const isEmpty = firstRow.every(cell => cell === '');
  const differs = JSON.stringify(firstRow) !== JSON.stringify(headers);
  if (isEmpty || differs) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    try {
      const range = sheet.getRange(1, 1, 1, headers.length);
      range.setFontWeight(true);
      range.setBackground('#eef2ff');
      range.setHorizontalAlignment('center');
      range.setVerticalAlignment('middle');
      sheet.setColumnWidth(1, 130);
      sheet.setColumnWidth(2, 150);
      sheet.setColumnWidth(3, 120);
      sheet.setColumnWidth(4, 100);
      sheet.setColumnWidth(5, 120);
    } catch (e) {
      // ignore formatting errors
    }
  }
  // Apply number formats only when data rows exist (avoid error on empty sheet)
  if (sheet.getLastRow() > 1) {
    try {
      switch (name) {
        case SHEET_NAMES.PELANGGAN:
          // Kolom no_wa (2) selalu sebagai teks agar tidak berubah jadi angka
          sheet.getRange(2, 2, sheet.getLastRow() - 1, 1).setNumberFormat('@');
          sheet.getRange(2, 5, sheet.getLastRow() - 1, 3).setNumberFormat('0');
          break;
        case SHEET_NAMES.STAMP:
          sheet.getRange(2, 5, sheet.getLastRow() - 1, 1).setNumberFormat('0');
          break;
        case SHEET_NAMES.HADIAH:
          sheet.getRange(2, 4, sheet.getLastRow() - 1, 2).setNumberFormat('0');
          break;
        default:
          break;
      }
    } catch (e) {
      // ignore number format errors
    }
  }
}

function appendRow(name, row) {
  const sheet = getSheet(name);
  sheet.appendRow(row);
  return row[0];
}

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

function updateRow(name, rowIndex, updates) {
  const sheet = getSheet(name);
  Object.entries(updates).forEach(([colIndex, value]) => {
    sheet.getRange(rowIndex, parseInt(colIndex, 10)).setValue(value);
  });
}

function updateCell(name, rowIndex, colIndex, value) {
  const sheet = getSheet(name);
  sheet.getRange(rowIndex, colIndex).setValue(value);
}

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

function getSetting(key) {
  const res = findRow(SHEET_NAMES.PENGATURAN, 1, key);
  return res ? res.data[1] : null;
}

function setSetting(key, value, description = '') {
  const res = findRow(SHEET_NAMES.PENGATURAN, 1, key);
  if (res) {
    updateRow(SHEET_NAMES.PENGATURAN, res.rowIndex, { 2: value, 3: description });
  } else {
    appendRow(SHEET_NAMES.PENGATURAN, [key, value, description]);
  }
}

function generateId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}

/**
 * ============================ WA NORMALISASI ============================
 */

function normalizeWA(input) {
  if (!input) return null;
  let cleaned = String(input).replace(/\D/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('62')) {
    // keep as-is
  } else if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.substring(1);
  } else if (cleaned.startsWith('8')) {
    cleaned = '62' + cleaned;
  } else {
    return null;
  }
  return cleaned;
}

/**
 * ============================ AUTH / HASH / SESI ============================
 */

function hashPin(pin, salt) {
  const input = salt + pin;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input);
  return Utilities.base64Encode(digest);
}

function verifyPin(passwordHash, pin) {
  return passwordHash === hashPin(pin, PIN_SALT);
}

function kasirLogin(params) {
  const username = String(params.username || '').trim();
  const pin = String(params.pin || '');
  const userAgent = params.userAgent || '';

  if (!username || !pin) {
    return { ok: false, error: 'Username dan PIN wajib diisi' };
  }

  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, error: 'PIN harus 6 digit' };
  }

  // Check lock status
  const lockKey = 'pin_lock_' + username;
  const cache = CacheService.getUserCache();
  const lockRaw = cache.get(lockKey);
  let lockData = lockRaw ? JSON.parse(lockRaw) : { count: 0, until: 0 };
  const nowMs = Date.now();

  if (lockData.until && lockData.until > nowMs) {
    const remainMs = lockData.until - nowMs;
    const remainMin = Math.ceil(remainMs / 60000);
    return { ok: false, error: 'Akun dikunci sementara, coba lagi dalam ' + remainMin + ' menit' };
  }

  // Find kasir
  const kasirRow = findRow(SHEET_NAMES.KASIR, 3, username);
  if (!kasirRow) {
    writeLogSafe({ tipe: 'error', idAktor: '', aksi: 'kasirLogin', detail: 'Username tidak ditemukan: ' + username, userAgent: userAgent });
    return { ok: false, error: 'Username atau PIN salah' };
  }

  const kasir = {
    id_kasir: kasirRow.data[0],
    nama: kasirRow.data[1],
    username: kasirRow.data[2],
    password_hash: kasirRow.data[3],
    role: kasirRow.data[4],
    status: kasirRow.data[5]
  };

  if (kasir.status !== 'aktif') {
    return { ok: false, error: 'Akun kasir tidak aktif' };
  }

  // Verify PIN
  if (!verifyPin(kasir.password_hash, pin)) {
    // Increment lock count
    const maxPinSalah = getMaxPinSalah();
    const lockData = cache.get(lockKey) || { count: 0, until: 0 };
    const newCount = (lockData.count || 0) + 1;
    lockData.count = newCount;

    if (newCount >= maxPinSalah) {
      const durasiKunciMenit = getDurasiKunciMenit();
      lockData.until = Date.now() + durasiKunciMenit * 60 * 1000;
      lockData.count = newCount; // reset count after lock
      cache.put(lockKey, JSON.stringify(lockData), 60 * 60); // 1 hour TTL
      writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'kasirLogin', detail: 'PIN salah terlalu banyak, akun dikunci sementara', userAgent: userAgent });
      return { ok: false, error: 'Terlalu banyak percobaan PIN, akun dikunci sementara. Coba lagi dalam ' + durasiKunciMenit + ' menit.' };
    } else {
      lockData.count = newCount;
      cache.put(lockKey, JSON.stringify(lockData), 60 * 60);
      writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'kasirLogin', detail: 'PIN salah untuk ' + username + ' (sisa ' + (maxPinSalah - newCount) + ' percobaan)', userAgent: userAgent });
      return { ok: false, error: 'Username atau PIN salah. Sisa percobaan: ' + (maxPinSalah - newCount) };
    }
  }

  // PIN valid, create session
  const tokenSesi = generateId('sesi');
  cache.put(SESSION_PREFIX + tokenSesi, JSON.stringify({
    id_kasir: kasir.id_kasir,
    nama: kasir.nama,
    username: kasir.username,
    role: kasir.role
  }), SESSION_TTL_SECONDS);

  writeLogSafe({ tipe: 'login', idAktor: kasir.id_kasir, aksi: 'kasirLogin', detail: 'Login ' + username, userAgent: userAgent });

  return {
    ok: true,
    data: {
      sesi: tokenSesi,
      id_kasir: kasir.id_kasir,
      nama: kasir.nama,
      role: kasir.role
    }
  };
}

function getKasirSesi(sesi) {
  if (!sesi) return null;
  const cache = CacheService.getUserCache();
  const raw = cache.get(SESSION_PREFIX + sesi);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function hapusSesi(sesi) {
  if (!sesi) return;
  const cache = CacheService.getUserCache();
  cache.remove(SESSION_PREFIX + sesi);
}

/**
 * ============================ LOG ============================
 */

function writeLog(params) {
  try {
    const idLog = generateId('L');
    const now = new Date().toISOString();
    appendRow(SHEET_NAMES.LOG, [
      idLog,
      now,
      params.tipe || 'info',
      params.idAktor || '',
      params.aksi || '',
      params.detail || '',
      params.userAgent || ''
    ]);
    return idLog;
  } catch (e) {
    console.log('Gagal menulis log: ' + e.toString());
    return '';
  }
}

function writeLogSafe(params) {
  return writeLog(params);
}

/**
 * ============================ CUSTOMER / CARD ============================
 */

function generateQrToken() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let token = '';
  for (let i = 0; i < 32; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

/**
 * Register pelanggan baru atau ambil yang sudah ada.
 * @param {Object} params { no_wa, nama, userAgent }
 * @returns {Object} { ok, data: { id_pelanggan, no_wa, nama, token_qr, stamp_tersedia, total_stamp, total_hadiah }, error }
 */
function registerCustomer(params) {
  const noWaRaw = String(params.no_wa || '').trim();
  const nama = String(params.nama || '').trim();
  const deviceId = String(params.device_id || '').trim();
  const userAgent = params.userAgent || '';

  const noWa = normalizeWA(noWaRaw);
  if (!noWa || !WA_NORMALIZED_REGEX.test(noWa)) {
    return { ok: false, error: 'Nomor WhatsApp tidak valid. Format: 628xxxxxxxxxx' };
  }

  const existing = findRow(SHEET_NAMES.PELANGGAN, 2, noWa);
  if (existing) {
    const p = existing.data;
    const storedDeviceId = p[11] || '';
    if (deviceId && deviceId !== storedDeviceId) {
      writeLogSafe({ tipe: 'perangkat_baru', idAktor: p[0], aksi: 'register', detail: 'Device_id changed for ' + noWa + ' from ' + storedDeviceId + ' to ' + deviceId, userAgent: userAgent });
      updateRow(SHEET_NAMES.PELANGGAN, existing.rowIndex, { 12: deviceId });
    }
    writeLogSafe({ tipe: 'register', idAktor: p[0], aksi: 'register', detail: 'Existing WA: ' + noWa, userAgent: userAgent });
    return {
      ok: true,
      data: {
        id_pelanggan: p[0],
        no_wa: normalizeWA(String(p[1] || '')) || String(p[1] || ''),
        nama: p[2] || '',
        token_qr: p[3],
        stamp_tersedia: Number(p[4]),
        total_stamp: Number(p[5]),
        total_hadiah: Number(p[6]),
        status: p[7],
        created_at: p[8],
        updated_at: p[9],
        terakhir_datang: p[10] || '',
        device_id: storedDeviceId
      }
    };
  }

  const now = new Date().toISOString();
  const idPelanggan = generateId('P');
  const tokenQr = generateQrToken();

  appendRow(SHEET_NAMES.PELANGGAN, [
    idPelanggan,
    noWa,
    nama,
    tokenQr,
    0,
    0,
    0,
    'aktif',
    now,
    now,
    now,
    deviceId || ''
  ]);
  
  // Format no_wa column as text (column 2)
  try {
    const sheet = getSheet(SHEET_NAMES.PELANGGAN);
    sheet.getRange(sheet.getLastRow(), 2).setNumberFormat('@');
  } catch (e) {}

  writeLogSafe({ tipe: 'register', idAktor: idPelanggan, aksi: 'register', detail: 'New WA: ' + noWa, userAgent: userAgent });

  return {
    ok: true,
    data: {
      id_pelanggan: idPelanggan,
      no_wa: noWa,
      nama: nama,
      token_qr: tokenQr,
      stamp_tersedia: 0,
      total_stamp: 0,
      total_hadiah: 0,
      status: 'aktif',
      created_at: now,
      updated_at: now,
      terakhir_datang: now,
      device_id: deviceId || ''
    }
  };
}

function getCardByToken(token, deviceId) {
  if (!token) return null;
  const res = findRow(SHEET_NAMES.PELANGGAN, 4, token);
  if (!res) return null;
  const p = res.data;
  const storedDeviceId = p[11] || '';
  if (deviceId && deviceId !== storedDeviceId) {
    writeLogSafe({ tipe: 'perangkat_baru', idAktor: p[0], aksi: 'getCard', detail: 'Device_id changed for ' + p[1] + ' from ' + storedDeviceId + ' to ' + deviceId, userAgent: '' });
    updateRow(SHEET_NAMES.PELANGGAN, res.rowIndex, { 12: deviceId });
  }
  return {
    id_pelanggan: p[0],
    no_wa: normalizeWA(String(p[1] || '')) || String(p[1] || ''),
    nama: p[2] || '',
    token_qr: p[3],
    stamp_tersedia: Number(p[4]),
    total_stamp: Number(p[5]),
    total_hadiah: Number(p[6]),
    status: p[7],
    created_at: p[8],
    updated_at: p[9],
    terakhir_datang: p[10] || '',
    device_id: storedDeviceId
  };
}

function getCardResponse(params) {
  const card = getCardByToken(String(params.token || '').trim(), String(params.device_id || '').trim());
  if (!card) {
    return { ok: false, error: 'Token tidak ditemukan' };
  }
  return { ok: true, data: card };
}

function searchCustomers(q) {
  if (!q) return [];
  const query = String(q).trim().toLowerCase();
  const all = getAllRows(SHEET_NAMES.PELANGGAN);
  return all
    .filter(p => p.status === 'aktif' &&
      (String(p.no_wa).includes(query) || String(p.nama || '').toLowerCase().includes(query)))
    .slice(0, 20)
    .map(p => ({
      id_pelanggan: p.id_pelanggan,
      no_wa: normalizeWA(String(p.no_wa || '')) || String(p.no_wa || ''),
      nama: p.nama || '',
      stamp_tersedia: Number(p.stamp_tersedia || 0),
      total_stamp: Number(p.total_stamp || 0)
    }));
}

/**
 * ============================ STAMP ============================
 */

function getStampPerTransaksi() {
  const val = getSetting('stamp_per_transaksi');
  return val ? parseInt(val, 10) : 1;
}

function getCooldownMenit() {
  const val = getSetting('cooldown_menit');
  return val ? parseInt(val, 10) : 5;
}

function getUndoMenit() {
  const val = getSetting('undo_menit');
  return val ? parseInt(val, 10) : 5;
}

function getMaxPinSalah() {
  const val = getSetting('max_pin_salah');
  return val ? parseInt(val, 10) : 5;
}

function getDurasiKunciMenit() {
  const val = getSetting('durasi_kunci_menit');
  return val ? parseInt(val, 10) : 10;
}

function getDefaultMenuId() {
  const all = getAllRows(SHEET_NAMES.MENU);
  const def = all.find(m => String(m.is_default).toLowerCase() === 'true' && String(m.status) === 'aktif');
  return def ? def.id_menu : '';
}

function addStamp(params) {
  const token = String(params.token || '').trim();
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }

  const card = getCardByToken(token);
  if (!card) {
    writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'stamp', detail: 'Token tidak valid: ' + token, userAgent: userAgent });
    return { ok: false, error: 'Token QR tidak valid' };
  }

  if (card.status !== 'aktif') {
    return { ok: false, error: 'Kartu pelanggan tidak aktif' };
  }

  return executeStamp({ card, kasir, userAgent });
}

function stampByWa(params) {
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';
  const noWaRaw = String(params.no_wa || '').trim();
  const noWa = normalizeWA(noWaRaw);
  if (!noWa || !WA_NORMALIZED_REGEX.test(noWa)) {
    return { ok: false, error: 'Nomor WhatsApp tidak valid. Format: 628xxxxxxxxxx' };
  }

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }

  const customerRow = findRow(SHEET_NAMES.PELANGGAN, 2, noWa);
  if (!customerRow) {
    return { ok: false, error: 'Pelanggan tidak ditemukan' };
  }

  const p = customerRow.data;
  const card = {
    id_pelanggan: p[0],
    no_wa: normalizeWA(String(p[1] || '')) || String(p[1] || ''),
    nama: p[2] || '',
    token_qr: p[3],
    stamp_tersedia: Number(p[4]),
    total_stamp: Number(p[5]),
    total_hadiah: Number(p[6]),
    status: p[7],
    created_at: p[8],
    updated_at: p[9],
    terakhir_datang: p[10] || '',
    device_id: p[11] || ''
  };

  if (card.status !== 'aktif') {
    return { ok: false, error: 'Kartu pelanggan tidak aktif' };
  }

  return executeStamp({ card, kasir, userAgent });
}

function executeStamp({ card, kasir, userAgent }) {
  const cooldownMenit = getCooldownMenit();
  const allStamps = getAllRows(SHEET_NAMES.STAMP);
  const customerStamps = allStamps.filter(s =>
    String(s.id_pelanggan) === card.id_pelanggan && String(s.tipe) === 'tambah' && String(s.status) !== 'dibatalkan');
  customerStamps.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (customerStamps.length > 0) {
    const lastStamp = new Date(customerStamps[0].created_at);
    const diffMenit = (new Date() - lastStamp) / 60000;
    if (diffMenit < cooldownMenit) {
      writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'stamp', detail: 'Cooldown aktif untuk ' + card.id_pelanggan + ' (' + diffMenit.toFixed(1) + ' menit)', userAgent: userAgent });
      return { ok: false, error: 'Cooldown aktif, coba lagi dalam ' + Math.ceil(cooldownMenit - diffMenit) + ' menit' };
    }
  }

  const defaultMenu = getDefaultMenuId();

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(LOCK_TIMEOUT_MS);
  if (!lockAcquired) {
    writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'stamp', detail: 'Gagal dapat lock untuk ' + card.id_pelanggan, userAgent: userAgent });
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    const custRow = findRow(SHEET_NAMES.PELANGGAN, 1, card.id_pelanggan);
    if (!custRow) {
      return { ok: false, error: 'Pelanggan tidak ditemukan' };
    }

    const tambah = getStampPerTransaksi();
    const now = new Date().toISOString();
    const newTersedia = Number(custRow.data[4] || 0) + tambah;
    const newTotal = Number(custRow.data[5] || 0) + tambah;

    updateRow(SHEET_NAMES.PELANGGAN, custRow.rowIndex, {
      5: newTersedia,
      6: newTotal,
      10: now,
      11: now
    });

    const idStamp = generateId('S');
    appendRow(SHEET_NAMES.STAMP, [
      idStamp,
      card.id_pelanggan,
      kasir.id_kasir,
      defaultMenu,
      tambah,
      'tambah',
      '',
      'Stamp otomatis per transaksi',
      now,
      '',
      'aktif'
    ]);

    writeLogSafe({ tipe: 'stamp', idAktor: kasir.id_kasir, aksi: 'stamp', detail: '+' + tambah + ' stamp untuk ' + card.id_pelanggan + ' (' + (card.nama || '') + ')', userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_pelanggan: card.id_pelanggan,
        no_wa: card.no_wa,
        nama: card.nama || '',
        token_qr: card.token_qr,
        stamp_tersedia: newTersedia,
        total_stamp: newTotal,
        total_hadiah: card.total_hadiah,
        status: 'aktif',
        tambah: tambah
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function undoStamp(params) {
  const idStamp = String(params.id_stamp || '').trim();
  const idLog = String(params.id_log || '').trim();
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }
  if (!idStamp && !idLog) {
    return { ok: false, error: 'id_stamp atau id_log wajib diisi' };
  }

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(LOCK_TIMEOUT_MS);
  if (!lockAcquired) {
    writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'undo', detail: 'Gagal dapat lock untuk undo stamp ' + (idStamp || idLog), userAgent: userAgent });
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    // Cari baris stamp berdasarkan id_stamp atau log
    let stampRow = null;
    let stampRowIndex = null;

    if (idStamp) {
      const found = findRow(SHEET_NAMES.STAMP, 1, idStamp);
      if (found) {
        stampRow = found.data;
        stampRowIndex = found.rowIndex;
      }
    } else if (idLog) {
      const logRow = findRow(SHEET_NAMES.LOG, 1, idLog);
      if (!logRow) {
        return { ok: false, error: 'Log tidak ditemukan' };
      }
      const actor = String(logRow.data[3]);
      const allStamps = getAllRows(SHEET_NAMES.STAMP);
      const candidates = allStamps.filter(s => String(s.id_pelanggan) === actor);
      if (candidates.length > 0) {
        candidates.sort((a, b) => Math.abs(new Date(a.created_at).getTime() - new Date(logRow.data[1]).getTime()) - Math.abs(new Date(b.created_at).getTime() - new Date(logRow.data[1]).getTime()));
        stampRow = candidates[0];
        // find its row index
        const idxFound = findRow(SHEET_NAMES.STAMP, 1, stampRow.id_stamp);
        if (idxFound) stampRowIndex = idxFound.rowIndex;
      }
    }

    if (!stampRow) {
      return { ok: false, error: 'Stamp tidak ditemukan' };
    }

    // Tolak undo jika stamp sudah dibatalkan sebelumnya
    if (String(stampRow.status) === 'dibatalkan') {
      return { ok: false, error: 'Stamp sudah pernah dibatalkan' };
    }

    // Izinkan undo hanya kasir yang sama atau admin
    if (kasir.role !== 'admin' && kasir.id_kasir !== String(stampRow.id_kasir)) {
      return { ok: false, error: 'Anda tidak berwenang membatalkan stamp ini' };
    }

    const undoMenit = getUndoMenit();
    const created = new Date(stampRow.created_at).getTime();
    const diffMenit = (new Date() - created) / 60000;
    if (diffMenit > undoMenit) {
      writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'undo', detail: 'Undo melebihi batas waktu untuk stamp ' + stampRow.id_stamp, userAgent: userAgent });
      return { ok: false, error: 'Terlalu lama, stamp tidak dapat diundurkan (batas ' + undoMenit + ' menit)' };
    }

    const jumlah = Number(stampRow.jumlah || 0);
    const tipe = String(stampRow.tipe || '');
    const idHadiah = stampRow.id_hadiah || '';
    const now = new Date().toISOString();

    let newTersedia = 0;
    let newTotal = 0;
    let newTotalHadiah = 0;

    const custRow = findRow(SHEET_NAMES.PELANGGAN, 1, stampRow.id_pelanggan);
    if (!custRow) {
      return { ok: false, error: 'Pelanggan tidak ditemukan' };
    }
    newTersedia = Number(custRow.data[4] || 0);
    newTotal = Number(custRow.data[5] || 0);
    newTotalHadiah = Number(custRow.data[6] || 0);

    if (tipe === 'tambah') {
      newTersedia = Math.max(0, newTersedia - jumlah);
      newTotal = Math.max(0, newTotal - jumlah);
    } else if (tipe === 'redeem') {
      newTersedia = Math.max(0, newTersedia + Math.abs(jumlah));
      newTotalHadiah = Math.max(0, newTotalHadiah - 1);
      if (idHadiah) {
        const hadiahRow = findRow(SHEET_NAMES.HADIAH, 1, idHadiah);
        if (hadiahRow) {
          const stok = Number(hadiahRow.data[4] || 0);
          if (stok !== -1) {
            updateRow(SHEET_NAMES.HADIAH, hadiahRow.rowIndex, { 5: stok + 1 });
          }
        }
      }
    }

    // Update pelanggan
    updateRow(SHEET_NAMES.PELANGGAN, custRow.rowIndex, {
      5: newTersedia,
      6: newTotal,
      7: newTotalHadiah,
      10: now
    });

    // Tandai stamp sebagai dibatalkan
    updateRow(SHEET_NAMES.STAMP, stampRowIndex, { 11: 'dibatalkan' });

    writeLogSafe({ tipe: 'undo', idAktor: kasir.id_kasir, aksi: 'undo', detail: 'Undo ' + tipe + ' stamp ' + stampRow.id_stamp + ' untuk ' + stampRow.id_pelanggan, userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_stamp: stampRow.id_stamp,
        id_pelanggan: stampRow.id_pelanggan,
        stamp_tersedia: newTersedia,
        total_stamp: newTotal,
        total_hadiah: newTotalHadiah
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function redeemReward(params) {
  const token = String(params.token || '').trim();
  const idHadiah = String(params.id_hadiah || '').trim();
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }
  if (!token || !idHadiah) {
    return { ok: false, error: 'Token dan id_hadiah wajib diisi' };
  }

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(LOCK_TIMEOUT_MS);
  if (!lockAcquired) {
    writeLogSafe({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'redeem', detail: 'Gagal dapat lock untuk redeem, userAgent: ' + userAgent });
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    const hadiahRow = findRow(SHEET_NAMES.HADIAH, 1, idHadiah);
    if (!hadiahRow) {
      return { ok: false, error: 'Hadiah tidak ditemukan' };
    }
    const biaya = Number(hadiahRow.data[3] || 0);
    const stok = Number(hadiahRow.data[4] || 0);
    const status = hadiahRow.data[5];
    if (status !== 'aktif') {
      return { ok: false, error: 'Hadiah tidak tersedia' };
    }
    if (stok !== -1 && stok <= 0) {
      return { ok: false, error: 'Stok hadiah habis' };
    }

    const card = getCardByToken(token);
    if (!card || card.status !== 'aktif') {
      return { ok: false, error: 'Kartu pelanggan tidak ditemukan atau tidak aktif' };
    }
    if (card.stamp_tersedia < biaya) {
      return { ok: false, error: 'Stamp tidak mencukupi' };
    }

    const now = new Date().toISOString();
    const newTersedia = card.stamp_tersedia - biaya;
    const newTotalHadiah = card.total_hadiah + 1;

    const custRow = findRow(SHEET_NAMES.PELANGGAN, 1, card.id_pelanggan);
    if (!custRow) {
      return { ok: false, error: 'Pelanggan tidak ditemukan' };
    }

    updateRow(SHEET_NAMES.PELANGGAN, custRow.rowIndex, {
      5: newTersedia,
      7: newTotalHadiah,
      10: now
    });

    if (stok !== -1) {
      updateRow(SHEET_NAMES.HADIAH, hadiahRow.rowIndex, { 5: stok - 1 });
    }

    const idStamp = generateId('S');
    appendRow(SHEET_NAMES.STAMP, [
      idStamp,
      card.id_pelanggan,
      kasir.id_kasir,
      getDefaultMenuId(),
      -biaya,
      'redeem',
      idHadiah,
      'Redeem: ' + hadiahRow.data[1],
      now,
      '',
      'aktif'
    ]);

    writeLogSafe({ tipe: 'redeem', idAktor: kasir.id_kasir, aksi: 'redeem', detail: 'Redeem ' + hadiahRow.data[1] + ' (-' + biaya + ' stamp) untuk ' + card.id_pelanggan, userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_pelanggan: card.id_pelanggan,
        nama: card.nama || '',
        id_hadiah: idHadiah,
        nama_hadiah: hadiahRow.data[1],
        stamp_tersedia: newTersedia,
        total_hadiah: newTotalHadiah,
        id_stamp: idStamp
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function getHistory(idPelanggan) {
  const all = getAllRows(SHEET_NAMES.STAMP);
  return all
    .filter(s => String(s.id_pelanggan) === idPelanggan && String(s.status) !== 'dibatalkan')
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map(s => ({
      id_stamp: s.id_stamp,
      id_kasir: s.id_kasir,
      id_menu: s.id_menu || '',
      jumlah: Number(s.jumlah || 0),
      tipe: s.tipe,
      id_hadiah: s.id_hadiah || '',
      keterangan: s.keterangan || '',
      created_at: s.created_at
    }));
}

function getActiveRewards() {
  const all = getAllRows(SHEET_NAMES.HADIAH);
  return all
    .filter(h => String(h.status) === 'aktif' && (Number(h.stok) === -1 || Number(h.stok) > 0))
    .map(h => ({
      id_hadiah: h.id_hadiah,
      nama: h.nama,
      deskripsi: h.deskripsi || '',
      biaya_stamp: Number(h.biaya_stamp || 0),
      stok: Number(h.stok || 0)
    }));
}

function getDashboard(params) {
  const sesi = String(params.sesi || '').trim();
  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }

  const pelanggan = getAllRows(SHEET_NAMES.PELANGGAN);
  const stamps = getAllRows(SHEET_NAMES.STAMP);
  const hadiah = getAllRows(SHEET_NAMES.HADIAH);

  const totalPelanggan = pelanggan.filter(p => String(p.status) === 'aktif').length;
  const totalTersedia = pelanggan.reduce((sum, p) => sum + Number(p.stamp_tersedia || 0), 0);
  const totalStamp = pelanggan.reduce((sum, p) => sum + Number(p.total_stamp || 0), 0);
  const totalHadiah = pelanggan.reduce((sum, p) => sum + Number(p.total_hadiah || 0), 0);

  const redeemCount = {};
  stamps.filter(s => String(s.tipe) === 'redeem' && s.id_hadiah).forEach(s => {
    redeemCount[s.id_hadiah] = (redeemCount[s.id_hadiah] || 0) + 1;
  });
  const hadiahPopuler = Object.entries(redeemCount)
    .map(([id, count]) => {
      const h = hadiah.find(x => String(x.id_hadiah) === id);
      return { id_hadiah: id, nama: h ? h.nama : id, jumlah_redeem: count };
    })
    .sort((a, b) => b.jumlah_redeem - a.jumlah_redeem)
    .slice(0, 5);

  const tambahTotal = stamps.filter(s => String(s.tipe) === 'tambah' && String(s.status) !== 'dibatalkan').reduce((sum, s) => sum + Number(s.jumlah || 0), 0);

  return {
    ok: true,
    data: {
      total_pelanggan: totalPelanggan,
      total_stamp_tersedia: totalTersedia,
      total_stamp_diperoleh: totalStamp,
      total_hadiah_ditukar: totalHadiah,
      total_transaksi_stamp: tambahTotal,
      hadiah_populer: hadiahPopuler,
      kasir: { id_kasir: kasir.id_kasir, nama: kasir.nama, role: kasir.role }
    }
  };
}

function perluDisapa(params) {
  const sesi = String(params.sesi || '').trim();
  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }
  if (kasir.role !== 'admin') {
    return { ok: false, error: 'Hanya admin yang dapat mengakses daftar perlu disapa' };
  }

  const hari = parseInt(String(params.hari || '14'), 10) || 14;
  const cutoffMs = Date.now() - (hari * 24 * 60 * 60 * 1000);
  const pelanggan = getAllRows(SHEET_NAMES.PELANGGAN);
  const result = pelanggan
    .filter(p => String(p.status) === 'aktif')
    .filter(p => {
      const lastVisitMs = p.terakhir_datang ? new Date(p.terakhir_datang).getTime() : 0;
      return lastVisitMs > 0 && lastVisitMs < cutoffMs;
    })
    .map(p => ({
      nama: p.nama || '',
      no_wa: normalizeWA(String(p.no_wa || '')) || String(p.no_wa || ''),
      terakhir_datang: p.terakhir_datang || '',
      stamp_tersedia: Number(p.stamp_tersedia || 0)
    }))
    .sort((a, b) => new Date(a.terakhir_datang).getTime() - new Date(b.terakhir_datang).getTime());

  return { ok: true, data: result };
}

function getPublicConfig() {
  return {
    business_name: getSetting('business_name') || 'Toko Kami',
    stamp_per_transaksi: getStampPerTransaksi(),
    target_stamp: parseInt(getSetting('target_stamp') || '10', 10),
    pesan_selamat: getSetting('pesan_selamat') || 'Selamat! Anda mendapat hadiah.',
    versi: getSetting('versi') || '1.0.0',
    tema_warna: getSetting('tema_warna') || '#4f46e5',
    logo_url: getSetting('logo_url') || '',
    ikon_stamp: getSetting('ikon_stamp') || '\u2605',
    template: getSetting('template') || 'default',
    hadiah: getActiveRewards()
  };
}

/**
 * ============================ ROUTER ============================
 */

function doGet(e) {
  try {
    return routeRequest(e, 'GET');
  } catch (err) {
    const msg = (err && err.message) ? err.message : String(err || 'Unknown error');
    try { writeLogSafe({ tipe:'error', idAktor:'', aksi:'doGet', detail: msg, userAgent: '' }); } catch (e2) {}
    return ContentService.createTextOutput(JSON.stringify({ ok:false, error: msg })).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    return routeRequest(e, 'POST');
  } catch (err) {
    const msg = (err && err.message) ? err.message : String(err || 'Unknown error');
    try { writeLogSafe({ tipe:'error', idAktor:'', aksi:'doPost', detail: msg, userAgent: '' }); } catch (e2) {}
    return ContentService.createTextOutput(JSON.stringify({ ok:false, error: msg })).setMimeType(ContentService.MimeType.JSON);
  }
}

function routeRequest(e, method) {
  const userAgent = (e && e.headers && e.headers['User-Agent']) ? e.headers['User-Agent'] : '';
  const parsed = parseRequest(e, method);

  let result;
  const act = String(parsed.action || '').trim();
  try {
    result = dispatchAction(act, parsed.params, method, userAgent);
  } catch (err) {
    writeLogSafe({ tipe: 'error', idAktor: '', aksi: 'route:' + act, detail: err.toString(), userAgent: userAgent });
    result = { ok: false, error: 'Server error: ' + err.message };
  }

  if (result && typeof result === 'object' && result.ok === undefined) {
    result = { ok: true, data: result };
  }
  if (!result || typeof result !== 'object') {
    result = { ok: false, error: 'Respons tidak valid' };
  }
  if (result.ok === false && !result.error) {
    result.error = 'Terjadi kesalahan';
  }

  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function parseRequest(e, method) {
  const params = {};
  let action = '';

  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(k => {
      if (k === 'action') {
        if (!action) action = e.parameter[k];
      } else {
        params[k] = e.parameter[k];
      }
    });
  }

  if (method === 'POST' && e && e.postData && e.postData.contents) {
    const contents = String(e.postData.contents).trim();
    const type = (e.postData.type || '').toLowerCase();
    const looksLikeJson = contents.charAt(0) === '{' || type.indexOf('json') >= 0 || type.indexOf('text/plain') >= 0;
    if (looksLikeJson) {
      try {
        const body = JSON.parse(contents);
        if (body && typeof body === 'object') {
          Object.keys(body).forEach(k => {
            if (k === 'action') {
              if (!action) action = body[k];
            } else {
              params[k] = body[k];
            }
          });
        }
      } catch (err) {
        // Bukan JSON; gunakan parameter dari query string / form
      }
    }
  }

  return { action: action, params: params };
}

function dispatchAction(action, params, method, userAgent) {
  switch (action) {
    case 'config':
      return { ok: true, data: getPublicConfig() };

    case 'registerCustomer':
    case 'register':
      requirePost(method);
      return registerCustomer({ ...params, userAgent });

    case 'getCard':
    case 'card':
      return getCardResponse(params.token);

    case 'loginKasir':
    case 'kasirLogin':
      requirePost(method);
      return kasirLogin({ ...params, userAgent });

    case 'addStamp':
    case 'stamp':
      requirePost(method);
      return addStamp({ ...params, userAgent });

    case 'stampByWa':
      requirePost(method);
      return stampByWa({ ...params, userAgent });

    case 'undoStamp':
    case 'undo':
      requirePost(method);
      return undoStamp({ ...params, userAgent });

    case 'redeemReward':
    case 'redeem':
      requirePost(method);
      return redeemReward({ ...params, userAgent });

    case 'getDashboard':
    case 'dashboard':
      return getDashboard({ ...params, userAgent });

    case 'perluDisapa':
      return perluDisapa({ ...params, userAgent });

    case 'kasirCustomers':
      return { ok: true, data: searchCustomers(params.q) };

    case 'history':
      return { ok: true, data: getHistory(params.id_pelanggan) };

    case 'kasirLogout':
      requirePost(method);
      hapusSesi(params.sesi);
      return { ok: true, data: { message: 'Logged out' } };

    default:
      return { ok: false, error: 'Action tidak dikenal: ' + (action || '(kosong)') };
  }
}

function requirePost(method) {
  if (method !== 'POST') {
    throw new Error('Method not allowed, gunakan POST');
  }
}

/**
 * Helper untuk testing manual di Apps Script editor.
 */
function testSetup() {
  console.log('Set SHEET_ID di script properties, lalu jalankan setup()');
}
