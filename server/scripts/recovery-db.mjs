/**
 * Perbaikan: membangun ulang basis data yang "malformed" dari berkas lama.
 *
 * Corruption jatuh pada satu tabel sisa (nope) yang dibuat oleh skrip debug,
 * jadi seluruh tabel nyata masih bisa dibaca. Skrip ini membuat basis data
 * baru dari schema.sql, lalu menyalin isi setiap tabel dari berkas lama.
 */

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = process.argv[2];
const dst = process.argv[3];
if (!src || !dst) {
  console.error('Pakai: node scripts/recovery-db.mjs <db-lama> <db-baru>');
  process.exit(1);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const schemaSql = readFileSync(join(ROOT, 'src', 'schema.sql'), 'utf8');
const { runMigrations } = await import(pathToFileURL(join(ROOT, 'src', 'migrations.js')).href);

rmSync(dst, { force: true });
const baru = new DatabaseSync(dst);
baru.exec(schemaSql);
runMigrations(baru);

const lama = new DatabaseSync(src, { readOnly: true });

// Tabel nyata dari berkas lama; tabel sisa (mis. nope) dan internal dilewati.
const tabel = lama
  .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all()
  .filter((t) => t.sql && t.name !== 'nope');

// Baris induk (users) harus ada sebelum baris anak (transactions, notes, dll),
// jadi pemeriksaan relasi dimatikan selama penyalinan.
baru.exec('PRAGMA foreign_keys = OFF');
baru.exec('BEGIN');
for (const t of tabel) {
  const kolomLama = lama.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => c.name);
  const kolomBaru = new Set(baru.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => c.name));
  const kolom = kolomLama.filter((k) => kolomBaru.has(k));
  if (!kolom.length) {
    console.log('lewati (tidak ada kolom sama):', t.name);
    continue;
  }

  const daftar = kolom.join(', ');
  const rows = lama.prepare(`SELECT ${daftar} FROM ${t.name}`).all();
  if (!rows.length) {
    console.log(`${t.name.padEnd(24)} 0 baris`);
    continue;
  }

  const insert = baru.prepare(
    `INSERT INTO ${t.name} (${daftar}) VALUES (${kolom.map(() => '?').join(', ')})`
  );
  try {
    for (const r of rows) insert.run(...kolom.map((k) => r[k]));
  } catch (e) {
    console.log(`GAGAL menyalin ${t.name}:`, e.message);
    console.log('contoh baris:', JSON.stringify(rows[0]));
    console.log('fk sekarang:', baru.prepare('PRAGMA foreign_keys').get());
    throw e;
  }
  console.log(`${t.name.padEnd(24)} ${rows.length} baris`);
}
baru.exec('COMMIT');

// Baris sqlite_sequence ikut agar id berikutnya tidak bertabrakan.
try {
  for (const r of lama.prepare("SELECT name, seq FROM sqlite_sequence").all()) {
    const ada = baru.prepare('SELECT name FROM sqlite_master WHERE type = ? AND name = ?').get('table', r.name);
    if (ada) baru.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(r.name, r.seq);
  }
} catch {
  // Tabel lama belum punya entri urutan; tidak masalah.
}

baru.exec('PRAGMA foreign_key_check');
baru.exec('PRAGMA foreign_keys = ON');
const rusak = baru.prepare('PRAGMA integrity_check').all();
console.log('\nintegrity:', rusak[0]?.integrity_check ?? rusak);
console.log('fk check:', baru.prepare('PRAGMA foreign_key_check').all().length, 'masalah');

lama.close();
baru.close();
console.log('Basis data baru tersimpan di', dst);
