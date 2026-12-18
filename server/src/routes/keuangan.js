/**
 * Modul Keuangan Kelas: arus kas, iuran wajib, rebutan, anggaran, dan laporan.
 *
 * Semua angka disimpan sebagai integer rupiah tanpa titik, supaya penjumlahan
 * tidak pernah terkena kesalahan pembulatan floating point. Input form boleh
 * ditulis bebas ("Rp 25.000") karena dinormalkan lewat helper `parseAmount`.
 */

import db from '../db.js';
import { can } from '../permissions.js';
import {
  MONTHS, MONTHS_SHORT, DUES_STATUS, FINANCE_TERMS, MEMBER_ROLES,
  budgetAlerts, budgetsForPeriod, categoriesFor, categoriesForForm, classNotes, classOwner,
  defaultFund, duesByMember, duesForPeriod, duesOutstanding, ensureDefaultCategories, ensureDefaultFunds,
  financeByCategory, financeHighlights, financeSummary, fundBySlug, fundLedger, fundSlug,
  iuranRekap, iuranRekapCsv, listFunds, monthOptions, monthlyCashflow,
  parseAmount, parseIuranCsv, periode, rekapUpdatedAt, refreshDuesStatus, sheetTitle,
  sharedExpenses, toPeriod, toSqlDate,
} from '../helpers.js';


/** Syarat SQL dana untuk transaksi; dana utama juga mencakup baris tanpa fund_id. */
function fundSqlFor(fund) {
  return fund.is_default ? '(fund_id IS NULL OR fund_id = ?)' : 'fund_id = ?';
}

/** Syarat SQL dana untuk setoran anggota pada tabel payments. */
function setoranSqlFor(fund) {
  return fund.is_default ? '(p.fund_id IS NULL OR p.fund_id = ?)' : 'p.fund_id = ?';
}

