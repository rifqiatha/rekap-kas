/**
 * Uji peran Super Admin: hak penuh, hapus akun dengan konfirmasi ketik
 * username, akun sendiri dilindungi, dan cascade datanya.
 *
 * Jalankan dengan `node scripts/test-superadmin.mjs` dari folder server.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-superadmin-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { permissionsFor, isSuperAdmin } = await import('../src/permissions.js');

const bcrypt = (await import('bcryptjs')).default;
const PASSWORD = 'rahasia123';
const hash = await bcrypt.hash(PASSWORD, 10);

const app = buildApp();
await app.ready();

const hasil = [];
function cek(label, ok, detail = '') {
  hasil.push({ label, ok });
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' — ' + detail : ''}`);
}

/** Username unik agar tidak bentrok dengan akun lain di basis data ini. */
let urutan = 0;
const identitas = (nama) => `${nama.toLowerCase()}-${(urutan += 1)}`;

/** Membuat akun baru; mengembalikan id. */
const buat = (nama, role, extra = {}) => Number(db
  .prepare('INSERT INTO users (name, username, email, password, role, mode) VALUES (?,?,?,?,?,?)')
  .run(
    nama,
    extra.username ?? identitas(nama),
    extra.email ?? `${identitas(nama)}@test.local`,
    hash,
    role,
    role === 'anggota' ? 'anggota' : 'admin'
  ).lastInsertRowid);

async function masuk(identifier) {
  const res = await app.inject({
    method: 'POST',
    url: '/login',
    payload: { identifier, password: PASSWORD },
  });
  return String(res.headers['set-cookie'] || '').split(';')[0];
}

/* Akun pertama adalah "pemilik data kelas" (classOwner) — sesuai basis data
   nyata, akun paling lama berisi seluruh data kelas. Super admin dibuat
   setelahnya agar cocok dengan situasi yang akan terjadi di proyek ini. */
const ownerId = buat('Owner', 'admin', { username: 'owner', email: 'owner@test.local' });
const superId = buat('Super', 'superadmin', { username: 'super', email: 'super@test.local' });
const adminId = buat('Admin', 'admin', { username: 'admin', email: 'admin@test.local' });
buat('Anggota', 'anggota', { username: 'anggota', email: 'anggota@test.local' });

const cookieSuper = await masuk('super');
const cookieAdmin = await masuk('admin');
const cookieAnggota = await masuk('anggota');

/* ------------------------------------------- model izin */
cek('super admin punya semua izin', Object.values(permissionsFor({ role: 'superadmin' })).every(Boolean));
cek('admin bukan super admin', isSuperAdmin({ role: 'admin' }) === false);
cek('anggota bukan super admin', isSuperAdmin({ role: 'anggota' }) === false);

/* ------------------------------------------- halaman akun */
const halamanSuper = await app.inject({ method: 'GET', url: '/pengguna', headers: { cookie: cookieSuper } });
cek('super admin bisa membuka halaman akun', halamanSuper.statusCode === 200);
cek('halaman akun menyebut peran Super Admin', halamanSuper.body.includes('Super Admin'));

const halamanAnggota = await app.inject({ method: 'GET', url: '/pengguna', headers: { cookie: cookieAnggota } });
cek('anggota tidak bisa membuka halaman akun', String(halamanAnggota.headers.location).includes('kegiatan'));

/* ------------------------------------------- hapus akun lain */
/** Membuat akun target beserta satu data kas miliknya. */
const buatTarget = () => {
  const id = buat('Target', 'anggota');
  db.prepare('INSERT INTO transactions (user_id, transacted_on, type, amount, category) VALUES (?,?,?,?,?)')
    .run(id, '2026-01-05', 'in', 50000, 'Iuran');
  return id;
};
const akunAda = (id) => !!db.prepare('SELECT id FROM users WHERE id = ?').get(id);
const jumlahTransaksi = (id) => db.prepare('SELECT COUNT(*) c FROM transactions WHERE user_id = ?').get(id).c;

