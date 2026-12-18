/**
 * Uji hak akses: peran, pembatasan per izin, status akun, dan unggah logo.
 *
 * Jalankan dengan `node scripts/test-izin.mjs` dari folder server.
 */
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-izin-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { permissionsFor, can, permissionFlags } = await import('../src/permissions.js');
const { folderUnggahanAbs } = await import('../src/helpers.js');
const { runMigrations } = await import('../src/migrations.js');

runMigrations(db);

const bcrypt = (await import('bcryptjs')).default;
const hash = await bcrypt.hash('rahasia123', 10);

const adminId = Number(db
  .prepare('INSERT INTO users (name, email, password, role, mode) VALUES (?,?,?,?,?)')
  .run('Admin', 'admin@test.local', hash, 'admin', 'admin').lastInsertRowid);

const bendaharaId = Number(db
  .prepare('INSERT INTO users (name, email, password, role, mode) VALUES (?,?,?,?,?)')
  .run('Bendahara', 'bendahara@test.local', hash, 'bendahara', 'anggota').lastInsertRowid);

const anggotaId = Number(db
  .prepare('INSERT INTO users (name, email, password, role, mode) VALUES (?,?,?,?,?)')
  .run('Anggota', 'anggota@test.local', hash, 'anggota', 'anggota').lastInsertRowid);

const app = buildApp();
await app.ready();

