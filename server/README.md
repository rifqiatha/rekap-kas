# Catatan Uang — JS (Fastify + SQLite)

Port JavaScript dari aplikasi Laravel. Dibangun paralel; Laravel lama tetap utuh sampai versi JS diverifikasi.

## Menjalankan
```
cd server
npm install              # butuh NPM_CONFIG_ALLOW_SCRIPTS kosong di mesin ini
node src/seed.js          # buat akun demo (hanya untuk pengembangan)
npm run dev              # http://127.0.0.1:3000
```
Login demo: `demo@example.com` / `password` — akun ini **dikunci** di mesin ini,
jadi skrip pengujian memakai akun sendiri: `test@example.com` / `tes-kelas-2026`
(dibuat otomatis oleh `npm test`).

## Variabel lingkungan
Berkas `.env` di root project dibaca sendiri oleh `src/env.js` (tanpa paket
tambahan). Nilai yang sudah ada di environment selalu menang, jadi berkas `.env`
tidak menimpa konfigurasi hosting.

| Variabel | Bawaan | Keterangan |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | `127.0.0.1` hanya untuk mesin ini |
| `PORT` | `3000` | Port HTTP |
| `DB_PATH` | `server/data/app.db` | Di hosting harus berada di volume persisten |
| `UPLOADS_DIR` | `<root>/public/uploads` | **Wajib diisi** di hosting: folder foto (logo, latar, galeri). Lihat "Data yang harus bertahan" |
| `SESSION_SECRET` | nilai dev | **Wajib diisi** di produksi (64 hex acak) |
| `COOKIE_SECURE` | `false` | `true` saat situs memakai HTTPS |
| `TRUST_PROXY` | `false` | `true` di belakang nginx/Caddy |
| `UPLOAD_MAX_MB` | `32` | Batas ukuran berkas galeri/logo/font |
| `DEMO_LOGIN` | `true` | `false` di produksi: tolak akun demo |
| `LOGIN_MAX_ATTEMPTS` | `8` | Batas percobaan masuk sebelum dikunci |
| `LOGIN_LOCK_MINUTES` | `15` | Lama penguncian alamat |
| `ENV_FILE` | — | Lokasi lain bila `.env` tidak di root project |

## Keamanan
- Halaman masuk tidak membeda-bedakan "email tak dikenal", "password salah",
  dan "akun nonaktif" — ketiganya menampilkan pesan yang sama.
- Failed login dibatasi per alamat (default 8×/15 menit, Really dibalik nol setelah berhasil).
- Header dasar dikirim untuk semua halaman: `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`. Folder `uploads` memakai CSP + `sandbox`.
- Penghitung percobaan masuk direset begitu login berhasil.
- Target di produksi: jalankan service sebagai user non-root (systemd sudah
  mengaturnya), dan hanya `server/data` + `public/uploads` yang boleh ditulis.
- Kunci akun demo sebelum publish: `npm run akun:demo -- kunci`
  (balikkan dengan `npm run akun:demo -- buka`).

## Publish (VPS sendiri)
1. Salin project ke server, lalu `cd server && npm install --omit=dev`.
2. Siapkan environment produksi, contoh isi `/etc/uang-kas.env`:
   ```
   SESSION_SECRET=<64 hex acak>
   DB_PATH=/var/lib/uang-kas/app.db
   ```
   Generate Rahasia: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. Jadikan service: `sudo cp deploy/uang-kas.service /etc/systemd/system/`
   lalu `sudo systemctl enable --now uang-kas`.
   (Alternatif Windows/panel: `deploy/ecosystem.config.cjs` untuk PM2.)
4. Pasang reverse proxy + HTTPS: `sudo cp deploy/nginx.conf /etc/nginx/sites-available/uang-kas`,
   sesuaikan nama domain, `sudo ln -s ... sites-enabled/`, `sudo nginx -t`,
   lalu `sudo certbot --nginx -d domain-anda`.
5. Pastikan `server/data` dan `public/uploads` berada di volume persisten dan
   bisa ditulis user service.
