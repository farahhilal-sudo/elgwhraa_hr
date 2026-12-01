'use strict';
const test = require('node:test'), assert = require('node:assert');
const { workStartIso } = require('../lib/utils');
test('الحضور المبكر بيتعدّ من بداية الوردية', () => {
  const tz = 'Africa/Cairo', nine = new Date('2026-11-30T07:00:00Z'); // 9:00 بتوقيت القاهرة (UTC+2)
  assert.equal(workStartIso('2026-11-30T06:30:00Z', '2026-11-30', '09:00', tz), nine.toISOString()); // 8:30 → 9:00
  assert.equal(workStartIso('2026-11-30T07:20:00Z', '2026-11-30', '09:00', tz), '2026-11-30T07:20:00Z'); // 9:20 متأخر: زي ما هو
});
