/**
 * E Loyalty Card Frontend - Unified for Customer & Kasir
 * Supports: fetch ke Web App Apps Script (standalone) dan fallback lokal.
 */

// ============ UNIFIED API HELPER ============
function isApiUrlConfigured(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  if (value === 'exec') return false;
  if (value.indexOf('ISI_URL_DEPLOY') >= 0 || value.indexOf('YOUR_SCRIPT_ID') >= 0) return false;
  return value.indexOf('https://script.google.com/macros/s/') === 0;
}

async function api(action, params = {}) {
  const base = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '';
  const apiUrl = String(base || '').replace(/\/+$/, '');
  if (!isApiUrlConfigured(apiUrl)) {
    showToast('Konfigurasi API_URL belum valid. Set web/config.js dengan URL Web App Apps Script (diawali https://script.google.com/macros/s/ dan berakhiran /exec).', 'error');
    return Promise.resolve({ ok: false, error: 'API_URL belum valid' });
  }
  const url = apiUrl + '?action=' + encodeURIComponent(action);
  const hasParams = params && Object.keys(params).length > 0;
  const fetchOptions = hasParams ? {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: action, ...params })
  } : {};
  let response;
  try {
    response = await fetch(url, fetchOptions);
  } catch (err) {
    const detail = err && err.message ? err.message : String(err);
    const isNetworkError = err instanceof TypeError;
    console.error('[API] Fetch error:', { action, url, error: err, isNetworkError });
    if (isNetworkError) {
      showToast('Masalah jaringan: ' + detail, 'error');
      return { ok: false, error: 'Gagal koneksi: ' + detail };
    }
    showToast('Terjadi kesalahan di aplikasi', 'error');
    return { ok: false, error: 'Terjadi kesalahan di aplikasi' };
  }
  if (!response.ok) {
    const detail = 'HTTP ' + response.status + ' ' + (response.statusText || '');
    console.error('[API] HTTP tidak OK:', { action, url, status: response.status, statusText: response.statusText });
    showToast('Server menolak permintaan (' + detail + ')', 'error');
    let bodyText = '';
    try { bodyText = await response.text(); } catch (e) {}
    return { ok: false, error: detail, status: response.status, body: bodyText };
  }
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch (err) {
    console.error('[API] Respons bukan JSON:', { action, url, text: text.slice(0, 500), error: err });
    showToast('Respons server tidak valid (bukan JSON)', 'error');
    return { ok: false, error: 'Respons bukan JSON' };
  }
  if (data && data.ok === false) {
    console.warn('[API] ' + action + ': ' + (data.error || 'Permintaan gagal'));
    showToast(data.error || 'Permintaan gagal', 'error');
    return data;
  }
  return data;
}

// ============ DOM HELPERS ============
function id(el) { return document.getElementById(el); }
function qs(s) { return document.querySelector(s); }

function setText(idName, value) {
  const el = id(idName);
  if (!el) { console.warn('Elemen tidak ditemukan: #' + idName); return; }
  el.textContent = value;
}

// ============ VALIDASI ============
function isValidWA(input) { return /^(\+?62|0)8\d{8,11}$/.test(input); }
function formatWA(noWa) {
  const str = String(noWa == null ? '' : noWa);
  const cleaned = str.replace(/\D/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('62')) return '+62 ' + cleaned.substring(2, 4) + '-' + cleaned.substring(4, 8) + '-' + cleaned.substring(8);
  return str;
}

// ============ TOAST ============
let toastHistory = []; // array of {msg, time}

// cek apakah pesan yang sama sudah ditampilkan dalam 5 detik terakhir
function isRecentToast(msg) {
  const now = Date.now();
  for (const t of toastHistory) {
    if (t.msg === msg && now - t.time < 5000) return true;
  }
  return false;
}

