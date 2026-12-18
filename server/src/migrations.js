/**
 * Migrasi ringan untuk SQLite.
 *
 * Tabel baru dibuat lewat src/schema.sql dengan `CREATE TABLE IF NOT EXISTS`.
 * Kolom baru pada tabel yang sudah ada tidak bisa ditambahkan dengan cara itu,
 * jadi setiap kolom didaftarkan di sini dan ditambahkan hanya bila belum ada.
 * Dengan begitu basis data lama tetap bisa dipakai tanpa kehilangan data.
 */

/** @type {Array<[string, string, string]>} tabel, kolom, definisi kolom */
export const ADDED_COLUMNS = [
  // semesters — identitas semester, bukan cuma nomornya.
  ['semesters', 'title', "TEXT"],
  ['semesters', 'academic_year', "TEXT"],
  ['semesters', 'starts_on', "TEXT"],
  ['semesters', 'ends_on', "TEXT"],
  ['semesters', 'is_archived', 'INTEGER NOT NULL DEFAULT 0'],

  // courses — detail mata kuliah.
  ['courses', 'code', "TEXT"],
  ['courses', 'sks', 'INTEGER NOT NULL DEFAULT 0'],
  ['courses', 'kind', "TEXT NOT NULL DEFAULT 'teori'"],
  ['courses', 'color', "TEXT"],
  ['courses', 'note', "TEXT"],
  ['courses', 'is_active', 'INTEGER NOT NULL DEFAULT 1'],
  ['courses', 'order_no', 'INTEGER NOT NULL DEFAULT 0'],

  // assignments — status pengerjaan, prioritas, bobot nilai, dan lampiran.
  ['assignments', 'status', "TEXT NOT NULL DEFAULT 'belum'"],
  ['assignments', 'priority', "TEXT NOT NULL DEFAULT 'normal'"],
  ['assignments', 'weight', 'INTEGER NOT NULL DEFAULT 0'],
  ['assignments', 'assigned_by', "TEXT"],
  ['assignments', 'due_time', "TEXT"],
  ['assignments', 'link_url', "TEXT"],
  ['assignments', 'submitted_at', "TEXT"],
  ['assignments', 'score', 'REAL'],
  ['assignments', 'score_max', 'REAL'],
  ['assignments', 'reminder_days', 'INTEGER NOT NULL DEFAULT 1'],
  ['assignments', 'tags', "TEXT"],
  ['assignments', 'is_pinned', 'INTEGER NOT NULL DEFAULT 0'],

  // notes — catatan kelas: jenis, pertemuan, tag, dan pin.
  ['notes', 'user_id', 'INTEGER'],
  ['notes', 'kind', "TEXT NOT NULL DEFAULT 'materi'"],
  ['notes', 'meeting_no', 'INTEGER'],
  ['notes', 'noted_on', "TEXT"],
  ['notes', 'tags', "TEXT"],
  ['notes', 'is_pinned', 'INTEGER NOT NULL DEFAULT 0'],

  // course_groups — ketua kelompok.
  ['course_groups', 'leader_id', 'INTEGER'],

  // members — data anggota kelas.
  ['members', 'student_id', "TEXT"],
  ['members', 'role', "TEXT NOT NULL DEFAULT 'anggota'"],
  ['members', 'phone', "TEXT"],
  ['members', 'joined_on', "TEXT"],
  ['members', 'is_active', 'INTEGER NOT NULL DEFAULT 1'],

  // member_payments — pembayaran iuran yang terhubung ke tagihan periode.
  ['member_payments', 'due_id', 'INTEGER'],
  ['member_payments', 'period', "TEXT"],
  ['member_payments', 'proof', "TEXT"],

  // transactions — kas kelas: kategori, anggota, dan tanggal.
  ['transactions', 'category_id', 'INTEGER'],
  ['transactions', 'member_id', 'INTEGER'],
  ['transactions', 'budget_id', 'INTEGER'],
  ['transactions', 'counterparty', "TEXT"],
  ['transactions', 'reference', "TEXT"],
  ['transactions', 'is_approved', 'INTEGER NOT NULL DEFAULT 1'],

  // Dana terpisah (kas kelas, jalan-jalan, dst). NULL = Dana Kas Kelas.
  ['transactions', 'fund_id', 'INTEGER'],
  ['dues', 'fund_id', 'INTEGER'],
  ['member_payments', 'fund_id', 'INTEGER'],

  // users — peran, hak akses, dan status akun.
  ['users', 'role', "TEXT NOT NULL DEFAULT 'anggota'"],
  ['users', 'permissions', "TEXT"],
  ['users', 'is_active', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'last_login_at', "TEXT"],

  // users — besar logo di menu, dalam persen terhadap ukuran bawaan.
  ['users', 'logo_scale', 'INTEGER NOT NULL DEFAULT 100'],

  // users — efek latar beranda (blur & redup), terpisah mode gelap & terang.
  // Nilai bawaannya sama dengan efek yang dipakai sebelum kolom ini ada,
  // jadi menambahkan pengaturan ini tidak mengubah tampilan yang sudah jadi.
  ['users', 'hero_blur_dark', 'INTEGER NOT NULL DEFAULT 6'],
  ['users', 'hero_fade_dark', 'INTEGER NOT NULL DEFAULT 22'],
  ['users', 'hero_blur_light', 'INTEGER NOT NULL DEFAULT 6'],
  ['users', 'hero_fade_light', 'INTEGER NOT NULL DEFAULT 22'],
];

