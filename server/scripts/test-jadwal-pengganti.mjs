/**
 * Uji fitur Jadwal Pengganti (Schedule Overrides).
 *
 * Basis data yang dipakai adalah file sementara.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-jadwal-pengganti-'));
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
const owner = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');

const hasil = [];
function cek(label, ok, detail = '') {
  hasil.push({ label, ok });
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' â€” ' + detail : ''}`);
}

/* Ambil course pertama untuk test */
const course = db.prepare('SELECT * FROM courses WHERE user_id = ? ORDER BY id LIMIT 1').get(owner.id);
cek('course ada untuk test', !!course, course?.subject);

/* Tambah pengganti */
const besok = new Date();
besok.setDate(besok.getDate() + 1);
const tgl = besok.toISOString().slice(0, 10);

const res = await app.inject({
  method: 'POST',
  url: '/kegiatan/jadwal-pengganti',
  payload: {
    course_id: course.id,
    date: tgl,
    kind: 'pengganti',
    starts_at: '10:00',
    ends_at: '12:00',
    room: 'R505',
    lecturer: 'Bpk. Pengganti',
    reason: 'Dosen asli sakit',
  },
  headers,
});
cek('tambah pengganti redirect', res.statusCode === 302, String(res.statusCode));

/* Cek database */
const override = db.prepare('SELECT * FROM schedule_overrides WHERE course_id = ? AND date = ?').get(course.id, tgl);
cek('data tersimpan di DB', !!override, override ? `${override.kind} ${override.room}` : 'tidak ada');
cek('jenis benar', override?.kind === 'pengganti');
cek('jam benar', override?.starts_at === '10:00:00');
cek('ruang benar', override?.room === 'R505');
cek('dosen benar', override?.lecturer === 'Bpk. Pengganti');

/* Buka halaman daftar */
const page = await app.inject({ method: 'GET', url: '/kegiatan/jadwal-pengganti', headers });
cek('halaman terbuka', page.statusCode === 200);
cek('judul tampil', page.body.includes('Jadwal Pengganti'));
cek('data pengganti tampil', page.body.includes('Pengganti') && page.body.includes(course.subject));

/* Hapus pengganti */
const del = await app.inject({
  method: 'POST',
  url: `/kegiatan/jadwal-pengganti/${override.id}/hapus`,
  headers,
});
cek('hapus redirect', del.statusCode === 302);
const afterDel = db.prepare('SELECT * FROM schedule_overrides WHERE id = ?').get(override.id);
cek('data terhapus dari DB', !afterDel);

/* Test kind dibatalkan */
const tgl2 = new Date();
tgl2.setDate(tgl2.getDate() + 2);
const tgl2Str = tgl2.toISOString().slice(0, 10);
await app.inject({
  method: 'POST',
  url: '/kegiatan/jadwal-pengganti',
  payload: { course_id: course.id, date: tgl2Str, kind: 'dibatalkan', reason: 'Libur nasional' },
  headers,
});
const dibatalkan = db.prepare('SELECT * FROM schedule_overrides WHERE course_id = ? AND date = ?').get(course.id, tgl2Str);
cek('kind dibatalkan tersimpan', dibatalkan?.kind === 'dibatalkan');
cek('is_cancelled = 1', dibatalkan?.is_cancelled === 1);

/* Test kind tambahan */
const tgl3 = new Date();
tgl3.setDate(tgl3.getDate() + 3);
const tgl3Str = tgl3.toISOString().slice(0, 10);
await app.inject({
  method: 'POST',
  url: '/kegiatan/jadwal-pengganti',
  payload: { course_id: course.id, date: tgl3Str, kind: 'tambahan', starts_at: '08:00', ends_at: '10:00', reason: 'Makeup class' },
  headers,
});
const tambahan = db.prepare('SELECT * FROM schedule_overrides WHERE course_id = ? AND date = ?').get(course.id, tgl3Str);
cek('kind tambahan tersimpan', tambahan?.kind === 'tambahan');
cek('is_cancelled = 0', tambahan?.is_cancelled === 0);

/* Unik per course+date: update existing */
await app.inject({
  method: 'POST',
  url: '/kegiatan/jadwal-pengganti',
  payload: { course_id: course.id, date: tgl, kind: 'tambahan', reason: 'Diubah jadi tambahan' },
  headers,
});
const updated = db.prepare('SELECT * FROM schedule_overrides WHERE course_id = ? AND date = ?').get(course.id, tgl);
cek('update existing (unik course+date)', updated?.kind === 'tambahan');

await app.close();
db.close();
try {
  rmSync(dir, { recursive: true, force: true });
} catch {}

const gagal = hasil.filter((h) => !h.ok);
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);