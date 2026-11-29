# Rencana Implementasi E Loyalty Card

## 1. Tujuan dan Asumsi

**Tujuan:** Membangun kartu stamp digital untuk UMKM tanpa install aplikasi, tanpa akun pelanggan, dan tanpa server berbayar. Pelanggan cukup memasukkan nomor WhatsApp. Backend memakai Google Apps Script, database Google Sheets, frontend HTML/CSS/JS murni dengan pendekatan mobile-first.

**Asumsi yang dipakai dalam rencana ini:**

1. Satu deployment melayani satu outlet usaha. Jika nanti butuh multi-outlet, tambahkan sheet `Outlet` dan relasi `id_outlet`.
2. Tidak ada OTP/SMS karena membutuhkan biaya. Keamanan bertumpu pada kepemilikan nomor WA, sesi kasir, dan pencatatan log.
3. Frontend disajikan melalui Apps Script HtmlService agar tidak ada masalah CORS. Folder `web/` menyimpan sumber frontend; saat deploy, file disalin/tempel ke template HTML di `apps-script/`.
4. Token QR bersifat statis per pelanggan untuk v1. Rotasi token dapat ditambahkan kemudian jika ada laporan penyalahgunaan.
5. Autentikasi kasir memakai username + PIN, dengan sesi sementara di CacheService Apps Script.
6. Nomor WA dinormalisasi ke format internasional `628xxxxxxxxxx`.

## 2. Arsitektur Singkat

- **Frontend pelanggan:** halaman publik untuk input nomor WA, menampilkan kartu digital dan QR.
- **Frontend kasir:** halaman login, pemindai QR, tombol stamp, riwayat, dan penukaran hadiah.
- **Backend:** satu Apps Script Web App dengan `doGet` dan `doPost`. Semua aksi dialihkan lewat parameter `action`.
- **Database:** Google Sheets dengan enam sheet: `Pelanggan`, `Stamp`, `Hadiah`, `Kasir`, `Pengaturan`, `Log`.
- **Keamanan:** `LockService` untuk mencegah stamp ganda saat dua kasir memindai pelanggan yang sama bersamaan.

## 3. Struktur Folder

```
/apps-script/
│   ├── Code.js                 # entry point doGet/doPost dan routing action
│   ├── Auth.js                 # login kasir, sesi, hashing PIN
│   ├── Customers.js            # registrasi, kartu, token QR
│   ├── Stamps.js               # tambah stamp, redeem, koreksi
│   ├── Sheets.js               # helper baca/tulis sheet
│   ├── Log.js                  # pencatat aktivitas
│   ├── appsscript.json         # manifest Apps Script
│   └── html/                   # template HTML hasil dari web/
├── web/
│   ├── index.html              # halaman pelanggan
│   ├── kasir.html              # halaman kasir
│   ├── css/
│   ├── js/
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
| `no_wa` | string | Nomor WA ternormalisasi `628...`, unik |
| `nama` | string | Opsional, diisi pelanggan |
| `token_qr` | string | Token acak 32 karakter untuk QR |
| `stamp_tersedia` | number | Stamp yang bisa ditukar |
| `total_stamp` | number | Total stamp yang pernah diperoleh |
| `total_hadiah` | number | Total hadiah yang pernah ditukar |
| `status` | string | `aktif` / `nonaktif` |
| `created_at` | string | ISO timestamp |
| `updated_at` | string | ISO timestamp |

### 4.2 `Stamp`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_stamp` | string | ID unik |
| `id_pelanggan` | string | Relasi ke `Pelanggan` |
| `id_kasir` | string | Kasir yang melakukan aksi |
| `jumlah` | number | Jumlah stamp (positif untuk tambah) |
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
| `username` | string | Username login, unik |
| `password_hash` | string | Hash SHA-256 + salt |
| `role` | string | `kasir` atau `admin` |
| `status` | string | `aktif` / `nonaktif` |
| `created_at` | string | ISO timestamp |

### 4.5 `Pengaturan`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `key` | string | Kunci pengaturan, unik |
| `value` | string | Nilai pengaturan |
| `description` | string | Penjelasan |

Contoh key: `business_name`, `stamp_per_transaksi`, `target_stamp`, `pesan_selamat`, `versi`.

### 4.6 `Log`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id_log` | string | ID unik |
| `timestamp` | string | ISO timestamp |
| `tipe` | string | `login`, `register`, `stamp`, `redeem`, `error`, `koreksi` |
| `id_aktor` | string | ID pelanggan atau kasir |
| `aksi` | string | Ringkasan aksi |
| `detail` | string | Detail tambahan, misal nomor WA atau alasan |
| `user_agent` | string | Opsional, dari request |

## 5. Daftar Endpoint API

Semua endpoint berada pada satu Apps Script Web App. Pemanggilan memakai `action` pada query string atau body.

| Aksi | Metode | Parameter | Autentikasi | Fungsi |
|---|---|---|---|---|
| `config` | GET | - | Publik | Mengambil pengaturan publik: nama usaha, target stamp, daftar hadiah aktif. |
| `register` | POST | `no_wa`, `nama` | Publik | Mencari atau membuat pelanggan, mengembalikan kartu dan token QR. |
| `card` | GET | `token` | Publik | Mengambil data kartu terbaru untuk refresh tampilan. |
| `kasirLogin` | POST | `username`, `pin` | Publik | Login kasir, mengembalikan token sesi sementara. |
| `stamp` | POST | `token`, `sesi` | Kasir | Menambah stamp ke pelanggan berdasarkan token QR. |
| `redeem` | POST | `token`, `id_hadiah`, `sesi` | Kasir | Menukar stamp dengan hadiah, mengurangi stok dan stamp. |
| `kasirCustomers` | GET | `q`, `sesi` | Kasir | Mencari pelanggan berdasarkan nomor WA atau nama. |
| `history` | GET | `id_pelanggan`, `sesi` | Kasir | Mengambil riwayat stamp/redeem pelanggan. |
| `kasirAdjust` | POST | `id_pelanggan`, `delta`, `alasan`, `sesi` | Admin | Koreksi manual jumlah stamp. |
| `kasirLogout` | POST | `sesi` | Kasir | Menghapus sesi kasir. |

