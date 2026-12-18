/**
 * Mengunduh lembar rekap keuangan dari Google Sheets lalu mengimpornya ke
 * aplikasi. Praktis dipakai setiap kali lembar spreadsheet diperbarui.
 *
 * Pemakaian:
 *   node scripts/impor-sheet.mjs <url-sheet> [YYYY-MM] [slug-dana] [email-pemilik]
 *
 * Contoh:
 *   node scripts/impor-sheet.mjs "https://docs.google.com/spreadsheets/d/<ID>/edit" 2026-09
 *   node scripts/impor-sheet.mjs "<url>" 2026-09 kas rifqiathall@gmail.com
 *
 * Bila periode tidak disebut, periode diambil dari tanggal pada baris data.
 * Baris judul, baris total, dan baris "Catatan" dilewati otomatis oleh parser.
 */

import db from '../src/db.js';
import {
  classOwner, defaultFund, ensureDefaultCategories, ensureDefaultFunds,
  fundBySlug, parseIuranCsv, refreshDuesStatus, toPeriod, toSqlDate,
} from '../src/helpers.js';

const [, , url, periodeArg, slugDana, emailOwner] = process.argv;

if (!url) {
  console.error('Pemakaian: node scripts/impor-sheet.mjs <url-sheet> [YYYY-MM] [slug-dana] [email-pemilik]');
  process.exit(1);
}

const owner = emailOwner
  ? db.prepare('SELECT id, name, email FROM users WHERE email = ?').get(emailOwner)
  : classOwner();
if (!owner) {
  console.error(
    emailOwner
      ? `Akun pemilik "${emailOwner}" tidak ditemukan.`
      : 'Belum ada akun pemilik kelas. Jalankan `npm run seed` lebih dulu.'
  );
  process.exit(1);
}
ensureDefaultCategories(owner.id);
ensureDefaultFunds(owner.id);

// Setoran masuk ke kartu dana yang dipilih (bawaan: Dana Kas Kelas).
const fund = (slugDana && fundBySlug(owner.id, slugDana)) || defaultFund(owner.id);

/** URL ekspor CSV: menambahkan /export?format=csv pada akhir alamat edit. */
function urlEkspor(input) {
  const dasar = input.split('&')[0].replace(/\/edit.*$/, '').replace(/\/$/, '');
  return `${dasar}/export?format=csv`;
}

const response = await fetch(urlEkspor(url));
if (!response.ok) {
  console.error('Gagal mengunduh:', response.status, response.statusText);
  process.exit(1);
}

const csv = await response.text();
const { rows, skipped } = parseIuranCsv(csv);
if (!rows.length) {
  console.error('Tidak ada baris data yang terbaca dari sheet.');
  process.exit(1);
}

const period = /^\d{4}-\d{2}$/.test(periodeArg ?? '')
  ? periodeArg
  : toPeriod(new Date(`${rows.find((r) => r.tanggal)?.tanggal ?? toSqlDate()}T00:00:00`));

const findMember = db.prepare('SELECT * FROM members WHERE user_id = ? AND UPPER(name) = UPPER(?)');
const addMember = db.prepare('INSERT INTO members (user_id, name, target_amount, is_active) VALUES (?,?,?,1)');
const addDue = db.prepare(
  `INSERT INTO dues (user_id, member_id, fund_id, period, amount, due_on, status)
   VALUES (?,?,?,?,?,?, 'belum')
   ON CONFLICT (member_id, period, fund_id) DO UPDATE SET amount = excluded.amount, updated_at = datetime('now')`
);
const addPayment = db.prepare(
  'INSERT INTO member_payments (member_id, fund_id, amount, transfer_via, paid_on, note, due_id, period) VALUES (?,?,?,?,?,?,?,?)'
);

let dibuat = 0;
let lunas = 0;
let sudahLunas = 0;
let totalTagihan = 0;
let totalTerbayar = 0;

db.exec('BEGIN');
try {
  for (const row of rows) {
    let member = findMember.get(owner.id, row.nama);
    if (!member) {
      const info = addMember.run(owner.id, row.nama, row.target);
      member = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(info.lastInsertRowid));
      dibuat += 1;
    }

    const target = row.target || Number(member.target_amount || 0);
    addDue.run(owner.id, member.id, fund.id, period, target, row.tanggal ?? null);
    const due = db.prepare('SELECT * FROM dues WHERE member_id = ? AND period = ? AND fund_id = ?').get(member.id, period, fund.id);

    // Pembayaran lama pada periode ini diganti agar impor tidak menjumlahkan dua kali.
    db.prepare('DELETE FROM member_payments WHERE due_id = ?').run(due.id);
    if (row.debit > 0) {
      addPayment.run(
        member.id,
        fund.id,
        row.debit,
        row.transfer_via || 'Transfer via Bank Jago',
        row.tanggal ?? toSqlDate(),
        row.keterangan || null,
        due.id,
        period
      );
    }

    refreshDuesStatus(due.id);
    const status = db.prepare('SELECT status FROM dues WHERE id = ?').get(due.id).status;
    if (status === 'lunas') {
      lunas += 1;
      sudahLunas += row.debit;
    }
    totalTagihan += target;
    totalTerbayar += row.debit;
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  console.error('Impor dibatalkan:', err.message);
  process.exit(1);
}

const angka = new Intl.NumberFormat('id-ID');
console.log(`Impor rekap keuangan dari Google Sheets untuk periode ${period}:`);
console.log(`  Sumber     : ${url}`);
console.log(`  Dana       : ${fund.name}`);
console.log(`  Baris data : ${rows.length} (${skipped} baris dilewati)`);
console.log(`  Anggota    : ${dibuat} akun baru`);
console.log(`  Tagihan    : Rp ${angka.format(totalTagihan)}`);
console.log(`  Terbayar   : Rp ${angka.format(totalTerbayar)}`);
console.log(`  Kekurangan : Rp ${angka.format(totalTagihan - totalTerbayar)}`);
console.log(`  Lunas      : ${lunas} dari ${rows.length} anggota`);
db.close();