/**
 * Uji tempur: simpan lalu hapus satu berkas unggahan, untuk memastikan
 * `simpanGambar` benar-benar menulis berkas ke public/uploads dan
 * `hapusGambar` benar-benar menghapusnya.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { folderUnggahanAbs, hapusGambar, simpanGambar } from '../src/helpers.js';

/* Folder unggahan diambil dari helper yang sama dengan server, bukan ditulis
   ulang di sini, supaya uji ini tetap benar saat UPLOADS_DIR diarahkan ke
   folder sandbox oleh scripts/test-runner.mjs. */
const UPLOADS = folderUnggahanAbs();

/* PNG 1x1 yang valid. */
const png1x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

/* --- simpanGambar --- */
const rel = simpanGambar(png1x1);
cek('simpanGambar mengembalikan path', !!rel, `dapat ${rel}`);
cek('path diawali uploads/', String(rel).startsWith('uploads/'));

const abs = join(UPLOADS, String(rel).replace(/^uploads[\\/]/, ''));
cek('berkas benar-benar ada di disk', existsSync(abs), abs);
cek(
  'isi berkas sama dengan sumber',
  existsSync(abs) && readFileSync(abs).equals(Buffer.from(png1x1.split(',')[1], 'base64'))
);

/* --- data URL tidak valid ditolak, bukan melempar error --- */
cek('data URL rusak ditolak', simpanGambar('bukan-data-url') === null);
cek('data URL tanpa base64 ditolak', simpanGambar('data:image/png,abc') === null);
cek('jenis tidak didukung ditolak', simpanGambar('data:text/plain;base64,aGVsbG8=') === null);
cek('null aman', simpanGambar(null) === null);

/* --- hapusGambar --- */
hapusGambar(rel);
cek('hapusGambar menghapus berkas', !existsSync(abs));
cek('hapusGambar(null) aman', (hapusGambar(null), true));
cek('hapusGambar path tak ada aman', (hapusGambar('uploads/tidak-ada.png'), true));

/* Bekas berkas uji yang tertinggal dari percobaan sebelumnya: berkas PNG
   kecil (<200 byte) bukan milik pengguna, jadi dibersihkan. */
let dibersihkan = 0;
for (const name of readdirSync(UPLOADS)) {
  const p = join(UPLOADS, name);
  try {
    if (name.endsWith('.png') && readFileSync(p).length < 200) {
      existsSync(p) && hapusGambar(`uploads/${name}`);
      dibersihkan += 1;
    }
  } catch {
    /* lewati berkas yang sedang dipakai */
  }
}
if (dibersihkan) console.log(`     berkas sisa percobaan dibersihkan: ${dibersihkan}`);

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);