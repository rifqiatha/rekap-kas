/**
 * Menghapus data contoh (anggota, transaksi, anggaran, rebutan demo) tetapi
 * TIDAK menghapus hasil impor dari Google Sheets.
 *
 * Berguna setelah data asli diimpor supaya kelas tidak lagi menampilkan
 * nama-nama fiktif. Data kegiatan (jadwal, tugas, catatan) tidak disentuh.
 *
 * Jalankan dengan `node scripts/bersihkan-contoh.mjs` dari folder server.
 */

import db from '../src/db.js';

const owner = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');
if (!owner) {
  console.log('Akun demo belum ada. Tidak ada yang dibersihkan.');
  process.exit(0);
}

const namaDemo = [
  'Ahmad Fauzi', 'Bunga Lestari', 'Candra Wijaya',
  'Dewi Anggraini', 'Eko Prasetyo', 'Fitri Handayani',
];

const steps = [
  ['contoh: iuran anggota contoh', "DELETE FROM member_payments WHERE member_id IN (SELECT id FROM members WHERE user_id = ? AND name IN ('" + namaDemo.join("','") + "'))"],
  ['contoh: rebutan', 'DELETE FROM shared_expenses WHERE user_id = ?'],
  ['contoh: anggota', "DELETE FROM members WHERE user_id = ? AND name IN ('" + namaDemo.join("','") + "')"],
  ['contoh: transaksi kas', 'DELETE FROM transactions WHERE user_id = ?'],
  ['contoh: anggaran', 'DELETE FROM budgets WHERE user_id = ?'],
];

db.exec('BEGIN');
try {
  for (const [label, sql] of steps) {
    const info = db.prepare(sql).run(owner.id);
    console.log(`${label}: ${info.changes} baris dihapus`);
  }
  db.exec('COMMIT');
} catch (err) {
  db.exec('ROLLBACK');
  console.error('Pembersihan dibatalkan:', err.message);
  process.exit(1);
}

const sisa = {
  anggota: db.prepare('SELECT COUNT(*) c FROM members WHERE user_id = ?').get(owner.id).c,
  iuran: db.prepare('SELECT COUNT(*) c FROM member_payments').get().c,
  transaksi: db.prepare('SELECT COUNT(*) c FROM transactions WHERE user_id = ?').get(owner.id).c,
};
console.log('\nSisa data kelas:', sisa);
db.close();