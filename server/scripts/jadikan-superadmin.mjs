/**
 * Menaikkan sebuah akun menjadi super admin.
 *
 * Dipakai sekali untuk menyiapkan akun pertama, karena peran ini tidak ada di
 * basis data lama. Bisa dipakai lagi bila perlu menambah super admin lain.
 *
 *   node scripts/jadikan-superadmin.mjs --email=xxx@mail.com
 *   node scripts/jadikan-superadmin.mjs --username=xxx
 *   node scripts/jadikan-superadmin.mjs --email=xxx --aktifkan --password=baru
 */

import db from '../src/db.js';

const daftar = process.argv.slice(2);
const ambil = (nama) => daftar.find((a) => a.startsWith(`--${nama}=`))?.split('=').slice(1).join('=');

const email = ambil('email');
const username = ambil('username');
const password = ambil('password');
const aktifkan = daftar.includes('--aktifkan');

if (!email && !username) {
  console.error('Wajib salah satu: --email=... atau --username=...');
  process.exit(1);
}

const cari = email
  ? db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)')
  : db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)');
const user = cari.get(email || username);

if (!user) {
  console.error(`Akun ${email || username} tidak ditemukan.`);
  process.exit(1);
}

db.prepare("UPDATE users SET role = 'superadmin', mode = 'admin', is_active = 1, updated_at = datetime('now') WHERE id = ?")
  .run(user.id);

if (password) {
  const bcrypt = (await import('bcryptjs')).default;
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);
}

console.log(`Akun #${user.id} ${user.email || '@' + user.username} sekarang ${db.prepare('SELECT role FROM users WHERE id = ?').get(user.id).role}.`);
console.log(`Akun ${aktifkan || password ? 'diaktifkan' : 'tidak diubah statusnya'}: is_active = ${db.prepare('SELECT is_active FROM users WHERE id = ?').get(user.id).is_active}`);
if (password) console.log(`Password diganti menjadi: "${password}"`);

db.close();
