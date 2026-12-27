'use strict';
// ملف الإجازة: رصيد + طوارئ + ترحيل/تحويل لمكافأة + قواعد الطلب
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ST = { now: { date: '2026-12-23', minutes: 600 }, cfg: [], reqs: [], users: [], settings: {}, closed: false, adj: [] };
const fakeDb = {
  all: async (sql) => {
    if (/FROM config_items/.test(sql)) return ST.cfg;
    if (/FROM requests WHERE user_id/.test(sql)) return ST.reqs;
    if (/FROM users WHERE active=1/.test(sql)) return ST.users;
    return [];
  },
  get: async () => null,
  run: async (sql, ...args) => {
    if (/INSERT INTO leave_year_close/.test(sql)) { const was = ST.closed; ST.closed = true; return { rowCount: was ? 0 : 1 }; }
    if (/INSERT INTO adjustments/.test(sql)) ST.adj.push(args);
    return { rowCount: 1 };
  },
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/bootstrap.js', { tzParts: () => ST.now, settings: async () => ({ weekend_days: '5,6', leave_start_year: '2026', ...ST.settings }) });
const { invalidatePolicyCtx } = require('../src/payroll-engine');
const L = require('../src/leave-balance');

const TYPES = [{ id: 1, kind: 'leave_type', name: 'إجازات اعتيادية', active: 1, data: '{}' }, { id: 2, kind: 'leave_type', name: 'إجازة مرضية', active: 1, data: '{}' }, { id: 3, kind: 'leave_type', name: 'إجازة طارئة', active: 1, data: '{}' }];
const C = (extra = {}) => ({ track: true, unit: 'days', basis: 'prepaid', repeat: 'yearly', amount: 21, eoy: 'carry', add_after: 0, em_same: true, em_kind: 'prepaid', em_amount: 0, em_repeat: 'yearly', r_count_off: false, r_edges: true, r_deadline: false, r_notice: 48, ...extra });
const PROF = (cfg, extra = {}) => ({ id: 10, kind: 'leave_profile', name: 'دوام كامل', active: 1, data: JSON.stringify({ types: Object.keys(cfg), cfg, annual: 21, sick: 0, emergency: 0, carry: false, ...extra }) });
const U = { id: 1, name: 'موظف', hire_date: '2020-01-01', base_salary: 3000, allowances: 500, leave_profile_id: 10, annual_leave_days: 21 };
const setup = (cfg, { reqs = [], extra = {}, settings = {}, user = {} } = {}) => { invalidatePolicyCtx(); L._resetClose(); ST.cfg = [...TYPES, PROF(cfg, extra)]; ST.reqs = reqs; ST.settings = settings; ST.closed = false; ST.adj = []; return { ...U, ...user }; };
const R = (type, from, to, status = 'approved') => ({ type, from_date: from, to_date: to, status });

test('مدفوع مقدماً سنوي + إضافة الرصيد بعد 31 يوم من بداية السنة', async () => {
  const u = setup({ 1: C({ add_after: 31 }) }, { settings: { leave_start_year: '2027' } });
  assert.equal((await L.balances(u, '2027-01-15')).annual.total, 0);
  assert.equal((await L.balances(u, '2027-02-15')).annual.total, 21);
});
test('تخصيص شهري مدفوع مقدماً: 2 يوم كل شهر ← مارس = 6', async () => {
  const u = setup({ 1: C({ repeat: 'monthly', amount: 2 }) });
  const b = (await L.balances(u, '2026-03-10')).annual;
  assert.equal(b.total, 6); assert.equal(b.full, 24);
});
test('أساس الاستحقاق (تدريجي): 24 يوم/سنة ← في 2 يوليو ≈ 12.03', async () => {
  const u = setup({ 1: C({ basis: 'accrual', amount: 24 }) });
  assert.equal((await L.balances(u, '2026-07-02')).annual.total, 12.03);
});
test('ترحيل نهاية السنة: اللي فاضل من 2026 (21-5) بيتضاف على رصيد 2027', async () => {
  const reqs = [R('annual_leave', '2026-03-01', '2026-03-05')];
  const u = setup({ 1: C({ eoy: 'carry' }) }, { reqs, settings: { leave_start_year: '2026' } });
  const b = (await L.balances(u, '2027-03-01')).annual;
  assert.equal(b.carry, 16); assert.equal(b.total, 37);
});
test('الترحيل مبيتحسبش قبل «بداية ترحيل الأرصدة» (بيانات السنة الحالية ناقصة)', async () => {
  const u = setup({ 1: C({ eoy: 'carry' }) }, { reqs: [R('annual_leave', '2026-03-01', '2026-03-05')], settings: { leave_start_year: '2027' } });
  assert.equal((await L.balances(u, '2027-03-01')).annual.carry, 0);
});
test('تصفير: مفيش ترحيل', async () => {
  const u = setup({ 1: C({ eoy: 'zero' }) });
  assert.equal((await L.balances(u, '2027-03-01')).annual.total, 21);
});
test('العطلات الأسبوعية (جمعة/سبت) مش بتتخصم من الرصيد ما لم يتفعّل «احتساب العطلات ضمن المدة»', async () => {
  const reqs = [R('annual_leave', '2026-12-17', '2026-12-21')]; // خميس → اثنين = 5 أيام تقويمية
  assert.equal((await L.balances(setup({ 1: C() }, { reqs }), '2026-12-23')).annual.used, 3);
  assert.equal((await L.balances(setup({ 1: C({ r_count_off: true }) }, { reqs }), '2026-12-23')).annual.used, 5);
});
test('رصيد الطوارئ من إعدادات الطوارئ جوه الإجازة الاعتيادية (3 أيام) ويتخصم من الطوارئ بس', async () => {
  const reqs = [R('emergency_leave', '2026-12-01', '2026-12-01')];
  const b = await L.balances(setup({ 1: C({ em_amount: 3 }) }, { reqs }), '2026-12-23');
  assert.equal(b.emergency.total, 3); assert.equal(b.emergency.used, 1); assert.equal(b.emergency.remaining, 2); assert.equal(b.annual.used, 0);
});
test('طلب إجازة أكبر من الرصيد المتاح بيترفض برسالة واضحة', async () => {
  const u = setup({ 1: C({ amount: 2, eoy: 'zero' }) });
  const err = await L.checkLeaveRequest(u, 'annual_leave', '2026-12-27', '2026-12-29'); // أحد → ثلاثاء = 3 أيام
  assert.match(err, /المتاح 2 يوم/); assert.match(err, /المطلوب 3 يوم/);
  assert.equal(await L.checkLeaveRequest(u, 'annual_leave', '2026-12-27', '2026-12-28'), null);
});
test('الموعد النهائي: إجازة اعتيادية قبل بدايتها بأقل من 48 ساعة بتترفض (والطارئة لأ)', async () => {
  const u = setup({ 1: C({ r_deadline: true, r_notice: 48, em_amount: 3 }) });
  assert.match(await L.checkLeaveRequest(u, 'annual_leave', '2026-12-24', '2026-12-24'), /48 ساعة/);
  assert.equal(await L.checkLeaveRequest(u, 'annual_leave', '2026-12-30', '2026-12-30'), null);
  assert.equal(await L.checkLeaveRequest(u, 'emergency_leave', '2026-12-24', '2026-12-24'), null);
});
test('بداية/نهاية الإجازة في يوم راحة بتترفض لو الملف مانعها', async () => {
  const u = setup({ 1: C({ r_edges: false }) });
  assert.match(await L.checkLeaveRequest(u, 'annual_leave', '2026-12-25', '2026-12-27'), /يوم راحة أو عطلة/); // الجمعة
});
test('الملف الافتراضي بيتطبق على الموظف من غير ملف', async () => {
  const u = setup({ 1: C({ amount: 9 }) }, { extra: { is_default: true }, user: { leave_profile_id: null } });
  assert.equal((await L.balances(u, '2026-12-23')).annual.total, 9);
});
test('تحويل الرصيد غير المستخدم لمكافأة: 21 يوم × (3000+500) ÷ 26 = 2826.92، ومرة واحدة بس', async () => {
  ST.now = { date: '2027-01-02', minutes: 600 };
  const u = setup({ 1: C({ eoy: 'bonus' }) }, { settings: { leave_start_year: '2026' } }); ST.users = [u];
  assert.equal(await L.closeLeaveYears(), 1);
  assert.equal(ST.adj.length, 1); assert.equal(ST.adj[0][3], 2826.92); assert.equal(ST.adj[0][1], '2027-01');
  L._resetClose(); assert.equal(await L.closeLeaveYears(), 0); assert.equal(ST.adj.length, 1);
  ST.now = { date: '2026-12-23', minutes: 600 };
});
test('إقفال السنة مبيحصلش لسنين قبل «بداية الترحيل»', async () => {
  ST.now = { date: '2027-01-02', minutes: 600 };
  const u = setup({ 1: C({ eoy: 'bonus' }) }, { settings: { leave_start_year: '2027' } }); ST.users = [u];
  assert.equal(await L.closeLeaveYears(), 0); assert.equal(ST.adj.length, 0);
  ST.now = { date: '2026-12-23', minutes: 600 };
});