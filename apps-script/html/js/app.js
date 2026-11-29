/**
 * E Loyalty Card Frontend - Unified for Customer & Kasir
 * Handles: WA input, card display, QR generation, refresh, kasir login, scan, stamp, redeem, history, admin.
 */

document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

// Shared state
let currentPage = 'input';
let kasirSesi = null;
let kasirInfo = null;
let html5QrCode = null;
let qrCodeInstance = null;
let currentCardToken = null;

function initApp() {
  const isCustomerPage = !!document.getElementById('page-input');
  const isKasirPage = !!document.getElementById('page-kasir');

  if (isCustomerPage) {
    initCustomerPage();
  } else if (isKasirPage) {
    initKasirPage();
  }

  // Load public config
  loadPublicConfig().then(config => {
    window.APP_CONFIG = config;
    applyConfigToUI(config);
  });
}

function loadPublicConfig() {
  return fetch('/exec?action=config')
    .then(r => r.json())
    .then(data => data.ok ? data.data : {})
    .catch(() => ({}));
}

function applyConfigToUI(config) {
  const businessName = config.business_name || 'Toko Kami';
  document.querySelectorAll('.business-name').forEach(el => el.textContent = businessName);
  document.querySelectorAll('.business-tagline').forEach(el => el.textContent = config.pesan_selamat || 'Kumpulkan stamp, tukar hadiah');
}

// ==================== CUSTOMER PAGE ====================
function initCustomerPage() {
  const form = document.getElementById('wa-form');
  const noWaInput = document.getElementById('no-wa');
  const namaInput = document.getElementById('nama');
  const submitBtn = document.getElementById('submit-btn');
  const loadingIcon = submitBtn?.querySelector('.btn-loading');
  const submitText = submitBtn?.querySelector('.btn-text');
  const toast = document.getElementById('toast');
  const btnRefresh = document.getElementById('btn-refresh');
  const btnChangeWA = document.getElementById('btn-change-wa');
  const loyaltyCard = document.getElementById('loyalty-card');
  const stampCount = document.getElementById('stamp-count');
  const progressFill = document.getElementById('progress-fill');
  const progressText = document.getElementById('progress-text');
  const customerName = document.getElementById('customer-name');
  const customerWA = document.getElementById('customer-wa');
  const avatar = document.getElementById('avatar');
  const progressBar = document.getElementById('progress-bar');
  const progressMarkers = document.getElementById('progress-markers');
  const progressTextEl = document.getElementById('progress-text');
  const footerNote = document.getElementById('footer-note');

  form?.addEventListener('submit', handleFormSubmit);
  btnRefresh?.addEventListener('click', refreshCard);
  btnChangeWA?.addEventListener('click', showChangeWA);

  showPage('page-input');
}

function handleFormSubmit(e) {
  e.preventDefault();
  const noWa = document.getElementById('no-wa').value.trim();
  const nama = document.getElementById('nama').value.trim();
  const submitBtn = document.getElementById('submit-btn');
  const loadingIcon = submitBtn?.querySelector('.btn-loading');
  const submitText = submitBtn?.querySelector('.btn-text');
  const toast = document.getElementById('toast');

  if (!isValidWA(noWa)) {
    showToast('Nomor WhatsApp tidak valid', 'error');
    return;
  }

  const params = new URLSearchParams();
  params.append('no_wa', noWa);
  if (nama) params.append('nama', nama);

  submitBtn.disabled = true;
  loadingIcon.style.display = 'inline-block';
  submitText.textContent = 'Memproses...';

  fetch('/exec?action=register&' + params.toString())
    .then(r => r.json())
    .then(data => {
      if (data.ok) {
        updateCardDisplay(data.data);
        showPage('page-card');
      } else {
        showToast(data.error || 'Gagal', 'error');
      }
    })
    .catch(err => {
      console.error('Error:', err);
      showToast('Kesalahan jaringan', 'error');
    })
    .finally(() => {
      submitBtn.disabled = false;
      loadingIcon.style.display = 'none';
      submitText.textContent = 'Lihat Kartu Saya';
    });
}

