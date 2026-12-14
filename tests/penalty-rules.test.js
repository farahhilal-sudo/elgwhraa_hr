'use strict';
// قواعد الجزاءات: الشرائح، ما بعد آخر نطاق، التكرار، الموافقة، والغياب (وحدة نقية + computeMonth)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const R = require('../src/penalty-rules');

const RATES = { dailyRate: 200, hourlyRate: 25 };
const r2 = (x) => Math.round(x * 100) / 100;

test('tierCharge: دقائق التأخير بعد السماحية × أجر الساعة × معامل الشريحة، وساعات وجزء يوم ومبلغ ثابت', () => {
  const t = [{ from: 11, to: 30, kind: 'minutes', value: 2 }];
  assert.equal(R.tierCharge(t, 30, 200, 25, 'none', 10).amount, (20 / 60) * 25 * 2); // سماحية 10 ← 20 دقيقة بعدها
  assert.equal(R.tierCharge(t, 45, 200, 25, 'none', 10).amount, (20 / 60) * 25 * 2); // بعد آخر نطاق: القديم مفيش جزاء إضافي
  assert.equal(R.tierCharge(t, 45, 200, 25, 'last', 10).amount, (35 / 60) * 25 * 2);  // يكمل بجزاء آخر نطاق
  assert.deepEqual(R.tierCharge(t, 45, 200, 25, 'absent').beyond, true);
  assert.equal(R.tierCharge(t, 30, 200, 25, 'absent').beyond, false);
  const p = [{ from: 1, to: 15, kind: 'hours', value: 1 }, { from: 16, to: 45, kind: 'day_fraction', value: 0.5 }, { from: 46, to: null, kind: 'fixed', value: 99 }];
  assert.equal(R.tierCharge(p, 10, 200, 25).amount, 25);
  assert.equal(R.tierCharge(p, 20, 200, 25).amount, 100);
  assert.equal(R.tierCharge(p, 60, 200, 25).amount, 99);
});

test('الانصراف المبكر القديم (معامل واحد) = شريحة دقائق مفتوحة بنفس المبلغ', () => {
  assert.equal(R.earlyCharge({ early_factor: 1.5 }, 30, 200, 25).amount, (30 / 60) * 25 * 1.5);
});

test('repMult والعدّاد: الجزاء بيتضاعف من المرة المحددة، والملغي ما بيتعدّش لو rank', () => {
  const rep = [{ from: 2, mult: 1.5 }, { from: 4, mult: 2 }];
  assert.deepEqual([1, 2, 3, 4, 9].map((n) => R.repMult(rep, n)), [1, 1.5, 1.5, 2, 2]);
  const occ = R.occurrences();
  const f = (applied) => ({ applied });
  const cfg = { approval: false, rank: true, rep, occ, key: 'k', base: 100, daily: 200, hourly: 25 };
  assert.equal(R.settle({ ...cfg, f: undefined }).amount, 100);
  assert.equal(R.settle({ ...cfg, f: f(0) }).charged, false); // ملغي: ما اتعدّش
  assert.equal(R.settle({ ...cfg, f: undefined }).amount, 150); // ده لسه التاني
  assert.equal(R.settle({ ...cfg, f: undefined }).amount, 150);
  assert.equal(R.settle({ ...cfg, f: undefined }).amount, 200);
  const occ2 = R.occurrences(), cfg2 = { ...cfg, occ: occ2, rank: false };
  R.settle({ ...cfg2, f: f(0) }); // rank=false: الملغي بيتعدّ
  assert.equal(R.settle({ ...cfg2, f: undefined }).amount, 150);
});

test('الموافقة: من غير فلاج الجزاء معلّق (مبلغه 0 وقيمته المتوقعة ظاهرة)، ومعاه applied=1 بيتحسب', () => {
  const base = { approval: true, rank: true, rep: [], occ: R.occurrences(), key: 'a', base: 100, daily: 200, hourly: 25 };
  const p = R.settle({ ...base, f: undefined });
  assert.equal(p.pending, true); assert.equal(p.amount, 0); assert.equal(p.would, 100);
  assert.equal(R.settle({ ...base, f: { applied: 1 } }).amount, 100);
  assert.equal(R.settle({ ...base, f: { applied: 0 } }).pending, false);
});

