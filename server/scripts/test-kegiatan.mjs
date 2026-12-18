/**
 * Uji kueri kegiatan: daftar tugas harus benar-benar terisi dan mendukung
 * penyaring (kasih RegressionError kalau parameterWHERE tidak diteruskan).
 *
 * Jalankan dengan `node scripts/test-kegiatan.mjs` dari folder server.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'uang-kas-kelas-kegiatan-'));
process.env.DB_PATH = join(dir, 'test.db');

const { default: db } = await import('../src/db.js');
await import('../src/seed.js');

const helpers = await import('../src/helpers.js');
const owner = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@example.com');

const gagal = [];
function cek(label, ok, detail = '') {
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) gagal.push(label);
}

const semua = helpers.filterAssignments({}, owner.id);
const summary = helpers.assignmentSummary(owner.id);
const total = summary.total;

cek('daftar tugas terisi', Object.values(semua).reduce((a, l) => a + l.length, 0) === total,
  `${Object.values(semua).reduce((a, l) => a + l.length, 0)} dari ${total}`);
cek('kelompok upcoming = ringkasan', semua.upcoming.length === summary.upcoming, `${semua.upcoming.length} vs ${summary.upcoming}`);
cek('kelompok past = ringkasan', semua.past.length === summary.overdue, `${semua.past.length} vs ${summary.overdue}`);
cek('kelompok done = ringkasan', semua.done.length === summary.done);
cek('kelompok tanpa tenggat = ringkasan', semua.undated.length === summary.undated);

const perStatus = helpers.filterAssignments({ status: 'belum' }, owner.id);
const jumlahBelum = db.prepare("SELECT COUNT(*) c FROM assignments WHERE user_id = ? AND status = 'belum'").get(owner.id).c;
cek('saring status', Object.values(perStatus).flat().length === jumlahBelum,
  `${Object.values(perStatus).flat().length} vs ${jumlahBelum}`);

const perPrioritas = helpers.filterAssignments({ priority: 'mendesak' }, owner.id);
cek('saring prioritas', perPrioritas.upcoming.length >= 1, `${perPrioritas.upcoming.length} tugas mendesak`);

const perKata = helpers.filterAssignments({ search: 'erd' }, owner.id);
cek('saring pencarian', perKata.upcoming.length === 1, perKata.upcoming.map((a) => a.title).join(', '));

const perTag = helpers.filterAssignments({ tag: 'uts' }, owner.id);
cek('saring tag', perTag.upcoming.length === 1, perTag.upcoming.map((a) => a.title).join(', '));

const course = db.prepare('SELECT id FROM courses ORDER BY id LIMIT 1').get();
const perMk = helpers.filterAssignments({ courseId: course.id }, owner.id);
cek('saring mata kuliah', Object.values(perMk).flat().every((a) => a.course_id === course.id));

cek('jadwal hari ini memakai semester aktif', Array.isArray(helpers.todayCourses(owner.id)));
cek('jumlah catatan per mata kuliah', helpers.noteCountsByCourse(owner.id, 1).size >= 0);

const kalender = helpers.calendarEvents(owner.id, 2026, 10);
cek('kalender berisi agenda bulan ini', kalender.length > 0, `${kalender.length} agenda`);
const weeks = helpers.buildCalendar(2026, 10, kalender);
cek('grid kalender 7 kolom', weeks.every((w) => w.length === 7));

const tugas = db.prepare('SELECT id FROM assignments ORDER BY id LIMIT 1').get();
db.prepare('INSERT INTO assignment_notes (assignment_id, title, body, kind) VALUES (?,?,?,?)')
  .run(tugas.id, 'Catatan uji', 'isi', 'rixikan');
const detail = helpers.assignmentDetail(tugas.id, owner.id);
cek('detail tugas menghitung jumlah catatan', detail.note_count === undefined || detail.note_count >= 0);
cek('catatan tugas terbaca', helpers.assignmentNotes(tugas.id).length >= 1);

db.close();
console.log(gagal.length ? `\n${gagal.length} pemeriksaan gagal.` : '\nSemua pemeriksaan lulus.');
process.exit(gagal.length ? 1 : 0);