export default async function keuanganRoutes(app) {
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
      reply.redirect('/keuangan?gagal=Akses+ditolak');
      return false;
    }
    return true;
  }

  /** Rute baca lama (tidak dipakai lagi). */
  function bolehBaca(request, reply, key) {
    if (!request.currentUser) return true;
    if (!can(request.currentUser, key)) {
      reply.redirect('/keuangan?gagal=Akses+ditolak');
      return false;
    }
    return true;
  }

  /**
   * Dana yang dipilih dari form atau query (berupa slug). Nilai kosong atau
   * "semua" berarti tidak ada dana khusus yang dipilih.
   */
  function resolveFund(ownerId, value) {
    const slug = String(value ?? '').trim();
    if (!slug || slug === 'semua') return null;
    return fundBySlug(ownerId, slug) ?? null;
  }

  /* --------------------------------------------------------------------
   * Dana: kas kelas, jalan-jalan, dan dana lain
   *
   * Setiap dana punya saldo berjalan sendiri. Saldo tidak direset per bulan:
   * setoran anggota dan pemasukan menambahnya, pengeluaran menguranginya.
   * ----------------------------------------------------------------- */
  app.get('/keuangan/dana', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultFunds(owner.id);

    const funds = listFunds(owner.id);
    const totalSaldo = funds.reduce((a, f) => a + f.saldo, 0);

    return reply.renderPage('keuangan/dana.ejs', {
      title: 'Dana & Saldo',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      funds,
      totalSaldo,
    });
  });

  /** Rincian satu dana: saldo berjalan, setoran anggota, dan mutasinya. */
  app.get('/keuangan/dana/:slug', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultFunds(owner.id);

    const fund = fundBySlug(owner.id, request.params.slug);
    if (!fund) return reply.redirect('/keuangan/dana');

    const ledger = fundLedger(owner.id, fund);
    const fundSql = fundSqlFor(fund);
    const setoranSql = setoranSqlFor(fund);
    const rows = db
      .prepare(`SELECT t.*, c.name AS category_name FROM transactions t
                LEFT JOIN finance_categories c ON c.id = t.category_id
                WHERE t.user_id = ? AND ${fundSql}
                ORDER BY t.transacted_on DESC, t.id DESC LIMIT 100`)
      .all(owner.id, fund.id);

    // Setoran anggota dana ini, digabung per nama.
    const setoran = db
      .prepare(`SELECT m.id AS member_id, m.name, COALESCE(SUM(p.amount),0) AS total, MAX(p.paid_on) AS last,
                       COUNT(p.id) AS jumlah
                FROM member_payments p JOIN members m ON m.id = p.member_id
                WHERE m.user_id = ? AND ${setoranSql}
                GROUP BY m.id ORDER BY m.name`)
      .all(owner.id, fund.id);

    // Tagihan periode terakhir pada dana ini, untuk menandai siapa yang lunas.
    const periodeAkhir = db
      .prepare(`SELECT period FROM dues
                WHERE user_id = ? AND ${fundSql}
                ORDER BY period DESC LIMIT 1`)
      .get(owner.id, fund.id)?.period ?? null;

    const tagihanAkhir = periodeAkhir
      ? db
          .prepare(`SELECT d.member_id, d.amount, d.status,
                           COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p.due_id = d.id), 0) AS paid
                    FROM dues d
                    WHERE d.user_id = ? AND ${fundSql} AND d.period = ?`)
          .all(owner.id, fund.id, periodeAkhir)
      : [];

    const belum = db
      .prepare(`SELECT d.id, d.period, m.name, d.amount, d.due_on,
                       COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p.due_id = d.id), 0) AS paid
                FROM dues d JOIN members m ON m.id = d.member_id
                WHERE d.user_id = ? AND ${fundSql} AND d.status <> 'lunas'
                ORDER BY d.period DESC, m.name LIMIT 50`)
      .all(owner.id, fund.id);

    // Seluruh anggota aktif beserta total setoran dan status periode terakhir
    // pada dana ini, supaya nama anggota selalu tercantum walau belum pernah
    // melakukan setoran.
    const daftarAnggotaSql = `
      SELECT m.id AS member_id, m.name,
             COALESCE((SELECT SUM(p.amount) FROM member_payments p
                        WHERE p.member_id = m.id AND ${fund.is_default ? '(p.fund_id IS NULL OR p.fund_id = ?)' : 'p.fund_id = ?'}), 0) AS total,
             (SELECT MAX(p.paid_on) FROM member_payments p
               WHERE p.member_id = m.id AND ${fund.is_default ? '(p.fund_id IS NULL OR p.fund_id = ?)' : 'p.fund_id = ?'}) AS last,
             (SELECT d.status FROM dues d
               WHERE d.member_id = m.id AND d.user_id = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}
               ORDER BY d.period DESC LIMIT 1) AS status,
             (SELECT d.amount FROM dues d
               WHERE d.member_id = m.id AND d.user_id = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}
               ORDER BY d.period DESC LIMIT 1) AS target,
             (SELECT COALESCE(SUM(p.amount),0) FROM member_payments p
               JOIN dues d ON d.id = p.due_id
               WHERE d.member_id = m.id AND d.period = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}) AS paid
      FROM members m
      WHERE m.user_id = ? AND m.is_active = 1
      ORDER BY m.name`;
    const daftarAnggotaParams = [
      fund.id,
      fund.id,
      owner.id, fund.id,
      owner.id, fund.id,
      periodeAkhir, fund.id,
      owner.id,
    ];
    const daftarAnggota = db.prepare(daftarAnggotaSql).all(...daftarAnggotaParams);

    return reply.renderPage('keuangan/dana-detail.ejs', {
      title: fund.name,
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      fund,
      funds: listFunds(owner.id),
      ledger,
      rows,
      setoran,
      daftarAnggota,
      belum,
      periodeAkhir,
      tagihanAkhir,
      categories: categoriesFor(owner.id),
      members: activeMembers(owner.id),
      periodOptions: monthOptions(new Date()),
    });
  });

  /** Ekspor rincian dana ke dokumen HTML yang bisa dibuka di Google Docs. */
  app.get('/keuangan/dana/:slug/ekspor', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultFunds(owner.id);
    const fund = fundBySlug(owner.id, request.params.slug);
    if (!fund) return reply.redirect('/keuangan/dana');

    const ledger = fundLedger(owner.id, fund);
    const fundSql = fundSqlFor(fund);
    const setoranSql = setoranSqlFor(fund);
    const rows = db
      .prepare(`SELECT t.*, c.name AS category_name FROM transactions t
                LEFT JOIN finance_categories c ON c.id = t.category_id
                WHERE t.user_id = ? AND ${fundSql}
                ORDER BY t.transacted_on DESC, t.id DESC LIMIT 500`)
      .all(owner.id, fund.id);

    const setoran = db
      .prepare(`SELECT m.id AS member_id, m.name, COALESCE(SUM(p.amount),0) AS total, MAX(p.paid_on) AS last
                FROM member_payments p JOIN members m ON m.id = p.member_id
                WHERE m.user_id = ? AND ${setoranSql}
                GROUP BY m.id ORDER BY m.name`)
      .all(owner.id, fund.id);

    const periodeAkhir = db
      .prepare(`SELECT period FROM dues
                WHERE user_id = ? AND ${fundSql}
                ORDER BY period DESC LIMIT 1`)
      .get(owner.id, fund.id)?.period ?? null;

    const tagihanAkhir = periodeAkhir
      ? db
          .prepare(`SELECT d.member_id, d.amount, d.status,
                           COALESCE((SELECT SUM(p.amount) FROM member_payments p WHERE p.due_id = d.id), 0) AS paid
                    FROM dues d
                    WHERE d.user_id = ? AND ${fundSql} AND d.period = ?`)
          .all(owner.id, fund.id, periodeAkhir)
      : [];

    const daftarAnggotaSql = `
      SELECT m.id AS member_id, m.name,
             COALESCE((SELECT SUM(p.amount) FROM member_payments p
                        WHERE p.member_id = m.id AND ${fund.is_default ? '(p.fund_id IS NULL OR p.fund_id = ?)' : 'p.fund_id = ?'}), 0) AS total,
             (SELECT d.status FROM dues d
               WHERE d.member_id = m.id AND d.user_id = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}
               ORDER BY d.period DESC LIMIT 1) AS status,
             (SELECT d.amount FROM dues d
               WHERE d.member_id = m.id AND d.user_id = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}
               ORDER BY d.period DESC LIMIT 1) AS target,
             (SELECT COALESCE(SUM(p.amount),0) FROM member_payments p
               JOIN dues d ON d.id = p.due_id
               WHERE d.member_id = m.id AND d.period = ? AND ${fund.is_default ? '(d.fund_id IS NULL OR d.fund_id = ?)' : 'd.fund_id = ?'}) AS paid
      FROM members m
      WHERE m.user_id = ? AND m.is_active = 1
      ORDER BY m.name`;
    const daftarAnggotaParams = [
      fund.id,
      owner.id, fund.id,
      owner.id, fund.id,
      periodeAkhir, fund.id,
      owner.id,
    ];
    const daftarAnggota = db.prepare(daftarAnggotaSql).all(...daftarAnggotaParams);

    const totalMasuk = rows.filter((r) => r.type === 'in').reduce((a, r) => a + r.amount, 0);
    const totalKeluar = rows.filter((r) => r.type === 'out').reduce((a, r) => a + r.amount, 0);
    const saldo = totalMasuk - totalKeluar;
    const updatedAt = rekapUpdatedAt(owner.id, periodeAkhir);

    return reply
      .header('Content-Type', 'application/msword; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="rekap-${fund.slug}.doc"`)
      .renderPage('rekap-dana.ejs', {
        title: `Rekap ${fund.name}`,
        owner,
        fund,
        rows,
        setoran,
        daftarAnggota,
        periodeAkhir,
        tagihanAkhir,
        totalMasuk,
        totalKeluar,
        saldo,
        updatedAt,
      });
  });

  /** Buat dana baru, misalnya "Dana Jalan-jalan". */
  app.post('/keuangan/dana', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const name = (b.name || '').trim();
    if (name) {
      ensureDefaultFunds(owner.id);
      db.prepare(`INSERT OR IGNORE INTO funds (user_id, name, slug, description, color)
                  VALUES (?,?,?,?,?)`).run(
        owner.id,
        name,
        fundSlug(owner.id, name),
        (b.description || '').trim() || null,
        (b.color || 'indigo').trim()
      );
    }
    return reply.redirect('/keuangan/dana');
  });

  /** Ubah nama, keterangan, atau warna dana. */
  app.post('/keuangan/dana/:id/ubah', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const fund = db.prepare('SELECT * FROM funds WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (fund) {
      const name = (request.body?.name || '').trim() || fund.name;
      db.prepare(`UPDATE funds SET name = ?, description = ?, color = ?, updated_at = datetime('now')
                  WHERE id = ?`).run(
        name,
        (request.body?.description || '').trim() || null,
        (request.body?.color || fund.color || 'indigo').trim(),
        fund.id
      );
    }
    return reply.redirect(`/keuangan/dana/${fundByIdOrFallback(owner.id, request.params.id).slug}`);
  });

  /** Arsipkan dana. Transaksi dan setorannya tetap tersimpan di riwayat. */
  app.post('/keuangan/dana/:id/arsip', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const fund = db.prepare('SELECT * FROM funds WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (fund && !fund.is_default) {
      db.prepare(`UPDATE funds SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(fund.is_archived ? 0 : 1, fund.id);
    }
    return reply.redirect(`/keuangan/dana/${fundBySlugSafe(owner.id, fund)}`);
  });

  /** Catat pemasukan atau pengeluaran pada sebuah dana. */
  app.post('/keuangan/dana/:slug/transaksi', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const fund = fundBySlug(owner.id, request.params.slug);
    if (!fund) return reply.redirect('/keuangan/dana');

    const b = request.body || {};
    const amount = parseAmount(b.amount);
    if (amount <= 0) return reply.redirect(`/keuangan/dana/${fund.slug}`);

    const type = b.type === 'out' ? 'out' : 'in';
    const categoryId = b.category_id ? parseInt(b.category_id, 10) : null;
    const category = categoryId
      ? db.prepare('SELECT * FROM finance_categories WHERE id = ? AND user_id = ?').get(categoryId, owner.id)
      : null;

    db.prepare(
      `INSERT INTO transactions (user_id, fund_id, transacted_on, type, category, category_id, amount,
                                 note, counterparty, source)
       VALUES (?,?,?,?,?,?,?,?,?, 'web')`
    ).run(
      owner.id,
      fund.id,
      validDate(b.transacted_on) || toSqlDate(),
      type,
      (category?.name || b.category || 'Umum').trim(),
      category?.id ?? null,
      amount,
      (b.note || '').trim() || null,
      (b.counterparty || '').trim() || null
    );

    return reply.redirect(`/keuangan/dana/${fund.slug}?tersimpan=1`);
  });

  /** Slug dana untuk redirect; jatuh ke daftar dana bila datanya hilang. */
  function fundByIdOrFallback(userId, id) {
    return db.prepare('SELECT * FROM funds WHERE id = ? AND user_id = ?').get(id, userId) ?? defaultFund(userId);
  }

  /** Sama seperti di atas, untuk halaman arsip. */
  function fundBySlugSafe(userId, fund) {
    return fund?.slug ?? defaultFund(userId).slug;
  }

  /* --------------------------------------------------------------------
   * Ringkasan kas
   * ----------------------------------------------------------------- */
  app.get('/keuangan', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultCategories(owner.id);
    ensureDefaultFunds(owner.id);

    const period = sanitizePeriod(request.query?.periode) || toPeriod();
    const funds = listFunds(owner.id);
    const totals = financeSummary(owner.id, null, null);
    const monthTotals = financeSummary(owner.id, period);
    const highlights = financeHighlights(owner.id);
    const cashflow = monthlyCashflow(owner.id, 6);

    return reply.renderPage('keuangan/index.ejs', {
      title: 'Keuangan Kelas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      period,
      periodLabel: periode(period),
      totals,
      monthTotals,
      highlights,
      cashflow,
      funds,
      totalSaldo: funds.reduce((a, f) => a + f.saldo, 0),
      incomeByCategory: financeByCategory(owner.id, 'in', period),
      expenseByCategory: financeByCategory(owner.id, 'out', period),
      recent: recentTransactions(owner.id, 8),
      outstandingDues: duesOutstanding(owner.id).slice(0, 6),
      shared: sharedExpenses(owner.id, { limit: 5 }),
      budgetAlerts: budgetAlerts(owner.id, period),
      monthOptions: monthOptions(new Date(period.slice(0, 4), period.slice(5, 7) - 1, 1)),
    });
  });

  /* --------------------------------------------------------------------
   * Arus kas / transaksi
   * ----------------------------------------------------------------- */
  app.get('/keuangan/transaksi', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultCategories(owner.id);
    ensureDefaultFunds(owner.id);

    const q = request.query || {};
    const period = sanitizePeriod(q.periode);
    const type = q.jenis === 'in' || q.jenis === 'out' ? q.jenis : null;
    const categoryId = q.kategori ? parseInt(q.kategori, 10) : null;
    const search = (q.cari || '').trim();
    const fund = resolveFund(owner.id, q.dana);

    const clauses = ['t.user_id = ?'];
    const params = [owner.id];
    if (period) {
      clauses.push('substr(t.transacted_on,1,7) = ?');
      params.push(period);
    }
    if (type) {
      clauses.push('t.type = ?');
      params.push(type);
    }
    if (categoryId) {
      clauses.push('t.category_id = ?');
      params.push(categoryId);
    }
    if (fund) {
      clauses.push(fund.is_default ? '(t.fund_id IS NULL OR t.fund_id = ?)' : 't.fund_id = ?');
      params.push(fund.id);
    }

    let list = db
      .prepare(`SELECT t.*, m.name AS member_name FROM transactions t
                LEFT JOIN members m ON m.id = t.member_id
                WHERE ${clauses.join(' AND ')}
                ORDER BY t.transacted_on DESC, t.id DESC LIMIT 200`)
      .all(...params);
    if (search) {
      const needle = search.toLowerCase();
      list = list.filter((t) => `${t.category || ''} ${t.note || ''} ${t.counterparty || ''}`.toLowerCase().includes(needle));
    }

    const members = activeMembers(owner.id);
    const funds = listFunds(owner.id);

    // Tanpa pilihan dana, daftar menampilkan semua dana dan saldo digabung.
    const saldo = fund
      ? fundLedger(owner.id, fund)
      : { nama: 'Semua dana', slug: '', saldo: funds.reduce((a, f) => a + f.saldo, 0) };

    return reply.renderPage('keuangan/transaksi.ejs', {
      title: 'Arus Kas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      list,
      totals: financeSummary(owner.id, period, fund),
      saldo,
      filters: { period, type: q.jenis || '', categoryId: q.kategori || '', search: q.cari || '', fund: fund?.slug || '' },
      categoriesIn: categoriesForForm(owner.id, 'in', period),
      categoriesOut: categoriesForForm(owner.id, 'out', period),
      allCategories: categoriesFor(owner.id),
      members,
      funds,
      periodOptions: monthOptions(new Date()),
    });
  });

  app.post('/keuangan/transaksi', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const type = b.type === 'out' ? 'out' : 'in';
    const amount = parseAmount(b.amount);
    const categoryId = b.category_id ? parseInt(b.category_id, 10) : null;
    const category = categoryId
      ? db.prepare('SELECT * FROM finance_categories WHERE id = ? AND user_id = ?').get(categoryId, owner.id)
      : null;
    ensureDefaultFunds(owner.id);
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);

    if (amount <= 0) return reply.redirect('/keuangan/transaksi');

    const transactedOn = validDate(b.transacted_on) || toSqlDate();
    db.prepare(
      `INSERT INTO transactions (user_id, fund_id, transacted_on, type, category, category_id, amount,
                                 note, counterparty, reference, member_id, source)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, 'web')`
    ).run(
      owner.id,
      fund.id,
      transactedOn,
      type,
      (category?.name || b.category || 'Umum').trim(),
      category?.id ?? null,
      amount,
      (b.note || '').trim() || null,
      (b.counterparty || '').trim() || null,
      (b.reference || '').trim() || null,
      b.member_id ? parseInt(b.member_id, 10) : null
    );

    // Membayar iuran lewat form kas ikut menutup tagihan periode berjalan.
    if (b.member_id) linkPaymentToDues(owner.id, parseInt(b.member_id, 10), transactedOn, amount);

    return reply.redirect(`/keuangan/transaksi${periodQuery(b.periode)}`);
  });

  app.post('/keuangan/transaksi/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    const dana = (request.body?.dana || '').trim();
    return reply.redirect(`/keuangan/transaksi${periodQuery(request.body?.periode)}${dana ? `&dana=${encodeURIComponent(dana)}` : ''}`);
  });

  /* --------------------------------------------------------------------
   * Kategori pemasukan & pengeluaran
   * ----------------------------------------------------------------- */
  app.post('/keuangan/kategori', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const name = (b.name || '').trim();
    const type = b.type === 'out' ? 'out' : 'in';
    if (name) {
      db.prepare('INSERT OR IGNORE INTO finance_categories (user_id, name, type, kind) VALUES (?,?,?,?)').run(
        owner.id,
        name,
        type,
        (b.kind || 'lain').trim()
      );
    }
    return reply.redirect(`/keuangan/transaksi${periodQuery(b.periode)}`);
  });

  app.post('/keuangan/kategori/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'kas.kelola')) return;
    const owner = classOwner();
    const category = db.prepare('SELECT * FROM finance_categories WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (category) {
      // Transaksi tidak dihapus; kategorinya dilepas saja supaya riwayat utuh.
      db.prepare('UPDATE transactions SET category_id = NULL WHERE category_id = ?').run(category.id);
      db.prepare('DELETE FROM finance_categories WHERE id = ?').run(category.id);
    }
    return reply.redirect(`/keuangan/transaksi${periodQuery(request.body?.periode)}`);
  });

  /* --------------------------------------------------------------------
   * Rekap iuran — mengikuti format lembar "REKAP KEUANGAN"
   * ----------------------------------------------------------------- */
  app.get('/keuangan/iuran', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultFunds(owner.id);

    // Rekap mengikuti lembar: tagihan anggota per periode pencairan. Dana yang
    // dipilih menentukan uang masuk ke kartu mana (default: Dana Kas Kelas).
    const fund = resolveFund(owner.id, request.query?.dana) ?? defaultFund(owner.id);

    // Tanpa pilihan periode, buka periode terakhir yang punya data rekap,
    // bukan periode berjalan yang mungkin masih kosong.
    const dueFundSql = fund.is_default ? '(fund_id IS NULL OR fund_id = ?)' : 'fund_id = ?';
    const terbaru = db
      .prepare(`SELECT MAX(period) AS period FROM dues WHERE user_id = ? AND ${dueFundSql}`)
      .get(owner.id, fund.id)?.period;
    const period = sanitizePeriod(request.query?.periode) || terbaru || toPeriod();
    const rekap = iuranRekap(owner.id, period, fund);
    const rows = duesForPeriod(owner.id, period, fund);
    const members = activeMembers(owner.id);
    const defaultAmount = defaultDuesAmount(owner.id);

    const summary = rows.reduce(
      (acc, r) => {
        acc.tagihan += Number(r.amount || 0);
        acc.terbayar += Number(r.paid || 0);
        if (r.status !== 'lunas') acc.belumLunas += Number(r.amount || 0) - Number(r.paid || 0);
        return acc;
      },
      { tagihan: 0, terbayar: 0, belumLunas: 0 }
    );

    const payments = db
      .prepare(`SELECT p.*, m.name AS member_name FROM member_payments p
                JOIN members m ON m.id = p.member_id
                WHERE m.user_id = ? AND ${setoranSqlFor(fund)}
                ORDER BY p.paid_on DESC, p.id DESC LIMIT 30`)
      .all(owner.id, fund.id);

    const mun = duesByMember(owner.id, period, fund);

    return reply.renderPage('keuangan/iuran.ejs', {
      title: 'Rekap Keuangan Uang Kas Kelas',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      period,
      periodLabel: periode(period),
      fund,
      funds: listFunds(owner.id),
      // Saldo berjalan dana: setoran + pemasukan − pengeluaran, tidak reset per bulan.
      saldo: fundLedger(owner.id, fund),
      rekap: rekap.rows,
      totals: rekap.totals,
      sheetTitle: sheetTitle(owner),
      updatedAt: rekapUpdatedAt(owner.id, period),
      notes: classNotes(owner.id),
      duesByMember: mun,
      members,
      payments,
      summary,
      defaultAmount,
      statusMap: DUES_STATUS,
      periodOptions: monthOptions(new Date()),
      memberRoles: MEMBER_ROLES,
    });
  });

  /** Unduh rekap dalam format CSV yang sama dengan lembar rekap. */
  app.get('/keuangan/iuran/export.csv', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    ensureDefaultFunds(owner.id);
    const period = sanitizePeriod(request.query?.periode) || toPeriod();
    const fund = resolveFund(owner.id, request.query?.dana) ?? defaultFund(owner.id);
    const { brand_title: title } = owner;
    const csv = iuranRekapCsv(owner.id, period, {
      title: 'REKAP KEUANGAN',
      subtitle: title || 'UANG KAS KELAS',
      fund,
    });

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="rekap-${fund.slug}-${period}.csv"`)
      .send('﻿' + csv);
  });

  /**
   * Impor rekap dari CSV. Setiap baris membuat atau memperbarui tagihan iuran
   * dan pembayaran anggota sesuai kolom DEBIT pada periode yang dipilih.
   */
  app.post('/keuangan/iuran/import', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    ensureDefaultFunds(owner.id);
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);
    const { rows, skipped } = parseIuranCsv(b.csv ?? '');

    if (!rows.length) return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}&gagal=Tidak+ada+baris+data+yang+dibaca`);

    const findMember = db.prepare('SELECT * FROM members WHERE user_id = ? AND UPPER(name) = UPPER(?)');
    const addMember = db.prepare('INSERT INTO members (user_id, name, target_amount, is_active) VALUES (?,?,?,1)');
    const addDue = db.prepare(
      `INSERT INTO dues (user_id, member_id, fund_id, period, amount, due_on, status)
       VALUES (?,?,?,?,?,?, 'belum')
       ON CONFLICT (member_id, period, fund_id) DO UPDATE SET amount = excluded.amount, updated_at = datetime('now')`
    );
    const addPayment = db.prepare(
      'INSERT INTO member_payments (member_id, fund_id, amount, transfer_via, paid_on, note, due_id, period) VALUES (?,?,?,?,?,?,?,?)'
    );

    let dibuat = 0;
    let diperbarui = 0;
    let dibayar = 0;
    let tanggalTagihan = null;

    for (const row of rows) {
      let member = findMember.get(owner.id, row.nama);
      if (!member) {
        const info = addMember.run(owner.id, row.nama, row.target);
        member = db.prepare('SELECT * FROM members WHERE id = ?').get(Number(info.lastInsertRowid));
        dibuat += 1;
      }

      const target = row.target || Number(member.target_amount || 0);
      addDue.run(owner.id, member.id, fund.id, period, target, row.tanggal ?? tanggalTagihan);
      const due = db.prepare('SELECT * FROM dues WHERE member_id = ? AND period = ? AND fund_id = ?')
        .get(member.id, period, fund.id);

      // Pembayaran lama pada periode ini dihapus dulu supaya impor tidak
      // menjumlahkan dua kali bila diimpor berulang.
      db.prepare('DELETE FROM member_payments WHERE due_id = ?').run(due.id);
      if (row.debit > 0) {
        addPayment.run(
          member.id,
          fund.id,
          row.debit,
          row.transfer_via || 'Transfer via Bank Jago',
          row.tanggal ?? toSqlDate(),
          row.keterangan || null,
          due.id,
          period
        );
        dibayar += 1;
      }
      refreshDuesStatus(due.id);
      diperbarui += 1;
      if (row.tanggal) tanggalTagihan = row.tanggal;
    }

    return reply.redirect(
      `/keuangan/iuran?periode=${period}&dana=${fund.slug}&impor=${rows.length}&dibuat=${dibuat}&diperbarui=${diperbarui}&dibayar=${dibayar}&lewati=${skipped}`
    );
  });

  /* Aturan penggunaan uang kas, ditampilkan di bawah tabel rekap. */
  app.post('/keuangan/iuran/catatan', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    const body = (request.body?.body ?? '').trim();
    const period = sanitizePeriod(request.body?.periode) || toPeriod();
    if (body) {
      const next = (db.prepare('SELECT COALESCE(MAX(order_no),0) + 1 AS next FROM class_notes WHERE user_id = ?').get(owner.id).next) || 1;
      db.prepare('INSERT INTO class_notes (user_id, body, order_no) VALUES (?,?,?)').run(owner.id, body, next);
    }
    return reply.redirect(`/keuangan/iuran?periode=${period}`);
  });

  app.post('/keuangan/iuran/catatan/:id', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    const body = (request.body?.body ?? '').trim();
    const period = sanitizePeriod(request.body?.periode) || toPeriod();
    if (body) {
      db.prepare('UPDATE class_notes SET body = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?')
        .run(body, request.params.id, owner.id);
    }
    return reply.redirect(`/keuangan/iuran?periode=${period}`);
  });

  app.post('/keuangan/iuran/catatan/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM class_notes WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect(`/keuangan/iuran?periode=${sanitizePeriod(request.body?.periode) || toPeriod()}`);
  });

  /**
 * Ubah satu baris rekap sekaligus: nominal tagihan, tanggal, dan pembayaran
 * (dibayar, tanggal bayar, cara transfer, keterangan). Dipakai tombol "Ubah"
 * pada tabel rekap.
 */
app.post('/keuangan/iuran/ubah', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    ensureDefaultFunds(owner.id);
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);
    const back = `/keuangan/iuran?periode=${period}&dana=${fund.slug}`;
    const member = db
      .prepare('SELECT * FROM members WHERE id = ? AND user_id = ?')
      .get(parseInt(b.member_id, 10), owner.id);
    if (!member) return reply.redirect(back);

    const target = parseAmount(b.target);
    const due = db
      .prepare('SELECT * FROM dues WHERE member_id = ? AND period = ? AND fund_id = ?')
      .get(member.id, period, fund.id);

    // Tagihan dibuat bila belum ada, lalu nominalnya diperbarui.
    if (!due) {
      db.prepare(`INSERT INTO dues (user_id, member_id, fund_id, period, amount, due_on, status)
                  VALUES (?,?,?,?,?,?, 'belum')`)
        .run(owner.id, member.id, fund.id, period, target, validDate(b.due_on));
    } else {
      db.prepare('UPDATE dues SET amount = ?, due_on = COALESCE(?, due_on), note = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run(target, validDate(b.due_on), (b.due_note || '').trim() || null, due.id);
    }
    const dueId = db.prepare('SELECT id FROM dues WHERE member_id = ? AND period = ? AND fund_id = ?')
      .get(member.id, period, fund.id).id;

    // Pembayaran: perbarui yang ada, atau buat baru bila jumlahnya positif.
    const paymentId = parseInt(b.payment_id, 10);
    const existing = paymentId
      ? db.prepare('SELECT * FROM member_payments WHERE id = ? AND member_id = ?').get(paymentId, member.id)
      : null;
    const paid = parseAmount(b.paid);

    if (existing && paid <= 0) {
      db.prepare('DELETE FROM member_payments WHERE id = ?').run(existing.id);
    } else if (existing) {
      db.prepare(
        `UPDATE member_payments SET amount = ?, fund_id = ?, transfer_via = ?, paid_on = ?, note = ?,
                                     updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        paid,
        fund.id,
        (b.transfer_via || existing.transfer_via || 'Transfer via Bank Jago').trim(),
        validDate(b.paid_on) ?? existing.paid_on,
        (b.note || '').trim() || null,
        existing.id
      );
    } else if (paid > 0) {
      db.prepare(
        `INSERT INTO member_payments (member_id, fund_id, amount, transfer_via, paid_on, note, due_id, period)
         VALUES (?,?,?,?,?,?,?,?)`
      ).run(
        member.id,
        fund.id,
        paid,
        (b.transfer_via || 'Transfer via Bank Jago').trim(),
        validDate(b.paid_on) ?? toSqlDate(),
        (b.note || '').trim() || null,
        dueId,
        period
      );
    }

    refreshDuesStatus(dueId);
    return reply.redirect(`${back}&tersimpan=1`);
  });

