'use strict';
// القروض: أقساط بتواريخ مخصصة (بتتخصم في شهر تاريخ القسط) وتحقق من الجدول
const test = require('node:test');
const assert = require('node:assert/strict');
const { equalSchedule, loanSchedule, loanState, normalizeSchedule } = require('../src/loans');

test('normalizeSchedule: المجموع لازم يساوي مبلغ القرض والتواريخ صحيحة، والترتيب بالتاريخ', () => {
  const ok = normalizeSchedule([{ amount: 1000, due: '2026-12-25' }, { amount: 1000, due: '2026-11-30' }], 2000);
  assert.deepEqual(ok.schedule.map((x) => x.due), ['2026-11-30', '2026-12-25']);
  assert.match(normalizeSchedule([{ amount: 900, due: '2026-11-30' }], 2000).error, /مجموع/);
  assert.match(normalizeSchedule([{ amount: 2000, due: '2026-02-31' }], 2000).error, /تاريخ/);
  assert.match(normalizeSchedule([{ amount: 0, due: '2026-11-30' }], 0).error, /أكبر من صفر/);
  assert.match(normalizeSchedule([], 100).error, /الأقساط/);
});

test('جدول مخصص: القسط بيتخصم في شهر تاريخه وبعد ما التاريخ يعدّي بس', () => {
  const loan = { amount: 3000, status: 'active', installments: 2, start_month: '2026-12', schedule: JSON.stringify([{ amount: 1000, due: '2026-12-10' }, { amount: 2000, due: '2027-02-05' }]) };
  const s = loanSchedule(loan, '2026-12-15');
  assert.deepEqual(s.map((x) => [x.month, x.collected]), [['2026-12', true], ['2027-02', false]]);
  const st = loanState(loan, '2026-12-15');
  assert.equal(st.paid, 1000); assert.equal(st.remaining, 2000);
});

test('قرض قديم من غير جدول: أقساط شهرية متساوية زي الأول', () => {
  const s = loanSchedule({ amount: 1000, status: 'active', installments: 3, start_month: '2026-11' }, '2026-11-30');
  assert.deepEqual(s.map((x) => x.amount), [333.33, 333.33, 333.34]);
  assert.equal(s[0].due, '2026-11-30');
});

test('equalSchedule: آخر قسط بياخد الباقي وأول قسط آخر الشهر المحدد', () => {
  const s = equalSchedule(1000, 3, '2027-01');
  assert.deepEqual(s.map((x) => x.due), ['2027-01-31', '2027-02-28', '2027-03-31']);
  assert.equal(s.reduce((t, x) => t + x.amount, 0).toFixed(2), '1000.00');
});
