/**
 * Menguji parser CSV rekap memakai potongan data asli dari lembar rekap.
 *
 * Jalankan dengan `node scripts/test-parser-csv.mjs` dari folder server.
 */
import { parseIuranCsv, iuranRekapCsv, tanggalSlash, tanggalSlashToSql } from '../src/helpers.js';

const contoh = [
  ',REKAP KEUANGAN,,,,,',
  ',UANG KAS KELAS,,,,,',
  ',,,,,,Update : 10/10/2026',
  'TANGGAL,TRANSFER VIA,NAMA,TARGET,DEBIT,KEKURANGAN,KETERANGAN',
  '21/09/2026,Transfer via Bank Jago,ADITIYA NUGROHO,250.000,120.000,130.000,Bukti Transfer Pemasukan dan Pengeluaran',
  '23/09/2026,Transfer via Bank Jago,ANDI FIRMANSYAH,250.000,250.000,0,',
  ',,NAMA TANPA TANGGAL,250.000,50.000,200.000,"Keterangan, dengan koma"',
  ',,,7.500.000,4.030.000,3.470.000,',
  ',Catatan :,,,,,',
  ',1. Target uang kas dapat digunakan untuk membuat jaket kelas,,,,,',
].join('\n');

const { rows, skipped } = parseIuranCsv(contoh);

console.log('baris terbaca:', rows.length, '| baris dilewati:', skipped);
for (const r of rows) {
  console.log(
    `  ${r.tanggal ?? '(tanpa tanggal)'} | ${r.nama} | target ${r.target} | debit ${r.debit} | via ${r.transfer_via || '-'} | ${r.keterangan}`
  );
}

console.log('\ntotal target:', rows.reduce((a, r) => a + r.target, 0));
console.log('total debit :', rows.reduce((a, r) => a + r.debit, 0));
console.log('tanggalSlash("2026-10-13") =', tanggalSlash('2026-10-13'));
console.log('tanggalSlashToSql("21/09/2026") =', tanggalSlashToSql('21/09/2026'));

const gagal = rows.length !== 3 || rows[0].debit !== 120000 || rows[1].tanggal !== '2026-09-23'
  || rows[2].keterangan !== 'Keterangan, dengan koma' || rows[2].tanggal !== null;
console.log(gagal ? '\nPARSER GAGAL' : '\nPARSER OK');
process.exit(gagal ? 1 : 0);