const hasil = [];
function cek(label, ok, detail = '') {
  hasil.push({ label, ok });
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' — ' + detail : ''}`);
}

async function masuk(email) {
  const res = await app.inject({ method: 'POST', url: '/login', payload: { email, password: 'rahasia123' } });
  return String(res.headers['set-cookie'] || '').split(';')[0];
}

/* ------------------------------------------------- model izin (unit) */
cek('admin punya semua izin', can({ role: 'admin' }, 'pengguna.kelola') && can({ role: 'admin' }, 'iuran.kelola'));
cek('bendahara boleh iuran, tidak boleh kelola akun', can({ role: 'bendahara' }, 'iuran.kelola') && !can({ role: 'bendahara' }, 'pengguna.kelola'));
cek('anggota hanya boleh melihat', can({ role: 'anggota' }, 'kegiatan.lihat') && !can({ role: 'anggota' }, 'tugas.kelola'));
cek('izin khusus menambah paket peran',
  can({ role: 'bendahara', permissions: JSON.stringify(['agenda.kelola']) }, 'agenda.kelola'));
cek('izin tak dikenal diabaikan',
  !can({ role: 'anggota', permissions: JSON.stringify(['hapus.semua']) }, 'hapus.semua'));
cek('peran tak dikenal jadi anggota', permissionsFor({ role: 'tahu_bot' })['jadwal.kelola'] === false);
cek('tamu punya flag lihat saja',
  permissionFlags(null).kegiatanLihat === true && permissionFlags(null).tugasKelola === false);

/* ------------------------------------------------------------- login */
const cookieAdmin = await masuk('admin@test.local');
const cookieBendahara = await masuk('bendahara@test.local');
const cookieAnggota = await masuk('anggota@test.local');
cek('tiga akun berhasil masuk', !!cookieAdmin && !!cookieBendahara && !!cookieAnggota);

/* ------------------------------------------------- pembatasan akses */
const kasOlehBendahara = await app.inject({
  method: 'POST', url: '/keuangan/transaksi',
  payload: { type: 'in', amount: '25000', category: 'Iuran Kelas' },
  headers: { cookie: cookieBendahara },
});
cek('bendahara boleh mencatat kas', kasOlehBendahara.statusCode === 302
  && !String(kasOlehBendahara.headers.location).includes('gagal'));

const kasOlehAnggota = await app.inject({
  method: 'POST', url: '/keuangan/transaksi',
  payload: { type: 'in', amount: '25000', category: 'Iuran Kelas' },
  headers: { cookie: cookieAnggota },
});
cek('anggota ditolak saat mencatat kas', String(kasOlehAnggota.headers.location).includes('gagal'),
  kasOlehAnggota.headers.location);

const tugasOlehBendahara = await app.inject({
  method: 'POST', url: '/kegiatan/tugas',
  payload: { title: 'Tanpa izin' },
  headers: { cookie: cookieBendahara },
});
cek('bendahara ditolak saat menambah tugas', String(tugasOlehBendahara.headers.location).includes('gagal'));

const halamanPengguna = await app.inject({ method: 'GET', url: '/pengguna', headers: { cookie: cookieAnggota } });
cek('anggota tidak bisa membuka halaman akun', String(halamanPengguna.headers.location).includes('kegiatan'),
  halamanPengguna.headers.location);

const halamanPenggunaAdmin = await app.inject({ method: 'GET', url: '/pengguna', headers: { cookie: cookieAdmin } });
cek('admin bisa membuka halaman akun', halamanPenggunaAdmin.statusCode === 200);

/* -------------------------------------- tampilan ikut hak akses */
const iuranAnggota = await app.inject({ method: 'GET', url: '/keuangan/iuran', headers: { cookie: cookieAnggota } });
cek('halaman rekap terbuka untuk anggota', iuranAnggota.statusCode === 200);
cek('form pembayaran disembunyikan untuk anggota', !iuranAnggota.body.includes('Catat pembayaran'));

const iuranBendahara = await app.inject({ method: 'GET', url: '/keuangan/iuran', headers: { cookie: cookieBendahara } });
cek('form pembayaran muncul untuk bendahara', iuranBendahara.body.includes('Catat pembayaran'));

/* ----------------------------------------- kelola akun oleh admin */
const buatAkun = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Sekretaris', email: 'sek@test.local', password: 'rahasia123', role: 'anggota', permissions: ['kegiatan.lihat', 'agenda.kelola'] },
  headers: { cookie: cookieAdmin },
});
cek('admin bisa menambah akun', buatAkun.statusCode === 302);
const sekretaris = db.prepare('SELECT * FROM users WHERE email = ?').get('sek@test.local');
cek('akun baru menyimpan izin khusus', !!sekretaris && can(sekretaris, 'agenda.kelola') && !can(sekretaris, 'tugas.kelola'));

const emailBentrok = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Duplikat', email: 'sek@test.local', role: 'anggota' },
  headers: { cookie: cookieAdmin },
});
cek('email ganda ditolak', String(emailBentrok.headers.location).includes('gagal'));

/* --------------------------------- masuk dengan email atau username */
const tanpaEmail = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Tanpa Email', username: 'tanpaemail', password: 'a', role: 'anggota' },
  headers: { cookie: cookieAdmin },
});
cek('admin bisa membuat akun tanpa email', tanpaEmail.statusCode === 302 &&
  String(tanpaEmail.headers.location).includes('tersimpan'));
const akunTanpaEmail = db.prepare('SELECT * FROM users WHERE username = ?').get('tanpaemail');
cek('akun tanpa email menyimpan email kosong', !!akunTanpaEmail && !akunTanpaEmail.email);

const masukUsername = await app.inject({
  method: 'POST', url: '/login', payload: { identifier: 'tanpaemail', password: 'a' },
});
cek('bisa masuk memakai username', String(masukUsername.headers.location ?? '') === '/kegiatan');

const masukEmail = await app.inject({
  method: 'POST', url: '/login', payload: { identifier: 'sek@test.local', password: 'rahasia123' },
});
cek('bisa masuk memakai email', String(masukEmail.headers.location ?? '') === '/kegiatan');

// Password tanpa batas panjang/karakter: satu huruf saja harus bisa dipakai.
const passwordPendek = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Pendek', username: 'pendek', password: 'x', role: 'anggota' },
  headers: { cookie: cookieAdmin },
});
const akunPendek = db.prepare('SELECT * FROM users WHERE username = ?').get('pendek');
cek('password pendek tersimpan utuh', passwordPendek.statusCode === 302 && !!akunPendek);
const masukPendek = await app.inject({
  method: 'POST', url: '/login', payload: { identifier: 'pendek', password: 'x' },
});
cek('password pendek bisa dipakai masuk', String(masukPendek.headers.location ?? '') === '/kegiatan');

const tanpaKeduanya = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Kosong', password: 'rahasia123', role: 'anggota' },
  headers: { cookie: cookieAdmin },
});
cek('akun tanpa email dan username ditolak',
  String(tanpaKeduanya.headers.location).includes('gagal') &&
  !db.prepare('SELECT id FROM users WHERE name = ?').get('Kosong'));

const usernameBentrok = await app.inject({
  method: 'POST', url: '/pengguna',
  payload: { name: 'Duplikat Username', username: 'tanpaemail', role: 'anggota' },
  headers: { cookie: cookieAdmin },
});
cek('username ganda ditolak', String(usernameBentrok.headers.location).includes('gagal'));

// Admin boleh mengosongkan email asalkan username masih ada.
const kosongkanEmail = await app.inject({
  method: 'POST', url: `/pengguna/${akunTanpaEmail.id}`,
  payload: { name: 'Tanpa Email', username: 'tanpaemail', email: '', is_active: '1' },
  headers: { cookie: cookieAdmin },
});
const setelahKosong = db.prepare('SELECT email, username FROM users WHERE id = ?').get(akunTanpaEmail.id);
cek('email bisa dikosongkan saat username terisi',
  String(kosongkanEmail.headers.location).includes('terimpan') && !setelahKosong.email && setelahKosong.username === 'tanpaemail');

/* ------------------------------------------------ status akun aktif */
db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(anggotaId);
const loginNonaktif = await app.inject({
  method: 'POST', url: '/login', payload: { email: 'anggota@test.local', password: 'rahasia123' },
});
/* Halaman masuk sengaja tidak membedakan "password salah" dari "akun
   nonaktif", jadi yang dicek hanya hasilnya: tidak boleh berhasil masuk. */
cek(
  'akun nonaktif tidak bisa masuk',
  loginNonaktif.statusCode === 200 &&
    !String(loginNonaktif.headers.location ?? '').startsWith('/kegiatan') &&
    loginNonaktif.body.includes('Email/username atau password salah')
);
db.prepare('UPDATE users SET is_active = 1 WHERE id = ?').run(anggotaId);

/* --------------------------------------------------------- logo */
const kandidat = await masuk('bendahara@test.local');
const tolakLogo = await app.inject({
  method: 'POST', url: '/tampilan/logo',
  payload: { logo_data: 'data:text/plain;base64,aGVsbG8=' },
  headers: { cookie: kandidat },
});
cek('bendahara tidak boleh mengubah logo', String(tolakLogo.headers.location).includes('gagal'));

const pngPalsu = `data:image/png;base64,${Buffer.from('bukan gambar sungguhan').toString('base64')}`;
const unggahLogo = await app.inject({
  method: 'POST', url: '/tampilan/logo',
  payload: { logo_data: pngPalsu },
  headers: { cookie: cookieAdmin },
});
const adaLogo = db.prepare('SELECT logo_path FROM users WHERE id = ?').get(adminId);
cek('admin bisa mengunggah logo', !!adaLogo?.logo_path, adaLogo?.logo_path ?? '(kosong)');
cek('berkas logo tersimpan', adaLogo?.logo_path ? existsSync(join(folderUnggahanAbs(), adaLogo.logo_path.replace(/^uploads[\\/]/, ''))) : false);

/* --------------------------------- berkas besar tanpa batas ukuran */
const besar = Buffer.alloc(5 * 1024 * 1024, 7).toString('base64');
const unggahBesar = await app.inject({
  method: 'POST', url: '/tampilan/hero',
  payload: { hero_data: `data:image/png;base64,${besar}` },
  headers: { cookie: cookieAdmin },
});
const hero = db.prepare('SELECT hero_path FROM users WHERE id = ?').get(adminId);
cek('berkas 5 MB diterima', unggahBesar.statusCode === 302 && !!hero?.hero_path, hero?.hero_path ?? '(kosong)');
if (hero?.hero_path) {
  const stat = statSync(join(folderUnggahanAbs(), hero.hero_path.replace(/^uploads[\\/]/, '')));
  cek('ukuran berkas utuh', stat.size === 5 * 1024 * 1024, `${Math.round(stat.size / 1024 / 1024)} MB`);
}

/* -------------------------------------------------- jenis berkas font */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>`;
const unggahSvg = await app.inject({
  method: 'POST', url: '/tampilan/logo',
  payload: { logo_data: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` },
  headers: { cookie: cookieAdmin },
});
cek('svg (logo vektor) diterima', String(unggahSvg.headers.location).includes('tersimpan'), unggahSvg.headers.location);

const unggahFont = await app.inject({
  method: 'POST', url: '/tampilan/logo',
  payload: { logo_data: `data:font/woff2;base64,${Buffer.from('wOF2').toString('base64')}` },
  headers: { cookie: cookieAdmin },
});
cek('berkas font diterima', String(unggahFont.headers.location).includes('tersimpan'), unggahFont.headers.location);

const unggahLain = await app.inject({
  method: 'POST', url: '/tampilan/logo',
  payload: { logo_data: 'data:application/zip;base64,UEsDBAo=' },
  headers: { cookie: cookieAdmin },
});
cek('jenis tidak didukung ditolak', String(unggahLain.headers.location).includes('gagal'), unggahLain.headers.location);

const halamanTampilan = await app.inject({ method: 'GET', url: '/tampilan', headers: { cookie: cookieAdmin } });
cek('pratinjau logo tampil di halaman tampilan',
  halamanTampilan.statusCode === 200 && halamanTampilan.body.includes('Logo kelas'),
  `${halamanTampilan.statusCode}`);

const hapusLogo = await app.inject({ method: 'POST', url: '/tampilan/logo/hapus', headers: { cookie: cookieAdmin } });
const setelahHapus = db.prepare('SELECT logo_path FROM users WHERE id = ?').get(adminId);
cek('logo bisa dihapus', !setelahHapus?.logo_path && String(hapusLogo.headers.location).includes('hapus'));

const hapusHero = await app.inject({ method: 'POST', url: '/tampilan/hero/hapus', headers: { cookie: cookieAdmin } });
cek('latar bisa dihapus', !db.prepare('SELECT hero_path FROM users WHERE id = ?').get(adminId)?.hero_path
  && String(hapusHero.headers.location).includes('hapus'));

app.close();
db.close();
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Di Windows folder sementara kadang masih terkunci; membiarkannya tidak fatal.
}

const gagal = hasil.filter((h) => !h.ok);
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);