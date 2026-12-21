'use strict';
/* src/penalty-rules.js — قواعد الجزاءات (دوال نقية، من غير قاعدة بيانات)
 * بيستخدمها محرك المرتبات (computeMonth) ولوحة المعلومات وتاب الجزاءات، فالأرقام بتطلع واحدة في الثلاثة.
 *
 * كل جزاء (تأخير / انصراف مبكر / غياب) له:
 *  - شرائح بالدقائق (kind: minutes = دقائق التأخير بعد السماحية × أجر الساعة × معامل الشريحة اللي وقع فيها التأخير (زي موارد)، hours = ساعات أجر، day_fraction = جزء من أجر اليوم، fixed = مبلغ ثابت)
 *  - ما بعد آخر شريحة: 'last' يكمل بجزاء آخر شريحة، 'absent' يتحول لغياب عن اليوم، 'none' (القديم) مفيش جزاء
 *  - تكرار: rep_* = [{from: رقم المرة، mult: معامل}] — الجزاء بيتضاعف من المرة رقم from (العدّاد بيبدأ من جديد كل شهر)
 *  - rank_*: لو true، الجزاء اللي اتلغى أو لسه ما اتوافقش عليه ما بيتحسبش في ترتيب التكرار
 *  - require_approval: الجزاء ما بيوصلش للمرتب إلا بعد موافقة المدير (penalty_flags.applied = 1)
 */
const num = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
const isOpen = (v) => v === null || v === undefined || v === '';

/* ---------- الشرائح ---------- */
// نفس طريقة «موارد»: الشريحة اللي وقع فيها التأخير هي اللي بتحدد المعامل، والخصم = المعامل × دقائق التأخير (محسوبة من آخر موعد حضور، يعني بعد السماحية)
// وبيتطبق على *كل* الدقائق دي (مش على الدقائق اللي جوه نطاق الشريحة بس). مثال: سماحية 10، شرائح [11-30 ×2، 31-60 ×2.5]:
// تأخير 20 دقيقة = 10 × 2 = 20 دقيقة راتب، وتأخير 40 دقيقة = 30 × 2.5 = 75 دقيقة راتب. الباقي (ساعات / جزء يوم / مبلغ ثابت) بيتخصم مرة واحدة للشريحة اللي وقع فيها التأخير.
// offset = السماحية (الدقائق قبلها ما بتتحسبش). بيرجّع { amount, beyond }: beyond = التأخير عدّى آخر شريحة (ليها حد أعلى) والسياسة بتقول يتحول لغياب
function tierCharge(tiers, m, daily, hourly, over, offset = 0) {
  const ts = [...(tiers || [])].sort((a, b) => a.from - b.from);
  const last = ts[ts.length - 1];
  const hi = (t, i) => (isOpen(t.to) || (i === ts.length - 1 && over === 'last') ? Infinity : Number(t.to));
  const pay = (t, mins) => {
    const v = num(t.value);
    return t.kind === 'minutes' ? (Math.max(0, mins - offset) / 60) * hourly * v : t.kind === 'fixed' ? v : t.kind === 'hours' ? v * hourly : v * daily;
  };
  let amount = 0;
  const i = ts.findIndex((t, k) => m >= t.from && m <= hi(t, k));
  let tier = null;
  const info = (t, k, mins) => ({ index: k + 1, kind: t.kind, value: num(t.value), penMinutes: Math.max(0, mins - offset) * num(t.value) });
  if (i >= 0) { amount = pay(ts[i], m); tier = info(ts[i], i, m); }
  // القديم (بعد آخر نطاق = مفيش جزاء إضافي): بنحاسب آخر شريحة على أقصى مدى ليها
  else if (last && over === 'none' && !isOpen(last.to) && m > Number(last.to) && last.kind === 'minutes') { amount = pay(last, Number(last.to)); tier = info(last, ts.length - 1, Number(last.to)); }
  // tier = الشريحة اللي وقع فيها التأخير (رقمها ونوعها) — لعرضها في قايمة الجزاءات زي موارد: «تأخير شريحة 2 — 62.50 دقائق»
  return { amount, tier, beyond: !!(last && over === 'absent' && !isOpen(last.to) && m > Number(last.to)) };
}
// الانصراف المبكر القديم (معامل واحد) = شريحة دقائق واحدة مفتوحة
const earlyTiers = (p) => (Array.isArray(p.early_tiers) && p.early_tiers.length ? p.early_tiers : [{ from: 1, to: null, kind: 'minutes', value: num(p.early_factor) }]);
const lateCharge = (p, m, daily, hourly) => tierCharge(p.tiers, m, daily, hourly, p.late_over, num(p.grace));
const earlyCharge = (p, m, daily, hourly) => tierCharge(earlyTiers(p), m, daily, hourly, p.early_over, num(p.early_grace));

/* ---------- الغياب (من السياسة، أو من الإعدادات العامة لو مفيش سياسة) ---------- */
function absenceCfg(p, st = {}) {
  if (p) return { on: p.absence_on !== false, factor: num(p.absence_factor), rep: p.rep_absent || [], approval: !!p.require_approval, rank: p.rank_absent !== false };
  let rep = []; try { const r = JSON.parse(st.absence_rep || '[]'); if (Array.isArray(r)) rep = r; } catch { /* تجاهل */ }
  return { on: st.absence_on !== '0', factor: num(parseFloat(st.absence_factor || 1), 1), rep, approval: st.absence_approval === '1', rank: st.absence_rank !== '0' };
}

