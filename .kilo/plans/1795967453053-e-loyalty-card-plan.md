# Rencana Implementasi E Loyalty Card (Revisi)

## 1. Tujuan dan Asumsi

**Tujuan:** Membangun kartu stamp digital untuk UMKM tanpa install aplikasi, tanpa akun pelanggan, dan tanpa server berbayar. Pelanggan cukup memasukkan nomor WhatsApp. Backend memakai Google Apps Script (sebagai API JSON via ContentService), database Google Sheets, frontend HTML/CSS/JS murni yang dihosting Netlify dengan pendekatan mobile-first.

**Asumsi yang dipakai dalam rencana ini:**

1. Satu deployment melayani satu outlet usaha. Jika nanti butuh multi-outlet, struktur sudah menyiapkan kolom `id_cabang` namun fitur multi-cabang tetap di luar v1.
2. Tidak ada OTP/SMS karena membutuhkan biaya. Keamanan bertumpu pada kepemilikan nomor WA, sesi kasir, dan pencatatan log.
3. Frontend di-hosting Netlify, berkomunikasi dengan Apps Script melalui ContentService (JSON API). Request POST pakai `Content-Type: text/plain` untuk menghindari OPTIONS preflight CORS. Kamera HP tidak bisa diakses dari dalam iframe Apps Script, sehingga QR scanning dilakukan langsung di browser pelanggan/kasir.
4. Token QR bersifat statis per pelanggan untuk v1. Rotasi token dapat ditambahkan kemudian jika ada laporan penyalahgunaan.
5. Autentikasi kasir memakai username + PIN, dengan sesi sementara di CacheService Apps Script.
6. Nomor WA disimpan sebagai kolom tipe `text` di Google Sheets (format `628xxxxxxxxxx`).
7. Sesi pengguna disimpan di localStorage frontend untuk memperbaiki pengalaman.

## 2. Arsitektur Singkat

- **Frontend pelanggan:** di-hosting Netlify (halaman `index.html`), mobile-first, berkomunikasi ke API Apps Script via fetch.
- **Frontend kasir:** di-hosting Netlify (halaman `kasir.html`), mobile-first, berkomunikasi ke API Apps Script via fetch.
- **Frontend admin:** di-hosting Netlify (halaman `admin.html`) untuk panel kontrol.
- **Backend:** Google Apps Script Web App dengan `doGet`/`doPost`, semua aksi dialihkan lewat parameter `action`. Response format JSON.
- **Database:** Google Sheets dengan tujuh sheet: `Pelanggan`, `Stamp`, `Hadiah`, `Kasir`, `Pengaturan`, `Log`, `Menu`.
- **Keamanan:** `LockService` untuk mencegah stamp ganda, `CacheService` untuk batas percobaan PIN, validasi di frontend.

## 3. Struktur Folder

```text
/
├── apps-script/
│   ├── Code.js                 # entry point doGet/doPost dan routing action
│   ├── Auth.js                 # login kasir, sesi, hashing PIN
│   ├── Customers.js            # registrasi, kartu, token QR
│   ├── Stamps.js               # tambah stamp, redeem, koreksi, undo
│   ├── Sheets.js               # helper baca/tulis sheet
│   ├── Log.js                  # pencatat aktivitas
│   ├── appsscript.json         # manifest Apps Script (timeZone Asia/Jakarta)
│   └── config.example.js       # contoh konfigurasi URL API
├── web/
│   ├── index.html              # halaman pelanggan (mobile-first)
│   ├── kasir.html              # halaman kasir
│   ├── admin.html              # halaman admin panel
│   ├── css/
│   ├── js/
│   │   ├── config.js           # berisi URL_API
│   │   ├── main.js
│   │   └── stamps.js
│   └── assets/
├── docs/
│   └── PLAN.md
├── .gitignore
└── README.md
```

## 4. Skema Sheet

### 4.1 `Pelanggan`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_pelanggan` | string | ID unik, misal `P` + timestamp + random |
| `no_wa` | string (text) | Nomor WA disimpan sebagai teks, format `628...`, unik |
| `nama` | string | Opsional, diisi pelanggan |
| `token_qr` | string | Token acak 32 karakter untuk QR |
| `stamp_tersedia` | number | Stamp yang bisa ditukar |
| `total_stamp` | number | Total stamp yang pernah diperoleh |
| `total_hadiah` | number | Total hadiah yang pernah ditukar |
| `status` | string | `aktif` / `nonaktif` |
| `created_at` | string | ISO timestamp |
| `updated_at` | string | ISO timestamp |
| `terakhir_datang` | string | ISO timestamp, terakhir kali kartu diakses |

