import fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifySession from '@fastify/session';
import fastifyStatic from '@fastify/static';
import fastifyFormbody from '@fastify/formbody';
import fastifyView from '@fastify/view';
import ejs from 'ejs';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import db from './db.js';
import kegiatanRoutes from './routes/kegiatan.js';
import keuanganRoutes from './routes/keuangan.js';
import adminRoutes from './routes/admin.js';
import galeriRoutes from './routes/galeri.js';
import publikRoutes from './routes/publik.js';
import { can, permissionFlags } from './permissions.js';
import { MEMBER_ROLES, folderUnggahanAbs, parseAmount, toPeriod, toSqlDate } from './helpers.js';
import { viewHelpers } from './view-helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const KINDS = { iuran: 'Iuran', kas: 'Kas', lain: 'Lainnya' };

/** Kolom yang dibutuhkan sidebar, header, dan pemeriksaan izin. */
const USER_COLUMNS = 'id, name, username, email, mode, role, permissions, is_active, logo_path, hero_path, brand_title, brand_tagline, last_login_at, hero_blur_dark, hero_fade_dark, hero_blur_light, hero_fade_light';

function classOwner() {
  return db.prepare(`SELECT ${USER_COLUMNS} FROM users ORDER BY id LIMIT 1`).get() || null;
}

/** Admin adalah akun berperan "admin"; peran lain tidak. */
function isAdmin(user) {
  return !!user && (user.role ?? 'admin') === 'admin';
}

function currentUserFromSession(request) {
  if (!request.session?.userId) return null;
  const user = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(request.session.userId) || null;
  // Akun yang dinonaktifkan admin langsung kehilangan sesi.
  if (user && !user.is_active) {
    request.session.destroy();
    return null;
  }
  return user;
}

function resolveLedger(user, ledgerId) {
  if (!user) return null;
  if (ledgerId) {
    const l = db.prepare('SELECT * FROM ledgers WHERE id = ? AND user_id = ?').get(ledgerId, user.id);
    if (l) return l;
  }
  let l = db.prepare('SELECT * FROM ledgers WHERE user_id = ? ORDER BY id LIMIT 1').get(user.id);
  if (!l) {
    db.prepare("INSERT INTO ledgers (user_id, name, kind, first_data_row) VALUES (?,?, 'iuran', 40)").run(user.id, 'Uang Kas Kelas');
    const info = db.prepare('SELECT last_insert_rowid() AS id').get();
    l = db.prepare('SELECT * FROM ledgers WHERE id = ?').get(info.id);
  }
  return l;
}

