PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  -- Masuk memakai salah satu dari keduanya: email atau username. Keduanya boleh
  -- kosong selama minimal salah satu terisi, jadi email tidak lagi NOT NULL.
  email TEXT UNIQUE,
  username TEXT UNIQUE,
  password TEXT NOT NULL,
  google_id TEXT UNIQUE,
  google_access_token TEXT,
  google_refresh_token TEXT,
  google_token_expires_at TEXT,
  google_document_id TEXT,
  telegram_chat_id TEXT,
  channel_recipient TEXT,
  mode TEXT NOT NULL DEFAULT 'admin',
  timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  logo_path TEXT,
  hero_path TEXT,
  brand_title TEXT,
  brand_tagline TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ledger_id INTEGER REFERENCES ledgers(id) ON DELETE SET NULL,
  transacted_on TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('in','out')),
  category TEXT NOT NULL DEFAULT 'Umum',
  amount INTEGER NOT NULL,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'web',
  telegram_message_id TEXT,
  is_synced_to_docs INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_user_date ON transactions(user_id, transacted_on);
CREATE INDEX IF NOT EXISTS idx_tx_synced ON transactions(is_synced_to_docs);

CREATE TABLE IF NOT EXISTS ledgers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'iuran',
  sheet_gid INTEGER,
  first_data_row INTEGER NOT NULL DEFAULT 40,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ledger_id INTEGER REFERENCES ledgers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  target_amount INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  synced_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS member_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  transfer_via TEXT NOT NULL DEFAULT 'Transfer via Bank Jago',
  paid_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mp_member_date ON member_payments(member_id, paid_on);

CREATE TABLE IF NOT EXISTS semesters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, number)
);

CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES semesters(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  subject TEXT NOT NULL,
  lecturer TEXT,
  room TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_courses_user_day ON courses(user_id, day_of_week);

CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  title TEXT NOT NULL,
  due_at TEXT,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS course_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  group_number INTEGER NOT NULL,
  title TEXT,
  note TEXT,
  member_ids TEXT,
  leader_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

/* ---------------------------------------------------------------------------
 * Modul "Kegiatan Kelas" dan "Keuangan Kelas".

   Tabel di atas dibuat oleh versi pertama aplikasi. Bagian di bawah ini
   menambahkan tabel baru (CREATE TABLE IF NOT EXISTS, aman diulang) sedangkan
   kolom tambahan pada tabel lama ditangani oleh src/migrations.js.
   --------------------------------------------------------------------------- */

/* Agenda kegiatan kelas yang bukan jadwal rutin: rapat kelas, ujian, acara,
   hari libur, kegiatan luar kampus. */
CREATE TABLE IF NOT EXISTS class_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'lainnya',
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  starts_at TEXT,
  ends_at TEXT,
  room TEXT,
  description TEXT,
  is_done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_user_date ON class_events(user_id, starts_on);

/* Catatan tugas (rixikan pribadi, ide, jawaban, umpan balik dosen) yang
   menempel pada sebuah tugas. Dipisah dari tabel notes karena notes hanya
   berisi catatan kelas per mata kuliah. */
CREATE TABLE IF NOT EXISTS assignment_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  kind TEXT NOT NULL DEFAULT 'rixikan',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assignment_notes ON assignment_notes(assignment_id);

/* Kategori pemasukan dan pengeluaran kas kelas. */
CREATE TABLE IF NOT EXISTS finance_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('in','out')),
  kind TEXT NOT NULL DEFAULT 'lain',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name, type)
);

/* Catatan / aturan penggunaan uang kas kelas, ditampilkan di bawah tabel
   rekap seperti pada lembar "REKAP KEUANGAN". */
CREATE TABLE IF NOT EXISTS class_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  order_no INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_class_notes_user ON class_notes(user_id, order_no);

/* Tagihan iuran per anggota per periode (YYYY-MM). Status berasal dari
   pembayaran yang sudah tercatat di member_payments. */
