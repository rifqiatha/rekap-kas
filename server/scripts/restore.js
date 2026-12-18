#!/usr/bin/env node
/**
 * Restore database + uploads dari satu backup.
 *
 * Dipakai saat pindah ke hosting baru, atau saat data ikut rusak. Database dan
 * folder uploads direstore **berupa satu paket** karena keduanya saling
 * bergantung: database menyimpan path `uploads/...`, jadi database tanpa
 * berkas foto akan tampil kosong persis seperti gejala "foto hilang".
 *
 * Pakai:
 *   npm run restore                       # backup terbaru
 *   npm run restore backup-2026-...       # backup tertentu
 *   npm run restore -- --dry-run          # periksa dulu, tanpa menulis
 *   npm run restore -- --folder <nama>    # dari folder yang belum dikompresi
 *
 * Sebelum menulis apa pun, skrip ini memindahkan data yang ada ke folder
 * `backups/sebelum-restore-<waktu>`, jadi tidak ada yang hilang permanen.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync,
  statSync, copyFileSync, rmSync, renameSync, cpSync,
} from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PROJECT_ROOT = join(ROOT, '..');
const DATA_DIR = join(ROOT, 'data');
const BACKUP_DIR = join(ROOT, 'backups');

/* Path tujuan mengikuti env yang sama dengan server: DB_PATH dan UPLOADS_DIR.
   Kalau env tidak diisi, pakai lokasi bawaan. */
const DB_TUJUAN = process.env.DB_PATH || join(DATA_DIR, 'app.db');
const UPLOADS_TUJUAN = String(process.env.UPLOADS_DIR || '').trim() || join(PROJECT_ROOT, 'public', 'uploads');

const argumen = process.argv.slice(2);
const dryRun = argumen.includes('--dry-run');
const folderArg = argumen.indexOf('--folder');
const namaFolder = folderArg >= 0 ? argumen[folderArg + 1] : null;
const namaDiminta = argumen.find((a) => !a.startsWith('--') && a !== namaFolder) || null;

function gagal(pesan) {
  console.error(`\n❌ ${pesan}\n`);
  process.exit(1);
}

/** Semua backup yang tersedia, terbaru lebih dulu. */
function daftarBackup() {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('backup-'))
    .filter((f) => {
      const p = join(BACKUP_DIR, f);
      return statSync(p).isDirectory() || f.endsWith('.zip');
    })
    .sort()
    .reverse();
}

/** Ambil isi backup ke folder sementara; kembalikan path foldernya. */
function siapkanIsiBackup(nama) {
  const p = join(BACKUP_DIR, nama);
  if (statSync(p).isDirectory()) return p;

  const sementara = mkdtempSync(join(tmpdir(), 'uang-kas-restore-'));
  try {
    execFileSync('unzip', ['-q', '-o', p, '-d', sementara], { stdio: 'pipe' });
  } catch {
    try {
      execFileSync(
        'powershell',
        ['-NoProfile', '-Command', `Expand-Archive -Path '${p}' -DestinationPath '${sementara}' -Force`],
        { stdio: 'pipe' }
      );
    } catch {
      rmSync(sementara, { recursive: true, force: true });
      gagal(`Tidak bisa membuka ${nama}. Isi zip-nya mungkin rusak.`);
    }
  }
  /* Backup mengompres foldernya sendiri, jadi hasil unzip punya satu folder
     di dalam folder sementara. */
  const isi = readdirSync(sementara);
  const dalam = isi.length === 1 && statSync(join(sementara, isi[0])).isDirectory();
  return dalam ? join(sementara, isi[0]) : sementara;
}

