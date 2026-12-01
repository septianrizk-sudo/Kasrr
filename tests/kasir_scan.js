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

window.APP_CONFIG = { API_URL: 'https://script.google.com/macros/s/TEST/exec' };
window.fetch = async function () {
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

(async () => {
  const attach = window.attachScanListeners;
  check('attachScanListeners is function', typeof attach === 'function');
  attach();

  const btn = document.getElementById('btn-start-scan');
  check("getElementById('btn-start-scan') is not null", btn !== null);
  const btnStop = document.getElementById('btn-stop-scan');
  check("getElementById('btn-stop-scan') is not null", btnStop !== null);

  if (btn) {
    btn.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
  }
  await new Promise(r => setTimeout(r, 100));

  const logged = consoleLog.some(c => c.includes('klik scan:') && c.includes('btn-start-scan'));
  check('click handler logged klik scan', logged);

  const toast = document.getElementById('toast');
  const toastMsg = toast ? toast.textContent.includes('Memeriksa kamera') : false;
  check('toast "Memeriksa kamera..." shown', toastMsg);

  console.log('HASIL UJI SCAN (jsdom):');
  results.forEach(r => console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name));
  console.log('TOTAL: ' + results.length + ' | PASS: ' + results.filter(r => r.ok).length + ' | FAIL: ' + (results.length - results.filter(r => r.ok).length));
  process.exit(results.every(r => r.ok) ? 0 : 1);
})();
