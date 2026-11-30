'use strict';
/* src/loans.js — جدول أقساط القروض: القرض بيتصرف في تاريخ الموافقة، والقسط بيتحصل آخر يوم من الشهر من المرتب */
const { isDate } = require('../lib/utils');
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const lastDayOf = (month) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const addMonth = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

// الأقساط: متساوية، وآخر قسط بياخد الباقي. القسط الأول في آخر يوم من شهر الصرف.
// جدول مخصص (loan.schedule = JSON [{amount,due}]): كل قسط بتاريخه ومبلغه، وبيتخصم من مرتب شهر تاريخ الاستحقاق
const parseSchedule = (loan) => { try { const a = JSON.parse(loan.schedule || 'null'); return Array.isArray(a) && a.length ? a : null; } catch { return null; } };
// تحقق من جدول أقساط جاي من المستخدم: 1–60 قسط، مبالغ موجبة، تواريخ صحيحة، والمجموع = مبلغ القرض. بيرجّع { error } أو { schedule } مرتب بالتاريخ
function normalizeSchedule(items, amount) {
  if (!Array.isArray(items) || !items.length || items.length > 60) return { error: 'الأقساط من 1 إلى 60' };
  const out = [];
  for (const it of items) {
    const a = round2(it && it.amount), due = String((it && it.due) || '');
    if (!(a > 0)) return { error: 'مبلغ كل قسط لازم يكون أكبر من صفر' };
    if (!isDate(due)) return { error: 'اكتب تاريخ صحيح لكل قسط' };
    out.push({ amount: a, due });
  }
  if (Math.abs(round2(out.reduce((t, x) => t + x.amount, 0)) - round2(amount)) > 0.01) return { error: 'مجموع الأقساط لازم يساوي مبلغ القرض' };
  return { schedule: out.sort((a, b) => a.due.localeCompare(b.due)) };
}
// أقساط شهرية متساوية: أول قسط آخر يوم من شهر firstMonth وكل شهر بعده
function equalSchedule(amount, n, firstMonth) {
  const cnt = Math.max(1, Number(n) || 1), each = round2(amount / cnt);
  return Array.from({ length: cnt }, (_, i) => ({ amount: i === cnt - 1 ? round2(amount - each * (cnt - 1)) : each, due: lastDayOf(addMonth(firstMonth, i)) }));
}
function loanSchedule(loan, today) {
  const custom = parseSchedule(loan);
  if (custom) return custom.map((x, i) => ({ n: i + 1, month: x.due.slice(0, 7), due: x.due, amount: round2(x.amount), collected: loan.status === 'active' && x.due <= today }));
  const n = Math.max(1, Number(loan.installments) || 1), each = round2(loan.amount / n);
  return Array.from({ length: n }, (_, i) => {
    const month = addMonth(loan.start_month, i), amount = i === n - 1 ? round2(loan.amount - each * (n - 1)) : each, due = lastDayOf(month);
    return { n: i + 1, month, due, amount, collected: loan.status === 'active' && due <= today };
  });
}
function loanState(loan, today) {
  const sch = loanSchedule(loan, today), paid = round2(sch.filter((x) => x.collected).reduce((t, x) => t + x.amount, 0));
  const remaining = loan.status === 'cancelled' ? 0 : round2(loan.amount - paid);
  const status = loan.status === 'cancelled' ? 'cancelled' : remaining <= 0 ? 'done' : 'active';
  return { schedule: sch, paid, remaining, state: status };
}
module.exports = { loanSchedule, loanState, lastDayOf, addMonth, round2, normalizeSchedule, equalSchedule };