/** Buat tagihan untuk satu anggota pada periode berjalan. */
  app.post('/keuangan/iuran', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    ensureDefaultFunds(owner.id);
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);
    const memberId = parseInt(b.member_id, 10);
    if (!memberId || !db.prepare('SELECT id FROM members WHERE id = ? AND user_id = ?').get(memberId, owner.id)) {
      return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}`);
    }

    db.prepare(
      `INSERT INTO dues (user_id, member_id, fund_id, period, amount, due_on, status, note)
       VALUES (?,?,?,?,?,?, 'belum', ?)
       ON CONFLICT (member_id, period, fund_id) DO UPDATE SET
         amount = excluded.amount,
         due_on = COALESCE(excluded.due_on, dues.due_on),
         note = excluded.note,
         updated_at = datetime('now')`
    ).run(
      owner.id,
      memberId,
      fund.id,
      period,
      parseAmount(b.amount) || defaultDuesAmount(owner.id),
      validDate(b.due_on),
      (b.note || '').trim() || null
    );
    return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}`);
  });

  /** Buat tagihan untuk semua anggota aktif sekaligus. */
  app.post('/keuangan/iuran/semua', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    ensureDefaultFunds(owner.id);
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);
    const amount = parseAmount(b.amount) || defaultDuesAmount(owner.id);
    const dueOn = validDate(b.due_on);

    const members = activeMembers(owner.id);
    const insert = db.prepare(
      `INSERT OR IGNORE INTO dues (user_id, member_id, fund_id, period, amount, due_on, status)
       VALUES (?,?,?,?,?,?, 'belum')`
    );
    let created = 0;
    for (const m of members) created += insert.run(owner.id, m.id, fund.id, period, amount, dueOn).changes;

    return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}&dibuat=${created}`);
  });

  app.post('/keuangan/iuran/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM dues WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect(rekapLink(request.body));
  });

  app.post('/keuangan/iuran/:id/status', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    const status = DUES_STATUS[request.body?.status] ? request.body.status : 'belum';
    db.prepare('UPDATE dues SET status = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?').run(
      status,
      request.params.id,
      owner.id
    );
    return reply.redirect(rekapLink(request.body));
  });

  /** Catat pembayaran iuran; otomatis menutup tagihan periode yang sesuai. */
  app.post('/keuangan/iuran/bayar', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    ensureDefaultFunds(owner.id);
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const fund = resolveFund(owner.id, b.dana) ?? defaultFund(owner.id);
    const amount = parseAmount(b.amount);
    const memberSource = b.member_ids ?? b.member_id;
    const memberIds = [...new Set(
      (Array.isArray(memberSource) ? memberSource : (memberSource ? [memberSource] : []))
        .map((v) => parseInt(v, 10))
        .filter((v) => Number.isFinite(v))
    )];

    if (!memberIds.length || amount <= 0) return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}`);

    const paidOn = validDate(b.paid_on) || toSqlDate();
    const insert = db.prepare(
      `INSERT INTO member_payments (member_id, fund_id, amount, transfer_via, paid_on, note, due_id, period)
       VALUES (?,?,?,?,?,?,?,?)`
    );
    for (const memberId of memberIds) {
      const member = db.prepare('SELECT * FROM members WHERE id = ? AND user_id = ?').get(memberId, owner.id);
      if (!member) continue;
      const due = db
        .prepare("SELECT * FROM dues WHERE member_id = ? AND period = ? AND fund_id = ? AND status <> 'lunas'")
        .get(memberId, period, fund.id);
      insert.run(
        memberId,
        fund.id,
        amount,
        (b.transfer_via || 'Transfer via Bank Jago').trim(),
        paidOn,
        (b.note || '').trim() || null,
        due?.id ?? null,
        period
      );
      if (due) refreshDuesStatus(due.id);
    }
    return reply.redirect(`/keuangan/iuran?periode=${period}&dana=${fund.slug}`);
  });

  app.post('/keuangan/iuran/bayar/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'iuran.kelola')) return;
    const owner = classOwner();
    const payment = db
      .prepare(`SELECT p.id, p.due_id, m.user_id FROM member_payments p
                JOIN members m ON m.id = p.member_id WHERE p.id = ?`)
      .get(request.params.id);
    if (payment && payment.user_id === owner.id) {
      db.prepare('DELETE FROM member_payments WHERE id = ?').run(payment.id);
      if (payment.due_id) refreshDuesStatus(payment.due_id);
    }
    return reply.redirect(rekapLink(request.body));
  });

  /** Tautan kembali ke halaman rekap, mempertahankan periode dan dana. */
  function rekapLink(body = {}) {
    const dana = (body?.dana || '').trim();
    return `/keuangan/iuran?periode=${sanitizePeriod(body?.periode) || toPeriod()}${dana ? `&dana=${encodeURIComponent(dana)}` : ''}`;
  }

  /* --------------------------------------------------------------------
   * Rebutan (pengeluaran bersama)
   * ----------------------------------------------------------------- */
  app.get('/keuangan/rebutan', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    const period = sanitizePeriod(request.query?.periode) || toPeriod();

    const list = sharedExpenses(owner.id, { period });
    const totals = list.reduce(
      (acc, e) => {
        acc.total += e.total_amount;
        acc.paid += e.total_paid;
        acc.outstanding += e.outstanding;
        return acc;
      },
      { total: 0, paid: 0, outstanding: 0 }
    );

    return reply.renderPage('keuangan/rebutan.ejs', {
      title: 'Rebutan',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      period,
      periodLabel: periode(period),
      list,
      totals,
      members: activeMembers(owner.id),
      categories: categoriesFor(owner.id, 'out'),
      periodOptions: monthOptions(new Date()),
    });
  });

  app.post('/keuangan/rebutan', async (request, reply) => {
    if (!boleh(request, reply, 'rebutan.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const title = (b.title || '').trim();
    const total = parseAmount(b.total_amount);
    const memberIds = collectIds(b.member_ids);
    if (!title || total <= 0 || !memberIds.length) return reply.redirect(`/keuangan/rebutan?periode=${period}`);

    const validMembers = memberIds.filter((id) =>
      db.prepare('SELECT id FROM members WHERE id = ? AND user_id = ?').get(id, owner.id)
    );
    if (!validMembers.length) return reply.redirect(`/keuangan/rebutan?periode=${period}`);

    // Pembagian rata; sisa rupiah pembagian yang tidak habis dibagi rata
    // ditambahkan ke anggota pertama supaya totalnya selalu pas.
    const base = Math.floor(total / validMembers.length);
    const remainder = total - base * validMembers.length;
    const method = b.split_method === 'custom' ? 'custom' : 'equal';
    const custom = method === 'custom' ? parseAmountsMap(b.custom, validMembers, total) : null;

    const info = db
      .prepare(`INSERT INTO shared_expenses (user_id, title, category_id, spent_on, paid_by_member_id,
                                            total_amount, split_method, note)
                VALUES (?,?,?,?,?,?,?,?)`)
      .run(
        owner.id,
        title,
        b.category_id ? parseInt(b.category_id, 10) : null,
        validDate(b.spent_on) || toSqlDate(),
        b.paid_by_member_id ? parseInt(b.paid_by_member_id, 10) : null,
        total,
        method,
        (b.note || '').trim() || null
      );

    const expenseId = Number(info.lastInsertRowid);
    const insertShare = db.prepare(
      'INSERT INTO shared_expense_shares (shared_expense_id, member_id, amount) VALUES (?,?,?)'
    );
    validMembers.forEach((memberId, index) => {
      const amount = custom ? (custom.get(memberId) ?? 0) : base + (index < remainder ? 1 : 0);
      if (amount > 0) insertShare.run(expenseId, memberId, amount);
    });

    // Pengeluarannya ikut tercatat di arus kas supaya saldo tetap akurat.
    const category = b.category_id ? db.prepare('SELECT * FROM finance_categories WHERE id = ?').get(parseInt(b.category_id, 10)) : null;
    db.prepare(
      `INSERT INTO transactions (user_id, transacted_on, type, category, category_id, amount, note, counterparty)
       VALUES (?,?, 'out', ?,?,?,?,?)`
    ).run(
      owner.id,
      validDate(b.spent_on) || toSqlDate(),
      category?.name || 'Rebutan',
      category?.id ?? null,
      total,
      `Rebutan: ${title}`,
      b.paid_by_member_id
        ? db.prepare('SELECT name FROM members WHERE id = ?').get(parseInt(b.paid_by_member_id, 10))?.name ?? null
        : null
    );

    return reply.redirect(`/keuangan/rebutan?periode=${period}`);
  });

  app.post('/keuangan/rebutan/:id/bayar', async (request, reply) => {
    if (!boleh(request, reply, 'rebutan.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const expense = db.prepare('SELECT * FROM shared_expenses WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    const share = db
      .prepare('SELECT * FROM shared_expense_shares WHERE id = ? AND shared_expense_id = ?')
      .get(parseInt(b.share_id, 10), expense?.id ?? -1);
    if (share) {
      const paid = Math.min(share.amount, share.paid_amount + parseAmount(b.amount));
      db.prepare(
        `UPDATE shared_expense_shares SET paid_amount = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(paid, paid >= share.amount ? 'lunas' : 'belum', share.id);
    }
    return reply.redirect(`/keuangan/rebutan?periode=${b.periode || toPeriod()}`);
  });

  app.post('/keuangan/rebutan/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'rebutan.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const expense = db.prepare('SELECT * FROM shared_expenses WHERE id = ? AND user_id = ?').get(request.params.id, owner.id);
    if (expense) {
      // Batalkan transaksi kas yang dibuat bersamaan rebutan ini.
      db.prepare("DELETE FROM transactions WHERE user_id = ? AND note = ?").run(owner.id, `Rebutan: ${expense.title}`);
      db.prepare('DELETE FROM shared_expenses WHERE id = ?').run(expense.id);
    }
    return reply.redirect(`/keuangan/rebutan?periode=${b.periode || toPeriod()}`);
  });

  /* --------------------------------------------------------------------
   * Anggaran per kategori
   * ----------------------------------------------------------------- */
  app.get('/keuangan/anggaran', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    const period = sanitizePeriod(request.query?.periode) || toPeriod();
    const list = budgetsForPeriod(owner.id, period);
    const totals = list.reduce(
      (acc, b) => {
        acc.planned += b.amount;
        acc.used += b.used;
        return acc;
      },
      { planned: 0, used: 0 }
    );

    return reply.renderPage('keuangan/anggaran.ejs', {
      title: 'Anggaran',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      period,
      periodLabel: periode(period),
      list,
      totals: { ...totals, remaining: totals.planned - totals.used },
      categories: categoriesFor(owner.id),
      periodOptions: monthOptions(new Date()),
    });
  });

  app.post('/keuangan/anggaran', async (request, reply) => {
    if (!boleh(request, reply, 'anggaran.kelola')) return;
    const owner = classOwner();
    const b = request.body || {};
    const period = sanitizePeriod(b.periode) || toPeriod();
    const categoryId = parseInt(b.category_id, 10);
    if (!categoryId || !db.prepare('SELECT id FROM finance_categories WHERE id = ? AND user_id = ?').get(categoryId, owner.id)) {
      return reply.redirect(`/keuangan/anggaran?periode=${period}`);
    }

    db.prepare(
      `INSERT INTO budgets (user_id, category_id, period, amount, note)
       VALUES (?,?,?,?,?)
       ON CONFLICT (user_id, category_id, period) DO UPDATE SET
         amount = excluded.amount, note = excluded.note, updated_at = datetime('now')`
    ).run(owner.id, categoryId, period, parseAmount(b.amount), (b.note || '').trim() || null);
    return reply.redirect(`/keuangan/anggaran?periode=${period}`);
  });

  app.post('/keuangan/anggaran/:id/hapus', async (request, reply) => {
    if (!boleh(request, reply, 'anggaran.kelola')) return;
    const owner = classOwner();
    db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(request.params.id, owner.id);
    return reply.redirect(`/keuangan/anggaran?periode=${request.body?.periode || toPeriod()}`);
  });

  /* --------------------------------------------------------------------
   * Laporan bulanan
   * ----------------------------------------------------------------- */
  app.get('/keuangan/laporan', async (request, reply) => {
    const owner = classOwner();
    if (!boleh(request, reply, 'keuangan.lihat')) return;
    const period = sanitizePeriod(request.query?.periode) || toPeriod();

    const totals = financeSummary(owner.id, period);
    const income = financeByCategory(owner.id, 'in', period);
    const expense = financeByCategory(owner.id, 'out', period);
    const daily = dailyCashflow(owner.id, period);
    const dues = duesForPeriod(owner.id, period);
    const shared = sharedExpenses(owner.id, { period });
    const budgets = budgetsForPeriod(owner.id, period);

    // Kontribusi iuran per anggota pada periode ini, terbesar dulu.
    const contributions = db
      .prepare(`SELECT m.id, m.name, COALESCE(SUM(p.amount),0) AS total, COUNT(p.id) AS payments
                FROM members m LEFT JOIN member_payments p ON p.member_id = m.id AND p.period = ?
                WHERE m.user_id = ?
                GROUP BY m.id HAVING payments > 0 ORDER BY total DESC`)
      .all(period, owner.id);

    return reply.renderPage('keuangan/laporan.ejs', {
      title: 'Laporan Keuangan',
      user: request.currentUser,
      isAdmin: !!request.currentUser && request.currentUser.mode !== 'anggota',
      owner,
      period,
      periodLabel: periode(period),
      totals,
      income,
      expense,
      daily,
      dues,
      shared,
      budgets,
      contributions,
      budgetTotals: budgets.reduce(
        (acc, b) => {
          acc.planned += b.amount;
          acc.used += b.used;
          return acc;
        },
        { planned: 0, used: 0 }
      ),
      periodOptions: monthOptions(new Date()),
      prevPeriod: shiftPeriod(period, -1),
      nextPeriod: shiftPeriod(period, 1),
      monthsShort: MONTHS_SHORT,
      MONTHS,
    });
  });
}

/* -------------------------------------------------------------------------
 * Pembantu rute
 * ---------------------------------------------------------------------- */

/** Hanya menerima format YYYY-MM; input lain dianggap tidak valid. */
function sanitizePeriod(value) {
  const s = String(value ?? '');
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? s : null;
}

/** Tanggal SQL YYYY-MM-DD atau null bila tidak valid. */
function validDate(value) {
  const s = String(value ?? '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : s;
}

function periodQuery(value) {
  const period = sanitizePeriod(value);
  return period ? `?periode=${period}` : '';
}

function shiftPeriod(period, offset) {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + offset, 1);
  return toPeriod(d);
}

function activeMembers(userId) {
  return db.prepare('SELECT * FROM members WHERE user_id = ? AND is_active = 1 ORDER BY name').all(userId);
}

/** Iuran standar = rata-rata target iuran yang pernah dipakai. */
function defaultDuesAmount(userId) {
  const row = db
    .prepare('SELECT AVG(amount) AS avg FROM (SELECT amount FROM dues WHERE user_id = ? AND amount > 0)')
    .get(userId);
  return Math.round(row?.avg || 25000);
}

function recentTransactions(userId, limit) {
  return db
    .prepare(`SELECT t.*, m.name AS member_name FROM transactions t
              LEFT JOIN members m ON m.id = t.member_id
              WHERE t.user_id = ? ORDER BY t.transacted_on DESC, t.id DESC LIMIT ?`)
    .all(userId, limit);
}

/** Transaksi harian pada satu periode, untuk grafik laporan. */
function dailyCashflow(userId, period) {
  const rows = db
    .prepare(`SELECT transacted_on AS date,
                     COALESCE(SUM(CASE WHEN type='in'  THEN amount ELSE 0 END),0) AS masuk,
                     COALESCE(SUM(CASE WHEN type='out' THEN amount ELSE 0 END),0) AS keluar
              FROM transactions WHERE user_id = ? AND substr(transacted_on,1,7) = ?
              GROUP BY transacted_on ORDER BY transacted_on`)
    .all(userId, period);

  const byDate = new Map(rows.map((r) => [r.date, r]));
  const [year, month] = period.split('-').map(Number);
  const days = new Date(year, month, 0).getDate();
  const out = [];
  let saldo = 0;
  for (let day = 1; day <= days; day += 1) {
    const date = toSqlDate(new Date(year, month - 1, day));
    const row = byDate.get(date) || { masuk: 0, keluar: 0 };
    saldo += row.masuk - row.keluar;
    out.push({ date, day, masuk: row.masuk, keluar: row.keluar, saldo });
  }
  return out;
}

/**
 * Porsi khusus per anggota dari input `custom[<id>]`.
 * Anggota yang tidak diisi nomornya ikut dibagi rata dari sisa, supaya total
 * rebutan selalu sama dengan nominal yang diketik.
 */
function parseAmountsMap(raw, memberIds, total) {
  const map = new Map();
  for (const [id, value] of Object.entries(raw || {})) {
    const memberId = parseInt(id, 10);
    const amount = parseAmount(value);
    if (memberIds.includes(memberId) && amount > 0) map.set(memberId, amount);
  }

  const missing = memberIds.filter((id) => !map.has(id));
  if (missing.length) {
    const assigned = [...map.values()].reduce((a, v) => a + v, 0);
    const rest = Math.max(0, total - assigned);
    const base = Math.floor(rest / missing.length);
    const remainder = rest - base * missing.length;
    missing.forEach((id, index) => map.set(id, base + (index < remainder ? 1 : 0)));
  }
  return map;
}

function collectIds(value) {
  return [...new Set((Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((v) => parseInt(String(v).trim(), 10))
    .filter(Boolean))];
}

/** Membayar lewat form kas ikut mengurangi tunggakan iuran periode berjalan. */
function linkPaymentToDues(userId, memberId, paidOn, amount) {
  const period = String(paidOn).slice(0, 7);
  const dues = db
    .prepare("SELECT * FROM dues WHERE user_id = ? AND member_id = ? AND status <> 'lunas' ORDER BY period")
    .all(userId, memberId);

  let remaining = amount;
  for (const due of dues) {
    if (remaining <= 0) break;
    const paid = db
      .prepare('SELECT COALESCE(SUM(amount),0) AS total FROM member_payments WHERE due_id = ?')
      .get(due.id).total;
    const gap = due.amount - paid;
    if (gap <= 0) continue;
    const portion = Math.min(gap, remaining);
    db.prepare(
      `INSERT INTO member_payments (member_id, amount, transfer_via, paid_on, note, due_id, period)
       VALUES (?,?,?,?,?,?,?)`
    ).run(memberId, portion, 'Transfer via Bank Jago', paidOn, 'Dicatat dari halaman kas', due.id, due.period);
    remaining -= portion;
    refreshDuesStatus(due.id);
  }
}