CREATE TABLE IF NOT EXISTS dues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  due_on TEXT,
  status TEXT NOT NULL DEFAULT 'belum' CHECK (status IN ('belum','lunas','ditunda')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (member_id, period)
);
CREATE INDEX IF NOT EXISTS idx_dues_user_period ON dues(user_id, period);

/* Anggaran per kategori per periode (YYYY-MM). */
CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES finance_categories(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, category_id, period)
);
CREATE INDEX IF NOT EXISTS idx_budgets_period ON budgets(user_id, period);

/* Rebutan: satu pengeluaran yang dibagi rata (atau proporsi) ke beberapa
   anggota. Pembagian disimpan per anggota agar status pembayaran tiap orang
   bisa dilacak sendiri-sendiri. */
CREATE TABLE IF NOT EXISTS shared_expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category_id INTEGER REFERENCES finance_categories(id) ON DELETE SET NULL,
  spent_on TEXT NOT NULL,
  paid_by_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  total_amount INTEGER NOT NULL DEFAULT 0,
  split_method TEXT NOT NULL DEFAULT 'equal',
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_shared_expenses_user ON shared_expenses(user_id, spent_on);

/* Dana / kas terpisah. Setiap dana punya saldo sendiri: uang yang sudah masuk
   dari anggota (setoran) ditambah pemasukan lain, dikurangi pengeluaran pada
   dana tersebut. Nilai NULL pada kolom fund_id berarti Dana Kas Kelas. */
CREATE TABLE IF NOT EXISTS funds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT 'indigo',
  is_default INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS shared_expense_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shared_expense_id INTEGER NOT NULL REFERENCES shared_expenses(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL DEFAULT 0,
  paid_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'belum' CHECK (status IN ('belum','lunas')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (shared_expense_id, member_id)
);

/* Galeri kenangan: foto & video dari teman-teman kelas.
   Data URL disimpan di public/uploads via sistem upload yang sudah ada. */
CREATE TABLE IF NOT EXISTS gallery (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT,
  description TEXT,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'image' CHECK (kind IN ('image','video')),
  uploaded_by_member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gallery_user ON gallery(user_id, created_at);

/* Foto tambahan dari satu kenangan.

   Baris di `gallery` tetap foto sampul (headline) supaya tidak ada data lama
   yang perlu dipindah. Foto-foto berikutnya disimpan di sini dan ikut tampil
   di penonton galeri ketika kartu diklik. */
CREATE TABLE IF NOT EXISTS gallery_extra (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gallery_id INTEGER NOT NULL REFERENCES gallery(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'image' CHECK (kind IN ('image','video')),
  order_no INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gallery_extra ON gallery_extra(gallery_id, order_no, id);

/* Jadwal pengganti: pengecualian jadwal reguler untuk tanggal tertentu.
   Contoh: dosen sakit, ruang berganti, libur khusus, makeup class. */
CREATE TABLE IF NOT EXISTS schedule_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                  -- YYYY-MM-DD tanggal yang diganti
  kind TEXT NOT NULL DEFAULT 'pengganti' CHECK (kind IN ('pengganti','dibatalkan','tambahan')),
  starts_at TEXT,                      -- null = pakai jadwal asli
  ends_at TEXT,
  room TEXT,
  lecturer TEXT,
  reason TEXT,                         -- alasan: sakit, rapat, libur, dsb
  is_cancelled INTEGER NOT NULL DEFAULT 0,  -- 1 = kelas dibatalkan total
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (course_id, date)
);
CREATE INDEX IF NOT EXISTS idx_schedule_overrides_user ON schedule_overrides(user_id, date);

/* Latar beranda: boleh banyak berkas (gambar atau video) yang ditampilkan
   bergantian sebagai slideshow. Kolom users.hero_path tetap dipakai untuk
   latar tunggal supaya halaman lama tidak ikut rusak. */
CREATE TABLE IF NOT EXISTS hero_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'image' CHECK (kind IN ('image','video')),
  order_no INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_hero_media_user ON hero_media(user_id, order_no, id);