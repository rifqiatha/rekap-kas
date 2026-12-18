/**
 * Uji latar beranda yang berkasnya hilang dari disk.
 *
 * Kasus ini pernah terjadi: baris `hero_media` masih menunjuk berkas yang
 * sudah terhapus, sehingga beranda menulis `<img>` ke berkas yang tidak ada
 * dan hasilnya cuma latar kosong tanpa penjelasan apa pun.
 *
 * Yang diperiksa:
 *   - `heroMedia()` melewati berkas yang hilang,
 *   - beranda memakai latar polos (bukan slideshow rusak) saat semua hilang,
 *   - menu Tampilan menandai berkas yang hilang supaya bisa diunggah ulang.
 *
 * Jalankan dengan `node scripts/test-hero-berkas-hilang.mjs` dari folder server.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-hero-hilang-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
await import('../src/seed.js');
const { pastikanAkunTes } = await import('./helper-akun-tes.mjs');
pastikanAkunTes(db);
const { buildApp } = await import('../src/app.js');
const { heroMedia, folderUnggahanAbs } = await import('../src/helpers.js');

const app = buildApp();
await app.ready();

const login = await app.inject({ method: 'POST', url: '/login', payload: { email: 'test@example.com', password: 'tes-kelas-2026' } });
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

const ownerId = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
/* Folder unggahan dari helper server, bukan path yang ditulis ulang, supaya
   ikut terarah ke sandbox saat UPLOADS_DIR diisi test-runner. */
const UPLOADS = folderUnggahanAbs();

// Satu berkas sungguhan di public/uploads supaya ada foto yang benar-benar
// bisa dirender, dan satu path yang sengaja menunjuk berkas yang tidak ada.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const namaNyata = 'uji-hero-berkas-hilang.png';
mkdirSync(UPLOADS, { recursive: true });
writeFileSync(join(UPLOADS, namaNyata), png);
const pathNyata = `uploads/${namaNyata}`;
const pathHilang = 'uploads/latar-hilang.png';

db.prepare('DELETE FROM hero_media WHERE user_id = ?').run(ownerId);
db.prepare('INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)')
  .run(ownerId, pathNyata, 'image/png', 'image', 0);
db.prepare('INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)')
  .run(ownerId, pathHilang, 'image/png', 'image', 1);

/* --- heroMedia hanya mengembalikan berkas yang ada --- */
const slide = heroMedia(ownerId);
cek('berkas hilang tidak jadi slide', !slide.some((m) => m.file_path === pathHilang));
cek('berkas yang ada tetap jadi slide', slide.some((m) => m.file_path === pathNyata));

const beranda = await app.inject({ method: 'GET', url: '/', headers: cookie ? { cookie } : {} });
cek('beranda tidak menulis berkas yang hilang', !beranda.body.includes(pathHilang));
cek('beranda menulis berkas yang ada', beranda.body.includes(pathNyata));
cek('beranda memakai slideshow', beranda.body.includes('data-lp-slide="0"'));

/* --- Kalau semua berkas hilang, beranda jatuh ke latar polos --- */
db.prepare('DELETE FROM hero_media WHERE user_id = ?').run(ownerId);
const semuaHilang = await app.inject({ method: 'GET', url: '/', headers: cookie ? { cookie } : {} });
cek('tidak ada slide yang menggantung', !semuaHilang.body.includes('data-lp-slide='));
cek('latar memakai warna polos', semuaHilang.body.includes('lp-bg lp-bg--solid'));

/* --- Menu Tampilan memberi tahu berkas yang hilang --- */
// Satu berkas yang ada (dipakai pratinjau efek) dan satu yang hilang.
db.prepare('INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)')
  .run(ownerId, pathNyata, 'image/png', 'image', 0);
db.prepare('INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)')
  .run(ownerId, pathHilang, 'image/png', 'image', 1);
