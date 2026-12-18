# Catatan Uang — Telegram → Google Docs

Aplikasi Laravel untuk mencatat uang masuk dan keluar. Input bisa lewat bot
Telegram atau form web, dan setiap transaksi otomatis ditulis ke Google Docs
dalam dua tabel: rincian transaksi dan rekap harian.

## Cara kerja

```
Telegram / Web  →  parser  →  database (SQLite)  →  Google Docs
                                     ↓
                        (gagal? tetap tersimpan, bisa dikirim ulang)
```

## Menjalankan di komputer ini

PHP 8.3 dan Composer sudah terpasang. Mulai server:

```powershell
$phpDir = "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\PHP.PHP.8.3_Microsoft.Winget.Source_8wekyb3d8bbwe"
& "$phpDir\php.exe" artisan serve
```

Lalu buka <http://127.0.0.1:8000>. Akun demo sudah dibuat lewat seeder:
`demo@example.com` / `password`.

Perintah lain yang berguna:

```powershell
& "$phpDir\php.exe" artisan migrate:fresh --seed   # reset + data contoh
& "$phpDir\php.exe" artisan test                    # 31 test
& "$phpDir\php.exe" artisan ledger:sync-pending     # kirim ulang transaksi yang gagal sync
```

## Format pesan Telegram

| Contoh | Arti |
| --- | --- |
| `masuk 50000 freelance #gaji` | uang masuk, kategori Gaji, catatan "freelance" |
| `keluar 25.000 makan #makan` | uang keluar 25.000 |
| `+50000 bonus` | tanda `+` berarti masuk |
| `-15000 bensin` | tanda `-` berarti keluar |
| `01/09/2026 keluar 12000 listrik` | tanggal bisa ditulis di depan |

Tanpa `#kategori`, kategori menjadi "Umum". Perintah bot:

| Perintah | Fungsi |
| --- | --- |
| `/saldo` | total masuk, keluar, dan sisa |
| `/rekap` | rekap 7 hari terakhir |
| `/hapus 12` | hapus transaksi nomor 12 |
| `/start`, `/help` | cara pakai |

## Menghubungkan Google Docs

1. Buka [Google Cloud Console](https://console.cloud.google.com/), buat project baru.
2. Aktifkan **Google Docs API** dan **Google Drive API**.
3. Di **APIs & Services → Credentials**, buat **OAuth client ID** tipe *Web application*.
4. Tambahkan *Authorized redirect URI*: `http://127.0.0.1:8000/google/callback`
   (dan domain produksi kalau nanti di-hosting).
5. Salin Client ID dan Client Secret ke `.env`:

```env
GOOGLE_CLIENT_ID=xxxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=xxxxx
GOOGLE_REDIRECT_URI="${APP_URL}/google/callback"
```

6. Masuk ke aplikasi web, klik **Hubungkan Docs**, lalu izinkan akses.

Dokumen ledger dibuat otomatis dengan dua bagian: *Rekap Harian* (tanggal,
masuk, keluar, sisa) dan *Rincian Transaksi* (nomor, tanggal, jenis, kategori,
nominal, catatan). Tabel rekap dibangun ulang setiap ada transaksi baru agar
totalnya selalu akurat.

## Menghubungkan bot Telegram

1. Chat [@BotFather](https://t.me/BotFather) di Telegram, kirim `/newbot`, salin
   token yang diberikan.
2. Isi `.env`:

```env
TELEGRAM_BOT_TOKEN=123456:ABC-DEF
TELEGRAM_BOT_NAME=catatan_uang_bot
TELEGRAM_WEBHOOK_SECRET=string-acak-panjang
```

3. Dari dashboard web, isi **Chat ID** (opsional, akan terisi otomatis saat bot
   pertama kali dipakai) dan centang **Set webhook bot ke aplikasi ini**.

Telegram hanya bisa mengirim webhook ke URL HTTPS publik, jadi dari localhost
Anda perlu memakai tunneling, misalnya:

```powershell
cloudflared tunnel --url http://127.0.0.1:8000
```

Lalu jalankan lagi设置 webhook memakai URL yang diberikan tunnel.

## Catatan teknis

- **CSS statis, bukan Tailwind.** Windows App Control memblokir file `.node`
  milik rolldown, jadi `npm run build` gagal. `public/css/app.css` berisi
  definisi class yang dipakai view. Kalau toolchain sudah bisa jalan, ganti
  isinya dengan `@import 'tailwindcss';` dan kembalikan `@vite(...)` di
  `resources/views/layouts/app.blade.php`.
- **Sinkronisasi gagal tidak menghapus data.** Transaksi tetap tersimpan di
  database dengan `is_synced_to_docs = false`; kirim ulang lewat tombol
  *Sinkron ulang* di halaman transaksi atau command `ledger:sync-pending`.
- **Struktur kode utama:**

| File | Peran |
| --- | --- |
| `app/Services/TransactionParser.php` | mengubah pesan jadi data transaksi |
| `app/Services/TelegramService.php` | komunikasi dengan Bot API |
| `app/Services/GoogleDocsService.php` | menulis tabel di Google Docs |
| `app/Services/TransactionSyncService.php` | menyimpan lalu mengirim ke Docs |
| `app/Http/Controllers/TelegramWebhookController.php` | menerima update dari Telegram |
| `app/Http/Middleware/VerifyTelegramWebhook.php` | memvalidasi secret webhook |