// buat catatan toast baru dan bersihkan yang lama
function addToastRecord(msg) {
  toastHistory.push({ msg, time: Date.now() });
  // hapus catatan lebih tua dari 30 detik
  toastHistory = toastHistory.filter(t => Date.now() - t.time < 30000);
}

function showToast(message, type = 'success') {
  const toast = id('toast');
  if (!toast) return;
  // jangan tampilkan pesan yang sama dalam 5 detik terakhir
  if (isRecentToast(message)) return;
  addToastRecord(message);
  setText('toast', message);
  toast.className = 'toast ' + type;
  toast.style.opacity = '0';
  toast.style.transform = 'translateX(-50%) translateY(20px)';
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateX(-50%) translateY(20px)'; }, 3000);
}

// ============ SETTINGS ============
function getSetting(key) {
  if (window.APP_CONFIG && window.APP_CONFIG[key]) return window.APP_CONFIG[key];
  const defaults = {
    'business_name': 'Toko Kami',
    'stamp_per_transaksi': '1',
    'target_stamp': '10',
    'pesan_selamat': 'Selamat! Anda mendapat hadiah.',
    'versi': '1.0.0'
  };
  return defaults[key] || '';
}

// ============ COLOR ============
function getColorForName(name) {
  const first = (name || '').charAt(0).toLowerCase();
  const colors = {
    'a': '#dc2626', 'b': '#fbbf24', 'c': '#059669', 'd': '#10b981',
    'e': '#3b82f6', 'f': '#8b5cf6', 'g': '#84cc16', 'h': '#f59e0b',
    'i': '#dc2626', 'j': '#fbbf24', 'k': '#059669', 'l': '#10b981',
    'm': '#3b82f6', 'n': '#8b5cf6', 'o': '#84cc16', 'p': '#f59e0b',
    'q': '#dc2626', 'r': '#fbbf24', 's': '#059669', 't': '#10b981',
    'u': '#3b82f6', 'v': '#8b5cf6', 'w': '#84cc16', 'x': '#f59e0b',
    'y': '#dc2626', 'z': '#fbbf24'
  };
  return colors[first] || '#64748b';
}

// ============ DEVICE ID ============
function getDeviceId() {
  try {
    const stored = localStorage.getItem('device_id');
    if (stored) return stored;
  } catch (e) {
    // ignore localStorage errors (e.g., quota exceeded)
  }

  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'dev_' + crypto.randomUUID().replace(/-/g, '');
  }

  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let token = '';
  for (let i = 0; i < 12; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return 'dev_' + token;
}

// ============ CUSTOMER PAGE ============
function initCustomerPage() {
  const form = id('wa-form');
  if (!form) return;
  form.addEventListener('submit', handleFormSubmit);
  startCardPolling();
}

function stopCardPolling() {
  pollStopped = true;
  pollActive = false;
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  document.removeEventListener('visibilitychange', handleVisibilityChange);
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible' && !pollStopped && pollActive) {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    scheduleNextPoll();
  }
}

function scheduleNextPoll() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (pollStopped) return;
  if (!currentCardToken) { pollActive = false; return; }
  if (document.visibilityState !== 'visible') {
    // jangan poll saat tab hidden; tunggu event visibilitychange
    return;
  }
  pollTimer = setTimeout(runPoll, pollDelay);
}

async function runPoll() {
  pollTimer = null;
  if (pollStopped) return;
  if (!currentCardToken) { pollActive = false; return; }
  if (document.visibilityState !== 'visible') {
    scheduleNextPoll();
    return;
  }
  try {
    const data = await api('getCard', { token: currentCardToken, device_id: getDeviceId() });
    if (data && data.ok) {
      updateCardDisplay(data.data);
      pollDelay = POLL_BASE; // reset delay after success
    } else if (data && data.ok === false) {
      const err = String(data.error || '').toLowerCase();
      if (err.includes('token tidak ditemukan') || err.includes('token tidak valid') || err.includes('not found') || err.includes('tidak ditemukan')) {
        // hentikan polling
        stopCardPolling();
        // hapus token & data kartu dari localStorage
        try {
          localStorage.removeItem('card_token');
          localStorage.removeItem('card_data');
        } catch (e) { /* ignore */ }
        // tampilkan SATU pesan saja
        showToast('Kartu tidak ditemukan, silakan daftar ulang', 'error');
        showPage('page-input');
        return;
      }
      // error lain: backoff
      pollDelay = Math.min(pollDelay * 2, POLL_MAX);
    }
  } catch (e) {
    // network / other error: backoff
    pollDelay = Math.min(pollDelay * 2, POLL_MAX);
    console.error('Card polling error:', e);
  }
  scheduleNextPoll();
}

