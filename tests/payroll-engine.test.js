'use strict';
// محرك المرتبات (computeMonth) بقاعدة وهمية: أجر اليوم ÷ أيام الشهر، معامل شرائح التأخير، الإيقاف، وربط الموظف بموعد العمل
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ST = { today: '2026-12-15', att: [], cfg: [], adj: [] };
const fakeDb = {
  all: async (sql) => (/FROM attendance WHERE user_id/.test(sql) ? ST.att : /FROM adjustments/.test(sql) ? ST.adj : /FROM config_items/.test(sql) ? ST.cfg : /FROM requests/.test(sql) ? ST.reqs || [] : []),
  get: async () => ({ d: null }), run: async () => ({ rowCount: 1 }),
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/bootstrap.js', { tzParts: () => ({ date: ST.today, minutes: 12 * 60 }), settings: async () => ({}) });
const { computeMonth, getPolicyCtx, invalidatePolicyCtx, policiesFor, scheduleOf } = require('../src/payroll-engine');

const SETTINGS = { weekend_days: '5,6', late_factor: '1', absence_factor: '1', overtime_factor: '2', overtime_minute_rate: '0', penalty_basis: 'total' };
const USER = { id: 1, name: 'موظف', base_salary: 4000, allowances: 2000, shift_start: '09:00', shift_end: '17:00', hire_date: '2020-01-01', active: 1, is_admin: 0 };
const POLICY = { id: 1, kind: 'penalty_policy', name: 'سياسة', active: 1, data: JSON.stringify({ grace: 10, early_grace: 0, late_on: true, early_on: false, partial_on: false, absence_factor: 1, early_factor: 1, late_method: 'minutes', partial_kind: 'day_fraction', partial_value: 0, tiers: [{ from: 11, to: 30, kind: 'minutes', value: 2 }, { from: 31, to: null, kind: 'minutes', value: 3 }] }) };
const SCHED = (id, penalty_id, extra = {}) => ({ id, kind: 'schedule', name: 'موعد ' + id, active: 1, data: JSON.stringify({ start: '09:00', end: '17:00', penalty_id, ...extra }) });

const workdays = (month, skip = []) => {
  const [y, m] = month.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate(), out = [];
  for (let d = 1; d <= n; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`, dow = new Date(date + 'T00:00:00Z').getUTCDay();
    if (dow === 5 || dow === 6 || skip.includes(date)) continue;
    out.push({ date, check_in: `${date}T07:00:00.000Z`, check_out: `${date}T15:00:00.000Z`, late_minutes: 0, early_minutes: 0 });
  }
  return out;
};
const reset = (o = {}) => { invalidatePolicyCtx(); Object.assign(ST, { today: '2026-12-15', att: [], cfg: [POLICY, SCHED(10, 1)], adj: [] }, o); };

test('الشهر المنتهي = المرتب كامل، وأجر اليوم = الإجمالي ÷ أيام الشهر (30 يوم)', async () => {
  reset({ today: '2026-12-15', att: workdays('2026-11') });
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  assert.equal(r.wage_days, 30); assert.equal(r.accrued_days, 30);
  assert.equal(r.gross, 6000); assert.equal(r.net, 6000); assert.equal(r.absent_days, 0);
  assert.ok(Math.abs(r.daily_rate - 200) < 1e-9);
});

test('فبراير 28 يوم: أجر اليوم 6000÷28 وخصم الغياب بيستخدمه، والمرتب الكامل يفضل 6000', async () => {
  const skip = '2027-02-10';
  reset({ today: '2027-03-10', att: workdays('2027-02', [skip]) });
  const r = await computeMonth(USER, '2027-02', SETTINGS, []);
  assert.equal(r.wage_days, 28); assert.equal(r.gross, 6000);
  assert.equal(r.absent_days, 1);
  assert.equal(r.absence_deduction, Math.round((6000 / 28) * 100) / 100); // 214.29 بدل 200
  assert.equal(r.net, Math.round((6000 - 6000 / 28) * 100) / 100);
});

test('الوضع «ثابت 30»: يرجع للحساب القديم حتى في الشهر اللي 31 يوم', async () => {
  const skip = '2026-12-09';
  reset({ today: '2027-01-05', att: workdays('2026-12', [skip]) });
  const r = await computeMonth(USER, '2026-12', { ...SETTINGS, wage_days_mode: 'fixed', wage_days_fixed: '30' }, []);
  assert.equal(r.wage_days, 30); assert.equal(r.accrued_days, 30); assert.equal(r.gross, 6000);
  assert.equal(r.absence_deduction, 200);
});

test('مثال التأخير: بعد السماحية دقيقة واحدة × معامل 2 = خصم دقيقتين من أجر الدقيقة', async () => {
  const att = workdays('2026-11'); att[3].late_minutes = 11; // السماحية 10 ← الدقيقة 11 = أول دقيقة بعد السماحية (الشريحة 11–30 معامل 2)
  reset({ att });
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  const minute = 6000 / 30 / 8 / 60;           // أجر الدقيقة من إجمالي المرتب
  assert.equal(r.late_deduction, Math.round(2 * minute * 100) / 100);
  assert.equal(r.late_days, 1);
});

test('الشريحة اللي وقع فيها التأخير بتحدد المعامل: 35 دقيقة (بعد سماحية 10) = 25 × 3 (مش تراكمي)', async () => {
  const att = workdays('2026-11'); att[0].late_minutes = 35;
  reset({ att });
  const r = await computeMonth(USER, '2026-11', SETTINGS, []);
  const minute = 6000 / 30 / 8 / 60;
  assert.equal(r.late_deduction, Math.round(25 * 3 * minute * 100) / 100);
});

test('داخل السماحية (10 دقايق) مفيش خصم', async () => {
  const att = workdays('2026-11'); att[2].late_minutes = 10;
  reset({ att });
  assert.equal((await computeMonth(USER, '2026-11', SETTINGS, [])).late_deduction, 0);
});

test('موظف موقوف في نص شهر فات: بياخد الأيام لحد الإيقاف بس (مش الشهر كامل)', async () => {
  reset({ att: workdays('2026-11').filter((a) => a.date <= '2026-11-10') });
  const r = await computeMonth({ ...USER, active: 0, suspended_at: '2026-11-10' }, '2026-11', SETTINGS, []);
  assert.equal(r.accrued_days, 10); assert.equal(r.gross, 2000); assert.equal(r.absent_days, 0);
});

test('موظف اتعيّن في نص الشهر: الأيام من تاريخ التعيين × أجر اليوم', async () => {
  reset({ today: '2027-01-05', att: workdays('2026-12').filter((a) => a.date >= '2026-12-11') });
  const r = await computeMonth({ ...USER, hire_date: '2026-12-11' }, '2026-12', SETTINGS, []);
  assert.equal(r.accrued_days, 21);                         // من 11 لـ 31
  assert.equal(r.gross, Math.round(6000 / 31 * 21 * 100) / 100);
});

test('ربط الموظف بموعد العمل بالـ id: موعدين بنفس الأوقات وسياسات مختلفة', async () => {
  const P2 = { ...POLICY, id: 2, name: 'سياسة تانية', data: JSON.stringify({ ...JSON.parse(POLICY.data), grace: 3 }) };
  reset({ cfg: [POLICY, P2, SCHED(10, 1), SCHED(11, 2)] });
  const pctx = await getPolicyCtx();
  assert.equal(policiesFor(USER, pctx).pen.id, 1);                            // من غير ربط: المطابقة بالأوقات = أول موعد
  assert.equal(policiesFor({ ...USER, schedule_id: 11 }, pctx).pen.id, 2);     // مربوط بالموعد التاني
  assert.equal(scheduleOf({ ...USER, schedule_id: 11 }, pctx).id, 11);
  assert.equal(scheduleOf({ ...USER, schedule_id: 999 }, pctx).id, 10);        // موعد محذوف: يرجع للمطابقة
});

test('الجزاءات على الأساسي بس (الافتراضي): غياب يوم = الأساسي ÷ 30، والمرتب الكامل لسه الأساسي + البدلات', async () => {
  const skip = '2026-12-09';
  reset({ today: '2027-01-10', att: workdays('2026-12', [skip]) });
  const { penalty_basis, ...S } = SETTINGS; // من غير إعداد = الأساسي
  const r = await computeMonth(USER, '2026-12', S, []);
  assert.equal(r.gross, 6000); assert.equal(r.absent_days, 1);
  assert.equal(r.absence_deduction, Math.round((4000 / 30) * 100) / 100); // الأساسي 4000 ÷ 30 (ثابت)
  const t = await computeMonth(USER, '2026-12', SETTINGS, []); // penalty_basis = total
  assert.equal(t.absence_deduction, Math.round((6000 / 31) * 100) / 100);
});
test('آخر يوم في الشهر: الأساسي والبدلات كاملين من أول اليوم، وقبله لسه بالأيام', async () => {
  const user = { ...USER, base_salary: 3000, allowances: 1000 };
  reset({ today: '2026-12-31', att: workdays('2026-12', ['2026-12-31']) });
  const last = await computeMonth(user, '2026-12', SETTINGS, []);
  assert.equal(last.accrued_basic, 3000); assert.equal(last.accrued_allowances, 1000);
  reset({ today: '2027-02-28', att: workdays('2027-02', ['2027-02-28']) });
  const feb = await computeMonth(user, '2027-02', { ...SETTINGS, wage_days_mode: 'fixed', wage_days_fixed: 30 }, []);
  assert.equal(feb.accrued_basic, 3000); assert.equal(feb.accrued_allowances, 1000);
  reset({ today: '2026-12-27', att: workdays('2026-12', ['2026-12-27']) });
  const before = await computeMonth(user, '2026-12', SETTINGS, []);
  assert.ok(before.accrued_basic < 3000);
});

test('يوم اتعدّل لإجازة مدفوعة أو عطلة: من غير خصم. إجازة غير مدفوعة: خصم يوم واحد', async () => {
  const day = '2026-11-10', att = workdays('2026-11', [day]);
  for (const [type, cut] of [['annual_leave', 0], ['day_off', 0], ['day_holiday', 0], ['unpaid_leave', 200]]) {
    reset({ today: '2026-12-15', att, reqs: [{ type, from_date: day, to_date: day, hours: 0 }] });
    const r = await computeMonth(USER, '2026-11', SETTINGS, []);
    assert.equal(r.net, 6000 - cut, type);
    assert.equal(r.absent_days, 0, type);
  }
});
