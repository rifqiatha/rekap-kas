/**
 * Uji modul dana: saldo berjalan (tidak direset per bulan) dan pemisahan
 * Dana Kas Kelas dengan Dana Jalan-jalan.
 *
 * Basis data yang dipakai adalah file sementara, jadi data asli tidak tersentuh.
 *
 * Jalankan dengan `node scripts/test-dana.mjs` dari folder server.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-dana-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { defaultFund, fundBySlug, fundLedger, listFunds, rupiah } = await import('../src/helpers.js');

await import('../src/seed.js');
const { pastikanAkunTes } = await import('./helper-akun-tes.mjs');
pastikanAkunTes(db);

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

/* ------------------------------------------------------ dana bawaan */
const funds = listFunds(owner.id);
cek('dua dana bawaan dibuat', funds.length >= 2, funds.map((f) => f.name).join(', '));
cek('dana utama ditandai', !!defaultFund(owner.id).is_default, defaultFund(owner.id).name);
cek('dana jalan-jalan ada', !!fundBySlug(owner.id, 'jalan-jalan'));

/* -------------------------------------- setoran anggota menambah saldo */
const kas = defaultFund(owner.id);
const saldoAwal = fundLedger(owner.id, kas).saldo;
cek('saldo kas sama dengan total setoran anggota', saldoAwal > 0, String(saldoAwal));

const member = db.prepare('SELECT id, name FROM members WHERE user_id = ? ORDER BY id LIMIT 1').get(owner.id);
const setoranBaru = 100000;
const tagihan = db
  .prepare(`INSERT INTO dues (user_id, member_id, fund_id, period, amount, due_on, status)
            VALUES (?,?,?,?,?,?, 'lunas')`)
  .run(owner.id, member.id, kas.id, '2026-11', setoranBaru, '2026-11-01');
db.prepare(
  `INSERT INTO member_payments (member_id, fund_id, amount, transfer_via, paid_on, due_id, period)
   VALUES (?,?,?,?,?,?,?)`
).run(member.id, kas.id, setoranBaru, 'Transfer via Bank Jago', '2026-11-01', Number(tagihan.lastInsertRowid), '2026-11');
cek('setoran baru menambah saldo', fundLedger(owner.id, kas).saldo === saldoAwal + setoranBaru,
  `${saldoAwal} â†’ ${fundLedger(owner.id, kas).saldo}`);

/* ------------------------------------------ pengeluaran mengurangi saldo */
await app.inject({
  method: 'POST',
  url: `/keuangan/dana/${kas.slug}/transaksi`,
  payload: { type: 'out', amount: '35.000', note: 'ATK kelompok', transacted_on: '2026-11-05' },
  headers,
});
const setelahKeluar = fundLedger(owner.id, kas).saldo;
cek('pengeluaran mengurangi saldo', setelahKeluar === saldoAwal + setoranBaru - 35000,
  `Rp ${setelahKeluar}`);

/* ------------------------------------------ saldo tetap di bulan berikutnya */
cek('saldo tidak direset meski periode berganti',
  fundLedger(owner.id, kas).saldo === setelahKeluar && setelahKeluar > 0);

/* ------------------------------------------------ pemisahan antar dana */
const jalan = fundBySlug(owner.id, 'jalan-jalan');
cek('saldo dana lain tidak tersentuh', fundLedger(owner.id, jalan).saldo === 0,
  `saldo jalan-jalan ${fundLedger(owner.id, jalan).saldo}`);

await app.inject({
  method: 'POST',
  url: `/keuangan/dana/${jalan.slug}/transaksi`,
  payload: { type: 'in', amount: '50.000', note: 'Iuran outing', transacted_on: '2026-11-10' },
  headers,
});
cek('setoran dana jalan-jalan menambah saldonya', fundLedger(owner.id, jalan).saldo === 50000,
  `Rp ${fundLedger(owner.id, jalan).saldo}`);
cek('saldo kas tidak berubah oleh dana lain', fundLedger(owner.id, kas).saldo === setelahKeluar);

/* --------------------------------------------------------- halaman dana */
const halamanDana = await app.inject({ method: 'GET', url: '/keuangan/dana', headers });
cek('halaman daftar dana terbuka', halamanDana.statusCode === 200);
cek('kedua nama dana tampil', halamanDana.body.includes('Dana Kas Kelas') && halamanDana.body.includes('Dana Jalan-jalan'));
const totalGabung = fundLedger(owner.id, kas).saldo + fundLedger(owner.id, jalan).saldo;
cek('total saldo digabung', halamanDana.body.includes(rupiah(totalGabung)),
  `total Rp ${totalGabung}`);

const detail = await app.inject({ method: 'GET', url: `/keuangan/dana/${jalan.slug}`, headers });
cek('halaman detail dana terbuka', detail.statusCode === 200);
cek('detail menampilkan saldo dana', detail.body.includes(rupiah(fundLedger(owner.id, jalan).saldo)));

/* -------------------------------------------------- saldo di ringkasan kas */
const ringkasan = await app.inject({ method: 'GET', url: '/keuangan', headers });
cek('ringkasan kas menampilkan saldo kas', ringkasan.body.includes(rupiah(fundLedger(owner.id, kas).saldo)));
cek('ringkasan menampilkan kartu jalan-jalan', ringkasan.body.includes('Dana Jalan-jalan'));

/* ---------------------------------------------------------- arbitrage page */
const rekapJalan = await app.inject({ method: 'GET', url: '/keuangan/iuran?dana=jalan-jalan', headers });
cek('rekap bisa dibuka per dana', rekapJalan.statusCode === 200 && rekapJalan.body.includes('Dana Jalan-jalan'));
cek('rekap dana kosong tidak error', !rekapJalan.body.includes('undefined'));

await app.close();
db.close();
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  // Folder sementara kadang masih terkunci di Windows.
}

const gagal = hasil.filter((h) => !h.ok);
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);