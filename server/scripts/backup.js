#!/usr/bin/env node
/**
 * Backup script untuk database dan folder uploads
 * Jalankan: node scripts/backup.js
 * Atau: npm run backup
 *
 * Folder uploads berada di root project (`<root>/public/uploads`), bukan di
 * dalam folder server, jadi path-nya dihitung dari root project.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const { loadEnv } = await import('../src/env.js');
loadEnv();

const { default: db } = await import('../src/db.js');
const { folderUnggahanAbs } = await import('../src/helpers.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PROJECT_ROOT = join(ROOT, '..');
const DATA_DIR = join(ROOT, 'data');
/* Folder unggahan mengikuti env UPLOADS_DIR, sama seperti server supaya
   backup selalu diambil dari folder yang benar-benar dilayani. */
const UPLOADS_DIR = folderUnggahanAbs();
const BACKUP_DIR = join(ROOT, 'backups');

const DB_FILE = join(DATA_DIR, 'app.db');
const DB_WAL = join(DATA_DIR, 'app.db-wal');
const DB_SHM = join(DATA_DIR, 'app.db-shm');

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function humanSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Jalankan perintah tanpa shell, supaya jalan sama di Windows dan Linux. */
function run(cmd, args, options = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', ...options });
}

/**
 * Kompres folder backup. Dicoba berurutan: `zip` (Linux/PowerShell punya
 * alias), lalu `Compress-Archive` (Windows). Kalau semuanya gagal, folder
 * mentah tetap dipertahankan supaya tidak ada data yang hilang.
 *
 * @returns {string|null} nama berkas zip, atau null bila tidak terkompres
 */
function kompres(backupPath, backupName) {
  const zipPath = join(BACKUP_DIR, `${backupName}.zip`);

  try {
    run('zip', ['-r', zipPath, backupName, '-q'], { cwd: BACKUP_DIR });
    return `${backupName}.zip`;
  } catch {
    // Lanjut ke Compress-Archive di bawah.
  }

  try {
    run(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${backupPath}' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: 'ignore' }
    );
    return `${backupName}.zip`;
  } catch {
    return null;
  }
}

/**
 * Salin database menjadi satu berkas yang utuh.
 *
 * Database SQLite dipakai mode WAL, jadi sebagian data terbaru masih berada di
 * berkas `app.db-wal` dan belum masuk ke `app.db`. Kalau hanya `app.db` yang
 * disalin, data itu ikut hilang — backup terlihat berhasil tapi isinya kurang.
 * `VACUUM INTO` menuliskan seluruh isi database (termasuk yang masih di WAL)
 * ke satu berkas baru yang tidak bergantung pada `-wal` sama sekali.
 *
 * @returns {string} path berkas database hasil salinan
 */
