/**
 * Halaman admin: kelola akun masuk beserta pembatasan haknya, dan tampilan
 * kelas (nama, logo, dan kalimat singkat).
 *
 * Unggah gambar tidak memakai pustaka multipart: berkas dikirim dari browser
 * sebagai data URL (base64) lewat form biasa, lalu ditulis ke public/uploads.
 * Cara ini membuat dependensi tetap kecil dan cukup untuk berkas kecil
 * seperti logo kelas.
 */

import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { HERO_EFEK, LOGO_SCALE, berkasAda, classOwner, folderUnggahanAbs, heroEfek, simpanGambar as simpanGambarBerkas } from '../helpers.js';
import { ROLE_PRESETS, ROLES, can, isSuperAdmin, listUsers, permissionCatalog, serializePermissions } from '../permissions.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// Folder statis dilayani dari <root project>/public (lihat app.js), jadi
// unggahan ditulis tiga tingkat di atas folder src/routes.
/* Folder unggahan ikut memuat env UPLOADS_DIR, sama seperti bagian lain.
   Sebelumnya baris ini menunjuk langsung ke `<root project>/public/uploads`,
   sehingga unggahan dari menu Tampilan (logo, latar beranda) tetap masuk ke
   dalam image Docker dan hilang begitu image dibangun ulang. */
const UPLOAD_DIR = folderUnggahanAbs();

/**
 * Jenis berkas yang boleh diunggah: gambar (termasuk logo vektor) dan font.
 * SVG tetap boleh karena muita logo kelas dalam bentuk vektor, tetapi berkas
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
 * Dulu fungsi ini salinan tersendiri yang menulis ke path relatif sendiri.
 * Sekarang memakai helper yang sama dengan galeri dan halaman publik, supaya
 * semua unggahan benar-benar mendarat di satu folder yang sama.
 *
 * @returns {string|null} path relatif (`uploads/...`), atau null bila data
 *   tidak valid atau memuat jenis berkas yang tidak diizinkan.
 */
function simpanGambar(dataUrl) {
  return simpanGambarBerkas(dataUrl);
}