let targetId = buatTarget();
cek('akun target punya data kas', jumlahTransaksi(targetId) === 1);

const konfirmasiSalah = await app.inject({
  method: 'POST', url: `/pengguna/${targetId}/hapus`,
  payload: { konfirmasi: 'salah' },
  headers: { cookie: cookieSuper },
});
cek('penghapusan tanpa konfirmasi benar ditolak',
  String(konfirmasiSalah.headers.location).includes('gagal') && akunAda(targetId));

const hapusSuper = await app.inject({
  method: 'POST', url: `/pengguna/${targetId}/hapus`,
  payload: { konfirmasi: db.prepare('SELECT username FROM users WHERE id = ?').get(targetId).username },
  headers: { cookie: cookieSuper },
});
cek('super admin bisa menghapus akun lain', String(hapusSuper.headers.location).includes('hapus'));
cek('akun dan datanya terhapus', !akunAda(targetId) && jumlahTransaksi(targetId) === 0);

/* ------------------------------------------- akun sendiri dilindungi */
const hapusDiri = await app.inject({
  method: 'POST', url: `/pengguna/${superId}/hapus`,
  payload: { konfirmasi: 'super' },
  headers: { cookie: cookieSuper },
});
cek('akun sendiri tidak bisa dihapus', String(hapusDiri.headers.location).includes('gagal') && akunAda(superId));

/* ------------------------------------------- admin biasa dibatasi */
targetId = buatTarget();
const hapusAdmin = await app.inject({
  method: 'POST', url: `/pengguna/${targetId}/hapus`,
  payload: { konfirmasi: db.prepare('SELECT username FROM users WHERE id = ?').get(targetId).username },
  headers: { cookie: cookieAdmin },
});
cek('admin biasa tidak bisa menghapus akun', String(hapusAdmin.headers.location).includes('gagal') && akunAda(targetId));

const turunkanSuper = await app.inject({
  method: 'POST', url: `/pengguna/${superId}`,
  payload: { name: 'Super', username: 'super', role: 'anggota', is_active: '1' },
  headers: { cookie: cookieAdmin },
});
cek('admin biasa tidak bisa menurunkan super admin',
  String(turunkanSuper.headers.location).includes('gagal') &&
    db.prepare('SELECT role FROM users WHERE id = ?').get(superId).role === 'superadmin');

/* ------------------------------------------- peran super admin terkunci */
const naikkanDiri = await app.inject({
  method: 'POST', url: `/pengguna/${adminId}`,
  payload: { name: 'Admin', username: 'admin', email: 'admin@test.local', role: 'superadmin', is_active: '1' },
  headers: { cookie: cookieAdmin },
});
cek('admin biasa tidak bisa naik jadi super admin',
  String(naikkanDiri.headers.location).includes('gagal') &&
    db.prepare('SELECT role FROM users WHERE id = ?').get(adminId).role === 'admin');

const buatSuperAdmin = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Harimau', username: `harimau-${Date.now()}`, role: 'superadmin' },
  headers: { cookie: cookieAdmin },
});
cek('admin biasa tidak bisa membuat akun super admin',
  String(buatSuperAdmin.headers.location).includes('gagal') &&
    !db.prepare('SELECT id FROM users WHERE name = ?').get('Harimau'));

const naikkanOlehSuper = await app.inject({
  method: 'POST', url: `/pengguna/${adminId}`,
  payload: { name: 'Admin', username: 'admin', email: 'admin@test.local', role: 'superadmin', is_active: '1' },
  headers: { cookie: cookieSuper },
});
cek('super admin bisa menaikkan akun lain jadi super admin',
  String(naikkanOlehSuper.headers.location).includes('terimpan') &&
    db.prepare('SELECT role FROM users WHERE id = ?').get(adminId).role === 'superadmin');
// Kembalikan ke admin supaya sisa pengujian tidak berubah.
db.prepare('UPDATE users SET role = ?, mode = ? WHERE id = ?').run('admin', 'admin', adminId);

