'use strict';
// الإضافي التلقائي: بيتحسب من (وقت الحضور الفعلي + مدة الشفت) — مش من نهاية الشفت الرسمية
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ST = { checkIn: null, ins: null };
const fakeDb = {
  all: async () => [],
  get: async (sql) => (/FROM attendance WHERE user_id/.test(sql) ? (ST.checkIn ? { check_in: ST.checkIn } : null) : null),
  run: async (sql, ...args) => { if (/INSERT INTO requests/.test(sql)) ST.ins = args; return { rowCount: 1 }; },
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
// التوقيت هنا UTC عشان الاختبار يبقى ثابت
stub('src/bootstrap.js', { tzParts: (d) => { const x = d || new Date(); return { date: x.toISOString().slice(0, 10), minutes: x.getUTCHours() * 60 + x.getUTCMinutes() }; }, settings: async () => ({}) });
const { syncAutoOvertime } = require('../src/payroll-engine');

const U = { id: 1, name: 'موظف', shift_start: '09:00', shift_end: '18:00' };
const SET = { weekend_days: '5,6', overtime_auto_approve: '1' };
const DATE = '2026-12-15'; // يوم عادي (الثلاثاء)
const run = async (checkIn, outHM) => {
  ST.checkIn = checkIn; ST.ins = null;
  const [h, m] = outHM.split(':').map(Number);
  const extra = await syncAutoOvertime(U, DATE, h * 60 + m, SET);
  return { extra, hours: ST.ins ? ST.ins[4] : null };
};

test('حضر 9:30 وانصرف 6:15: ساعاته (9) لسه ما خلصتش ← مفيش إضافي', async () => {
  const r = await run('2026-12-15T09:30:00Z', '18:15');
  assert.equal(r.extra, 0); assert.equal(r.hours, null);
});
test('حضر 9:30 وانصرف 6:30 بالظبط ← مفيش إضافي', async () => {
  assert.equal((await run('2026-12-15T09:30:00Z', '18:30')).extra, 0);
});
test('حضر 9:30 وانصرف 6:45: 15 دقيقة إضافي بعد إكمال الـ9 ساعات', async () => {
  const r = await run('2026-12-15T09:30:00Z', '18:45');
  assert.equal(r.extra, 15); assert.equal(r.hours, 15 / 60);
});
test('حضر قبل الشفت 8:30: الحساب من بداية الشفت (نهاية 6:00) فانصراف 6:20 = 20 دقيقة', async () => {
  assert.equal((await run('2026-12-15T08:30:00Z', '18:20')).extra, 20);
});
test('حضر في الميعاد 9:00 وانصرف 6:10 = 10 دقايق (زي الأول)', async () => {
  assert.equal((await run('2026-12-15T09:00:00Z', '18:10')).extra, 10);
});
test('من غير سجل حضور: بيرجع لنهاية الشفت الرسمية', async () => {
  assert.equal((await run(null, '18:10')).extra, 10);
});