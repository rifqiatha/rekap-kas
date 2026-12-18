import { loadEnv } from './env.js';

// `.env` harus dibaca sebelum modul lain diimpor: `src/db.js` membaca DB_PATH
// dan modul lain membaca kredensial begitu diimpor, jadi impor dibuat dinamis.
const { file, jumlah } = loadEnv();

const { buildApp } = await import('./app.js');
const { periksaUnggahan } = await import('./helpers.js');

const app = buildApp();
const port = Number(process.env.PORT || 3000);
// Default 0.0.0.0 supaya bisa diakses dari HP dan perangkat lain di jaringan.
const host = process.env.HOST || '0.0.0.0';

await app.listen({ port, host });

const addr = host === '0.0.0.0' ? '127.0.0.1' : host;
console.log(`JS server running at http://${addr}:${port}`);
if (host === '0.0.0.0') console.log(`Juga bisa dibuka dari perangkat lain di http://<ip-komputer>:${port}`);
if (file) console.log(`Env dimuat dari ${file} (${jumlah} variabel)`);

/* Pemeriksaan berkas unggahan. Kalau database menunjuk foto tapi berkasnya
   tidak ada, itu berarti folder uploads tidak ikut terbawa saat deploy.
   Diberi peringatan Keras supaya tidak lolos tanpa terlihat. */
const unggahan = periksaUnggahan();
if (unggahan.total > 0 && unggahan.hilang.length > 0) {
  console.warn('');
  console.warn('!! PERINGATAN: sebagian berkas unggahan tidak ditemukan.');
  console.warn(`   Folder  : ${unggahan.folder}`);
  console.warn(`   Hilang  : ${unggahan.hilang} dari ${unggahan.total} berkas yang dirujuk database`);
  console.warn('   Gejala  : foto di beranda/galeri/logo tidak tampil.');
  console.warn('   Perbaiki: salin folder uploads dari server lama, atau restore');
  console.warn('             ulang bersama database memakai `npm run restore`.');
  console.warn('   Jangan dihapus dari database — berkasnya masih bisa dikembalikan.');
  console.warn('');
} else if (unggahan.kosong) {
  console.log(`Folder uploads kosong (${unggahan.folder}) — belum ada foto yang diunggah.`);
}