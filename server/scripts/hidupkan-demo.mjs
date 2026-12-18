/**
 * Menyetel ulang akun demo@example.com: mengaktifkan dan memberi password baru.
 *
 * Akun ini adalah pemilik seluruh data kelas, jadi kalau terkunci datanya ikut
 * terkunci. Skrip ini memakai password yang diminta, bukan password acak.
 */

import db from '../src/db.js';

const daftar = process.argv.slice(2);
const password = daftar.find((a) => a.startsWith('--password='))?.split('=').slice(1).join('=');

if (!password) {
  console.error('Wajib: --password=...');
  process.exit(1);
}

const user = db.prepare('SELECT id, name, email, is_active FROM users WHERE email = ?').get('demo@example.com');
if (!user) {
  console.error('Akun demo@example.com tidak ada.');
  process.exit(1);
}

const bcrypt = (await import('bcryptjs')).default;
db.prepare('UPDATE users SET is_active = 1, password = ?, updated_at = datetime(\'now\') WHERE id = ?')
  .run(bcrypt.hashSync(password, 10), user.id);

console.log(`Akun demo (id ${user.id}, ${user.email}) aktif kembali dengan password baru.`);
console.log('Catatan: akun ini pemilik seluruh data kelas.');
db.close();
