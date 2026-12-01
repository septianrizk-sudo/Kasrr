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
const document = window.document;

window.APP_CONFIG = { 
  API_URL: 'https://script.google.com/macros/s/TEST/exec',
  hadiah: [{id_hadiah:'H1', nama:'Diskon 10%', biaya_stamp:5}, {id_hadiah:'H2', nama:'Gratis 1 menu', biaya_stamp:10}]
};

let fetchCalls = [];

window.fetch = async function(url, opts) {
  const action = new URLSearchParams(url.split('?')[1]).get('action');
  fetchCalls.push({ action, url, body: opts?.body });
  
  if (action === 'stamp') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { nama: 'Budi', tambah: 4, id_stamp: 'ST1', total_stamp: 4 } }) };
  }
  if (action === 'undoStamp') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: {} }) };
  }
  if (action === 'redeem') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: {} }) };
  }
  if (action === 'getCard') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { nama: 'Budi', total_stamp: 4, token_qr: 'ABC123' } }) };
  }
  if (action === 'config') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { business_name: 'Toko Kami', hadiah: window.APP_CONFIG.hadiah, target_stamp: '10' } }) };
  }
  if (action === 'kasirLogin') {
    return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { sesi: 'sesi_abc123', id_kasir: 'K1', nama: 'Admin', role: 'admin' } }) };
  }
  return { ok: false, status: 404, statusText: 'Not Found', text: async () => '{}' };
};

window.Html5Qrcode = class {
  constructor() { }
  async start() { throw new Error('NotImplemented'); }
  async stop() { return true; }
  clear() { return true; }
};

let consoleLog = [];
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