**Format respons:** JSON dengan `ok` (boolean), `data` (objek), dan `error` (string jika gagal).

## 6. Alur Pengguna

### Pelanggan
1. Membuka URL publik.
2. Memasukkan nomor WA dan nama opsional.
3. Backend mencari pelanggan berdasarkan nomor WA; jika belum ada, dibuatkan ID dan token QR.
4. Frontend menampilkan kartu digital dengan QR yang berisi token.
5. Halaman bisa di-refresh untuk mengambil status stamp terbaru.

### Kasir
1. Membuka URL kasir dan login dengan username + PIN.
2. Menekan tombol scan, kamera HP membaca QR pelanggan.
3. Frontend mengirim token QR dan sesi kasir ke endpoint `stamp`.
4. Backend memvalidasi token dan sesi, menambah stamp, mencatat log, lalu mengembalikan data kartu terbaru.
5. Frontend menampilkan animasi stamp bertambah.
6. Jika stamp mencapai target, kasir dapat menukar hadiah lewat endpoint `redeem`.

## 7. Keamanan dan Validasi

- Normalisasi nomor WA sebelum disimpan.
- Token QR dibuat acak dan tidak mengandungi nomor WA secara langsung.
- Sesi kasir berumur pendek, disimpan di CacheService Apps Script.
- `LockService` dipakai saat menambah stamp agar tidak ada race condition.
- Semua aksi penting dicatat di sheet `Log`.
- Input divalidasi: nomor WA, username, PIN, token, dan ID hadiah.
- Tidak ada OTP di v1; risiko penyalahgunaan nomor WA diterima sebagai trade-off biaya.

## 8. Urutan Tahap Pengerjaan

1. **Fondasi repositori dan dokumentasi**
   - Pastikan `.gitignore`, `README.md`, dan struktur folder sesuai.
   - Isi `docs/PLAN.md` dengan dokumen ini.
   - Commit: `init project`.

2. **Setup Apps Script dan Google Sheets**
   - Buat project Apps Script baru.
   - Buat spreadsheet dan enam sheet sesuai skema.
   - Isi `Pengaturan` awal dan akun kasir admin pertama.
   - Commit: `setup apps script and sheets schema`.

3. **Backend inti**
   - Implementasikan helper sheet, logging, hashing PIN, dan manajemen sesi.
   - Implementasikan routing `doGet`/`doPost`.
   - Commit: `add backend core and auth`.

4. **Alur pelanggan**
   - Endpoint `register` dan `card`.
   - Pembuatan token QR.
   - Commit: `add customer registration and card API`.

5. **Frontend pelanggan**
   - Halaman mobile-first untuk input WA dan kartu digital.
   - Render QR dari token.
   - Commit: `add customer card frontend`.

6. **Alur kasir**
   - Login kasir dan halaman kasir.
   - Pemindai QR memakai kamera HP.
   - Endpoint `stamp` dengan `LockService`.
   - Commit: `add kasir login and stamp flow`.

7. **Hadiah dan penukaran**
   - Endpoint `redeem`, pengurangan stok, dan pencatatan.
   - Tampilan daftar hadiah dan tombol tukar.
   - Commit: `add reward redemption`.

8. **Panel admin ringan**
   - Koreksi stamp, riwayat pelanggan, dan pengaturan dasar.
   - Commit: `add admin adjustments and history`.

9. **Pengujian**
   - Uji registrasi, stamp, redeem, login kasir, dan koreksi.
   - Uji kasus duplikat, token tidak valid, dan dua kasir bersamaan.
   - Commit: `add tests and fix issues`.

10. **Deployment dan dokumentasi akhir**
    - Deploy Apps Script sebagai Web App.
    - Salin frontend dari `web/` ke template `apps-script/html/`.
    - Dokumentasikan URL, cara login, dan cara reset data.
    - Commit: `deploy and document e-loyalty-card`.

## 9. Rencana Validasi

- Registrasi nomor WA baru menghasilkan satu baris `Pelanggan` dan token QR.
- Registrasi nomor WA yang sama tidak membuat duplikat.
- Stamp menambah `stamp_tersedia` dan `total_stamp` tepat satu.
- Stamp dengan token tidak valid ditolak dan dicatat di `Log`.
- Redeem hanya berhasil jika stamp mencukupi dan stok hadiah tersedia.
- Login kasir dengan PIN salah ditolak.
- Dua permintaan stamp bersamaan tidak menghasilkan stamp ganda.
- Halaman pelanggan menampilkan status terbaru setelah refresh.

## 10. Risiko dan Batasan

- Kuota Apps Script dan Google Sheets gratis dapat membatasi jumlah pengguna.
- Tanpa OTP, nomor WA bisa disalahgunakan; mitigasi lewat log dan koreksi admin.
- QR statis berisiko jika tersebar; opsi rotasi token disiapkan untuk versi berikutnya.
- Google Sheets bukan database relasional; perlu hati-hati saat update bersamaan.
- CORS dihindari dengan menyajikan frontend melalui HtmlService.

## 11. Di Luar Cakupan v1

- Multi-outlet.
- OTP verifikasi WhatsApp.
- Aplikasi mobile native.
- Pembayaran dan integrasi gateway.
- Rotasi token QR otomatis.
- Dashboard analitik lanjutan.