function startCardPolling() {
  if (pollActive) return;
  pollActive = true;
  pollStopped = false;
  pollDelay = POLL_BASE;
  // reset polling state
  pollTimer = null;
  // clear old token data if needed
  try { localStorage.removeItem('card_token'); localStorage.removeItem('card_data'); } catch (e) {}
  document.addEventListener('visibilitychange', handleVisibilityChange);
  scheduleNextPoll();
}

async function handleFormSubmit(e) {
  e.preventDefault();
  const noWa = id('no-wa').value.trim();
  const nama = id('nama').value.trim();
  const submitBtn = id('submit-btn');
  if (!submitBtn) return;
  if (!isValidWA(noWa)) { showToast('Nomor WhatsApp tidak valid', 'error'); return; }

  submitBtn.disabled = true;
  try {
    const deviceId = getDeviceId();
    const data = await api('registerCustomer', { no_wa: noWa, nama, device_id: deviceId });
    if (data.ok) { updateCardDisplay(data.data); showPage('page-card'); }
    else { showToast(data.error || 'Gagal', 'error'); }
  } catch (err) {
    console.error('Terjadi kesalahan di aplikasi:', err);
    if (err instanceof TypeError) {
      showToast('Masalah jaringan: ' + (err && err.message ? err.message : ''), 'error');
    } else {
      showToast('Terjadi kesalahan di aplikasi', 'error');
    }
  }
  finally { submitBtn.disabled = false; }
}

function updateCardDisplay(cardData) {
  if (!cardData) return;
  const target = parseInt(getSetting('target_stamp') || '10', 10) || 10;
  const totalStamp = Number(cardData.total_stamp) || 0;
  const progress = Math.min(target, totalStamp);

  // Business name (dari config)
  setText('business-name', window.APP_CONFIG?.business_name || 'Toko Kami');

  // Customer info
  setText('customer-name', cardData.nama || 'Pelanggan');
  setText('customer-wa', formatWA(cardData.no_wa));
  setText('stamp-count', totalStamp);

  const progressFill = id('progress-fill');
  if (progressFill) progressFill.style.width = progress > 0 ? `${(progress / target) * 100}%` : '0%';
  const progressText = id('progress-text');
  if (progressText) progressText.textContent = progress > 0 ? `${progress} / ${target} stamp` : '0 / 10 stamp';
  const progressBar = id('progress-bar');
  if (progressBar) { progressBar.setAttribute('aria-valuenow', progress); progressBar.setAttribute('aria-valuemin', 0); progressBar.setAttribute('aria-valuemax', 10); }

  const avatar = id('avatar');
  if (avatar) { const initial = (cardData.nama || 'Pelanggan').charAt(0).toUpperCase(); setText('avatar', initial); avatar.style.background = getColorForName(initial); }

  if (cardData?.token_qr) {
    currentCardToken = cardData.token_qr;
    const qrContainer = id('qr-code');
    if (qrContainer) {
      if (window.qrCodeInstance) { try { window.qrCodeInstance.remove(); } catch (e) {} }
      window.qrCodeInstance = new QRCode(qrContainer, {
        text: cardData.token_qr, width: 180, height: 180,
        colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.H
      });
    }
  } else { currentCardToken = null; }

  renderRewards(window.APP_CONFIG?.hadiah || []);
}