test('absentDay: معامل 3 أيام × أجر اليوم، وتكرار الغياب، وتعطيل الغياب', () => {
  const pen = { absence_on: true, absence_factor: 3, rep_absent: [{ from: 2, mult: 2 }] };
  const occ = R.occurrences(), c = { rates: RATES, occ, uid: 1, ym: '2027-01' };
  assert.equal(R.absentDay(pen, {}, c).amount, 600);
  assert.equal(R.absentDay(pen, {}, c).amount, 1200);
  assert.equal(R.absentDay({ ...pen, absence_on: false }, {}, c).off, true);
  // من غير سياسة: من الإعدادات العامة
  const g = R.absentDay(null, { absence_factor: '1', absence_rep: '[{"from":2,"mult":3}]' }, { ...c, occ: R.occurrences() });
  assert.equal(g.amount, 200);
});

test('presentDay: تأخير بعد السماحية، وتجاوز آخر نطاق = غياب بمعامل الغياب', () => {
  const pen = { grace: 10, late_on: true, tiers: [{ from: 11, to: 540, kind: 'minutes', value: 2 }], late_over: 'absent', absence_on: true, absence_factor: 3, early_on: true, early_tiers: [{ from: 1, to: 540, kind: 'minutes', value: 3 }], early_over: 'absent' };
  const mk = (late, early) => R.presentDay(pen, { st: {}, flags: {}, late, early, rates: RATES, occ: R.occurrences(), uid: 1, ym: '2027-01' });
  assert.equal(mk(10, 0).late, null); // جوه السماحية
  assert.equal(r2(mk(30, 0).late.amount), r2((20 / 60) * 25 * 2));
  const big = mk(600, 0).late;
  assert.equal(big.asAbsent, true); assert.equal(big.amount, 600);
  assert.equal(r2(mk(0, 60).early.amount), r2((60 / 60) * 25 * 3));
});

