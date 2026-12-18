/**
 * Audit integritas data: membandingkan path berkas yang disimpan di database
 * dengan berkas yang benar-benar ada di public/uploads, plus memeriksa
 * kesehatan database (WAL, integrity_check, foreign key).
 *
 * Jalankan: node scripts/audit-data.mjs
 */
import { readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../src/env.js';

loadEnv();
const { default: db } = await import('../src/db.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..');
const UPLOADS_DIR = join(PROJECT_ROOT, 'public', 'uploads');
const DB_PATH = process.env.DB_PATH || join(PROJECT_ROOT, 'server', 'data', 'app.db');

console.log('=== KESEHATAN DATABASE ===');
console.log('Lokasi DB :', DB_PATH);
console.log('Ukuran    :', (statSync(DB_PATH).size / 1024).toFixed(0), 'KB');
for (const w of ['-wal', '-shm']) {
  const p = DB_PATH + w;
  console.log(`Samping${w.padEnd(4)}:`, existsSync(p) ? (statSync(p).size / 1024).toFixed(0) + ' KB' : '(tidak ada)');
}
console.log('integrity :', db.prepare('PRAGMA integrity_check').get().integrity_check);
console.log('fk_check  :', JSON.stringify(db.prepare('PRAGMA foreign_key_check').all()));
console.log('journal   :', db.prepare('PRAGMA journal_mode').get().journal_mode);

console.log('\n=== PATH BERKAS DI DATABASE ===');
const kolomBerkas = [
  ['hero_media', 'file_path'],
  ['gallery', 'file_path'],
  ['gallery_extra', 'file_path'],
  ['users', 'logo_path'],
  ['users', 'hero_path'],
];

const semuaPath = new Map(); // path -> [sumber]
for (const [tabel, kolom] of kolomBerkas) {
  const rows = db.prepare(`SELECT ${kolom} AS p FROM ${tabel} WHERE ${kolom} IS NOT NULL AND ${kolom} <> ''`).all();
  for (const r of rows) {
    if (!semuaPath.has(r.p)) semuaPath.set(r.p, []);
    semuaPath.get(r.p).push(`${tabel}.${kolom}`);
  }
  console.log(`${tabel}.${kolom}: ${rows.length} baris`);
}

const filesDiDisk = existsSync(UPLOADS_DIR)
  ? new Set(readdirSync(UPLOADS_DIR).map((f) => `uploads/${f}`))
  : new Set();
console.log(`\nBerkas di ${UPLOADS_DIR}: ${filesDiDisk.size}`);

const hilang = [...semuaPath.keys()].filter((p) => !filesDiDisk.has(p));
const yatim = [...filesDiDisk].filter((p) => !semuaPath.has(p));

console.log(`\nTotal path unik di DB : ${semuaPath.size}`);
console.log(`Hilang di disk        : ${hilang.length}`);
for (const p of hilang) console.log(`   ✗ ${p}  <- ${semuaPath.get(p).join(', ')}`);
console.log(`Berkas tanpa rujukan  : ${yatim.length}`);
for (const p of yatim.slice(0, 20)) console.log(`   ? ${p}`);

console.log('\n=== JUMLAH DATA PER TABEL ===');
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all();
for (const t of tables) {
  console.log(`${t.name.padEnd(24)} ${db.prepare(`SELECT COUNT(*) n FROM "${t.name}"`).get().n}`);
}