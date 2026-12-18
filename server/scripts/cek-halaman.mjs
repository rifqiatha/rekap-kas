/**
 * Mengecek halaman rekap iuran lewat HTTP sungguhan: masuk sebagai admin,
 * lalu memastikan tabel memuat data dan tombol ubah tersedia.
 */

import { buildApp } from '../src/app.js';

const app = buildApp();
await app.ready();

const login = await app.inject({
  method: 'POST',
  url: '/login',
  payload: { email: 'test@example.com', password: 'tes-kelas-2026' },
});
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];
console.log('login:', login.statusCode, cookie ? '(ada sesi)' : '(tanpa sesi)');

const res = await app.inject({ method: 'GET', url: '/keuangan/iuran', headers: { cookie } });
const html = res.body;

const cek = (label, ok, detail = '') => console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' â€” ' + detail : ''}`);

cek('halaman terbuka', res.statusCode === 200, String(res.statusCode));
cek('periode default = periode terakhir berdata', /value="2026-09" selected/.test(html));
cek('baris anggota tampil', html.includes('ADITIYA NUGROHO'));
cek('total debit tampil', html.includes('4.030.000'), (html.match(/4\.030\.000/g) || []).length + ' kemunculan');
cek('kekurangan tampil', html.includes('3.470.000'));
cek('tombol ubah ada per baris', (html.match(/>ubah<\/button>/g) || []).length === 30,
  `${(html.match(/>ubah<\/button>/g) || []).length} tombol`);
cek('jendela ubah ada', html.includes('id="modal-ubah"'));
cek('kolom nominal terisi di data tombol', /data-ubah-row='[^']*&#34;target&#34;:250000/.test(html));

/* Uji alur ubah: naikkan target satu anggota lalu kembalikan. */
const baris = /data-ubah-row='([^']+)'/.exec(html);
// EJS mengubah tanda kutip menjadi entitas HTML; browser membacanya otomatis.
const data = JSON.parse(
  baris[1].replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
);
const targetBaru = data.target + 10000;

const ubah = await app.inject({
  method: 'POST',
  url: '/keuangan/iuran/ubah',
  payload: {
    member_id: String(data.member_id),
    periode: '2026-09',
    payment_id: String(data.payment_id ?? ''),
    target: String(targetBaru),
    paid: String(data.debit),
    paid_on: data.paid_on,
    due_on: data.due_on,
    transfer_via: data.transfer_via,
    keterangan: data.keterangan,
  },
  headers: { cookie },
});
cek('simpan perubahan baris', String(ubah.headers.location).includes('periode=2026-09') && String(ubah.headers.location).includes('tersimpan=1'),
  String(ubah.headers.location));

const setelah = await app.inject({ method: 'GET', url: '/keuangan/iuran?periode=2026-09', headers: { cookie } });
cek('total target naik Rp 10.000', setelah.body.includes('7.510.000'));
cek('kekurangan ikut bertambah Rp 10.000', setelah.body.includes('3.480.000'), 'target naik Rp 10.000');

// Kembalikan seperti semula.
await app.inject({
  method: 'POST',
  url: '/keuangan/iuran/ubah',
  payload: {
    member_id: String(data.member_id),
    periode: '2026-09',
    payment_id: String(data.payment_id ?? ''),
    target: String(data.target),
    paid: String(data.debit),
    paid_on: data.paid_on,
    due_on: data.due_on,
    transfer_via: data.transfer_via,
    keterangan: data.keterangan,
  },
  headers: { cookie },
});
const kembali = await app.inject({ method: 'GET', url: '/keuangan/iuran?periode=2026-09', headers: { cookie } });
cek('data kembali seperti semula', kembali.body.includes('7.500.000') && kembali.body.includes('3.470.000'));

await app.close();