function tableExists(db, table) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(table);
}

function columnExists(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

/**
 * Menjalankan seluruh migrasi. Idempoten: menjalankannya berkali-kali tidak
 * mengubah apa pun yang sudah sesuai.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function runMigrations(db) {
  for (const [table, column, definition] of ADDED_COLUMNS) {
    if (!tableExists(db, table)) continue;
    if (columnExists(db, table, column)) continue;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  // Catatan lama belum punya user_id; isi dari courses sebagai induknya.
  db.exec(`UPDATE notes
           SET user_id = (SELECT c.user_id FROM courses c WHERE c.id = notes.course_id)
           WHERE user_id IS NULL`);

  // Pembayaran lama belum tahu periodenya; isi dari tanggal bayarnya.
  db.exec(`UPDATE member_payments
           SET period = substr(paid_on, 1, 7)
           WHERE period IS NULL AND paid_on IS NOT NULL`);

  // Pembayaran mengikuti dana milik tagihannya (NULL = Dana Kas Kelas).
  db.exec(`UPDATE member_payments
           SET fund_id = (SELECT d.fund_id FROM dues d WHERE d.id = member_payments.due_id)
           WHERE fund_id IS NULL AND due_id IS NOT NULL`);

  // Mode lama (admin/anggota) menjadi peran awal supaya akun yang sudah ada
  // tidak kehilangan aksesnya.
  db.exec(`UPDATE users SET role = mode WHERE role IS NULL OR role = ''`);

  migrateUserLogin(db);
  migrateFunds(db);
}

/**
 * Login memakai email atau username, jadi email tidak lagi wajib ada.
 *
 * Basis data lama dibuat dengan `email TEXT NOT NULL UNIQUE`, dan SQLite tidak
 * bisa melepas batasan NOT NULL lewat ALTER TABLE. Karena itu tabel dibangun
 * ulang: definisinya disalin dari sqlite_master, batasan NOT NULL pada email
 * dilepas, lalu kolom username disisipkan. Idempoten: basis data yang sudah
 * mengikuti bentuk baru dilewati.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 */
function migrateUserLogin(db) {
  if (!tableExists(db, 'users')) return;

  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'")
    .get();
  const sqlLama = row?.sql ?? '';
  const emailSudahOpsional = !/email\s+TEXT\s+NOT\s+NULL/i.test(sqlLama);
  const sudahAdaUsername = /\busername\b/i.test(sqlLama);
  if (emailSudahOpsional && sudahAdaUsername) return;

  let sqlBaru = sqlLama.replace(/\bemail\s+TEXT\s+NOT\s+NULL\b/i, 'email TEXT');
  if (!sudahAdaUsername) {
    sqlBaru = sqlBaru.replace(
      /(^\s*email\s+TEXT[^\n]*\n)/im,
      '$1  username TEXT UNIQUE,\n'
    );
  }
  sqlBaru = sqlBaru.replace(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?users\b/i, 'CREATE TABLE users_baru');

  //Fk dimatikan selama rebuild: proses ini menghapus dan mengganti tabel
  // induk yang dirujuk hampir semua tabel lain.
  const fkAwal = db.prepare('PRAGMA foreign_keys').get().foreign_keys;
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    // Sisa tabel sementara dari percobaan yang terhenti dibuang lebih dulu,
    // supaya migrasi ini tetap bisa dijalankan ulang.
    db.exec('DROP TABLE IF EXISTS users_baru');
    db.exec(sqlBaru);
    // Kolom yang belum ada di tabel lama (mis. username) diisi NULL, sisanya
    // disalin apa adanya.
    const kolomBaru = db
      .prepare('PRAGMA table_info(users_baru)')
      .all()
      .map((c) => c.name);
    const kolomLama = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
    const sumber = kolomBaru.map((k) => (kolomLama.has(k) ? `"${k}"` : 'NULL'));
    db.exec(
      `INSERT INTO users_baru (${kolomBaru.map((k) => `"${k}"`).join(', ')})
       SELECT ${sumber.join(', ')} FROM users`
    );
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_baru RENAME TO users');
  } finally {
    db.exec(`PRAGMA foreign_keys = ${fkAwal ? 'ON' : 'OFF'}`);
  }
}

