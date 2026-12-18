import fs from 'node:fs';

const file = 'src/routes/admin.js';
let s = fs.readFileSync(file, 'utf8');

// Replace the first few lines up to the first function
const oldHeader = `import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { LOGO_SCALE, classOwner } from '../helpers.js';
import { ROLE_PRESETS, ROLES, can, listUsers, permissionCatalog, serializePermissions } from '../permissions.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Folder statis dilayani dari <root project>/public (lihat app.js), jadi
// unggahan ditulis tiga tingkat di atas folder src/routes.
const UPLOAD_DIR = join(__dirname, '..', '..', '..', 'public', 'uploads');

/**
 * Jenis berkas yang boleh diunggah: gambar (termasuk logo vektor) dan font.
 * SVG tetap boleh karena mucha logo kelas dalam bentuk vektor, tetapi berkas
 * di folder uploads disajikan dengan header sandbox sehingga skrip di
 * dalamnya tidak berjalan (lihat src/app.js).
 */
const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/svg+xml': 'svg',
  'font/woff2': 'woff2',
  'font/woff': 'woff',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'application/font-woff2': 'woff2',
  'application/font-woff': 'woff',
  'application/x-font-ttf': 'ttf',
  'application/vnd.ms-fontobject': 'eot',
  'application/x-font-opentype': 'otf',
  // Video untuk galeri kenangan
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-msvideo': 'avi',
  'video/x-matroska': 'mkv',
};

/** Batas ukuran berkas (base64 menambah sekitar 33%). Tidak ada batas kecil. */
const MAX_UPLOAD_BYTES = Math.max(8, Number(process.env.UPLOAD_MAX_MB) || 32) * 1024 * 1024;

export const JENIS_BERKAS = IMAGE_TYPES;

/**
 * Menyimpan data URL sebagai berkas.
 *
 * @returns {string|null} path relatif dari folder public, atau null bila data
 *   tidak valid atau memuat jenis berkas yang tidak diizinkan.
 */
function simpanGambar(dataUrl) {
  const cocok = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(dataUrl ?? ''));
  if (!cocok) return null;

  const ext = IMAGE_TYPES[cocok[1].toLowerCase()];
  if (!ext) return null;

  const buffer = Buffer.from(cocok[2], 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) return null;

  mkdirSync(UPLOAD_DIR, { recursive: true });
  const nama = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  writeFileSync(join(UPLOAD_DIR, nama), buffer);
  return \`uploads/\${nama}\`;
}

/** Menampilkan ukuran berkas dengan satuan yang enak dibaca. */
export function ukuranBerkas(byte) {
  const n = Number(byte ?? 0);
  if (!n) return '-';
  if (n < 1024) return \`\${n} B\`;
  if (n < 1024 * 1024) return \`\${(n / 1024).toFixed(0)} KB\`;
  return \`\${(n / (1024 * 1024)).toFixed(1)} MB\`;
}

/** Menghapus berkas gambar lama saat diganti atau dihapus. */
function hapusGambar(pathRelatif) {
  if (!pathRelatif) return;
  const target = join(UPLOAD_DIR, pathRelatif.replace(/^uploads[\\/]/, ''));
  rmSync(target, { force: true });
}

/** Ukuran berkas yang tersimpan, untuk ditampilkan di halaman tampilan. */
function ukuranTersimpan(pathRelatif) {
  if (!pathRelatif) return 0;
  try {
    return statSync(join(UPLOAD_DIR, pathRelatif.replace(/^uploads[\\/]/, ''))).size;
  } catch {
    return 0;
  }
}

export default async function adminRoutes(app) {`;

const newHeader = `import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { LOGO_SCALE, classOwner, IMAGE_TYPES, MAX_UPLOAD_BYTES, simpanGambar, ukuranBerkas, hapusGambar, UPLOAD_DIR } from '../helpers.js';
import { ROLE_PRESETS, ROLES, can, listUsers, permissionCatalog, serializePermissions } from '../permissions.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Folder statis dilayani dari <root project>/public (lihat app.js), jadi
// unggahan ditulis tiga tingkat di atas folder src/routes.
// UPLOAD_DIR sekarang diambil dari helpers.js

export default async function adminRoutes(app) {`;

if (s.includes(oldHeader)) {
  s = s.replace(oldHeader, newHeader);
  fs.writeFileSync(file, s);
  console.log('Updated admin.js header');
} else {
  console.log('Header pattern not found, trying alternative...');
  // Try a simpler approach - just replace the imports and remove constants
  const lines = s.split('\n');
  let inConstants = false;
  let newLines = [];
  let skipUntilFunction = false;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    if (line.includes('import { LOGO_SCALE, classOwner } from') && !line.includes('IMAGE_TYPES')) {
      newLines.push("import { LOGO_SCALE, classOwner, IMAGE_TYPES, MAX_UPLOAD_BYTES, simpanGambar, ukuranBerkas, hapusGambar, UPLOAD_DIR } from '../helpers.js';");
      continue;
    }
    
    if (line.trim() === 'const UPLOAD_DIR = join(__dirname, \'..\', \'..\', \'..\', \'public\', \'uploads\');') {
      newLines.push('// UPLOAD_DIR sekarang diambil dari helpers.js');
      continue;
    }
    
    if (line.trim().startsWith('const IMAGE_TYPES = {')) {
      skipUntilFunction = true;
      continue;
    }
    
    if (skipUntilFunction) {
      if (line.trim() === 'export default async function adminRoutes(app) {') {
        skipUntilFunction = false;
        newLines.push(line);
      }
      continue;
    }
    
    if (line.trim().startsWith('const MAX_UPLOAD_BYTES =')) {
      continue;
    }
    
    if (line.trim() === 'export const JENIS_BERKAS = IMAGE_TYPES;') {
      continue;
    }
    
    if (line.trim().startsWith('function simpanGambar(') || line.trim().startsWith('function hapusGambar(') || line.trim().startsWith('function ukuranTersimpan(')) {
      continue;
    }
    
    if (line.trim() === '}' && i > 0 && lines[i-1].trim().startsWith('return')) {
      // Might be end of a function we're skipping
      if (skipUntilFunction) continue;
    }
    
    newLines.push(line);
  }
  
  s = newLines.join('\n');
  fs.writeFileSync(file, s);
  console.log('Updated admin.js via line-by-line');
}