### 4.2 `Stamp`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_stamp` | string | ID unik |
| `id_pelanggan` | string | Relasi ke `Pelanggan` |
| `id_kasir` | string | Kasir yang melakukan aksi |
| `id_menu` | string | Referensi menu default yang digunakan |
| `jumlah` | number | Jumlah stamp (positif untuk tambah, negatif untuk redeem/koreksi) |
| `tipe` | string | `tambah`, `redeem`, `koreksi` |
| `id_hadiah` | string | Opsional, saat redeem |
| `keterangan` | string | Catatan atau alasan koreksi |
| `created_at` | string | ISO timestamp |

### 4.3 `Hadiah`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_hadiah` | string | ID unik |
| `nama` | string | Nama hadiah |
| `deskripsi` | string | Detail hadiah |
| `biaya_stamp` | number | Stamp yang diperlukan |
| `stok` | number | Stok tersedia, `-1` untuk tak terbatas |
| `status` | string | `aktif` / `nonaktif` |
| `created_at` | string | ISO timestamp |

### 4.4 `Kasir`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_kasir` | string | ID unik |
| `nama` | string | Nama kasir |
| `username` | string | Username login,unik |
| `password_hash` | string | Hash SHA-256 + salt |
| `role` | string | `kasir` atau `admin` |
| `status` | string | `aktif` / `nonaktif` |
| `id_cabang` | string | ID cabang/outlet, opsional |
| `created_at` | string | ISO timestamp |

### 4.5 `Pengaturan`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `key` | string | Kunci pengaturan, unik |
| `value` | string | Nilai pengaturan |
| `description` | string | Penjelasan |

Contoh key: `business_name`, `stamp_per_transaksi`, `target_stamp`, `pesan_selamat`, `versi`, `cooldown_menit`, `undo_menit`, `max_pin_salah`, `durasi_kunci_menit`, `tema_warna`, `logo_url`, `ikon_stamp`, `template`.

### 4.6 `Log`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_log` | string | ID unik |
| `timestamp` | string | ISO timestamp |
| `tipe` | string | `login`, `register`, `stamp`, `redeem`, `error`, `koreksi`, `undo`, `kunci` |
| `id_aktor` | string | ID pelanggan atau kasir |
| `aksi` | string | Ringkasan aksi |
| `detail` | string | Detail tambahan, misal nomor WA atau alasan |
| `user_agent` | string | Opsional, dari request |

### 4.7 `Menu`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_menu` | string | ID unik |
| `nama` | string | Nama menu (misal: "Stamp Biasa", "Stamp Express") |
| `is_default` | boolean | Menu default untuk stamping otomatis |
| `status` | string | `aktif` / `dibatalkan` |

## 5. Daftar Endpoint API

Semua endpoint berada pada Google Apps Script Web App dengan `ContentService`. Pemanggilan dari frontend melalui `fetch` dengan method GET/POST.

| Aksi | Metode | Parameter | Autentikasi | Fungsi |
|---|---|---|---|---|
| `config` | GET | - | Publik | Mengambil pengaturan publik: nama usaha, target stamp, daftar hadiah aktif, dan konfigurasi UI (tema, logo, template). |
| `register` | POST | `no_wa`, `nama` | Publik | Mencari atau membuat pelanggan, mengembalikan kartu dan token QR. |
| `card` | GET | `token` | Publik | Mengambil data kartu terbaru untuk refresh tampilan (digunakan oleh polling). |
| `kasirLogin` | POST | `username`, `pin` | Publik | Login kasir, mengembalikan token sesi sementara (disimpan di CacheService). |
| `stamp` | POST | `token`, `sesi` | Kasir | Menambah stamp ke pelanggan berdasarkan token QR. Memeriksa cooldown dan menu default. |
| `stampByWa` | POST | `no_wa`, `sesi` | Kasir | Cadangan: menambah stamp dengan mengetik nomor WA langsung (ketika QR gagal dipindai). |
| `undo` | POST | `id_log` atau `id_stamp` | Kasir | Membatalkan stamp terakhir (mengembalikan stamp dan stok hadiah jika terpaksa). |
| `redeem` | POST | `token`, `id_hadiah`, `sesi` | Kasir | Menukar stamp dengan hadiah, mengurangi stok dan stamp (jumlah negatif dicatat). |
| `kasirCustomers` | GET | `q`, `sesi` | Kasir | Mencari pelanggan berdasarkan nomor WA atau nama. |
| `history` | GET | `id_pelanggan`, `sesi` | Kasir | Mengambil riwayat stamp/redeem pelanggan. |
| `kasirAdjust` | POST | `id_pelanggan`, `delta`, `alasan`, `sesi` | Admin | Koreksi manual jumlah stamp. |
| `kasirLogout` | POST | `sesi` | Kasir | Menghapus sesi kasir. |
| `dashboard` | GET | `sesi` | Admin | Mengembalikan ringkasan data: total pelanggan, total stamp, hadiah populer, dll. |
| `perluisap` | POST | `no_wa` | Publik | Tandai pelanggan sebagai "harus disapa" (welcome message). |

