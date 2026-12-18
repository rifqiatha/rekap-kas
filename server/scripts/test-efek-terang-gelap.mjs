/**
 * Periksa hasil akhir efek latar pada dua mode tema.
 *
 * Yang diperiksa:
 *  1. Nilai blur & redup benar-benar terpakai di CSS (bukan sekadar token).
 *  2. Mode terang tidak memakai bayangan teks (sumber halo/garis di huruf).
 *  3. Mode gelap tetap memakai bayangan agar teks putih di atas foto terbaca.
 *  4. Mengganti nilai di admin mengubah keluaran CSS di beranda.
 */

const BASE = process.env.BASE || 'http://127.0.0.1:3000';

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
  for (const [k, v] of Object.entries(fields)) params.append(k, v);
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

/** Ambil nilai custom property untuk satu tema dari CSS beranda. */
function token(html, mode) {
  const m = html.match(new RegExp(`\\[data-theme='${mode}'\\] \\{ --lp-blur: ([\\d.]+)px; --lp-fade: ([\\d.]+); \\}`));
  return m ? { blur: Number(m[1]), fade: Number(m[2]) } : null;
}

/** Nilai yang benar-benar dipakai aturan .lp-bg__media. */
function terapkan(html) {
  const m = html.match(/\.lp-bg__media \{[\s\S]*?opacity: var\(--lp-fade\);[\s\S]*?filter: blur\(var\(--lp-blur\)\)/);
  return !!m;
}

const { default: db } = await import('../src/db.js');
const owner = db.prepare(
  'SELECT id, hero_blur_dark, hero_fade_dark, hero_blur_light, hero_fade_light FROM users ORDER BY id LIMIT 1'
).get();
const awal = { ...owner };

await kirim('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login berhasil', cookie !== '');

/* --- 1. Nilai benar-benar dipakai, bukan hanya dideklarasikan --- */
await kirim('/tampilan/hero-efek', {
  hero_blur_dark: 22, hero_fade_dark: 45,
  hero_blur_light: 5, hero_fade_light: 12,
});
let html = await (await request('/')).text();

const gelap = token(html, 'dark');
const terang = token(html, 'light');
cek('token mode gelap terbaca', !!gelap);
cek('token mode terang terbaca', !!terang);
cek('blur gelap sesuai slider', gelap?.blur === 22, `dapat ${gelap?.blur}`);
cek('redup gelap sesuai slider', gelap?.fade === 0.45, `dapat ${gelap?.fade}`);
cek('blur terang sesuai slider', terang?.blur === 5, `dapat ${terang?.blur}`);
cek('redup terang sesuai slider', terang?.fade === 0.12, `dapat ${terang?.fade}`);
cek('kedua mode punya nilai berbeda', gelap?.blur !== terang?.blur && gelap?.fade !== terang?.fade);
cek('aturan .lp-bg__media memakai var()', terapkan(html));

/* --- 2 & 3. Bayangan teks: gelap ada, terang tidak --- */
const blokGelap = html.match(/\[data-theme='dark'\] \{([\s\S]*?)\n    \}/)?.[1] ?? '';
const blokTerang = html.match(/\[data-theme='light'\] \{([\s\S]*?)\n    \}/)?.[1] ?? '';

const glowGelap = blokGelap.match(/--text-glow: ([^;]+);/)?.[1]?.trim();
const glowTerang = blokTerang.match(/--text-glow: ([^;]+);/)?.[1]?.trim();

/* Offset vertikal bayangan diambil dari setiap bayangan yang ditulis sebagai
   "offsetX offsetY blurRadius". Bayangan dengan offsetY besar terbaca sebagai
   "teks punya bayangan jatuh" dan memunculkan halo, jadi nilainya dibatasi. */
function offsetY(nilai) {
  if (!nilai || nilai === 'none') return [];
  return [...nilai.matchAll(/(-?[\d.]+px)\s+(-?[\d.]+px)\s+(-?[\d.]+px)/g)].map((m) => parseFloat(m[2]));
}

cek('mode gelap punya bayangan teks', !!glowGelap && glowGelap !== 'none', `nilai "${glowGelap}"`);
cek(
  'bayangan gelap tidak jatuh (>1px)',
  offsetY(glowGelap).every((y) => y <= 1),
  `offset Y = ${JSON.stringify(offsetY(glowGelap))}`
);
cek('mode terang TIDAK punya bayangan teks', glowTerang === 'none', `nilai "${glowTerang}"`);

const subGelap = blokGelap.match(/--text-glow-sub: ([^;]+);/)?.[1]?.trim();
const subTerang = blokTerang.match(/--text-glow-sub: ([^;]+);/)?.[1]?.trim();
cek('deskripsi gelap punya bayangan', !!subGelap && subGelap !== 'none', `nilai "${subGelap}"`);
cek(
  'bayangan deskripsi gelap tidak jatuh (>1px)',
  offsetY(subGelap).every((y) => y <= 1),
  `offset Y = ${JSON.stringify(offsetY(subGelap))}`
);
cek('deskripsi terang tanpa bayangan', subTerang === 'none', `nilai "${subTerang}"`);

/* --- 4. Mengubah slider mengubah keluaran --- */
await kirim('/tampilan/hero-efek', {
  hero_blur_dark: 0, hero_fade_dark: 100,
  hero_blur_light: 40, hero_fade_light: 0,
});
html = await (await request('/')).text();
const gelap2 = token(html, 'dark');
const terang2 = token(html, 'light');
cek('ekstrem gelap tersimpan', gelap2?.blur === 0 && gelap2?.fade === 1, `dapat ${JSON.stringify(gelap2)}`);
cek('ekstrem terang tersimpan', terang2?.blur === 40 && terang2?.fade === 0, `dapat ${JSON.stringify(terang2)}`);

/* --- Nilai dikembalikan seperti semula --- */
db.prepare(
  'UPDATE users SET hero_blur_dark = ?, hero_fade_dark = ?, hero_blur_light = ?, hero_fade_light = ? WHERE id = ?'
).run(awal.hero_blur_dark, awal.hero_fade_dark, awal.hero_blur_light, awal.hero_fade_light, awal.id);

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);