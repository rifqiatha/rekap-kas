/**
 * Persiapan bersama untuk skrip uji.
 *
 * Sekaligus dua hal yang wajib benar sebelum pengujian berjalan:
 *
 * 1. Database harus milik uji ini sendiri. Kalau skrip uji membaca (atau
 *    menulis) `server/data/app.db`, pengujiannya diam-diam bergantung pada
 *    data kelas yang sungguhan, dan `seed` bisa menimpa data itu. Di sini
 *    database diarahkan ke folder sementara lebih dulu.
 *
 * 2. Database harus berisi data. Sebagian skrip uji menguji tampilan halaman
 *    yang butuh tabel terisi; tanpa seed, halaman tampil kosong dan pengujian
 *    jadi tidak bermakna.
 *
 * Fungsi ini mengembalikan database, aplikasi Fastify, dan cookie sesi untuk
 * akun uji, supaya setiap skrip tidak menulis boilerplate yang sama.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Email & sandi akun uji; sama dengan yang dipakai ensureTestAccount. */
export const AKUN_UJI = { email: 'test@example.com', password: 'tes-kelas-2026' };

/*
 * Pengaturan sandbox WAJIB berjalan di tingkat modul, bukan di dalam fungsi.
 *
 * Alasannya urutan impor ES module: semua `import` di berkas skrip dievaluasi
 * sebelum kode skrip berjalan, berurutan dari atas. `src/helpers.js` (dan
 * `src/db.js` di baliknya) membaca DB_PATH saat modul itu diimpor. Kalau
 * sandbox baru dibuat di dalam `siapkanUji()`, seluruh impor sudah selesai dan
 * database produksi sudah terlanjur terbuka.
 *
 * Karena itu berkas ini harus diimpor paling atas, sebelum modul src mana pun.
 */

/* Kalau pemanggil sudah mengarahkan DB_PATH (test-runner.mjs), pakai apa
   adanya. Kalau belum, buat sandbox sendiri supaya tidak pernah menyentuh
   database produksi. */
const milikSendiri = !process.env.DB_PATH;
const sandbox = milikSendiri ? mkdtempSync(join(tmpdir(), 'uang-kas-uji-')) : null;
if (milikSendiri) process.env.DB_PATH = join(sandbox, 'test.db');
if (!process.env.UPLOADS_DIR) {
  process.env.UPLOADS_DIR = join(sandbox ?? mkdtempSync(join(tmpdir(), 'uang-kas-uji-')), 'uploads');
}

let sudahSiap = null;

/**
 * Siapkan seed + aplikasi + sesi uji sekali saja per proses.
 *
 * @returns {Promise<{db:object, app:object, cookie:string, bersihkan:Function}>}
 */
export async function siapkanUji() {
  if (sudahSiap) return sudahSiap;

  const { default: db } = await import('../src/db.js');
  await import('../src/seed.js');
  const { pastikanAkunTes } = await import('./helper-akun-tes.mjs');
  pastikanAkunTes(db);

  const { buildApp } = await import('../src/app.js');
  const app = buildApp();
  await app.ready();

  const login = await app.inject({
    method: 'POST',
    url: '/login',
    payload: { email: AKUN_UJI.email, password: AKUN_UJI.password },
  });
  const cookie = String(login.headers['set-cookie'] || '').split(';')[0];

  sudahSiap = {
    db,
    app,
    cookie,
    async bersihkan() {
      if (sandbox) rmSync(sandbox, { recursive: true, force: true });
    },
  };
  return sudahSiap;
}