**Format respons:** JSON dengan `ok` (boolean), `data` (objek), dan `error` (string jika gagal).

## 6. Alur Pengguna

### Pelanggan
1. Membuka URL publik (Netlify).
2. Memasukkan nomor WA dan nama opsional.
3. Backend mencari pelanggan berdasarkan nomor WA; jika belum ada, dibuatkan ID dan token QR.
4. Frontend menampilkan kartu digital dengan QR yang berisi token.
5. Setiap 3-5 detik, frontend melakukan polling ke endpoint `card?token=` untuk mengambil status stamp terbaru. Jika stamp bertambah, animasi tampil otomatis.
6. Token disimpan di localStorage agar tidak hilang saat refresh.

### Kasir
1. Membuka URL kasir (Netlify) dan login dengan username + PIN.
2. Di halaman kasir, ada area scan QR.
3. Pelanggan menampilkan QR kartu di layar HP-nya.
4. Kasir mengarahkan kamera HP ke QR pelanggan.
5. Saat QR terbaca, frontend secara otomatis mengirim token ke endpoint `stamp` beserta sesi kasir — **tanpa perlu menekan tombol tambahan** jika masih dalam range menu default dan tidak dalam cooldown.
6. Backend memvalidasi token dan sesi, menambah stamp, mencatat log, lalu mengembalikan data kartu terbaru.
7. Jika stamp mencapai target, kasir dapat menukar hadiah lewat endpoint `redeem`.

### Admin
1. Login dengan username + PIN admin.
2. Akses dashboard untuk melihat ringkasan data.
3. Koreksi stamp, penyesuaian stok, dan pengaturan melalui endpoint `kasirAdjust` dan `dashboard`.

## 7. Keamanan dan Validasi

- Normalisasi nomor WA sebelum disimpan (format `628xxxxxxxxxx`, disimpan sebagai text).
- Token QR dibuat acak dan tidak mengandung nomor WA secara langsung.
- Sesi kasir berumur pendek, disimpan di CacheService Apps Script.
- `LockService` dipakai saat menambah stamp agar tidak ada race condition.
- Batas percobaan PIN: maksimal `max_pin_salah` (default 3) gagal login, akun dikunci selama `durasi_kunci_menit` (default 15 menit). Setelah terblokir, harus melalui reset manual atau menunggu waktu cooldown.
- Setiap kali nomor WA yang sama dibuka dari perangkat baru, dicatat di `Log` dengan tipe `kunci` atau `error` dan notifikasi ke admin.
- Input divalidasi: nomor WA, username, PIN, token, dan ID hadiah.
- Redeem hanya berhasil jika stamp mencukupi dan stok hadiah tersedia.
- Waktu di apps script di-set `Asia/Jakarta` di `appsscript.json`.

## 8. Urutan Tahap Pengerjaan

1. **Fondasi repositori dan dokumentasi**
   - Pastikan `.gitignore`, `README.md`, dan struktur folder sesuai.
   - Isi `docs/PLAN.md` dengan dokumen ini.
   - Commit: `init project`.

2. **Setup Google Sheets dan Apps Script**
   - Buat spreadsheet dengan tujuh sheet: `Pelanggan`, `Stamp`, `Hadiah`, `Kasir`, `Pengaturan`, `Log`, `Menu`.
   - Isi sheet `Pengaturan` awal: `cooldown_menit`, `undo_menit` (5), `max_pin_salah`, `durasi_kunci_menit`, `tema_warna`, `logo_url`, `ikon_stamp`, `template`.
   - Buat project Apps Script baru, isi `appsscript.json` dengan `timeZone: "Asia/Jakarta"`.
   - Commit: `setup sheets and apps script foundation`.

3. **Backend API inti**
   - Implementasikan helper sheet, logging, hashing PIN, manajemen sesi via CacheService.
   - Implementasikan routing `doGet`/`doPost` dengan `ContentService`.
   - Commit: `add backend core and auth`.

4. **Alur pelanggan: registrasi dan card**
   - Endpoint `register` dan `card`.
   - Pembuatan token QR.
   - Commit: `add customer registration and card API`.

