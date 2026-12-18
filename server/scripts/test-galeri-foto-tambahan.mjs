/**
 * Uji foto tambahan: satu kenangan bisa punya banyak foto; foto pertama tetap
 * foto sampul, sisanya hanya muncul saat kartu diklik di galeri publik.
 */

const BASE = process.env.BASE || 'http://127.0.0.1:3000';

const png1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const png2 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNk+M9QzwAEjDAG5wIBqkbBBIAAAAASUVORK5CYII=';
const png3 =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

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
const { existsSync } = await import('node:fs');
const { join: joinPath, dirname: dirName } = await import('node:path');
const { fileURLToPath } = await import('node:url');
const { folderUnggahanAbs } = await import('../src/helpers.js');
const UPLOADS = folderUnggahanAbs();

const ownerId = db.prepare('SELECT id FROM users ORDER BY id LIMIT 1').get().id;
const item = db.prepare('SELECT * FROM gallery WHERE user_id = ? ORDER BY id LIMIT 1').get(ownerId);
cek('ada kenangan untuk diuji', !!item);
if (!item) process.exit(1);

const pathAwal = item.file_path;
const adaTambahanAwal = db.prepare('SELECT id FROM gallery_extra WHERE gallery_id = ?').all(item.id).length;
const bersihkan = () => {
  for (const f of db.prepare('SELECT id FROM gallery_extra WHERE gallery_id = ?').all(item.id)) {
    db.prepare('DELETE FROM gallery_extra WHERE id = ?').run(f.id);
  }
  db.prepare("UPDATE gallery SET file_path = ?, mime_type = ?, kind = ? WHERE id = ?")
    .run(pathAwal, item.mime_type, item.kind, item.id);
};

await kirim('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login berhasil', cookie !== '');

/* --- Tambah tiga foto tambahan sekaligus --- */
await kirim(`/galeri/${item.id}/foto`, { file_data: [png1, png2, png3] });

const tambahan = db.prepare('SELECT * FROM gallery_extra WHERE gallery_id = ? ORDER BY order_no, id').all(item.id);
cek('tiga foto tambahan tersimpan', tambahan.length - adaTambahanAwal === 3, `tambahan ${tambahan.length - adaTambahanAwal}`);
cek('semua foto tambahan punya path berbeda', new Set(tambahan.map((f) => f.file_path)).size === tambahan.length);
cek('foto tambahan ada di disk', tambahan.every((f) => existsSync(joinPath(UPLOADS, f.file_path.replace(/^uploads[\\/]/, '')))));
cek('foto tambahan ikut menyimpan mime & jenis', tambahan.every((f) => f.mime_type && ['image', 'video'].includes(f.kind)));

/* --- Foto sampul TIDAK berubah --- */
const setelah = db.prepare('SELECT * FROM gallery WHERE id = ?').get(item.id);
cek('foto sampul tetap sama', setelah.file_path === pathAwal, `dapat ${setelah.file_path}`);

/* --- Galeri publik mengirim semua foto ke penonton --- */
const publik = await (await request('/galeri')).text();
cek('kartu menyertakan daftar foto', /data-foto="\[/.test(publik));
cek('daftar foto berisi sampul + tambahan', publik.includes(encodeURIComponent(item.file_path).replace(/%2F/g, '/')));
cek('penonton punya penghitung posisi', publik.includes('data-lp-viewer-pos'));
cek('kartu menampilkan jumlah foto', publik.includes('lp-shot__count'));

/* --- Panel kelola menampilkan form foto tambahan --- */
const kelola = await (await request('/galeri/kelola')).text();
cek('ada form tambah foto tambahan', kelola.includes('data-foto-tambahan-file'));
cek('form tambahan menerima banyak berkas', /<input type="file"[^>]*multiple[^>]*data-foto-tambahan-file/.test(kelola));
cek('foto tambahan yang ada ditampilkan', kelola.includes('hapus-foto-'));
/* <form> di dalam <form> tidak valid: browser membuang form anak, jadi tombolnya
   jadi tidak bekerja. Dicek dengan menelusuri urutan tag sungguhan, bukan
   hanya dengan pola teks. */
function formBersarang(html) {
  const tag = /<(\/?)form\b[^>]*>/g;
  let dalam = 0;
  let salah = false;
  let m;
  while ((m = tag.exec(html))) {
    if (m[1] === '/') {
      dalam -= 1;
      if (dalam < 0) return true;
    } else if (!m[0].endsWith('/>')) {
      dalam += 1;
      if (dalam > 1) return true;
    }
  }
  return dalam !== 0;
}
cek('tidak ada <form> di dalam <form>', !formBersarang(kelola));

/* --- Hapus satu foto tambahan --- */
const target = tambahan[tambahan.length - 1];
await kirim(`/galeri/${item.id}/foto/${target.id}/hapus`, {});
const sisa = db.prepare('SELECT id FROM gallery_extra WHERE gallery_id = ?').all(item.id);
cek('satu foto tambahan terhapus', sisa.length === tambahan.length - 1, `sisa ${sisa.length}`);
cek('berkasnya hilang dari disk', !existsSync(joinPath(UPLOADS, target.file_path.replace(/^uploads[\\/]/, ''))));

/* --- Hapus kenangan: foto tambahan ikut hilang dari disk --- */
const criarUji = await kirim('/galeri/upload', { file_data: png1, title: 'Uji hapus-berkasan' });
const uji = db.prepare("SELECT * FROM gallery WHERE title = 'Uji hapus-berkasan' ORDER BY id DESC LIMIT 1").get();
await kirim(`/galeri/${uji.id}/foto`, { file_data: [png2] });
const ujiExtra = db.prepare('SELECT file_path FROM gallery_extra WHERE gallery_id = ?').all(uji.id);
await kirim(`/galeri/${uji.id}/hapus`, {});
cek('baris foto tambahan ikut terhapus', db.prepare('SELECT id FROM gallery_extra WHERE gallery_id = ?').all(uji.id).length === 0);
cek(
  'berkas foto tambahan ikut terhapus dari disk',
  ujiExtra.every((f) => !existsSync(joinPath(UPLOADS, f.file_path.replace(/^uploads[\\/]/, ''))))
);

bersihkan();
cek('foto sampul dikembalikan', db.prepare('SELECT file_path FROM gallery WHERE id = ?').get(item.id).file_path === pathAwal);
cek('jumlah foto tambahan kembali seperti semula', db.prepare('SELECT id FROM gallery_extra WHERE gallery_id = ?').all(item.id).length === adaTambahanAwal);

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);