/**
 * Pembantu yang dipakai bersama oleh seluruh rute dan view.
 *
 * Isinya sengaja tanpa akses ke `app` atau `request` supaya bisa dipakai dari
 * service, route, dan view tanpa harus mengoper objek Fastify.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import db from './db.js';

/**
 * URL stylesheet dengan penanda versi.
 *
 * app.css sering berubah saat pengembangan, sedangkan browser cenderung
 * menyimpannya di cache sehingga perubahan tidak terlihat sampai pengguna
 * melakukan refresh paksa. Menyisipkan waktu modifikasi berkas sebagai query
 * membuat URL ikut berubah setiap kali CSS diedit, jadi browser otomatis
 * mengambil yang baru.
 */
export const STYLESHEET_URL = (() => {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'css', 'app.css');
  try {
    return `/public/css/app.css?v=${statSync(path).mtimeMs}`;
  } catch {
    return '/public/css/app.css';
  }
})();

/* -------------------------------------------------------------------------
 * Nilai tetap modul kegiatan
 * ---------------------------------------------------------------------- */

/** Nama hari dalam bahasa Indonesia; index 0 dipakai untuk hari Minggu. */
export const DAYS = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

/** Versi ringkas untuk badge dan kalender. */
export const DAYS_SHORT = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

/** Urutan hari untuk tampilannya: Senin dulu, Minggu terakhir. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Status pengerjaan tugas beserta label dan warna badge-nya. */
export const ASSIGNMENT_STATUS = {
  belum: { label: 'Belum dikerjakan', badge: 'bg-slate-100 text-slate-700' },
  dikerjakan: { label: 'Dikerjakan', badge: 'bg-amber-100 text-amber-800' },
  dikumpulkan: { label: 'Dikumpulkan', badge: 'bg-blue-50 text-blue-800' },
  selesai: { label: 'Selesai', badge: 'bg-emerald-100 text-emerald-800' },
};

export const ASSIGNMENT_PRIORITY = {
  rendah: { label: 'Rendah', badge: 'bg-slate-100 text-slate-600' },
  normal: { label: 'Normal', badge: 'bg-slate-100 text-slate-700' },
  tinggi: { label: 'Tinggi', badge: 'bg-amber-100 text-amber-800' },
  mendesak: { label: 'Mendesak', badge: 'bg-rose-100 text-rose-700' },
};

/** Jenis catatan kelas. */
export const NOTE_KINDS = {
  materi: 'Materi',
  ringkasan: 'Ringkasan',
  pengumuman: 'Pengumuman',
  soal: 'Soal & latihan',
  tanya_jawab: 'Tanya jawab',
};

export const ASSIGNMENT_NOTE_KINDS = {
  rixikan: 'Rixikan',
  ide: 'Ide / rancangan',
  jawaban: 'Jawaban',
  feedback: 'Komentar dosen',
};

export const EVENT_KINDS = {
  rapat: 'Rapat kelas',
  ujian: 'Ujian / UAS',
  acara: 'Acara kelas',
  kunggather: 'Kumpul kelas',
  libur: 'Hari libur',
  lainnya: 'Lainnya',
};

export const DUES_STATUS = {
  belum: { label: 'Belum bayar', badge: 'bg-rose-100 text-rose-700' },
  lunas: { label: 'Lunas', badge: 'bg-emerald-100 text-emerald-800' },
  ditunda: { label: 'Ditunda', badge: 'bg-amber-100 text-amber-800' },
};

export const MEMBER_ROLES = {
  anggota: 'Anggota',
  ketua: 'Ketua kelas',
  bendahara: 'Bendahara',
};

/**
 * Istilah akuntansi yang dipakai di lembar rekap kas kelas.
 * DEBIT = uang masuk, KREDIT = uang keluar.
 */
export const FINANCE_TERMS = {
  in: { label: 'Debit', description: 'Uang masuk', badge: 'bg-emerald-100 text-emerald-800' },
  out: { label: 'Kredit', description: 'Uang keluar', badge: 'bg-rose-100 text-rose-700' },
};

/** Kategori kas bawaan yang dibuat otomatis untuk pengguna baru. */
export const DEFAULT_CATEGORIES = [
  { name: 'Iuran Kelas', type: 'in', kind: 'iuran' },
  { name: 'Donasi', type: 'in', kind: 'donasi' },
  { name: 'Dana Kelas', type: 'in', kind: 'kas' },
  { name: 'Penjualan', type: 'in', kind: 'lain' },
  { name: 'ATK', type: 'out', kind: 'perlengkapan' },
  { name: 'Konsumsi', type: 'out', kind: 'konsumsi' },
  { name: 'Transportasi', type: 'out', kind: 'transportasi' },
  { name: 'Alatematika', type: 'out', kind: 'perlengkapan' },
  { name: 'Aktivitas', type: 'out', kind: 'lain' },
  { name: 'Lainnya', type: 'out', kind: 'lain' },
];

/* -------------------------------------------------------------------------
 * Upload (galeri, logo, hero) — dipakai oleh admin & galeri
 * ---------------------------------------------------------------------- */

/** Jenis berkas yang boleh diunggah. */
export const IMAGE_TYPES = {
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

/** Batas ukuran berkas (base64 menambah ~33%). Default 32 MB, atur via UPLOAD_MAX_MB. */
export const MAX_UPLOAD_BYTES = Math.max(8, Number(process.env.UPLOAD_MAX_MB) || 32) * 1024 * 1024;

/** Folder unggahan relatif dari root project (bawaan saat developing). */
export const UPLOAD_DIR = 'public/uploads';

/**
 * Folder unggahan yang benar-benar dipakai, absolut.
 *
 * Saat aplikasi berjalan di hosting, folder `public/uploads` sering bukan
 * tempat yang bertahan lama: image Docker dibuang setiap kali deploy ulang,
 * sehingga foto di dalam image ikut hilang. Karena itu lokasi foldernya boleh
 * dipindah lewat env `UPLOADS_DIR`, misalnya ke volume yang sudah di-mount.
 * Nilai kosong berarti pakai bawaan di atas.
 *
 * Yang disimpan ke database tetap `uploads/<nama berkas>`, tidak pernah path
 * absolut — supaya backup tetap bisa dipindah ke server lain.
 *
 * @returns {string} path absolut folder unggahan
 */
export function folderUnggahanAbs() {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const custom = String(process.env.UPLOADS_DIR ?? '').trim();
  return custom ? resolve(custom) : join(rootDir, UPLOAD_DIR);
}

/**
 * Prefix path yang tersimpan di basis data dan dirakit view menjadi URL
 * (`/public/uploads/...`). `UPLOAD_DIR` di atas hanya untuk menghitung lokasi
 * foldernya di disk — keduanya tidak boleh tertukar.
 */
const PREFIX_UNGGAHAN = 'uploads/';

/**
 * Menyimpan data URL sebagai berkas di public/uploads.
 *
 * @returns {string|null} path relatif (`uploads/...`), atau null bila tidak valid.
 */
export function simpanGambar(dataUrl) {
  const cocok = /^data:([\w/+.-]+);base64,(.+)$/s.exec(String(dataUrl ?? ''));
  if (!cocok) return null;

  const ext = IMAGE_TYPES[cocok[1].toLowerCase()];
  if (!ext) return null;

  const buffer = Buffer.from(cocok[2], 'base64');
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) return null;

  const folder = folderUnggahan();
  mkdirSync(folder, { recursive: true });
  const nama = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  writeFileSync(join(folder, nama), buffer);
  return `${PREFIX_UNGGAHAN}${nama}`;
}

/**
 * Folder unggahan yang benar-benar dilayani server.
 *
 * Dua tingkat ke atas dari `server/src` adalah root project; folder statis
 * dilayani dari `<root project>/public` (lihat app.js), bukan dari
 * `server/public`. Menunjuk ke yang salah membuat berkas tersimpan tapi tidak
 * pernah muncul di halaman.
 */