5. **Frontend pelanggan**
   - Halaman `index.html` mobile-first untuk input WA dan kartu digital.
   - Fitur polling status kartu tiap 3-5 detik via `card?token=`.
   - Simpan token di localStorage.
   - Render QR dari token.
   - Commit: `add customer card frontend`.

6. **Alur kasir: login dan stamp otomatis**
   - Halaman `kasir.html` mobile-first dengan form login.
   - Endpoint `kasirLogin` dan manajemen sesi.
   - Endpoint `stamp` memeriksa cooldown dan menu default, tanpa tombol tambahan di frontend.
   - Commit: `add kasir login and stamp flow`.

7. **Hadiah dan penukaran**
   - Endpoint `redeem`, pengurangan stok, dan pencatatan dengan jumlah negatif.
   - Tampilan daftar hadiah dan tombol tukar.
   - Commit: `add reward redemption`.

8. **Panel admin ringan**
   - Halaman `admin.html` untuk dashboard dan pengaturan.
   - Endpoint `dashboard`, `kasirAdjust`, dan pengaturan dasar.
   - Commit: `add admin panel and dashboard`.

9. **Fitur tambahan: undo, stampByWa, perluDisapa**
   - Endpoint `undo` untuk membatalkan stamp terakhir.
   - Endpoint `stampByWa` sebagai cadangan ketik nomor WA.
   - Endpoint `perluisap` untuk menandai pelanggan.
   - Commit: `add undo, stampByWa, and perluDisapa`.

10. **Desain kartu dan template UI**
    - Desain 8 template kartu visual berbeda.
    - Integrasi konfigurasi `tema_warna`, `logo_url`, `ikon_stamp` dari sheet `Pengaturan`.
    - Commit: `add card designs and 8 templates`.

11. **Pengujian**
    - Uji registrasi, stamp, redeem, login kasir, undo, dan koreksi.
    - Uji kasus duplikat, token tidak valid, dua kasir bersamaan, melebihi cooldown, dan melebihi percobaan PIN.
    - Commit: `add tests and fix issues`.

12. **Deployment dan dokumentasi akhir**
    - Deploy Apps Script sebagai Web App (Akses terbuka atau terlimit).
    - Salin frontend dari `web/` ke hosting Netlify.
    - Dokumentasikan URL, cara login, cara reset data (uncapkan PIN salah), dan panduan pemasangan untuk non-programmer.
    - Commit: `deploy and document e-loyalty-card`.

## 9. Rencana Validasi

- Registrasi nomor WA baru menghasilkan satu baris `Pelanggan` dan token QR.
- Registrasi nomor WA yang sama tidak membuat duplikat.
- Stamp menambah `stamp_tersedia` dan `total_stamp` tepat satu (dijalankan hanya jika tidak dalam cooldown).
- Stamp dengan token tidak valid ditolak dan dicatat di `Log`.
- Redeem hanya berhasil jika stamp mencukupi dan stok hadiah tersedia.
- Login kasir dengan PIN salah tertahap `max_pin_salah`, akun dikunci `durasi_kunci_menit`.
- Dua permintaan stamp bersamaan tidak menghasilkan stamp ganda (dengan `LockService`).
- Polling tiap 3-5 detik mengembalikan status kartu yang update.
- Endpoint `undo` berhasil mengembalikan stamp terakhir.
- Setiap pembukaan nomor WA dari perangkat baru dicatat di `Log`.
- Waktu aplikasi menggunakan `Asia/Jakarta`.

## 10. Risiko dan Batasan

- Kuota Apps Script dan Google Sheets gratis dapat membatasi jumlah pengguna.
- Kamera HP tidak bisa diakses dari dalam iframe Apps Script, alasan utama pemindai QR dilakukan di browser pelanggan/kasir sendiri.
- Tanpa OTP, nomor WA bisa disalahgunakan; mitigasi lewat log dan koreksi admin.
- QR statis berisiko jika tersebar; opsi rotasi token disiapkan untuk versi berikutnya.
- Google Sheets bukan database relasional; perlu hati-hati saat update bersamaan.
- CORS dihindari dengan menggunakan `Content-Type: text/plain` pada request POST di frontend.
- Batas percobaan PIN dan cooldown hanya efektif jika klien/frontend dapat menyimpan sesi yang baik.

## 11. Di Luar Cakupan v1

- Multi-outlet (meski skema sudah menyiapkan `id_cabang), namun fitur tidak aktif sampai v2).
- OTP verifikasi WhatsApp.
- Aplikasi mobile native.
- Pembayaran dan integrasi gateway.
- Rotasi token QR otomatis.
- Dashboard analitik lanjutan dengan grafik waktu-berlalu.
- Integrasi WhatsApp Business API untuk notifikasi otomatis.