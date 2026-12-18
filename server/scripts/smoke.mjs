/**
 * Uji asap: menyalakan aplikasi, memastikan setiap halaman terbuka (dengan dan
 * tanpa sesi), lalu mencoba satu alur tulis untuk modul kegiatan & keuangan.
 *
 * Jalankan dengan `node scripts/smoke.mjs` dari folder server.
 */
/* Impor paling atas: mengarahkan DB_PATH ke sandbox sebelum modul src mana pun
   ikut diimpor. */
import './persiapan-uji.mjs';
import { siapkanUji } from './persiapan-uji.mjs';

/* Database, seed, akun uji, dan aplikasi disiapkan di sini. Versi lama skrip
   ini membaca `server/data/app.db` sungguhan tanpa mengisi data dulu, jadi
   halamannya hanya benar kalau data kelas yang asli kebetulan ada. */
const { db, app } = await siapkanUji();

let gagal = 0;

function cek(label, res) {
  const ok = res.statusCode < 400;
  if (!ok) gagal += 1;
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${res.statusCode} ${label}`);
  if (!ok) console.log(String(res.payload ? JSON.stringify(res.payload) : res.body).slice(0, 500));
  return ok;
}

async function get(url, cookie) {
  return app.inject({ method: 'GET', url, headers: cookie ? { cookie } : {} });
}

async function post(url, payload, cookie) {
  return app.inject({ method: 'POST', url, payload, headers: cookie ? { cookie } : {} });
}

/* ------------------------------------------------------------ tanpa sesi */

for (const path of [
  '/login', '/kegiatan', '/kegiatan/jadwal', '/kegiatan/tugas', '/kegiatan/catatan',
  '/kegiatan/agenda', '/kegiatan/kalender', '/keuangan', '/keuangan/transaksi',
  '/keuangan/iuran', '/keuangan/rebutan', '/keuangan/anggaran', '/keuangan/laporan', '/rekap',
]) {
  cek(`tanpa sesi ${path}`, await get(path));
}

/* -------------------------------------------------------------- dengan sesi */

const login = await post('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login', login);
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];

if (!cookie) {
  console.log('Login gagal, uji tulis dilewati.');
  await app.close();
  process.exit(1);
}

const course = db.prepare('SELECT id FROM courses ORDER BY id LIMIT 1').get();
const assignment = db.prepare('SELECT id FROM assignments ORDER BY id LIMIT 1').get();

for (const path of [
  `/kegiatan/matakuliah/${course.id}`,
  `/kegiatan/tugas/${assignment.id}`,
  '/dashboard', '/transaksi', '/anggota', '/iuran', '/kas', '/pengguna', '/tampilan',
]) {
  cek(`dengan sesi ${path}`, await get(path, cookie));
}

/* ------------------------------------------------------- alur tulis */

cek('buat tugas', await post('/kegiatan/tugas', {
  course_id: String(course.id), title: 'Tugas dari smoke test',
  due_at: '2026-12-01', priority: 'tinggi', status: 'belum',
}, cookie));

cek('ubah status tugas', await post(`/kegiatan/tugas/${assignment.id}/status`, {
  status: 'dikerjakan', back: '/kegiatan/tugas',
}, cookie));

cek('tambah catatan tugas', await post(`/kegiatan/tugas/${assignment.id}/catatan`, {
  title: 'Catatan smoke test', body: 'Isi catatan', kind: 'rixikan',
}, cookie));

cek('tambah agenda', await post('/kegiatan/agenda', {
  title: 'Agenda smoke test', kind: 'rapat', starts_on: '2026-12-02',
}, cookie));

cek('catat transaksi', await post('/keuangan/transaksi', {
  type: 'in', amount: 'Rp 12.500', category_id: '1', note: 'Transaksi smoke test',
}, cookie));

cek('catat pembayaran iuran', await post('/keuangan/iuran/bayar', {
  member_id: '1', amount: '25.000', period: '2026-11',
}, cookie));

cek('buat rebutan', await post('/keuangan/rebutan', {
  title: 'Rebutan smoke test', total_amount: '40000', member_ids: '1,2',
}, cookie));

cek('buat rebutan porsi khusus', await post('/keuangan/rebutan', {
  title: 'Rebutan porsi khusus', total_amount: '40000', member_ids: '1,2',
  split_method: 'custom', custom: { 1: '30000' },
}, cookie));

cek('buat anggaran', await post('/keuangan/anggaran', {
  category_id: '1', amount: '100000', period: '2026-11',
}, cookie));

cek('logout', await post('/logout', {}, cookie));

/* --- bersihkan data uji --- */
db.prepare("DELETE FROM assignment_notes WHERE title = 'Catatan smoke test'").run();
db.prepare('DELETE FROM assignments WHERE title = ?').run('Tugas dari smoke test');
db.prepare('DELETE FROM class_events WHERE title = ?').run('Agenda smoke test');
db.prepare('DELETE FROM transactions WHERE note = ?').run('Transaksi smoke test');
db.prepare('DELETE FROM shared_expenses WHERE title = ?').run('Rebutan smoke test');
db.prepare('DELETE FROM shared_expenses WHERE title = ?').run('Rebutan porsi khusus');
db.prepare('DELETE FROM budgets WHERE period = ?').run('2026-11');

await app.close();
console.log(gagal ? `\n${gagal} halaman gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);