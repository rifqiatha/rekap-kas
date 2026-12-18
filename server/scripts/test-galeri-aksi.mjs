/**
 * Periksa tombol aksi pada kartu galeri (edit & hapus).
 *
 * Kegagalan sebelumnya: `group-hover:opacity-100` tidak ada di app.css karena
 * stylesheet itu subset tulis tangan, sehingga tombolnya tetap `opacity: 0` dan
 * tidak pernah muncul — jadi tidak ada jalan untuk mengedit.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = process.env.BASE || 'http://127.0.0.1:3000';

let gagal = 0;
function cek(nama, syarat, info = '') {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama, info);
    gagal += 1;
  }
}

/* --- Aturan CSS yang dibutuhkan --- */
const css = readFileSync(join(ROOT, 'public', 'css', 'app.css'), 'utf8');
cek('.opacity-0 ada di app.css', /^\.opacity-0\s*\{[^}]*opacity:\s*0;/m.test(css));
cek('.opacity-100 ada di app.css', /^\.opacity-100\s*\{[^}]*opacity:\s*1;/m.test(css));
cek('.group ada di app.css', /^\.group\s*\{/m.test(css));
cek('group-hover:opacity-100 ada', /\.group-hover\\:opacity-100:hover\s*\{[^}]*opacity:\s*1;/m.test(css));
cek(
  'tombol tetap tampil di perangkat sentuh',
  /@media \(hover: none\)[\s\S]*?\.group-hover\\:opacity-100\s*\{[^}]*opacity:\s*1;/m.test(css)
);

/* Penanda versi stylesheet. */
const { STYLESHEET_URL } = await import('../src/helpers.js');
cek('STYLESHEET_URL memakai penanda versi', /^\/public\/css\/app\.css\?v=\d+(\.\d+)?$/.test(STYLESHEET_URL), `dapat ${STYLESHEET_URL}`);

/* --- Halaman kelola memuat tombol edit yang menunjuk ke dialog --- */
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

const p = new URLSearchParams();
p.append('email', 'test@example.com');
p.append('password', 'tes-kelas-2026');
await request('/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: p });
cek('login berhasil', cookie !== '');

const html = await (await request('/galeri/kelola')).text();

const dialogIds = [...html.matchAll(/id="modal-edit-(\d+)"/g)].map((m) => m[1]);
cek('ada dialog edit untuk setiap kenangan', dialogIds.length > 0, `dapat ${dialogIds.length}`);

for (const id of dialogIds) {
  cek(
    `tombol edit kenangan #${id} ada`,
    html.includes(`data-modal-open="modal-edit-${id}"`)
  );
  cek(`dialog edit #${id} menunjuk ke form yang benar`, html.includes(`action="/galeri/${id}"`));
}

/* Tombol aksi tidak boleh bergantung pada hover: kalau `opacity-0` masih
   menempel pada wadah tombolnya, aksi edit akan tersembunyi untuk pengguna. */
const wadahTombol = html.match(/<div class="absolute top-2 right-2[^"]*"/)?.[0] ?? '';
cek('wadah tombol tidak memakai opacity-0', !wadahTombol.includes('opacity-0'), `dapat "${wadahTombol}"`);
cek('wadah tombol tidak bergantung pada group-hover', !wadahTombol.includes('group-hover'), `dapat "${wadahTombol}"`);

/* Area foto harus bisa diklik untuk membuka form edit. */
const areaFoto = html.match(/<div class="relative bg-slate-100[^"]*"[\s\S]{0,200}?>/)?.[0] ?? '';
cek('area foto bisa diklik', areaFoto.includes('cursor-pointer'), `dapat "${areaFoto.slice(0, 90)}"`);
cek(
  'area foto membuka dialog edit yang sama',
  dialogIds.some((id) => areaFoto.includes(`modal-edit-${id}`))
);

cek('dialog edit punya field judul', /name="title"/.test(html));
cek('dialog edit punya field deskripsi', /name="description"/.test(html));
cek('dialog edit punya pemilih berkas', /data-edit-file/.test(html));
cek('dialog edit punya pemilih anggota', /name="member_id"/.test(html));
cek('dialog edit menampilkan berkas saat ini', /class="card-title">Edit kenangan</.test(html));

/* Penanda versi pada URL stylesheet: tanpa itu browser menahan CSS lama. */
cek('URL stylesheet memakai penanda versi', /href="\/public\/css\/app\.css\?v=\d+/.test(html));

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);