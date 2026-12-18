/**
 * Pembacaan berkas `.env` tanpa dependensi tambahan.
 *
 * Isi berkas hanya dipakai untuk mengisi variabel yang belum ada di
 * environment, jadi variabel yang sudah diberikan platform hosting (atau
 * terminal) selalu menang dan `.env` tidak menimpa konfigurasi produksi.
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Letak kandidat `.env`, dari folder paling dekat sampai root project. */
const CANDIDATES = [
  process.env.ENV_FILE,
  join(HERE, '..', '.env'),
  join(HERE, '..', '..', '.env'),
].filter(Boolean);

/** Buang tanda kutip dan spasi di sekitar nilai. */
function rapikan(value) {
  let v = String(value ?? '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  return v.trim();
}

export function loadEnv() {
  const file = CANDIDATES.map((p) => resolve(p)).find((p) => existsSync(p));
  if (!file) return { file: null, jumlah: 0 };

  const isi = readFileSync(file, 'utf8');
  let jumlah = 0;

  for (const baris of isi.split(/\r?\n/)) {
    const barisBersih = baris.trim();
    if (!barisBersih || barisBersih.startsWith('#')) continue;

    const titik = barisBersih.indexOf('=');
    if (titik < 1) continue;

    const kunci = barisBersih.slice(0, titik).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(kunci)) continue;

    // Nilai "${NAMA}" mengacu ke variabel lain, misalnya APP_NAME="${APP_NAME}".
    const nilai = rapikan(barisBersih.slice(titik + 1)).replace(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g,
      (_, nama) => process.env[nama] ?? ''
    );

    if (process.env[kunci] === undefined) {
      process.env[kunci] = nilai;
      jumlah += 1;
    }
  }

  return { file, jumlah };
}