/**
 * Uji end-to-end impor & ekspor rekap kas memakai potongan data asli dari
 * lembar "REKAP KEUANGAN".
 *
 * Basis data yang dipakai adalah file sementara, jadi data asli tidak tersentuh.
 *
 * Jalankan dengan `node scripts/test-rekap-io.mjs` dari folder server.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-test-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');

const CSV = [
  'TANGGAL,TRANSFER VIA,NAMA,TARGET,DEBIT,KEKURANGAN,KETERANGAN',
  '21/09/2026,Transfer via Bank Jago,ADITIYA NUGROHO,250.000,120.000,130.000,Bukti Transfer Pemasukan dan Pengeluaran',
  '23/09/2026,Transfer via Bank Jago,ANDI FIRMANSYAH,250.000,250.000,0,',
  ',,UJI COBA SATU,100.000,40.000,60.000,"Catatan, koma"',
  ',,,350.000,410.000,-60.000,',
].join('\n');

await import('../src/seed.js');
const { pastikanAkunTes } = await import('./helper-akun-tes.mjs');
pastikanAkunTes(db);

const app = buildApp();
await app.ready();

const login = await app.inject({ method: 'POST', url: '/login', payload: { email: 'test@example.com', password: 'tes-kelas-2026' } });
const cookie = String(login.headers['set-cookie'] || '').split(';')[0];
const owner = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');
// Periode yang tidak dipakai data contoh, sehingga hasil uji tidak tercampur.
const period = '2026-07';

const hasil = [];
function cek(label, ok, detail = '') {
  hasil.push({ label, ok });
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' â€” ' + detail : ''}`);
}

/* --------------------------------------------------------------- impor */
const res = await app.inject({
  method: 'POST', url: '/keuangan/iuran/import',
  payload: { periode: period, csv: CSV }, headers: { cookie },
});
cek('impor mengembalikan redirect', res.statusCode === 302, `status ${res.statusCode}`);

const imported = db
  .prepare(`SELECT d.*, m.name FROM dues d JOIN members m ON m.id = d.member_id
            WHERE d.user_id = ? AND d.period = ? ORDER BY m.name`)
  .all(owner.id, period);
cek('tiga anggota terimpor', imported.length === 3, imported.map((d) => d.name).join(', '));

const aditya = imported.find((d) => d.name === 'ADITIYA NUGROHO');
const andi = imported.find((d) => d.name === 'ANDI FIRMANSYAH');
cek('target sesuai kolom TARGET', aditya.amount === 250000, String(aditya.amount));
cek('status lunas bila debit = target', andi.status === 'lunas', andi.status);

const payment = db
  .prepare('SELECT * FROM member_payments WHERE member_id = (SELECT id FROM members WHERE name = ?)')
  .get('ADITIYA NUGROHO');
cek('tanggal pembayaran tersimpan', payment?.paid_on === '2026-09-21', payment?.paid_on);
cek('transfer via tersimpan', payment?.transfer_via === 'Transfer via Bank Jago');
cek('keterangan tersimpan', payment?.note === 'Bukti Transfer Pemasukan dan Pengeluaran', payment?.note);

const coba = db
  .prepare('SELECT * FROM member_payments WHERE member_id = (SELECT id FROM members WHERE name = ?)')
  .get('UJI COBA SATU');
cek('keterangan berkoma tidak terpotong', coba?.note === 'Catatan, koma', coba?.note);

await app.inject({
  method: 'POST', url: '/keuangan/iuran/import',
  payload: { periode: period, csv: CSV }, headers: { cookie },
});
const paymentsAfter = db.prepare('SELECT COUNT(*) c FROM member_payments').get().c;
cek('impor ulang tidak menggandakan pembayaran', paymentsAfter === 7, `${paymentsAfter} baris`);

/* --------------------------------------------------------------- rekap */
const page = await app.inject({ method: 'GET', url: `/keuangan/iuran?periode=${period}`, headers: { cookie } });
cek('halaman rekap terbuka', page.statusCode === 200);
cek('judul lembar tampil', page.body.includes('REKAP KEUANGAN'));
cek('kolom sesuai lembar', ['TANGGAL', 'TRANSFER VIA', 'NAMA', 'TARGET', 'DEBIT', 'KEKURANGAN', 'KETERANGAN'].every((h) => page.body.includes(h)));
cek('baris TOTAL tampil', page.body.includes('TOTAL') && page.body.includes('Rp 600.000'));
cek('tanggal format dd/mm/yyyy', page.body.includes('21/09/2026'));
cek('riwayat pembayaran tetap tampil', page.body.includes('Riwayat pembayaran'));

/* --------------------------------------------------------------- ekspor */
const csv = await app.inject({ method: 'GET', url: `/keuangan/iuran/export.csv?periode=${period}`, headers: { cookie } });
// Ekspor CSV diawali BOM (U+FEFF) supaya Excel membaca aksara Indonesia dengan benar.
const lines = csv.body.replace(/^\uFEFF/, '').split('\r\n');
cek('ekspor CSV 200', csv.statusCode === 200);
cek('judul di baris 1', lines[0].startsWith('REKAP KEUANGAN'), lines[0]);
cek('nama kas di baris 2', /uang kas kelas/i.test(lines[1]), lines[1]);
cek('baris update di baris 3', /^,,,,,,Update : \d{2}\/\d{2}\/\d{4}$/.test(lines[2]), lines[2]);
cek('header di baris 4', lines[3] === 'TANGGAL,TRANSFER VIA,NAMA,TARGET,DEBIT,KEKURANGAN,KETERANGAN', lines[3]);
cek('baris data urut sesuai lembar', lines.some((l) => l.includes('21/09/2026,Transfer via Bank Jago,ADITIYA NUGROHO,250000,120000,130000')), lines.find((l) => l.includes('ADITIYA')) || '');
cek('baris total ada', lines.some((l) => /,600000,410000,190000/.test(l)), lines.find((l) => l.includes('600000')) || '(tidak ada)');

/* -------------------------------------------------------------- catatan */
await app.inject({
  method: 'POST', url: '/keuangan/iuran/catatan',
  payload: { periode: period, body: 'Uang kas dapat digunakan untuk membuat jaket kelas' },
  headers: { cookie },
});
const withNotes = await app.inject({ method: 'GET', url: `/keuangan/iuran/export.csv?periode=${period}`, headers: { cookie } });
cek('catatan ikut ke CSV', /,4\. Uang kas dapat digunakan untuk membuat jaket kelas/.test(withNotes.body));

await app.close();
db.close();
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Folder sementara kadang masih terkunci di Windows; membiarkannya tidak fatal.
}

const gagal = hasil.filter((h) => !h.ok);
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);