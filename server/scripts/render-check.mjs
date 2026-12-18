/**
 * Merender setiap halaman ke berkas HTML dan mencari penanda kesalahan yang
 * sering lolos: `undefined`, `NaN`, `[object Object]`.
 *
 * Berkas hasil render ditulis ke folder sementara sistem, bukan ke dalam repo.
 *
 * Jalankan dengan `node scripts/render-check.mjs` dari folder server.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';

const app = buildApp();
await app.ready();

const login = await app.inject({ method: 'POST', url: '/login', payload: { email: 'test@example.com', password: 'tes-kelas-2026' } });
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];

const { default: db } = await import('../src/db.js');
const course = db.prepare('SELECT id FROM courses ORDER BY id LIMIT 1').get();
const assignment = db.prepare('SELECT id FROM assignments ORDER BY id LIMIT 1').get();

const pages = {
  kegiatan: '/kegiatan',
  jadwal: '/kegiatan/jadwal',
  tugas: '/kegiatan/tugas',
  tugas_detail: `/kegiatan/tugas/${assignment.id}`,
  matakuliah: `/kegiatan/matakuliah/${course.id}`,
  matakuliah_publik: `/matakuliah-publik/${course.id}`,
  catatan: '/kegiatan/catatan',
  agenda: '/kegiatan/agenda',
  kalender: '/kegiatan/kalender',
  jadwal_pengganti: '/kegiatan/jadwal-pengganti',
  keuangan: '/keuangan',
  dana: '/keuangan/dana',
  dana_detail: '/keuangan/dana/kas',
  dana_jalan: '/keuangan/dana/jalan-jalan',
  transaksi: '/keuangan/transaksi',
  iuran: '/keuangan/iuran',
  rebutan: '/keuangan/rebutan',
  anggaran: '/keuangan/anggaran',
  laporan: '/keuangan/laporan',
  anggota: '/anggota',
  pengguna: '/pengguna',
  tampilan: '/tampilan',
  rekapan: '/rekapan',
  rekap_keuangan: '/rekap-keuangan',
};

const dir = join(tmpdir(), 'uang-kas-kelas-render');
mkdirSync(dir, { recursive: true });
for (const [name, url] of Object.entries(pages)) {
  const res = await app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
  writeFileSync(`${dir}/${name}.html`, res.body);
  const masalah = ['undefined', '[object Object]', 'NaN', 'Rp undefined'].filter((t) => res.body.includes(t));
  console.log(`${name}: ${res.statusCode}${masalah.length ? ' MASALAH: ' + masalah.join(', ') : ''}`);
}

await app.close();
console.log(`HTML tersimpan di ${dir}`);