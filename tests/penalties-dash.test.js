'use strict';
// تاب الجزاءات ولوحة المعلومات: نفس أجر اليوم (÷ أيام الشهر) ونفس مبلغ التأخير زي كشف المرتب
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const USER = { id: 1, name: 'موظف', department: '', job_title: '', base_salary: 4000, allowances: 2000, shift_start: '09:00', shift_end: '17:00', hire_date: '2020-01-01', active: 1, is_admin: 0, pending: 0, location_ids: '[]' };
const POLICY = { id: 1, kind: 'penalty_policy', name: 'سياسة', active: 1, data: JSON.stringify({ grace: 10, late_on: true, early_on: false, absence_factor: 1, late_method: 'minutes', tiers: [{ from: 11, to: 30, kind: 'minutes', value: 2 }] }) };
const SCHED = { id: 10, kind: 'schedule', name: 'موعد', active: 1, data: JSON.stringify({ start: '09:00', end: '17:00', penalty_id: 1 }) };
const ST = { att: [], today: '2027-03-10' };
const fakeDb = {
  all: async (sql) => (/FROM users/.test(sql) ? [USER] : /FROM attendance/.test(sql) ? ST.att : /FROM config_items/.test(sql) ? [POLICY, SCHED] : []),
  get: async () => undefined, run: async () => ({ rowCount: 1 }),
};
const stub = (rel, exports) => { const f = require.resolve(path.join('..', rel)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
stub('src/db.js', { db: fakeDb, pool: {}, NOW: 'now()' });
stub('src/middleware.js', { auth: (q, s, n) => n(), need: () => (q, s, n) => n(), wrap: (f) => f });
stub('src/bootstrap.js', { tzParts: () => ({ date: ST.today, minutes: 12 * 60 }), settings: async () => ({ weekend_days: '5,6', late_factor: '1', absence_factor: '1', overtime_factor: '2', overtime_minute_rate: '0', currency: 'EGP', penalty_basis: 'total' }) });
const routes = {}, app = { get: (p, ...h) => (routes[p] = h.at(-1)), post() {}, put() {}, delete() {} };
require('../routes/attendance-tabs')(app); require('../routes/dashboard')(app);
const call = async (p, query) => { let out; await routes[p]({ query, user: USER }, { json: (o) => (out = o), status() { return this; } }); return out; };

test('تاب الجزاءات: غياب يوم في فبراير (28 يوم) = 6000÷28، وتأخير دقيقة بعد السماحية بمعامل 2', async () => {
  ST.att = [{ user_id: 1, date: '2027-02-09', check_in: '2027-02-09T07:12:00.000Z', check_out: '2027-02-09T15:00:00.000Z', late_minutes: 11, early_minutes: 0 }]; // الاثنين 8 فبراير غايب
  const { rows } = await call('/api/att/penalties', { from: '2027-02-08', to: '2027-02-09' });
  const absent = rows.find((r) => r.kind === 'absent'), late = rows.find((r) => r.kind === 'late');
  assert.equal(absent.amount, Math.round(6000 / 28 * 100) / 100);
  assert.equal(late.amount, Math.round(2 * (6000 / 28 / 8 / 60) * 100) / 100);
});

test('اللوحة /dash/agg: نفس مبلغ الغياب والتأخير زي تاب الجزاءات', async () => {
  const r = (await call('/api/dash/agg', { from: '2027-02-08', to: '2027-02-09' })).users[0];
  assert.equal(r.absence_deduction, Math.round(6000 / 28 * 100) / 100);
  assert.equal(r.late_deduction, Math.round(2 * (6000 / 28 / 8 / 60) * 100) / 100);
});