/* ------------------------------------------- super admin terakhir */
const turunkanDiri = await app.inject({
  method: 'POST', url: `/pengguna/${superId}`,
  payload: { name: 'Super', username: 'super', role: 'admin', is_active: '1' },
  headers: { cookie: cookieSuper },
});
cek('super admin terakhir tidak bisa diturunkan',
  String(turunkanDiri.headers.location).includes('gagal') &&
    db.prepare('SELECT role FROM users WHERE id = ?').get(superId).role === 'superadmin');

/* ------------------------------------------- hapus akun admin utama */
// Akun utama adalah pemilik seluruh data kelas: kas, mata kuliah, anggota.
// Tiga jenis data milik akun utama: kas, mata kuliah, dan anggota.
db.prepare('INSERT INTO transactions (user_id, transacted_on, type, amount, category) VALUES (?,?,?,?,?)')
  .run(ownerId, '2026-02-05', 'in', 100000, 'Iuran');
// Mata kuliah butuh semester dan jam, jadi disiapkan lebih dulu.
const semesterId = Number(db
  .prepare('INSERT INTO semesters (user_id, number, title, academic_year) VALUES (?,?,?,?)')
  .run(ownerId, 1, 'Ganjil', '2026/2027').lastInsertRowid);
db.prepare(
  'INSERT INTO courses (user_id, semester_id, day_of_week, starts_at, ends_at, subject) VALUES (?,?,?,?,?,?)'
).run(ownerId, semesterId, 1, '17:30:00', '21:30:00', 'Basis Data');
db.prepare('INSERT INTO members (user_id, name) VALUES (?,?)').run(ownerId, 'Anggota Kelas');

const sebelum = db.prepare(
  `SELECT (SELECT COUNT(*) FROM transactions WHERE user_id = ?) tx,
          (SELECT COUNT(*) FROM courses WHERE user_id = ?) cr,
          (SELECT COUNT(*) FROM members WHERE user_id = ?) mb`
).get(ownerId, ownerId, ownerId);
cek('akun utama punya data sebelum dihapus', sebelum.tx > 0 && sebelum.cr > 0 && sebelum.mb > 0);

const identitasOwner = db.prepare('SELECT username FROM users WHERE id = ?').get(ownerId).username;
const hapusOwner = await app.inject({
  method: 'POST', url: `/pengguna/${ownerId}/hapus`,
  payload: { konfirmasi: identitasOwner },
  headers: { cookie: cookieSuper },
});
cek('super admin bisa menghapus akun admin utama', String(hapusOwner.headers.location).includes('hapus'));

const sesudah = db.prepare(
  `SELECT (SELECT COUNT(*) FROM users WHERE id = ?) u,
          (SELECT COUNT(*) FROM transactions WHERE user_id = ?) tx,
          (SELECT COUNT(*) FROM courses WHERE user_id = ?) cr,
          (SELECT COUNT(*) FROM members WHERE user_id = ?) mb`
).get(ownerId, ownerId, ownerId);
cek('seluruh data akun utama terhapus',
  sesudah.u === 0 && sesudah.tx === 0 && sesudah.cr === 0 && sesudah.mb === 0,
  JSON.stringify(sesudah));

/* ------------------------------------------- tanpa izin */
const tamu = await app.inject({ method: 'POST', url: `/pengguna/${adminId}/hapus`, payload: { konfirmasi: 'admin' } });
cek('tamu tidak bisa menghapus akun', String(tamu.headers.location).includes('/login'));

const gagal = hasil.filter((r) => !r.ok).length;
console.log(`\n${gagal ? gagal + ' pemeriksaan gagal' : 'Semua pemeriksaan lulus'}.`);

// Basis data ditutup lebih dulu supaya berkas WAL ikut lepas dan folder
// sementara bisa dibuang dengan benar di Windows.
try {
  await app.close();
  db.close();
} catch {
  // Abaikan kesalahan saat menutup; yang penting pemeriksaan sudah selesai.
}
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Folder sementara tidak jadi masalah kalau gagal dihapus.
}
process.exit(gagal ? 1 : 0);