/* ---------- التكرار ---------- */
function repMult(rules, n) {
  let m = 1;
  for (const r of [...(rules || [])].sort((a, b) => a.from - b.from)) if (n >= num(r.from, 1)) m = num(r.mult, 1);
  return m;
}
// عدّاد مرات المخالفة (بيتصفّر مع تغيّر المفتاح: موظف|شهر|نوع)
const occurrences = () => { const m = new Map(); return { step(key, counts) { const n = (m.get(key) || 0) + 1; if (counts) m.set(key, n); return n; } }; };

// مبلغ جزاء معدَّل يدويًا: أيام × أجر اليوم، أو مبلغ ثابت، أو ساعات/دقائق × أجر الساعة
function ovMoney(f, daily, hourly) {
  const v = num(f.ov_value);
  return f.ov_unit === 'fixed' ? v : f.ov_unit === 'hours' ? v * hourly : f.ov_unit === 'minutes' ? (v / 60) * hourly : v * daily;
}
const hasOv = (f) => !!(f && f.applied && f.ov_value !== null && f.ov_value !== undefined);

// تسوية مخالفة واحدة: هل اتحسبت؟ وبكام (بعد التكرار والتعديل اليدوي)؟ would = القيمة لو اتحسبت (للعرض في قائمة الجزاءات)
function settle({ f, approval, rank, rep, occ, key, base, daily, hourly }) {
  const charged = f ? !!f.applied : !approval;
  const n = occ.step(key, charged || !rank), mult = repMult(rep, n), would = base * mult;
  if (!charged) return { charged: false, pending: !f && approval, amount: 0, would, n, mult };
  if (hasOv(f)) return { charged: true, edited: true, amount: ovMoney(f, daily, hourly), would, n, mult: 1 };
  return { charged: true, amount: would, would, n, mult };
}

// غياب يوم: days = المعامل × وزن اليوم × التكرار (القيمة لو اتحسب)، amount = المبلغ الفعلي المخصوم
function absentDay(pen, st, c) {
  const ab = absenceCfg(pen, st), { dailyRate: daily, hourlyRate: hourly } = c.rates;
  if (!ab.on) return { off: true, charged: false, amount: 0, days: 0 };
  const w = ab.factor * (c.weight || 1);
  const r = settle({ f: c.f, approval: ab.approval, rank: ab.rank, rep: ab.rep, occ: c.occ, key: `${c.uid}|${c.ym}|absent`, base: w * daily, daily, hourly });
  return { ...r, days: w * r.mult };
}

// يوم فيه حضور: التأخير والانصراف المبكر حسب السياسة (بعد سماحيتها)
function presentDay(pen, c) {
  const { dailyRate: daily, hourlyRate: hourly } = c.rates;
  const g = Number(pen.grace), lm = Number.isFinite(g) && c.late <= g ? 0 : c.late;
  const em = c.early <= (num(pen.early_grace)) ? 0 : c.early;
  const out = { lm, em, late: null, early: null };
  const asAbsent = (f) => ({ ...absentDay(pen, c.st, { f, rates: c.rates, occ: c.occ, uid: c.uid, ym: c.ym, weight: c.weight }), asAbsent: true });
  const one = (kind, on, ch, f, approval, rank, rep, minutes) => {
    if (!(minutes > 0) || !on) return null;
    if (ch.beyond) return asAbsent(f);
    return { ...settle({ f, approval, rank, rep, occ: c.occ, key: `${c.uid}|${c.ym}|${kind}`, base: ch.amount, daily, hourly }), tier: ch.tier || null };
  };
  const approval = !!pen.require_approval;
  out.late = one('late', pen.late_on, lm > 0 ? lateCharge(pen, lm, daily, hourly) : {}, c.flags.late, approval, pen.rank_late !== false, pen.rep_late, lm);
  out.early = one('early', pen.early_on, em > 0 ? earlyCharge(pen, em, daily, hourly) : {}, c.flags.early, approval, pen.rank_early !== false, pen.rep_early, em);
  return out;
}
// انصراف ناقص: يوم فيه حضور من غير انصراف (وفات اليوم). بيتحكم فيه الإعفاء والتعديل اليدوي زي باقي الجزاءات (kind = 'partial')
function partialDay(pen, c) {
  if (!(pen && pen.partial_on)) return { on: false, charged: false, amount: 0 };
  const { dailyRate: daily, hourlyRate: hourly } = c.rates;
  const r = settle({ f: c.f, approval: !!pen.require_approval, rank: false, rep: null, occ: c.occ, key: `${c.uid}|${c.ym}|partial`, base: partialAmount(pen, daily), daily, hourly });
  return { on: true, ...r, value: num(pen.partial_value), unit: pen.partial_kind === 'fixed' ? 'fixed' : 'days' };
}
const partialAmount = (pen, daily) => (pen && pen.partial_on ? (pen.partial_kind === 'fixed' ? num(pen.partial_value) : num(pen.partial_value) * daily) : 0);

module.exports = { absenceCfg, absentDay, earlyCharge, earlyTiers, lateCharge, occurrences, ovMoney, partialAmount, partialDay, presentDay, repMult, settle, tierCharge };