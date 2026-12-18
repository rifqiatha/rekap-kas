/**
 * Seeder: akun demo, data kegiatan kelas, dan data keuangan kas kelas.
 *
 * Aman dijalankan berulang kali — setiap bagian dicek dulu sebelum ditulis,
 * jadi data yang sudah ada tidak tertimpa.
 *
 * Jalankan dengan `npm run seed`.
 */

import bcrypt from 'bcryptjs';
import db from './db.js';
import {
  ensureDefaultCategories, toPeriod, toSqlDate,
} from './helpers.js';

const DUES_PER_MEMBER = 25000;

/* ------------------------------------------------------------------ akun */

const hash = await bcrypt.hash('password', 10);
const existing = db.prepare('SELECT id FROM users WHERE username = ?').get('demo');
let userId;

if (existing) {
  userId = existing.id;
  db.prepare('UPDATE users SET password = ?, role = ? WHERE id = ?').run(hash, 'admin', userId);
  console.log('Akun demo sudah ada:', userId);
} else {
  const info = db
    .prepare('INSERT INTO users (name, username, email, password, role, mode, timezone, brand_title, brand_tagline) VALUES (?,?,?,?,?,?,?,?,?)')
    .run('Demo User', 'demo', 'demo@example.com', hash, 'admin', 'admin', 'Asia/Jakarta', 'Uang Kas Kelas', 'Kegiatan & kas kelas 3A');
  userId = Number(info.lastInsertRowid);
  console.log('Akun demo dibuat:', userId);
}

ensureDefaultCategories(userId);

/* -------------------------------------------------------------- semester */

const period = toPeriod();
const [year, month] = period.split('-').map(Number);

function ensureSemester(number, extra) {
  const found = db.prepare('SELECT * FROM semesters WHERE user_id = ? AND number = ?').get(userId, number);
  if (found) return found;
  const info = db
    .prepare(`INSERT INTO semesters (user_id, number, title, academic_year, starts_on, ends_on, is_active)
              VALUES (?,?,?,?,?,?,?)`)
    .run(userId, number, extra.title, extra.academic_year, extra.starts_on, extra.ends_on, extra.is_active);
  return db.prepare('SELECT * FROM semesters WHERE id = ?').get(Number(info.lastInsertRowid));
}

const semester = ensureSemester(3, {
  title: 'Ganjil',
  academic_year: `${year}/${year + 1}`,
  starts_on: `${year}-08-01`,
  ends_on: `${year}-12-20`,
  is_active: 1,
});
db.prepare('UPDATE semesters SET is_active = 0 WHERE user_id = ? AND id <> ?').run(userId, semester.id);

/* ------------------------------------------------------ mata kuliah & MK */

/**
 * Jadwal semester 3 (waktu kelas 16.40–21.30, sebagian daring).
 * `day` memakai angka: 1 Senin … 6 Sabtu, 0 Minggu.
 */
const courses = [
  // Senin 17.30 – 21.30
  { code: 'SBD', subject: 'Sistem Basis Data', lecturer: 'SDZ Suwanda Aditya Saputra', room: 'R503', day: 1, start: '17:30', end: '21:30', sks: 3, kind: 'teori' },
  { code: 'UIUX', subject: 'UI/UX Design', lecturer: 'WFH Wahyutama Fitri Hidayat', room: 'R503', day: 1, start: '17:30', end: '21:30', sks: 3, kind: 'praktikum' },

  // Selasa 17.30 – 21.30
  { code: 'JARKOM', subject: 'Jaringan Komputer', lecturer: 'YNU Yosep Nuryaman', room: 'R502', day: 2, start: '17:30', end: '21:30', sks: 3, kind: 'teori' },
  { code: 'STAT', subject: 'Statistika', lecturer: 'USH Mushliha', room: 'R502', day: 2, start: '17:30', end: '21:30', sks: 3, kind: 'teori' },

  // Rabu 17.30 – 20.50 (daring)
  { code: 'PGD', subject: 'Pengarahan Data Sains', lecturer: 'SLK Shynde Limar Kinanti', room: 'Online', day: 3, start: '17:30', end: '20:50', sks: 2, kind: 'seminar' },
  { code: 'PKN', subject: 'Pendidikan Kewarganegaraan', lecturer: 'DSN Dessy Suryani', room: 'Online', day: 3, start: '17:30', end: '20:50', sks: 2, kind: 'teori' },

  // Kamis 18.10 – 20.50
  { code: 'PJARKOM', subject: 'Praktikum Jaringan Komputer', lecturer: 'MOU Mugi Raharjo', room: 'BSI Cengkareng', day: 4, start: '18:10', end: '20:50', sks: 2, kind: 'praktikum' },

  // Sabtu 16.40 – 18.10 (daring)
  { code: 'BINDO', subject: 'Bahasa Indonesia', lecturer: 'VSW Ventianus Sarwoyo', room: 'Online', day: 6, start: '16:40', end: '18:10', sks: 2, kind: 'teori' },
];

