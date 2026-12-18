/**
 * Impor rekap kas dari berkas CSV hasil ekspor Google Sheets, tanpa membuka
 * aplikasi. Berguna untuk memindahkan data lama sekaligus manyapa.
 *
 * Pemakaian:
 *   node scripts/import-rekap.mjs <berkas.csv> <YYYY-MM> [slug-dana]
 *
 * Contoh:
 *   node scripts/import-rekap.mjs rekap-september.csv 2026-09
 *   node scripts/import-rekap.mjs rekap- outing.csv 2026-11 jalan-jalan
 *
 * Setoran hasil impor masuk ke kartu dana yang dipilih (bawaan: Dana Kas Kelas),
 * sehingga saldo dana berjalan bertambah sesuai isi berkas.
 */

import { readFileSync } from 'node:fs';
import db from '../src/db.js';
import {
  classOwner, defaultFund, ensureDefaultCategories, ensureDefaultFunds,
  fundBySlug, parseIuranCsv, refreshDuesStatus, toSqlDate,
} from '../src/helpers.js';

const [, , file, period, slugDana] = process.argv;
if (!file || !/^\d{4}-\d{2}$/.test(period ?? '')) {
  console.error('Pemakaian: node scripts/import-rekap.mjs <berkas.csv> <YYYY-MM> [slug-dana]');
  process.exit(1);
}

const owner = classOwner();
if (!owner) {
  console.error('Belum ada akun pemilik kelas. Jalankan `npm run seed` lebih dulu.');
  process.exit(1);
}
ensureDefaultCategories(owner.id);
ensureDefaultFunds(owner.id);

const fund = (slugDana && fundBySlug(owner.id, slugDana)) || defaultFund(owner.id);

const { rows, skipped } = parseIuranCsv(readFileSync(file, 'utf8'));
if (!rows.length) {
  console.error('Tidak ada baris data yang terbaca dari', file);
  process.exit(1);
}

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
db.exec('BEGIN');
try {
  for (const row of rows) {
    let member = findMember.get(owner.id, row.nama);
    if (!member) {
      const info = addMember.run(owner.id, row.nama, row.target);
      member = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(info.lastInsertRowid));
      dibuat += 1;
    }

    addDue.run(owner.id, member.id, fund.id, period, row.target || Number(member.target_amount || 0), row.tanggal ?? null);
    const due = db.prepare('SELECT * FROM dues WHERE member_id = ? AND period = ? AND fund_id = ?')
      .get(member.id, period, fund.id);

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
    if (due.amount > 0 && row.debit >= due.amount) lunas += 1;
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  console.error('Impor dibatalkan:', err.message);
  process.exit(1);
}

console.log(`Impor selesai untuk periode ${period} ke ${fund.name}:`);
console.log(`  ${rows.length} baris data, ${dibuat} anggota baru, ${lunas} lunas, ${skipped} baris dilewati.`);
db.close();