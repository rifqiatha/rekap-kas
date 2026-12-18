import fs from 'node:fs';
import path from 'node:path';

/**
 * Membandingkan seluruh kelas yang dipakai view dengan definisi di
 * stylesheet. Tujuannya menemukan utility yang hilang, termasuk kelas
 * tanpa prefiksvariant (mis. `grid-cols-7`).
 */
const viewsDir = path.resolve('views');
const css = fs.readFileSync(path.resolve('../public/css/app.css'), 'utf8');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith('.ejs') ? [full] : [];
  });
}

const dipakai = new Map();
for (const file of walk(viewsDir)) {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(/class="([^"]*)"/g)) {
    // Buang potongan EJS supaya kelas dinamis tidak ikut terhitung.
    const cleaned = match[1].replace(/<%[\s\S]*?%>/g, ' ');
    for (const cls of cleaned.split(/\s+/)) {
      if (!cls || /[<>$(){}]/.test(cls)) continue;
      if (/^(sm|md|lg):/.test(cls)) continue;
      dipakai.set(cls, (dipakai.get(cls) ?? 0) + 1);
    }
  }
}

const hilang = [...dipakai.keys()]
  .filter((cls) => {
    const escaped = cls.replace(/[.:/[\]()%]/g, (ch) => '\\' + ch);
    return !css.includes(`.${escaped}`);
  })
  .sort();
console.log(hilang.length ? 'Kelas yang belum ada di CSS:\n  ' + hilang.join('\n  ') : 'Semua kelas sudah terdefinisi.');
console.log('\ntotal kelas dipakai:', dipakai.size);
process.exit(hilang.length ? 1 : 0);