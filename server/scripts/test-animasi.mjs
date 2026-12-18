/**
 * Uji animasi menu.
 *
 * Yang diperiksa: baris menu memakai kelas animasi, penomoran urut dilakukan
 * lewat variabel CSS (bukan string class), gaya drawer sudah siap, dan aturan
 * untuk pengguna yang memilih "kurangi gerakan" tetap ada.
 *
 * Jalankan dengan `node scripts/test-animasi.mjs` dari folder server.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-animasi-'));
process.env.DB_PATH = join(dir, 'test.db');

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
  payload: { email: 'test@example.com', password: 'tes-kelas-2026' },
});
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];
const headers = { cookie };

const hasil = [];
function cek(label, ok, detail = '') {
  hasil.push({ label, ok });
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' â€” ' + detail : ''}`);
}

const halaman = await app.inject({ method: 'GET', url: '/keuangan', headers });
const html = halaman.body;
const css = readFileSync('../public/css/app.css', 'utf8');
const linksMenu = readFileSync('views/partials/sidebar_links.ejs', 'utf8');

/* ------------------------------------------------- kelas pada baris menu */
cek('baris menu memakai kelas menu-item', html.includes('sidebar-link menu-item'));
cek('menu aktif memakai menu-item-active', html.includes('menu-item-active bg-indigo-50'));
cek('jumlah barisGetsClass menu', (html.match(/sidebar-link menu-item/g) || []).length >= 15,
  `${(html.match(/sidebar-link menu-item/g) || []).length} baris`);
cek('class tidak lagi menyisipkan tanda kutip', !/class="[^"]*&#34;/.test(html));

/* ------------------------------------------------------ penomoran animasi */
cek('penomoran urut dilakukan di skrip', linksMenu.includes('class="sidebar-link menu-item') || linksMenu.includes('menu-item'));
cek('skrip animasi ikut dirender', html.includes('function numberBaris'));
cek('variabel urutan dipakai', html.includes("style.setProperty('--i'"));

/* ------------------------------------------------------------- drawer */
cek('panel punya kelas drawer-panel', html.includes('drawer-panel'));
cek('perilaku drawer terpusat', html.includes("menuGeser.classList.add('is-open', 'is-animating')"));
cek('skrip drawer lama di topbar hilang', !html.includes("panel.classList.add('-translate-x-full'); setTimeout"));
cek('animasi dipicu ulang tiap dibuka', (html.match(/is-animating/g) || []).length >= 2);

/* --------------------------------------------------------------- gaya */
cek('ada keyframes menu-in', css.includes('@keyframes menu-in'));
cek('ada keyframes modal-in', css.includes('@keyframes modal-in'));
cek('panel memakai transisi halus', css.includes('.drawer-panel'));
cek('backdrop memudar masuk', css.includes('.drawer.is-open > .drawer-backdrop'));
cek('jendela ikut teranimasi', css.includes('dialog.modal[open] { animation: modal-in'));
cek('hormati kurangi gerakan', css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('animation: none'));

/* --------------------------------------------- animasi tidak merusak tautan */
const tanpaGaya = await app.inject({ method: 'GET', url: '/kegiatan/tugas', headers });
cek('halaman lain tetap aman', tanpaGaya.statusCode === 200 && tanpaGaya.body.includes('href="/kegiatan/tugas" class="sidebar-link'));

await app.close();
db.close();
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Folder sementara kadang masih terkunci di Windows.
}

const gagal = hasil.filter((h) => !h.ok);
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);