/** Dana bawaan: kartu kas utama dan kartu jalan-jalan. */
const DEFAULT_FUNDS = [
  ['Dana Kas Kelas', 'kas', 'Dana utama kelas: setoran anggota, kegiatan, dan kebutuhan kelas.', 'indigo', 1],
  ['Dana Jalan-jalan', 'jalan-jalan', 'Dana outing kelas yang dikumpulkan terpisah dari kas utama.', 'emerald', 0],
];

/**
 * Menyiapkan tabel dana dan mengikat tagihan ke dana.
 *
 * Batasan uniknya lama hanya (member_id, period). Karena satu anggota boleh
 * punya tagihan pada dua dana sekaligus (mis. kas dan jalan-jalan pada bulan
 * yang sama), tabel dues dibangun ulang dengan fund_id ikut dalam batasan.
 * Idempoten: hanya dijalankan bila dana atau batasan lamanya masih belum ada.
 */
function migrateFunds(db) {
  if (!tableExists(db, 'funds')) return;

  const addFund = db.prepare(
    `INSERT OR IGNORE INTO funds (user_id, name, slug, description, color, is_default)
     VALUES (?,?,?,?,?,?)`
  );
  for (const user of db.prepare('SELECT DISTINCT user_id FROM members').all().concat(db.prepare('SELECT id AS user_id FROM users').all())) {
    for (const f of DEFAULT_FUNDS) addFund.run(user.user_id, ...f);
  }

  const sudahBaru = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='dues'")
    .get().sql.includes('UNIQUE (member_id, period, fund_id)');
  if (sudahBaru) return;

  // Tagihan lama belum punya dana: masukkan ke dana utama agar tidak ada NULL.
  db.exec(`UPDATE dues
           SET fund_id = (SELECT f.id FROM funds f WHERE f.user_id = dues.user_id AND f.is_default = 1)
           WHERE fund_id IS NULL`);

  db.exec(`CREATE TABLE IF NOT EXISTS dues_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    fund_id INTEGER REFERENCES funds(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    due_on TEXT,
    status TEXT NOT NULL DEFAULT 'belum' CHECK (status IN ('belum','lunas','ditunda')),
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (member_id, period, fund_id)
  );
  INSERT INTO dues_new (id, user_id, member_id, fund_id, period, amount, due_on, status, note, created_at, updated_at)
    SELECT id, user_id, member_id, fund_id, period, amount, due_on, status, note, created_at, updated_at FROM dues;
  DROP TABLE dues;
  ALTER TABLE dues_new RENAME TO dues;
  CREATE INDEX IF NOT EXISTS idx_dues_user_period ON dues(user_id, period);`);

  // Pembayaran lama ikut ke dana utama bila belum punya dana.
  db.exec(`UPDATE member_payments
           SET fund_id = (SELECT f.id FROM funds f WHERE f.user_id = (SELECT m.user_id FROM members m WHERE m.id = member_payments.member_id) AND f.is_default = 1)
           WHERE fund_id IS NULL`);
}