function totalsForUser(user) {
  if (!user) return { total_in: 0, total_out: 0, balance: 0, masuk: 0, keluar: 0, jumlah: 0 };
  const row = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN type='in' THEN amount ELSE 0 END),0) AS masuk,
      COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END),0) AS keluar,
      COUNT(*) AS jumlah
    FROM transactions WHERE user_id = ?`).get(user.id);
  return { total_in: row.masuk, total_out: row.keluar, balance: row.masuk - row.keluar, masuk: row.masuk, keluar: row.keluar, jumlah: row.jumlah };
}

function ownerLedgers(owner) {
  if (!owner) return [];
  return db.prepare('SELECT * FROM ledgers WHERE user_id = ? ORDER BY id').all(owner.id);
}

function ownerMembers(owner) {
  if (!owner) return [];
  return db.prepare('SELECT m.*, (SELECT COALESCE(SUM(amount),0) FROM member_payments WHERE member_id=m.id) AS paid FROM members m WHERE user_id = ? ORDER BY name').all(owner.id);
}

function escapeHtml(s){ return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

/**
 * Pembatas percobaan masuk sederhana, disimpan di memori.
 *
 * Menahan tebak-tebakan password dari satu alamat: setelah `maks` kegagalan
 * dalam `jedaMs`, permintaan berikutnya ditolak sementara. Data hilang saat
 * server restart, itu wajar — batasnya hanya menahan serangan otomatis.
 */
function buatPenjagaLogin({ maks = 8, jedaMs = 15 * 60 * 1000 } = {}) {
  const percobaan = new Map();

  return {
    /** Sisa menit sebelum alamat ini boleh mencoba lagi (0 = boleh). */
    tungguMenit(ip) {
      const data = percobaan.get(ip);
      if (!data) return 0;
      const sisa = data.until - Date.now();
      return sisa > 0 ? Math.ceil(sisa / 60000) : 0;
    },
    gagal(ip) {
      const data = percobaan.get(ip) ?? { jumlah: 0, until: 0 };
      data.jumlah += 1;
      if (data.jumlah >= maks) data.until = Date.now() + jedaMs;
      percobaan.set(ip, data);

      // Buang entri yang sudah lewat supaya peta tidak tumbuh terus.
      if (percobaan.size > 5000) {
        for (const [k, v] of percobaan) {
          if (v.until < Date.now() && v.until !== 0) percobaan.delete(k);
        }
      }
    },
    berhasil(ip) {
      percobaan.delete(ip);
    },
  };
}

export function buildApp(opts = {}) {
  // Batas ukuran body dibuat besar supaya gambar dan font berukuran besar tetap
  // bisa diunggah lewat form biasa. Bisa diatur lewat env UPLOAD_MAX_MB.
  const bodyLimitMb = Math.max(2, Number(process.env.UPLOAD_MAX_MB) || 32);

  // Rahasia sesi wajib di produksi. Tanpa SESSION_SECRET, cookie sesi bisa
  // ditebak orang lain, jadi development tetap memakai nilai bawaan.
  const sessionSecret = process.env.SESSION_SECRET || 'change-me-in-production-please-32chars!!';
  const secureCookie =
    process.env.COOKIE_SECURE === 'true' ||
    process.env.COOKIE_SECURE === '1' ||
    process.env.NODE_ENV === 'production';

  // Di belakang reverse proxy (nginx/Caddy) alamat asli klien hanya terlihat
  // dari header X-Forwarded-*, jadi trustProxy harus menyala agar rate limit
  // dan log tidak salah mengira semua permintaan datang dari proxy.
  const trustProxy =
    process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1' ? true : false;

  const app = fastify({
    logger: opts.logger ?? false,
    bodyLimit: bodyLimitMb * 1024 * 1024,
    trustProxy,
  });

  app.register(fastifyCookie);
  app.register(fastifySession, {
    secret: sessionSecret,
    cookie: { secure: secureCookie, httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365 * 10 },
  });
  app.register(fastifyFormbody, { bodyLimit: bodyLimitMb * 1024 * 1024 });

  // Stylesheet ditulis tangan dan sering berubah saat pengembangan, jadi
  // caching dimatikan agar browser tidak memakai CSS lama.
  // Berkas di uploads diberi header pengaman: boleh dibaca sebagai gambar atau
  // font, tetapi tidak bisa menjalankan skrip di dalam situs ini.
  const headerUnggahan = (res, pathName) => {
    if (!pathName.includes('uploads')) return;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
  };

  /* Folder unggahan boleh dipindah lewat env UPLOADS_DIR supaya bisa
     diarahkan ke volume yang bertahan setelah deploy. Kalau dipindah, folder
     itu dilayani lebih dulu lewat prefix yang lebih spesifik; kalau tidak,
     cukup dilayani dari folder statis umum di bawah. */
  const folderUnggahan = folderUnggahanAbs();
  const unggahanDipindah = folderUnggahan !== join(ROOT, '..', 'public', 'uploads');
  if (unggahanDipindah) {
    mkdirSync(folderUnggahan, { recursive: true });
    app.register(fastifyStatic, {
      root: folderUnggahan,
      prefix: '/public/uploads/',
      cacheControl: false,
      maxAge: 0,
      setHeaders: headerUnggahan,
      /* Plugin ini坦然 decorate reply dengan `sendFile`. Karena diladenkan
         dua kali di instance yang sama, registrasi kedua harus opting out,
         kalau tidak Fastify melempar "The decorator 'sendFile' has already
         been added!" dan server gagal start. */
      decorateReply: false,
    });
  }

  app.register(fastifyStatic, {
    root: join(ROOT, '..', 'public'),
    prefix: '/public/',
    cacheControl: false,
    maxAge: 0,
    setHeaders: headerUnggahan,
  });
  app.register(fastifyView, { engine: { ejs }, root: join(ROOT, 'views') });

  // Header keamanan dasar untuk seluruh halaman. Tidak memakai paket tambahan,
  // hanya handful header yang paling sering diabaikan saat self-hosting.
  app.addHook('onSend', async (request, reply) => {
    // Berkas uploads sudah memakai CSP-nya sendiri yang lebih ketat.
    if (request.url.startsWith('/public/uploads/')) return;
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('X-DNS-Prefetch-Control', 'off');
    // Jangan simpan halaman (khususnya panel admin) di cache browser, supaya
    // setelah logout tidak ada halaman yang masih bisa dibuka dari cache.
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    reply.header('Pragma', 'no-cache');
    reply.header('Expires', '0');
  });

  app.decorateRequest('currentUser', null);
  app.addHook('preHandler', async (request) => {
    request.currentUser = currentUserFromSession(request);
  });

  // Semua halaman dirender lewat reply.renderPage supaya setiap view menerima
  // `path` (menu aktif), `query` (pesan singkat), `izin` (flag hak akses), dan
  // sekumpulan pembantu format tanpa harus diulang di tiap rute.
  app.decorateReply('renderPage', function renderPage(template, data = {}) {
    const url = String(this.request.url ?? '');
    const pathname = url.split('?')[0];
    return this.view(template, {
      ...viewHelpers,
      user: this.request.currentUser,
      izin: permissionFlags(this.request.currentUser),
      path: pathname,
      // Penanda menu diambil dari rute; bila rute lupa mengisinya, path
      // halaman dipakai supaya menu aktif tidak ikut hilang.
      aktif: data.aktif ?? pathname,
      query: this.request.query ?? {},
      ...data,
    });
  });

  /* Halaman yang tidak dikenal.
     Jalur publik memakai kerangka beranda supaya header dan footernya sama
     dengan halaman publik lainnya; jalur menu kelas memakai kerangka panel. */
  const jalurPublik = ['/', '/berita', '/rekapan', '/rekap-keuangan', '/galeri', '/matakuliah-publik'];
  const termasukPublik = (pathname) =>
    jalurPublik.some((j) => pathname === j || pathname.startsWith(`${j}/`));

  app.setNotFoundHandler(async (request, reply) => {
    const pathname = String(request.url ?? '').split('?')[0];

    if (termasukPublik(pathname)) {
      return reply.code(404).renderPage('404-publik.ejs', {
        title: 'Halaman tidak ditemukan',
        user: request.currentUser,
        owner: classOwner(),
        aktif: '',
      });
    }

    // Jalur menu kelas: kerangka panel seperti halaman dalam aplikasi.
    return reply.code(404).renderPage('kegiatan/404.ejs', {
      title: 'Tidak ditemukan',
      user: request.currentUser,
      owner: classOwner(),
      aktif: '',
    });
  });

  function requireAuth(request, reply) {
    if (!request.currentUser) { reply.redirect('/login'); return false; }
    return true;
  }
  function requireAdmin(request, reply) {
    if (!request.currentUser || !isAdmin(request.currentUser)) { reply.redirect('/kegiatan'); return false; }
    return true;
  }
  /** Meminta izin tertentu; bila tidak cukup, kembalikan ke beranda. */
  function requirePermission(request, reply, key) {
    if (!requireAuth(request, reply)) return false;
    if (!can(request.currentUser, key)) { reply.redirect('/kegiatan?gagal=Akses+ditolak'); return false; }
    return true;
  }

  // ---- auth ----
  /* Akun demo dipakai oleh skrip pengujian (scripts/test-*.mjs), jadi di mesin
     pengembangan tetap boleh masuk. Begitu situs dipublish, akun ini harus
     ditolak: set `DEMO_LOGIN=false` (atau `NODE_ENV=production`) supaya
     password bawaannya tidak jadi pintu masuk terbuka. Akun demo ditandai lewat
     username maupun email, supaya tetap dikenali walau salah satunya dikosongkan
     admin. */
  const usernameDemo = 'demo';
  const emailDemo = 'demo@example.com';
  const demoBoleh = String(process.env.DEMO_LOGIN ?? '').toLowerCase() !== 'false';

  const penjagaLogin = buatPenjagaLogin({
    maks: Math.max(3, Number(process.env.LOGIN_MAX_ATTEMPTS) || 8),
    jedaMs: Math.max(60, Number(process.env.LOGIN_LOCK_MINUTES) || 15) * 60 * 1000,
  });

  app.get('/login', async (request, reply) => {
    if (request.currentUser) return reply.redirect('/kegiatan');
    return reply.view('login.ejs', { title: 'Masuk', error: null, user: null, owner: classOwner() });
  });
  app.post('/login', async (request, reply) => {
    const alamat = request.ip || 'tanpa-ip';

    const tunggu = penjagaLogin.tungguMenit(alamat);
    if (tunggu > 0) {
      return reply.code(429).view('login.ejs', {
        title: 'Masuk',
        error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${tunggu} menit.`,
        user: null,
        owner: classOwner(),
      });
    }

    // Satu isian menerima email maupun username, jadi pengelola yang tidak
    // punya email tetap bisa masuk.
    const identitas = String(request.body?.identifier ?? request.body?.email ?? '').trim();
    const user = identitas
      ? db
          .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)')
          .get(identitas, identitas)
      : null;
    const demoDitolak =
      user && (user.username === usernameDemo || user.email === emailDemo) && !demoBoleh;
    const ok = user && !demoDitolak && user.is_active && (await bcrypt.compare(request.body?.password ?? '', user.password));
    if (!ok) {
      penjagaLogin.gagal(alamat);
      // Pesan yang sama untuk identitas tak dikenal, password salah, dan akun
      // nonaktif, supaya halaman tidak memberi petunjuk ke penyerang.
      return reply.view('login.ejs', { title: 'Masuk', error: 'Email/username atau password salah.', user: null, owner: classOwner() });
    }
    penjagaLogin.berhasil(alamat);
    request.session.userId = user.id;
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
    return reply.redirect('/kegiatan');
  });
  app.post('/logout', async (request, reply) => {
    request.session.destroy();
    return reply.redirect('/login');
  });

  // ---- beranda publik (landing page) ----
  /* Halaman publik selalu boleh dibuka siapa saja, termasuk yang sudah login:
     halaman ini adalah "atap" situs, dan dari sini走入 ke menu admin.
     Header no-store dipakai supaya browser tidak menyimpan redirect lama
     (dulu `/` mengarahkan ke /kegiatan) dan langsung menampilkan home. */
  app.get('/', async (request, reply) => {
    const owner = classOwner();
    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('landing.ejs', {
      title: owner?.brand_title || 'Uang Kas Kelas',
      user: request.currentUser,
      owner,
      aktif: '/',
    });
  });

  // ---- berita (public) ----
  /* Berita disusun dari dua sumber yang sudah ada, jadi tidak perlu tabel
     baru: agenda kegiatan (pengumuman resmi pengurus) dan catatan kelas
     (catatan yang ditulis pada mata kuliah). Yang paling baru dijadikan
     berita utama, sisanya mengikuti di bawahnya. */
  app.get('/berita', async (request, reply) => {
    const owner = classOwner();

    const agenda = owner
      ? db.prepare(`SELECT e.id, e.title, e.description, e.kind, e.starts_on, e.starts_at, e.room,
                           e.created_at, c.subject AS course_subject
                    FROM class_events e
                    LEFT JOIN courses c ON c.id = e.course_id
                    WHERE e.user_id = ?
                    ORDER BY e.starts_on DESC, e.id DESC
                    LIMIT 60`).all(owner.id)
      : [];

    const catatan = owner
      ? db.prepare(`SELECT n.id, n.title, n.body, n.created_at, c.subject AS course_subject
                    FROM notes n
                    LEFT JOIN courses c ON c.id = n.course_id
                    WHERE c.user_id = ?
                    ORDER BY COALESCE(n.created_at, '') DESC
                    LIMIT 60`).all(owner.id)
      : [];

    const KATEGORI = {
      rapat: 'Rapat', ujian: 'Ujian', acara: 'Acara',
      library: 'Kuliah', libur: 'Libur', lainnya: 'Lainnya',
    };

    /** Tanggal YYYY-MM-DD -> "12 Oktober 2026" dalam bahasa Indonesia. */
    function tanggalPanjang(iso) {
      if (!iso) return null;
      const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    }

    const items = [
      ...agenda.map((e) => ({
        sumber: 'agenda',
        judul: e.title,
        ringkas: e.description || null,
        kategori: KATEGORI[e.kind] || 'Lainnya',
        tanggal: tanggalPanjang(e.starts_on),
        tanggal_mentah: e.starts_on,
        sumber_kursus: e.course_subject || null,
      })),
      ...catatan.map((n) => ({
        sumber: 'catatan',
        judul: n.title,
        ringkas: n.body || null,
        kategori: 'Catatan Kelas',
        tanggal: tanggalPanjang((n.created_at || '').slice(0, 10)),
        tanggal_mentah: (n.created_at || '').slice(0, 10),
        sumber_kursus: n.course_subject || null,
      })),
    ].sort((a, b) => String(b.tanggal_mentah || '').localeCompare(String(a.tanggal_mentah || '')));

    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('berita.ejs', {
      title: 'Berita',
      user: request.currentUser,
      owner,
      aktif: '/berita',
      beritaUtama: items[0] || null,
      beritaLain: items.slice(1),
      totalBerita: items.length,
    });
  });

  // ---- publik: detail matakuliah (publik, tidak perlu login) ----
  app.get('/matakuliah-publik/:id', async (request, reply) => {
    const owner = classOwner();
    const course = db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (!course) {
      // Halaman publik: pakai kerangka beranda supaya footer tetap sama.
      return reply.code(404).renderPage('404-publik.ejs', {
        title: 'Halaman tidak ditemukan',
        user: request.currentUser,
        owner,
        aktif: '',
      });
    }

    const semester = db.prepare('SELECT * FROM semesters WHERE id = ?').get(course.semester_id);
    const assignments = db.prepare(`SELECT * FROM assignments WHERE course_id = ? ORDER BY due_at ASC`).all(course.id);
    const notes = db.prepare('SELECT * FROM notes WHERE course_id = ? ORDER BY noted_on DESC, created_at DESC').all(course.id);
    const events = db.prepare('SELECT * FROM class_events WHERE course_id = ? ORDER BY starts_on DESC LIMIT 10').all(course.id);
    // Kelompok kelas bersifat privat: tidak ditampilkan pada halaman publik.
    const groups = [];
    const members = [];
    const today = toSqlDate();

    const upcoming = [];
    const past = [];
    const done = [];
    for (const a of assignments) {
      const due = a.due_at ? new Date(a.due_at) : null;
      if (a.status === 'selesai') done.push(a);
      else if (due && due < new Date(today) && a.status !== 'selesai') past.push(a);
      else upcoming.push(a);
    }

    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('matakuliah-publik.ejs', {
      title: course.subject,
      user: request.currentUser,
      owner,
      aktif: '/matakuliah',
      course,
      semester,
      days: ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
      upcoming,
      past,
      done,
      notes,
      events,
      members,
      groups,
      today,
    });
  });

  // ---- dashboard lama -> beranda publik ----
  app.get('/dashboard', async (request, reply) => reply.redirect('/'));

  // ---- rekap (public) ----
  /* Halaman rekap lama sudah tidak dipakai: ringkasan kas kini dilayani
     modul Keuangan (/keuangan) yang tampil dalam kerangka sidebar. Rute ini
     disimpan sebagai pengalihan supaya tautan lama tidak rusak. */
  app.get('/rekap', async (request, reply) => reply.redirect('/keuangan'));

  // ---- alias rute lama -> modul kegiatan & keuangan ----
  app.get('/matakuliah/:course', async (request, reply) => reply.redirect('/kegiatan/matakuliah/' + request.params.course));
  app.get('/jadwal', async (request, reply) => reply.redirect('/kegiatan/jadwal'));
  app.get('/tugas', async (request, reply) => reply.redirect('/kegiatan/tugas'));
  app.get('/catatan', async (request, reply) => reply.redirect('/kegiatan/catatan'));
  app.get('/agenda', async (request, reply) => reply.redirect('/kegiatan/agenda'));
  app.get('/kalender', async (request, reply) => reply.redirect('/kegiatan/kalender'));
  app.get('/kas-kelas', async (request, reply) => reply.redirect('/keuangan'));

  // ---- alias halaman kas lama -> modul keuangan ----
  app.get('/transaksi', async (request, reply) => reply.redirect('/keuangan/transaksi'));
  app.get('/iuran', async (request, reply) => reply.redirect('/keuangan/iuran'));
  app.get('/kas', async (request, reply) => reply.redirect('/keuangan'));

  // ---- members ----
  app.get('/anggota', async (request, reply) => {
    if (!requirePermission(request, reply, 'keuangan.lihat')) return;
    const ledger = resolveLedger(request.currentUser, (request.query || {}).ledger);
    const list = db.prepare('SELECT m.*, (SELECT COALESCE(SUM(amount),0) FROM member_payments WHERE member_id=m.id) AS paid FROM members m WHERE user_id = ? AND (ledger_id = ? OR ledger_id IS NULL) ORDER BY name').all(request.currentUser.id, ledger.id);
    const ledgers = db.prepare('SELECT * FROM ledgers WHERE user_id = ? ORDER BY id').all(request.currentUser.id);
    const totals = { target: list.reduce((a,m)=>a+(m.target_amount||0),0), paid: list.reduce((a,m)=>a+(m.paid||0),0) };
    return reply.renderPage('members.ejs', { title: 'Anggota', user: request.currentUser, list, ledger, ledgers, totals, memberRoles: MEMBER_ROLES });
  });
  app.post('/anggota', async (request, reply) => {
    if (!requirePermission(request, reply, 'iuran.kelola')) return;
    const { name, target_amount, note, ledger, student_id, role, phone, joined_on } = request.body || {};
    const ledgerObj = resolveLedger(request.currentUser, ledger);
    db.prepare(`INSERT INTO members (user_id, ledger_id, name, student_id, role, phone, joined_on, target_amount, note)
                VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(
        request.currentUser.id,
        ledgerObj ? ledgerObj.id : null,
        (name || '').trim(),
        (student_id || '').trim() || null,
        MEMBER_ROLES[role] ? role : 'anggota',
        (phone || '').trim() || null,
        (joined_on || '').trim() || null,
        parseAmount(target_amount || '0'),
        (note || '').trim() || null
      );
    return reply.redirect('/anggota');
  });
  app.post('/anggota/:id/hapus', async (request, reply) => {
    if (!requirePermission(request, reply, 'iuran.kelola')) return;
    db.prepare('DELETE FROM members WHERE id = ? AND user_id = ?').run(request.params.id, request.currentUser.id);
    return reply.redirect('/anggota');
  });
  app.post('/anggota/:id/update', async (request, reply) => {
    if (!requirePermission(request, reply, 'iuran.kelola')) return;
    const { name, student_id, role, phone, target_amount, note, is_active } = request.body || {};
    db.prepare(`UPDATE members SET name = ?, student_id = ?, role = ?, phone = ?,
                               target_amount = ?, note = ?, is_active = ?, updated_at = datetime('now')
                WHERE id = ? AND user_id = ?`)
      .run(
        (name || '').trim() || 'Tanpa nama',
        (student_id || '').trim() || null,
        MEMBER_ROLES[role] ? role : 'anggota',
        (phone || '').trim() || null,
        parseAmount(target_amount || '0'),
        (note || '').trim() || null,
        is_active === '1' ? 1 : 0,
        request.params.id,
        request.currentUser.id
      );
    return reply.redirect('/anggota');
  });
  app.post('/anggota/:id/sync-paid', async (request, reply) => {
    if (!requirePermission(request, reply, 'iuran.kelola')) return;
    const { paid_amount } = request.body || {};
    // Sinkronkan total pembayaran sebagai satu baris pembayaran terakhir.
    const existing = db.prepare('SELECT transfer_via, paid_on, note FROM member_payments WHERE member_id = ? ORDER BY paid_on DESC, id DESC LIMIT 1').get(request.params.id);
    // Total pembayaran disinkronkan sebagai satu baris pembayaran terakhir.
    db.prepare('DELETE FROM member_payments WHERE member_id = ?').run(request.params.id);
    const paidTotal = parseAmount(paid_amount || '0');
    if (paidTotal > 0) {
      db.prepare('INSERT INTO member_payments (member_id, amount, transfer_via, paid_on, note, period) VALUES (?,?,?,?,?,?)')
        .run(
          request.params.id,
          paidTotal,
          existing ? existing.transfer_via : 'Transfer via Bank Jago',
          existing ? existing.paid_on : toSqlDate(),
          existing ? existing.note : 'Diubah dari halaman anggota',
          toPeriod()
        );
    }
    return reply.redirect('/anggota');
  });
  app.post('/anggota/sinkron', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    return reply.redirect('/anggota');
  });

  // ---- mode ----
  app.post('/mode', async (request, reply) => {
    if (!requireAuth(request, reply)) return;
    const { mode } = request.body || {};
    const newMode = mode === 'anggota' ? 'anggota' : 'admin';
    db.prepare('UPDATE users SET mode = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newMode, request.currentUser.id);
    return reply.redirect('back' in reply ? '/dashboard' : '/dashboard');
  });

  // Modul kegiatan & keuangan kelas: seluruh rute ada di src/routes/.
  app.register(kegiatanRoutes);
  app.register(keuanganRoutes);

  // Modul galeri kenangan: foto & video.
  app.register(galeriRoutes);

  // Modul administrasi: akun masuk, hak akses, dan tampilan kelas.
  // Halaman publik tanpa sidebar: Rekapan Kelas & Rekap Keuangan.
  app.register(publikRoutes);

  app.register(adminRoutes);

  // ---- google stubs ----
  app.get('/google/redirect', async (request, reply) => { if (!requireAuth(request, reply)) return; return reply.redirect('/dashboard'); });
  app.get('/google/callback', async (request, reply) => { if (!requireAuth(request, reply)) return; return reply.redirect('/dashboard'); });
  app.post('/google/disconnect', async (request, reply) => { if (!requireAuth(request, reply)) return; return reply.redirect('/dashboard'); });

  // ---- telegram / whatsapp stubs ----
  app.post('/telegram/setup', async (request, reply) => { if (!requireAuth(request, reply)) return; return reply.redirect('/dashboard'); });
  app.post('/telegram/teardown', async (request, reply) => { if (!requireAuth(request, reply)) return; return reply.redirect('/dashboard'); });
  app.post('/telegram/webhook/:secret', async (request, reply) => { return reply.code(200).send({ ok: true }); });
  app.get('/whatsapp/webhook', async (request, reply) => { return reply.send(request.query?.['hub.challenge'] || ''); });
  app.post('/whatsapp/webhook', async (request, reply) => { return reply.code(200).send({ ok: true }); });

  return app;
}
