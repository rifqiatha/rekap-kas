/**
 * Uji singkat latar beranda yang bisa banyak.
 *
 * Alurnya: login sebagai admin, unggah dua berkas sekaligus, pastikan keduanya
 * muncul di beranda, hapus satu per satu, lalu kosongkan seluruhnya.
 *
 * Uji ini MEUBAH data latar, jadi ia menyimpan daftar latar yang ada sebelum
 * dijalankan lalu memulihkannya di akhir. Jalankan hanya pada basis data
 * pengembangan: `npm run test:hero`.
 */

const BASE = process.env.BASE || 'http://127.0.0.1:3000';

const png1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const png2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QzwAEjDAG5wIBqkbBBIAAAAASUVORK5CYII=';

let cookie = '';

async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    redirect: 'manual',
    headers: { ...(options.headers || {}), ...(cookie ? { cookie } : {}) },
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const pair = c.split(';')[0];
    if (pair.startsWith('sessionId=')) cookie = pair;
  }
  return res;
}

async function kirim(path, fields) {
  // Field diulang berkali-kali supaya sisi server menerimanya sebagai array,
  // sama seperti formulir browser yang punya banyak input bernama hero_data.
  // (URLSearchParams akan menggabungkan array menjadi satu nilai berkoma.)
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(fields)) {
    for (const v of Array.isArray(values) ? values : [values]) params.append(key, v);
  }
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
}

/** Jumlah kartu thumbnail latar di halaman Tampilan. */
function kartuLatar(html) {
  return (html.match(/object-cover rounded-lg shrink-0/g) || []).length;
}

/** Jumlah slide yang benar-benar dirender di beranda (bukan penyebut di JS). */
function slideBeranda(html) {
  return (html.match(/class="lp-bg__media" data-lp-slide="\d+"/g) || []).length;
}

let gagal = 0;
function cek(nama, syarat) {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama);
    gagal += 1;
  }
}

await kirim('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login berhasil', cookie !== '');

// Simpan semua latar yang ada supaya bisa dipulihkan di akhir. Berkasnya ikut
// disalin ke folder sementara: langkah "hapus semua" di bawah benar-benar
// menghapus berkas dari public/uploads, jadi tanpa cadangan ini foto asli
// pemilik hilang permanen.
const { default: db } = await import('../src/db.js');
const ownerId = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
const snapshot = db
  .prepare('SELECT file_path, mime_type, kind, order_no FROM hero_media WHERE user_id = ? ORDER BY order_no, id')
  .all(ownerId);
console.log('     latar tersimpan:', snapshot.map((m) => m.file_path));

const { mkdtempSync, copyFileSync, existsSync, mkdirSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { dirname, join } = await import('node:path');
const { fileURLToPath } = await import('node:url');
const { folderUnggahanAbs } = await import('../src/helpers.js');
/* Folder unggahan dari helper server, bukan path yang ditulis ulang, supaya
   skrip ini tidak pernah menyentuh folder foto asli. */
const UPLOADS = folderUnggahanAbs();
const cadangan = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-hero-'));
for (const m of snapshot) {
  const asal = join(UPLOADS, m.file_path.replace(/^uploads[\\/]/, ''));
  if (existsSync(asal)) copyFileSync(asal, join(cadangan, m.file_path.replace(/^uploads[\\/]/, '')));
}

// Bersihkan supaya kondisi awal uji pasti kosong.
await kirim('/tampilan/hero/hapus', {});

// Dua berkas dikirim pada field bernama sama; sisi server mengumpulkan
// semuanya menjadi satu daftar.
await kirim('/tampilan/hero', { hero_data: [png1, png2] });

let html = await (await request('/tampilan')).text();
cek('dua latar tercatat', kartuLatar(html) === 2);
cek('lencana latar utama ada', html.includes('Latar utama'));

let beranda = await (await request('/')).text();
cek('beranda menampilkan dua slide', slideBeranda(beranda) === 2);

// Hapus satu, sisanya harus tetap ada dan jadi latar utama.
const id = html.match(/action="\/tampilan\/hero\/(\d+)\/hapus"/)?.[1];
cek('ada id latar untuk dihapus', !!id);
if (id) {
  await kirim(`/tampilan/hero/${id}/hapus`, {});
  html = await (await request('/tampilan')).text();
  cek('satu latar terhapus', kartuLatar(html) === 1);
  beranda = await (await request('/')).text();
  cek('satu slide tersisa di beranda', slideBeranda(beranda) === 1);
}

// Kosongkan semuanya.
await kirim('/tampilan/hero/hapus', {});
html = await (await request('/tampilan')).text();
cek('tampilan kosong setelah hapus semua', kartuLatar(html) === 0);
beranda = await (await request('/')).text();
cek('tidak ada slide di beranda', slideBeranda(beranda) === 0);

// Pulihkan latar seperti semula: berkasnya disalin kembali dari cadangan,
// lalu didaftarkan ulang di basis data.
for (const m of snapshot) {
  const nama = m.file_path.replace(/^uploads[\\/]/, '');
  const cadanganBerkas = join(cadangan, nama);
  if (existsSync(cadanganBerkas)) {
    mkdirSync(join(UPLOADS, dirname(nama)), { recursive: true });
    copyFileSync(cadanganBerkas, join(UPLOADS, nama));
  }
  if (!db.prepare('SELECT id FROM hero_media WHERE user_id = ? AND file_path = ?').get(ownerId, m.file_path)) {
    db.prepare(
      'INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)'
    ).run(ownerId, m.file_path, m.mime_type, m.kind, m.order_no);
  }
}
rmSync(cadangan, { recursive: true, force: true });
db.prepare('UPDATE users SET hero_path = ? WHERE id = ?').run(snapshot[0]?.file_path ?? null, ownerId);

html = await (await request('/tampilan')).text();
cek('latar awal dipulihkan', kartuLatar(html) === snapshot.length);
cek('berkas latar awal ada kembali di disk',
  snapshot.every((m) => existsSync(join(UPLOADS, m.file_path.replace(/^uploads[\\/]/, '')))));

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);
