/**
 * Modul Kegiatan Kelas: jadwal matakuliah, tugas, catatan tugas, catatan
 * kelas, agenda, dan kalender bulanan.
 *
 * Semua rute di sini memakai satu pemilik kelas (helper `classOwner`), bukan
 * akun yang sedang masuk, supaya data kegiatan tetap sama dilihat siapa pun.
 * Rute yang menulis data tetap memerlukan sesi admin.
 */

import db from '../db.js';
import { can } from '../permissions.js';
import {
  DAYS, DAYS_SHORT, WEEK_ORDER,
  ASSIGNMENT_STATUS, ASSIGNMENT_PRIORITY, ASSIGNMENT_NOTE_KINDS, NOTE_KINDS, EVENT_KINDS,
  MONTHS, MONTHS_SHORT,
  activeSemester, assignmentDetail, assignmentNotes, assignmentSummary,
  buildCalendar, calendarEvents, classOwner, courseLabel,
  coursesForSemester, filterAssignments, monthOptions, noteCountsByCourse,
  notesForCourse, overdueAssignments, pendingAssignments, recentNotes,
  semesterLabel, semestersWithCounts, toSqlDate, toTagList, todayCourses,
} from '../helpers.js';

export default async function kegiatanRoutes(app) {
  /**
   * Menolak permintaan yang belum masuk atau tidak punya izin.
   * Dipakai untuk semua rute yang menulis data.
   */
  function boleh(request, reply, key) {
    if (!request.currentUser) {
      reply.redirect('/login');
      return false;
    }
    if (!can(request.currentUser, key)) {
      reply.redirect('/kegiatan?gagal=Akses+ditolak');
      return false;
    }
    return true;
  }

  /**
   * Rute baca lama (tidak dipakai lagi): sekarang semua rute wajib masuk.
   */
  function bolehBaca(request, reply, key) {
    if (!request.currentUser) return true;
    if (!can(request.currentUser, key)) {
      reply.redirect('/kegiatan?gagal=Akses+ditolak');
      return false;
    }
    return true;
  }


  /* --------------------------------------------------------------------
   * Ringkasan kegiatan (halaman /kegiatan)
   * ----------------------------------------------------------------- */
  app.get('/kegiatan', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;

    const semester = activeSemester(owner.id);
    const assignments = assignmentSummary(owner.id);
    const today = todayCourses(owner.id);
    const soon = pendingAssignments(owner.id, 6);
    const late = overdueAssignments(owner.id, 6);
    const notes = recentNotes(owner.id, 5);
    const events = db
      .prepare(`SELECT * FROM class_events WHERE user_id = ? AND starts_on >= date('now')
                ORDER BY starts_on LIMIT 5`)
      .all(owner.id);
    const counts = noteCountsByCourse(owner.id, semester?.id);

    return reply.renderPage('kegiatan/index.ejs', {
      title: 'Kegiatan Kelas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      semester,
      semesterName: semesterLabel(semester),
      assignments,
      today,
      soon,
      late,
      notes,
      events,
      courses: coursesForSemester(owner.id, semester?.id),
      noteCounts: counts,
      days: DAYS,
    });
  });

  /* --------------------------------------------------------------------
   * Jadwal matakuliah
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/jadwal', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const isAdmin = !!request.currentUser && request.currentUser.mode !== 'anggota';
    const semesters = semestersWithCounts(owner.id);
    const selected = semesters.find((s) => String(s.id) === String(request.query?.semester)) || activeSemester(owner.id);
    const courses = coursesForSemester(owner.id, selected?.id);
    const counts = noteCountsByCourse(owner.id, selected?.id);

    return reply.renderPage('kegiatan/jadwal.ejs', {
      title: 'Jadwal Matakuliah',
      user: request.currentUser,
      isAdmin,
      owner,
      semesters,
      selected,
      semesterName: semesterLabel(selected),
      courses,
      noteCounts: counts,
      days: DAYS,
      weekOrder: WEEK_ORDER,
    });
  });

  app.post('/kegiatan/semester', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const number = parseInt(b.number, 10) || 1;
    db.prepare(
      `INSERT INTO semesters (user_id, number, title, academic_year, starts_on, ends_on, is_active)
       VALUES (?,?,?,?,?,?,0)
       ON CONFLICT (user_id, number) DO UPDATE SET
         title = COALESCE(excluded.title, semesters.title),
         academic_year = COALESCE(excluded.academic_year, semesters.academic_year),
         starts_on = COALESCE(excluded.starts_on, semesters.starts_on),
         ends_on = COALESCE(excluded.ends_on, semesters.ends_on)`
    ).run(
      owner.id,
      number,
      (b.title || '').trim() || null,
      (b.academic_year || '').trim() || null,
      (b.starts_on || '').trim() || null,
      (b.ends_on || '').trim() || null
    );

    const sem = db.prepare('SELECT * FROM semesters WHERE user_id = ? AND number = ?').get(owner.id, number);
    if (b.is_active === 'on' || b.is_active === '1') {
      db.prepare('UPDATE semesters SET is_active = 0 WHERE user_id = ?').run(owner.id);
      db.prepare('UPDATE semesters SET is_active = 1 WHERE id = ?').run(sem.id);
    }
    return reply.redirect(`/kegiatan/jadwal?semester=${sem.id}`);
  });

  app.post('/kegiatan/semester/:id/aktifkan', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    const sem = db.prepare('SELECT * FROM semesters WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (sem) {
      db.prepare('UPDATE semesters SET is_active = 0, is_archived = 0 WHERE user_id = ?').run(owner.id);
      db.prepare('UPDATE semesters SET is_active = 1 WHERE id = ?').run(sem.id);
    }
    return reply.redirect(`/kegiatan/jadwal?semester=${request.params.id}`);
  });

  app.post('/kegiatan/semester/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM semesters WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect('/kegiatan/jadwal');
  });

  app.post('/kegiatan/jadwal', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const semester = activeSemester(owner.id);
    if (!semester) return reply.redirect('/kegiatan/jadwal');
    const subject = (b.subject || '').trim();
    if (!subject) return reply.redirect(`/kegiatan/jadwal?semester=${semester.id}`);

    const info = db
      .prepare(`INSERT INTO courses (user_id, semester_id, day_of_week, starts_at, ends_at,
                                    subject, code, lecturer, room, sks, kind, color, note)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        owner.id,
        parseInt(b.semester_id, 10) || semester.id,
        parseInt(b.day_of_week, 10) || 1,
        normalizeTime(b.starts_at),
        normalizeTime(b.ends_at),
        subject,
        (b.code || '').trim() || null,
        (b.lecturer || '').trim() || null,
        (b.room || '').trim() || null,
        parseInt(b.sks, 10) || 0,
        (b.kind || 'teori').trim(),
        (b.color || '').trim() || null,
        (b.note || '').trim() || null
      );
    return reply.redirect(`/kegiatan/jadwal?semester=${semester.id}&tersimpan=${info.lastInsertRowid}`);
  });

  app.post('/kegiatan/jadwal/:id', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    db.prepare(
      `UPDATE courses SET day_of_week = ?, starts_at = ?, ends_at = ?, subject = ?, code = ?,
                          lecturer = ?, room = ?, sks = ?, kind = ?, color = ?, note = ?,
                          updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(
      parseInt(b.day_of_week, 10) || 1,
      normalizeTime(b.starts_at),
      normalizeTime(b.ends_at),
      (b.subject || '').trim(),
      (b.code || '').trim() || null,
      (b.lecturer || '').trim() || null,
      (b.room || '').trim() || null,
      parseInt(b.sks, 10) || 0,
      (b.kind || 'teori').trim(),
      (b.color || '').trim() || null,
      (b.note || '').trim() || null,
      request.params.id,
      owner.id
    );
    const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(request.params.id);
    return reply.redirect(course ? `/kegiatan/jadwal?semester=${course.semester_id}` : '/kegiatan/jadwal');
  });

  app.post('/kegiatan/jadwal/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM courses WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect('/kegiatan/jadwal');
  });

  /* --------------------------------------------------------------------
   * Detail mata kuliah: tugas, catatan kelas, dan rangkuman
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/matakuliah/:id', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const course = db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (!course) return reply.code(404).view('kegiatan/404.ejs', { title: 'Tidak ditemukan', user: request.currentUser });

    const isAdmin = !!request.currentUser && request.currentUser.mode !== 'anggota';
    const grouped = filterAssignments({ courseId: course.id }, owner.id);

    return reply.renderPage('kegiatan/matakuliah.ejs', {
      title: course.subject,
      user: request.currentUser,
      isAdmin,
      owner,
      course,
      semester: db.prepare('SELECT * FROM semesters WHERE id = ?').get(course.semester_id),
      days: DAYS,
      upcoming: grouped.upcoming,
      past: grouped.past,
      undated: grouped.undated,
      done: grouped.done,
      notes: notesForCourse(course.id),
      events: db
        .prepare('SELECT * FROM class_events WHERE course_id = ? ORDER BY starts_on DESC LIMIT 10')
        .all(course.id),
      members: db.prepare('SELECT id, name FROM members WHERE user_id = ? ORDER BY name').all(owner.id),
      // Kelompok kelas bersifat privat: tamu tanpa sesi tidak boleh melihatnya.
      groups: request.currentUser
        ? db
            .prepare('SELECT * FROM course_groups WHERE course_id = ? AND user_id = ? ORDER BY group_number, id')
            .all(course.id, owner.id)
            .map((g) => ({
              ...g,
              member_ids: (g.member_ids || '').split(',').filter(Boolean),
              leader_name: g.leader_id
                ? db.prepare('SELECT name FROM members WHERE id = ? AND user_id = ?').get(g.leader_id, owner.id)?.name
                : null,
            }))
        : [],
      statusMap: ASSIGNMENT_STATUS,
      noteKinds: NOTE_KINDS,
      eventKinds: EVENT_KINDS,
      courseLabel: courseLabel(course),
    });
  });

  app.post('/kegiatan/matakuliah/:id/kelompok', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const course = db.prepare('SELECT id FROM courses WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (!course) return reply.redirect('/kegiatan/jadwal');

    const b = request.body || {};
    const groupNumber = Math.max(1, parseInt(b.group_number, 10) || 1);
    const memberIds = Array.isArray(b.member_ids)
      ? b.member_ids
      : Array.isArray(b.member_id)
        ? b.member_id
        : b.member_ids
          ? [b.member_ids]
          : b.member_id
            ? [b.member_id]
            : [];
    const leaderSource = b.leader_id ?? b.ketua_id ?? b.leader ?? b.ketua ?? b.pemimpin_id ?? b.group_leader_id;
    const leaderId = leaderSource ? parseInt(leaderSource, 10) : null;
    db.prepare(
      `INSERT INTO course_groups (user_id, course_id, group_number, title, note, member_ids, leader_id)
       VALUES (?,?,?,?,?,?,?)`
    ).run(
      owner.id,
      course.id,
      groupNumber,
      (b.title || '').trim() || null,
      (b.note || '').trim() || null,
      memberIds.filter(Boolean).join(','),
      Number.isFinite(leaderId) ? leaderId : null
    );
    return reply.redirect(`/kegiatan/matakuliah/${course.id}#kelompok`);
  });

  app.post('/kegiatan/matakuliah/:id/kelompok/:gid/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM course_groups WHERE id = ? AND user_id = ?').run(request.params.gid, owner.id);
    return reply.redirect(`/kegiatan/matakuliah/${request.params.id}#kelompok`);
  });

  /* --------------------------------------------------------------------
   * Kelompok kelas: daftar kelompok dan pengelolaannya (terpisah dari
   * detail satu mata kuliah, tetapi tiap kelompok tetap diikat ke satu MK).
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/kelompok', async (request, reply) => {
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const owner = classOwner();
    const semester = activeSemester(owner.id);
    const courses = coursesForSemester(owner.id, semester?.id);
    const members = db.prepare('SELECT id, name FROM members WHERE user_id = ? ORDER BY name').all(owner.id);

    const q = request.query || {};
    const dipilih = q.matakuliah ? parseInt(q.matakuliah, 10) : null;
    let groupsQuery = 'SELECT g.*, c.subject AS course_subject FROM course_groups g LEFT JOIN courses c ON c.id = g.course_id WHERE g.user_id = ?';
    const params = [owner.id];
    if (dipilih) {
      groupsQuery += ' AND g.course_id = ?';
      params.push(dipilih);
    }
    groupsQuery += ' ORDER BY g.group_number, g.id';
    const groups = db.prepare(groupsQuery).all(...params).map((g) => ({
      ...g,
      member_ids: (g.member_ids || '').split(',').filter(Boolean),
      member_names: (g.member_ids || '').split(',').filter(Boolean)
        .map((id) => members.find((m) => String(m.id) === id)?.name)
        .filter(Boolean),
      leader_name: g.leader_id ? members.find((m) => String(m.id) === String(g.leader_id))?.name : null,
    }));

    return reply.renderPage('kegiatan/kelompok.ejs', {
      title: 'Kelompok',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      semester,
      courses,
      members,
      groups,
      selectedCourse: dipilih,
      statusMap: ASSIGNMENT_STATUS,
      days: DAYS,
    });
  });

  app.post('/kegiatan/kelompok', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};

    // Mendukung pilihan satu atau beberapa mata kuliah (nama field lama maupun
    // bentuk jamak) supaya kelompok yang sama bisa diikat ke banyak MK.
    const courseSource = b.course_ids ?? b.course_id ?? b.course ?? b.matakuliah;
    const courseValues = Array.isArray(courseSource)
      ? courseSource
      : courseSource
        ? String(courseSource).split(',')
        : [];
    const courseIds = [...new Set(courseValues.map((v) => parseInt(v, 10)).filter((v) => Number.isFinite(v)))];
    const courses = courseIds
      .map((id) => db.prepare('SELECT id FROM courses WHERE id = ? AND user_id = ?').get(id, owner.id))
      .filter(Boolean);
    if (!courses.length) return reply.redirect('/kegiatan/kelompok?gagal=Mata+kuliah+tidak+ditemukan');

    const groupNumber = Math.max(1, parseInt(b.group_number, 10) || 1);
    const memberSource = b.member_ids ?? b.member_id ?? b.members;
    const memberIds = Array.isArray(memberSource)
      ? memberSource
      : memberSource
        ? [memberSource]
        : [];
    const leaderSource =
      b.leader_id ?? b.ketua_id ?? b.leader ?? b.ketua ?? b.pemimpin_id ?? b.group_leader_id ?? b.leader_member_id;
    const leaderId = leaderSource ? parseInt(leaderSource, 10) : null;

    const insert = db.prepare(
      `INSERT INTO course_groups (user_id, course_id, group_number, title, note, member_ids, leader_id)
       VALUES (?,?,?,?,?,?,?)`
    );
    for (const course of courses) {
      insert.run(
        owner.id,
        course.id,
        groupNumber,
        (b.title || '').trim() || null,
        (b.note || '').trim() || null,
        memberIds.filter(Boolean).join(','),
        Number.isFinite(leaderId) ? leaderId : null
      );
    }
    return reply.redirect(`/kegiatan/kelompok?matakuliah=${courses[0].id}`);
  });

  app.post('/kegiatan/kelompok/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const row = db.prepare('SELECT course_id FROM course_groups WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    db.prepare('DELETE FROM course_groups WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    const back = row?.course_id ? `?matakuliah=${row.course_id}` : '';
    return reply.redirect('/kegiatan/kelompok' + back);
  });

  /* --------------------------------------------------------------------
   * Detail satu tugas, termasuk catatan tugas (rixikan)
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/tugas/:id', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const assignment = assignmentDetail(request.params.id, owner.id);
    if (!assignment) return reply.code(404).view('kegiatan/404.ejs', { title: 'Tugas tidak ditemukan', user: request.currentUser });

    const semester = activeSemester(owner.id);
    return reply.renderPage('kegiatan/tugas_show.ejs', {
      title: assignment.title,
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      assignment,
      notes: assignmentNotes(assignment.id),
      courses: coursesForSemester(owner.id, semester?.id),
      statusMap: ASSIGNMENT_STATUS,
      priorityMap: ASSIGNMENT_PRIORITY,
      noteKinds: ASSIGNMENT_NOTE_KINDS,
      days: DAYS,
    });
  });

  /* --------------------------------------------------------------------
   * Tugas
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/tugas', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const q = request.query || {};
    const semester = activeSemester(owner.id);
    const grouped = filterAssignments(
      {
        courseId: q.matkuliah ? parseInt(q.matkuliah, 10) : null,
        status: q.status || null,
        priority: q.prioritas || null,
        search: q.cari || null,
        tag: q.tag || null,
      },
      owner.id
    );

    return reply.renderPage('kegiatan/tugas.ejs', {
      title: 'Tugas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      semester,
      courses: coursesForSemester(owner.id, semester?.id),
      filters: { courseId: q.matkuliah || '', status: q.status || '', priority: q.prioritas || '', search: q.cari || '', tag: q.tag || '' },
      upcoming: grouped.upcoming,
      past: grouped.past,
      undated: grouped.undated,
      done: grouped.done,
      summary: assignmentSummary(owner.id),
      statusMap: ASSIGNMENT_STATUS,
      priorityMap: ASSIGNMENT_PRIORITY,
      days: DAYS,
    });
  });

  /* --------------------------------------------------------------------
   * Status tugas: aksi cepat dari daftar maupun dari halaman detail
   * ----------------------------------------------------------------- */
  app.post('/kegiatan/tugas/:id/status', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const status = (request.body?.status || '').trim();
    const back = (request.body?.back || '').trim();
    if (ASSIGNMENT_STATUS[status]) {
      db.prepare(
        `UPDATE assignments SET status = ?,
                submitted_at = CASE WHEN ? IN ('dikumpulkan','selesai') AND submitted_at IS NULL
                                    THEN date('now') ELSE submitted_at END,
                updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      ).run(status, status, request.params.id, owner.id);
    }
    // `back` hanya boleh menunjuk ke halaman dalam aplikasi.
    const target = back.startsWith('/kegiatan') ? back : `/kegiatan/tugas/${request.params.id}`;
    return reply.redirect(target);
  });

  app.post('/kegiatan/tugas', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const title = (b.title || '').trim();
    if (!title) return reply.redirect('/kegiatan/tugas');

    const course = b.course_id
      ? db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(parseInt(b.course_id, 10), owner.id)
      : null;

    const info = db
      .prepare(`INSERT INTO assignments (user_id, course_id, subject, title, due_at, due_time,
                                        description, status, priority, weight, assigned_by,
                                        link_url, reminder_days, tags)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        owner.id,
        course?.id ?? null,
        (b.subject || course?.subject || 'Umum').trim(),
        title,
        (b.due_at || '').trim() || null,
        (b.due_time || '').trim() || null,
        (b.description || '').trim() || null,
        (b.status || 'belum').trim(),
        (b.priority || 'normal').trim(),
        parseInt(b.weight, 10) || 0,
        (b.assigned_by || course?.lecturer || '').trim() || null,
        (b.link_url || '').trim() || null,
        parseInt(b.reminder_days, 10) || 0,
        toTagList(b.tags).join(', ') || null
      );
    return reply.redirect(`/kegiatan/tugas/${info.lastInsertRowid}`);
  });

  /* --------------------------------------------------------------------
   * Catatan tugas (rixikan per tugas)
   * ----------------------------------------------------------------- */
  app.post('/kegiatan/tugas/:id/catatan', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const assignment = db
      .prepare('SELECT id FROM assignments WHERE id = ? AND user_id = ?')
      .get(request.params.id, owner.id);
    if (!assignment) return reply.redirect('/kegiatan/tugas');

    const b = request.body || {};
    db.prepare('INSERT INTO assignment_notes (assignment_id, title, body, kind, is_pinned) VALUES (?,?,?,?,?)').run(
      assignment.id,
      (b.title || '').trim() || 'Catatan',
      (b.body || '').trim() || null,
      (b.kind || 'rixikan').trim(),
      b.is_pinned === 'on' ? 1 : 0
    );
    return reply.redirect(`/kegiatan/tugas/${assignment.id}`);
  });

  app.post('/kegiatan/catatan-tugas/:id', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const b = request.body || {};
    db.prepare(
      `UPDATE assignment_notes SET title = ?, body = ?, kind = ?, is_pinned = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      (b.title || '').trim() || 'Catatan',
      (b.body || '').trim() || null,
      (b.kind || 'rixikan').trim(),
      b.is_pinned === 'on' ? 1 : 0,
      request.params.id
    );
    return reply.redirect(`/kegiatan/tugas/${request.params.assignment}`);
  });

  app.post('/kegiatan/catatan-tugas/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    db.prepare('DELETE FROM assignment_notes WHERE id = ?').run(request.params.id);
    return reply.redirect(`/kegiatan/tugas/${request.params.assignment}`);
  });

  app.post('/kegiatan/tugas/:id', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const course = b.course_id
      ? db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(parseInt(b.course_id, 10), owner.id)
      : null;

    db.prepare(
      `UPDATE assignments SET course_id = ?, subject = ?, title = ?, due_at = ?, due_time = ?,
                              description = ?, status = ?, priority = ?, weight = ?, assigned_by = ?,
                              link_url = ?, reminder_days = ?, tags = ?, score = ?, score_max = ?,
                              submitted_at = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(
      course?.id ?? null,
      (b.subject || course?.subject || 'Umum').trim(),
      (b.title || '').trim(),
      (b.due_at || '').trim() || null,
      (b.due_time || '').trim() || null,
      (b.description || '').trim() || null,
      (b.status || 'belum').trim(),
      (b.priority || 'normal').trim(),
      parseInt(b.weight, 10) || 0,
      (b.assigned_by || '').trim() || null,
      (b.link_url || '').trim() || null,
      parseInt(b.reminder_days, 10) || 0,
      toTagList(b.tags).join(', ') || null,
      b.score === '' || b.score === undefined ? null : parseFloat(b.score),
      b.score_max === '' || b.score_max === undefined ? null : parseFloat(b.score_max),
      (b.submitted_at || '').trim() || null,
      request.params.id,
      owner.id
    );
    return reply.redirect(`/kegiatan/tugas/${request.params.id}`);
  });

  app.post('/kegiatan/tugas/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'tugas.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM assignments WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect('/kegiatan/tugas');
  });

  /* --------------------------------------------------------------------
   * Catatan kelas
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/catatan', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const q = request.query || {};
    const semester = activeSemester(owner.id);
    const courses = coursesForSemester(owner.id, semester?.id);
    const courseId = q.matkuliah ? parseInt(q.matkuliah, 10) : null;
    const kind = q.jenis || null;
    const search = (q.cari || '').trim();

    let notes = db
      .prepare(`SELECT n.*, c.subject AS course_subject, c.code AS course_code FROM notes n
                JOIN courses c ON c.id = n.course_id
                WHERE c.user_id = ? ${courseId ? 'AND n.course_id = ?' : ''} ${kind ? 'AND n.kind = ?' : ''}`)
      .all(...(courseId ? [owner.id, courseId] : [owner.id]));
    if (search) {
      const needle = search.toLowerCase();
      notes = notes.filter((n) => `${n.title} ${n.body || ''}`.toLowerCase().includes(needle));
    }
    notes.sort((a, b) => b.is_pinned - a.is_pinned || String(b.noted_on || b.created_at).localeCompare(String(a.noted_on || a.created_at)));

    const counts = noteCountsByCourse(owner.id, semester?.id);

    return reply.renderPage('kegiatan/catatan.ejs', {
      title: 'Catatan Kelas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      semester,
      courses,
      counts,
      notes,
      filters: { courseId: q.matkuliah || '', kind: q.jenis || '', search: q.cari || '' },
      noteKinds: NOTE_KINDS,
    });
  });

  app.post('/kegiatan/catatan', async (request, reply) => {
    if (!boleh(request, reply, 'catatan.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const course = db
      .prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?')
      .get(parseInt(b.course_id, 10), owner.id);
    if (!course) return reply.redirect('/kegiatan/catatan');

    db.prepare(
      'INSERT INTO notes (user_id, course_id, title, body, kind, meeting_no, noted_on, tags, is_pinned) VALUES (?,?,?,?,?,?,?,?,?)'
    ).run(
      owner.id,
      course.id,
      (b.title || '').trim() || 'Catatan',
      (b.body || '').trim() || null,
      (b.kind || 'materi').trim(),
      parseInt(b.meeting_no, 10) || null,
      (b.noted_on || '').trim() || null,
      toTagList(b.tags).join(', ') || null,
      b.is_pinned === 'on' ? 1 : 0
    );
    return reply.redirect(`/kegiatan/matakuliah/${course.id}`);
  });

  app.post('/kegiatan/catatan/:id', async (request, reply) => {
    if (!boleh(request, reply, 'catatan.kelola')) return;
    const b = request.body || {};
    const existing = db.prepare('SELECT * FROM notes WHERE id = ?').get(request.params.id);
    if (!existing) return reply.redirect('/kegiatan/catatan');

    db.prepare(
      `UPDATE notes SET title = ?, body = ?, kind = ?, meeting_no = ?, noted_on = ?, tags = ?,
                         is_pinned = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      (b.title || '').trim() || 'Catatan',
      (b.body || '').trim() || null,
      (b.kind || 'materi').trim(),
      parseInt(b.meeting_no, 10) || null,
      (b.noted_on || '').trim() || null,
      toTagList(b.tags).join(', ') || null,
      b.is_pinned === 'on' ? 1 : 0,
      request.params.id
    );
    return reply.redirect(`/kegiatan/matakuliah/${existing.course_id}`);
  });

  app.post('/kegiatan/catatan/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'catatan.kelola')) return;
    const note = db.prepare('SELECT course_id FROM notes WHERE id = ?').get(request.params.id);
    db.prepare('DELETE FROM notes WHERE id = ?').run(request.params.id);
    return reply.redirect(note ? `/kegiatan/matakuliah/${note.course_id}` : '/kegiatan/catatan');
  });

  /* --------------------------------------------------------------------
   * Agenda kegiatan
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/agenda', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;
    const semester = activeSemester(owner.id);
    const rows = db
      .prepare(`SELECT e.*, c.subject AS course_subject FROM class_events e
                LEFT JOIN courses c ON c.id = e.course_id
                WHERE e.user_id = ? ORDER BY e.starts_on DESC, e.id DESC LIMIT 100`)
      .all(owner.id);

    return reply.renderPage('kegiatan/agenda.ejs', {
      title: 'Agenda Kegiatan',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      events: rows,
      upcoming: rows.filter((e) => e.starts_on >= toSqlDate()).reverse(),
      past: rows.filter((e) => e.starts_on < toSqlDate()),
      courses: coursesForSemester(owner.id, semester?.id),
      eventKinds: EVENT_KINDS,
      days: DAYS,
    });
  });

  app.post('/kegiatan/agenda', async (request, reply) => {
    if (!boleh(request, reply, 'agenda.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const title = (b.title || '').trim();
    if (!title) return reply.redirect('/kegiatan/agenda');

    db.prepare(
      `INSERT INTO class_events (user_id, course_id, title, kind, starts_on, ends_on,
                                 starts_at, ends_at, room, description)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(
      owner.id,
      b.course_id ? parseInt(b.course_id, 10) : null,
      title,
      (b.kind || 'lainnya').trim(),
      (b.starts_on || '').trim() || toSqlDate(),
      (b.ends_on || '').trim() || null,
      (b.starts_at || '').trim() || null,
      (b.ends_at || '').trim() || null,
      (b.room || '').trim() || null,
      (b.description || '').trim() || null
    );
    return reply.redirect('/kegiatan/agenda');
  });

  app.post('/kegiatan/agenda/:id', async (request, reply) => {
    if (!boleh(request, reply, 'agenda.kelola')) return;
    const b = request.body || {};
    db.prepare(
      `UPDATE class_events SET title = ?, kind = ?, starts_on = ?, ends_on = ?, starts_at = ?,
                               ends_at = ?, room = ?, description = ?, is_done = ?,
                               updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      (b.title || '').trim(),
      (b.kind || 'lainnya').trim(),
      (b.starts_on || '').trim() || toSqlDate(),
      (b.ends_on || '').trim() || null,
      (b.starts_at || '').trim() || null,
      (b.ends_at || '').trim() || null,
      (b.room || '').trim() || null,
      (b.description || '').trim() || null,
      b.is_done === 'on' ? 1 : 0,
      request.params.id
    );
    return reply.redirect('/kegiatan/agenda');
  });

  app.post('/kegiatan/agenda/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'agenda.kelola')) return;
    db.prepare('DELETE FROM class_events WHERE id = ?').run(request.params.id);
    return reply.redirect('/kegiatan/agenda');
  });

  /* --------------------------------------------------------------------
   * Jadwal Pengganti (Schedule Overrides)
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/jadwal-pengganti', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'jadwal.kelola')) return;

    const { year = new Date().getFullYear(), month = new Date().getMonth() + 1 } = request.query;
    const start = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = new Date(year, month, 0).getDate();
    const end = `${year}-${String(month).padStart(2, '0')}-${endDate}`;

    const overrides = db
      .prepare(`SELECT o.*, c.subject, c.code, c.day_of_week, c.starts_at, c.ends_at, c.room, c.lecturer
                FROM schedule_overrides o
                JOIN courses c ON c.id = o.course_id
                WHERE o.user_id = ? AND o.date BETWEEN ? AND ?
                ORDER BY o.date, c.subject`)
      .all(owner.id, start, end);

    const byDate = new Map();
    for (const o of overrides) {
      if (!byDate.has(o.date)) byDate.set(o.date, []);
      byDate.get(o.date).push(o);
    }

    const courses = db
      .prepare('SELECT * FROM courses WHERE user_id = ? ORDER BY subject')
      .all(owner.id);

    return reply.renderPage('kegiatan/jadwal-pengganti.ejs', {
      title: 'Jadwal Pengganti',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      year: Number(year),
      month: Number(month),
      overrides,
      byDate,
      courses,
      days: DAYS,
      daysShort: DAYS_SHORT,
      months: MONTHS,
      monthsShort: MONTHS_SHORT,
      monthOptions: monthOptions(new Date(year, month - 1, 1)),
      prevMonth: new Date(year, month - 2, 1),
      nextMonth: new Date(year, month, 1),
    });
  });

  app.post('/kegiatan/jadwal-pengganti', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};

    const course = db.prepare('SELECT * FROM courses WHERE id = ? AND user_id = ?').get(b.course_id, owner.id);
    if (!course) return reply.redirect('/kegiatan/jadwal-pengganti?gagal=Mata+kuliah+tidak+ditemukan');

    const date = b.date || toSqlDate();
    const kind = ['pengganti', 'dibatalkan', 'tambahan'].includes(b.kind) ? b.kind : 'pengganti';

    db.prepare(
      `INSERT INTO schedule_overrides (user_id, course_id, date, kind, starts_at, ends_at, room, lecturer, reason, is_cancelled)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (course_id, date) DO UPDATE SET
         kind = excluded.kind,
         starts_at = excluded.starts_at,
         ends_at = excluded.ends_at,
         room = excluded.room,
         lecturer = excluded.lecturer,
         reason = excluded.reason,
         is_cancelled = excluded.is_cancelled,
         updated_at = datetime('now')`
    ).run(
      owner.id,
      course.id,
      date,
      kind,
      b.starts_at ? normalizeTime(b.starts_at) : null,
      b.ends_at ? normalizeTime(b.ends_at) : null,
      (b.room || '').trim() || null,
      (b.lecturer || '').trim() || null,
      (b.reason || '').trim() || null,
      kind === 'dibatalkan' ? 1 : 0
    );

    return reply.redirect(`/kegiatan/jadwal-pengganti?year=${new Date(date).getFullYear()}&month=${new Date(date).getMonth() + 1}&tersimpan=1`);
  });

  app.post('/kegiatan/jadwal-pengganti/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'jadwal.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM schedule_overrides WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect('/kegiatan/jadwal-pengganti?hapus=1');
  });

  /* --------------------------------------------------------------------
   * Kalender bulanan
   * ----------------------------------------------------------------- */
  app.get('/kegiatan/kalender', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'kegiatan.lihat')) return;

    const now = new Date();
    const [y, m] = String(request.query?.bulan || '').split('-').map(Number);
    const year = y || now.getFullYear();
    const month = m >= 1 && m <= 12 ? m : now.getMonth() + 1;

    const events = calendarEvents(owner.id, year, month);
    const weeks = buildCalendar(year, month, events);
    const totals = {
      tugas: events.filter((e) => e.type === 'tugas').length,
      agenda: events.filter((e) => e.type === 'agenda').length,
      iuran: events.filter((e) => e.type === 'iuran').length,
    };

    const prev = new Date(year, month - 2, 1);
    const next = new Date(year, month, 1);

    return reply.renderPage('kegiatan/kalender.ejs', {
      title: 'Kalender Kegiatan',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      year,
      month,
      monthName: MONTHS[month - 1],
      weeks,
      events,
      totals,
      daysShort: DAYS_SHORT,
      monthOptions: monthOptions(new Date(year, month - 1, 1)),
      prevPeriod: `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`,
      nextPeriod: `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`,
      MONTHS_SHORT,
    });
  });
}

/** Jam dari <input type="time"> disimpan sebagai "HH:MM:SS". */
function normalizeTime(value) {
  const s = String(value ?? '').trim();
  if (!s) return '00:00:00';
  return s.length === 5 ? `${s}:00` : s;
}