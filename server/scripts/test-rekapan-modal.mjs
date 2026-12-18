/**
 * Uji halaman publik Rekapan Kelas (/rekapan): kartu angka membuka modal
 * berisi daftar lengkap, dan item yang sudah lewat lebih dari RIWAYAT_HARI
 * hari otomatis pindah ke bagian Riwayat.
 *
 * Jalankan dengan `node scripts/test-rekapan-modal.mjs` dari folder server.
 */
/* Impor paling atas: mengarahkan DB_PATH ke sandbox sebelum modul src mana pun
   ikut diimpor. */
import './persiapan-uji.mjs';
import { kapital, RIWAYAT_HARI } from '../src/helpers.js';
import { siapkanUji } from './persiapan-uji.mjs';

/* Versi lama skrip ini membaca server/data/app.db sungguhan tanpa mengisi data
   dulu, sehingga pengujiannya bergantung pada data kelas yang asli. */
const { db, app, cookie } = await siapkanUji();

const res = await app.inject({ method: 'GET', url: '/rekapan', headers: cookie ? { cookie } : {} });
const html = res.body;

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

const owner = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
const semester = db.prepare('SELECT id FROM semesters WHERE user_id = ? ORDER BY is_active DESC, number DESC LIMIT 1').get(owner);
const batas = `-${RIWAYAT_HARI}`;
const totalMatkul = db.prepare('SELECT COUNT(*) AS n FROM courses WHERE user_id = ? AND semester_id = ?').get(owner, semester?.id).n;
const totalBelum = db.prepare(`SELECT COUNT(*) AS n FROM assignments WHERE user_id = ? AND status <> 'selesai'
  AND (due_at IS NULL OR due_at >= date('now', ? || ' days'))`).get(owner, batas).n;
const totalSelesai = db.prepare('SELECT COUNT(*) AS n FROM assignments WHERE user_id = ? AND status = ?').get(owner, 'selesai').n;
const totalAgenda = db.prepare("SELECT COUNT(*) AS n FROM class_events WHERE user_id = ? AND starts_on >= date('now', ? || ' days')").get(owner, batas).n;
const totalCatatan = db.prepare(`SELECT COUNT(*) AS n FROM notes WHERE (user_id = ? OR user_id IS NULL)
  AND COALESCE(noted_on, substr(created_at,1,10)) >= date('now', ? || ' days')`).get(owner, batas).n;
const totalRiwayatTugas = db.prepare(`SELECT COUNT(*) AS n FROM assignments WHERE user_id = ? AND status <> 'selesai'
  AND due_at IS NOT NULL AND due_at < date('now', ? || ' days')`).get(owner, batas).n;
const totalRiwayatCatatan = db.prepare(`SELECT COUNT(*) AS n FROM notes WHERE (user_id = ? OR user_id IS NULL)
  AND COALESCE(noted_on, substr(created_at,1,10)) < date('now', ? || ' days')`).get(owner, batas).n;
const totalRiwayatAgenda = db.prepare("SELECT COUNT(*) AS n FROM class_events WHERE user_id = ? AND starts_on < date('now', ? || ' days')").get(owner, batas).n;
const totalRiwayat = totalRiwayatTugas + totalRiwayatCatatan + totalRiwayatAgenda;

/* --- Halaman terbuka tanpa perlu masuk --- */
cek('rekapan terbuka', res.statusCode === 200, String(res.statusCode));
const tamu = await app.inject({ method: 'GET', url: '/rekapan' });
cek('rekapan terbuka untuk publik', tamu.statusCode === 200, String(tamu.statusCode));

/* --- Tidak ada penanda render gagal --- */
cek('tidak ada "undefined"', !html.includes('undefined'));
cek('tidak ada "[object Object]"', !html.includes('[object Object]'));

/* --- Tautan lama ke administrasi sudah dihapus --- */
cek('tidak ada tautan /kegiatan/tugas', !html.includes('href="/kegiatan/tugas"'));
cek('tidak ada tautan /kegiatan/agenda', !html.includes('href="/kegiatan/agenda"'));
cek('tidak ada tautan /kegiatan/catatan', !html.includes('href="/kegiatan/catatan"'));