/* ---- computeMonth بسياسة الجوهرة ---- */
const ST = { today: '2027-03-10', att: [], cfg: [] };
const fakeDb = {
  all: async (sql) => (/FROM attendance WHERE user_id/.test(sql) ? ST.att : /FROM config_items/.test(sql) ? ST.cfg : []),
  get: async () => ({ d: null }), run: async () => ({ rowCount: 1 }),
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/bootstrap.js', { tzParts: () => ({ date: ST.today, minutes: ST.minutes || 12 * 60 }), settings: async () => ({}) });
const { computeMonth, invalidatePolicyCtx } = require('../src/payroll-engine');
const USER = { id: 1, name: 'موظف', base_salary: 4000, allowances: 2000, shift_start: '09:00', shift_end: '17:00', hire_date: '2020-01-01', active: 1, is_admin: 0 };
const POL = { grace: 10, early_grace: 0, late_on: true, early_on: true, partial_on: false, absence_on: true, absence_factor: 3, late_method: 'minutes', early_method: 'minutes', late_over: 'absent', early_over: 'absent',
  tiers: [{ from: 11, to: 540, kind: 'minutes', value: 2 }], early_tiers: [{ from: 1, to: 540, kind: 'minutes', value: 3 }], rep_late: [], rep_early: [], rep_absent: [] };
const setup = (pol, att) => { invalidatePolicyCtx(); Object.assign(ST, { att, cfg: [{ id: 1, kind: 'penalty_policy', name: 'p', active: 1, data: JSON.stringify(pol) }, { id: 10, kind: 'schedule', name: 's', active: 1, data: JSON.stringify({ start: '09:00', end: '17:00', penalty_id: 1 }) }] }); };
const day = (date, o = {}) => ({ date, check_in: `${date}T07:00:00.000Z`, check_out: `${date}T15:00:00.000Z`, late_minutes: 0, early_minutes: 0, ...o });
const SETT = { weekend_days: '5,6', penalty_basis: 'total' };

test('computeMonth: سياسة الجوهرة — غياب يوم = 3 أيام، وتأخير 30 دقيقة (20 داخل الشريحة × 2)', async () => {
  // فبراير 2027 (28 يوم): الاثنين 1 غايب، والثلاثاء 2 متأخر 30 دقيقة، والأربعاء 3 انصراف مبكر 60 دقيقة
  setup(POL, [day('2027-02-02', { late_minutes: 30 }), day('2027-02-03', { early_minutes: 60 })]);
  const r = await computeMonth(USER, '2027-02', SETT, []);
  const daily = 6000 / 28, hourly = daily / 8;
  assert.equal(r.absent_days >= 1, true);
  const absentDays = r.absent_days;
  assert.equal(r.absence_deduction, r2(absentDays * 3 * daily));
  assert.equal(r.late_deduction, r2((20 / 60) * hourly * 2 + (60 / 60) * hourly * 3));
});

test('computeMonth: تأخير أكبر من 540 دقيقة بيتحسب غياب (3 أيام) بدل جزاء الدقائق', async () => {
  setup(POL, [day('2027-02-02', { late_minutes: 600 })]);
  const base = await computeMonth(USER, '2027-02', SETT, []);
  setup(POL, [day('2027-02-02')]);
  const none = await computeMonth(USER, '2027-02', SETT, []);
  assert.ok(Math.abs(base.absence_deduction - none.absence_deduction - 3 * 6000 / 28) < 0.02);
  assert.equal(base.late_deduction, 0);
});

test('computeMonth: تكرار الغياب + الموافقة', async () => {
  const att = [];
  setup({ ...POL, absence_factor: 1, rep_absent: [{ from: 2, mult: 2 }] }, att);
  const r = await computeMonth(USER, '2027-02', SETT, []);
  const n = r.absent_days, daily = 6000 / 28;
  assert.equal(r.absence_deduction, r2(daily * (1 + 2 * (n - 1)))); // أول غياب × 1 والباقي × 2
  setup({ ...POL, absence_factor: 1, require_approval: true }, att);
  const p = await computeMonth(USER, '2027-02', SETT, []);
  assert.equal(p.absence_deduction, 0); // لسه ما اتوافقش عليه
  assert.equal(p.absent_days, n);
});

test('مرتب دعاء (مرجع مواريد): أساسي 3000 + بدل 1000 — الاستحقاق ÷ 31 والجزاءات على الأساسي ÷ 30', async () => {
  ST.today = '2026-12-09'; ST.minutes = 18 * 60; // بعد نهاية الوردية: اليوم بيتحسب
  const U = { ...USER, base_salary: 3000, allowances: 1000 };
  const P = { ...POL, grace: 0, tiers: [{ from: 1, to: 540, kind: 'minutes', value: 1 }], absence_factor: 1 };
  // ديسمبر 2026: الجمعة 4 إجازة. حضور 1،3،7،8 (تأخير 6 و10 دقايق) — غياب 2،5،6
  setup(P, [day('2026-12-01'), day('2026-12-03', { late_minutes: 6 }), day('2026-12-07', { late_minutes: 10 }), day('2026-12-08')]);
  const r = await computeMonth(U, '2026-12', { weekend_days: '5' }, []);
  ST.minutes = 0;
  assert.equal(r.accrued_basic, 870.97); assert.equal(r.accrued_allowances, 290.32); assert.equal(r.gross, 1161.29);
  assert.equal(r.absent_days, 3); assert.equal(r.absence_deduction, 300); // 3 × (3000 ÷ 30)
  assert.equal(r.late_deduction, 3.33);                                    // 6د = 1.25 + 10د = 2.08 (أجر الدقيقة 0.2083)
  assert.equal(r.net, r2(1161.29 - 303.33));
});

test('tierCharge (زي موارد): معامل الشريحة × كل دقائق التأخير بعد السماحية، مش الدقائق اللي جوه الشريحة بس', () => {
  // موارد: 0-20 ×2، 21-50 ×2.5 محسوبة من آخر موعد حضور؛ في الجوهرة بنزوّد السماحية (10) على الحدود
  const t = [{ from: 11, to: 30, kind: 'minutes', value: 2 }, { from: 31, to: 60, kind: 'minutes', value: 2.5 }];
  const mins = (m) => R.tierCharge(t, m, 0, 60, 'absent', 10).amount; // أجر ساعة 60 = جنيه للدقيقة
  assert.equal(mins(23), 26);                 // 13 × 2
  assert.equal(mins(46), 90);                 // 36 × 2.5 (مش 20×2 + 16×2.5)
  assert.equal(mins(35), 62.5);               // 25 × 2.5
  assert.equal(mins(10), 0);                  // جوه السماحية
  assert.equal(R.tierCharge(t, 61, 0, 60, 'absent', 10).beyond, true);
});

test('أساس الجزاءات بحد أقصى (زي موارد): أساسي 4000 + بدل 3000 والحد 3000 ← الدقيقة 0.2083', () => {
  const { userRates } = require('../src/pay-rates');
  const u = { base_salary: 4000, allowances: 3000 };
  const r = userRates(u, '2026-12', { penalty_base_cap: '3000' }, 8);
  assert.equal(Math.round(r.penHourlyRate / 60 * 10000) / 10000, 0.2083);
  const amt = (q) => Math.round(q * (r.penHourlyRate / 60) * 100) / 100;
  assert.deepEqual([amt(12), amt(36), amt(6), amt(34)], [2.5, 7.5, 1.25, 7.08]);
  assert.equal(Math.round(userRates(u, '2026-12', {}, 8).penHourlyRate / 60 * 10000) / 10000, 0.2778);
  assert.equal(userRates({ base_salary: 2400, allowances: 0 }, '2026-12', { penalty_base_cap: '3000' }, 8).penDailyRate, 80);
});