/**
 * Uji halaman publik Rekap Keuangan (/rekap-keuangan): angka pada enam kartu
 * harus sama dengan hasil hitungan di database, tiap kartu membuka modalnya,
 * dan grafik arus kas menampilkan label bulan yang terbaca.
 *
 * Jalankan dengan `node scripts/test-rekap-keuangan.mjs` dari folder server.
 */
/* Impor paling atas: berkas ini mengarahkan DB_PATH ke sandbox lebih dulu,
   sebelum `src/helpers.js` (dan `src/db.js` di baliknya) ikut diimpor. */
import './persiapan-uji.mjs';
import { readFileSync } from 'node:fs';
import {
  duesOutstanding,
  financeByCategory,
  financeHighlights,
  financeSummary,
  monthlyCashflow,
  rupiah,
  sharedExpenses,
  toPeriod,
} from '../src/helpers.js';
import { siapkanUji } from './persiapan-uji.mjs';

/* Database, seed, aplikasi, dan sesi uji disiapkan berurutan. Versi lama skrip
   ini membaca `server/data/app.db` sungguhan, sehingga halamannya hanya
   terisi kalau data kelas yang asli kebetulan ada — pengujiannya bergantung
   pada data nyata dan bisa ikut berubah kalau datanya berubah. */
const { db, app, cookie } = await siapkanUji();

const res = await app.inject({ method: 'GET', url: '/rekap-keuangan', headers: cookie ? { cookie } : {} });
const html = res.body;

/* Samakan dengan `kapital()` yang dipakai view: huruf pertama tiap kata
   jadi huruf besar. Dipakai untuk mencocokkan nama anggota di tabel. */
