'use strict';
// «بدون تسجيل انصراف» (انصراف ناقص): لازم يظهر في قايمة الجزاءات ويتحكم فيه الإعفاء/التعديل، وكشف المرتب بيحترمهم
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ST = { today: '2026-12-15', att: [], cfg: [], flags: [] };
const fakeDb = {
  all: async (sql) => (/FROM attendance WHERE user_id/.test(sql) ? ST.att : /FROM config_items/.test(sql) ? ST.cfg : /FROM penalty_flags/.test(sql) ? ST.flags : []),
  get: async () => ({ d: null }), run: async () => ({ rowCount: 1 }),
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/bootstrap.js', { tzParts: () => ({ date: ST.today, minutes: 12 * 60 }), settings: async () => ({}) });
const { computeMonth, invalidatePolicyCtx, scheduleFacts, getPolicyCtx } = require('../src/payroll-engine');
const R = require('../src/penalty-rules');

const SETTINGS = { weekend_days: '5,6', late_factor: '1', absence_factor: '1', overtime_factor: '2', overtime_minute_rate: '0', penalty_basis: 'total' };
const USER = { id: 1, name: 'موظف', base_salary: 4000, allowances: 2000, shift_start: '09:00', shift_end: '17:00', hire_date: '2020-01-01', active: 1, is_admin: 0 };
const POLICY = { id: 1, kind: 'penalty_policy', name: 'سياسة', active: 1, data: JSON.stringify({ grace: 10, early_grace: 0, late_on: true, early_on: false, partial_on: true, partial_kind: 'day_fraction', partial_value: 0.5, absence_on: true, absence_factor: 1, late_method: 'minutes', tiers: [{ from: 11, to: null, kind: 'minutes', value: 2 }] }) };
const SCHED = (extra = {}) => ({ id: 10, kind: 'schedule', name: 'موعد', active: 1, data: JSON.stringify({ start: '09:00', end: '17:00', penalty_id: 1, ...extra }) });
const workdays = (month) => {
  const [y, m] = month.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), out = [];
  for (let d = 1; d <= n; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`, dow = new Date(date + 'T00:00:00Z').getUTCDay();
    if (dow === 5 || dow === 6) continue;
    out.push({ date, check_in: `${date}T07:00:00.000Z`, check_out: `${date}T15:00:00.000Z`, late_minutes: 0, early_minutes: 0 });
  }
  return out;
};
const setup = (flags = []) => {
  invalidatePolicyCtx();
  const att = workdays('2026-11'); att[5].check_out = null; // يوم نسي فيه الانصراف
  Object.assign(ST, { att, cfg: [POLICY, SCHED()], flags: flags.map((f) => ({ date: att[5].date, kind: 'partial', ...f })) });
  return att[5].date;
};

test('انصراف ناقص بدون إعفاء: 0.5 يوم × أجر اليوم (200) = 100 داخل خصم التأخير', async () => {
  setup();
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  assert.equal(r.late_deduction, 100); assert.equal(r.partial_days, 1);
});
test('إعفاء الانصراف الناقص من نافذة الجزاءات (applied=0) ← مش بيتخصم من المرتب', async () => {
  setup([{ applied: 0 }]);
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  assert.equal(r.late_deduction, 0); assert.equal(r.partial_days, 0);
});
test('تعديل الانصراف الناقص يدوي (30 جنيه) ← المرتب بيخصم 30', async () => {
  setup([{ applied: 1, ov_value: 30, ov_unit: 'fixed' }]);
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  assert.equal(r.late_deduction, 30);
});
test('partialDay: نفس القيمة اللي بتظهر في القايمة (value × أجر اليوم) ومتطابقة مع المرتب', () => {
  const pen = JSON.parse(POLICY.data), rates = { dailyRate: 200, hourlyRate: 25 };
  const pd = R.partialDay(pen, { f: null, rates, occ: R.occurrences(), uid: 1, ym: '2026-11' });
  assert.equal(pd.on, true); assert.equal(pd.amount, 100); assert.equal(pd.value, 0.5); assert.equal(pd.unit, 'days');
  assert.equal(R.partialDay({ partial_on: false }, { f: null, rates, occ: R.occurrences(), uid: 1, ym: 'x' }).on, false);
});
test('scheduleFacts: الاستراحة غير المدفوعة بتقلل ساعات الوردية (أجر الدقيقة) بنفس الطريقة في كل الشاشات', async () => {
  invalidatePolicyCtx(); ST.cfg = [POLICY, SCHED({ break_override: true, brk: 60 })]; ST.att = [];
  const pctx = await getPolicyCtx();
  assert.equal(scheduleFacts(USER, pctx).shiftHours, 7);          // 8 ساعات - ساعة استراحة
  invalidatePolicyCtx(); ST.cfg = [POLICY, SCHED()];
  assert.equal(scheduleFacts(USER, await getPolicyCtx()).shiftHours, 8);
});

test('قايمة الجزاءات زي موارد: بيانات الشريحة (رقمها ونوعها) بتوصل مع التأخير ودقايق الراتب = دقايق بعد السماحية × المعامل', () => {
  const pen = { grace: 10, late_on: true, late_over: 'absent', tiers: [{ from: 11, to: 30, kind: 'minutes', value: 2 }, { from: 31, to: 60, kind: 'minutes', value: 2.5 }] };
  const rates = { dailyRate: 100, hourlyRate: 100 / 9 };
  const ev = R.presentDay(pen, { st: {}, flags: {}, late: 34, early: 0, rates, occ: R.occurrences(), uid: 1, ym: '2026-12' });
  assert.equal(ev.late.tier.index, 2); assert.equal(ev.late.tier.kind, 'minutes');
  assert.equal(ev.late.tier.penMinutes, 60);                                  // (34-10) × 2.5
  assert.equal(Math.round(ev.late.would / (rates.hourlyRate / 60) * 100) / 100, 60); // الكمية المعروضة
  assert.equal(Math.round(ev.late.would * 100) / 100, 11.11);                 // زي موارد: 60 دقيقة = 11.11
});