function salinDatabaseUtuh(dbAsal, dbTujuan) {
  const db = new DatabaseSync(dbAsal, { readOnly: true });
  try {
    /* -wal ikut ikut dibaca oleh koneksi ini, jadi VACUUM INTO melihat data
       yang baru saja ditulis walau belum di-checkpoint. */
    db.exec(`VACUUM INTO '${dbTujuan.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  return dbTujuan;
}

async function backup() {
  const ts = timestamp();
  const backupName = `backup-${ts}`;
  const backupPath = join(BACKUP_DIR, backupName);

  ensureDir(BACKUP_DIR);
  ensureDir(backupPath);

  console.log(`📦 Mulai backup: ${backupName}`);
  console.log(`📁 Target: ${backupPath}`);

  // 1. Backup database (SQLite) — satu berkas utuh, tanpa bergantung pada WAL.
  console.log('\n1️⃣ Backup database...');
  if (!existsSync(DB_FILE)) {
    console.error(`   ❌ Database tidak ditemukan: ${DB_FILE}`);
    process.exit(1);
  }
  const dbSalinan = join(backupPath, 'app.db');
  try {
    salinDatabaseUtuh(DB_FILE, dbSalinan);
  } catch (e) {
    /* Berhenti di sini: lebih baik backup gagal total daripada menyimpan
       app.db yang tidak utuh. Backup setengah jadi lebih berbahaya karena
       terlihat berhasil. */
    console.error(`   ❌ Gagal membuat salinan database yang utuh: ${e.message}`);
    console.error('      Data lama tidak disentuh. Coba jalankan lagi setelah server dimatikan.');
    process.exit(1);
  }
  console.log(`   ✓ app.db (${humanSize(statSync(dbSalinan).size)}, mandiri tanpa -wal)`);

  /* `-wal`/`-shm` sengaja TIDAK ikut disimpan. app.db di atas sudah utuh,
     sedangkan `-wal` berasal dari database yang lain — menyertakannya
     membuat SQLite membaca WAL yang tidak cocok dan melaporkan
     "database disk image is malformed" saat restore. */

  // 2. Backup uploads
  console.log('\n2️⃣ Backup uploads...');
  const daftarUploads = existsSync(UPLOADS_DIR) ? readdirSync(UPLOADS_DIR) : [];
  if (existsSync(UPLOADS_DIR)) {
    console.log(`   ${daftarUploads.length} file ditemukan di ${UPLOADS_DIR}`);
    const uploadsBackup = join(backupPath, 'uploads');
    ensureDir(uploadsBackup);

    let totalSize = 0;
    for (const file of daftarUploads) {
      const src = join(UPLOADS_DIR, file);
      if (!statSync(src).isFile()) continue;
      copyFileSync(src, join(uploadsBackup, file));
      totalSize += statSync(src).size;
    }
    console.log(`   ✓ ${daftarUploads.length} file (${humanSize(totalSize)})`);
  } else {
    console.log('   ⚠️ Folder uploads tidak ditemukan');
  }

  /* Daftar path yang dirujuk database. Kalau berkas-berkas ini tidak ikut
     backup, database-nya jadi tidak berguna: fotonya tetap hilang begitu
     direstore ke server lain. */
  const pathDirujuk = db.prepare(`SELECT file_path AS p FROM hero_media WHERE file_path <> ''
                                  UNION SELECT file_path FROM gallery WHERE file_path <> ''
                                  UNION SELECT file_path FROM gallery_extra WHERE file_path <> ''
                                  UNION SELECT logo_path FROM users WHERE logo_path IS NOT NULL AND logo_path <> ''
                                  UNION SELECT hero_path FROM users WHERE hero_path IS NOT NULL AND hero_path <> ''`)
    .all()
    .map((r) => r.p);
  const ada = new Set(daftarUploads.map((f) => `uploads/${f}`));
  const tidakTerbackup = pathDirujuk.filter((p) => !ada.has(p));

  // 3. Metadata backup
  console.log('\n3️⃣ Menyimpan metadata...');
  const meta = {
    timestamp: new Date().toISOString(),
    version: '2.0',
    /* Nama berkas database mandiri; `dbFiles` lama disimpan supaya skrip
       restore versi sebelumnya tidak langsung rusak. */
    dbFile: 'app.db',
    dbFiles: ['app.db'],
    uploadsDir: UPLOADS_DIR,
    uploadsCount: daftarUploads.length,
    /* Rujukan gambar, supaya restore bisa memverifikasi kelengkapan. */
    referencedPaths: pathDirunjukSorted(pathDirujuk),
    missingFromBackup: tidakTerbackup,
  };
  writeFileSync(join(backupPath, 'meta.json'), JSON.stringify(meta, null, 2));

  if (tidakTerbackup.length) {
    console.warn(`   ⚠️ ${tidakTerbackup.length} berkas yang dirujuk database tidak ikut terbackup:`);
    for (const p of tidakTerbackup.slice(0, 10)) console.warn(`      - ${p}`);
    console.warn('      Database direstore tanpa berkas ini akan tampil tanpa foto.');
  } else if (pathDirujuk.length) {
    console.log(`   ✓ Semua ${pathDirujuk.length} berkas foto ikut terbackup`);
  }

  // 4. Compress
  console.log('\n4️⃣ Kompresi (zip)...');
  const zipName = kompres(backupPath, backupName);
  if (zipName) {
    console.log(`   ✓ ${zipName}`);
    rmSync(backupPath, { recursive: true, force: true });
    console.log('   🗑️ Folder mentah dihapus');
  } else {
    console.log('   ⚠️ Tidak ada alat kompresi (zip atau Compress-Archive), folder mentah disimpan');
  }

  // 5. Cleanup old backups (keep last 7)
  console.log('\n5️⃣ Cleanup backup lama (>7)...');
  const backups = readdirSync(BACKUP_DIR)
    .filter(f => f.startsWith('backup-'))
    .sort()
    .reverse();

  const keep = 7;
  let deleted = 0;
  for (let i = keep; i < backups.length; i++) {
    const old = join(BACKUP_DIR, backups[i]);
    rmSync(old, { recursive: true, force: true });
    console.log(`   🗑️ ${backups[i]}`);
    deleted++;
  }
  console.log(`   ${deleted} backup lama dihapus`);

  console.log('\n✅ Backup selesai!');
  console.log(`📍 Lokasi: ${BACKUP_DIR}`);
  console.log('💡 Pasangkan dengan `npm run restore <nama-backup>` di server tujuan.');
}

/** Urutkan daftar path supaya isi meta.json stabil antar-jalannya. */
function pathDirunjukSorted(list) {
  return [...list].sort();
}

// Run
backup().catch(err => {
  console.error('❌ Backup gagal:', err.message);
  process.exit(1);
});