function isValidWA(input) {
  return /^(\+?62|0)8\d{8,11}$/.test(input);
}

function updateCardDisplay(cardData) {
  if (!cardData) return;
  const target = parseInt(getSetting('target_stamp') || '10', 10);
  const totalStamp = cardData.total_stamp || 0;
  const progress = Math.min(target, totalStamp);

  document.getElementById('customer-name').textContent = cardData.nama || 'Pelanggan';
  document.getElementById('customer-wa').textContent = formatWA(cardData.no_wa);
  document.getElementById('stamp-count').textContent = totalStamp;
  document.getElementById('progress-fill').style.width = `${(progress / target) * 100}%`;
  document.getElementById('progress-text').textContent = `${progress} / ${target} stamp`;
  document.getElementById('progress-bar').setAttribute('aria-valuenow', progress);
  document.getElementById('footer-note').textContent = `Target: ${target} stamp | Saat ini: ${progress} stamp`;

  // Avatar
  const avatar = document.getElementById('avatar');
  const firstLetter = (cardData.nama || 'Pelanggan').charAt(0).toUpperCase();
  avatar.textContent = firstLetter;
  avatar.style.background = getColorForName(firstLetter);

  // QR Code
  if (cardData.token_qr) {
    currentCardToken = cardData.token_qr;
    const qrContainer = document.getElementById('qr-code');
    if (qrCodeInstance) {
      qrCodeInstance.remove();
    }
    qrCodeInstance = new QRCode(qrContainer, {
      text: cardData.token_qr,
      width: 180,
      height: 180,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.H
    });
  } else {
    currentCardToken = null;
  }
}

function formatWA(noWa) {
  if (!noWa) return '';
  const cleaned = noWa.replace(/\D/g, '');
  if (cleaned.startsWith('62')) {
    return '+62 ' + cleaned.substring(2, 4) + '-' + cleaned.substring(4, 8) + '-' + cleaned.substring(8);
  }
  return noWa;
}

function refreshCard() {
  if (!currentCardToken) return;
  fetch(`/exec?action=card&token=${currentCardToken}`)
    .then(r => r.json())
    .then(data => {
      if (data.ok) {
        updateCardDisplay(data.data);
        showToast('Status terbaru', 'success');
      } else {
        showToast(data.error || 'Gagal', 'error');
      }
    });
}

function showChangeWA() {
  const newWA = prompt('Masukkan nomor WhatsApp baru (format: 08xx-xxxx-xxxx)', '');
  if (newWA && isValidWA(newWA)) {
    showToast('Fitur ini belum diimplementasikan', 'error');
  } else if (newWA) {
    showToast('Format nomor tidak valid', 'error');
  }
}

// ==================== KASIR PAGE ====================
function initKasirPage() {
  const loginForm = document.getElementById('kasir-login-form');
  const btnLogout = document.getElementById('btn-logout');
  const btnStartScan = document.getElementById('btn-start-scan');
  const btnStopScan = document.getElementById('btn-stop-scan');
  const btnScan = document.getElementById('btn-scan');
  const btnRiwayat = document.getElementById('btn-riwayat');
  const btnRiwayatPelanggan = document.getElementById('btn-riwayat-pelanggan');
  const btnKoreksi = document.getElementById('btn-koreksi');

  loginForm?.addEventListener('submit', handleKasirLogin);
  btnLogout?.addEventListener('click', handleKasirLogout);
  btnStartScan?.addEventListener('click', startScanner);
  btnStopScan?.addEventListener('click', stopScanner);
  btnScan?.addEventListener('click', () => {
    showKasirSection('scan-section');
    startScanner();
  });
  btnRiwayat?.addEventListener('click', showRiwayatPelanggan);
  btnRiwayatPelanggan?.addEventListener('click', showRiwayatPelanggan);
  btnKoreksi?.addEventListener('click', showKoreksiModal);

  // Check for existing session
  const savedSesi = sessionStorage.getItem('kasir_sesi');
  if (savedSesi) {
    kasirSesi = savedSesi;
    kasirInfo = JSON.parse(sessionStorage.getItem('kasir_info') || '{}');
    showKasirMainUI();
  }
}