/* --- Kartu angka bisa diklik dan angkanya cocok dengan database --- */
const kartuModal = [
  ['Mata Kuliah Semester Ini', 'modal-matkul', totalMatkul, ''],
  ['Tugas Belum Selesai', 'modal-tugas-belum', totalBelum, 'lp-kpi__value--warn'],
  ['Sudah Selesai', 'modal-tugas-selesai', totalSelesai, 'lp-kpi__value--good'],
  ['Catatan Kelas', 'modal-catatan', totalCatatan, ''],
  ['Agenda Mendatang', 'modal-agenda', totalAgenda, ''],
  ['Riwayat', 'modal-riwayat', totalRiwayat, ''],
];
// Pasangan label + angka seperti yang dirender di dalam <button class="lp-kpi__card">
const isiKartu = new Map(
  [...html.matchAll(/<span class="lp-kpi__label">([^<]*)<\/span>\s*<span class="lp-kpi__value([^"]*)">([^<]*)<\/span>/g)]
    .map((m) => [m[1].trim(), { warna: m[2].trim(), angka: m[3].trim() }])
);
for (const [label, id, jumlah, warna] of kartuModal) {
  cek(`kartu "${label}" membuka ${id}`, html.includes(`data-lp-modal-open="${id}"`));
  cek(`dialog modal ${id} ada`, html.includes(`id="${id}"`));
  const kartu = isiKartu.get(label);
  cek(`kartu "${label}" menampilkan ${jumlah}`, kartu?.angka === String(jumlah), `dapat ${kartu?.angka}`);
  cek(`kartu "${label}" memakai warna ${warna || 'biasa'}`, (kartu?.warna || '') === warna);
}
cek('kartu tugas belum selesai berwarna merah', isiKartu.get('Tugas Belum Selesai')?.warna.includes('lp-kpi__value--warn'));
cek('ada enam kartu angka', isiKartu.size === 6);
cek('kartu angka memakai varian enam kolom', html.includes('lp-kpi lp-kpi--6'));

/* --- Tombol pada judul panel sudah dihapus (tombolnya pindah ke kartu) --- */
cek('tombol "Semua tugas" tidak ada lagi di panel', !html.includes('>Semua tugas</button>'));
cek('tombol "Rincian" tidak ada lagi di panel', !html.includes('>Rincian</button>'));
cek('tombol "Kelas agenda" tidak ada lagi di panel', !html.includes('>Kelas agenda</button>'));
cek('tombol "Semua catatan" tidak ada lagi di panel', !html.includes('>Semua catatan</button>'));
cek('modal terlambat yang yatim sudah dihapus', !html.includes('id="modal-tugas-terlambat"'));
cek('dialog modal-catatan ada', html.includes('id="modal-catatan"'));

/* --- Judul panel yang diharapkan tetap ada --- */
for (const judul of ['Tugas terdekat', 'Terlambat &amp; belum dikerjakan', 'Agenda mendatang', 'Catatan kelas terbaru', 'Jadwal hari ini']) {
  cek(`judul panel "${judul}" ada`, html.includes(judul));
}

/* --- Angka pada kartu dan judul modal harus sama, tidak menyesatkan --- */
cek('jumlah kartu = jumlah modal tugas belum', html.includes(`Semua Tugas Belum Selesai (${totalBelum})`), `harap ${totalBelum}`);
cek('jumlah kartu = jumlah modal tugas selesai', html.includes(`Tugas Sudah Selesai (${totalSelesai})`), `harap ${totalSelesai}`);
cek('jumlah kartu = jumlah modal agenda', html.includes(`Agenda Mendatang (${totalAgenda})`), `harap ${totalAgenda}`);
cek('jumlah kartu = jumlah modal catatan', html.includes(`Semua Catatan Kelas (${totalCatatan})`), `harap ${totalCatatan}`);
cek('jumlah kartu = jumlah modal mata kuliah', html.includes(`Mata Kuliah Semester Ini (${totalMatkul})`), `harap ${totalMatkul}`);

/* --- Isi modal memuat daftar penuh, bukan potongan --- */
const daftarTugasBelum = html.slice(html.indexOf('id="modal-tugas-belum"'));
cek('modal tugas memuat daftar baris', daftarTugasBelum.includes('lp-rows__item'));
cek('modal tugas menandai tanpa tenggat', daftarTugasBelum.includes('Tanpa tenggat'));

/* --- Kartu angka memakai <span> supaya valid di dalam <button> --- */
const bagianKartu = html.slice(html.indexOf('class="lp-kpi"'), html.indexOf('id="modal-matkul"'));
cek('kartu angka tidak memakai <p> di dalam <button>', !bagianKartu.includes('<p class="lp-kpi__'));

