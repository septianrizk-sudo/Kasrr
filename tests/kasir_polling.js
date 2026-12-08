'use strict';

const fs = require('fs');
const { JSDOM } = require('/workspace/app/node_modules/jsdom');

const html = fs.readFileSync('/workspace/app/web/kasir.html', 'utf8');
const appJs = fs.readFileSync('/workspace/app/web/js/app.js', 'utf8');

const dom = new JSDOM(html, {
  url: 'https://example.netlify.app/kasir.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});

const window = dom.window;
const document = dom.window.document;

window.APP_CONFIG = { API_URL: 'https://script.google.com/macros/s/TEST/exec' };
window.fetch = async function(url, opts) {
  const action = new URLSearchParams(url.split('?')[1]).get('action');
  fetchCalls.push({ action, url, body: opts?.body });
  
  // Simulate token not found error
  if (action === 'getCard') {
    return { ok: false, status: 200, statusText: 'OK', text: async () => JSON.stringify({ 
      ok: false, 
      error: 'Token tidak valid / tidak ditemukan' 
    }) };
  }
  if (action === 'config') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ 
      ok: true, 
      data: { hadiah: ['H001', 'H002'], target_stamp: '10' } 
    }) };
  }
  return { ok: false, status: 404, statusText: 'Not Found', text: async () => '{}' };
};

window.Html5Qrcode = class {
  constructor() { }
  async start() { throw new Error('NotImplemented'); }
  async stop() { return true; }
  clear() { return true; }
};

let fetchCalls = [];
let currentCardToken = 'token_123456';
let pollDelay = 5000;
let pollActive = false;
let pollTimer = null;
let pollStopped = false;
let documentVisibility = 'visible';

const toasts = [];
const consoleLog = [];
const origConsoleLog = window.console.log;
window.console.log = function (...args) { consoleLog.push(args.join(' ')); };

try {
  window.eval(appJs);
} catch (e) {
  console.error('App.js eval error:', e.message);
  process.exit(1);
}

const results = [];

function check(name, cond) { results.push({ name, ok: !!cond }); }

function scheduleNextPoll() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (pollStopped) return;
  if (!currentCardToken) return;
  if (documentVisibility !== 'visible') return;
  pollTimer = setTimeout(runPoll, pollDelay);
}

async function runPoll() {
  pollTimer = null;
  if (pollStopped) return;
  if (documentVisibility !== 'visible') return;
  if (!currentCardToken) return;
  try {
    const data = await api('getCard', { token: currentCardToken, device_id: 'test_device' });
    if (data && data.ok) {
      // success
      pollDelay = 5000;
    } else if (data && data.ok === false) {
      const err = String(data.error || '').toLowerCase();
      if (err.includes('token tidak valid') || err.includes('token tidak ditemukan')) {
        // stop polling and clear token
        stopCardPolling();
        // clear localStorage tokens
        try { localStorage.removeItem('card_token'); localStorage.removeItem('card_data'); } catch (e) {}
        showToast('Kartu tidak ditemukan, silakan daftar ulang', 'error');
        showPage('page-input');
        return;
      }
      // other error: increase delay
      pollDelay = Math.min(pollDelay * 2, 60000);
    }
  } catch (e) {
    console.error('Polling error:', e);
    pollDelay = Math.min(pollDelay * 2, 60000);
  }
  scheduleNextPoll();
}

function stopCardPolling() {
  pollStopped = true;
  pollActive = false;
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  document.removeEventListener('visibilitychange', handleVisibilityChange);
}

function handleVisibilityChange() {
  if (documentVisibility === 'visible' && !pollStopped && pollActive) {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    scheduleNextPoll();
  }
}

function startCardPolling() {
  if (pollActive) return;
  pollActive = true;
  pollStopped = false;
  pollTimer = null;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  scheduleNextPoll();
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  if (!toast) return;
  // check if same message shown in last 5 seconds
  const now = Date.now();
  for (const t of toasts) {
    if (t.msg === message && now - t.time < 5000) return;
  }
  toasts.push({ msg: message, time: now });
  toast.textContent = message;
  toast.className = 'toast ' + type;
  toast.style.opacity = '0';
  toast.style.transform = 'translateX(-50%) translateY(20px)';
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });
  setTimeout(() => { 
    toast.style.opacity = '0'; 
    toast.style.transform = 'translateX(-50%) translateY(20px)'; 
  }, 3000);
}

function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  const t = document.getElementById(pageId);
  if (t) t.classList.add('active');
}

async function api(action, params = {}) {
  const base = window.APP_CONFIG.API_URL || '';
  const apiUrl = base.replace(/\/+$/, '') + '?action=' + encodeURIComponent(action);
  const hasParams = params && Object.keys(params).length > 0;
  const fetchOptions = hasParams ? {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: action, ...params })
  } : {};
  let response;
  try {
    response = await fetch(apiUrl, fetchOptions);
  } catch (err) {
    console.error('[API] Fetch error:', { action, url: apiUrl, error: err });
    showToast('Masalah jaringan', 'error');
    return { ok: false, error: 'Gagal koneksi' };
  }
  if (!response.ok) {
    console.warn('[API] HTTP error:', action, 'status', response.status);
    showToast('Server menolak permintaan', 'error');
    return { ok: false, error: 'Server error', status: response.status };
  }
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch (e) {
    console.error('[API] JSON parse error:', action, e);
    showToast('Respons tidak valid', 'error');
    return { ok: false, error: 'Respons tidak valid' };
  }
  if (data && data.ok === false) {
    console.warn('[API] Server error:', action, ':', data.error);
    showToast(data.error || 'Permintaan gagal', 'error');
    return data;
  }
  return data;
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
      showToast('Masalah jaringan', 'error');
    } else {
      showToast('Terjadi kesalahan di aplikasi', 'error');
    }
  } finally { submitBtn.disabled = false; }
}

function updateCardDisplay(cardData) {
  if (!cardData) return;
  const target = parseInt(getSetting('target_stamp') || '10', 10) || 10;
  const totalStamp = Number(cardData.total_stamp) || 0;
  const progress = Math.min(target, totalStamp);

  setText('business-name', window.APP_CONFIG?.business_name || 'Toko Kami');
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

document.addEventListener('DOMContentLoaded', () => { initApp(); loadPublicConfig(); });
window.addEventListener('beforeunload', stopCardPolling);