function folderUnggahan() {
  return folderUnggahanAbs();
}

/** Menghapus berkas unggahan jika ada. */
export function hapusGambar(pathRelatif) {
  if (!pathRelatif) return;
  rmSync(join(folderUnggahan(), pathRelatif.replace(/^uploads[\\/]/, '')), { force: true });
}

/**
 * Apakah berkas unggahan yang ditunjuk oleh `pathRelatif` benar-benar ada.
 *
 * Basis data bisa masih menunjuk berkas yang sudah hilang — misalnya folder
 * `public/uploads` ikut terhapus, berkas dibersihkan di luar aplikasi, atau
 * proses lain (mis. skrip uji) menghapus berkasnya. Tanpa pemeriksaan ini
 * halaman ikut merender `<img>` yang isinya 404, sehingga latar tampak
 * kosong padahal datanya masih ada.
 *
 * @param {string|null} pathRelatif path relatif (`uploads/...`)
 * @returns {boolean}
 */
export function berkasAda(pathRelatif) {
  if (!pathRelatif) return false;
  try {
    return statSync(join(folderUnggahan(), pathRelatif.replace(/^uploads[\\/]/, ''))).isFile();
  } catch {
    return false;
  }
}

/**
 * Daftar seluruh path berkas yang dirujuk tabel gambar.
 *
 * Dipakai oleh pemeriksaan startup dan skrip audit untuk membandingkan isi
 * database dengan berkas yang benar-benar ada di disk.
 *
 * @returns {string[]} path relatif (`uploads/...`), unik
 */
export function semuaPathUnggahan() {
  const rows = db
    .prepare(`SELECT file_path AS p FROM hero_media WHERE file_path IS NOT NULL AND file_path <> ''
              UNION SELECT file_path FROM gallery WHERE file_path IS NOT NULL AND file_path <> ''
              UNION SELECT file_path FROM gallery_extra WHERE file_path IS NOT NULL AND file_path <> ''
              UNION SELECT logo_path FROM users WHERE logo_path IS NOT NULL AND logo_path <> ''
              UNION SELECT hero_path FROM users WHERE hero_path IS NOT NULL AND hero_path <> ''`)
    .all();
  return [...new Set(rows.map((r) => r.p))];
}

/**
 * Periksa apakah berkas unggahan yang ditunjuk database benar-benar ada.
 *
 * Kegagalan yang paling sering terjadi saat pindah hosting: database ikut
 * terbawa (dari backup) tapi folder uploads tidak, karena folder itu tidak
 * masuk version control maupun image yang dibangun ulang. Database masih
 * menyimpan path-nya, sedangkan berkasnya sudah tidak ada — gejalanya foto di
 * beranda tiba-tiba hilang tanpa ada pesan error apa pun.
 *
 * Fungsi ini tidak memperbaiki apa pun, tapi membuat masalah itu terlihat di
 * log saat server start, bukan baru ditemukan berpekan kemudian.
 *
 * @returns {{total:number, hilang:string[], folder:string, kosong:boolean}}
 */
export function periksaUnggahan() {
  const folder = folderUnggahanAbs();
  const ada = existsSync(folder);
  const isi = ada ? readdirSync(folder) : [];
  const punya = new Set(isi.map((f) => `uploads/${f}`));
  const dirujuk = semuaPathUnggahan();
  const hilang = dirujuk.filter((p) => !punya.has(p));
  return { total: dirujuk.length, hilang, folder, kosong: !ada || isi.length === 0 };
}

