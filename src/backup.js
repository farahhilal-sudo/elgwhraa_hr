'use strict';
/* src/backup.js — نسخة احتياطية من DATABASE_URL على BACKUP_URL (مرة كل يوم مع استخدام النظام)
 * صور البصمة مش بتتنسخ (كبيرة وبتستهلك نقل بيانات) إلا لو BACKUP_PHOTOS=1.
 * الحماية: كل ما قاعدة احتياطية تبقى هي الأساسية رقم "الجيل" بتاعها بيزيد، وممنوع قاعدة بجيل أقدم تمسح أحدث. */
const { db, pool } = require('./db');
const { applySchema } = require('./bootstrap');
const { copyDb, openPool } = require('./migrate');

const setting = async (p, key) => (await p.query('SELECT value FROM settings WHERE key=$1', [key])).rows[0]?.value;
const put = (p, k, v) => p.query('INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, v]);
const address = (url) => { const u = new URL(url); return u.hostname.replace('-pooler', '') + ':' + (u.port || 5432) + u.pathname; };

// لو القاعدة دي كانت نسخة احتياطية وبقت هي الأساسية: جيل جديد
async function promoteIfBackup() {
  if (!(await setting(pool, 'backup_taken_at'))) return;
  await put(pool, 'db_epoch', String(Number(await setting(pool, 'db_epoch') || 0) + 1));
  await db.run("DELETE FROM settings WHERE key IN ('backup_taken_at','last_backup_at')");
  console.log('القاعدة الاحتياطية بقت هي الأساسية');
}

let running = false;
async function backupIfDue() {
  const url = process.env.BACKUP_URL;
  if (!url || running) return;
  if (address(url) === address(process.env.DATABASE_URL)) return console.log('النسخ الاحتياطي متوقف: BACKUP_URL هو نفسه DATABASE_URL');
  const hours = Number(process.env.BACKUP_HOURS) || 24;
  const last = await setting(pool, 'last_backup_at');
  if (last && Date.now() - Date.parse(last) < hours * 3600 * 1000) return;
  running = true;
  const target = openPool(url);
  try {
    await applySchema(target);
    const mine = Number(await setting(pool, 'db_epoch') || 0);
    const theirs = Number(await setting(target, 'db_epoch') || 0);
    if (theirs > mine) throw new Error('القاعدة اللي في BACKUP_URL فيها بيانات أحدث من الأساسية، مش هتتمسح');
    const isBackup = await setting(target, 'backup_taken_at');
    const n = (await target.query('SELECT (SELECT COUNT(*) FROM users)::int AS u, (SELECT COUNT(*) FROM attendance)::int AS a')).rows[0];
    if (!isBackup && theirs === mine && (n.u > 1 || n.a > 0)) throw new Error('القاعدة اللي في BACKUP_URL فيها بيانات ومش نسخة احتياطية، مش هتتمسح');
    const now = new Date().toISOString();
    await copyDb(pool, target, {
      skip: process.env.BACKUP_PHOTOS === '1' ? [] : ['attendance_photos'],
      finish: (dst) => put(dst, 'backup_taken_at', now),
    });
    await put(pool, 'last_backup_at', now);
    console.log('✅ النسخة الاحتياطية خلصت: ' + now);
  } finally { running = false; await target.end(); }
}
module.exports = { backupIfDue, promoteIfBackup };
