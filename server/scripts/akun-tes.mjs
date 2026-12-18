#!/usr/bin/env node
/**
 * Menyiapkan akun khusus pengujian (test@example.com).
 *
 * Dijalankan otomatis oleh `npm test`. Dipakai juga skrip test yang memakai
 * basis data sementara, lewat helper-akun-tes.mjs.
 *
 *   npm run akun:tes
 */

import db from '../src/db.js';
import { pastikanAkunTes, EMAIL_TES } from './helper-akun-tes.mjs';

const dibuat = pastikanAkunTes(db);
console.log(`Akun tes ${dibuat.email} siap (id ${dibuat.id}).`);

db.close();