/** Menampilkan ukuran berkas dengan satuan yang enak dibaca. */
export function ukuranBerkas(byte) {
  const n = Number(byte ?? 0);
  if (!n) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/* -------------------------------------------------------------------------
 * Format & parsing
 * ---------------------------------------------------------------------- */

/** Mengubah angka menjadi "Rp 1.250.000". Nilai null/undefined jadi "Rp 0". */
export function rupiah(value) {
  const n = Number(value ?? 0);
  return 'Rp ' + (Number.isFinite(n) ? n.toLocaleString('id-ID') : '0');
}

/** Angka saja dengan pemisah ribuan, tanpa awalan "Rp". */
export function angka(value) {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n.toLocaleString('id-ID') : '0';
}

/**
 * Membaca input form menjadi angka bulat. Menghapus everything yang bukan
 * angka sehingga "25.000", "Rp 25.000", dan "25 000" sama-sama jadi 25000.
 */
export function parseAmount(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  const n = parseInt(digits, 10);
  return Number.isFinite(n) ? n : 0;
}

/** Tanggal SQL (YYYY-MM-DD) dari objek Date atau string. */
export function toSqlDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Periode bulan (YYYY-MM) dari tanggal apa pun. */
export function toPeriod(date = new Date()) {
  return toSqlDate(date).slice(0, 7);
}

/** Periode berjalan dan sebulan sebelumnya, untuk tombol navigasi cepat. */
export function currentPeriods(offset = 0) {
  const now = new Date();
  return toPeriod(new Date(now.getFullYear(), now.getMonth() + offset, 1));
}

/** "2026-10-13" -> "13 Okt 2026". Nilai tidak valid dikembalikan apa adanya. */
export function tanggal(value, { withDay = false } = {}) {
  const s = String(value ?? '').slice(0, 10);
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return s || '-';
  const base = `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  if (!withDay) return base;
  return `${DAYS[new Date(y, m - 1, d).getDay()]}, ${base}`;
}

/** "2026-10" -> "Oktober 2026". */
export function periode(value) {
  const s = String(value ?? '');
  const [y, m] = s.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return s || '-';
  return `${MONTHS[m - 1]} ${y}`;
}

/** Jam "08:30:00" -> "08:30". */
export function waktu(value) {
  const s = String(value ?? '');
  return s.length >= 5 ? s.slice(0, 5) : s;
}

/** Selisih hari antara dua tanggal SQL (positif = belum lewat). */
export function daysUntil(date) {
  if (!date) return null;
  const target = new Date(`${String(date).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}

/**
 * Huruf awal setiap kata jadi huruf besar: "konsep dasar basis data" →
 * "Konsep Dasar Basis Data".
 *
 * Dipakai untuk semua teks yang diketik pengguna (judul catatan, nama mata
 * kuliah, nama anggota, judul agenda, dan sejenisnya) supaya terlihat rapi
 * meskipun orang mengetik dengan huruf kecil semua.
 *
 * Huruf yang sudah kapital tidak diubah, jadi singkatan seperti "TCP/IP",
 * "DDL", atau "OSI" tetap utuh. Kata Sambung pun ikut dikapitalkan
 * ("dan" → "Dan") supaya konsisten dengan permintaan "setiap kata diawali
 * huruf besar".
 *
 * @param {string|null} teks teks asal
 * @returns {string} teks dengan huruf awal tiap kata dikapitalkan
 */
export function kapital(teks) {
  return String(teks ?? '').replace(
    /(^|[\s(\-–—/])([a-zà-öø-ÿ])/g,
    (match, sebelum, huruf) => sebelum + huruf.toUpperCase()
  );
}

/** Teks tenggat yang enak dibaca: "Hari ini", "Besok", "3 hari lagi", "Terlambat 2 hari". */
export function countdown(date) {
  const diff = daysUntil(date);
  if (diff === null) return null;
  if (diff === 0) return 'Hari ini';
  if (diff === 1) return 'Besok';
  if (diff === 2) return '2 hari lagi';
  if (diff > 0) return `${diff} hari lagi`;
  if (diff === -1) return 'Terlambat 1 hari';
  return `Terlambat ${Math.abs(diff)} hari`;
}

/** Kelas badge sesuai kondisi tenggat tugas. */
export function dueBadge(date, status) {
  const diff = daysUntil(date);
  if (!date) return 'bg-slate-100 text-slate-600';
  if (status === 'selesai') return 'bg-emerald-100 text-emerald-800';
  if (diff < 0) return 'bg-rose-100 text-rose-700';
  if (diff <= 2) return 'bg-amber-100 text-amber-800';
  return 'bg-slate-100 text-slate-600';
}

/** Ringkas teks panjang untuk pratinjau daftar. */
export function ringkas(text, max = 140) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Tag dipisah koma menjadi array bersih. */
export function toTagList(value) {
  return String(value ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

/* -------------------------------------------------------------------------
 * Kueri bersama
 * ---------------------------------------------------------------------- */

/**
 * Data dasar untuk setiap view: path halaman aktif (untuk menandai menu) dan
 * query string (untuk pesan singkat). Rute cukup menambahkan datanya sendiri.
 */
export function baseView(request, extra = {}) {
  const url = String(request?.url ?? '');
  return { path: url.split('?')[0], query: request?.query ?? {}, ...extra };
}

/** Label unik per mata kuliah: "Sistem Basis Data (IF201)" atau nama saja. */
export function courseLabel(course) {
  if (!course) return 'Tanpa mata kuliah';
  return course.code?.trim() ? `${course.subject} (${course.code})` : course.subject;
}

/** Catatan kelas sebuah mata kuliah, yang disematkan lebih dulu. */
export function notesForCourse(courseId) {
  return db
    .prepare(`SELECT * FROM notes WHERE course_id = ?
              ORDER BY is_pinned DESC, COALESCE(noted_on, created_at) DESC, id DESC`)
    .all(courseId);
}

/** Catatan tugas (rixikan) sebuah tugas, yang disematkan lebih dulu. */
export function assignmentNotes(assignmentId) {
  return db
    .prepare('SELECT * FROM assignment_notes WHERE assignment_id = ? ORDER BY is_pinned DESC, id DESC')
    .all(assignmentId);
}

/** Satu tugas lengkap dengan mata kuliahnya. */
export function assignmentDetail(id, userId) {
  return db
    .prepare(`SELECT a.*, c.subject AS course_subject, c.code AS course_code, c.lecturer,
                     c.day_of_week AS course_day, c.starts_at AS course_starts, c.ends_at AS course_ends,
                     c.room AS course_room
              FROM assignments a LEFT JOIN courses c ON c.id = a.course_id
              WHERE a.id = ? AND a.user_id = ?`)
    .get(id, userId) || null;
}

/**
 * Memisahkan tugas ke dalam empat kelompok: masih bisa dikerjakan, belum
 * dikerjakan tapi lewat, tugas selesai, dan tugas tanpa tenggat.
 *
 * @param {{courseId?: number|null, status?: string|null, priority?: string|null,
 *          search?: string|null, tag?: string|null}} filters
 * @param {number} userId pemilik data
 */
export function filterAssignments(filters, userId) {
  const clauses = ['a.user_id = ?'];
  const params = [userId];
  if (filters.courseId) {
    clauses.push('a.course_id = ?');
    params.push(filters.courseId);
  }
  if (filters.status) {
    clauses.push('a.status = ?');
    params.push(filters.status);
  }
  if (filters.priority) {
    clauses.push('a.priority = ?');
    params.push(filters.priority);
  }
  if (filters.tag) {
    clauses.push("(',' || IFNULL(a.tags,'') || ',') LIKE ?");
    params.push(`%,${filters.tag},%`);
  }

  let rows = assignmentQuery(clauses.join(' AND '), 'a.is_pinned DESC, a.due_at IS NULL, a.due_at, a.id', params);
  if (filters.search) {
    const needle = String(filters.search).toLowerCase();
    rows = rows.filter((r) =>
      `${r.title} ${r.description || ''} ${r.subject || ''} ${r.course_subject || ''} ${r.tags || ''}`
        .toLowerCase()
        .includes(needle)
    );
  }

  const today = toSqlDate();
  const bucket = { upcoming: [], past: [], undated: [], done: [] };
  for (const row of rows) {
    if (row.status === 'selesai') bucket.done.push(row);
    else if (!row.due_at) bucket.undated.push(row);
    else if (row.due_at >= today) bucket.upcoming.push(row);
    else bucket.past.push(row);
  }
  return bucket;
}

/** Pemilik data kelas: seluruh kegiatan & kas menempel pada satu akun. */
export function classOwner() {
  return (
    db
      .prepare(`SELECT id, name, username, email, mode, role, permissions, is_active,
                       logo_path, hero_path, brand_title, brand_tagline, timezone, logo_scale,
                       hero_blur_dark, hero_fade_dark, hero_blur_light, hero_fade_light
                FROM users ORDER BY id LIMIT 1`)
      .get() || null
  );
}

/** Batas slider ukuran logo, dalam persen terhadap ukuran bawaan. */
export const LOGO_SCALE = { min: 50, max: 200, step: 10, default: 100 };

/**
 * Batas slider efek latar beranda (blur + redup), terpisah untuk mode gelap
 * dan mode terang. Foto yang sama bisa perlu kekuatan berbeda di kedua mode,
 * tergantung berapa banyak teks putih atau hitam yang berdiri di atasnya.
 */
export const HERO_EFEK = {
  blur: { min: 0, max: 40, step: 1, default: 6 },
  fade: { min: 0, max: 100, step: 5, default: 22 },
};

/**
 * Nilai satu slider dari pengaturan tampilan, sudah dibatasi ke rentang sah
 * dan memakai nilai bawaan bila kosong atau bukan angka.
 *
 * @param {object|null} owner baris users pemilik kelas
 * @param {'blur'|'fade'} jenis komponen ('blur' atau 'fade')
 * @param {'dark'|'light'} mode tema
 * @returns {number}
 */
export function heroEfek(owner, jenis, mode) {
  const batas = HERO_EFEK[jenis];
  const nilai = Number(owner?.[`hero_${jenis}_${mode}`]);
  if (!Number.isFinite(nilai)) return batas.default;
  return Math.min(batas.max, Math.max(batas.min, nilai));
}

/**
 * Ukuran logo di menu dalam piksel. Nilai persen diambil dari pengaturan
 * tampilan dan dibatasi agar tidak menutupi daftar menu.
 *
 * @param {object|null} owner baris users pemilik kelas
 * @param {number} base ukuran dasar dalam piksel (bawaan 36)
 */
export function logoPixel(owner, base = 36) {
  const scale = Number(owner?.logo_scale ?? LOGO_SCALE.default) || LOGO_SCALE.default;
  const clamped = Math.min(LOGO_SCALE.max, Math.max(LOGO_SCALE.min, scale));
  return Math.round((base * clamped) / 100);
}

/** Label ukuran logo untuk ditampilkan di halaman pengaturan. */
export function logoScaleLabel(owner) {
  const scale = Math.min(LOGO_SCALE.max, Math.max(LOGO_SCALE.min, Number(owner?.logo_scale ?? LOGO_SCALE.default) || 100));
  if (scale <= 70) return 'Kecil';
  if (scale <= 110) return 'Sedang';
  if (scale <= 150) return 'Besar';
  return 'Sangat besar';
}

/**
 * Batas usia data yang masih dianggap aktif. Item yang sudah lewat lebih dari
 * sekian hari dipindahkan ke bagian Riwayat, supaya halaman ringkasan tidak
 * dipenuhi tugas basi. Dipakai halaman publik Rekapan Kelas.
 */
export const RIWAYAT_HARI = 14;

/** Semester aktif; kalau belum ada, ambil yang pertama. */
export function activeSemester(userId) {
  const active = db.prepare('SELECT * FROM semesters WHERE user_id = ? AND is_active = 1 LIMIT 1').get(userId);
  if (active) return active;
  return db.prepare('SELECT * FROM semesters WHERE user_id = ? ORDER BY number DESC LIMIT 1').get(userId) || null;
}

/** Semua semester beserta jumlah mata kuliah, urut dari yang terbaru. */
export function semestersWithCounts(userId) {
  return db
    .prepare(`SELECT s.*, (SELECT COUNT(*) FROM courses c WHERE c.semester_id = s.id) AS course_count
              FROM semesters s WHERE s.user_id = ? ORDER BY s.number DESC`)
    .all(userId);
}

/** Mata kuliah milik semester tertentu, urut hari lalu jam. */
export function coursesForSemester(userId, semesterId) {
  if (!semesterId) return [];
  return db
    .prepare(`SELECT * FROM courses
              WHERE user_id = ? AND semester_id = ?
              ORDER BY (day_of_week = 0) * 8 + day_of_week, starts_at, order_no, id`)
    .all(userId, semesterId);
}

/** Nama semester untuk ditampilkan, mis. "Semester 3 (Ganjil 2026/2027)". */
export function semesterLabel(semester) {
  if (!semester) return 'Belum ada semester';
  const base = semester.title?.trim() || `Semester ${semester.number}`;
  return semester.academic_year?.trim() ? `${base} · ${semester.academic_year}` : base;
}

/**
 * Tugas lengkap dengan nama mata kuliah dan jumlah catatan tugas.
 *
 * @param {string} where kondisi WHERE, ditulis dengan "?" untuk parameternya
 * @param {string} order urutan baris
 * @param {Array} params nilai untuk "?" di atas
 */
function assignmentQuery(where, order = 'a.due_at IS NULL, a.due_at, a.id', params = []) {
  return db
    .prepare(`SELECT a.*, c.subject AS course_subject, c.code AS course_code, c.day_of_week AS course_day,
                     (SELECT COUNT(*) FROM assignment_notes an WHERE an.assignment_id = a.id) AS note_count
              FROM assignments a
              LEFT JOIN courses c ON c.id = a.course_id
              WHERE ${where}
              ORDER BY ${order}`)
    .all(...params);
}

/** Ringkasan tugas untuk kartu statistik dan kalender. */
export function assignmentSummary(userId, today = toSqlDate()) {
  const row = db
    .prepare(`SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN a.due_at IS NULL THEN 1 ELSE 0 END) AS undated,
                SUM(CASE WHEN a.due_at IS NOT NULL AND a.due_at >= ? AND a.status <> 'selesai' THEN 1 ELSE 0 END) AS upcoming,
                SUM(CASE WHEN a.due_at IS NOT NULL AND a.due_at < ? AND a.status <> 'selesai' THEN 1 ELSE 0 END) AS overdue,
                SUM(CASE WHEN a.status = 'selesai' THEN 1 ELSE 0 END) AS done
              FROM assignments a WHERE a.user_id = ?`)
    .get(today, today, userId);
  return {
    total: row.total ?? 0,
    undated: row.undated ?? 0,
    upcoming: row.upcoming ?? 0,
    overdue: row.overdue ?? 0,
    done: row.done ?? 0,
  };
}

/** Tugas yang masih ada pekerjaan, diurutkan yang paling mendesak. */
export function pendingAssignments(userId, limit = 5) {
  return assignmentQuery(
    `a.user_id = ? AND a.status <> 'selesai' AND a.due_at IS NOT NULL AND a.due_at >= date('now')`,
    'a.due_at, a.id',
    [userId]
  ).slice(0, limit);
}

/**
 * Tugas yang sudah lewat batas dan belum selesai.
 *
 * @param {number|null} hari batasi hanya yang lewat dalam sekian hari terakhir;
 *        `null` berarti tanpa batas umur (dipakai dashboard pengelola).
 */
export function overdueAssignments(userId, limit = 5, hari = null) {
  const batas = hari === null ? '' : `AND a.due_at >= date('now', '-${Number(hari)} days')`;
  return assignmentQuery(
    `a.user_id = ? AND a.status <> 'selesai' AND a.due_at IS NOT NULL
     AND a.due_at < date('now') ${batas}`,
    'a.due_at DESC',
    [userId]
  ).slice(0, limit);
}

/** Tugas yang sudah ditandai selesai, tenggat paling akhir di atas. */
export function finishedAssignments(userId, limit = 5) {
  return assignmentQuery(
    `a.user_id = ? AND a.status = 'selesai'`,
    'a.due_at IS NULL, a.due_at DESC, a.id DESC',
    [userId]
  ).slice(0, limit);
}

/**
 * Semua tugas yang belum selesai dan masih aktif: tanpa tenggat, atau tenggatnya
 * belum lewat lebih dari `hari` hari.
 */
export function unfinishedAssignments(userId, hari = RIWAYAT_HARI, limit = 5) {
  return assignmentQuery(
    `a.user_id = ? AND a.status <> 'selesai'
     AND (a.due_at IS NULL OR a.due_at >= date('now', '-${Number(hari)} days'))`,
    'a.due_at IS NULL, a.due_at, a.id',
    [userId]
  ).slice(0, limit);
}

/** Tugas belum selesai yang sudah lewat tenggat lebih dari `hari` hari. */
export function historyAssignments(userId, hari = RIWAYAT_HARI, limit = 5) {
  return assignmentQuery(
    `a.user_id = ? AND a.status <> 'selesai' AND a.due_at IS NOT NULL
     AND a.due_at < date('now', '-${Number(hari)} days')`,
    'a.due_at DESC, a.id DESC',
    [userId]
  ).slice(0, limit);
}

/** Jadwal hari ini dari semester aktif. */
export function todayCourses(userId, dayOfWeek = new Date().getDay()) {
  const semester = activeSemester(userId);
  if (!semester) return [];
  return db
    .prepare('SELECT * FROM courses WHERE user_id = ? AND semester_id = ? AND day_of_week = ? ORDER BY starts_at')
    .all(userId, semester.id, dayOfWeek);
}

/**
 * Catatan kelas terbaru lintas mata kuliah.
 *
 * @param {number|null} hari batasi hanya yang belum lebih dari sekian hari;
 *        `null` berarti tanpa batas umur.
 */
export function recentNotes(userId, limit = 5, hari = null) {
  const batas = hari === null
    ? ''
    : `AND COALESCE(n.noted_on, substr(n.created_at, 1, 10)) >= date('now', '-${Number(hari)} days')`;
  return db
    .prepare(`SELECT n.*, c.subject AS course_subject FROM notes n
              JOIN courses c ON c.id = n.course_id
              WHERE (n.user_id = ? OR n.user_id IS NULL)
              ${batas}
              ORDER BY n.is_pinned DESC, COALESCE(n.noted_on, n.created_at) DESC, n.id DESC`)
    .all(userId)
    .slice(0, limit);
}

/** Catatan kelas yang sudah lebih dari `hari` hari, untuk bagian Riwayat. */
export function historyNotes(userId, limit = 5, hari = RIWAYAT_HARI) {
  return db
    .prepare(`SELECT n.*, c.subject AS course_subject FROM notes n
              JOIN courses c ON c.id = n.course_id
              WHERE (n.user_id = ? OR n.user_id IS NULL)
              AND COALESCE(n.noted_on, substr(n.created_at, 1, 10)) < date('now', '-${Number(hari)} days')
              ORDER BY COALESCE(n.noted_on, n.created_at) DESC, n.id DESC`)
    .all(userId)
    .slice(0, limit);
}

/** Jumlah catatan kelas per mata kuliah dalam satu semester. */
export function noteCountsByCourse(userId, semesterId) {
  const courses = coursesForSemester(userId, semesterId);
  if (!courses.length) return new Map();
  const rows = db
    .prepare(`SELECT course_id, COUNT(*) AS total FROM notes
              WHERE course_id IN (${courses.map(() => '?').join(',')})
              GROUP BY course_id`)
    .all(...courses.map((c) => c.id));
  return new Map(rows.map((r) => [r.course_id, r.total]));
}

/** Jadwal minggu ini sebagai agenda kalender, dihitung dari hari tetap. */
export function calendarEvents(userId, year, month) {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = toSqlDate(new Date(year, month, 0));

  const assignments = db
    .prepare(`SELECT a.id, a.title, a.due_at, a.due_time, a.status, a.priority, c.subject AS course_subject
              FROM assignments a LEFT JOIN courses c ON c.id = a.course_id
              WHERE a.user_id = ? AND a.due_at BETWEEN ? AND ? ORDER BY a.due_at`)
    .all(userId, first, last)
    .map((a) => ({
      type: 'tugas',
      date: a.due_at,
      time: a.due_time,
      title: a.title,
      subtitle: a.course_subject || a.subject,
      tone: a.status === 'selesai' ? 'emerald' : dueTone(a.due_at),
      href: `/kegiatan/tugas/${a.id}`,
    }));

  const events = db
    .prepare(`SELECT e.*, c.subject AS course_subject FROM class_events e
              LEFT JOIN courses c ON c.id = e.course_id
              WHERE e.user_id = ? AND e.starts_on BETWEEN ? AND ? ORDER BY e.starts_on`)
    .all(userId, first, last)
    .map((e) => ({
      type: 'agenda',
      date: e.starts_on,
      time: e.starts_at,
      title: e.title,
      subtitle: EVENT_KINDS[e.kind] || e.kind,
      tone: 'indigo',
      href: `/kegiatan/agenda/${e.id}`,
    }));

  const dues = db
    .prepare(`SELECT d.id, d.amount, d.due_on, d.status, m.name AS member_name FROM dues d
              JOIN members m ON m.id = d.member_id
              WHERE d.user_id = ? AND d.due_on BETWEEN ? AND ? ORDER BY d.due_on`)
    .all(userId, first, last)
    .map((d) => ({
      type: 'iuran',
      date: d.due_on,
      time: null,
      title: `Iuran ${d.member_name}`,
      subtitle: rupiah(d.amount),
      tone: d.status === 'lunas' ? 'emerald' : 'rose',
      href: '/keuangan/iuran',
    }));

  return [...assignments, ...events, ...dues].filter((item) => item.date);
}

function dueTone(date) {
  const diff = daysUntil(date);
  if (diff === null) return 'slate';
  if (diff < 0) return 'rose';
  if (diff <= 2) return 'amber';
  return 'slate';
}

/**
 * Kotak kalender untuk satu bulan: 6 baris x 7 kolom, dimulai dari Senin.
 * Setiap sel bring tanggal dan daftar agenda di hari itu.
 */
export function buildCalendar(year, month, events) {
  const byDate = new Map();
  for (const item of events) {
    if (!byDate.has(item.date)) byDate.set(item.date, []);
    byDate.get(item.date).push(item);
  }

  const firstDay = new Date(year, month - 1, 1);
  // getDay() memberi 0 untuk Minggu. Kolom kosong sebelum tanggal 1 dihitung
  // dengan rumus ini agar tanggal 1 selalu jatuh di kolom hari yang benar.
  const offset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = toSqlDate();
  const cells = [];

  for (let i = 0; i < offset; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = toSqlDate(new Date(year, month - 1, day));
    cells.push({ date, day, isToday: date === today, items: byDate.get(date) || [] });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Daftar bulan yang bisa dipilih, 13 bulan: 6 ke belakang sampai 6 ke depan. */
export function monthOptions(center = new Date()) {
  const options = [];
  for (let offset = -6; offset <= 6; offset += 1) {
    const d = new Date(center.getFullYear(), center.getMonth() + offset, 1);
    options.push({ value: toPeriod(d), label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` });
  }
  return options;
}

/* -------------------------------------------------------------------------
 * Keuangan kelas
 * ---------------------------------------------------------------------- */

/** Membuat kategori bawaan bila belum ada. Dipanggil saat pengguna baru masuk. */
export function ensureDefaultCategories(userId) {
  const insert = db.prepare('INSERT OR IGNORE INTO finance_categories (user_id, name, type, kind) VALUES (?,?,?,?)');
  for (const c of DEFAULT_CATEGORIES) insert.run(userId, c.name, c.type, c.kind);
}

/* -------------------------------------------------------------------------
 * Dana (kartu uang): Kas Kelas, Jalan-jalan, dan lainnya.
 *
 * Setiap dana punya saldo berjalan sendiri. Uang setoran anggota dan pemasukan
 * lain menambah saldo, pengeluaran menguranginya. Dana tidak direset per bulan:
 * saldo periode lalu tetap terbawa.
 * ---------------------------------------------------------------------- */

/** Nama dana bawaan: kas kelas (utama) dan dana jalan-jalan. */
export const DEFAULT_FUNDS = [
  { name: 'Dana Kas Kelas', slug: 'kas', description: 'Dana utama kelas: setoran anggota, kegiatan, dan kebutuhan kelas.', color: 'indigo', is_default: 1 },
  { name: 'Dana Jalan-jalan', slug: 'jalan-jalan', description: 'Dana outing kelas yang dikumpulkan terpisah dari kas utama.', color: 'emerald', is_default: 0 },
];

/** Membuat dana bawaan bila belum ada. Aman dijalankan berulang kali. */
export function ensureDefaultFunds(userId) {
  const insert = db
    .prepare(`INSERT OR IGNORE INTO funds (user_id, name, slug, description, color, is_default)
              VALUES (?,?,?,?,?,?)`);
  for (const f of DEFAULT_FUNDS) {
    insert.run(userId, f.name, f.slug, f.description, f.color, f.is_default);
  }
}

/**
 * Semua dana milik kelas, dana utama lebih dulu. Dana bawaan dibuat otomatis
 * bila belum ada supaya daftar tidak pernah kosong.
 */
export function listFunds(userId, { includeArchived = false } = {}) {
  ensureDefaultFunds(userId);
  const rows = includeArchived
    ? db.prepare('SELECT * FROM funds WHERE user_id = ? ORDER BY is_default DESC, name').all(userId)
    : db.prepare('SELECT * FROM funds WHERE user_id = ? AND is_archived = 0 ORDER BY is_default DESC, name').all(userId);
  return rows.map((f) => withFundTotals(userId, f));
}

/** Dana utama kelas; dibuat otomatis bila belum ada. */
export function defaultFund(userId) {
  ensureDefaultFunds(userId);
  return db.prepare('SELECT * FROM funds WHERE user_id = ? ORDER BY is_default DESC, id LIMIT 1').get(userId);
}

/** Satu dana berdasarkan id; null berarti dana utama. */
export function fundById(userId, fundId) {
  const id = Number(fundId) || 0;
  if (!id) return defaultFund(userId);
  return db.prepare('SELECT * FROM funds WHERE id = ? AND user_id = ?').get(id, userId) ?? null;
}

/** Satu dana berdasarkan slug (dipakai untuk tautan "/keuangan/dana/jalan-jalan"). */
export function fundBySlug(userId, slug) {
  return db.prepare('SELECT * FROM funds WHERE user_id = ? AND slug = ?').get(userId, slug) ?? null;
}

/** Membuat slug unik dari nama dana. */
export function fundSlug(userId, name) {
  const base = String(name || 'dana')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'dana';
  let slug = base;
  let n = 2;
  while (db.prepare('SELECT id FROM funds WHERE user_id = ? AND slug = ?').get(userId, slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  return slug;
}

/**
 * Syarat SQL untuk mencocokkan baris (transaksi, tagihan, pembayaran) dengan
 * sebuah dana. Baris lama yang belum punya fund_id dianggap milik dana utama,
 * supaya data yang tidak menyebut dana tidak ikut masuk ke kartu lain.
 */
function fundMatch(alias, fund) {
  const kolom = alias ? `${alias}.fund_id` : 'fund_id';
  return fund.is_default ? `(${kolom} IS NULL OR ${kolom} = ?)` : `${kolom} = ?`;
}

/**
 * Saldo berjalan sebuah dana: setoran anggota + pemasukan lain − pengeluaran.
 * Saldo bersifat kumulatif, bukan per bulan.
 *
 * @returns {{id:number,name:string,slug:string,color:string,setoran:number,
 *            masuk:number,keluar:number,totalMasuk:number,totalKeluar:number,
 *            saldo:number,tanggal:string}}
 */
export function fundLedger(userId, fund) {
  const target = fund || defaultFund(userId);
  const setoranWhere = fundMatch('p', target);
  const kasWhere = target.is_default ? '(fund_id IS NULL OR fund_id = ?)' : 'fund_id = ?';

  const setoran = db
    .prepare(`SELECT COALESCE(SUM(p.amount), 0) AS total, MAX(p.paid_on) AS last
              FROM member_payments p
              JOIN members m ON m.id = p.member_id
              WHERE m.user_id = ? AND ${setoranWhere}`)
    .get(userId, target.id);

  const kas = db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN type='in'  THEN amount ELSE 0 END), 0) AS masuk,
                     COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END), 0) AS keluar,
                     MAX(transacted_on) AS last
              FROM transactions
              WHERE user_id = ? AND ${kasWhere}`)
    .get(userId, target.id);

  const totalMasuk = setoran.total + kas.masuk;
  const totalKeluar = kas.keluar;
  const stamps = [setoran.last, kas.last].filter(Boolean).sort();

  return {
    ...target,
    setoran: setoran.total,
    masuk: kas.masuk,
    keluar: kas.keluar,
    totalMasuk,
    totalKeluar,
    saldo: totalMasuk - totalKeluar,
    tanggal: tanggalSlash((stamps[stamps.length - 1] ?? '').replace(' ', 'T')),
  };
}

/** Menempelkan saldo berjalan pada tiap dana. */
function withFundTotals(userId, fund) {
  return { ...fundLedger(userId, fund) };
}

export function categoriesFor(userId, type = null) {
  return type
    ? db.prepare('SELECT * FROM finance_categories WHERE user_id = ? AND type = ? ORDER BY name').all(userId, type)
    : db.prepare('SELECT * FROM finance_categories WHERE user_id = ? ORDER BY type, name').all(userId);
}

/** Kategori untuk form, dengan label "Nama — Rp 120.000 (sisa)". */
export function categoriesForForm(userId, type, period) {
  const list = categoriesFor(userId, type);
  const usage = new Map();
  if (period) {
    const rows = db
      .prepare(`SELECT category_id, SUM(amount) AS total FROM transactions
                WHERE user_id = ? AND type = ? AND substr(transacted_on, 1, 7) = ?
                GROUP BY category_id`)
      .all(userId, type, period);
    for (const r of rows) usage.set(r.category_id, r.total);
  }
  return list.map((c) => ({
    ...c,
    used: usage.get(c.id) || 0,
    label: period ? `${c.name} — terpakai ${rupiah(usage.get(c.id) || 0)}` : c.name,
  }));
}

/**
 * Saldo & arus kas untuk satu periode; null/'' berarti semua periode.
 *
 * Pemasukan sudah termasuk setoran anggota (pembayaran iuran), karena uang
 * setoran itulah yang membuat saldo dana tersedia sampai pengeluaran terjadi.
 *
 * @param {number} userId
 * @param {string|null} periode  YYYY-MM, atau null untuk seluruh waktu
 * @param {object|null} fund     Dana; null berarti semua dana
 */
export function financeSummary(userId, period = null, fund = null) {
  const params = [userId];
  let where = 'user_id = ?';
  if (period) {
    where += " AND substr(transacted_on,1,7) = ?";
    params.push(period);
  }
  if (fund) {
    where += fund.is_default ? ' AND (fund_id IS NULL OR fund_id = ?)' : ' AND fund_id = ?';
    params.push(fund.id);
  }

  const kas = db
    .prepare(`SELECT COALESCE(SUM(CASE WHEN type='in'  THEN amount ELSE 0 END),0) AS masuk,
                     COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END),0) AS keluar,
                     COUNT(*) AS jumlah
              FROM transactions WHERE ${where}`)
    .get(...params);

  const setoranParams = [userId];
  let setoranWhere = 'm.user_id = ?';
  if (period) {
    setoranWhere += ' AND substr(p.paid_on,1,7) = ?';
    setoranParams.push(period);
  }
  if (fund) {
    setoranWhere += fund.is_default ? ' AND (p.fund_id IS NULL OR p.fund_id = ?)' : ' AND p.fund_id = ?';
    setoranParams.push(fund.id);
  }
  const setoran = db
    .prepare(`SELECT COALESCE(SUM(p.amount), 0) AS total
              FROM member_payments p JOIN members m ON m.id = p.member_id
              WHERE ${setoranWhere}`)
    .get(...setoranParams);

  const masuk = kas.masuk + setoran.total;
  return {
    setoran: setoran.total,
    kasMasuk: kas.masuk,
    masuk,
    keluar: kas.keluar,
    saldo: masuk - kas.keluar,
    jumlah: kas.jumlah,
  };
}

/** Ditapus: penyaring dana ditulis langsung di rute agar urutannya jelas. */

/** Rincian per kategori untuk satu periode, terbesar dulu. */
export function financeByCategory(userId, type, period = null, fund = null) {
  const params = [userId, type];
  let filter = '';
  if (period) {
    filter = ' AND substr(t.transacted_on,1,7) = ?';
    params.push(period);
  }
  if (fund) {
    filter += fund.is_default ? ' AND (t.fund_id IS NULL OR t.fund_id = ?)' : ' AND t.fund_id = ?';
    params.push(fund.id);
  }
  return db
    .prepare(`SELECT COALESCE(t.category, c.name, 'Umum') AS label,
                     COALESCE(t.category_id, 0) AS category_id,
                     SUM(t.amount) AS total, COUNT(*) AS jumlah
              FROM transactions t
              LEFT JOIN finance_categories c ON c.id = t.category_id
              WHERE t.user_id = ? AND t.type = ?${filter}
              GROUP BY label ORDER BY total DESC`)
    .all(...params);
}

/** Arus kas per bulan untuk grafik batang 6 bulan terakhir. */
export function monthlyCashflow(userId, months = 6, fund = null) {
  const now = new Date();
  const rows = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const period = toPeriod(d);
    const stat = financeSummary(userId, period, fund);
    rows.push({ period, label: MONTHS_SHORT[d.getMonth()], year: d.getFullYear(), ...stat });
  }
  return rows;
}

/**
 * Tagihan sebuah periode. `fund` opsional; bila diisi, hanya tagihan milik dana
 * itu yang diambil (fund_id NULL dihitung sebagai dana utama).
 */
export function duesForPeriod(userId, period, fund = null) {
  const params = [userId, period];
  let where = 'd.user_id = ? AND d.period = ?';
  if (fund) {
    where += fund.is_default ? ' AND (d.fund_id IS NULL OR d.fund_id = ?)' : ' AND d.fund_id = ?';
    params.push(fund.id);
  }
  const rows = db
    .prepare(`SELECT d.*, m.name AS member_name, m.is_active AS member_active,
                     COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p.due_id = d.id), 0) AS paid
              FROM dues d JOIN members m ON m.id = d.member_id
              WHERE ${where}
              ORDER BY m.name`)
    .all(...params);

  // Pembayaran yang tercatat tanpa tagihan ( dues) tetap ikut dihitung.
  // Urutan parameter mengikuti urutan tanda tanya di kueri:
  // periode, dana (bila ada), user, user, periode.
  const tanpaTagihanParams = [period];
  let tanpaTagihanFund = '';
  if (fund) {
    tanpaTagihanFund = fund.is_default ? ' AND (p.fund_id IS NULL OR p.fund_id = ?)' : ' AND p.fund_id = ?';
    tanpaTagihanParams.push(fund.id);
  }
  tanpaTagihanParams.push(userId, userId, period);
  const withoutDue = db
    .prepare(`SELECT m.id AS member_id, m.name AS member_name, COALESCE(SUM(p.amount),0) AS paid,
                     COUNT(p.id) AS payment_count, MAX(p.paid_on) AS last_paid
              FROM members m LEFT JOIN member_payments p ON p.member_id = m.id AND p.period = ?${tanpaTagihanFund}
              WHERE m.user_id = ? AND m.is_active = 1
              GROUP BY m.id HAVING payment_count > 0 AND m.id NOT IN (SELECT member_id FROM dues WHERE user_id = ? AND period = ?)
              ORDER BY m.name`)
    .all(...tanpaTagihanParams)
    .map((r) => ({
      id: null,
      member_id: r.member_id,
      member_name: r.member_name,
      amount: r.paid,
      paid: r.paid,
      due_on: null,
      status: 'lunas',
      note: r.last_paid ? `Terakhir bayar ${tanggal(r.last_paid)}` : null,
    }));

  return [...rows, ...withoutDue];
}

/** Total tunggakan iuran lintas periode. */
export function duesOutstanding(userId, fund = null) {
  const params = [userId];
  let where = 'd.user_id = ? AND d.status <> \'lunas\'';
  if (fund) {
    where += fund.is_default ? ' AND (d.fund_id IS NULL OR d.fund_id = ?)' : ' AND d.fund_id = ?';
    params.push(fund.id);
  }
  const rows = db
    .prepare(`SELECT d.member_id, d.period, d.amount, d.due_on, d.status, m.name AS member_name,
                     COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p.due_id = d.id), 0) AS paid
              FROM dues d JOIN members m ON m.id = d.member_id
              WHERE ${where}
              ORDER BY d.due_on IS NULL, d.due_on`)
    .all(...params);

  return rows
    .map((r) => ({ ...r, sisa: Math.max(0, r.amount - r.paid) }))
    .filter((r) => r.sisa > 0)
    .reduce(
      (acc, r) => {
        const found = acc.find((x) => x.member_id === r.member_id);
        if (found) {
          found.sisa += r.sisa;
          found.periods += 1;
        } else {
          acc.push({
            member_id: r.member_id,
            member_name: r.member_name,
            sisa: r.sisa,
            periods: 1,
            due_on: r.due_on,
          });
        }
        return acc;
      },
      []
    )
    .sort((a, b) => b.sisa - a.sisa);
}

/** Rebutan beserta tagihan per anggota. */
export function sharedExpenses(userId, { period = null, limit = 50 } = {}) {
  const params = [userId];
  let filter = '';
  if (period) {
    filter = ' AND substr(e.spent_on,1,7) = ?';
    params.push(period);
  }
  const rows = db
    .prepare(`SELECT e.*, c.name AS category_name, m.name AS paid_by_name
              FROM shared_expenses e
              LEFT JOIN finance_categories c ON c.id = e.category_id
              LEFT JOIN members m ON m.id = e.paid_by_member_id
              WHERE e.user_id = ?${filter}
              ORDER BY e.spent_on DESC, e.id DESC LIMIT ?`)
    .all(...params, limit);

  return rows.map((e) => {
    const shares = db
      .prepare(`SELECT s.*, m.name AS member_name FROM shared_expense_shares s
                JOIN members m ON m.id = s.member_id
                WHERE s.shared_expense_id = ? ORDER BY m.name`)
      .all(e.id);
    const totalPaid = shares.reduce((a, s) => a + s.paid_amount, 0);
    return {
      ...e,
      shares,
      total_paid: totalPaid,
      outstanding: shares.reduce((a, s) => a + Math.max(0, s.amount - s.paid_amount), 0),
      pending_count: shares.filter((s) => s.paid_amount < s.amount).length,
    };
  });
}

/** Anggaran beserta pemakaian nyata pada periode yang sama. */
export function budgetsForPeriod(userId, period) {
  const rows = db
    .prepare(`SELECT b.*, c.name AS category_name, c.type, c.kind,
                     COALESCE((SELECT SUM(t.amount) FROM transactions t
                               WHERE t.user_id = b.user_id AND t.type = c.type
                                 AND substr(t.transacted_on,1,7) = b.period
                                 AND COALESCE(t.category, c.name) = c.name), 0) AS used
              FROM budgets b JOIN finance_categories c ON c.id = b.category_id
              WHERE b.user_id = ? AND b.period = ? ORDER BY c.type, c.name`)
    .all(userId, period);

  return rows.map((b) => ({
    ...b,
    remaining: b.amount - b.used,
    percent: b.amount > 0 ? Math.round((b.used / b.amount) * 100) : 0,
  }));
}

/** Anggaran pada periode berjalan, untuk pengingat di dashboard. */
export function budgetAlerts(userId, period = toPeriod()) {
  return budgetsForPeriod(userId, period)
    .filter((b) => b.type === 'out' && b.percent >= 80)
    .sort((a, b) => b.percent - a.percent);
}

/* -------------------------------------------------------------------------
 * Rekap kas kelas (mengikuti format lembar "REKAP KEUANGAN")
 * ---------------------------------------------------------------------- */

/** "2026-10-13" -> "13/10/2026", format yang dipakai di lembar rekap. */
export function tanggalSlash(value) {
  const s = String(value ?? '').slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s || '';
}

/** Parse tanggal bergaya Indonesia (dd/mm/yyyy atau dd-mm-yyyy). */
export function tanggalSlashToSql(value) {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return Number.isNaN(new Date(`${iso}T00:00:00`).getTime()) ? null : iso;
}

/** Aturan penggunaan uang kas, tampilannya di bawah tabel rekap. */
export function classNotes(userId) {
  return db.prepare('SELECT * FROM class_notes WHERE user_id = ? ORDER BY order_no, id').all(userId);
}

/** Tagihan iuran periode tertentu, dikunci per anggota untuk form pembayaran. */
export function duesByMember(userId, period, fund = null) {
  const params = [userId, period];
  let where = 'user_id = ? AND period = ?';
  if (fund) {
    where += fund.is_default ? ' AND (fund_id IS NULL OR fund_id = ?)' : ' AND fund_id = ?';
    params.push(fund.id);
  }
  const rows = db
    .prepare(`SELECT * FROM dues WHERE ${where}`)
    .all(...params);
  return new Map(rows.map((r) => [r.member_id, r]));
}

/**
 * Menutup tagihan secara otomatis: lunas bila pembayarannya sudah mencapai
 * nominal tagihan, dan dibuka lagi bila pembayarannya dihapus.
 */
export function refreshDuesStatus(dueId) {
  const due = db.prepare('SELECT * FROM dues WHERE id = ?').get(dueId);
  if (!due) return;
  const paid = db
    .prepare('SELECT COALESCE(SUM(amount),0) AS total FROM member_payments WHERE due_id = ?')
    .get(dueId).total;
  const status = paid >= due.amount && due.amount > 0 ? 'lunas' : due.status === 'lunas' ? 'belum' : due.status;
  db.prepare('UPDATE dues SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(status, dueId);
}

/** Nama lembar rekap, mengikuti nama kelas yang diatur di halaman Tampilan. */
export function sheetTitle(owner) {
  return owner?.brand_title?.trim() || 'UANG KAS KELAS';
}

/**
 * Baris rekap iuran satu periode, memakai kolom yang sama dengan lembar
 * rekap kas: tanggal, transfer via, nama, target, debit (sudah dibayar),
 * kekurangan (sisa tagihan), dan keterangan.
 *
 * Setiap anggota aktif muncul satu baris. Pembayaran yang dihitung adalah
 * pembayaran pada periode tersebut, atau pembayaran yang tertaut ke tagihan
 * periode itu. Kolom tanggal berisi tanggal pembayaran terakhir.
 */
export function iuranRekap(userId, period, fund = null) {
  const rows = duesForPeriod(userId, period, fund);
  const totals = { target: 0, debit: 0, kekurangan: 0 };

  const result = rows.map((row) => {
    const payments = fund
      ? db
          .prepare(`SELECT * FROM member_payments
                    WHERE member_id = ? AND (period = ? OR due_id = ?) AND ${fundMatch('', fund)}
                    ORDER BY paid_on, id`)
          .all(row.member_id, period, row.id ?? -1, fund.id)
      : db
          .prepare(`SELECT * FROM member_payments WHERE member_id = ? AND (period = ? OR due_id = ?)
                    ORDER BY paid_on, id`)
          .all(row.member_id, period, row.id ?? -1);

    const debit = payments.reduce((a, p) => a + p.amount, 0) || Number(row.paid || 0);
    const target = Number(row.amount || 0);
    const kekurangan = Math.max(0, target - debit);
    const last = payments[payments.length - 1] ?? null;

    totals.target += target;
    totals.debit += debit;
    totals.kekurangan += kekurangan;

    return {
      due_id: row.id,
      member_id: row.member_id,
      nama: row.member_name,
      due_on: row.due_on ?? null,
      tanggal: last ? tanggalSlash(last.paid_on) : '',
      paid_on: last ? last.paid_on : null,
      payment_id: last ? last.id : null,
      transfer_via: last?.transfer_via ?? '',
      target,
      debit,
      kekurangan,
      keterangan: last?.note ?? row.note ?? '',
      lunas: target > 0 && kekurangan === 0,
      belumBayar: debit === 0,
    };
  });

  result.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
  return { rows: result, totals };
}

/** Tanggal "Update : dd/MM/yyyy" dari perubahan terakhir. */
export function rekapUpdatedAt(userId, period) {
  const dues = db
    .prepare('SELECT MAX(updated_at) AS last FROM dues WHERE user_id = ? AND period = ?')
    .get(userId, period);
  const payments = db
    .prepare(`SELECT MAX(p.updated_at) AS last FROM member_payments p
              JOIN members m ON m.id = p.member_id
              WHERE m.user_id = ? AND p.period = ?`)
    .get(userId, period);
  const notes = db.prepare('SELECT MAX(updated_at) AS last FROM class_notes WHERE user_id = ?').get(userId);
  const stamps = [dues?.last, payments?.last, notes?.last].filter(Boolean).sort();
  const last = stamps.length ? stamps[stamps.length - 1] : null;
  return last ? tanggalSlash(last.replace(' ', 'T')) : tanggalSlash();
}

/** Escape satu sel CSV. */
function csvCell(value) {
  const s = String(value ?? '');
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Rekap iuran dalam format CSV yang sama persis dengan lembar rekap, supaya
 * hasilnya bisa langsung diunggah ke Google Sheets.
 */
export function iuranRekapCsv(userId, period, { title = 'REKAP KEUANGAN', subtitle = 'UANG KAS KELAS', fund = null } = {}) {
  const { rows, totals } = iuranRekap(userId, period, fund);
  const lines = [
    [title, '', '', '', '', '', ''],
    [subtitle, '', '', '', '', '', ''],
    ['', '', '', '', '', '', `Update : ${rekapUpdatedAt(userId, period)}`],
    ['TANGGAL', 'TRANSFER VIA', 'NAMA', 'TARGET', 'DEBIT', 'KEKURANGAN', 'KETERANGAN'],
    ...rows.map((r) => [r.tanggal, r.transfer_via, r.nama, angkaPlain(r.target), angkaPlain(r.debit), angkaPlain(r.kekurangan), r.keterangan]),
    ['', '', '', angkaPlain(totals.target), angkaPlain(totals.debit), angkaPlain(totals.kekurangan), ''],
  ];

  const notes = classNotes(userId);
  if (notes.length) {
    lines.push([]);
    lines.push(['', 'Catatan :']);
    notes.forEach((n, index) => lines.push(['', `${index + 1}. ${n.body}`]));
  }

  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n');
}

/** Angka tanpa pemisah ribuan, untuk sel CSV. */
function angkaPlain(value) {
  return String(Math.round(Number(value ?? 0)));
}

/**
 * Membaca CSV rekap (dari Google Sheets atau unggahan manual).
 *
 * Baris yang kolom NAMA-nya kosong dianggap bukan data, baris berisi "Catatan"
 * atau angka saja pada kolom TARGET ikut dilewati.
 *
 * @returns {{rows: Array<object>, skipped: number}}
 */
export function parseIuranCsv(text) {
  const rows = [];
  let skipped = 0;

  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = splitCsvLine(line);
    const nama = (cells[2] ?? '').trim();
    if (!nama) {
      skipped += 1;
      continue;
    }
    if (/^catatan/i.test(nama)) {
      skipped += 1;
      continue;
    }
    // Baris judul kolom ("TANGGAL, TRANSFER VIA, NAMA, ...") bukan data.
    if (isHeaderRow(cells)) {
      skipped += 1;
      continue;
    }

    const tanggal = tanggalSlashToSql(cells[0]) ?? tanggalSlashToSql(cells[0]?.replace(/\./g, '')) ?? null;
    rows.push({
      tanggal,
      transfer_via: (cells[1] ?? '').trim(),
      nama,
      target: parseAmount(cells[3]),
      debit: parseAmount(cells[4]),
      keterangan: (cells[6] ?? '').trim(),
    });
  }

  return { rows, skipped };
}

/** Baris judul kolom rekap, mis. "TANGGAL,TRANSFER VIA,NAMA,TARGET,...". */
function isHeaderRow(cells) {
  const nama = (cells[2] ?? '').trim().toUpperCase();
  const target = (cells[3] ?? '').trim().toUpperCase();
  return nama === 'NAMA' && /^(TARGET|TAGIHAN)$/.test(target);
}

/** Pemecah baris CSV yang aman terhadap tanda kutip. */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** Agregat kas untuk kartu ringkasan. */
export function financeHighlights(userId, fund = null) {
  const dues = duesOutstanding(userId, fund);
  const shared = sharedExpenses(userId, { limit: 100 });
  return {
    dues_outstanding_total: dues.reduce((a, d) => a + d.sisa, 0),
    dues_outstanding_count: dues.length,
    shared_outstanding_total: shared.reduce((a, s) => a + s.outstanding, 0),
    shared_outstanding_count: shared.reduce((a, s) => a + s.pending_count, 0),
  };
}

/**
 * Nama kelas untuk tampilan publik.
 *
 * Nilai ini sengaja dipisah dari `users.brand_title` yang bisa diubah lewat
 * menu Tampilan. Nama di beranda (judul tab browser dan pil header) memakai
 * sebutan yang sudah disepakati untuk kelas, sementara panel admin memakai
 * nama yang diatur lewat menu Tampilan.
 */
export const KELAS = {
  /** Nama kelas, dipakai sebagai judul tab browser dan isi pil header. */
  nama: 'Kegiatan Kelas',
};

/**
 * Daftar latar beranda untuk slideshow.
 *
 * Kalau tabel hero_media masih kosong tetapi pengguna punya `hero_path`
 * (latar tunggal dari versi lama), berkas itu tetap dikembalikan sebagai
 * satu-satunya slide supaya tidak ada latar yang hilang.
 *
 * @param {number|null} userId pemilik kelas
 * @returns {Array<{id:number|null,file_path:string,mime_type:string,kind:'image'|'video'}>}
 */
export function heroMedia(userId) {
  if (!userId) return [];

  const baris = db
    .prepare('SELECT id, file_path, mime_type, kind FROM hero_media WHERE user_id = ? ORDER BY order_no, id')
    .all(userId)
    /* Berkas yang sudah hilang dari disk dilewati. Kalau tidak, beranda tetap
       menulis `<img>`/`<video>` ke berkas yang tidak ada, dan hasilnya hanya
       latar kosong tanpa petunjuk apa pun. Barisnya sendiri dibiarkan supaya
       pemilik bisa melihatnya di menu Tampilan dan mengunggah ulang. */
    .filter((m) => berkasAda(m.file_path));
  if (baris.length) return baris;

  const owner = db.prepare('SELECT hero_path FROM users WHERE id = ?').get(userId);
  if (!owner?.hero_path || !berkasAda(owner.hero_path)) return [];

  const ext = owner.hero_path.split('.').pop()?.toLowerCase() ?? '';
  const video = ['mp4', 'webm', 'mov'].includes(ext);
  return [{
    id: null,
    file_path: owner.hero_path,
    mime_type: video ? `video/${ext}` : `image/${ext}`,
    kind: video ? 'video' : 'image',
  }];
}
