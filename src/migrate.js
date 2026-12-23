'use strict';
/* src/migrate.js — نقل كل البيانات من القاعدة القديمة (MIGRATE_FROM) للجديدة (DATABASE_URL) مرة واحدة */
const { Pool } = require('pg');
const { pool } = require('./db');

const q = (n) => '"' + n.replace(/"/g, '""') + '"';
const names = async (c) => (await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")).rows.map((r) => r.tablename);
const columns = async (c, t) => (await c.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [t])).rows.map((r) => r.column_name);

const openPool = (url) => {
  const isLocal = /@(localhost|127\.0\.0\.1)(:|\/|$)/.test(url);
  return new Pool({ connectionString: url, ssl: isLocal || /sslmode=/.test(url) ? undefined : true, max: 2, connectionTimeoutMillis: 20000 });
};

// نسخ كل الجداول من قاعدة لقاعدة. skip: جداول بتتساب فاضية. finish: أوامر أخيرة جوه نفس العملية
async function copyDb(srcPool, dstPool, { skip = [], finish } = {}) {
  const src = await srcPool.connect();
  let dst;
  try {
    dst = await dstPool.connect();
    // لقطة ثابتة من القديمة، وكل الكتابة في الجديدة في عملية واحدة: يا كله يا ولا حاجة
    await src.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await dst.query('BEGIN');
    const have = new Set(await names(dst));
    const tables = (await names(src)).filter((t) => t !== 'live_locations'); // جدول التتبع القديم مش بيتنقل
    const missing = tables.filter((t) => !have.has(t));
    if (missing.length) throw new Error('جداول في القديمة مش موجودة في الجديدة: ' + missing.join(', '));

    // الترتيب: الجدول الأب قبل الجدول اللي بيشاور عليه
    const fks = (await dst.query("SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_class p ON p.oid=k.confrelid WHERE k.contype='f'")).rows;
    const order = [], seen = new Set();
    const visit = (t) => { if (seen.has(t)) return; seen.add(t); fks.filter((f) => f.child === t).forEach((f) => visit(f.parent)); order.push(t); };
    tables.forEach(visit);

    await dst.query(`TRUNCATE ${order.map(q).join(', ')} CASCADE`);
    for (const t of order) {
      if (skip.includes(t)) continue;
      const target = new Set(await columns(dst, t));
      const cols = await columns(src, t);
      const lost = cols.filter((c) => !target.has(c));
      if (lost.length) throw new Error(`أعمدة ناقصة في ${t}: ${lost.join(', ')}`);
      const list = cols.map(q).join(',');
      await src.query(`DECLARE mig NO SCROLL CURSOR FOR SELECT ${list} FROM ${q(t)}`);
      let total = 0;
      for (;;) {
        const { rows } = await src.query('FETCH 200 FROM mig');
        if (!rows.length) break;
        const values = [];
        const marks = rows.map((r) => '(' + cols.map((c) => { values.push(r[c]); return '$' + values.length; }).join(',') + ')');
        await dst.query(`INSERT INTO ${q(t)} (${list}) VALUES ${marks.join(',')}`, values);
        total += rows.length;
      }
      await src.query('CLOSE mig');
      if (cols.includes('id')) await dst.query(`SELECT setval(pg_get_serial_sequence($1,'id'), COALESCE(MAX(id),1), COUNT(*)>0) FROM ${q(t)}`, [t]);
      if (total) console.log(`نقل ${t}: ${total} سجل`);
    }
    if (finish) await finish(dst);
    await dst.query('COMMIT');
  } catch (e) {
    if (dst) await dst.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await src.query('ROLLBACK').catch(() => {});
    src.release(); if (dst) dst.release();
  }
}

async function migrate(from) {
  if ((await pool.query("SELECT 1 FROM settings WHERE key='migrated_v1'")).rows.length) {
    console.log('النقل اتعمل قبل كده. امسح المتغير MIGRATE_FROM.');
    return;
  }
  const busy = (await pool.query('SELECT (SELECT COUNT(*) FROM users)::int AS u, (SELECT COUNT(*) FROM attendance)::int AS a')).rows[0];
  if (busy.u > 1 || busy.a > 0) throw new Error('القاعدة الجديدة فيها بيانات بالفعل، اتلغى النقل عشان متتمسحش');

  const oldPool = openPool(from);
  try {
    await copyDb(oldPool, pool, { finish: (dst) => dst.query("INSERT INTO settings(key,value) VALUES('migrated_v1','1') ON CONFLICT(key) DO NOTHING") });
    console.log('✅ النقل خلص بنجاح. امسح المتغير MIGRATE_FROM دلوقتي.');
  } finally { await oldPool.end(); }
}
module.exports = { copyDb, migrate, openPool };
