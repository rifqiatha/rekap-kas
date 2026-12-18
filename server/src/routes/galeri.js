/**
 * Modul Galeri Kenangan: foto & video dari teman-teman kelas.
 *
 * Upload pakai sistem data URL yang sudah ada (tanpa multipart), jadi
 * tidak ada batas ukuran kecil — batas default 32 MB, bisa diubah via
 * env UPLOAD_MAX_MB. Video didukung: mp4, webm, mov, avi, mkv.
 */

import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { can } from '../permissions.js';
import { classOwner, IMAGE_TYPES, MAX_UPLOAD_BYTES, simpanGambar, ukuranBerkas } from '../helpers.js';

/** Batas unggah dalam MB, untuk ditampilkan di modal tambah kenangan. */
const MAX_UPLOAD_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

const __dirname = dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = join(__dirname, '..', '..', '..', 'public', 'uploads');

export default async function galeriRoutes(app) {
  function boleh(request, reply, key) {
    if (!request.currentUser) return reply.redirect('/login');
    if (!can(request.currentUser, key)) return reply.redirect('/galeri?gagal=Akses+ditolak');
    return true;
  }

  function bolehBaca(request, reply, key) {
    if (!request.currentUser) return true;
    if (!can(request.currentUser, key)) return reply.redirect('/galeri?gagal=Akses+ditolak');
    return true;
  }

  /**
 * Foto-foto milik satu kenangan: sampul (baris `gallery`) dulu, lalu foto
 * tambahan. Urutan ini menentukan urutan panah di penonton galeri.
 *
 * @param {number[]} ids daftar id gallery
 * @returns {Map<number, Array<object>>} peta id kenangan -> daftar foto
 */
function fotoPerKenangan(ids) {
  const peta = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return peta;

  const foto = db
    .prepare(`SELECT id, gallery_id, file_path, mime_type, kind
              FROM gallery_extra
              WHERE gallery_id IN (${ids.map(() => '?').join(',')})
              ORDER BY gallery_id, order_no, id`)
    .all(...ids);

  for (const f of foto) peta.get(f.gallery_id)?.push(f);
  return peta;
}

/* --------------------------------------------------------------------
 * Galeri publik (punya halaman sendiri, terpisah dari panel admin)
 * ----------------------------------------------------------------- */
  app.get('/galeri', async (request, reply) => {
    const owner = classOwner();

    const page = Math.max(1, parseInt(request.query?.halaman, 10) || 1);
    const limit = 24;
    const offset = (page - 1) * limit;

    const items = db
      .prepare(`SELECT g.*, m.name AS uploader_name
                FROM gallery g LEFT JOIN members m ON m.id = g.uploaded_by_member_id
                WHERE g.user_id = ?
                ORDER BY g.created_at DESC LIMIT ? OFFSET ?`)
      .all(owner.id, limit, offset);

    const total = db.prepare('SELECT COUNT(*) AS c FROM gallery WHERE user_id = ?').get(owner.id).c;

    /* Setiap kartu membawa daftar foto lengkapnya: sampul di urutan pertama,
       lalu foto tambahan. Penonton memakai daftar ini untuk panah	next/prev. */
    const tambahan = fotoPerKenangan(items.map((i) => i.id));
    for (const item of items) {
      item.foto = [
        { file_path: item.file_path, mime_type: item.mime_type, kind: item.kind },
        ...(tambahan.get(item.id) ?? []),
      ];
      item.jumlahFoto = item.foto.length;
    }

    reply.header('cache-control', 'no-store, must-revalidate');
    return reply.renderPage('galeri/publik.ejs', {
      title: 'Galeri Kenangan',
      user: request.currentUser,
      owner,
      aktif: '/galeri',
      items,
      page,
      total,
      limit,
      totalPages: Math.ceil(total / limit),
    });
  });

  /* --------------------------------------------------------------------
   * Kelola galeri (hanya yang punya izin, di dalam panel admin)
   * ----------------------------------------------------------------- */
  app.get('/galeri/kelola', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;
    const owner = classOwner();

    const page = Math.max(1, parseInt(request.query?.halaman, 10) || 1);
    const limit = 20;
    const offset = (page - 1) * limit;

    const items = db
      .prepare(`SELECT g.*, m.name AS uploader_name
                FROM gallery g LEFT JOIN members m ON m.id = g.uploaded_by_member_id
                WHERE g.user_id = ?
                ORDER BY g.created_at DESC LIMIT ? OFFSET ?`)
      .all(owner.id, limit, offset);

    const total = db.prepare('SELECT COUNT(*) AS c FROM gallery WHERE user_id = ?').get(owner.id).c;

    // Daftar anggota untuk dropdown "diupload atas nama".
    const membersList = db
      .prepare('SELECT id, name FROM members WHERE user_id = ? ORDER BY name')
      .all(owner.id);

    // Foto tambahan per kenangan, untuk dialog edit.
    const tambahan = fotoPerKenangan(items.map((i) => i.id));
    for (const item of items) item.fotoTambahan = tambahan.get(item.id) ?? [];

    return reply.renderPage('galeri/index.ejs', {
      title: 'Galeri Kenangan',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      items,
      page,
      total,
      limit,
      totalPages: Math.ceil(total / limit),
      maxUploadMb: MAX_UPLOAD_MB,
      membersList,
    });
  });

  /* --------------------------------------------------------------------
   * Upload (hanya yang punya izin galeri.kelola)
   * ----------------------------------------------------------------- */
  app.post('/galeri/upload', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;

    const owner = classOwner();
    const b = request.body || {};
    const title = (b.title || '').trim() || null;
    const description = (b.description || '').trim() || null;
    const memberId = b.member_id ? parseInt(b.member_id, 10) : null;
    /* "Semua berkas" diisi kalau pengguna mencentang kotaknya. Tanpa itu,
       judul & deskripsi hanya menempel pada berkas pertama. */
    const keSemua = b.berkas_semua === '1';

    /* Beberapa berkas sekaligus: formulir mengirim tiap berkas sebagai field
       file_data tersendiri, jadi sisi server bisaresserinya sebagai array. */
    const semua = Array.isArray(b.file_data) ? b.file_data : [b.file_data];
    const files = semua.filter(Boolean);
    if (!files.length) {
      return reply.redirect('/galeri?gagal=Pilih+satu+atau+beberapa+berkas+dulu');
    }

    const sisip = db.prepare(
      `INSERT INTO gallery (user_id, title, description, file_path, mime_type, kind, uploaded_by_member_id)
       VALUES (?,?,?,?,?,?,?)`
    );

    let tersimpan = 0;
    let ditolak = 0;

    for (const [i, dataUrl] of files.entries()) {
      const pathRelatif = simpanGambar(dataUrl);
      if (!pathRelatif) {
        ditolak += 1;
        continue;
      }

      const mimeMatch = /^data:([\w/+.-]+);base64,/.exec(String(dataUrl));
      const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'application/octet-stream';
      const kind = mimeType.startsWith('video/') ? 'video' : 'image';

      sisip.run(
        owner.id,
        keSemua ? title : i === 0 ? title : null,
        keSemua ? description : i === 0 ? description : null,
        pathRelatif,
        mimeType,
        kind,
        memberId
      );
      tersimpan += 1;
    }

    if (!tersimpan) {
      return reply.redirect('/galeri?gagal=Jenis+berkas+tidak+didukung+atau+ukuran+terlalu+besar');
    }
    if (ditolak) {
      return reply.redirect(`/galeri?tersimpan=${tersimpan}&gagal=${ditolak}+dari+${files.length}+berkas+gagal+diunggah+(jenis+tidak+didukung+atau+kelewat+besar)`);
    }
    return reply.redirect(`/galeri?tersimpan=${tersimpan}`);
  });

  /* --------------------------------------------------------------------
   * Edit kenangan yang sudah tersimpan.
   *
   * Berkas boleh tidak ikut dikirim: kalau tidak ada `file_data`, kenangan yang
   * ada tetap dipakai dan hanya judul/deskripsi/pengunggah yang berubah.
   * Kalau ada berkas baru, berkas lama dihapus dari disk setelah yang baru
   * berhasil disimpan — jadi gagal mengunggah tidak meninggalkan kenangan
   * tanpa gambar.
   * ----------------------------------------------------------------- */
  app.post('/galeri/:id', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;

    const owner = classOwner();
    const item = db.prepare('SELECT * FROM gallery WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (!item) return reply.redirect('/galeri/kelola?gagal=Kenangan+tidak+ditemukan');

    const b = request.body || {};
    const memberId = b.member_id ? parseInt(b.member_id, 10) : null;

    let filePath = item.file_path;
    let mimeType = item.mime_type;
    let kind = item.kind;
    let berkasBaru = null;

    // Hanya satu berkas pada formulir edit, jadi tidak perlu digabung array.
    const dataUrl = Array.isArray(b.file_data) ? b.file_data[0] : b.file_data;
    if (dataUrl) {
      const baru = simpanGambar(dataUrl);
      if (!baru) {
        return reply.redirect(`/galeri/kelola?gagal=Jenis+berkas+tidak+didukung+atau+ukuran+terlalu+besar`);
      }
      const mime = /^data:([\w/+.-]+);base64,/.exec(String(dataUrl))?.[1].toLowerCase() ?? '';
      berkasBaru = baru;
      filePath = baru;
      mimeType = mime || 'image/png';
      kind = mime.startsWith('video/') ? 'video' : 'image';
    }

    db.prepare(
      `UPDATE gallery
          SET title = ?, description = ?, file_path = ?, mime_type = ?, kind = ?,
              uploaded_by_member_id = ?, updated_at = datetime('now')
        WHERE id = ?`
    ).run(
      (b.title || '').trim() || null,
      (b.description || '').trim() || null,
      filePath,
      mimeType,
      kind,
      memberId,
      item.id
    );

    // Berkas lama baru dihapus setelah数据库 berhasil diperbarui.
    if (berkasBaru && berkasBaru !== item.file_path) {
      rmSync(join(__dirname, '..', '..', '..', 'public', item.file_path), { force: true });
    }

    return reply.redirect('/galeri/kelola?tersimpan=1');
  });

  /* --------------------------------------------------------------------
   * Foto tambahan: satu kenangan bisa punya banyak foto.
   *
   * Foto sampul (headline) tetap baris di tabel `gallery`. Foto berikutnya
   * disimpan di `gallery_extra` dan ikut ditampilkan di penonton galeri
   * publik ketika kartu diklik.
   * ----------------------------------------------------------------- */
  app.post('/galeri/:id/foto', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;

    const owner = classOwner();
    const item = db.prepare('SELECT id FROM gallery WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (!item) return reply.redirect('/galeri/kelola?gagal=Kenangan+tidak+ditemukan');

    const semua = Array.isArray(request.body?.file_data) ? request.body.file_data : [request.body?.file_data];
    const files = semua.filter(Boolean);
    if (!files.length) return reply.redirect(`/galeri/kelola?gagal=Pilih+satu+atau+beberapa+foto+dulu`);

    // Nomor urut dilanjutkan dari foto tambahan yang sudah ada.
    const sisip = db.prepare(
      'INSERT INTO gallery_extra (gallery_id, file_path, mime_type, kind, order_no) VALUES (?,?,?,?,?)'
    );

    let tersimpan = 0;
    let ditolak = 0;
    let nomor = db.prepare('SELECT COALESCE(MAX(order_no), -1) AS n FROM gallery_extra WHERE gallery_id = ?').get(item.id).n + 1;

    for (const dataUrl of files) {
      const path = simpanGambar(dataUrl);
      if (!path) {
        ditolak += 1;
        continue;
      }
      const mime = /^data:([\w/+.-]+);base64,/.exec(String(dataUrl))?.[1].toLowerCase() ?? '';
      sisip.run(item.id, path, mime || 'image/png', mime.startsWith('video/') ? 'video' : 'image', nomor);
      nomor += 1;
      tersimpan += 1;
    }

    if (!tersimpan) {
      return reply.redirect('/galeri/kelola?gagal=Jenis+berkas+tidak+didukung+atau+ukuran+terlalu+besar');
    }
    if (ditolak) {
      return reply.redirect(`/galeri/kelola?tersimpan=${tersimpan}&gagal=${ditolak}+foto+gagal+diunggah+(jenis+tidak+didukung+atau+kelewat+besar)`);
    }
    return reply.redirect(`/galeri/kelola?tersimpan=${tersimpan}`);
  });

  /** Hapus satu foto tambahan. Foto sampul dihapus lewat /galeri/:id/hapus. */
  app.post('/galeri/:id/foto/:fid/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;

    const owner = classOwner();
    const foto = db
      .prepare(`SELECT e.* FROM gallery_extra e
                JOIN gallery g ON g.id = e.gallery_id
                WHERE e.id = ? AND g.user_id = ?`)
      .get(request.params.fid, owner.id);
    if (foto) {
      rmSync(join(__dirname, '..', '..', '..', 'public', foto.file_path), { force: true });
      db.prepare('DELETE FROM gallery_extra WHERE id = ?').run(foto.id);
    }
    return reply.redirect('/galeri/kelola?hapus=1');
  });

  /* --------------------------------------------------------------------
   * Hapus item galeri
   * ----------------------------------------------------------------- */
  app.post('/galeri/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'galeri.kelola')) return;

    const owner = classOwner();
    const item = db.prepare('SELECT * FROM gallery WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (item) {
      // Foto tambahan ikut dihapus dari disk; barisnya hilang sendiri lewat
      // ON DELETE CASCADE, tapi berkasnya tidak boleh tertinggal di disk.
      for (const extra of db.prepare('SELECT file_path FROM gallery_extra WHERE gallery_id = ?').all(item.id)) {
        rmSync(join(__dirname, '..', '..', '..', 'public', extra.file_path), { force: true });
      }
      rmSync(join(__dirname, '..', '..', '..', 'public', item.file_path), { force: true });
      db.prepare('DELETE FROM gallery WHERE id = ?').run(item.id);
    }
    return reply.redirect('/galeri?hapus=1');
  });

  /* --------------------------------------------------------------------
   * Info berkas untuk ditampilkan di halaman
   * ----------------------------------------------------------------- */
  app.get('/galeri/:id/info', async (request, reply) => {
    const owner = classOwner();
    const item = db.prepare('SELECT g.*, m.name AS uploader_name FROM gallery g LEFT JOIN members m ON m.id = g.uploaded_by_member_id WHERE g.id = ? AND g.user_id = ?').get(request.params.id, owner.id);
    if (!item) return reply.code(404).send({ error: 'Tidak ditemukan' });

    const fullPath = join(__dirname, '..', '..', '..', 'public', item.file_path);
    let size = 0;
    try { size = statSync(fullPath).size; } catch {}

    return reply.send({
      ...item,
      size,
      sizeLabel: ukuranBerkas(size),
      url: `/public/${item.file_path}`,
    });
  });
}