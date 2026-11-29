/**
 * Autentikasi kasir: login, sesi (CacheService), hashing PIN.
 */

/**
 * Hash PIN dengan SHA-256 + salt statis.
 * Salt bawaan agar tidak perlu penyimpanan kunci terpisah di v1.
 * @param {string} pin
 * @param {string} salt
 * @returns {string}
 */
function hashPin(pin, salt) {
  const input = salt + pin;
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input);
  return Utilities.base64Encode(digest);
}

const PIN_SALT = 'e-loyalty-card-kasir-salt-v1';
const SESSION_PREFIX = 'kasir_sesi_';
const SESSION_TTL_SECONDS = 60 * 30; // 30 menit

/**
 * Verifikasi PIN kasir.
 * @param {string} passwordHash
 * @param {string} pin
 * @returns {boolean}
 */
function verifyPin(passwordHash, pin) {
  return passwordHash === hashPin(pin, PIN_SALT);
}

/**
 * Login kasir, buat sesi sementara di CacheService.
 * @param {Object} params { username, pin, userAgent }
 * @returns {Object} { ok, data: { sesi, id_kasir, nama, role }, error }
 */
function kasirLogin(params) {
  const username = String(params.username || '').trim();
  const pin = String(params.pin || '');
  const userAgent = params.userAgent || '';

  if (!username || !pin) {
    return { ok: false, error: 'Username dan PIN wajib diisi' };
  }

  const kasirRow = findRow(SHEET_NAMES.KASIR, 3, username); // col 3 = username
  if (!kasirRow) {
    writeLog({ tipe: 'error', idAktor: '', aksi: 'kasirLogin', detail: 'Username tidak ditemukan: ' + username, userAgent: userAgent });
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

  if (!verifyPin(kasir.password_hash, pin)) {
    writeLog({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'kasirLogin', detail: 'PIN salah untuk ' + username, userAgent: userAgent });
    return { ok: false, error: 'Username atau PIN salah' };
  }

  const tokenSesi = generateId('sesi');
  const cache = CacheService.getUserCache();
  cache.put(SESSION_PREFIX + tokenSesi, JSON.stringify({
    id_kasir: kasir.id_kasir,
    nama: kasir.nama,
    username: kasir.username,
    role: kasir.role
  }), SESSION_TTL_SECONDS);

  writeLog({ tipe: 'login', idAktor: kasir.id_kasir, aksi: 'kasirLogin', detail: 'Login ' + username, userAgent: userAgent });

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

/**
 * Validasi sesi kasir dari token.
 * @param {string} sesi
 * @returns {Object|null} { id_kasir, nama, username, role } atau null
 */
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

/**
 * Hapus sesi kasir (logout).
 * @param {string} sesi
 */
function hapusSesi(sesi) {
  if (!sesi) return;
  const cache = CacheService.getUserCache();
  cache.remove(SESSION_PREFIX + sesi);
}