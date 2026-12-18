/**
 * Uji pengaturan tampilan kelas: besar logo di menu bisa diubah danlangsung
 * dipakai oleh sidebar.
 *
 * Basis data yang dipakai adalah file sementara, jadi data asli tidak tersentuh.
 *
 * Jalankan dengan `node scripts/test-tampilan.mjs` dari folder server.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-logo-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
await import('../src/seed.js');
const { pastikanAkunTes } = await import('./helper-akun-tes.mjs');
pastikanAkunTes(db);
const { buildApp } = await import('../src/app.js');
const { logoPixel, logoScaleLabel } = await import('../src/helpers.js');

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

/* Logo supaya effect ukuran terlihat di sidebar. */
const gambarSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#4f46e5"/></svg>';
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(gambarSvg).toString('base64')}`;
const unggah = await app.inject({ method: 'POST', url: '/tampilan/logo', payload: { logo_data: dataUrl }, headers });
cek('logo bisa diunggah', unggah.statusCode === 302, String(unggah.statusCode));

/* Bawaan: 100% = 36 px. */
const ownerAwal = db.prepare('SELECT logo_scale FROM users ORDER BY id LIMIT 1').get();
cek('bawaan ukuran logo 100%', ownerAwal.logo_scale === 100, String(ownerAwal.logo_scale));
cek('36 px pada 100%', logoPixel({ logo_scale: 100 }) === 36, String(logoPixel({ logo_scale: 100 })));

const halamanAwal = await app.inject({ method: 'GET', url: '/tampilan', headers });
cek('halaman tampilan punya slider', halamanAwal.body.includes('data-logo-slider'));
cek('slider punya batas 50â€“200', /min="50"/.test(halamanAwal.body) && /max="200"/.test(halamanAwal.body));

const sidebarAwal = await app.inject({ method: 'GET', url: '/kegiatan', headers });
cek('sidebar memakai ukuran bawaan', sidebarAwal.body.includes('width: 36px; height: 36px;'));

/* Perbesar menjadi 200% = 72 px. */
const besar = await app.inject({ method: 'POST', url: '/tampilan/logo-ukuran', payload: { logo_scale: '200' }, headers });
cek('menyimpan ukuran_logo', String(besar.headers.location).includes('tersimpan=1'), String(besar.headers.location));
cek('ukuran tersimpan 200', db.prepare('SELECT logo_scale FROM users ORDER BY id LIMIT 1').get().logo_scale === 200);

const sidebarBesar = await app.inject({ method: 'GET', url: '/kegiatan', headers });
cek('sidebar mengikuti ukuran baru', sidebarBesar.body.includes('width: 72px; height: 72px;'));

/* Nilai di luar batas dipotong, bukan ditolak. */
await app.inject({ method: 'POST', url: '/tampilan/logo-ukuran', payload: { logo_scale: '9999' }, headers });
cek('nilai berlebihan dipotong ke 200', db.prepare('SELECT logo_scale FROM users ORDER BY id LIMIT 1').get().logo_scale === 200);
await app.inject({ method: 'POST', url: '/tampilan/logo-ukuran', payload: { logo_scale: '5' }, headers });
cek('nilai terlalu kecil dipotong ke 50', db.prepare('SELECT logo_scale FROM users ORDER BY id LIMIT 1').get().logo_scale === 50);

/* Kembalikan ke sedang. */
await app.inject({ method: 'POST', url: '/tampilan/logo-ukuran', payload: { logo_scale: '100' }, headers });
cek('kembali ke 100%', db.prepare('SELECT logo_scale FROM users ORDER BY id LIMIT 1').get().logo_scale === 100);
cek('label ukuran', logoScaleLabel({ logo_scale: 100 }) === 'Sedang', logoScaleLabel({ logo_scale: 100 }));

/* Menu geser (mobile) memakai ukuran yang sama. */
const mobile = await app.inject({ method: 'GET', url: '/kegiatan', headers });
cek('kedua logo memakai ukuran yang sama',
  (mobile.body.match(/width: 36px; height: 36px;/g) || []).length === 2,
  `${(mobile.body.match(/width: 36px; height: 36px;/g) || []).length} logo`);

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