6. Verifikasi: `npm run deploy` — langkah 0 akan memperingatkan bila
   `SESSION_SECRET`, `COOKIE_SECURE`, atau `DEMO_LOGIN` belum benar.

## Modul Kegiatan Kelas (`/kegiatan`)
- **Ringkasan** — jadwal hari ini, tugas terdekat, tugas terlambat, agenda, dan catatan terbaru.
- **Jadwal matakuliah** — semester (aktif/arsip), mata kuliah per hari, kode MK, SKS, jenis,
  dosen, ruang, editor per slot.
- **Tugas** — penyaring per mata kuliah/status/prioritas/pencarian, status
  (belum → dikerjakan → dikumpulkan → selesai), prioritas, bobot nilai, tenggat
  tanggal + jam, tautan lampiran, tag, dan **catatan tugas** (rixikan/ide/jawaban/
  komentar dosen) yang terpisah dari catatan kelas.
- **Catatan kelas** — per mata kuliah, jenis (materi/ringkasan/pengumuman/soal/tanya jawab),
  nomor pertemuan, tag, dan sematanan.
- **Agenda** — rapat, ujian, acara, kumpul tugas, hari libur.
- **Kalender bulanan** — jadwal tetap, tenggat tugas, agenda, dan jatuh tempo iuran dalam
  satu kalender (Senin sampai Minggu).
- **Jadwal Pengganti** — kelola pengecualian jadwal reguler untuk tanggal tertentu:
  * **Pengganti** — pindah jam/ruang/dosen untuk satu pertemuan (mis. dosen sakit).
  * **Dibatalkan** — tandai kelas tidak diadakan pada tanggal tersebut.
  * **Tambahan** — kelas extra di luar jadwal reguler (mis. makeup class).
  Setiap pengganti terikat pada satu mata kuliah dan satu tanggal (unik per course+date),
  bisa menyimpan alasan (sakit, rapat, libur), dan otomatis muncul di halaman jadwal
  serta kalender bulan.

## Dana & saldo berjalan (`/keuangan/dana`)
- Setiap **dana** punya saldo sendiri; uang yang sudah masuk **tidak direset per bulan**, hanya berkurang saat ada pengeluaran.
- Rumus saldo: `setoran anggota + pemasukan lain − pengeluaran`, dihitung otomatis.
- Dua dana bawaan: **Dana Kas Kelas** (utama) dan **Dana Jalan-jalan**. Dana lain bisa dibuat sendiri lewat "Tambah dana" (nama, keterangan, warna) dan diarsipkan tanpa menghapus riwayat.
- Setoran anggota (dari halaman rekap) dan transaksi arus kas memilih dana tujuan, jadi pengeluaran jalan-jalan tidak menyentuh saldo kas utama.
- Rincian tiap dana: saldo berjalan, daftar mutasi, daftar setoran anggota per nama, dan tagihan yang belum lunas.
- Baris lama yang belum punya `fund_id` tetap dihitung sebagai Dana Kas Kelas, sehingga data lama tidak hilang saat dimigrasi.

## Modul Keuangan Kelas (`/keuangan`)
- **Ringkasan** — saldo, arus kas 6 bulan, pemasukan/pengeluaran per kategori,
  tunggakan iuran, rebutan berjalan, peringatan anggaran.
- **Arus kas** — pemasukan/pengeluaran dengan kategori, penyaring periode/jenis/
  kategori/pencarian, pengelolaan kategori.
- **Rekap Keuangan (iuran)** — halaman dengan susunan sama seperti lembar rekap:
  judul `REKAP KEUANGAN` / nama kas, baris `Update : dd/MM/yyyy`, tabel
  `TANGGAL | TRANSFER VIA | NAMA | TARGET | DEBIT | KEKURANGAN | KETERANGAN`
  beserta baris `TOTAL`, lalu daftar **Catatan** (aturan penggunaan uang kas).
  `DEBIT` = uang masuk, `KEKURANGAN` = sisa tagihan; pembayaran boleh sebagian dan
  tagihan otomatis `lunas` saat penuh.
