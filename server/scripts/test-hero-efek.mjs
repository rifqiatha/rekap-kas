/**
 * Uji slider efek latar: nilai yang dikirim lewat /tampilan/hero-efek harus
 * muncul sebagai custom property di beranda, dan nilai di luar batas harus
 * dipotong ke rentang yang sah.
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
function cek(nama, syarat) {
  if (syarat) console.log('OK  ', nama);
  else {
    console.log('GAGAL', nama);
    gagal += 1;
  }
}

const { default: db } = await import('../src/db.js');
const owner = db.prepare('SELECT id, hero_blur_dark, hero_fade_dark, hero_blur_light, hero_fade_light FROM users ORDER BY id LIMIT 1').get();
const awal = { ...owner };

await kirim('/login', { email: 'test@example.com', password: 'tes-kelas-2026' });
cek('login berhasil', cookie !== '');

// Nilai normal: gelap dan terang boleh berbeda.
await kirim('/tampilan/hero-efek', {
  hero_blur_dark: 14, hero_fade_dark: 35,
  hero_blur_light: 4, hero_fade_light: 10,
});

let html = await (await request('/')).text();
cek('blur gelap diterapkan', html.includes('[data-theme=\'dark\'] { --lp-blur: 14px; --lp-fade: 0.35; }'));
cek('blur terang diterapkan', html.includes('[data-theme=\'light\'] { --lp-blur: 4px; --lp-fade: 0.1; }'));

let admin = await (await request('/tampilan')).text();
cek('slider gelap menyimpan nilai', /id="blur_dark"[\s\S]{0,300}?value="14"/.test(admin));
cek('label slider ikut berubah', admin.includes('>35%</strong>'));

// Nilai di luar batas harus dipotong, bukan diterima mentah.
await kirim('/tampilan/hero-efek', {
  hero_blur_dark: 999, hero_fade_dark: -50,
  hero_blur_light: 999, hero_fade_light: 999,
});
html = await (await request('/')).text();
cek('blur dipotong ke batas atas', html.includes('--lp-blur: 40px'));
cek('redup gelap dipotong ke batas bawah', html.includes('--lp-fade: 0'));
cek('redup terang dipotong ke batas atas', html.includes('--lp-fade: 1'));

// Nilai tidak valid harus jatuh ke bawaan.
await kirim('/tampilan/hero-efek', { hero_blur_dark: 'abc', hero_fade_dark: '' });
html = await (await request('/')).text();
cek('nilai tidak valid jatuh ke bawaan', html.includes('--lp-blur: 6px'));

// Kembalikan seperti semula.
db.prepare(
  'UPDATE users SET hero_blur_dark = ?, hero_fade_dark = ?, hero_blur_light = ?, hero_fade_light = ? WHERE id = ?'
).run(awal.hero_blur_dark, awal.hero_fade_dark, awal.hero_blur_light, awal.hero_fade_light, awal.id);

console.log(gagal ? `\n${gagal} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal ? 1 : 0);