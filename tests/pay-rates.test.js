'use strict';
// أسعار اليوم والساعة: أجر اليوم ÷ أيام الشهر، والمكافآت/الجزاءات ÷ 26 (دوال نقية)
const test = require('node:test');
const assert = require('node:assert/strict');
const { adjustmentAmount, daysInMonth, payConfig, userRates, wageDays } = require('../src/pay-rates');

const U = { base_salary: 4000, allowances: 2000 };

test('daysInMonth: 28/29/30/31', () => {
  assert.equal(daysInMonth('2027-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(daysInMonth('2026-11'), 30);
  assert.equal(daysInMonth('2026-12'), 31);
});

test('wageDays: الافتراضي عدد أيام الشهر، و«ثابت» بيستخدم الرقم، وقيمة غلط ترجع للافتراضي', () => {
  assert.equal(wageDays({}, '2027-02'), 28);
  assert.equal(wageDays({ wage_days_mode: 'month' }, '2026-12'), 31);
  assert.equal(wageDays({ wage_days_mode: 'fixed', wage_days_fixed: '30' }, '2027-02'), 30);
  assert.equal(wageDays({ wage_days_mode: 'fixed', wage_days_fixed: 'abc' }, '2027-02'), 30);
  assert.equal(wageDays({ wage_days_mode: 'weird' }, '2026-12'), 31);
});

test('payConfig: مقسوم المكافآت والجزاءات الافتراضي 26 وبيتغير من الإعدادات', () => {
  assert.equal(payConfig({}).adjDivisor, 26);
  assert.equal(payConfig({ adjust_days_divisor: '30' }).adjDivisor, 30);
  assert.equal(payConfig({ adjust_days_divisor: '0' }).adjDivisor, 26);
});

test('userRates: أجر اليوم = إجمالي المرتب ÷ أيام الشهر، والساعة ÷ ساعات الوردية، وساعة الإضافي من الأساسي بس', () => {
  const r28 = userRates(U, '2027-02', {}, 8), r31 = userRates(U, '2026-12', {}, 8);
  assert.equal(r28.wageDays, 28); assert.ok(Math.abs(r28.dailyRate - 6000 / 28) < 1e-9);
  assert.ok(Math.abs(r31.dailyRate - 6000 / 31) < 1e-9);
  assert.ok(Math.abs(r28.hourlyRate - 6000 / 28 / 8) < 1e-9);
  assert.ok(Math.abs(r28.basicHourly - 4000 / 28 / 8) < 1e-9);
  assert.ok(Math.abs(userRates(U, '2027-02', { wage_days_mode: 'fixed', wage_days_fixed: '30' }, 8).dailyRate - 200) < 1e-9);
});

test('adjustmentAmount: الأيام × المرتب ÷ 26 (أساسي أو أساسي + بدلات)', () => {
  assert.equal(adjustmentAmount(U, 2, 'both', {}), 461.54);   // 2 × 6000 ÷ 26
  assert.equal(adjustmentAmount(U, 1, 'base', {}), 153.85);   // 4000 ÷ 26
  assert.equal(adjustmentAmount(U, 1, 'both', { adjust_days_divisor: '30' }), 200);
  assert.equal(adjustmentAmount(U, 0, 'both', {}), 0);
});
