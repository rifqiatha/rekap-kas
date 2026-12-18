/**
 * Model hak akses.
 *
 * Setiap akun punya peran (superadmin, admin, bendahara, anggota) dan daftar
 * izin yang bisa diubah admin per akun. Izin disimpan sebagai JSON di kolom
 * `users.permissions`; bila kosong, peran memakai paket bawaannya.
 *
 * Admin dan super admin selalu boleh semuanya, apa pun isi kolom izin.
 * Bedanya ada di satu hal saja: super admin boleh menghapus akun mana pun
 * (lihat `isSuperAdmin`), sedangkan admin biasa tidak.
 */

import db from './db.js';

/** Katalog izin: inilah yang tampil sebagai kotak centang di halaman Pengguna. */
export const PERMISSIONS = [
  { key: 'kegiatan.lihat', group: 'Kegiatan', label: 'Lihat kegiatan kelas', hint: 'Jadwal, tugas, catatan kelas, agenda, dan kalender' },
  { key: 'jadwal.kelola', group: 'Kegiatan', label: 'Kelola jadwal matakuliah', hint: 'Tambah, ubah, dan hapus mata kuliah serta semester' },
  { key: 'tugas.kelola', group: 'Kegiatan', label: 'Kelola tugas', hint: 'Tambah, ubah, hapus tugas dan catatan tugas' },
  { key: 'catatan.kelola', group: 'Kegiatan', label: 'Kelola catatan kelas', hint: 'Tambah, ubah, dan hapus catatan per mata kuliah' },
  { key: 'agenda.kelola', group: 'Kegiatan', label: 'Kelola agenda', hint: 'Rapat, ujian, acara, dan kegiatan lainnya' },

  { key: 'keuangan.lihat', group: 'Keuangan', label: 'Lihat keuangan kelas', hint: 'Ringkasan kas, arus kas, iuran, rebutan, anggaran, laporan' },
  { key: 'kas.kelola', group: 'Keuangan', label: 'Kelola arus kas', hint: 'Mencatat pemasukan dan pengeluaran serta kategori' },
  { key: 'iuran.kelola', group: 'Keuangan', label: 'Kelola iuran', hint: 'Tagihan iuran, pembayaran, impor CSV, dan catatan kas' },
  { key: 'rebutan.kelola', group: 'Keuangan', label: 'Kelola rebutan', hint: 'Pengeluaran bersama antar anggota' },
  { key: 'anggaran.kelola', group: 'Keuangan', label: 'Kelola anggaran', hint: 'Batas belanja per kategori dan periode' },

  { key: 'pengguna.kelola', group: 'Sistem', label: 'Kelola akun masuk', hint: 'Menambah akun, mengganti peran, dan mengatur hak akses' },
  { key: 'tampilan.kelola', group: 'Sistem', label: 'Kelola tampilan', hint: 'Logo, nama kelas, dan kalimat singkat' },

  { key: 'galeri.lihat', group: 'Galeri', label: 'Lihat galeri kenangan', hint: 'Foto & video teman-teman kelas' },
  { key: 'galeri.kelola', group: 'Galeri', label: 'Kelola galeri kenangan', hint: 'Unggah, hapus foto/video, dan mengelola deskripsi' },
];

/** Semua kunci izin, dipakai untuk validasi. */
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key);

/** Paket bawaan tiap peran. */
export const ROLE_PRESETS = {
  superadmin: {
    label: 'Super Admin',
    description: 'Akses penuh, boleh menghapus akun mana pun beserta seluruh datanya',
    permissions: PERMISSION_KEYS,
  },
  admin: { label: 'Admin', description: 'Akses penuh, termasuk kelola akun dan tampilan', permissions: PERMISSION_KEYS },
  bendahara: {
    label: 'Bendahara',
    description: 'Boleh melihat kegiatan dan mengelola seluruh keuangan',
    permissions: ['kegiatan.lihat', 'keuangan.lihat', 'kas.kelola', 'iuran.kelola', 'rebutan.kelola', 'anggaran.kelola', 'galeri.lihat'],
  },
  anggota: {
    label: 'Anggota',
    description: 'Hanya melihat kegiatan dan rekap keuangan',
    permissions: ['kegiatan.lihat', 'keuangan.lihat', 'galeri.lihat'],
  },
};

export const ROLES = Object.keys(ROLE_PRESETS);

/** Peran yang dikenal; peran lain dianggap "anggota". */
function normalizeRole(role) {
  return ROLE_PRESETS[role] ? role : 'anggota';
}