function renderRewards(hadiahList) {
  const list = id('rewards-list');
  if (!list) { console.warn('Elemen tidak ditemukan: #rewards-list'); return; }
  list.innerHTML = '';
  (hadiahList || []).forEach(h => {
    const li = document.createElement('li');
    li.className = 'reward-item';
    li.textContent = (h.nama || 'Hadiah') + ' — ' + (h.biaya_stamp || 0) + ' stamp';
    list.appendChild(li);
  });
}

function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const t = document.getElementById(pageId);
  if (t) t.classList.add('active');
}

// ============ KASIR STATE ============
let kasirSesi = null;
let kasirInfo = null;
let currentCardToken = null;

// Polling state
let pollTimer = null;
let pollDelay = 5000; // mulai 5s
const POLL_BASE = 5000;
const POLL_MAX = 60000;
let pollActive = false;
let pollStopped = false;
let scanningInProgress = false;
let lastToken = null;
let lastRequestStart = 0;
const ANTI_GANDAL_TIME = 3000; // ms
let lastStampId = null;

// ============ KASIR PAGE ============
async function initKasirPage() {
  const loginSec = qs('.login-section');
  const scanSec = qs('.scan-section');
  const actionsSec = qs('.actions-section');
  if (!loginSec) return;
  
  const kasir = await getKasirSession();
  if (kasir) showKasirMainUI(kasir);
  else {
    showKasirLoginUI();
    const form = id('kasir-login-form');
    if (form) form.addEventListener('submit', handleKasirLogin);
  }
  attachScanListeners();
}

async function getKasirSession() {
  // Tidak ada endpoint cek session via Apps Script,
  // langsung kembalikan null agar halaman kasir langsung tampil login.
  return null;
}

function showKasirLoginUI() {
  if (qs('.login-section')) qs('.login-section').style.display = 'block';
  if (qs('.scan-section')) qs('.scan-section').style.display = 'none';
  if (qs('.actions-section')) qs('.actions-section').style.display = 'none';
  stopScanner();
}

function showKasirMainUI(info) {
  if (qs('.login-section')) qs('.login-section').style.display = 'none';
  if (qs('.scan-section')) qs('.scan-section').style.display = 'block';
  if (qs('.actions-section')) qs('.actions-section').style.display = 'block';
  if (id('btn-riwayat-pelanggan')) id('btn-riwayat-pelanggan').style.display = (info?.role === 'admin') ? 'block' : 'none';
  if (id('btn-koreksi')) id('btn-koreksi').style.display = (info?.role === 'admin') ? 'block' : 'none';
  setText('kasir-nama', info?.nama || 'Kasir');
}

async function handleKasirLogin(e) {
  e.preventDefault();
  const username = id('kasir-username')?.value?.trim();
  const pin = id('kasir-pin')?.value;
  const btn = id('btn-login');

  // Validasi input
  if (!username) {
    showToast('Username wajib diisi', 'error');
    return;
  }
  if (!pin) {
    showToast('PIN wajib diisi', 'error');
    return;
  }
  if (!/^\d{6}$/.test(pin)) {
    showToast('PIN harus 6 digit', 'error');
    return;
  }
  if (!btn) {
    console.error('Tombol login tidak ditemukan');
    return;
  }

  console.log('Login kasir: memulai request untuk username=' + username);

  btn.disabled = true;
  btn.textContent = 'Memproses...';
  try {
    const data = await api('kasirLogin', { username, pin });
    console.log('Login kasir: respons diterima, ok=' + data.ok + (data.ok ? ', sesi=' + data.data.sesi : ', error=' + data.error));
    if (data.ok) {
      kasirSesi = data.data.sesi;
      kasirInfo = { id_kasir: data.data.id_kasir, nama: data.data.nama, role: data.data.role };
      // Simpan sesi di sessionStorage untuk bertahan di refresh
      try {
        sessionStorage.setItem('kasir_sesi', kasirSesi);
        sessionStorage.setItem('kasir_info', JSON.stringify(kasirInfo));
      } catch (sesErr) { console.error('Gagal menyimpan sesi ke sessionStorage:', sesErr); }
      showKasirMainUI(kasirInfo);
      showToast('Login berhasil sebagai ' + kasirInfo.nama, 'success');
    } else { showToast(data.error || 'Login gagal', 'error'); }
  } catch (err) {
    console.error('Terjadi kesalahan di aplikasi:', err);
    if (err instanceof TypeError) {
      showToast('Masalah jaringan: ' + (err && err.message ? err.message : ''), 'error');
    } else {
      showToast('Terjadi kesalahan di aplikasi', 'error');
    }
  }
  finally { btn.disabled = false; btn.textContent = 'Masuk'; }
}

