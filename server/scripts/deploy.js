#!/usr/bin/env node
/**
 * Deploy script untuk memastikan file tidak hilang saat deploy
 * Jalankan: node scripts/deploy.js
 * Atau: npm run deploy
 * 
 * Script ini:
 * 1. Backup database & uploads sebelum deploy
 * 2. Pull/latest code (jika pakai git)
 * 3. Install dependencies
 * 4. Run migrations
 * 5. Verify file integrity
 * 6. Restart server
 */

import { execSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// `.env` dibaca supaya pemeriksaan konfigurasi di bawah melihat nilai yang sama
// dengan yang dipakai server.
const { loadEnv } = await import('../src/env.js');
loadEnv();

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const PROJECT_ROOT = join(ROOT, '..');
const DATA_DIR = join(ROOT, 'data');
const BACKUP_DIR = join(ROOT, 'backups');

/* Folder foto mengikuti env UPLOADS_DIR, sama seperti server. */
const { folderUnggahanAbs, periksaUnggahan } = await import('../src/helpers.js');
const UPLOADS_DIR = folderUnggahanAbs();

function run(cmd, options = {}) {
  console.log(`$ ${cmd}`);
  try {
    execSync(cmd, {
      cwd: ROOT,
      stdio: 'inherit',
      ...options
    });
    return true;
  } catch (e) {
    console.error(`❌ Gagal: ${cmd}`);
    return false;
  }
}

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

async function deploy() {
  console.log('🚀 Memulai deploy...\n');

  // 0. Periksa konfigurasi produksi sebelum menyentuh apa pun.
  console.log('0️⃣ Periksa konfigurasi...');
  const peringatan = [];
  if (!process.env.SESSION_SECRET) {
    peringatan.push('SESSION_SECRET belum diisi — cookie sesi memakai nilai bawaan yang bisa ditebak.');
  }
  if (String(process.env.DEMO_LOGIN ?? '').toLowerCase() !== 'false') {
    peringatan.push('DEMO_LOGIN belum false — akun demo (password bawaan) masih bisa masuk.');
  }
  if (String(process.env.COOKIE_SECURE ?? '').toLowerCase() !== 'true') {
    peringatan.push('COOKIE_SECURE belum true — sesi akan ikut terkirim lewat HTTP.');
  }
  /* Folder foto default ada di dalam folder project yang tidak ikut ter-deploy.
     Kalau dibiarkan begitu, setiap deploy ke server baru membuat semua foto
     hilang: database menyimpan path-nya, tetapi berkasnya tidak pernah ikut. */
  if (!String(process.env.UPLOADS_DIR ?? '').trim()) {
    peringatan.push(
      `UPLOADS_DIR belum diisi — foto memakai ${UPLOADS_DIR} yang ada di dalam folder project. ` +
      'Folder ini tidak ikut ter-deploy, jadi foto akan hilang di server baru.'
    );
  }
  /* Photopath yang hilang tidak bisa dipulihkan dari database; berkasnya yang
     hilang. Jadi dicek sebelum deploy diteruskan. */
  const cekFoto = periksaUnggahan();
  if (cekFoto.hilang.length) {
    peringatan.push(
      `${cekFoto.hilang.length} berkas foto yang dirujuk database tidak ada di ${cekFoto.folder}. ` +
      'Salin folder uploads dari server lama sebelum deploy.'
    );
  }
  if (peringatan.length) {
    console.warn('   ⚠️ Perhatian:');
    for (const w of peringatan) console.warn(`      - ${w}`);
    console.warn('      (server lokal boleh begini; untuk situs online isi nilainya di environment)');
  } else {
    console.log('   ✅ Konfigurasi produksi lengkap');
  }
  console.log('');

  // 1. Pre-deploy backup
  console.log('1️⃣ Backup pre-deploy...');
  if (!run('node scripts/backup.js')) {
    console.error('❌ Backup gagal, deploy dibatalkan');
    process.exit(1);
  }
  console.log('✅ Backup selesai\n');

  // 2. Git pull (jika pakai git)
  // Repo git berada di root project, bukan di folder server. Sebelumnya hanya
  // dicek di folder server, jadi `git pull` praktis tidak pernah jalan padahal
  // deploy dianggap selesai.
  const gitAda =
    existsSync(join(ROOT, '.git')) || existsSync(join(PROJECT_ROOT, '.git'));
  if (gitAda) {
    console.log('2️⃣ Git pull...');
    if (!run('git pull', { cwd: PROJECT_ROOT })) {
      console.error('❌ Git pull gagal');
      process.exit(1);
    }
    console.log('✅ Git pull selesai\n');
  } else {
    console.log('2️⃣ Lewati git pull (repo tidak ditemukan)\n');
  }

  // 3. Install dependencies (hapus env NPM_CONFIG_ALLOW_SCRIPTS agar npm install jalan)
  console.log('3️⃣ Install dependencies...');
  if (!run('npm install', { env: { ...process.env, NPM_CONFIG_ALLOW_SCRIPTS: '' } })) {
    console.error('❌ npm install gagal');
    process.exit(1);
  }
  console.log('✅ Dependencies terinstall\n');

  // 4. Run migrations
  console.log('4️⃣ Run migrations...');
  // Migrations dijalankan otomatis saat server start (lihat src/migrations.js)
  console.log('✅ Migration otomatis saat server start\n');

  // 5. Verify uploads integrity
  console.log('5️⃣ Verifikasi uploads...');
  if (existsSync(UPLOADS_DIR)) {
    const files = readdirSync(UPLOADS_DIR);
    console.log(`   📁 ${files.length} file di ${UPLOADS_DIR}`);

    // Cek file corrupt (size 0)
    const corrupt = [];
    for (const f of files) {
      if (statSync(join(UPLOADS_DIR, f)).size === 0) corrupt.push(f);
    }
    if (corrupt.length) {
      console.warn(`   ⚠️ ${corrupt.length} file kosong (0 bytes):`, corrupt);
    } else {
      console.log('   ✅ Semua file ada dan tidak kosong');
    }

    /* Berkas yang dirujuk database tapi tidak ada = foto yang akan hilang.
       Ini dicek dan deploy berhenti di sini: melanjutkan hanya menghasilkan
       foto kosong tanpa jejak, dan penyebabnya jadi sulit ditelusuri. */
    const cek = periksaUnggahan();
    if (cek.hilang.length) {
      console.error(`   ❌ ${cek.hilang.length} berkas foto yang dirujuk database tidak ada:`);
      for (const p of cek.hilang.slice(0, 10)) console.error(`      - ${p}`);
      if (cek.hilang.length > 10) console.error(`      ...dan ${cek.hilang.length - 10} lainnya`);
      console.error('   Salin folder uploads dari server lama, atau `npm run restore <backup>`.');
      console.error('   Deploy dibatalkan agar tidak menyalin keadaan rusak ke server baru.');
      console.error('   Foto tidak hilang permanen selama berkas fisiknya masih ada di server lama.');
      process.exit(1);
    }
    if (cek.total) console.log(`   ✅ Semua ${cek.total} berkas foto yang dirujuk database tersedia`);
  } else {
    console.error(`   ❌ Folder uploads tidak ditemukan: ${UPLOADS_DIR}`);
    console.error('   Deploy dibatalkan. Set UPLOADS_DIR ke folder foto yang benar.');
    process.exit(1);
  }
  console.log('');

  // 6. Build (jika ada build step)
  if (existsSync(join(ROOT, 'package.json'))) {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    if (pkg.scripts?.build) {
      console.log('6️⃣ Build...');
      if (!run('npm run build')) {
        console.error('❌ Build gagal');
        process.exit(1);
      }
      console.log('✅ Build selesai\n');
    }
  }

  // 7. Restart PM2 / server
  console.log('7️⃣ Restart server...');
  // PM2 (opsional). Berkas ecosystem diletakkan di deploy/, jadi path-nya
  // disesuaikan agar tetap ditemukan dari folder server.
  const ecosystem = join(ROOT, 'deploy', 'ecosystem.config.cjs');
  if (existsSync(ecosystem)) {
    if (run('pm2 restart uang-kas || pm2 start ecosystem.config.js --cwd deploy', { stdio: 'inherit' })) {
      console.log('✅ Server restarted via PM2');
    } else {
      console.log('ℹ️ PM2 tidak ditemukan, restart manual diperlukan (systemd: systemctl restart uang-kas)');
    }
  } else {
    console.log('ℹ️ Berkas ecosystem PM2 tidak ada, restart manual diperlukan');
  }

  console.log('\n✅ Deploy selesai!');
  console.log('🎉 Aplikasi siap digunakan');
}

// Run
deploy().catch(err => {
  console.error('❌ Deploy gagal:', err.message);
  process.exit(1);
});