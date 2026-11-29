# E Loyalty Card

E Loyalty Card adalah aplikasi loyalitas berbasis digital untuk memudahkan pelanggan menabung dan menampilkan status poin mereka.

## Arsitektur

Aplikasi terdiri dari:

- **Frontend pelanggan** (`web/index.html`): halaman mobile-first untuk input nomor WhatsApp dan kartu stamp digital dengan QR.
- **Frontend kasir** (`web/kasir.html`): halaman login, pemindai QR kamera, tombol stamp, dan penukaran hadiah.
- **Backend** (`apps-script/`): satu Google Apps Script Web App dengan `doGet`/`doPost` dan routing berdasarkan parameter `action`.
- **Database**: Google Sheets dengan enam sheet: `Pelanggan`, `Stamp`, `Hadiah`, `Kasir`, `Pengaturan`, `Log`.

Pelanggan cukup memasukkan nomor WhatsApp tanpa install aplikasi atau membuat akun. QR berisi token acak yang dipindai kasir untuk menambah stamp.

## Struktur Folder

```
/apps-script/    Backend Google Apps Script (Code.js, Auth.js, Customers.js, Stamps.js, Sheets.js, Log.js, appsscript.json, html/)
/web/            Sumber frontend (index.html, kasir.html, css/, js/, assets/)
/docs/           Dokumentasi (PLAN.md)
```

## Memulai

Lihat `docs/PLAN.md` untuk rencana implementasi lengkap, skema sheet, daftar endpoint API, dan panduan deployment Apps Script sebagai Web App.

## Catatan Keamanan

- Token QR acak 32 karakter, tidak mengandung nomor WhatsApp secara langsung.
- Sesi kasir disimpan di CacheService Apps Script dan berumur pendek.
- `LockService` mencegah stamp ganda saat beberapa kasir memindai bersamaan.
- Semua aksi penting dicatat di sheet `Log`.

## Lisensi

Proyek internal UMKM. Sesuaikan dengan kebutuhan outlet masing-masing.