async function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  // Set up session
  window.kasirSesi = 'sesi_abc123';
  window.kasirInfo = { id_kasir: 'K1', nama: 'Admin', role: 'admin' };
  
  // Call attachScanListeners to set up delegation
  window.attachScanListeners();
  
  const panel = document.getElementById('scan-result-panel');
  const redeemSection = document.getElementById('redeem-section');
  const btnRedeem = document.getElementById('btn-redeem');
  const btnNext = document.getElementById('btn-scan-next');
  const btnStart = document.getElementById('btn-start-scan');
  const btnStop = document.getElementById('btn-stop-scan');

  check('scan-result-panel exists', !!panel);
  check('redeem-section exists', !!redeemSection);
  check('btn-redeem exists', !!btnRedeem);
  check('btn-scan-next exists', !!btnNext);
  check('btn-start-scan exists', !!btnStart);
  check('btn-stop-scan exists', !!btnStop);

  // --- Test 1: Successful stamp ---
  fetchCalls = [];
  window.scanningInProgress = false;
  window.lastToken = null;
  window.lastRequestStart = 0;
  
  await window.onScanSuccess('  ABC123  ');
  await wait(100);
  
  const stampCall = fetchCalls.find(c => c.action === 'stamp');
  check('stamp API called with token', stampCall && stampCall.body && stampCall.body.includes('ABC123'));
  
  const toast = document.getElementById('toast');
  const toastMsg = toast ? toast.textContent : '';
  check('toast shows success with name and stamp count', /Budi: 4 \/ 10 stamp/i.test(toastMsg));
  
  check('panel shows result', panel && panel.textContent.includes('Budi: 4 / 10 stamp'));
  check('undo button exists in panel', panel && panel.querySelector('button') && panel.querySelector('button').textContent === 'Undo');
  
  // --- Test 2: Cooldown / anti-duplicate ---
  fetchCalls = [];
  window.scanningInProgress = false;
  window.lastToken = 'ABC123';
  window.lastRequestStart = Date.now(); // just now
  
  await window.onScanSuccess('ABC123');
  await wait(50);
  
  const stampCall2 = fetchCalls.find(c => c.action === 'stamp');
  check('second same-token within 3s does NOT call stamp API', !stampCall2);
  const toast2 = document.getElementById('toast');
  const toastMsg2 = toast2 ? toast2.textContent : '';
  check('toast shows cooldown message', /jeda 3 detik/i.test(toastMsg2));
  
  // --- Test 3: Invalid token (empty) ---
  fetchCalls = [];
  window.scanningInProgress = false;
  window.lastToken = null;
  
  await window.onScanSuccess('   ');
  await wait(50);
  
  const stampCall3 = fetchCalls.find(c => c.action === 'stamp');
  check('empty token does NOT call stamp API', !stampCall3);
  const toast3 = document.getElementById('toast');
  const toastMsg3 = toast3 ? toast3.textContent : '';
  check('toast shows QR tidak valid', /QR tidak valid/i.test(toastMsg3));
  
  // --- Test 4: Session expired / invalid ---
  fetchCalls = [];
  window.scanningInProgress = false;
  window.lastToken = null;
  // Mock fetch for stamp to return session expired error
  window.fetch = async function(url, opts) {
    const action = new URLSearchParams(url.split('?')[1]).get('action');
    fetchCalls.push({ action, url, body: opts?.body });
    if (action === 'stamp') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: false, error: 'Sesi tidak valid / kedaluwarsa' }) };
    }
    if (action === 'kasirLogin') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { sesi: 'sesi_abc123', id_kasir: 'K1', nama: 'Admin', role: 'admin' } }) };
    }
    if (action === 'config') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { business_name: 'Toko Kami', hadiah: window.APP_CONFIG.hadiah, target_stamp: '10' } }) };
    }
    return { ok: false, status: 404, statusText: 'Not Found', text: async () => '{}' };
  };
  
  await window.onScanSuccess('TOKEN_SESSION_EXPIRED');
  await wait(100);
  
  const loginSection = document.querySelector('.login-section');
  check('session expired returns to login UI', loginSection && loginSection.style.display !== 'none');
  const toast4 = document.getElementById('toast');
  const toastMsg4 = toast4 ? toast4.textContent : '';
  check('toast shows session error', /sesi tidak valid/i.test(toastMsg4));
  
  // --- Test 5: Undo button works ---
  // Re-setup for undo test
  window.fetch = async function(url, opts) {
    const action = new URLSearchParams(url.split('?')[1]).get('action');
    fetchCalls.push({ action, url, body: opts?.body });
    if (action === 'stamp') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { nama: 'Budi', tambah: 4, id_stamp: 'ST2', total_stamp: 4 } }) };
    }
    if (action === 'undoStamp') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: {} }) };
    }
    if (action === 'getCard') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { nama: 'Budi', total_stamp: 4, token_qr: 'ABC123' } }) };
    }
    if (action === 'config') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { business_name: 'Toko Kami', hadiah: window.APP_CONFIG.hadiah, target_stamp: '10' } }) };
    }
    if (action === 'kasirLogin') {
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify({ ok: true, data: { sesi: 'sesi_abc123', id_kasir: 'K1', nama: 'Admin', role: 'admin' } }) };
    }
    return { ok: false, status: 404, statusText: 'Not Found', text: async () => '{}' };
  };
  window.kasirSesi = 'sesi_abc123';
  window.lastToken = 'ABC123';
  window.scanningInProgress = false;
  window.lastRequestStart = 0;
  
  await window.onScanSuccess('ABC123');
  await wait(100);
  
  // Click undo button
  const undoBtn = panel && panel.querySelector('button');
  if (undoBtn) {
    undoBtn.dispatchEvent(new window.Event('click', { bubbles: true }));
    await wait(100);
    const undoCall = fetchCalls.find(c => c.action === 'undoStamp');
    check('undoStamp API called with id_stamp', undoCall && undoCall.body && undoCall.body.includes('ST2'));
    const toast5 = document.getElementById('toast');
    const toastMsg5 = toast5 ? toast5.textContent : '';
    check('toast shows undo success', /stamp dibatalkan/i.test(toastMsg5));
  }
  
  console.log('\\nHASIL UJI STAMP (jsdom):');
  results.forEach(r => console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name));
  const pass = results.filter(r => r.ok).length;
  const fail = results.length - pass;
  console.log('TOTAL: ' + results.length + ' | PASS: ' + pass + ' | FAIL: ' + fail);
  process.exit(fail === 0 ? 0 : 1);
})();