/** Menampilkan ukuran berkas dengan satuan yang enak dibaca. */
export function ukuranBerkas(byte) {
  const n = Number(byte ?? 0);
  if (!n) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Menghapus berkas gambar lama saat diganti atau dihapus. */
function hapusGambar(pathRelatif) {
  if (!pathRelatif) return;
  const target = join(UPLOAD_DIR, pathRelatif.replace(/^uploads[\\/]/, ''));
  rmSync(target, { force: true });
}

/**
 * Kolom `mode` lama hanya tahu admin/anggota, sementara izin sekarang memakai
 * peran. Peran pengguna tetap "superadmin", tetapi modenya harus "admin"
 * supaya tampilan yang masih memeriksa `mode !== 'anggota'` ikut benar.
 *
 * @param {string} role
 * @returns {string}
 */
function modeUntukRole(role) {
  return role === 'admin' || role === 'superadmin' ? 'admin' : 'anggota';
}

/**
 * Menghapus seluruh berkas milik satu akun sebelum barisnya dihapus.
 *
 * Baris data hilang sendiri lewat ON DELETE CASCADE, tetapi berkas di
 * public/uploads tidak ikut terhapus dan akan menggantung sebagai sampah.
 * Berkas dikumpulkan lebih dulu karena setelah cascade jalurnya sudah hilang.
 *
 * @param {{id: number, logo_path?: string, hero_path?: string}} user
 */
function hapusBerkasMilik(user) {
  const paths = new Set();
  const tambah = (p) => {
    if (p) paths.add(p);
  };

  tambah(user.logo_path);
  tambah(user.hero_path);

  // Latar slideshow dan galeri menempel langsung pada user_id.
  const langsung = db.prepare(
    `SELECT file_path FROM hero_media WHERE user_id = ?
     UNION ALL SELECT file_path FROM gallery WHERE user_id = ?`
  );
  try {
    for (const row of langsung.all(user.id, user.id)) tambah(row.file_path);
  } catch {
    // Tabel galeri/hero belum ada pada basis data yang sangat lama.
  }

  // Foto tambahan tidak punya user_id: lewat galeri milik akun ini.
  try {
    const extra = db.prepare(
      `SELECT g.file_path FROM gallery_extra g
        JOIN gallery k ON k.id = g.gallery_id
       WHERE k.user_id = ?`
    );
    for (const row of extra.all(user.id)) tambah(row.file_path);
  } catch {
    // Sama seperti di atas; dilewati saja.
  }

  for (const p of paths) hapusGambar(p);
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

/**
 * Daftar latar beranda milik seorang pemilik.
 *
 * Berkas tunggal yang dulu disimpan di `users.hero_path` ikut dimasukkan ke
 * daftar supaya latarnya tidak hilang begitu fitur slideshow dipakai.
 */
function heroMedia(owner) {
  if (!owner) return [];

  const baris = db
    .prepare(`SELECT * FROM hero_media WHERE user_id = ? ORDER BY order_no, id`)
    .all(owner.id);

  if (baris.length || !owner.hero_path) return baris;

  const ext = owner.hero_path.split('.').pop()?.toLowerCase() ?? '';
  const video = ['mp4', 'webm', 'mov'].includes(ext);
  return [{
    id: null,
    user_id: owner.id,
    file_path: owner.hero_path,
    mime_type: video ? `video/${ext}` : `image/${ext}`,
    kind: video ? 'video' : 'image',
    order_no: 0,
    created_at: owner.updated_at,
  }];
}

/** Panel admin (akun & tampilan) hanya untuk peran admin/superadmin. */
function panelAdminDiperketat(user) {
  return !!user && (user.role === 'admin' || user.role === 'superadmin');
}

export default async function adminRoutes(app) {
  /* ------------------------------------------------------------------
   * Akun masuk
   * --------------------------------------------------------------- */
  /**
   * Peran yang boleh dipilih untuk sebuah akun.
   *
   * Peran super admin hanya bisa diberikan oleh super admin lain — kalau tidak,
   * admin biasa bisa menaikkan dirinya sendiri lewat form.
   *
   * @param {{role?: string}} pemohon akun yang sedang mengubah data
   * @param {string} diminta peran yang dikirim form
   * @param {string} bawaan peran yang dipakai kalau form tidak mengirim apa pun
   * @returns {string | null} peran yang sah, atau null bila ditolak
   */
  function peranDiizinkan(pemohon, diminta, bawaan) {
    // Peran tak dikenal tidak mengganti apa pun.
    if (!diminta || !ROLES.includes(diminta)) return bawaan;
    if (diminta === 'superadmin' && !isSuperAdmin(pemohon)) return null;
    return diminta;
  }

  app.get('/pengguna', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'pengguna.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    return reply.renderPage('admin/pengguna.ejs', {
      title: 'Akun Masuk',
      users: listUsers(),
      catalog: permissionCatalog(),
      roles: ROLE_PRESETS,
      roleKeys: ROLES,
      owner: classOwner(),
    });
  });

  app.post('/pengguna', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'pengguna.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const b = request.body || {};
    // Email dan username boleh salah satu atau keduanya kosong, tapi minimal
    // salah satu terisi supaya akunnya masih bisa ditemukan saat masuk.
    const nama = (b.name || '').trim();
    const email = (b.email || '').trim().toLowerCase() || null;
    const username = (b.username || '').trim() || null;
    if (!nama) return reply.redirect('/pengguna?gagal=Nama+wajib+diisi');
    if (!email && !username) {
      return reply.redirect('/pengguna?gagal=Isi+email+atau+username');
    }

    if (email && db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email)) {
      return reply.redirect('/pengguna?gagal=Email+sudah+terpakai');
    }
    if (username && db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username)) {
      return reply.redirect('/pengguna?gagal=Username+sudah+terpakai');
    }

    const role = peranDiizinkan(request.currentUser, b.role, 'anggota');
    if (role === null) return reply.redirect('/pengguna?gagal=Hanya+super+admin+yang+boleh+memberi+peran+super+admin');
    // Tidak ada aturan panjang atau karakter untuk password: admin bebas
    // membuatkan apa saja. Kolom yang dibiarkan kosong memakai nilai bawaan.
    const password = b.password === undefined || b.password === null ? '' : String(b.password);
    const hash = await bcrypt.hash(password || 'password', 10);
    const info = db
      .prepare('INSERT INTO users (name, username, email, password, role, mode, permissions, timezone) VALUES (?,?,?,?,?,?,?,?)')
      .run(nama, username, email, hash, role, modeUntukRole(role), serializePermissions(b.permissions), 'Asia/Jakarta');

    return reply.redirect(`/pengguna?tersimpan=${info.lastInsertRowid}`);
  });

  app.post('/pengguna/:id', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'pengguna.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const b = request.body || {};
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(request.params.id);
    if (!target) return reply.redirect('/pengguna');

    const owner = classOwner();
    const role = peranDiizinkan(request.currentUser, b.role, target.role);
    if (role === null) {
      return reply.redirect('/pengguna?gagal=Hanya+super+admin+yang+boleh+mengubah+peran+super+admin');
    }
    // Isian kosong berarti dikosongkan, bukan "biarkan seperti semula", jadi
    // admin bisa melepas email atau username dari sebuah akun.
    const nama = String(b.name ?? target.name).trim() || target.name;
    const email = String(b.email ?? '').trim().toLowerCase() || null;
    const username = String(b.username ?? '').trim() || null;
    if (!email && !username) {
      return reply.redirect('/pengguna?gagal=Sisakan+email+atau+username');
    }
    if (email && db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id <> ?').get(email, target.id)) {
      return reply.redirect('/pengguna?gagal=Email+sudah+terpakai+oleh+akun+lain');
    }
    if (username && db.prepare('SELECT id FROM users WHERE LOWER(username) = ? AND id <> ?').get(username, target.id)) {
      return reply.redirect('/pengguna?gagal=Username+sudah+terpakai+oleh+akun+lain');
    }

    const isActive = b.is_active === '1' ? 1 : 0;
    const superAdmin = isSuperAdmin(request.currentUser);
    // Super admin boleh mengubah peran atau status akun admin utama, karena
    // itulah satu-satunya pintu untuk merombak kepemilikan data kelas. Akun
    // lain (termasuk super admin lain) tetap tidak boleh mengubah dirinya sendiri.
    const bolehUbahOwner = superAdmin || String(target.id) !== String(request.currentUser.id);
    if (target.id === owner?.id && !bolehUbahOwner && (!isActive || role !== 'admin' && role !== 'superadmin')) {
      return reply.redirect('/pengguna?gagal=Akun+admin+utama+tidak+bisa+dikunci+atau+diturunkan+perannya');
    }

    // Menurunkan super admin terakhir akan membuat tidak ada lagi yang bisa
    // menghapus akun — dan karena tidak ada pendaftaran, itu jalan buntu.
    if (isSuperAdmin(target) && role !== 'superadmin') {
      const superLain = db
        .prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'superadmin' AND id <> ?")
        .get(target.id).c;
      if (superLain === 0) {
        return reply.redirect('/pengguna?gagal=Sisakan+minimal+satu+super+admin');
      }
    }

    db.prepare(
      `UPDATE users SET name = ?, username = ?, email = ?, role = ?, mode = ?, permissions = ?, is_active = ?,
                        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nama,
      username,
      email,
      role,
      modeUntukRole(role),
      serializePermissions(b.permissions),
      isActive,
      target.id
    );

    // Password tidak diubah bila kolom dibiarkan kosong. Tidak ada batas panjang
    // atau karakter: admin yang membuatkan, jadi bebas memakai apa saja.
    const passwordBaru = b.password === undefined || b.password === null ? '' : String(b.password);
    if (passwordBaru) {
      const hash = await bcrypt.hash(passwordBaru, 10);
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, target.id);
    }

    return reply.redirect('/pengguna?terimpan=1');
  });

  app.post('/pengguna/:id/hapus', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'pengguna.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    // Menghapus akun menghapus seluruh datanya, jadi tindakan ini khusus untuk
    // super admin. Peran lain tetap dibatasi seperti sebelumnya.
    if (!isSuperAdmin(request.currentUser)) {
      return reply.redirect('/pengguna?gagal=Hanya+super+admin+yang+boleh+menghapus+akun');
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(request.params.id);
    if (!target) return reply.redirect('/pengguna');

    // Akun sendiri tidak pernah boleh dihapus: yang menghapus adalah akun itu
    // juga, jadi tidak ada jalan kembali tanpa masuk lewat terminal.
    if (String(target.id) === String(request.currentUser.id)) {
      return reply.redirect('/pengguna?gagal=Akun+sendiri+tidak+bisa+dihapus');
    }

    // Konfirmasi kedua: mengetik ulang username akun yang akan dihapus. Tanpa
    // ini, satu klik yang salah akan menghapus riwayat kas dan tugas kelas.
    const konfirmasi = String(request.body?.konfirmasi ?? '').trim().toLowerCase();
    const identitasTarget = String(target.username || target.email || '').trim().toLowerCase();
    if (konfirmasi !== identitasTarget || !identitasTarget) {
      return reply.redirect(`/pengguna?gagal=Ketik+${encodeURIComponent(identitasTarget || 'nama akun')}+untuk+mengonfirmasi`);
    }

    hapusBerkasMilik(target);

    db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return reply.redirect('/pengguna?hapus=1');
  });

  /* ------------------------------------------------------------------
   * Tampilan kelas
   * --------------------------------------------------------------- */
  app.get('/tampilan', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    // Jenis berkas untuk latar: gambar diam dan video, boleh banyak sekaligus.
    const heroTypes = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'image/avif': 'avif',
      'video/mp4': 'mp4',
      'video/webm': 'webm',
    };
    const media = heroMedia(owner);
    return reply.renderPage('admin/tampilan.ejs', {
      title: 'Tampilan Kelas',
      owner,
      uploadDir: '/public/uploads',
      maxUploadMb: Math.round(MAX_UPLOAD_BYTES / (1024 * 1024)),
      logoSize: ukuranBerkas(ukuranTersimpan(owner?.logo_path)),
      heroSize: ukuranBerkas(ukuranTersimpan(owner?.hero_path)),
      logoScaleDefault: Math.min(LOGO_SCALE.max, Math.max(LOGO_SCALE.min, Number(owner?.logo_scale ?? LOGO_SCALE.default) || LOGO_SCALE.default)),
      acceptedTypes: Object.keys(IMAGE_TYPES).join(','),
      heroAcceptedTypes: Object.keys(heroTypes).join(','),
      // Daftar latar tersimpan beserta ukuran berkas tiap berkas. `hilang`
      // menandai berkas yang sudah tidak ada di disk: barisnya masih tercatat
      // tapi tidak akan tampil di beranda, jadi pemilik perlu mengunggah ulang.
      heroMedia: media.map((m) => ({
        ...m,
        hilang: !berkasAda(m.file_path),
        ukuran: ukuranBerkas(ukuranTersimpan(m.file_path)),
      })),
      adaHeroLama: !!owner?.hero_path,
      // Nilai slider efek latar, terpisah mode gelap dan terang.
      heroEfekBatas: HERO_EFEK,
      heroEfek: {
        blur: { dark: heroEfek(owner, 'blur', 'dark'), light: heroEfek(owner, 'blur', 'light') },
        fade: { dark: heroEfek(owner, 'fade', 'dark'), light: heroEfek(owner, 'fade', 'light') },
      },
    });
  });

  /**
   * Simpan besar logo di menu. Nilai persen dibatasi supaya logo tidak menutupi
   * nama kelas maupun daftar menu.
   */
  app.post('/tampilan/logo-ukuran', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    const skala = Math.round(Number(request.body?.logo_scale));
    if (owner && Number.isFinite(skala)) {
      const clamped = Math.min(LOGO_SCALE.max, Math.max(LOGO_SCALE.min, skala));
      db.prepare("UPDATE users SET logo_scale = ?, updated_at = datetime('now') WHERE id = ?").run(clamped, owner.id);
    }
    return reply.redirect('/tampilan?tersimpan=1');
  });

  /**
 * Simpan efek latar beranda: blur (piksel) dan redup (persen), untuk mode
 * gelap dan mode terang. Setiap nilai dikunci ke rentang yang wajar supaya
 * slider yang dibuka Developer Tools tidak bisa membuat teks tak terbaca.
 */
  app.post('/tampilan/hero-efek', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    if (owner) {
      const kunci = ['hero_blur_dark', 'hero_fade_dark', 'hero_blur_light', 'hero_fade_light'];
      const nilai = kunci.map((k) => {
        const jenis = k.startsWith('hero_blur') ? 'blur' : 'fade';
        const batas = HERO_EFEK[jenis];
        const n = Math.round(Number(request.body?.[k]));
        if (!Number.isFinite(n)) return batas.default;
        return Math.min(batas.max, Math.max(batas.min, n));
      });
      db.prepare(
        `UPDATE users
            SET hero_blur_dark = ?, hero_fade_dark = ?, hero_blur_light = ?, hero_fade_light = ?,
                updated_at = datetime('now')
          WHERE id = ?`
      ).run(...nilai, owner.id);
    }
    return reply.redirect('/tampilan?tersimpan=1');
  });

  app.post('/tampilan/teks', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    const b = request.body || {};
    if (owner) {
      db.prepare(
        "UPDATE users SET brand_title = ?, brand_tagline = ?, updated_at = datetime('now') WHERE id = ?"
      ).run((b.brand_title || '').trim() || null, (b.brand_tagline || '').trim() || null, owner.id);
    }
    return reply.redirect('/tampilan?tersimpan=1');
  });

  app.post('/tampilan/logo', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    const baru = simpanGambar(request.body?.logo_data);
    if (!owner || !baru) return reply.redirect('/tampilan?gagal=Jenis+berkas+tidak+didukung.+Yang+boleh:+gambar+(png,+jpg,+webp,+gif,+avif,+svg)+dan+font+(woff2,+woff,+ttf,+otf)');

    hapusGambar(owner.logo_path);
    db.prepare("UPDATE users SET logo_path = ?, updated_at = datetime('now') WHERE id = ?").run(baru, owner.id);
    return reply.redirect('/tampilan?tersimpan=1');
  });

  app.post('/tampilan/logo/hapus', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    if (owner) {
      hapusGambar(owner.logo_path);
      db.prepare("UPDATE users SET logo_path = NULL, updated_at = datetime('now') WHERE id = ?").run(owner.id);
    }
    return reply.redirect('/tampilan?hapus=1');
  });

  app.post('/tampilan/hero', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    if (!owner) return reply.redirect('/tampilan');

    /* Hero boleh banyak berkas sekaligus. Browser mengirim tiap berkas
       sebagai field hero_data (tanpa indeks) karena formulir memakai
       `name="hero_data"` pada beberapa input. Semua berkas yang dipilih
       ditambahkan ke slideshow; berkas pertama otomatis jadi latar
       utama (users.hero_path) supaya halaman lama tetap punya latar. */
    const semua = request.body?.hero_data;
    const dataUrl = (Array.isArray(semua) ? semua : [semua]).filter(Boolean);

    const batas = 12;
    let tersimpan = 0;
    let ditolak = 0;
    let penuh = false;

    for (const data of dataUrl) {
      if (tersimpan >= batas) {
        penuh = true;
        break;
      }

      const path = simpanGambar(data);
      if (!path) {
        ditolak += 1;
        continue;
      }

      const mime = /^data:([\w/+.-]+)/i.exec(String(data))?.[1].toLowerCase() ?? '';
      db.prepare(
        'INSERT INTO hero_media (user_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)'
      ).run(owner.id, path, mime || 'image/png', mime.startsWith('video/') ? 'video' : 'image', tersimpan);
      tersimpan += 1;
    }

    /* Latar utama = berkas pertama berurutan yang berkasnya benar-benar ada.
       Baris yang menunjuk berkas hilang dilewati: kalau tidak, foto yang baru
       saja diunggah tidak pernah menjadi latar utama selama baris lama yang
       rusak masih menempati urutan paling depan. */
    const semuaLatar = db
      .prepare('SELECT file_path FROM hero_media WHERE user_id = ? ORDER BY order_no, id')
      .all(owner.id);
    const pertama = semuaLatar.find((m) => berkasAda(m.file_path));
    db.prepare("UPDATE users SET hero_path = ?, updated_at = datetime('now') WHERE id = ?").run(pertama?.file_path ?? null, owner.id);

    if (!tersimpan) {
      const pesan = ditolak
        ? 'Jenis+berkas+tidak+didukung.+Yang+boleh:+gambar+(png,+jpg,+webp,+gif,+avif)+dan+video+(mp4,+webm)'
        : 'Tidak+ada+berkas+yang+dipilih';
      return reply.redirect(`/tampilan?gagal=${pesan}`);
    }
    if (penuh || ditolak) {
      const catatan = [
        penuh ? `Maksimal+${batas}+latar,+sisanya+diabaikan` : '',
        ditolak ? `${ditolak}+berkas+gagal+(jenis+tidak+didukung+atau+kelewat+besar)` : '',
      ].filter(Boolean).join('.+');
      return reply.redirect(`/tampilan?tersimpan=${tersimpan}&gagal=${catatan}`);
    }
    return reply.redirect(`/tampilan?tersimpan=${tersimpan}`);
  });

  /** Hapus satu latar dari slideshow. */
  app.post('/tampilan/hero/:id/hapus', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    if (owner) {
      const item = db.prepare('SELECT * FROM hero_media WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
      if (item) {
        hapusGambar(item.file_path);
        db.prepare('DELETE FROM hero_media WHERE id = ?').run(item.id);
        /* users.hero_path menunjuk latar pertama yang masih ada berkasnya,
           supaya beranda tidak menunjuk berkas yang sudah terhapus. */
        const sisa = db
          .prepare('SELECT file_path FROM hero_media WHERE user_id = ? ORDER BY order_no, id')
          .all(owner.id)
          .find((m) => berkasAda(m.file_path));
        db.prepare("UPDATE users SET hero_path = ?, updated_at = datetime('now') WHERE id = ?").run(sisa?.file_path ?? null, owner.id);
      }
    }
    return reply.redirect('/tampilan?hapus=1');
  });

  /** Kosongkan seluruh slideshow, satu klik. */
  app.post('/tampilan/hero/hapus', async (request, reply) => {
    if (!request.currentUser) return reply.redirect('/login');
    if (!panelAdminDiperketat(request.currentUser) || !can(request.currentUser, 'tampilan.kelola')) return reply.redirect('/kegiatan?gagal=Akses+ditolak');

    const owner = classOwner();
    if (owner) {
      for (const m of heroMedia(owner)) hapusGambar(m.file_path);
      db.prepare('DELETE FROM hero_media WHERE user_id = ?').run(owner.id);
      db.prepare("UPDATE users SET hero_path = NULL, updated_at = datetime('now') WHERE id = ?").run(owner.id);
    }
    return reply.redirect('/tampilan?hapus=1');
  });
}