'use strict';
/* src/pay-rates.js — قيم اليوم والساعة في المرتبات (دوال نقية، من غير قاعدة بيانات)
 *
 * فيه نوعين من «قيمة اليوم»، وكل واحد بيتحدد من الإعدادات ← المالية ← احتساب المرتب:
 *  1) أجر اليوم في المرتب  = إجمالي المرتب (الأساسي + البدلات) ÷ عدد أيام الشهر (28/29/30/31).
 *     بيتستخدم في: استحقاق المرتب، خصم الغياب، خصم التأخير والانصراف المبكر (بالدقيقة/الساعة/جزء اليوم)، والوقت الإضافي.
 *  2) قيمة اليوم في المكافآت والجزاءات والخصومات اللي بتتكتب «بالأيام» = المرتب ÷ 26 (قابل للتغيير).
 *     بيتستخدم في: صفحة المكافآت والجزاءات، طلبات مكافأة/خصم/جزاء بالأيام، وجزاء تأخير المهام.
 */
const { monthRange } = require('../lib/utils');

const DEFAULTS = { wageMode: 'month', wageFixed: 30, adjDivisor: 26 };
const positive = (v, d) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : d; };

// عدد أيام شهر (YYYY-MM)
const daysInMonth = (month) => Number(monthRange(month)[1].slice(8, 10));

function payConfig(st = {}) {
  return {
    wageMode: st.wage_days_mode === 'fixed' ? 'fixed' : DEFAULTS.wageMode,
    wageFixed: positive(st.wage_days_fixed, DEFAULTS.wageFixed),
    adjDivisor: positive(st.adjust_days_divisor, DEFAULTS.adjDivisor),
  };
}

// عدد الأيام اللي بيتقسم عليها المرتب في شهر معيّن
function wageDays(st, month) {
  const c = payConfig(st);
  return c.wageMode === 'fixed' ? c.wageFixed : daysInMonth(month);
}

// أسعار موظف في شهر: أجر اليوم والساعة (إجمالي المرتب) وأجر الساعة من الأساسي بس (للإضافي)
function userRates(user, month, st, shiftHours) {
  const base = Number(user.base_salary) || 0, total = base + (Number(user.allowances) || 0);
  const days = wageDays(st, month), hours = Math.max(1, Number(shiftHours) || 8);
  const dailyRate = total / days;
  // أجر اليوم/الساعة للجزاءات (تأخير/انصراف مبكر/غياب): على الأساسي بس (الافتراضي) أو على الأساسي + البدلات (penalty_basis = 'total')
  const penOnTotal = st.penalty_basis === 'total';
  const penDiv = Math.max(1, Number(st.penalty_days_divisor) || 30); // مقسوم ثابت للجزاءات (30 زي مواريد)
  // حد أقصى لأساس سعر الدقيقة/الساعة في الجزاءات (جنيه شهرياً): موارد بتحسبها على أساس ما يزيدش عن الرقم ده (3000) مهما كان الأساسي (0 = من غير حد)
  const penCap = Number(st.penalty_base_cap) > 0 ? Number(st.penalty_base_cap) : 0;
  const capped = (v) => (penCap ? Math.min(v, penCap) : v);
  // الحد الأقصى بيتطبق على سعر الدقيقة/الساعة بس (زي موارد: غياب فرح 3 أيام = 400 على أساسيها 4000، لكن دقيقة التأخير على 3000).
  // أجر اليوم للجزاءات (غياب / جزء يوم / انصراف ناقص) بيفضل على الأساسي كله.
  // خيار على مستوى الموظف (بيانات الموظف ← أساس الدفع): أجر يوم الجزاءات بالأيام = (الأساسي + الحافز) ÷ 26 زي موارد لبعض الموظفين (محمد خالد: 18000 ÷ 26 = 692.31)
  let cfg = user.emp_cfg; if (typeof cfg === 'string') { try { cfg = JSON.parse(cfg || '{}'); } catch { cfg = {}; } }
  const dayOnTotal26 = !!cfg && cfg.pen_day_basis === 'total26';
  const penDailyRate = dayOnTotal26 ? total / payConfig(st).adjDivisor : penOnTotal ? total / days : base / penDiv;
  const penMinuteBaseDaily = penOnTotal ? capped(total) / days : capped(base) / penDiv;
  return { wageDays: days, dailyRate, hourlyRate: dailyRate / hours, basicDaily: base / days, basicHourly: base / days / hours, penDailyRate, penHourlyRate: penMinuteBaseDaily / hours };
}

// قيمة بند بالأيام (مكافأة/جزاء/خصم): الأيام × (الأساسي أو الأساسي + البدلات) ÷ المقسوم عليه (26 افتراضياً)
function adjustmentAmount(user, days, basis, st) {
  const base = Number(user.base_salary) || 0, total = base + (basis === 'both' ? Number(user.allowances) || 0 : 0);
  return Math.round(((Number(days) || 0) * total) / payConfig(st).adjDivisor * 100) / 100;
}

module.exports = { DEFAULTS, adjustmentAmount, daysInMonth, payConfig, userRates, wageDays };