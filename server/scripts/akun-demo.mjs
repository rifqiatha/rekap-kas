#!/usr/bin/env node
/**
 * Mengunci atau membuka akun demo.
 *
 * Akun demo (demo@example.com / password) dipakai skrip pengujian, jadi di
 * mesin pengembangan tetap aktif. Sebelum situs dipublish, akun ini dikunci
 * supaya password bakunya tidak jadi pintu masuk admin:
 *
 *   npm run akun:demo -- kunci     # nonaktifkan + ganti password jadi acak
 *   npm run akun:demo -- buka      # aktifkan kembali (password di set ulang)
 *   npm run akun:demo -- status    # lihat keadaan sekarang
 */

import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import db from '../src/db.js';

const EMAIL = 'demo@example.com';
const [, , aksi = 'status'] = process.argv;

const user = db.prepare('SELECT id, name, email, is_active FROM users WHERE email = ?').get(EMAIL);
if (!user) {
  console.error(`Akun ${EMAIL} tidak ada. Jalankan \`npm run seed\` lebih dulu.`);
  process.exit(1);
}

function status() {
  const data = db.prepare('SELECT id, name, email, is_active FROM users WHERE email = ?').get(EMAIL);
  console.log(`${data.name} <${data.email}> — ${data.is_active ? 'AKTIF' : 'TERKUNCI'}`);
  return data;
}

if (aksi === 'status') {
  status();
} else if (aksi === 'kunci') {
  if (!user.is_active) {
    console.log('Akun demo sudah terkunci.');
  } else {
    // Password diganti menjadi nilai acak, jadi mengaktifkan kembali pun tidak
    // cukup untuk masuk tanpa knowing password baru.
    const acak = randomBytes(32).toString('hex');
    db.prepare("UPDATE users SET is_active = 0, password = ? WHERE id = ?").run(bcrypt.hashSync(acak, 12), user.id);
    console.log('Akun demo dikunci: nonaktif + password diganti acak.');
    console.log('Pemilik data kelas tetap tersimpan; hanya masuknya yang ditutup.');
  }
} else if (aksi === 'buka') {
  const password = process.env.DEMO_PASSWORD || 'password';
  db.prepare('UPDATE users SET is_active = 1, password = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), user.id);
  console.log(`Akun demo diaktifkan lagi dengan password: "${password}".`);
} else {
  console.error('Pemakaian: node scripts/akun-demo.mjs [kunci|buka|status]');
  process.exit(1);
}

db.close();