function handleKasirLogin(e) {
  e.preventDefault();
  const username = document.getElementById('kasir-username').value.trim();
  const pin = document.getElementById('kasir-pin').value;
  const btn = document.getElementById('btn-login');

  if (!username || !pin) {
    showToast('Username dan PIN wajib diisi', 'error');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Masuk...';

  fetch('/exec?action=kasirLogin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, pin }).toString()
  })
    .then(r => r.json())
    .then(data => {
      if (data.ok) {
        kasirSesi = data.data.sesi;
        kasirInfo = { id_kasir: data.data.id_kasir, nama: data.data.nama, role: data.data.role };
        sessionStorage.setItem('kasir_sesi', kasirSesi);
        sessionStorage.setItem('kasir_info', JSON.stringify(kasirInfo));
        showKasirMainUI();
      } else {
        showToast(data.error || 'Login gagal', 'error');
      }
    })
    .catch(err => {
      console.error(err);
      showToast('Kesalahan jaringan', 'error');
    })
    .finally(() => {
      btn.disabled = false;
      btn.textContent = 'Masuk';
    });
}

function handleKasirLogout() {
  if (kasirSesi) {
    fetch('/exec?action=kasirLogout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ sesi: kasirSesi }).toString()
    });
  }
  sessionStorage.removeItem('kasir_sesi');
  sessionStorage.removeItem('kasir_info');
  kasirSesi = null;
  kasirInfo = null;
  stopScanner();
  showKasirLoginUI();
}

function showKasirLoginUI() {
  document.querySelector('.login-section').style.display = 'block';
  document.querySelector('.scan-section').style.display = 'none';
  document.querySelector('.actions-section').style.display = 'none';
}

function showKasirMainUI() {
  document.querySelector('.login-section').style.display = 'none';
  document.querySelector('.scan-section').style.display = 'block';
  document.querySelector('.actions-section').style.display = 'block';
  
  const role = kasirInfo?.role;
  document.getElementById('btn-riwayat-pelanggan').style.display = role === 'admin' ? 'block' : 'none';
  document.getElementById('btn-koreksi').style.display = role === 'admin' ? 'block' : 'none';
}

function showKasirSection(sectionId) {
  document.querySelectorAll('.scan-section, .actions-section').forEach(s => s.style.display = 'none');
  document.getElementById(sectionId).style.display = 'block';
}

// ==================== SCANNER ====================
function startScanner() {
  const video = document.getElementById('scan-video');
  const btnStart = document.getElementById('btn-start-scan');
  const btnStop = document.getElementById('btn-stop-scan');

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(stream => {
        video.srcObject = stream;
        video.play();
        btnStart.style.display = 'none';
        btnStop.style.display = 'block';
        initHtml5Qrcode();
      })
      .catch(err => {
        console.error('Camera error:', err);
        showToast('Tidak dapat akses kamera', 'error');
      });
  } else {
    showToast('Browser tidak mendukung kamera', 'error');
  }
}

function stopScanner() {
  const video = document.getElementById('scan-video');
  const btnStart = document.getElementById('btn-start-scan');
  const btnStop = document.getElementById('btn-stop-scan');

  if (video.srcObject) {
    video.srcObject.getTracks().forEach(track => track.stop());
    video.srcObject = null;
  }
  if (html5QrCode) {
    html5QrCode.stop().catch(() => {});
    html5QrCode = null;
  }
  btnStart.style.display = 'block';
  btnStop.style.display = 'none';
}