const kapitalNama = (teks) =>
  String(teks ?? '').replace(/(^|[\s(\-–—/])([a-zà-öø-ÿ])/g, (m, s, h) => s + h.toUpperCase());

/* Sumber CSS bersama halaman publik. Aturan gaya dibaca dari berkas ini,
   bukan dari HTML hasil render, karena ukuran hanya bisa dinilai dari CSS. */
const cssLpHead = readFileSync(new URL('../views/partials/lp-head.ejs', import.meta.url), 'utf8');

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

const owner = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
/* Halaman selalu soal satu dana (dana utama kalau tidak ada ?dana=), jadi
   semua angka pembanding di bawah juga dihitung untuk dana yang sama. */
const fund = db.prepare('SELECT * FROM funds WHERE user_id = ? ORDER BY is_default DESC, id LIMIT 1').get(owner);
const fundSql = fund.is_default ? '(x.fund_id IS NULL OR x.fund_id = ?)' : 'x.fund_id = ?';

const total = financeSummary(owner, null, fund);
const bulanIni = financeSummary(owner, toPeriod(), fund);
const sorotan = financeHighlights(owner, fund);
const arus = monthlyCashflow(owner, 6, fund);

const anggota = db
  .prepare(`SELECT m.*,
              (SELECT COALESCE(SUM(amount), 0) FROM member_payments p
                WHERE p.member_id = m.id AND ${fundSql.replaceAll('x', 'p')}) AS terbayar,
              COALESCE((SELECT d.amount FROM dues d
                         WHERE d.member_id = m.id AND d.user_id = m.user_id AND ${fundSql.replaceAll('x', 'd')}
                         ORDER BY d.period DESC, d.id DESC LIMIT 1), 0) AS target_dana
            FROM members m WHERE m.user_id = ? ORDER BY m.name`)
  .all(fund.id, fund.id, owner)
  .map((m) => ({ ...m, target: m.target_dana || m.target_amount || 0 }));
const target = anggota.reduce((a, m) => a + m.target, 0);
const terbayar = anggota.reduce((a, m) => a + (m.terbayar || 0), 0);
const persen = target > 0 ? Math.min(100, Math.round((terbayar / target) * 100)) : 0;

/* --- Halaman terbuka, termasuk untuk tamu --- */
cek('rekap keuangan terbuka', res.statusCode === 200, String(res.statusCode));
const tamu = await app.inject({ method: 'GET', url: '/rekap-keuangan' });
cek('rekap keuangan terbuka untuk publik', tamu.statusCode === 200, String(tamu.statusCode));

/* --- Tidak ada penanda render gagal --- */
cek('tidak ada "undefined"', !html.includes('undefined'));
cek('tidak ada "[object Object]"', !html.includes('[object Object]'));
cek('tidak ada "NaN"', !html.includes('NaN'));

/* --- Enam kartu angka, masing-masing membuka modalnya --- */
const kartuModal = [
  ['Saldo Kas', 'modal-saldo', rupiah(total.saldo), 'lp-kpi__value--good'],
  ['Total Masuk', 'modal-masuk', rupiah(total.masuk), ''],
  ['Total Keluar', 'modal-keluar', rupiah(total.keluar), 'lp-kpi__value--warn'],
  ['Iuran Belum Lunas', 'modal-tunggakan', rupiah(sorotan.dues_outstanding_total), 'lp-kpi__value--warn'],
  ['Rebutan Belum Dibayar', 'modal-rebutan', rupiah(sorotan.shared_outstanding_total), ''],
  ['Progres Iuran', 'modal-progres', `${persen}%`, ''],
];
// Pasangan label + angka seperti yang dirender di dalam <button class="lp-kpi__card">
const isiKartu = new Map(
  [...html.matchAll(/<span class="lp-kpi__label">([^<]*)<\/span>\s*<span class="lp-kpi__value([^"]*)">([^<]*)<\/span>/g)]
    .map((m) => [m[1].trim(), { warna: m[2].trim(), angka: m[3].trim() }])
);
for (const [label, id, angka, warna] of kartuModal) {
  cek(`kartu "${label}" membuka ${id}`, html.includes(`data-lp-modal-open="${id}"`));
  cek(`dialog modal ${id} ada`, html.includes(`id="${id}"`));
  const kartu = isiKartu.get(label);
  cek(`kartu "${label}" menampilkan ${angka}`, kartu?.angka === angka, `dapat ${kartu?.angka}`);
  cek(`kartu "${label}" memakai warna ${warna || 'biasa'}`, (kartu?.warna || '') === warna);
}
cek('ada enam kartu angka', isiKartu.size === 6, `dapat ${isiKartu.size}`);
cek('kartu angka memakai varian enam kolom', html.includes('lp-kpi lp-kpi--6'));

/* --- Angka kas di modal rincian sama dengan angka di kartu --- */
// Tiap dialog dipotong dari awal till-nya sampai dialog berikutnya supaya
// pemeriksaan angka tidak ikut considers bagian halaman lain.
const potongModal = (id, berikutnya) =>
  html.slice(html.indexOf(`id="${id}"`), html.indexOf(`id="${berikutnya}"`));
const bagianSaldo = potongModal('modal-saldo', 'modal-masuk');
const bagianMasuk = potongModal('modal-masuk', 'modal-keluar');
cek('modal saldo menghitung setoran anggota', bagianSaldo.includes('Setoran anggota') && bagianSaldo.includes(rupiah(total.setoran)));
cek('modal saldo menghitung pemasukan lain', bagianSaldo.includes('Pemasukan lain') && bagianSaldo.includes(rupiah(total.kasMasuk)));
cek('modal saldo menampilkan saldo akhir', bagianSaldo.includes('Saldo berjalan') && bagianSaldo.includes(rupiah(total.saldo)));
cek('modal masuk menampilkan total masuk', bagianMasuk.includes('Total masuk') && bagianMasuk.includes(rupiah(total.masuk)));
cek('modal masuk menyebut angka bulan ini', bagianMasuk.includes(`Bulan ini ${rupiah(bulanIni.masuk)}`));
cek('saldo = setoran + kasMasuk − keluar', total.saldo === total.setoran + total.kasMasuk - total.keluar);
cek('total masuk = setoran + kasMasuk', total.masuk === total.setoran + total.kasMasuk);

/* --- Rincian per kategori memakai periode bulan ini --- */
const kategoriMasuk = financeByCategory(owner, 'in', toPeriod(), fund);
const kategoriKeluar = financeByCategory(owner, 'out', toPeriod(), fund);
for (const c of kategoriMasuk) {
  cek(`kategori masuk "${c.label}" tampil di modal`, html.includes(`${rupiah(c.total)}`));
}
cek('total kategori keluar = pengeluaran bulan ini', kategoriKeluar.reduce((a, c) => a + c.total, 0) === bulanIni.keluar,
  `kategori ${kategoriKeluar.reduce((a, c) => a + c.total, 0)} vs bulan ini ${bulanIni.keluar}`);

/* --- Tunggakan & rebutan --- */
const tunggakan = duesOutstanding(owner, fund);
cek('jumlah anggota bertunggakan sesuai', html.includes(`${tunggakan.length} anggota · total ${rupiah(sorotan.dues_outstanding_total)}`)
  || tunggakan.length === 0);
cek('tunggakan berurutan dari yang terbesar', tunggakan.every((d, i) => i === 0 || tunggakan[i - 1].sisa >= d.sisa));
const rebutan = sharedExpenses(owner, { limit: 20 }).filter((e) => e.outstanding > 0);
/* Judul rebutan ditulis dengan `kapital()`, jadi pencocokan tidak boleh
   membedakan huruf besar-kecil. */
cek('semua rebutan yang belum lunas punya modal',
  rebutan.every((e) => html.toLowerCase().includes(kapitalNama(e.title).toLowerCase())),
  rebutan.filter((e) => !html.toLowerCase().includes(kapitalNama(e.title).toLowerCase())).map((e) => e.title).join(', '));

/* --- Grafik arus kas: label bulan terbaca & batang nol tidak digambar --- */
const labelBulan = [...html.matchAll(/<span class="lp-bars__label" title="(\d{4}-\d{2})">([^<]*)<\/span>/g)]
  .map((m) => ({ period: m[1], teks: m[2].replace('&nbsp;', ' ') }));
cek('enam baris arus kas', labelBulan.length === 6, `dapat ${labelBulan.length}`);
cek('label bulan tidak memakai format YYYY-MM', labelBulan.every((b) => !/^\d{4}-\d{2}$/.test(b.teks.trim())));
cek('label bulan sesuai data arus kas', labelBulan.every((b, i) => b.period === arus[i].period));
cek('label bulan menyertakan tahun dua digit', labelBulan.every((b, i) => b.teks.trim() === `${arus[i].label} ${String(arus[i].year).slice(2)}`),
  labelBulan.map((b) => b.teks).join(' | '));

// Batang hanya digambar bila nilainya bukan nol, jadi bulan kosong tidak
// menampilkan potongan 2px yang terbaca sebagai transaksi kecil.
const isiBatang = [...html.matchAll(/<span class="lp-bars__track">([\s\S]*?)<\/span>\s*<span class="lp-bars__value"/g)].map((m) => m[1]);
cek('jumlah jalur batang = jumlah baris', isiBatang.length === 6, `dapat ${isiBatang.length}`);
cek('bulan tanpa transaksi tidak menggambar batang', arus.every((b, i) => {
  const isi = isiBatang[i] ?? '';
  const jumlahBatang = (isi.match(/lp-bars__bar--/g) || []).length;
  return jumlahBatang === (b.masuk > 0 ? 1 : 0) + (b.keluar > 0 ? 1 : 0);
}));
cek('nilai batang tidak pernah nol persen', !html.includes('lp-bars__bar--in" style="width: 0%"')
  && !html.includes('lp-bars__bar--out" style="width: 0%"'));

/* --- Tabel iuran anggota dipaginasi ---
   Tabel anggota sengaja dipotong per halaman supaya panelnya tidak memanjang
   mengikuti jumlah anggota. Baris dihitung per halaman, bukan dari seluruh
   anggota; angka total tetap dihitung dari semua anggota. */
const PER_HALAMAN = 10;
const totalHal = Math.max(1, Math.ceil(anggota.length / PER_HALAMAN));
const expectedBaris = Math.min(PER_HALAMAN, anggota.length);
/* Baris dihitung dari sel nomor urut, bukan dari nama. Nama anggota juga
   muncul di dalam modal progres, jadi menghitung `<th>` nama akan menghitung
   dua tabel sekaligus dan membuat hasilnya selalu kelihatan "cukup". */
const barisTabel = (html.match(/<td class="lp-table__nourut">\d+<\/td>/g) || []).length;
const anggotaHal1 = anggota.slice(0, PER_HALAMAN);
cek('tabel anggota dipotong per halaman', barisTabel === expectedBaris, `tabel ${barisTabel} vs ${expectedBaris}`);
cek('judul tabel iuran memuat nomor, nama, target, terbayar, sisa',
  html.includes('class="lp-table__nourut" aria-label="No."')
  && html.includes('<th scope="col">Nama</th>') && html.includes('>Target</th>')
  && html.includes('>Terbayar</th>') && html.includes('>Sisa</th>'));
cek('total target iuran benar', target === anggota.reduce((a, m) => a + m.target, 0));

/* Isi panel "Iuran anggota" saja, dipotong sebelum catatan kaki halaman.
   Modal progres memuat tabel anggota sendiri (seluruh anggota), jadi tanpa
   pemotongan ini nama akan terhitung dua kali dan pemeriksaan pagination
   selalu lulus padahal tabelnya belum dipaginasi.
   Pencacahnya `class="lp-page__note"` (atribut, bukan `.lp-page__note`),
   karena nama kelas itu juga muncul di blok <style> paling atas. */
const panelAnggota = (h) => h.slice(0, h.indexOf('class="lp-page__note"'));

/* Nomor urut dimulai dari 1 dan naik terus lintas halaman, jadi pembaca tahu
   baris mana yang sedang dilihat dan tidak salah mengira tabel terpotong. */
const nomorUrut = [...panelAnggota(html).matchAll(/<td class="lp-table__nourut">(\d+)<\/td>/g)].map((m) => Number(m[1]));
const namaDitampilkan = (h) =>
  [...panelAnggota(h).matchAll(/<th scope="row" class="lp-table__name">([^<]*)<\/th>/g)].map((m) => m[1]);
cek('nomor urut tabel mulai dari 1', nomorUrut[0] === 1, `mulai ${nomorUrut[0]}`);
cek('nomor urut tabel berurutan', nomorUrut.every((n, i) => n === i + 1), nomorUrut.join(','));
cek('jumlah baris tidak melebihi 10 per halaman', nomorUrut.length <= PER_HALAMAN, `${nomorUrut.length} baris`);

if (totalHal > 1) {
  const namaHal1 = namaDitampilkan(html);
  cek('halaman pertama menampilkan 10 anggota pertama',
    anggotaHal1.every((m) => namaHal1.includes(kapitalNama(m.name))), namaHal1.length + ' nama');

  cek('paginasi tampil saat anggota lebih dari satu halaman', html.includes('class="lp-paginasi"'));
  cek('paginasi menyebut halaman saat ini', html.includes(`Hal. 1 / ${totalHal}`));
  cek('paginasi menyebut rentang baris',
    html.includes(`Menampilkan 1–${Math.min(PER_HALAMAN, anggota.length)} dari ${anggota.length} anggota`));
  cek('tombol sebelumnya mati di halaman pertama', /lp-paginasi__btn is-disabled[\s\S]{0,300}Sebelumnya/.test(html));
  /* `&` pada HTML ditulis sebagai `&amp;`, jadi tautannya dicek apa adanya. */
  cek('halaman berikutnya punya tautan',
    html.includes(`href="/rekap-keuangan?dana=${encodeURIComponent(fund.slug)}&amp;hal=2"`));

  /* Halaman kedua harus melanjutkan nomor urut, bukan mengulang dari 1. */
  const resHal2 = await app.inject({
    method: 'GET',
    url: `/rekap-keuangan?dana=${encodeURIComponent(fund.slug)}&hal=2`,
    headers: cookie ? { cookie } : {},
  });
  const nomorHal2 = [...panelAnggota(resHal2.body).matchAll(/<td class="lp-table__nourut">(\d+)<\/td>/g)].map((m) => Number(m[1]));
  const namaHal2 = namaDitampilkan(resHal2.body);
  cek('halaman kedua melanjutkan nomor urut', nomorHal2[0] === PER_HALAMAN + 1, `mulai ${nomorHal2[0]}`);
  cek('halaman kedua menampilkan anggota berikutnya',
    anggota.slice(PER_HALAMAN, PER_HALAMAN * 2).every((m) => namaHal2.includes(kapitalNama(m.name))));
  cek('halaman kedua tidak mengulang nama halaman pertama',
    namaHal1.every((n) => !namaHal2.includes(n)),
    `tumpang: ${namaHal1.filter((n) => namaHal2.includes(n)).join(', ')}`);
  cek('halaman kedua tidak menimpa dana', resHal2.body.includes(`value="${fund.slug}" selected`));
  cek('halaman kedua hanya menampilkan sisa anggota',
    nomorHal2.length === Math.min(PER_HALAMAN, anggota.length - PER_HALAMAN),
    `${nomorHal2.length} baris vs sisa ${anggota.length - PER_HALAMAN}`);

  /* Halaman di luar jangkauan dijepit ke halaman terakhir, bukan 404/kosong. */
  const resJauh = await app.inject({
    method: 'GET',
    url: '/rekap-keuangan?hal=9999',
    headers: cookie ? { cookie } : {},
  });
  cek('halaman kelewaran dijepit ke halaman terakhir',
    resJauh.statusCode === 200 && resJauh.body.includes(`Hal. ${totalHal} / ${totalHal}`), String(resJauh.statusCode));
  cek('halaman negatif dijepit ke halaman pertama',
    (await app.inject({ method: 'GET', url: '/rekap-keuangan?hal=-5', headers: cookie ? { cookie } : {} })).body
      .includes('Hal. 1 / '));
}

/* --- Target iuran mengikuti dana yang dipilih ---
   Setiap dana bisa ditagih dengan nominal berbeda, jadi halaman harus memakai
   tagihan terakhir pada dana itu — bukan satu target tetap semua anggota. */
const danaLain = db
  .prepare('SELECT * FROM funds WHERE user_id = ? AND id <> ? ORDER BY is_default DESC, id LIMIT 1')
  .get(owner, fund.id);
if (danaLain) {
  const resLain = await app.inject({
    method: 'GET',
    url: `/rekap-keuangan?dana=${encodeURIComponent(danaLain.slug)}`,
    headers: cookie ? { cookie } : {},
  });
  const htmlLain = resLain.body;
  cek('halaman dana lain terbuka', resLain.statusCode === 200, String(resLain.statusCode));

  /* Angka target dana lain diambil dari tagihan terakhirnya; kalau dana itu
     belum pernah ditagih, nilai yang tampil harus sama dengan target bawaan
     anggota (tidak boleh nol tanpa alasan). */
  const targetLain = db
    .prepare(`SELECT m.*, COALESCE((SELECT d.amount FROM dues d
                WHERE d.member_id = m.id AND d.user_id = m.user_id
                  AND ${danaLain.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}
                ORDER BY d.period DESC, d.id DESC LIMIT 1), 0) AS target_dana
              FROM members m WHERE m.user_id = ? ORDER BY m.name`)
    .all(danaLain.id, owner)
    .map((m) => ({ ...m, target: m.target_dana || m.target_amount || 0 }));

  /* Tabel anggota dipaginasi, jadi hanya anggota di halaman pertama yang
     boleh dibandingkan dengan isi kolom — bukan seluruh anggota. */
  const kolomTarget = [...panelAnggota(htmlLain).matchAll(/<td class="lp-table__num">([\d.]+)<\/td>/g)].map((m) => m[1]);
  const targetTampil = targetLain.slice(0, PER_HALAMAN);
  cek('kolom target mengikuti dana yang dipilih',
    targetTampil.length > 0 && targetTampil.every((m) => kolomTarget.includes(m.target.toLocaleString('id-ID'))),
    `dana ${danaLain.name}: kolom ${[...new Set(kolomTarget)].join('/')}, diharapkan ${[...new Set(targetTampil.map((m) => m.target.toLocaleString('id-ID')))].join('/')}`);
  /* Tagihan dana ini harus sama dengan yang dipakai halaman — inilah yang
     membuat target Jalan-jalan (300.000) tidak lagi tertukar dengan 250.000. */
  const duesDanaLain = db
    .prepare(`SELECT amount FROM dues WHERE user_id = ? AND fund_id = ? ORDER BY period DESC, id DESC LIMIT 1`)
    .get(owner, danaLain.id)?.amount;
  if (duesDanaLain) {
    cek('target tabel sama dengan tagihan terakhir dana itu',
      targetTampil.every((m) => m.target === duesDanaLain),
      `tagihan ${duesDanaLain} vs target ${[...new Set(targetTampil.map((m) => m.target))].join('/')}`);
  }
}

/* --- Pemilih dana memakai dropdown ringkas ---
   Dropdown-nya harus menyusut isinya dan tetap punya batas lebar, supaya
   halaman tidak memanjang saat jumlah dana bertambah. Setiap opsi juga
   membawa saldo supaya pilihan terlihat tanpa harus dibuka. */
const jumlahDana = db.prepare('SELECT COUNT(*) n FROM funds WHERE user_id = ? AND is_archived = 0').get(owner).n;
if (jumlahDana > 1) {
  cek('pemilih dana memakai dropdown', html.includes('class="lp-dana__select"'));
  cek('dropdown punya label yang terhubung', html.includes('for="lp-dana-pilih"') && html.includes('id="lp-dana-pilih"'));
  cek('dropdown punya titik warna dana', /class="lp-dana__dot lp-dana__dot--\w+"/.test(html));
  cek('setiap dana punya opsinya sendiri',
    jumlahDana === (html.match(/<option value="/g) || []).length,
    `opsi ${(html.match(/<option value="/g) || []).length} vs dana ${jumlahDana}`);
  cek('opsi menampilkan nama dan saldo dana',
    (html.match(/<option value="[^"]*"[^>]*>\s*[^<]+—\s*Rp [\d.]+\s*<\/option>/g) || []).length === jumlahDana,
    `${(html.match(/<option value="[^"]*"[^>]*>\s*[^<]+—\s*Rp [\d.]+\s*<\/option>/g) || []).length} dari ${jumlahDana}`);
  cek('dana terpilih ditandai selected', html.includes(`value="${fund.slug}" selected`));
  cek('dropdown berubah memilih dan mengirim sendiri', html.includes('onchange="this.form.submit()"'));
  /* Dipakai untuk halaman "/keuangan/dana/<slug>" juga harus tetap ikut. */
  cek('dropdown tetap satu elemen', (html.match(/class="lp-dana__select"/g) || []).length === 1);

  /* Gaya: menyusut isi (width:auto) + ada batas lebar (max-width). */
  cek('gaya dropdown menyusut isi', /\.lp-dana__select \{[^}]*width: auto/.test(cssLpHead));
  cek('gaya dropdown punya batas lebar', /\.lp-dana__select \{[^}]*max-width:/.test(cssLpHead));
  cek('gaya dropdown menyembunyikan panah bawaan', /\.lp-dana__select \{[^}]*appearance: none/.test(cssLpHead));
  cek('gaya dropdown punya panah sendiri', cssLpHead.includes('.lp-dana__chevron'));
}

/* --- Paginasi anggota punya gaya sendiri --- */
cek('gaya nomor urut ada', /\.lp-table__nourut \{/.test(cssLpHead));
cek('gaya paginasi ada', /\.lp-paginasi \{/.test(cssLpHead) && /\.lp-paginasi__btn \{/.test(cssLpHead));
cek('tombol paging mati tetap kelihatan', /\.lp-paginasi__btn\.is-disabled/.test(cssLpHead));
cek('paginasi menata diri di layar sempit', /@media \(max-width: 480px\)[\s\S]{0,400}lp-paginasi/.test(cssLpHead));

/* --- Sudut panel modal dan kakinya sama --- */
cek('panel modal memakai token sudut', html.includes('--lp-modal-radius: 1.25rem'));
cek('kaki modal memakai token sudut yang sama', /--lp-modal-radius: 1\.25rem;[\s\S]*?\.lp-modal__foot \{[\s\S]*?border-bottom-left-radius: var\(--lp-modal-radius\)/.test(html));

/* --- Tombol tutup modal tersedia di setiap dialog --- */
for (const [, id] of kartuModal) {
  const dialog = html.slice(html.indexOf(`id="${id}"`));
  cek(`modal ${id} punya tombol tutup`, dialog.slice(0, 4000).includes('data-lp-modal-close'));
}

/* --- Teks halaman menyesuaikan lebar layar (mobile) --- */
// Aturan ini dibaca dari sumber CSS di dalam partial, bukan dari HTML hasil
// render, karena ukuran font hanya bisa dinilai dari gaya yang dipakai.
cek('auto-sizing teks browser mobile dimatikan', /-webkit-text-size-adjust:\s*100%/.test(cssLpHead));
cek('judul memakai clamp, bukan ukuran tetap', /\.lp-section__title \{[^}]*font-size: clamp\(/.test(cssLpHead));
cek('eyebrow memakai clamp', /\.lp-eyebrow \{[^}]*font-size: clamp\(/.test(cssLpHead));
cek('angka kartu memakai clamp', /\.lp-kpi__value \{[^}]*font-size: clamp\(/.test(cssLpHead));
cek('judul panel memakai clamp', /\.lp-panel__title \{[^}]*font-size: clamp\(/.test(cssLpHead));
cek('judul modal memakai clamp', /\.lp-modal__title \{[^}]*font-size: clamp\(/.test(cssLpHead));
// Di bawah 768px header melepas posisi sticky supaya isi halaman tidak
// pernah tertutup di belakang pil.
const blokMobile = cssLpHead.slice(cssLpHead.indexOf('@media (max-width: 767px)'));
cek('header tidak menempel di layar kecil', /\.lp-header \{[\s\S]*?position: static/.test(blokMobile));
cek('ruang lompat ke anchor memperhitungkan header', /scroll-padding-top:/.test(cssLpHead));
cek('halaman tidak menggulir horizontal', /body\.lp \{[\s\S]*?overflow-wrap: break-word/.test(cssLpHead));

await app.close();

if (gagal) {
  console.log(`\n${gagal} pemeriksaan gagal.`);
  process.exit(1);
}
console.log('\nSemua pemeriksaan lulus.');