const tampilan = await app.inject({ method: 'GET', url: '/tampilan', headers: cookie ? { cookie } : {} });
cek('halaman Tampilan terbuka', tampilan.statusCode === 200, String(tampilan.statusCode));
cek('berkas hilang ditandai', tampilan.body.includes('Berkas hilang'));
cek('ada penjelasan cara memperbaikinya', tampilan.body.includes('tidak bisa ditampilkan'));
cek('thumbnail rusak tidak dirender', !tampilan.body.includes(`<img src="/public/${pathHilang}"`));
cek('pratinjau efek memakai berkas yang ada', tampilan.body.includes(`src="/public/${pathNyata}"`));

/* --- Unggah foto baru saat masih ada baris rusak harus jadi latar utama --- */
const png2 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);
const kirim = async (url, payload) =>
  app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: typeof payload === 'string' ? payload : new URLSearchParams(payload).toString(),
  });

const sebelumUnggah = db.prepare('SELECT COUNT(*) AS n FROM hero_media WHERE user_id = ?').get(ownerId).n;
// Body dikirim sebagai string urlencoded, sama seperti formulir browser.
// Field diulang berkali-kali supaya sisi server menerimanya sebagai array.
const formHero = new URLSearchParams();
formHero.append('hero_data', `data:image/png;base64,${png2.toString('base64')}`);
const unggah = await kirim('/tampilan/hero', formHero.toString());
const sesudahUnggah = db.prepare('SELECT COUNT(*) AS n FROM hero_media WHERE user_id = ?').get(ownerId).n;
const barisBaru = db
  .prepare('SELECT file_path FROM hero_media WHERE user_id = ? AND file_path <> ? AND file_path <> ? ORDER BY id DESC LIMIT 1')
  .get(ownerId, pathNyata, pathHilang);
const pathBaru = barisBaru?.file_path ?? '';
cek('unggahan menambahkan satu latar', sesudahUnggah === sebelumUnggah + 1 && !!barisBaru,
  `status ${unggah.statusCode} lompat ke ${unggah.headers.location} baris ${sebelumUnggah}->${sesudahUnggah}`);
const heroPath = db.prepare('SELECT hero_path FROM users WHERE id = ?').get(ownerId).hero_path;
// Baris rusak ada di urutan paling depan, jadi latar utama tidak boleh menunjuknya.
cek('latar utama bukan berkas yang hilang', heroPath !== pathHilang, `dapat ${heroPath}`);
cek('latar utama menunjuk berkas yang ada', heroPath === pathNyata || heroPath === pathBaru, `dapat ${heroPath}`);
const setelahUnggah = await app.inject({ method: 'GET', url: '/', headers: { cookie } });
cek('beranda memakai foto yang baru diunggah', setelahUnggah.body.includes(pathBaru),
  `pathBaru=${pathBaru} halaman memuat ${setelahUnggah.body.length} karakter`);

/* --- Hapus satu latar: hero_path pindah ke berkas yang masih ada --- */
const idBaru = db.prepare('SELECT id FROM hero_media WHERE user_id = ? AND file_path = ?').get(ownerId, pathBaru).id;
await kirim(`/tampilan/hero/${idBaru}/hapus`, {});
const heroPathAkhir = db.prepare('SELECT hero_path FROM users WHERE id = ?').get(ownerId).hero_path;
cek('hero_path tidak menunjuk berkas yang sudah dihapus', heroPathAkhir !== pathBaru, `dapat ${heroPathAkhir}`);
cek('hero_path tidak menunjuk berkas yang hilang', heroPathAkhir !== pathHilang, `dapat ${heroPathAkhir}`);

await app.close();
// Folder sementara tidak dihapus: berkas basis data sering masih terkunci
// sesaat setelah proses selesai (EPERM di Windows). Yang penting berkas uji
// di public/uploads sudah dibersihkan.
// Berkas uji yang dibuat skrip ini dihapus lagi supaya folder unggahan asli
// tidak tertinggal berkas asing.
try {
  rmSync(join(UPLOADS, namaNyata), { force: true });
  if (pathBaru) rmSync(join(UPLOADS, pathBaru.replace(/^uploads[\\/]/, '')), { force: true });
} catch {
  // tidak fatal: berkas uji punya nama unik jadi tidak mengganggu.
}

if (gagal) {
  console.log(`\n${gagal} pemeriksaan gagal.`);
  process.exit(1);
}
console.log('\nSemua pemeriksaan lulus.');