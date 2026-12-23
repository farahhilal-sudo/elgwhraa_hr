'use strict';
// الحد الأقصى (3000) على سعر دقيقة الجزاء بس — الغياب بالأيام بيفضل على الأساسي كله (زي موارد)
const test = require('node:test');
const assert = require('node:assert/strict');
const { userRates } = require('../src/pay-rates');

const r2 = (n) => Math.round(n * 100) / 100;
test('فرح (أساسي 4000، وردية 8 ساعات): الدقيقة 0.2083 بس الغياب 3 أيام = 400', () => {
  const r = userRates({ base_salary: 4000, allowances: 3000 }, '2026-12', { penalty_base_cap: '3000' }, 8);
  assert.equal(Math.round((r.penHourlyRate / 60) * 10000) / 10000, 0.2083);
  assert.equal(r2(3 * r.penDailyRate), 400);
  assert.equal(r2(34 * (r.penHourlyRate / 60)), 7.08);          // موارد: 34 دقيقة = 7.08
});
test('محمد خالد (أساسي 12000، وردية 9 ساعات): الدقيقة 0.1852 والغياب يوم = 400', () => {
  const r = userRates({ base_salary: 12000, allowances: 6000 }, '2026-12', { penalty_base_cap: '3000' }, 9);
  assert.equal(Math.round((r.penHourlyRate / 60) * 10000) / 10000, 0.1852);
  assert.equal(r2(r.penDailyRate), 400);
});
test('أساسي 3000 أو أقل: مفيش أي تغيير، ومن غير حد الأسعار على الأساسي كله', () => {
  const a = userRates({ base_salary: 3000, allowances: 500 }, '2026-12', { penalty_base_cap: '3000' }, 9);
  assert.equal(r2(a.penDailyRate), 100); assert.equal(Math.round((a.penHourlyRate / 60) * 10000) / 10000, 0.1852);
  const b = userRates({ base_salary: 4000, allowances: 3000 }, '2026-12', {}, 8);
  assert.equal(Math.round((b.penHourlyRate / 60) * 10000) / 10000, 0.2778);
});

test('محمد خالد: غياب 3 أيام = 2076.92 لما أجر اليوم = (12000 + 6000) ÷ 26، والدقيقة لسه على 3000', () => {
  const u = { base_salary: 12000, allowances: 6000, emp_cfg: JSON.stringify({ pen_day_basis: 'total26' }) };
  const r = userRates(u, '2026-12', { penalty_base_cap: '3000' }, 9);
  assert.equal(r2(r.penDailyRate), 692.31);
  assert.equal(r2(3 * r.penDailyRate), 2076.92);
  assert.equal(Math.round((r.penHourlyRate / 60) * 10000) / 10000, 0.1852);   // دقيقة التأخير مش بتتأثر
  // من غير الخيار: الأساسي ÷ 30
  assert.equal(r2(userRates({ ...u, emp_cfg: '{}' }, '2026-12', {}, 9).penDailyRate), 400);
  assert.equal(r2(userRates({ ...u, emp_cfg: { pen_day_basis: 'total26' } }, '2026-12', {}, 9).penDailyRate), 692.31); // يقبل object كمان
});