/**
 * Super admin: satu-satunya peran yang boleh menghapus akun mana pun.
 *
 * Peran ini tidak menambah izin baru — ia sudah mendapat semuanya seperti
 * admin — tetapi hanya dia yang diizinkan menghapus akun lain beserta seluruh
 * datanya. Admin biasa tetap dibatasi seperti sebelumnya.
 *
 * @param {{role?: string} | null} user
 * @returns {boolean}
 */
export function isSuperAdmin(user) {
  return !!user && normalizeRole(user.role) === 'superadmin';
}

/**
 * Izin efektif sebuah akun.
 *
 * @param {{role?: string, permissions?: string}} row baris pengguna
 * @returns {Record<string, boolean>} peta izin
 */
export function permissionsFor(row) {
  const role = normalizeRole(row?.role);
  if (role === 'superadmin' || role === 'admin') {
    return Object.fromEntries(PERMISSION_KEYS.map((key) => [key, true]));
  }

  let tersimpan = [];
  try {
    const parsed = JSON.parse(row?.permissions || '[]');
    if (Array.isArray(parsed)) tersimpan = parsed.filter((key) => PERMISSION_KEYS.includes(key));
  } catch {
    tersimpan = [];
  }

  // Kolom kosong memakai paket bawaan peran.
  const dasar = ROLE_PRESETS[role].permissions;
  return Object.fromEntries(PERMISSION_KEYS.map((key) => [key, tersimpan.includes(key) || dasar.includes(key)]));
}

/** Menyimpan daftar izin sebagai JSON. */
export function serializePermissions(list) {
  const unik = [...new Set((list || []).filter((key) => PERMISSION_KEYS.includes(key)))];
  return JSON.stringify(unik);
}

/**
 * Bentuk singkat untuk view, supaya template tidak memanggil `can` berulang.
 * Nama key dibuat camelCase agar enak dibaca di EJS.
 */
export function permissionFlags(user) {
  const p = permissionsFor(user);
  // Tamu belum masuk: boleh melihat halaman, tidak boleh melakukan apa pun.
  if (!user) {
    return {
      admin: false,
      superadmin: false,
      role: 'tamu',
      kegiatanLihat: true,
      jadwalKelola: false,
      tugasKelola: false,
      catatanKelola: false,
      agendaKelola: false,
      keuanganLihat: true,
      kasKelola: false,
      iuranKelola: false,
      rebutanKelola: false,
      anggaranKelola: false,
      penggunaKelola: false,
      tampilanKelola: false,
      galeriLihat: true,
      galeriKelola: false,
    };
  }

  return {
    admin: normalizeRole(user.role) === 'admin' || normalizeRole(user.role) === 'superadmin',
    superadmin: normalizeRole(user.role) === 'superadmin',
    role: normalizeRole(user.role),
    kegiatanLihat: !!p['kegiatan.lihat'],
    jadwalKelola: !!p['jadwal.kelola'],
    tugasKelola: !!p['tugas.kelola'],
    catatanKelola: !!p['catatan.kelola'],
    agendaKelola: !!p['agenda.kelola'],
    keuanganLihat: !!p['keuangan.lihat'],
    kasKelola: !!p['kas.kelola'],
    iuranKelola: !!p['iuran.kelola'],
    rebutanKelola: !!p['rebutan.kelola'],
    anggaranKelola: !!p['anggaran.kelola'],
    penggunaKelola: !!p['pengguna.kelola'],
    tampilanKelola: !!p['tampilan.kelola'],
    galeriLihat: !!p['galeri.lihat'],
    galeriKelola: !!p['galeri.kelola'],
  };
}

/** Apakah pengguna punya izin tertentu? */
export function can(user, key) {
  if (!user) return false;
  return !!permissionsFor(user)[key];
}

/** Daftar izin per kelompok beserta paket peran, untuk form admin. */
export function permissionCatalog() {
  return {
    groups: ['Kegiatan', 'Keuangan', 'Sistem'].map((name) => ({
      name,
      items: PERMISSIONS.filter((p) => p.group === name),
    })),
    presets: ROLE_PRESETS,
  };
}

/** Daftar pengguna ringkas untuk halaman admin. */
export function listUsers() {
  const rows = db
    .prepare('SELECT id, name, username, email, role, mode, is_active, permissions, last_login_at, created_at FROM users ORDER BY id')
    .all();
  return rows.map((row) => ({ ...row, role: normalizeRole(row.role), izin: permissionsFor(row) }));
}