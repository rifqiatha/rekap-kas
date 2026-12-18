/**
 * Menghapus data contoh milik akun demo (bukan strukturnya) supaya seeder
 * bisa dijalankan ulang dari awal.
 *
 * Jalankan dengan `node scripts/reset-demo.mjs`.
 */

import db from '../src/db.js';

const user = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');
if (!user) {
  console.log('Akun demo belum ada. Jalankan `npm run seed` dulu.');
  process.exit(0);
}

// Urutan penghapusan mengikuti ketergantungan foreign key.
const steps = [
  ['member_payments', 'DELETE FROM member_payments WHERE member_id IN (SELECT id FROM members WHERE user_id = ?)'],
  ['shared_expense_shares', "DELETE FROM shared_expense_shares WHERE shared_expense_id IN (SELECT id FROM shared_expenses WHERE user_id = ?)"],
  ['shared_expenses', 'DELETE FROM shared_expenses WHERE user_id = ?'],
  ['dues', 'DELETE FROM dues WHERE user_id = ?'],
  ['budgets', 'DELETE FROM budgets WHERE user_id = ?'],
  ['transactions', 'DELETE FROM transactions WHERE user_id = ?'],
  ['finance_categories', 'DELETE FROM finance_categories WHERE user_id = ?'],
  ['assignment_notes', "DELETE FROM assignment_notes WHERE assignment_id IN (SELECT id FROM assignments WHERE user_id = ?)"],
  ['assignments', 'DELETE FROM assignments WHERE user_id = ?'],
  ['class_events', 'DELETE FROM class_events WHERE user_id = ?'],
  ['notes', 'DELETE FROM notes WHERE course_id IN (SELECT id FROM courses WHERE user_id = ?)'],
  ['courses', 'DELETE FROM courses WHERE user_id = ?'],
  ['semesters', 'DELETE FROM semesters WHERE user_id = ?'],
  ['members', 'DELETE FROM members WHERE user_id = ?'],
];

for (const [name, sql] of steps) {
  const info = db.prepare(sql).run(user.id);
  console.log(`${name}: ${info.changes} baris dihapus`);
}

console.log('Data demo dibersihkan. Jalankan `npm run seed` untuk mengisi ulang.');