- **Impor & ekspor CSV** — ekspor memakai kolom yang sama persis dengan lembar
  sehingga bisa diunggah balik ke Google Sheets; impor membaca hasil salin-tempel
  dari Sheets (baris judul, baris total, dan baris "Catatan" dilewati otomatis,
  anggota baru dibuat otomatis, impor ulang tidak menggandakan pembayaran).
- **Rebutan** — satu pengeluaran dibagi rata atau porsi khusus per anggota,
  pelunasan per anggota, dan pencatatan otomatis ke arus kas.
- **Anggaran** — batas belanja per kategori per periode dengan indikator pemakaian.
- **Laporan bulanan** — ringkasan, grafik harian, rincian per kategori, iuran per
  anggota, status iuran, dan rebutan.

## Akun masuk & hak akses (`/pengguna`)
- Tiga peran bawaan: **Admin** (akses penuh), **Bendahara** (kegiatan + seluruh keuangan), **Anggota** (hanya melihat).
- Admin dapat menambah akun, mengganti peran, menyetel ulang password, menonaktifkan akun, dan **memberi izin per akun** (mis. seorang anggota boleh mengelola agenda tetapi tidak boleh mencatat kas).
- Izin disimpan di `users.permissions`; kolom kosong memakai paket bawaan peran. Admin utama tidak bisa dikunci, diturunkan perannya, atau dihapus.
- Akun nonaktif langsung kehilangan sesi dan tidak bisa masuk.
- Modelnya ada di `src/permissions.js`, rute admin di `src/routes/admin.js`.

## Tampilan kelas (`/tampilan`)
- Nama kelas dan kalimat singkat (dipakai di menu dan judul halaman).
- **Besar logo** — slider 50–200% (bawaan 36 px = 100%) yang langsung dipakai sidebar dan menu geser di ponsel; ada pratinjau langsung sebelum disimpan, kolomnya `users.logo_scale`.
- Unggah **logo**, gambar latar, dan berkas **font**: berkas dibaca di browser sebagai data URL lalu disimpan ke `public/uploads`, jadi tanpa pustaka tambahan.
- **Tanpa batas ukuran kecil** — bawaan 32 MB, dapat diubah lewat env `UPLOAD_MAX_MB` (mis. `UPLOAD_MAX_MB=128` untuk berkas yang lebih besar lagi).
- Jenis yang diterima: png, jpg, webp, gif, avif, bmp, ico, svg, woff2, woff, ttf, otf. Berkas di `public/uploads` disajikan dengan header `sandbox`, sehingga SVG atau font tidak bisa menjalankan skrip di dalam situs.
- Nama berkas dan ukuran yang tersimpan ditampilkan, lengkap dengan pratinjau.

## Animasi
- Baris menu muncul berurutan (stagger 26 ms) memakai keyframes `menu-in` dan variabel `--i` yang dihitung di `views/partials/menu-animasi.ejs`.
- Menu geser di ponsel meluncur dari kiri (`.drawer-panel`) dan area gelapnya memudar masuk; animasi diputar ulang setiap menu dibuka (kelas `is-animating`).
- Jendela pop-up (`dialog.modal`) dan area gelapnya ikut teranimasi (`modal-in`, `backdrop-in`).
- Semua animasi dimatikan otomatis bila sistem mengaktifkan "kurangi gerakan" (`prefers-reduced-motion`).

## Skema database
Tabel baru dibuat idempoten di `src/schema.sql`; kolom tambahan pada tabel lama
didaftarkan di `src/migrations.js` dan dijalankan otomatis oleh `src/db.js`, jadi
database lama tetap bisa dipakai tanpa kehilangan data.

