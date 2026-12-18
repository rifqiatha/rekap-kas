/**
 * Pembantu bersama: memastikan akun pengujian (`test@example.com`) ada.
 *
 * Dipakai skrip test yang memakai basis data sementara, supaya akun tersebut
 * ikut dibuat di sana. Akun demo tidak dipakai lagi karena sudah bisa
 * dikunci permanen untuk produksi.
 */

import bcrypt from 'bcryptjs';

export const EMAIL_TES = 'test@example.com';
export const USERNAME_TES = 'tes';
export const PASSWORD_TES = 'tes-kelas-2026';

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{email?: string, username?: string, password?: string}} [opsi]
 * @returns {{id: number, email: string, username: string}} akun pengujian
 */
export function pastikanAkunTes(db, opsi = {}) {
  const email = opsi.email ?? EMAIL_TES;
  const username = opsi.username ?? USERNAME_TES;
  const password = opsi.password ?? PASSWORD_TES;
  const hash = bcrypt.hashSync(password, 12);

  const ada = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (ada) {
    db.prepare('UPDATE users SET password = ?, is_active = 1 WHERE id = ?').run(hash, ada.id);
    return { id: ada.id, email, username };
  }

  const info = db
    .prepare('INSERT INTO users (name, username, email, password, role, mode) VALUES (?,?,?,?,?,?)')
    .run('Akun Tes', username, email, hash, 'admin', 'admin');
  return { id: Number(info.lastInsertRowid), email, username };
}