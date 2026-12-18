for (const path of ['/tidak-ada', '/keuangan/abc', '/berita/xyz', '/halaman-hilang']) {
  const res = await fetch('http://127.0.0.1:3000' + path);
  const body = await res.text();
  console.log(`${path.padEnd(16)} status=${res.status} len=${body.length} adaFooter=${/<footer/.test(body)} ada404=${/tidak ditemukan|Halaman tidak ditemukan/i.test(body)}`);
  if (!body.length) console.log('   header:', JSON.stringify([...res.headers].slice(0, 6)));
}