if (!db.prepare('SELECT COUNT(*) c FROM courses WHERE user_id = ?').get(userId).c) {
  const insert = db.prepare(
    `INSERT INTO courses (user_id, semester_id, day_of_week, starts_at, ends_at, subject, code, lecturer, room, sks, kind)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  );
  for (const c of courses) {
    insert.run(userId, semester.id, c.day, `${c.start}:00`, `${c.end}:00`, c.subject, c.code, c.lecturer, c.room, c.sks, c.kind);
  }
  console.log('Mata kuliah dibuat:', courses.length);
}

const courseRows = db.prepare('SELECT * FROM courses WHERE user_id = ? ORDER BY id').all(userId);
const byCode = Object.fromEntries(courseRows.map((c) => [c.code, c]));

/* --------------------------------------------------------------- tugas */

const soon = new Date();
soon.setDate(soon.getDate() + 2);
const later = new Date();
later.setDate(later.getDate() + 9);
const overdue = new Date();
overdue.setDate(overdue.getDate() - 3);
const stale = new Date();
stale.setDate(stale.getDate() - 25);

const assignments = [
  { code: 'SBD', title: 'Tugas 1 — ERD Perpustakaan', status: 'dikerjakan', priority: 'tinggi', due: later, weight: 10, description: 'Buat ERD untuk sistem peminjaman perpustakaan: minimal 5 entitas, lengkap dengan relasi dan kardinalitas.', tags: 'uts, kelompok', assigned_by: 'SDZ Suwanda Aditya Saputra' },
  { code: 'SBD', title: 'Normalisasi till 3NF', status: 'belum', priority: 'normal', due: soon, weight: 5, description: 'Kerjakan lembar normalisasi sampai 3NF. Unggah sebelum pukul 23:59.', tags: 'praktikum' },
  { code: 'STAT', title: 'Latihan Soal Distribusi Normal', status: 'belum', priority: 'normal', due: later, weight: 5, description: 'Kerjakan 10 soal nomor ganjil, focuses pada penduga parameter.', tags: '' },
  { code: 'JARKOM', title: 'Analisis Topologi Jaringan', status: 'selesai', priority: 'normal', due: overdue, weight: 10, description: 'Bandingkan topologi star, bus, dan ring beserta kelebihan/kekurangannya.', tags: '' },
  { code: 'PGD', title: 'Tugas Bab 1 — Alur Khuliah Data Sains', status: 'belum', priority: 'mendesak', due: soon, weight: 20, description: 'Tulis alur khuliah data sains beserta contoh penerapannya pada data kelas.', tags: 'tugas besar' },
  { code: 'BINDO', title: 'Esai — Kontrol Sosial', status: 'belum', priority: 'rendah', due: null, weight: 0, description: 'Baca bab 4-5 buku, lalu susun garis besar esai.', tags: 'bacaan' },
  // Tenggatnya sudah lewat jauh: otomatis masuk bagian Riwayat di halaman publik.
  { code: 'STAT', title: 'Laporan Praktikum Statistik 1', status: 'belum', priority: 'normal', due: stale, weight: 5, description: 'Kumpulkan laporan praktikum pengukuran tendensi sentral.', tags: 'praktikum' },
];

if (!db.prepare('SELECT COUNT(*) c FROM assignments WHERE user_id = ?').get(userId).c) {
  const insert = db.prepare(
    `INSERT INTO assignments (user_id, course_id, subject, title, due_at, due_time, description,
                              status, priority, weight, assigned_by, tags, reminder_days)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)`
  );
  for (const a of assignments) {
    const course = byCode[a.code];
    insert.run(
      userId, course.id, course.subject, a.title, a.due ? toSqlDate(a.due) : null, '23:59',
      a.description, a.status, a.priority, a.weight, a.assigned_by || null, a.tags || null
    );
  }
  console.log('Tugas dibuat:', assignments.length);
}

const assignmentRows = db.prepare('SELECT * FROM assignments WHERE user_id = ? ORDER BY id').all(userId);

if (!db.prepare('SELECT COUNT(*) c FROM assignment_notes').get().c) {
  const insert = db.prepare('INSERT INTO assignment_notes (assignment_id, title, body, kind, is_pinned) VALUES (?,?,?,?,?)');
  const first = assignmentRows[0];
  if (first) {
    insert.run(first.id, 'Skema awal', 'Entitas: anggota, buku, peminjaman, petugas.', 'rixikan', 0);
    insert.run(first.id, 'CHECKLIST presentasi', '1. Latar belakang\n2. Rancangan ERD\n3. Contoh query', 'ide', 1);
  }
  const second = assignmentRows[1];
  if (second) {
    insert.run(second.id, 'Normalisasi', 'Pastikan setiap tabel sudah 3NF: tidak ada dependensi transitif.', 'rixikan', 0);
  }
  console.log('Catatan tugas dibuat');
}

/* ------------------------------------------------------ catatan kelas */

if (!db.prepare('SELECT COUNT(*) c FROM notes').get().c) {
  const insert = db.prepare(
    'INSERT INTO notes (user_id, course_id, title, body, kind, meeting_no, noted_on, tags, is_pinned) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  const today = toSqlDate();
  const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toSqlDate(d); };
  if (byCode.SBD) {
    insert.run(userId, byCode.SBD.id, 'Konsep dasar basis data', 'Basis data adalah kumpulan data terstruktur yang saling terkait.\n\nKomponen utama:\n- Entitas\n- Atribut\n- Relasi\n- Kardinalitas', 'materi', 1, today, 'dasar', 1);
    insert.run(userId, byCode.SBD.id, 'Perbedaan DDL dan DML', 'DDL untuk mendefinisikan struktur (CREATE, ALTER, DROP), DML untuk memanipulasi data (SELECT, INSERT, UPDATE, DELETE).', 'ringkasan', 2, today, 'sql', 0);
  }
  if (byCode.JARKOM) {
    insert.run(userId, byCode.JARKOM.id, 'Model OSI dan TCP/IP', 'Ingat urutan lapisan OSI: Physical sampai Application. Lapisan mana yang.handle alamat IP?', 'materi', 1, today, 'jaringan', 0);
  }
  if (byCode.PGD) {
    insert.run(userId, byCode.PGD.id, 'Alur khuliah data sains', '1. Definisikan masalah\n2. Kumpulkan data\n3. Bersihkan\n4. Analisis\n5. Interpretasi\n6. communicating', 'materi', 1, today, 'data sains', 0);
  }
  if (byCode.PKN) {
    insert.run(userId, byCode.PKN.id, 'Kewarganegaraan dan hak wajib', 'Catatan pengantar: hak dan kewajiban warga negara sebagai fondasi bernegara. Diskusi kelas minggu depan.', 'materi', 1, today, 'pkn', 0);
  }
  // Sudah lewat lebih dari 14 hari: pindah ke bagian Riwayat halaman publik.
  if (byCode.SBD) {
    insert.run(userId, byCode.SBD.id, 'Notasi relasional dan kunci', 'Kunci kandidat, kunci utama, dan kunci asing beserta contoh pemakaiannya pada ERD.', 'ringkasan', 3, inDays(-21), 'sql', 0);
  }
  if (byCode.JARKOM) {
    insert.run(userId, byCode.JARKOM.id, 'Subnetting dasar', 'Cara menghitung jumlah host per subnet dari prefix CIDR.', 'materi', 2, inDays(-18), 'jaringan', 0);
  }
  console.log('Catatan kelas dibuat');
}

/* -------------------------------------------------------- agenda kegiatan */

if (!db.prepare('SELECT COUNT(*) c FROM class_events').get().c) {
  const insert = db.prepare(
    'INSERT INTO class_events (user_id, course_id, title, kind, starts_on, starts_at, ends_at, room, description) VALUES (?,?,?,?,?,?,?,?,?)'
  );
  const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return toSqlDate(d); };
  insert.run(userId, null, 'Rapat kelas: koordinasi UTS', 'rapat', inDays(4), '16:00', '17:30', 'R503', 'Bahas pembagian kelompok dan jadwal UTS.');
  insert.run(userId, byCode.SBD ? byCode.SBD.id : null, 'Batas pengumpulan tugas 1', 'kunggather', inDays(9), '23:00', '23:59', 'Online', 'Unggah file tugas 1 Sistem Basis Data.');
  insert.run(userId, null, 'Ujian tengah semester', 'ujian', inDays(16), '17:30', '20:50', 'R503', null);
  insert.run(userId, byCode.STAT ? byCode.STAT.id : null, 'Kuis statistika deskriptif', 'ujian', inDays(-20), '07:00', '09:00', 'R502', 'Kuis sudah dilaksanakan dan hasilnya sudah diumumkan.');
  console.log('Agenda dibuat');
}

/* ------------------------------------------------------------- anggota */

const memberNames = [
  ['Ahmad Fauzi', '22105123', 'ketua'],
  ['Bunga Lestari', '22105124', 'bendahara'],
  ['Candra Wijaya', '22105125', 'anggota'],
  ['Dewi Anggraini', '22105126', 'anggota'],
  ['Eko Prasetyo', '22105127', 'anggota'],
  ['Fitri Handayani', '22105128', 'anggota'],
];

if (!db.prepare('SELECT COUNT(*) c FROM members WHERE user_id = ?').get(userId).c) {
  const insert = db.prepare(
    'INSERT INTO members (user_id, ledger_id, name, student_id, role, joined_on, target_amount, is_active) VALUES (?,?,?,?,?,?,?,1)'
  );
  const ledger = db.prepare('SELECT id FROM ledgers WHERE user_id = ? ORDER BY id LIMIT 1').get(userId);
  memberNames.forEach(([name, nim, role], index) => {
    insert.run(userId, ledger?.id ?? null, name, nim, role, toSqlDate(new Date(year - 1, 7, index + 1)), DUES_PER_MEMBER);
  });
  console.log('Anggota dibuat:', memberNames.length);
}

const members = db.prepare('SELECT * FROM members WHERE user_id = ? ORDER BY id').all(userId);

/* --------------------------------------------------------- iuran & kas */

if (!db.prepare('SELECT COUNT(*) c FROM member_payments').get().c) {
  const insert = db.prepare(
    'INSERT INTO member_payments (member_id, amount, transfer_via, paid_on, note, period) VALUES (?,?,?,?,?,?)'
  );
  const lastMonth = toPeriod(new Date(year, month - 2, 15));
  // Empat anggota sudah bayar iuran bulan lalu, dua orang menunggak.
  members.slice(0, 4).forEach((m, i) => {
    const d = toSqlDate(new Date(year, month - 2, 5 + i));
    insert.run(m.id, DUES_PER_MEMBER, 'Transfer via Bank Jago', d, null, lastMonth);
  });
  console.log('Pembayaran iuran contoh dibuat');
}

if (!db.prepare('SELECT COUNT(*) c FROM dues').get().c) {
  const insert = db.prepare(
    'INSERT INTO dues (user_id, member_id, period, amount, due_on, status, note) VALUES (?,?,?,?,?,?,?)'
  );
  const dueOn = toSqlDate(new Date(year, month - 1, 10));
  members.forEach((m, i) => {
    // Tiga anggota lunas, sisanya menunggak agar daftar tunggakan terlihat nyata.
    const lunas = i < 3;
    insert.run(userId, m.id, period, DUES_PER_MEMBER, dueOn, lunas ? 'lunas' : 'belum', null);
  });

  // Hubungkan pembayaran bulan lalu dengan tagihan bulan lalu.
  const lastMonth = toPeriod(new Date(year, month - 2, 15));
  const duesLast = db.prepare('SELECT * FROM dues WHERE period = ?').all(lastMonth);
  const payments = db.prepare('SELECT * FROM member_payments WHERE period = ?').all(lastMonth);
  const link = db.prepare('UPDATE member_payments SET due_id = ? WHERE id = ?');
  for (const due of duesLast) {
    const payment = payments.find((p) => p.member_id === due.member_id);
    if (payment) link.run(due.id, payment.id);
  }
  console.log('Tagihan iuran dibuat');
}

if (!db.prepare('SELECT COUNT(*) c FROM transactions WHERE user_id = ?').get(userId).c) {
  const cat = db.prepare('SELECT * FROM finance_categories WHERE user_id = ?').all(userId);
  const find = (name) => cat.find((c) => c.name === name);
  const insert = db.prepare(
    `INSERT INTO transactions (user_id, transacted_on, type, category, category_id, amount, note, member_id, source)
     VALUES (?,?,?,?,?,?,?,?, 'web')`
  );
  const monthStart = (day) => toSqlDate(new Date(year, month - 1, day));

  insert.run(userId, monthStart(2), 'in', 'Iuran Kelas', find('Iuran Kelas')?.id ?? null, 75000, 'Iuran 3 anggota', null);
  insert.run(userId, monthStart(3), 'in', 'Iuran Kelas', find('Iuran Kelas')?.id ?? null, 50000, 'Iuran 2 anggota', null);
  insert.run(userId, monthStart(5), 'out', 'ATK', find('ATK')?.id ?? null, 85000, 'Spidol, kertas, dan lakban', null);
  insert.run(userId, monthStart(8), 'out', 'Konsumsi', find('Konsumsi')?.id ?? null, 120000, 'Konsumsi rapat kelas', null);
  insert.run(userId, monthStart(12), 'in', 'Donasi', find('Donasi')?.id ?? null, 100000, 'Donasi alumni', null);
  insert.run(userId, monthStart(15), 'out', 'Transportasi', find('Transportasi')?.id ?? null, 60000, 'Transport study group', null);
  console.log('Transaksi kas dibuat');
}

if (!db.prepare('SELECT COUNT(*) c FROM budgets').get().c) {
  const cat = db.prepare('SELECT * FROM finance_categories WHERE user_id = ?').all(userId);
  const insert = db.prepare('INSERT INTO budgets (user_id, category_id, period, amount, note) VALUES (?,?,?,?,?)');
  insert.run(userId, cat.find((c) => c.name === 'Konsumsi')?.id ?? 0, period, 300000, 'Anggaran konsumsi rapat & acara kelas');
  insert.run(userId, cat.find((c) => c.name === 'ATK')?.id ?? 0, period, 150000, 'Perlengkapan kantor');
  insert.run(userId, cat.find((c) => c.name === 'Transportasi')?.id ?? 0, period, 200000, 'Transport kegiatan lapangan');
  console.log('Anggaran dibuat');
}

if (!db.prepare('SELECT COUNT(*) c FROM shared_expenses').get().c) {
  const cat = db.prepare('SELECT * FROM finance_categories WHERE user_id = ?').all(userId);
  const spentOn = toSqlDate(new Date(year, month - 1, 8));
  const info = db.prepare(
    'INSERT INTO shared_expenses (user_id, title, category_id, spent_on, paid_by_member_id, total_amount, split_method, note) VALUES (?,?,?,?,?,?,?,?)'
  ).run(userId, 'ATK kelompok 4', cat.find((c) => c.name === 'ATK')?.id ?? null, spentOn, members[1]?.id ?? null, 120000, 'equal', 'Dibeli bendahara di toko ATK dekat kampus');
  const expenseId = Number(info.lastInsertRowid);

  const base = Math.floor(120000 / 4);
  const remainder = 120000 - base * 4;
  const insertShare = db.prepare(
    'INSERT INTO shared_expense_shares (shared_expense_id, member_id, amount, paid_amount, status) VALUES (?,?,?,?,?)'
  );
  members.slice(0, 4).forEach((m, index) => {
    const amount = base + (index < remainder ? 1 : 0);
    const paid = index === 0 ? amount : index === 1 ? amount : 0;
    insertShare.run(expenseId, m.id, amount, paid, paid >= amount ? 'lunas' : 'belum');
  });
  console.log('Rebutan dibuat');
}

/* --------------------------------------------------- catatan kas kelas */

if (!db.prepare('SELECT COUNT(*) c FROM class_notes').get().c) {
  const insert = db.prepare('INSERT INTO class_notes (user_id, body, order_no) VALUES (?,?,?)');
  [
    'Target uang kas dapat digunakan untuk membuat jaket kelas',
    'Uang kas dapat dipinjamkan dengan catatan harus adanya kesepakatan dari seluruh anggota kelas',
    'Selain membuat jaket, uang kas dapat digunakan untuk membeli keperluan kelas atau musibah anggota kelas dengan catatan harus adanya kesepakatan oleh seluruh anggota kelas',
  ].forEach((body, index) => insert.run(userId, body, index + 1));
  console.log('Catatan kas dibuat');
}

console.log('Seed selesai. Masuk dengan demo / password (atau demo@example.com)');