function handleKasirLogout() {
  if (kasirSesi) {
    api('kasirLogout', { sesi: kasirSesi });
  }
  kasirSesi = null;
  kasirInfo = null;
  stopScanner();
  showKasirLoginUI();
}

// ============ QR SCANNER ============
async function onScanSuccess(decodedText) {
  const token = (decodedText || '').trim();
  if (!token) { showToast('QR tidak valid', 'error'); return; }
  if (scanningInProgress) { showToast('Scan sedang berjalan, tunggu...', 'info'); return; }
  if (lastToken === token && Date.now() - lastRequestStart < ANTI_GANDAL_TIME) {
    showToast('Silakan beri jeda 3 detik sebelum memindai lagi', 'info');
    return;
  }
  scanningInProgress = true;
  lastToken = token;
  lastRequestStart = Date.now();
  showToast('Memproses...', 'info');
  try {
    const res = await api('stamp', { token, sesi: kasirSesi });
    if (res && res.ok) {
      const playerName = res.data?.nama || 'Pelanggan';
      const stampCount = res.data?.tambah || 0;
      showToast(`${playerName}: ${stampCount} / 10 stamp`, 'success');
      const panel = id('scan-result-panel');
      if (panel) {
        panel.innerHTML = '';
        const p = document.createElement('p');
        p.textContent = `${playerName}: ${stampCount} / 10 stamp`;
        panel.appendChild(p);
        if (res.data?.id_stamp) {
          const undoBtn = document.createElement('button');
          undoBtn.className = 'btn btn-primary btn-block';
          undoBtn.textContent = 'Undo';
          undoBtn.addEventListener('click', async () => {
            try {
              const undoRes = await api('undoStamp', { id_stamp: res.data.id_stamp, sesi: kasirSesi });
              if (undoRes.ok) showToast('Stamp dibatalkan', 'info');
              else showToast(undoRes.error || 'Gagal undo', 'error');
            } catch (e) { console.error('undo error', e); showToast('Gagal undo', 'error'); }
          });
          panel.appendChild(undoBtn);
        }
      }
      lastStampId = res.data?.id_stamp || null;
      const target = parseInt(getSetting('target_stamp') || '10', 10) || 10;
      if (stampCount >= target) {
        const redeemSection = id('redeem-section');
        if (redeemSection) redeemSection.style.display = 'block';
        const daftarHadiah = id('daftar-hadiah');
        if (daftarHadiah) {
          daftarHadiah.textContent = 'Stamp cukup untuk hadiah. Hadiah tersedia: ' + (window.APP_CONFIG?.hadiah || []).map(h => (h.nama || 'Hadiah') + ' (' + (h.biaya_stamp || 0) + ' stamp)').join(', ');
        }
        const redeemBtn = id('btn-redeem');
        if (redeemBtn) redeemBtn.style.display = 'block';
      }
    } else {
      const errMsg = (res && res.error) || 'Gagal menambah stamp';
      showToast(errMsg, 'error');
      const lower = String(errMsg).toLowerCase();
      if (lower.includes('sesi') || lower.includes('session') || lower.includes('expir')) {
        showKasirLoginUI();
      }
    }
  } catch (e) {
    console.error('API stamp error', e);
    showToast('Gagal menghubungi server', 'error');
  } finally {
    try { await stopScanner(); } catch (e) {}
    scanningInProgress = false;
  }
}