## Perintah bantu
```
npm run seed          # isi data contoh (kegiatan + kas)
npm run demo:reset    # hapus data contoh, lalu seed lagi
npm run test          # parser CSV, impor/ekspor rekap, impor CLI, dana, smoke halaman
npm run smoke         # cek semua halaman & satu alur tulis
npm run render:check  # render HTML, cari "undefined"/"NaN" di output
npm run check:css     # cari kelas view yang belum ada di stylesheet
npm run import:rekap -- rekap.csv 2026-09   # impor CSV dari berkas
npm run import:rekap -- rekap.csv 2026-11 jalan-jalan   # impor ke Dana Jalan-jalan
node scripts/impor-sheet.mjs "<url-sheet>" 2026-09       # unduh Google Sheets lalu impor
node scripts/impor-sheet.mjs "<url>" 2026-09 kas rifqiathall@gmail.com  # impor ke dana + akun tertentu
node scripts/bersihkan-contoh.mjs                        # hapus data contoh, hasil impor disimpan
npm run akun:demo -- status   # lihat keadaan akun demo
npm run akun:demo -- kunci    # kunci akun demo (sebelum publish)
npm run akun:demo -- buka     # buka lagi (password kembali "password")
npm run backup                 # backup database + public/uploads, lalu dikompres
npm run deploy                 # backup, cek konfigurasi produksi, install, restart
```

## Data & lokasi berkas
- Database: `server/data/app.db` (SQLite, ikut `DB_PATH`).
- Berkas unggahan (galeri, logo, font): `public/uploads` di **root project**,
  bukan di dalam `server/`. Folder ini yang disalin oleh `npm run backup`.
- Keduanya **tidak ikut ter-deploy**. `public/uploads` dan `server/data`
  sengaja tidak masuk version control, dan `COPY . /app` pada Dockerfile
  hanya menyalin apa yang ada saat image dibangun.

## Data yang harus bertahan (pindah hosting)
Database dan folder foto saling bergantung: database hanya menyimpan path
relatif `uploads/<nama>`. Kalau database ikut pindah tapi folder foto tidak,
semua foto tampak hilang **tanpa pesan error sama sekali** — itu sebab paling
umum data foto "hilang" setelah pindah server.

Cara yang aman:

1. Isi `UPLOADS_DIR` ke folder persisten di luar image, misalnya `/data/uploads`
   (compose sudah memakai `HOST_DATA_ZWATEN` untuk ini). `docker-compose.yml`
   sekarang menolak start kalau `SESSION_SECRET` masih placeholder.
2. Sebelum pindah: `npm run backup`. Backup memuat `app.db` **dan** folder
   uploads, lalu memverifikasi setiap foto yang dirujuk database ikut terbawa.
3. Di server tujuan: `npm run restore` (pakai backup terbaru) atau
   `npm run restore -- --dry-run` untuk memeriksa dulu.
   Restore menyimpan data yang ada ke `backups/sebelum-restore-<waktu>`
   sebelum menimpa, dan menolak bila `app.db`-nya tidak terbaca.
4. Cek cepat: `npm run audit` — membandingkan path di database dengan berkas
   di disk, sekaligus menjalankan `integrity_check` dan `foreign_key_check`.

Per-safean yang sudah automating:

- Server membandingkan path foto di database dengan berkas di disk **saat
  start**, dan mencetak peringatan berisi nama berkas yang hilang.
- `npm run deploy` **berhenti** kalau ada foto yang hilang, supaya keadaan
  rusak tidak ikut tersalin ke server baru.
- `npm test` memakai database & folder unggahan sementara per skrip
  (`scripts/test-runner.mjs`), jadi pengujian tidak pernah menyentuh data asli.

## Yang belum ada
- Sinkronisasi Google Docs/Sheets, Telegram & WhatsApp webhook (masih stub).
- Unggah logo/hero di halaman Tampilan (kolom sudah tersedia, form-nya belum).
- Absensi per pertemuan.

## Hapus Laravel setelah JS siap
1. Backup dulu: salin folder root ke backup.
2. Port modul yang tersisa dengan pola di `src/app.js`.
3. Setelah semua modul hijau dan data migrasi selesai, hapus folder Laravel: `app/`, `bootstrap/`, `config/`, `database/`, `resources/`, `routes/`, `storage/`, `tests/`, `vendor/`, `artisan`, `composer.*`, `phpunit.xml`, dan `public/index.php`.
4. Pindahkan isi `server/public` ke `public/` dan sesuaikan static path.
5. (Opsional) hapus `node_modules` root dan vite config.

Database SQLite bisa dipakai ulang (set `DB_PATH` ke file yang sama).