/**
 * Operasi stamp: tambah, redeem, koreksi.
 * Menggunakan LockService untuk mencegah race condition.
 */

const STAMP_PER_TRANSAKSI_DEFAULT = 1;

/**
 * Mendapatkan pengaturan stamp per transaksi.
 * @returns {number}
 */
function getStampPerTransaksi() {
  const val = getSetting('stamp_per_transaksi');
  return val ? parseInt(val, 10) : STAMP_PER_TRANSAKSI_DEFAULT;
}

/**
 * Menambah stamp ke pelanggan berdasarkan token QR.
 * @param {Object} params { token, sesi, userAgent }
 * @returns {Object} { ok, data: { id_pelanggan, stamp_tersedia, total_stamp, nama }, error }
 */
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
    writeLog({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'stamp', detail: 'Token tidak valid: ' + token, userAgent: userAgent });
    return { ok: false, error: 'Token QR tidak valid' };
  }

  if (card.status !== 'aktif') {
    return { ok: false, error: 'Kartu pelanggan tidak aktif' };
  }

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(5000);
  if (!lockAcquired) {
    writeLog({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'stamp', detail: 'Gagal dapat lock untuk ' + card.id_pelanggan, userAgent: userAgent });
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    // Re-read card after lock
    const freshCard = getCardByToken(token);
    if (!freshCard || freshCard.status !== 'aktif') {
      return { ok: false, error: 'Kartu pelanggan tidak ditemukan atau tidak aktif' };
    }

    const tambah = getStampPerTransaksi();
    const newTersedia = freshCard.stamp_tersedia + tambah;
    const newTotal = freshCard.total_stamp + tambah;
    const now = new Date().toISOString();

    // Update Pelanggan
    updateRow(SHEET_NAMES.PELANGGAN, findRow(SHEET_NAMES.PELANGGAN, 1, freshCard.id_pelanggan).rowIndex, {
      5: newTersedia,   // stamp_tersedia
      6: newTotal,      // total_stamp
      10: now           // updated_at
    });

    // Catat ke Stamp
    const idStamp = generateId('S');
    appendRow(SHEET_NAMES.STAMP, [
      idStamp,
      freshCard.id_pelanggan,
      kasir.id_kasir,
      tambah,
      'tambah',
      '', // id_hadiah
      'Stamp otomatis per transaksi',
      now
    ]);

    writeLog({ tipe: 'stamp', idAktor: kasir.id_kasir, aksi: 'stamp', detail: `+${tambah} stamp untuk ${freshCard.id_pelanggan} (${freshCard.nama})`, userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_pelanggan: freshCard.id_pelanggan,
        nama: freshCard.nama,
        stamp_tersedia: newTersedia,
        total_stamp: newTotal,
        tambah: tambah
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Redeem hadiah.
 * @param {Object} params { token, id_hadiah, sesi, userAgent }
 * @returns {Object} { ok, data: { id_pelanggan, nama, id_hadiah, nama_hadiah, stamp_tersedia, total_hadiah }, error }
 */
function redeemReward(params) {
  const token = String(params.token || '').trim();
  const idHadiah = String(params.id_hadiah || '').trim();
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }
  if (kasir.role !== 'admin' && kasir.role !== 'kasir') {
    return { ok: false, error: 'Akses ditolak' };
  }

  const card = getCardByToken(token);
  if (!card) {
    writeLog({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'redeem', detail: 'Token tidak valid: ' + token, userAgent: userAgent });
    return { ok: false, error: 'Token QR tidak valid' };
  }

  if (card.status !== 'aktif') {
    return { ok: false, error: 'Kartu pelanggan tidak aktif' };
  }

  const hadiahRow = findRow(SHEET_NAMES.HADIAH, 1, idHadiah);
  if (!hadiahRow) {
    return { ok: false, error: 'Hadiah tidak ditemukan' };
  }
  const hadiah = {
    id_hadiah: hadiahRow.data[0],
    nama: hadiahRow.data[1],
    deskripsi: hadiahRow.data[2],
    biaya_stamp: Number(hadiahRow.data[3]),
    stok: Number(hadiahRow.data[4]),
    status: hadiahRow.data[5]
  };
  if (hadiah.status !== 'aktif') {
    return { ok: false, error: 'Hadiah tidak tersedia' };
  }
  if (hadiah.stok !== -1 && hadiah.stok <= 0) {
    return { ok: false, error: 'Stok hadiah habis' };
  }
  if (card.stamp_tersedia < hadiah.biaya_stamp) {
    return { ok: false, error: 'Stamp tidak mencukupi' };
  }

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(5000);
  if (!lockAcquired) {
    writeLog({ tipe: 'error', idAktor: kasir.id_kasir, aksi: 'redeem', detail: 'Gagal dapat lock untuk ' + card.id_pelanggan, userAgent: userAgent });
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    // Re-check stok
    const freshHadiahRow = findRow(SHEET_NAMES.HADIAH, 1, idHadiah);
    if (!freshHadiahRow) return { ok: false, error: 'Hadiah tidak ditemukan' };
    const freshStok = Number(freshHadiahRow.data[4]);
    if (freshStok !== -1 && freshStok <= 0) {
      return { ok: false, error: 'Stok hadiah habis' };
    }

    // Re-check card
    const freshCard = getCardByToken(token);
    if (!freshCard || freshCard.status !== 'aktif') {
      return { ok: false, error: 'Kartu pelanggan tidak ditemukan atau tidak aktif' };
    }
    if (freshCard.stamp_tersedia < hadiah.biaya_stamp) {
      return { ok: false, error: 'Stamp tidak mencukupi' };
    }

    const newTersedia = freshCard.stamp_tersedia - hadiah.biaya_stamp;
    const newTotalHadiah = freshCard.total_hadiah + 1;
    const now = new Date().toISOString();

    // Update Pelanggan
    updateRow(SHEET_NAMES.PELANGGAN, findRow(SHEET_NAMES.PELANGGAN, 1, freshCard.id_pelanggan).rowIndex, {
      5: newTersedia,      // stamp_tersedia
      7: newTotalHadiah,   // total_hadiah
      10: now              // updated_at
    });

    // Kurangi stok hadiah
    if (freshStok !== -1) {
      updateRow(SHEET_NAMES.HADIAH, freshHadiahRow.rowIndex, {
        5: freshStok - 1
      });
    }

    // Catat ke Stamp (redeem)
    const idStamp = generateId('S');
    appendRow(SHEET_NAMES.STAMP, [
      idStamp,
      freshCard.id_pelanggan,
      kasir.id_kasir,
      -hadiah.biaya_stamp,
      'redeem',
      idHadiah,
      'Redeem: ' + hadiah.nama,
      now
    ]);

    writeLog({ tipe: 'redeem', idAktor: kasir.id_kasir, aksi: 'redeem', detail: `Redeem ${hadiah.nama} (-${hadiah.biaya_stamp} stamp) untuk ${freshCard.id_pelanggan}`, userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_pelanggan: freshCard.id_pelanggan,
        nama: freshCard.nama,
        id_hadiah: hadiah.id_hadiah,
        nama_hadiah: hadiah.nama,
        stamp_tersedia: newTersedia,
        total_hadiah: newTotalHadiah
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Koreksi manual stamp (admin).
 * @param {Object} params { id_pelanggan, delta, alasan, sesi, userAgent }
 * @returns {Object} { ok, data: { id_pelanggan, stamp_tersedia, total_stamp }, error }
 */
function adjustStamp(params) {
  const idPelanggan = String(params.id_pelanggan || '').trim();
  const delta = parseInt(params.delta, 10);
  const alasan = String(params.alasan || '').trim();
  const sesi = String(params.sesi || '').trim();
  const userAgent = params.userAgent || '';

  const kasir = getKasirSesi(sesi);
  if (!kasir) {
    return { ok: false, error: 'Sesi kasir tidak valid atau sudah kedaluwarsa' };
  }
  if (kasir.role !== 'admin') {
    return { ok: false, error: 'Hanya admin yang bisa koreksi stamp' };
  }
  if (isNaN(delta) || delta === 0) {
    return { ok: false, error: 'Delta harus angka non-nol' };
  }
  if (!alasan) {
    return { ok: false, error: 'Alasan koreksi wajib diisi' };
  }

  const cardRow = findRow(SHEET_NAMES.PELANGGAN, 1, idPelanggan);
  if (!cardRow) {
    return { ok: false, error: 'Pelanggan tidak ditemukan' };
  }
  const card = {
    id_pelanggan: cardRow.data[0],
    nama: cardRow.data[2],
    stamp_tersedia: Number(cardRow.data[4]),
    total_stamp: Number(cardRow.data[5])
  };

  const newTersedia = Math.max(0, card.stamp_tersedia + delta);
  const newTotal = Math.max(0, card.total_stamp + delta);
  const now = new Date().toISOString();

  const lock = LockService.getScriptLock();
  const lockAcquired = lock.tryLock(5000);
  if (!lockAcquired) {
    return { ok: false, error: 'Sistem sibuk, coba lagi sebentar' };
  }

  try {
    // Update Pelanggan
    updateRow(SHEET_NAMES.PELANGGAN, cardRow.rowIndex, {
      5: newTersedia,
      6: newTotal,
      10: now
    });

    // Catat ke Stamp (koreksi)
    const idStamp = generateId('S');
    appendRow(SHEET_NAMES.STAMP, [
      idStamp,
      card.id_pelanggan,
      kasir.id_kasir,
      delta,
      'koreksi',
      '',
      alasan,
      now
    ]);

    writeLog({ tipe: 'koreksi', idAktor: kasir.id_kasir, aksi: 'adjust', detail: `${delta > 0 ? '+' : ''}${delta} stamp untuk ${card.id_pelanggan} (${card.nama}): ${alasan}`, userAgent: userAgent });

    return {
      ok: true,
      data: {
        id_pelanggan: card.id_pelanggan,
        nama: card.nama,
        stamp_tersedia: newTersedia,
        total_stamp: newTotal,
        delta: delta
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Riwayat stamp/redeem pelanggan.
 * @param {string} idPelanggan
 * @returns {Object[]}
 */
function getHistory(idPelanggan) {
  const all = getAllRows(SHEET_NAMES.STAMP);
  return all
    .filter(s => s.id_pelanggan === idPelanggan)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map(s => ({
      id_stamp: s.id_stamp,
      id_kasir: s.id_kasir,
      jumlah: Number(s.jumlah),
      tipe: s.tipe,
      id_hadiah: s.id_hadiah || '',
      keterangan: s.keterangan || '',
      created_at: s.created_at
    }));
}

/**
 * Ambil daftar hadiah aktif untuk kasir/pelanggan.
 * @returns {Object[]}
 */
function getActiveRewards() {
  const all = getAllRows(SHEET_NAMES.HADIAH);
  return all
    .filter(h => h.status === 'aktif' && (h.stok === -1 || h.stok > 0))
    .map(h => ({
      id_hadiah: h.id_hadiah,
      nama: h.nama,
      deskripsi: h.deskripsi,
      biaya_stamp: Number(h.biaya_stamp),
      stok: Number(h.stok)
    }));
}

/**
 * Konfigurasi publik untuk frontend pelanggan.
 * @returns {Object}
 */
function getPublicConfig() {
  return {
    business_name: getSetting('business_name') || 'Toko Kami',
    stamp_per_transaksi: getStampPerTransaksi(),
    target_stamp: parseInt(getSetting('target_stamp') || '10', 10),
    pesan_selamat: getSetting('pesan_selamat') || 'Selamat! Anda mendapat hadiah.',
    versi: getSetting('versi') || '1.0.0',
    hadiah: getActiveRewards()
  };
}