async function startScanner() {
  if (scanningInProgress) { showToast('Scan sedang berjalan, tunggu...', 'info'); return; }
  const scanErr = id('scan-error');
  if (typeof Html5Qrcode === 'undefined') {
    const msg = 'Library pemindai QR tidak dimuat. Periksa koneksi internet.';
    if (scanErr) { scanErr.textContent = msg; scanErr.style.display = 'block'; }
    showToast(msg, 'error');
    return;
  }
  if (scanErr) scanErr.style.display = 'none';
  const btnStart = id('btn-start-scan');
  const btnStop = id('btn-stop-scan');
  if (btnStart) btnStart.disabled = true;
  if (btnStop) btnStop.disabled = false;
  scanningInProgress = true;
  const scanner = new Html5Qrcode('scan-area');
  window.lastScanner = scanner;
  const config = { fps: 10, qrbox: 250 };
  try {
    await scanner.start({ facingMode: 'environment' }, config, onScanSuccess, () => {});
  } catch (envErr) {
    const code = envErr && envErr.name ? envErr.name : '';
    const isNotAllowed = code === 'NotAllowedError';
    const isNotFound = code === 'NotFoundError';
    const isNotReadable = code === 'NotReadableError';
    const isInsecure = /insecure|HTTPS/i.test(String(envErr.message || ''));
    let msg = 'Gagal memulai kamera.';
    if (isNotAllowed) msg = 'Izin kamera ditolak. Berikan izin untuk menggunakan kamera.';
    else if (isNotFound) msg = 'Kamera tidak ditemukan.';
    else if (isNotReadable) msg = 'Kamera tidak dapat diakses.';
    else if (isInsecure) msg = 'Kamera memerlukan HTTPS. Gunakan HTTPS untuk akses kamera.';
    else msg += ' Coba kamera lain.';
    if (scanErr) { scanErr.textContent = msg; scanErr.style.display = 'block'; }
    showToast(msg, 'error');
    console.error('Environment camera failed:', envErr);
    try {
      await scanner.start({ facingMode: 'user' }, config, onScanSuccess, () => {});
    } catch (userErr) {
      const code2 = userErr && userErr.name ? userErr.name : '';
      let msg2 = 'Gagal memulai kamera.';
      if (code2 === 'NotAllowedError') msg2 = 'Izin kamera ditolak.';
      else if (code2 === 'NotFoundError') msg2 = 'Kamera tidak ditemukan.';
      else if (code2 === 'NotReadableError') msg2 = 'Kamera tidak dapat diakses.';
      else if (/insecure|HTTPS/i.test(String(userErr.message || ''))) msg2 = 'Kamera memerlukan HTTPS.';
      if (scanErr) { scanErr.textContent = msg2; scanErr.style.display = 'block'; }
      showToast(msg2, 'error');
      console.error('User camera failed:', userErr);
      if (btnStart) btnStart.disabled = false;
      if (btnStop) btnStop.disabled = true;
      scanningInProgress = false;
    }
  }
}

async function stopScanner() {
  const btnStart = id('btn-start-scan');
  const btnStop = id('btn-stop-scan');
  const btnNext = id('btn-scan-next');
  try {
    if (window.lastScanner) {
      await window.lastScanner.stop();
      window.lastScanner.clear();
      window.lastScanner = null;
    }
  } catch (err) {
    console.error('Gagal menghentikan scanner:', err);
    window.lastScanner = null;
  }
  if (btnStart) btnStart.disabled = false;
  if (btnStop) btnStop.disabled = true;
  if (btnNext) btnNext.style.display = 'block';
  scanningInProgress = false;
}

