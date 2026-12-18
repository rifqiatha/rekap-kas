/**
 * Pembantu format yang selalu tersedia di dalam view.
 *
 * `@fastify/view` hanya meneruskan data yang dikirim rute per rute. Supaya tiap
 * view bisa langsung menulis `rupiah(15000)` tanpa mengimpor apa pun, fungsi
 * ini disuntikkan sekali di `reply.renderPage`.
 */

import {
  angka, countdown, daysUntil, dueBadge, heroEfek, heroMedia, kapital, KELAS, LOGO_SCALE, logoPixel, logoScaleLabel, periode,
  ringkas, rupiah, STYLESHEET_URL, tanggal, tanggalSlash, toSqlDate, toTagList, waktu,
} from './helpers.js';

export const viewHelpers = {
  angka,
  countdown,
  daysUntil,
  dueBadge,
  /** Efek latar beranda (blur & redup) per mode tema. */
  heroEfek,
  /** Daftar latar beranda untuk slideshow pada halaman publik. */
  heroMedia,
  /** Huruf awal setiap kata dikapitalkan — untuk teks yang diketik pengguna. */
  kapital,
  /** Nama kelas untuk judul tab browser dan pil header halaman publik. */
  KELAS,
  logoPixel,
  /** URL app.css dengan penanda versi agar cache browser tidak menahan CSS lama. */
  stylesheetUrl: STYLESHEET_URL,
  logoScaleLabel,
  periode,
  ringkas,
  rupiah,
  tanggal,
  tanggalSlash,
  waktu,
  /** Batas slider ukuran logo. */
  logoScale: LOGO_SCALE,
  /** Tanggal hari ini dalam format YYYY-MM-DD untuk nilai default input date. */
  tanggalSql: () => toSqlDate(),
  /** Tag yang sudah berupa array, untuk chips di view. */
  tags: toTagList,
};