function fmt(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/* ---------------------------------------------------------------------- */

const semua = daftarBackup();
if (!semua.length) {
  gagal(`Belum ada backup di ${BACKUP_DIR}.`);
}

const terpilih = namaDiminta || semua[0];
if (!namaDiminta && !namaFolder) {
  console.log(`Memakai backup terbaru: ${terpilih}\n`);
}

const sumber = siapkanIsiBackup(terpilih);

/* Backup versi lama ikut menyimpan app.db-wal/-shm dari database aslinya.
   Pasangannya tidak cocok dengan app.db hasil VACUUM INTO, dan SQLite akan
   menolak membacanya ("database disk image is malformed"). Karena app.db di
   dalam backup sudah utuh, berkas-berkas itu cukup dihapus dari salinan
   sementara — bukan dari data asli. */
for (const Bekas of ['app.db-wal', 'app.db-shm']) {
  const sisa = join(sumber, Bekas);
  if (existsSync(sisa)) {
    rmSync(sisa, { force: true });
    console.log(`   (membuang ${Bekas} basi dari backup ini)`);
  }
}

/* Validasi isi backup sebelum menyentuh apa pun. */
const dbSumber = ['app.db'].map((n) => join(sumber, n)).find((p) => existsSync(p));
const uploadsSumber = join(sumber, 'uploads');
const meta = existsSync(join(sumber, 'meta.json'))
  ? JSON.parse(readFileSync(join(sumber, 'meta.json'), 'utf8'))
  : {};

if (!dbSumber) {
  gagal(`Backup ${terpilih} tidak berisi app.db.`);
}

console.log('Isi backup:');
console.log(`   database : ${basename(dbSumber)} (${fmt(statSync(dbSumber).size)})`);
const jumlahUploads = existsSync(uploadsSumber) ? readdirSync(uploadsSumber).length : 0;
console.log(`   uploads  : ${jumlahUploads} berkas`);
if (meta.timestamp) console.log(`   dibuat   : ${meta.timestamp}`);

/* Daftar foto yang dirujuk database, lalu cek mana yang ikut terbackup. */
const { DatabaseSync } = await import('node:sqlite');
const cekDb = new DatabaseSync(dbSumber, { readOnly: true });
const dirujuk = [
  ...new Set(
    cekDb
      .prepare(`SELECT file_path AS p FROM hero_media WHERE file_path <> ''
                UNION SELECT file_path FROM gallery WHERE file_path <> ''
                UNION SELECT file_path FROM gallery_extra WHERE file_path <> ''
                UNION SELECT logo_path FROM users WHERE logo_path IS NOT NULL AND logo_path <> ''
                UNION SELECT hero_path FROM users WHERE hero_path IS NOT NULL AND hero_path <> ''`)
      .all()
      .map((r) => r.p)
  ),
];
cekDb.close();

const punya = new Set(
  existsSync(uploadsSumber) ? readdirSync(uploadsSumber).map((f) => `uploads/${f}`) : []
);
const fotoTidakAda = dirujuk.filter((p) => !punya.has(p));

console.log('');
if (fotoTidakAda.length) {
  console.warn(`⚠️ ${fotoTidakAda.length} foto yang dirujuk database TIDAK ada di backup:`);
  for (const p of fotoTidakAda.slice(0, 10)) console.warn(`   - ${p}`);
  if (fotoTidakAda.length > 10) console.warn(`   ...dan ${fotoTidakAda.length - 10} lainnya`);
  console.warn('   Restore tetap boleh jalan, tapi foto-foto itu akan tetap kosong.');
} else if (dirujuk.length) {
  console.log(`✅ Semua ${dirujuk.length} foto yang dirujuk database ikut ada di backup.`);
} else {
  console.log('ℹ️ Backup ini tidak berisi rujukan foto.');
}

if (dryRun) {
  console.log('\n--dry-run: tidak ada yang diubah.');
  rmSync(sumber, { recursive: true, force: true });
  process.exit(0);
}

/* ---------------------------------------------------------------------- */

console.log('\nMenyimpan data yang ada sekarang sebelum ditimpa...');
const sebelum = join(BACKUP_DIR, `sebelum-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(sebelum, { recursive: true });
if (existsSync(DB_TUJUAN)) {
  copyFileSync(DB_TUJUAN, join(sebelum, 'app.db'));
  console.log(`   ✓ database lama -> ${sebelum}`);
} else {
  console.log('   ℹ️ belum ada database di server ini');
}
if (existsSync(UPLOADS_TUJUAN)) {
  cpSync(UPLOADS_TUJUAN, join(sebelum, 'uploads'), { recursive: true });
  console.log(`   ✓ uploads lama  -> ${sebelum}`);
}

console.log('\nMenulis data baru...');
mkdirSync(dirname(DB_TUJUAN), { recursive: true });
/* Berkas WAL/SHM ikut dibuang: kalau dibiarkan, SQLite bisa memakai WAL lama
   yang tidak cocok dengan app.db yang baru. */
for (const s of ['-wal', '-shm']) {
  const f = DB_TUJUAN + s;
  if (existsSync(f)) rmSync(f, { force: true });
}
copyFileSync(dbSumber, DB_TUJUAN);
console.log(`   ✓ database -> ${DB_TUJUAN}`);

if (jumlahUploads) {
  mkdirSync(UPLOADS_TUJUAN, { recursive: true });
  cpSync(uploadsSumber, UPLOADS_TUJUAN, { recursive: true, force: true });
  console.log(`   ✓ uploads  -> ${UPLOADS_TUJUAN} (${jumlahUploads} berkas)`);
} else {
  console.log('   ℹ️ backup ini tidak berisi uploads — folder yang ada tidak disentuh');
}

console.log('\n✅ Restore selesai.');
console.log('   Jalankan ulang server supaya perubahan terbaca.');
if (fotoTidakAda.length) {
  console.log(`   Ingat: ${fotoTidakAda.length} foto masih perlu disalin manual dari server lama.`);
}