let scanListenerAttached = false;
function attachScanListeners() {
  if (scanListenerAttached) return;
  scanListenerAttached = true;
  document.addEventListener('click', e => {
    const startBtn = e.target && e.target.closest ? e.target.closest('#btn-start-scan') : null;
    const stopBtn = e.target && e.target.closest ? e.target.closest('#btn-stop-scan') : null;
    const nextBtn = e.target && e.target.closest ? e.target.closest('#btn-scan-next') : null;
    if (startBtn) {
      console.log('klik scan:', startBtn.id);
      showToast('Memeriksa kamera...', 'info');
      startScanner();
      return;
    }
    if (stopBtn) {
      console.log('klik scan:', stopBtn.id);
      showToast('Scan dihentikan', 'info');
      stopScanner();
      return;
    }
    if (nextBtn) {
      console.log('klik scan:', nextBtn.id);
      showToast('Memeriksa kamera...', 'info');
      startScanner();
    }
  });
  // logout button still stops scanner
  const logoutBtn = id('btn-logout');
  if (logoutBtn) {
    logoutBtn.removeEventListener('click', stopScanner);
    logoutBtn.addEventListener('click', stopScanner);
  }
  // redeem button placeholder
  const redeemBtn = id('btn-redeem');
  if (redeemBtn) {
    redeemBtn.addEventListener('click', async () => {
      // simple redeem: use default hadiah id from config
      const hadiah = (window.APP_CONFIG?.hadiah || [])[0];
      if (!hadiah) { showToast('Tidak ada hadiah tersedia', 'error'); return; }
      try {
        const res = await api('redeem', { token: lastToken || '', id_hadiah: hadiah.id_hadiah, sesi: kasirSesi });
        if (res.ok) showToast('Hadiah ditukar: ' + (hadiah.nama || ''), 'success');
        else showToast(res.error || 'Gagal tukar', 'error');
      } catch (e) { console.error('redeem error', e); showToast('Gagal tukar', 'error'); }
    });
  }
}

function processQRCode(token) {
  if (!token) { showToast('QR tidak valid', 'error'); return; }
  if (!kasirSesi) { showToast('Kasir belum login', 'error'); return; }
  api('stamp', { token, sesi: kasirSesi }).then(data => {
    if (data.ok) {
      const cardRes = api('getCard', { token });
      cardRes.then(card => { if (card.ok) updateCardDisplay(card.data); });
      showToast(`Stamp ditambahkan (+${data.data.tambah || 1})`, 'success');
      checkRewardEligibility();
    } else { showToast(data.error || 'Gagal menambah stamp', 'error'); }
  });
}

async function checkRewardEligibility() {
  try {
    const data = await api('getCard', { token: currentCardToken || '' });
    if (!data.ok) return;
    const totalStamp = data.data?.total_stamp || 0;
    const target = parseInt(getSetting('target_stamp') || '10', 10);
    if (totalStamp >= target) {
      const hadiahRes = await api('config', {});
      const hadiahList = hadiahRes.ok ? (hadiahRes.data?.hadiah || []) : [];
      const hadiah = hadiahList[0];
      if (hadiah) {
        const ok = confirm(`Selamat! Anda mencapai target ${target} stamp.\nTukar hadiah "${hadiah.nama}" (butuh ${hadiah.biaya_stamp} stamp)?`);
        if (ok) {
          const redeemRes = await api('redeem', { token: currentCardToken || '', id_hadiah: hadiah.id_hadiah, sesi: kasirSesi });
          if (redeemRes.ok) showToast(`Hadiah "${hadiah.nama}" berhasil ditukar`, 'success');
          else showToast(redeemRes.error || 'Gagal tukar', 'error');
        }
      }
    }
  } catch (e) {
    if (e instanceof TypeError) console.error('Cek hadiah: masalah jaringan:', e);
    else console.error('Cek hadiah: kesalahan aplikasi:', e);
  }
}