function initHtml5Qrcode() {
  // Using a simple approach: capture video frames and decode with a library
  // For simplicity, we'll use a custom implementation or QRCode.js's decoder
  // In production, use @zxing/browser or html5-qrcode
  // Here we'll just show a placeholder - the actual scan would need a QR decoder
  showToast('Pindai QR di layar video. Fitur scan real-time butuh library tambahan.', 'success');
}

// ==================== ACTIONS ====================
function showRiwayatPelanggan() {
  if (!kasirSesi) return;
  const wa = prompt('Masukkan nomor WA pelanggan (08xx atau 628xx):', '');
  if (!wa) return;
  
  fetch(`/exec?action=kasirCustomers&q=${encodeURIComponent(wa)}&sesi=${kasirSesi}`)
    .then(r => r.json())
    .then(data => {
      if (data.ok && data.data.length > 0) {
        const pelanggan = data.data[0];
        showHistoryModal(pelanggan);
      } else if (data.ok) {
        showToast('Pelanggan tidak ditemukan', 'error');
      } else {
        showToast(data.error || 'Gagal', 'error');
      }
    });
}

function showHistoryModal(pelanggan) {
  fetch(`/exec?action=history&id_pelanggan=${pelanggan.id_pelanggan}&sesi=${kasirSesi}`)
    .then(r => r.json())
    .then(data => {
      if (data.ok) {
        const history = data.data;
        let html = `<h3>Riwayat: ${pelanggan.nama} (${formatWA(pelanggan.no_wa)})</h3><ul>`;
        if (history.length === 0) {
          html += '<li>Belum ada riwayat</li>';
        } else {
          history.forEach(h => {
            const sign = h.jumlah > 0 ? '+' : '';
            html += `<li>${h.created_at.slice(0,10)} ${sign}${h.jumlah} [${h.tipe}] ${h.keterangan || ''}</li>`;
          });
        }
        html += '</ul>';
        alert(html); // Simple modal via alert for now
      }
    });
}

function showKoreksiModal() {
  if (!kasirSesi || kasirInfo.role !== 'admin') return;
  const wa = prompt('Masukkan nomor WA pelanggan:', '');
  if (!wa) return;
  
  fetch(`/exec?action=kasirCustomers&q=${encodeURIComponent(wa)}&sesi=${kasirSesi}`)
    .then(r => r.json())
    .then(data => {
      if (data.ok && data.data.length > 0) {
        const pelanggan = data.data[0];
        const delta = prompt(`Koreksi stamp untuk ${pelanggan.nama} (sekarang: ${pelanggan.stamp_tersedia}).\nMasukkan angka (+/-), misal +5 atau -3:`, '');
        if (!delta) return;
        const alasan = prompt('Alasan koreksi:', '');
        if (!alasan) return;
        
        const d = parseInt(delta, 10);
        if (isNaN(d) || d === 0) return;
        
        fetch('/exec?action=kasirAdjust', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            id_pelanggan: pelanggan.id_pelanggan,
            delta: d,
            alasan,
            sesi: kasirSesi
          }).toString()
        })
          .then(r => r.json())
          .then(res => {
            if (res.ok) {
              showToast(`Koreksi berhasil: ${delta > 0 ? '+' : ''}${delta} stamp`, 'success');
            } else {
              showToast(res.error || 'Gagal', 'error');
            }
          });
      } else if (data.ok) {
        showToast('Pelanggan tidak ditemukan', 'error');
      }
    });
}

// ==================== SHARED HELPERS ====================
function showPage(pageId) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(pageId)?.classList.add('active');
  currentPage = pageId.replace('page-', '');
}

function getSetting(key) {
  return window.APP_CONFIG?.[key] || '';
}

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.className = `toast ${type}`;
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

function getColorForName(name) {
  const first = name.charAt(0).toLowerCase();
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