/**
 * Halaman publik yang memakai kerangka beranda (pil header, tema gelap/terang)
 * tanpa sidebar modul. Isinya tetap data yang sama dengan modul Kegiatan
 * (/kegiatan) dan Keuangan (/keuangan), supaya tamu bisa membaca ringkasan
 * tanpa harus masuk ke menu administrasi.
 */

import db from '../db.js';
import { classOwner } from '../helpers.js';
import {
  DAYS,
  RIWAYAT_HARI,
  activeSemester,
  assignmentSummary,
  coursesForSemester,
  defaultFund,
  duesOutstanding,
  financeByCategory,
  financeHighlights,
  financeSummary,
  finishedAssignments,
  fundBySlug,
  kapital,
  listFunds,
  ringkas,
  tanggalSlash,
  historyAssignments,
  historyNotes,
  monthlyCashflow,
  overdueAssignments,
  pendingAssignments,
  recentNotes,
  semesterLabel,
  sharedExpenses,
  toPeriod,
  toSqlDate,
  todayCourses,
  unfinishedAssignments,
} from '../helpers.js';

/** "150000" -> "Rp 150.000" */
function rupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

/** "2026-03-10" -> "10 Mar 2026" supaya tabel tidak terlalu lebar. */
function tanggalPendek(iso) {
  if (!iso) return null;
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "14:30" -> "14.30" supaya gaya jam lokal konsisten. */
function jam(iso) {
  return iso ? String(iso).slice(0, 5).replace(':', '.') : null;
}

/** "2026-03-10T14:30" atau "2026-03-10" -> tanggal + jam terpisah. */
function pecahWaktu(iso) {
  if (!iso) return { tanggal: null, jam: null };
  return { tanggal: tanggalPendek(iso), jam: jam(iso) };
}

export default async function publikRoutes(app) {
  /* --------------------------------------------------------------------
   * Rekapan Kelas — ringkasan jadwal, tugas, agenda, dan catatan.
   * ----------------------------------------------------------------- */
  app.get('/rekapan', async (request, reply) => {
    const owner = classOwner();
    if (!owner) return reply.redirect('/');

    const semester = activeSemester(owner.id);
    const tugas = assignmentSummary(owner.id);

    // Batas riwayat: apa pun yang sudah lewat lebih dari RIWAYAT_HARI hari
    // keluar dari daftar aktif dan dipindahkan ke bagian Riwayat.
    const batasSql = `-${RIWAYAT_HARI}`;
    const agendaAktif = (limit) => db
      .prepare(`SELECT e.*, c.subject AS course_subject
                FROM class_events e
                LEFT JOIN courses c ON c.id = e.course_id
                WHERE e.user_id = ? AND e.starts_on >= date('now', ? || ' days')
                ORDER BY e.starts_on, e.starts_at${limit ? ' LIMIT ' + limit : ''}`)
      .all(owner.id, batasSql);
    const agendaRiwayat = db
      .prepare(`SELECT e.*, c.subject AS course_subject
                FROM class_events e
                LEFT JOIN courses c ON c.id = e.course_id
                WHERE e.user_id = ? AND e.starts_on < date('now', ? || ' days')
                ORDER BY e.starts_on DESC, e.id DESC`)
      .all(owner.id, batasSql);

    const agendaMendatang = agendaAktif(5);

    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('rekapan.ejs', {
      title: 'Rekapan Kelas',
      user: request.currentUser,
      owner,
      aktif: '/rekapan',
      semesterName: semesterLabel(semester),
      tugas,
      jadwalHariIni: todayCourses(owner.id),
      tugasDekatan: pendingAssignments(owner.id, 6),
      tugasTerlambat: overdueAssignments(owner.id, 6, RIWAYAT_HARI),
      agendaMendatang,
      catatan: recentNotes(owner.id, 5, RIWAYAT_HARI),
      semuaMatkul: coursesForSemester(owner.id, semester?.id),
      // Daftar penuh untuk modal "lihat semua" pada tiap kartu.
      semuaTugasBelum: unfinishedAssignments(owner.id, RIWAYAT_HARI, 999),
      semuaTugasSelesai: finishedAssignments(owner.id, 999),
      semuaAgenda: agendaAktif(null),
      semuaCatatan: recentNotes(owner.id, 999, RIWAYAT_HARI),
      riwayatHari: RIWAYAT_HARI,
      riwayatTugas: historyAssignments(owner.id, RIWAYAT_HARI, 999),
      riwayatCatatan: historyNotes(owner.id, 999, RIWAYAT_HARI),
      riwayatAgenda: agendaRiwayat,
      hariIni: toSqlDate(),
      kapital,
      DAYS,
      tanggalPendek,
      jam,
      pecahWaktu,
    });
  });

  /* --------------------------------------------------------------------
   * Rekap Keuangan — saldo kas, iuran, dan tunggangan.
   * ----------------------------------------------------------------- */
  app.get('/rekap-keuangan', async (request, reply) => {
    const owner = classOwner();
    if (!owner) return reply.redirect('/');

    const funds = listFunds(owner.id);
    const danaSlug = String(request.query?.dana ?? '').trim();
    const fund = (danaSlug ? fundBySlug(owner.id, danaSlug) : null) ?? defaultFund(owner.id);

    const total = financeSummary(owner.id, null, fund);
    const bulanIni = financeSummary(owner.id, toPeriod(), fund);
    const sorotan = financeHighlights(owner.id, fund);
    const arus = monthlyCashflow(owner.id, 6, fund);

    /* Rincian untuk pop-up tiap kartu angka: transaksi masuk & keluar,
       setoran anggota, tunggakan iuran, dan rebutan yang belum lunas. */
    const mutasiParams = [owner.id];
    let mutasiWhere = 't.user_id = ?';
    if (fund) {
      mutasiWhere += fund.is_default ? ' AND (t.fund_id IS NULL OR t.fund_id = ?)' : ' AND t.fund_id = ?';
      mutasiParams.push(fund.id);
    }
    const mutasi = db
      .prepare(`SELECT t.transacted_on, t.amount, t.note, t.type,
                       COALESCE(t.category, c.name, 'Umum') AS category
                FROM transactions t
                LEFT JOIN finance_categories c ON c.id = t.category_id
                WHERE ${mutasiWhere}
                ORDER BY t.transacted_on DESC, t.id DESC`)
      .all(...mutasiParams);

    const setoranParams = [owner.id];
    let setoranWhere = 'm.user_id = ?';
    if (fund) {
      setoranWhere += fund.is_default ? ' AND (p.fund_id IS NULL OR p.fund_id = ?)' : ' AND p.fund_id = ?';
      setoranParams.push(fund.id);
    }
    const setoranTerbaru = db
      .prepare(`SELECT p.paid_on, p.amount, p.transfer_via, m.name AS member_name
                FROM member_payments p JOIN members m ON m.id = p.member_id
                WHERE ${setoranWhere}
                ORDER BY p.paid_on DESC, p.id DESC LIMIT 50`)
      .all(...setoranParams);

    const rebutan = sharedExpenses(owner.id, { limit: 20 }).filter((e) => e.outstanding > 0);
    const tunggakan = duesOutstanding(owner.id, fund);

    /* Target iuran dihitung per dana.
       Kolom `members.target_amount` hanya menyimpan satu nilai untuk semua dana,
       jadi tidak bisa dipakai di sini: Dana Jalan-jalan misalnya ditagih
       300.000 sementara target bawaan anggota masih 250.000. Yang dipakai di
       sini adalah tagihan terakhir pada dana terpilih; kalau dana itu belum
       pernah ditagih, baru kembali ke target bawaan anggota. */
    let terbayarWhere = 'p.member_id = m.id';
    let targetWhere = 'd.member_id = m.id AND d.user_id = m.user_id';
    const anggotaParams = [];
    if (fund) {
      const pola = fund.is_default ? '(%s.fund_id IS NULL OR %s.fund_id = ?)' : '%s.fund_id = ?';
      terbayarWhere += ` AND ${pola.replaceAll('%s', 'p')}`;
      targetWhere += ` AND ${pola.replaceAll('%s', 'd')}`;
      anggotaParams.push(fund.id, fund.id);
    }
    anggotaParams.push(owner.id);

    const anggota = db
      .prepare(`SELECT m.*,
                  (SELECT COALESCE(SUM(amount), 0) FROM member_payments p WHERE ${terbayarWhere}) AS terbayar,
                  COALESCE((SELECT d.amount FROM dues d WHERE ${targetWhere}
                            ORDER BY d.period DESC, d.id DESC LIMIT 1), 0) AS target_dana
                FROM members m
                WHERE m.user_id = ?
                ORDER BY m.name`)
      .all(...anggotaParams)
      .map((m) => ({ ...m, target: m.target_dana || m.target_amount || 0 }));

    const target = anggota.reduce((a, m) => a + m.target, 0);
    const terbayar = anggota.reduce((a, m) => a + (m.terbayar || 0), 0);

    /* Tabel anggota dipaginasi supaya tidak memanjang terus mengikuti jumlah
       anggota. Total, progres, dan angka kartu tetap dihitung dari seluruh
       anggota, bukan hanya yang tampil di halaman ini. */
    const PER_HALAMAN = 10;
    const pencarian = String(request.query?.q ?? '').trim().slice(0, 100);
    const kataNama = pencarian.toLocaleLowerCase('id-ID').split(/\s+/);
    const hasilAnggota = anggota.filter((m) => {
      const nama = m.name.toLocaleLowerCase('id-ID');
      return kataNama.every((kata) => nama.includes(kata));
    });
    const totalHal = Math.max(1, Math.ceil(hasilAnggota.length / PER_HALAMAN));
    const halDiminta = Number.parseInt(String(request.query?.hal ?? '1'), 10);
    const hal = Number.isFinite(halDiminta) ? Math.min(Math.max(1, halDiminta), totalHal) : 1;
    const anggotaHal = hasilAnggota.slice((hal - 1) * PER_HALAMAN, hal * PER_HALAMAN);

    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('rekap-keuangan.ejs', {
      title: 'Rekap Keuangan',
      user: request.currentUser,
      owner,
      aktif: '/rekap-keuangan',
      fund,
      funds,
      total,
      bulanIni,
      sorotan,
      arus,
      anggota,
      anggotaHal,
      pencarian,
      jumlahHasil: hasilAnggota.length,
      hal,
      totalHal,
      perHalaman: PER_HALAMAN,
      /* Rentang baris di halaman ini, untuk tulisan "menampilkan 11-20 dari 30". */
      halMulai: hasilAnggota.length ? (hal - 1) * PER_HALAMAN + 1 : 0,
      halSelesai: Math.min(hal * PER_HALAMAN, hasilAnggota.length),
      totalTarget: target,
      totalTerbayar: terbayar,
      persenIuran: target > 0 ? Math.min(100, Math.round((terbayar / target) * 100)) : 0,
      // Rincian pop-up
      mutasiMasuk: mutasi.filter((t) => t.type === 'in').slice(0, 50),
      mutasiKeluar: mutasi.filter((t) => t.type === 'out').slice(0, 50),
      kategoriMasuk: financeByCategory(owner.id, 'in', toPeriod(), fund),
      kategoriKeluar: financeByCategory(owner.id, 'out', toPeriod(), fund),
      setoranTerbaru,
      tunggakan,
      rebutan,
      kapital,
      ringkas,
      tanggalSlash,
      rupiah,
    });
  });
}