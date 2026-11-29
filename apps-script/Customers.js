/**
 * Registrasi pelanggan, kartu, token QR.
 */

const WA_REGEX = /^(\+?62|0)8\d{8,11}$/;

/**
 * Normalisasi nomor WA ke format 628xxxxxxxxxx.
 * @param {string} input
 * @returns {string|null}
 */
function normalizeWA(input) {
  if (!input) return null;
  const cleaned = input.replace(/\D/g, '');
  if (cleaned.startsWith('62')) return cleaned;
  if (cleaned.startsWith('0')) return '62' + cleaned.substring(1);
  return null;
}

/**
 * Generate token QR acak 32 karakter.
 * @returns {string}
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
  const userAgent = params.userAgent || '';

  const noWa = normalizeWA(noWaRaw);
  if (!noWa || !WA_REGEX.test(noWaRaw)) {
    return { ok: false, error: 'Nomor WhatsApp tidak valid. Format: 08xx atau 628xx' };
  }

  // Cari existing
  const existing = findRow(SHEET_NAMES.PELANGGAN, 2, noWa);
  if (existing) {
    const p = existing.data;
    writeLog({ tipe: 'register', idAktor: p[0], aksi: 'register', detail: 'Existing WA: ' + noWa, userAgent: userAgent });
    return {
      ok: true,
      data: {
        id_pelanggan: p[0],
        no_wa: p[1],
        nama: p[2] || '',
        token_qr: p[3],
        stamp_tersedia: Number(p[4]),
        total_stamp: Number(p[5]),
        total_hadiah: Number(p[6]),
        status: p[7],
        created_at: p[8],
        updated_at: p[9]
      }
    };
  }

  // Buat baru
  const now = new Date().toISOString();
  const idPelanggan = generateId('P');
  const tokenQr = generateQrToken();

  appendRow(SHEET_NAMES.PELANGGAN, [
    idPelanggan,
    noWa,
    nama,
    tokenQr,
    0, // stamp_tersedia
    0, // total_stamp
    0, // total_hadiah
    'aktif',
    now,
    now
  ]);

  writeLog({ tipe: 'register', idAktor: idPelanggan, aksi: 'register', detail: 'New WA: ' + noWa, userAgent: userAgent });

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
      updated_at: now
    }
  };
}

/**
 * Ambil data kartu berdasarkan token QR.
 * @param {string} token
 * @returns {Object|null}
 */
function getCardByToken(token) {
  if (!token) return null;
  const res = findRow(SHEET_NAMES.PELANGGAN, 4, token); // col 4 = token_qr
  if (!res) return null;
  const p = res.data;
  return {
    id_pelanggan: p[0],
    no_wa: p[1],
    nama: p[2] || '',
    token_qr: p[3],
    stamp_tersedia: Number(p[4]),
    total_stamp: Number(p[5]),
    total_hadiah: Number(p[6]),
    status: p[7],
    created_at: p[8],
    updated_at: p[9]
  };
}

/**
 * Pencarian pelanggan untuk kasir (by WA atau nama).
 * @param {string} q
 * @returns {Object[]}
 */
function searchCustomers(q) {
  if (!q) return [];
  const query = String(q).trim().toLowerCase();
  const all = getAllRows(SHEET_NAMES.PELANGGAN);
  return all
    .filter(p => p.status === 'aktif' &&
      (String(p.no_wa).includes(query) || String(p.nama).toLowerCase().includes(query)))
    .slice(0, 20)
    .map(p => ({
      id_pelanggan: p.id_pelanggan,
      no_wa: p.no_wa,
      nama: p.nama,
      stamp_tersedia: p.stamp_tersedia,
      total_stamp: p.total_stamp
    }));
}