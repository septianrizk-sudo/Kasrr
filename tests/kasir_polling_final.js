'use strict';

const fs = require('fs');
const { JSDOM } = require('/workspace/app/node_modules/jsdom');

const html = fs.readFileSync('/workspace/app/web/index.html', 'utf8');
const appJs = fs.readFileSync('/workspace/app/web/js/app.js', 'utf8');

const localStorageMock = (function() {
  let store = {};
  return {
    getItem: function(key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : undefined;
    },
    removeItem: function(key) { delete store[key]; },
    clear: function() { Object.keys(store).forEach(k => delete store[k]); },
    setItem: function(key, value) { store[key] = value.toString(); }
  };
})();

const dom = new JSDOM(html, {
  url: 'https://example.netlify.app/index.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  beforeParse(window) {
    Object.defineProperty(window, 'localStorage', {
      value: localStorageMock,
      writable: true,
      configurable: true
    });
  }
});

const window = dom.window;
const document = dom.window.document;

// ---- Fetch mock: registerCustomer returns card with token_qr; getCard returns token not found ----
let cardToken = 'tok_abc123';
let cardShouldExist = true;

window.fetch = async function(url) {
  const action = new URLSearchParams(url.split('?')[1]).get('action');
  const body = await parseBody(url, arguments);
  if (action === 'registerCustomer') {
    return {
      ok: true, status: 200, statusText: 'OK',
      text: async () => JSON.stringify({
        ok: true,
        data: { nama: 'Budi', total_stamp: 0, no_wa: '+62 8xx', token_qr: cardToken, device_id: 'dev1' }
      })
    };
  }
  if (action === 'getCard') {
    if (cardShouldExist) {
      return {
        ok: true, status: 200, statusText: 'OK',
        text: async () => JSON.stringify({
          ok: true,
          data: { nama: 'Budi', total_stamp: 1, token_qr: cardToken }
        })
      };
    } else {
      return {
        ok: true, status: 200, statusText: 'OK',
        text: async () => JSON.stringify({ ok: false, error: 'Token tidak ditemukan' })
      };
    }
  }
  if (action === 'config') {
    return {
      ok: true, status: 200, statusText: 'OK',
      text: async () => JSON.stringify({ ok: true, data: { hadih: [], target_stamp: '10' } })
    };
  }
  return { ok: false, status: 404, statusText: 'Not Found', text: async () => '{}' };
};

function parseBody(url, args) {
  // For POST with JSON body
  if (args && args[1] && args[1].body) {
    return JSON.parse(args[1].body);
  }
  return {};
}

window.Html5Qrcode = class {
  constructor() { }
  async start() { throw new Error('NotImplemented'); }
  async stop() { return true; }
  clear() { return true; }
};

window.QRCode = class {
  constructor(el, opts) { this.el = el; this.opts = opts; }
  remove() {}
};

window.getSetting = function(key) {
  if (window.APP_CONFIG && window.APP_CONFIG[key]) return window.APP_CONFIG[key];
  const defaults = { 'target_stamp': '10' };
  return defaults[key] || '';
};

window.formatWA = function(noWa) { return noWa || ''; };

window.id = function(el) { return window.document.getElementById(el); };
window.qs = function(s) { return window.document.querySelector(s); };
window.showToast = function(message, type) {
  const toast = window.id('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = 'toast ' + (type || 'success');
};

let results = [];
function check(name, cond) { results.push({ name, ok: !!cond }); }

try {
  window.eval(appJs);
} catch (e) {
  console.error('App.js eval error:', e.message);
  process.exit(1);
}

(async () => {
  // Set APP_CONFIG
  window.APP_CONFIG = { API_URL: 'https://script.google.com/macros/s/TEST/exec', target_stamp: '10' };

  // Seed localStorage as if card token was stored
  window.localStorage.setItem('card_token', cardToken);
  window.localStorage.setItem('card_data', JSON.stringify({ nama: 'Budi', total_stamp: 1 }));

  // Simulate DOMContentLoaded -> initApp
  // The app registers a DOMContentLoaded listener; we manually trigger initApp
  // Since runScripts outside-only, DOMContentLoaded may not fire. Call initApp directly.
  // initApp is a function declaration, accessible via window.initApp
  if (typeof window.initApp === 'function') {
    await window.initApp();
  }

  // Now submit the registration form to get a token
  const form = window.document.getElementById('wa-form');
  const noWa = window.document.getElementById('no-wa');
  const nama = window.document.getElementById('nama');
  if (noWa) noWa.value = '081234567890';
  if (nama) nama.value = 'Budi';
  if (form) {
    form.dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  }

  // Wait for form submission to complete (async api call)
  await new Promise(r => setTimeout(r, 150));

  // Now make the card "disappear" server side
  cardShouldExist = false;

  // Run a poll manually
  // currentCardToken should be set; call runPoll
  // runPoll uses api('getCard') which now returns token not found
  if (typeof window.runPoll === 'function') {
    await window.runPoll();
  }

  // Give the toast a tick to render
  await new Promise(r => setTimeout(r, 50));

  const toast = window.document.getElementById('toast');
  check('toast shows message', toast && toast.textContent.includes('Kartu tidak ditemukan, silakan daftar ulang'));

  const pageInput = window.document.getElementById('page-input');
  check('returns to page-input (active)', pageInput && pageInput.classList.contains('active'));

  check('card_token removed from localStorage', !window.localStorage.getItem('card_token'));
  check('card_data removed from localStorage', !window.localStorage.getItem('card_data'));

  console.log('HASIL UJI POLLING (jsdom):');
  results.forEach(r => console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name));
  const pass = results.filter(r => r.ok).length;
  const fail = results.length - pass;
  console.log('TOTAL: ' + results.length + ' | PASS: ' + pass + ' | FAIL: ' + fail);
  process.exit(fail === 0 ? 0 : 1);
})();