// ============ RIWAYAT ============
async function showRiwayatPelanggan() {
  if (!kasirSesi) return;
  const wa = prompt('Masukkan nomor WA pelanggan:', '');
  if (!wa) return;
  if (!isValidWA(wa)) { showToast('Format nomor tidak valid', 'error'); return; }
  const res = await api('kasirCustomers', { q: wa, sesi: kasirSesi });
  if (res.ok && res.data && res.data.length > 0) {
    const p = res.data[0];
    const hist = await api('history', { id_pelanggan: p.id_pelanggan, sesi: kasirSesi });
    let html = `<strong>${p.nama}</strong> (${formatWA(p.no_wa)})<br><small>Stamp: ${p.stamp_tersedia} / ${getSetting('target_stamp') || 10}</small><hr>`;
    html += '<ul>';
    if (hist.ok && hist.data && hist.data.length) {
      hist.data.forEach(h => {
        const sign = h.jumlah > 0 ? '+' : '';
        const date = h.created_at ? h.created_at.slice(0, 10) : '-';
        html += `<li>${date} ${sign}${h.jumlah} [${h.tipe}] ${h.keterangan || ''}</li>`;
      });
    } else { html += '<li>Belum ada riwayat</li>'; }
    html += '</ul>';
    // Gunakan modal sederhana via prompt-like box
    window.openDialog(html);
  } else if (res.ok) { showToast('Pelanggan tidak ditemukan', 'error'); }
  else { showToast(res.error || 'Gagal', 'error'); }
}

// ============ KOREKSI ============
async function adjustStamp() {
  if (!kasirSesi || kasirInfo?.role !== 'admin') { showToast('Hanya admin yang bisa koreksi', 'error'); return; }
  const wa = prompt('Masukkan nomor WA pelanggan:', '');
  if (!wa) return;
  if (!isValidWA(wa)) { showToast('Format nomor tidak valid', 'error'); return; }
  const res = await api('kasirCustomers', { q: wa, sesi: kasirSesi });
  if (res.ok && res.data && res.data.length > 0) {
    const p = res.data[0];
    const delta = prompt(`Koreksi stamp untuk ${p.nama} (sekarang: ${p.stamp_tersedia}).\nMasukkan angka (+/-), misal +5 atau -3:`);
    if (delta === null || delta === '') return;
    const d = parseInt(delta, 10);
    if (isNaN(d) || d === 0) { showToast('Delta harus angka non-nol', 'error'); return; }
    const alasan = prompt('Alasan koreksi:', '');
    if (!alasan) { showToast('Alasan koreksi wajib diisi', 'error'); return; }
    const adjRes = await api('kasirAdjust', { id_pelanggan: p.id_pelanggan, delta: d, alasan, sesi: kasirSesi });
    if (adjRes.ok) { showToast(`Koreksi berhasil: ${d > 0 ? '+' : ''}${d} stamp`, 'success'); }
    else { showToast(adjRes.error || 'Gagal', 'error'); }
  } else if (res.ok) { showToast('Pelanggan tidak ditemukan', 'error'); }
}

// ============ MAIN ============
function initApp() {
  if (id('page-input')) initCustomerPage();
  if (id('page-kasir')) initKasirPage();
}

async function loadPublicConfig() {
  const d = await api('config');
  const current = (window.APP_CONFIG && typeof window.APP_CONFIG === 'object') ? window.APP_CONFIG : {};
  window.APP_CONFIG = Object.assign({}, current, d && d.ok && d.data ? d.data : {});
  // Set business name ke elemen jika sudah ada
  if (id('business-name') && d && d.ok && d.data && d.data.business_name) {
    setText('business-name', d.data.business_name);
  }
}

document.addEventListener('DOMContentLoaded', () => { initApp(); loadPublicConfig(); });
window.addEventListener('beforeunload', stopScanner);
