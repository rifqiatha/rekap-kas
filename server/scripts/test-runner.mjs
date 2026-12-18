/**
 * Runner untuk seluruh skrip uji.
 *
 * Semua skrip uji dijalankan lewat sini karena dua hal:
 *
 * 1. Isolasi database. Skrip uji mengisi ulang data contoh (seed), dan bila
 *    ikut memakai `server/data/app.db` yang sedang dipakai server sungguhan,
 *    data kelas yang asli akan tertimpa. Env `DB_PATH` di siniarah diarahkan
 *    ke folder sementara, jadi apa pun yang ditulis skrip uji tidak pernah
 *    menyentuh database produksi.
 *
 * 2. Isolasi unggahan. Skrip uji galeri/hero mengunggah berkas contoh ke
 *    `public/uploads`. Tanpa diarahkan, folder foto asli ikut penuh berkas
 *    uji. Env `UPLOADS_DIR` membuat berkas uji masuk ke folder sendiri.
 *
 * Folder sementara dibersihkan setelah semua skrip selesai, termasuk saat
 * skrip gagal, supaya tidak ada sisa berkas uji tertinggal.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const sandbox = mkdtempSync(join(tmpdir(), 'uang-kas-test-runner-'));

/* Daftar skrip uji, urutan sama dengan yang tadinya dipakai package.json. */
const SKRIP = [
  'akun-tes.mjs',
  'test-parser-csv.mjs',
  'test-kegiatan.mjs',
  'test-izin.mjs',
  'test-superadmin.mjs',
  'test-dana.mjs',
  'test-tampilan.mjs',
  'test-animasi.mjs',
  'test-rekap-io.mjs',
  'test-import-cli.mjs',
  'smoke.mjs',
  'test-rekapan-modal.mjs',
  'test-rekap-keuangan.mjs',
  'test-hero-berkas-hilang.mjs',
];

console.log('Setiap skrip uji memakai database & folder unggahan sendiri.');
console.log(`Database produksi tidak akan disentuh (${process.env.DB_PATH || 'server/data/app.db'})\n`);

let gagal = 0;
const gagalDetail = [];

for (const nama of SKRIP) {
  /* Sandbox dibuat per skrip, bukan satu untuk semua. Sebagian skrip mengisi
     ulang atau membersihkan data, jadi kalau berbagi database satu sama
     lain, skrip yang jalan belakangan ikut mewarisi sisa data skrip sebelumnya
     dan hasilnya tidak bisa dipercaya. */
  const sandboxSkrip = mkdtempSync(join(tmpdir(), 'uang-kas-test-'));
  const hasil = spawnSync(process.execPath, [join(HERE, nama)], {
    cwd: ROOT,
    env: {
      ...process.env,
      DB_PATH: join(sandboxSkrip, 'test.db'),
      UPLOADS_DIR: join(sandboxSkrip, 'uploads'),
    },
    stdio: 'inherit',
  });
  rmSync(sandboxSkrip, { recursive: true, force: true });

  if (hasil.status !== 0) {
    gagal += 1;
    gagalDetail.push(nama);
    console.error(`\n--- GAGAL: ${nama} (kode ${hasil.status}) ---\n`);
  }
}

rmSync(sandbox, { recursive: true, force: true });

console.log('');
if (gagal) {
  console.error(`${gagal} skrip uji gagal: ${gagalDetail.join(', ')}`);
  process.exit(1);
}
console.log(`Semua ${SKRIP.length} skrip uji lulus.`);