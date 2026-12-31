'use strict';
// «تصفية الشهر»: حساب الشهر كأنه اتقفل النهارده (30 ديسمبر)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ST = { reqs: [], loans: [] };
const fakeDb = {
  all: async (sql) => (/FROM requests/.test(sql) ? ST.reqs : /FROM loans/.test(sql) ? ST.loans : []),
  get: async () => ({ d: null }), run: async () => ({ rowCount: 1 }),
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/bootstrap.js', { tzParts: () => ({ date: '2026-12-30', minutes: 12 * 60 }), settings: async () => ({}) });
const { computeMonth } = require('../src/payroll-engine');

const SETTINGS = { weekend_days: '5,6' };
const USER = { id: 1, name: 'موظف', base_salary: 3100, allowances: 0, shift_start: '09:00', shift_end: '17:00', hire_date: '2020-01-01', active: 1, is_admin: 0 };
const run = (close) => computeMonth(USER, '2026-12', SETTINGS, [], { close });
const leave = (date) => ({ type: 'unpaid_leave', from_date: date, to_date: date });

test('التصفية بتضيف باقي أيام الشهر كاملة', async () => {
  Object.assign(ST, { reqs: [], loans: [] });
  assert.equal((await run(false)).accrued_days, 29);
  const r = await run(true);
  assert.equal(r.accrued_days, 31); assert.equal(r.accrued_basic, 3100);
});
test('التصفية بتخصم إجازة بدون مرتب بكرا', async () => {
  Object.assign(ST, { reqs: [leave('2026-12-31')], loans: [] });
  assert.equal((await run(false)).unpaid_deduction, 0);
  assert.equal((await run(true)).unpaid_deduction, 100);
});
test('التصفية بتخصم قسط القرض المستحق آخر الشهر', async () => {
  Object.assign(ST, { reqs: [], loans: [{ id: 1, name: 'قرض', amount: 600, installments: 2, start_month: '2026-12', status: 'active' }] });
  assert.equal((await run(false)).loan_deduction, 0);
  assert.equal((await run(true)).loan_deduction, 300);
});
