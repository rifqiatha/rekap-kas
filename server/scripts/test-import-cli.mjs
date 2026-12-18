/**
 * Uji skrip impor CSV dari baris perintah: mengimpor CSV rekap ke periode
 * khusus dan memeriksa totals, lalu mengembalikan data demo apa adanya.
 *
 * Jalankan dengan `node scripts/test-import-cli.mjs` dari folder server.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-cli-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
await import('../src/seed.js');

const csvFile = join(dir, 'rekap.csv');
writeFileSync(csvFile, [
  'TANGGAL,TRANSFER VIA,NAMA,TARGET,DEBIT,KEKURANGAN,KETERANGAN',
  '21/09/2026,Transfer via Bank Jago,ZAKY KHAIRUL IKHSAN,250.000,120.000,130.000,Cicilan 1',
  '21/09/2026,Transfer via Bank Jago,FAHRI ALFARIJI,250.000,250.000,0,',
  ',,,500.000,370.000,130.000,',
].join('\n'), 'utf8');

const { iuranRekap } = await import('../src/helpers.js');
const owner = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');

const { execFileSync } = await import('node:child_process');
const keluar = execFileSync(process.execPath, ['scripts/import-rekap.mjs', csvFile, '2026-06'], { encoding: 'utf8' });
console.log(keluar.trim());

const rekap = iuranRekap(owner.id, '2026-06');
const gagal = [];
function cek(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) gagal.push(label);
}

cek('dua anggota diimpor', rekap.rows.length === 2, rekap.rows.map((r) => r.nama).join(', '));
cek('total target 500.000', rekap.totals.target === 500000, String(rekap.totals.target));
cek('total debit 370.000', rekap.totals.debit === 370000, String(rekap.totals.debit));
cek('total kekurangan 130.000', rekap.totals.kekurangan === 130000, String(rekap.totals.kekurangan));
cek('status lunas benar', rekap.rows.find((r) => r.nama === 'FAHRI ALFARIJI')?.lunas === true);
cek('keterangan tersimpan', rekap.rows.find((r) => r.nama === 'ZAKY KHAIRUL IKHSAN')?.keterangan === 'Cicilan 1');

db.close();
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);