/* --- Aturan riwayat: item lewat > 14 hari keluar dari daftar aktif --- */
const batasHari = `-${RIWAYAT_HARI}`;
const judulTugasLama = db.prepare(`SELECT title FROM assignments WHERE user_id = ? AND status <> 'selesai'
  AND due_at IS NOT NULL AND due_at < date('now', ? || ' days') ORDER BY due_at DESC`).all(owner, batasHari);
const judulCatatanLama = db.prepare(`SELECT title FROM notes WHERE (user_id = ? OR user_id IS NULL)
  AND COALESCE(noted_on, substr(created_at,1,10)) < date('now', ? || ' days') ORDER BY noted_on DESC`).all(owner, batasHari);
const judulAgendaLama = db.prepare(`SELECT title FROM class_events WHERE user_id = ?
  AND starts_on < date('now', ? || ' days') ORDER BY starts_on DESC`).all(owner, batasHari);

const bagianRiwayat = html.slice(html.indexOf('id="modal-riwayat"'));
// Judul yang dirender sekarang dikapitalkan, jadi bandingkan setelah
// lewat kapital() supaya selaras dengan tampilan.
cek('modal riwayat menampilkan judul tugas lama', judulTugasLama.every((r) => bagianRiwayat.includes(kapital(r.title))));
cek('modal riwayat menampilkan judul catatan lama', judulCatatanLama.every((r) => bagianRiwayat.includes(kapital(r.title))));
cek('modal riwayat menampilkan judul agenda lama', judulAgendaLama.every((r) => bagianRiwayat.includes(kapital(r.title))));
cek('modal riwayat menyebut batas hari', bagianRiwayat.includes(`lebih dari ${RIWAYAT_HARI} hari`));
cek('jumlah kartu riwayat = total tiga kelompok', html.includes(`Riwayat Kelas (${totalRiwayat})`));

// Tugas lama tidak boleh muncul di kartu/modal "Tugas Belum Selesai".
const bagianTugasAktif = html.slice(html.indexOf('id="modal-tugas-belum"'), html.indexOf('id="modal-tugas-selesai"'));
cek('tugas lewat > 14 hari tidak ada di daftar aktif', judulTugasLama.every((r) => !bagianTugasAktif.includes(kapital(r.title))));
const bagianCatatanAktif = html.slice(html.indexOf('id="modal-catatan"'), html.indexOf('id="modal-riwayat"'));
cek('catatan lewat > 14 hari tidak ada di daftar aktif', judulCatatanLama.every((r) => !bagianCatatanAktif.includes(kapital(r.title))));
const bagianAgendaAktif = html.slice(html.indexOf('id="modal-agenda"'), html.indexOf('id="modal-catatan"'));
cek('agenda lewat > 14 hari tidak ada di daftar aktif', judulAgendaLama.every((r) => !bagianAgendaAktif.includes(kapital(r.title))));

/* --- Agenda yang baru lewat (masih dalam 14 hari) ditandai jelas --- */
const baruLewat = db.prepare(`SELECT title FROM class_events WHERE user_id = ?
  AND starts_on < date('now') AND starts_on >= date('now', ? || ' days')`).all(owner, batasHari);
cek('agenda yang baru lewat diberi tanda "Sudah lewat"', baruLewat.length === 0 || html.includes('Sudah lewat'));

/* --- Dashboard pengelola tidak ikut terpengaruh aturan 14 hari --- */
const admin = await app.inject({ method: 'GET', url: '/kegiatan', headers: cookie ? { cookie } : {} });
cek('dashboard pengelola terbuka', admin.statusCode === 200, String(admin.statusCode));
const judulTerlambatLama = db.prepare(`SELECT title FROM assignments WHERE user_id = ? AND status <> 'selesai'
  AND due_at IS NOT NULL AND due_at < date('now', ? || ' days') ORDER BY due_at DESC`).all(owner, batasHari)
  .map((r) => r.title);
cek('tugas lewat > 14 hari masih tampil di /kegiatan', judulTerlambatLama.every((t) => admin.body.includes(t)));
// Di halaman publik judul itu hanya boleh muncul di modal Riwayat.
const bagianRiwayatSaja = html.slice(html.indexOf('id="modal-riwayat"'));
cek('tugas lewat > 14 hari hanya muncul di modal Riwayat', judulTerlambatLama.every((t) => bagianRiwayatSaja.includes(kapital(t))));

/* --- Skrip penutup modal sudah disertakan --- */
cek('skrip modal daftar ada', html.includes('data-lp-modal-close'));

await app.close();

if (gagal) {
  console.log(`\n${gagal} pemeriksaan gagal.`);
  process.exit(1);
}
console.log('\nSemua pemeriksaan lulus.');
