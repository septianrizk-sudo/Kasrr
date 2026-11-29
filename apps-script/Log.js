/**
 * Pencatat aktivitas ke sheet Log.
 */

/**
 * Menulis entri log.
 * @param {Object} params
 * @param {string} params.tipe - login | register | stamp | redeem | error | koreksi
 * @param {string} params.idAktor
 * @param {string} params.aksi
 * @param {string} params.detail
 * @param {string} [params.userAgent]
 */
function writeLog(params) {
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
}

/**
 * Log error.
 * @param {string} idAktor
 * @param {string} aksi
 * @param {string} detail
 * @param {string} userAgent
 */
function logError(idAktor, aksi, detail, userAgent) {
  return writeLog({
    tipe: 'error',
    idAktor: idAktor || '',
    aksi: aksi || '',
    detail: detail || '',
    userAgent: userAgent || ''
  });
}