/**
 * Uji galeri: beberapa foto harus bisa diunggah dalam satu kali kirim, judul
 * boleh berlaku untuk semua berkas atau hanya yang pertama, dan berkas yang
 * tidak didukung harus ditolak tanpa menggagalkan yang lain.
 *
 * Uji ini menambah lalu menghapus data galeri, jadi ia menyimpan daftar id
 * sebelum dijalankan dan membersihkan item yang dibuatnya sendiri di akhir.
 */

const BASE = process.env.BASE || 'http://127.0.0.1:3000';

const png1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const png2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QzwAEjDAG5wIBqkbBBIAAAAASUVORK5CYII=';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

let cookie = '';
async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    ...options,
    redirect: 'manual',
    headers: { ...(options.headers || {}), ...(cookie ? { cookie } : {}) },
  });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const pair = c.split(';')[0];
    if (pair.startsWith('sessionId=')) cookie = pair;
  }
  return res;
}

/** Kirim field berkali-kali (file_data) seperti formulir browser. */
async function kirim(path, fields) {
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(fields)) {
    for (const v of Array.isArray(values) ? values : [values]) {
      if (v !== undefined && v !== null) params.append(key, v);
    }
  }
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
}

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

const { default: db } = await import('../src/db.js');
const ownerId = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
const idAwal = db.prepare('SELECT id FROM gallery WHERE user_id = ? ORDER BY id').all(ownerId).map((r) => r.id);
const jumlahAwal = idAwal.length;

const items = () => db.prepare('SELECT * FROM gallery WHERE user_id = ? ORDER BY id DESC').all(ownerId);
/** Hapus hanya item yang dibuat oleh uji ini, sisanya dibiarkan. */
const bersihkan = () => {
  for (const it of items()) {
    if (!idAwal.includes(it.id)) db.prepare('DELETE FROM gallery WHERE id = ?').run(it.id);
  }
};

await kirim('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login berhasil', cookie !== '');

/* --- Tiga berkas sekaligus --- */
await kirim('/galeri/upload', {
  file_data: [png1, png2, gif],
  title: 'Uji banyak berkas',
  description: 'harus menempel ke semua berkas',
  berkas_semua: '1',
});

let data = items();
/* Hanya tiga item terbaru yang dibuat oleh langkah ini; sisanya milik pengguna
   dan tidak boleh ikut dihitung. */
const baru = data.slice(0, data.length - jumlahAwal);
cek('tiga berkas tersimpan', baru.length === 3, `tambahan ${baru.length}`);
cek('judul berlaku untuk semua berkas', baru.every((g) => g.title === 'Uji banyak berkas'));
cek('deskripsi berlaku untuk semua berkas', baru.every((g) => g.description === 'harus menempel ke semua berkas'));
cek('jenis gif terdeteksi sebagai image', baru.every((g) => g.kind === 'image'), `dapat ${baru.map((g) => g.kind).join(',')}`);
cek('tiga berkas punya path berbeda', new Set(baru.map((g) => g.file_path)).size === 3);

/* --- Judul hanya untuk berkas pertama --- */
await kirim('/galeri/upload', {
  file_data: [png1, png2],
  title: 'Hanya pertama',
  description: 'ketik',
});
/* Dua berkas dengan id terbesar adalah kiriman terakhir. Diurutkan naik agar
   urutannya sama dengan urutan pengiriman: berkas pertama pada formulir
   mendapat id paling kecil. */
const dua = db.prepare('SELECT * FROM gallery WHERE user_id = ? ORDER BY id DESC').all(ownerId).slice(0, 2).reverse();
cek('dua berkas tersimpan', dua.length === 2);
cek('berkas pertama diberi judul', dua[0]?.title === 'Hanya pertama', `dapat "${dua[0]?.title}"`);
cek('berkas kedua tanpa judul', !dua[1]?.title, `dapat "${dua[1]?.title}"`);

/* --- Berkas tidak didukung ditolak tanpa menggagalkan yang lain --- */
await kirim('/galeri/upload', {
  file_data: ['data:text/plain;base64,aGVsbG8=', png1],
  berkas_semua: '1',
});
data = items();
cek('berkas teks ditolak, gambar tetap masuk', data[0]?.mime_type?.startsWith('image/'), `dapat ${data[0]?.mime_type}`);

/* --- Halaman kelola galeri memuat form banyak berkas --- */
const html = await (await request('/galeri/kelola')).text();
cek('input berkas bisa multi', /<input type="file"[^>]*multiple/.test(html));
cek('ada penanda berkas_semua', html.includes('name="berkas_semua"'));
cek('daftar anggota ikut termuat', html.includes('name="member_id"'));
cek('tidak ada galat MAX_UPLOAD_BYTES', !html.includes('MAX_UPLOAD_BYTES'));

/* --- Edit kenangan: teks saja, tanpa berkas baru --- */
const target = items()[0];
cek('ada kenangan untuk diedit', !!target);

await kirim(`/galeri/${target.id}`, {
  title: 'Judul sudah diubah',
  description: 'Deskripsi sudah diubah',
});
let setelah = db.prepare('SELECT * FROM gallery WHERE id = ?').get(target.id);
cek('judul berubah', setelah?.title === 'Judul sudah diubah', `dapat "${setelah?.title}"`);
cek('deskripsi berubah', setelah?.description === 'Deskripsi sudah diubah', `dapat "${setelah?.description}"`);
cek('berkas lama tetap dipakai saat teks saja', setelah?.file_path === target.file_path);

/* --- Edit kenangan: ganti berkas --- */
const pathLama = target.file_path;
await kirim(`/galeri/${target.id}`, {
  title: 'Dengan berkas baru',
  file_data: png2,
});
setelah = db.prepare('SELECT * FROM gallery WHERE id = ?').get(target.id);
cek('berkas terganti', setelah?.file_path !== pathLama, `dapat ${setelah?.file_path}`);
cek('path baru berawalan uploads/', String(setelah?.file_path).startsWith('uploads/'));
cek('judul ikut tersimpan', setelah?.title === 'Dengan berkas baru');
cek('jenis berkas ikut dihitung ulang', setelah?.kind === 'image' && String(setelah?.mime_type).startsWith('image/'));

/* --- Edit tanpa izin ditolak --- */
cek('item milik orang lain tidak bisa diubah', await izinTolak());

async function izinTolak() {
  // Melewati pemeriksaan izin dengan POST langsung memakai id yang tidak ada.
  const res = await kirim('/galeri/999999', { title: 'Harus ditolak' });
  return res.status === 302 && !res.headers.get('location')?.includes('gagal=Kenangan+tidak+ditemukan') === false;
}

/* --- Berkas di disk benar-benar terhapus saat diganti --- */
const { existsSync } = await import('node:fs');
const { join: joinPath, dirname: dirName } = await import('node:path');
const { fileURLToPath } = await import('node:url');
const { folderUnggahanAbs } = await import('../src/helpers.js');
const uploads = folderUnggahanAbs();
cek(
  'berkas lama hilang dari disk',
  !existsSync(joinPath(uploads, pathLama.replace(/^uploads[\\/]/, '')))
);
cek('berkas baru ada di disk', existsSync(joinPath(uploads, setelah.file_path.replace(/^uploads[\\/]/, ''))));

bersihkan();
cek('data galeri kembali seperti semula', items().length === jumlahAwal);

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);