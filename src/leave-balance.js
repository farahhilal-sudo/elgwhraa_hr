'use strict';
/* src/leave-balance.js — أرصدة الإجازات من «ملف الإجازة» المربوط بالموظف:
 *  - رصيد كل نوع (اعتيادية / مرضية / طوارئ) حسب: تكرار التخصيص (سنوي/شهري/أسبوعي)، أساس الرصيد (مدفوع مقدماً / استحقاق تدريجي)، وإضافة الرصيد بعد عدد أيام من بداية السنة
 *  - رصيد الطوارئ (مستقل، أو من إعدادات الطوارئ اللي جوه الإجازة الاعتيادية)
 *  - رصيد نهاية السنة: ترحيل (للسنة اللي بعدها) / تصفير / تحويل لمكافأة (تلقائي مع أول السنة) / يدوي
 *  - قواعد الطلب: احتساب العطلات ضمن المدة، البداية/النهاية في يوم راحة، الموعد النهائي والإشعار المسبق
 * مصدر واحد لصفحة الطلبات وبروفايل الموظف ولوحة التطبيق وتقرير الأرصدة. */
const { eachDay, isDate } = require('../lib/utils');
const { db } = require('./db');
const { settings, tzParts } = require('./bootstrap');
const { adjustmentAmount } = require('./pay-rates');
const { getPolicyCtx, holidayMap, profileOf } = require('./payroll-engine');
const { notify } = require('./helpers');
const { REQUEST_TYPES } = require('./constants');

const KEYS = { annual_leave: 'annual', sick_leave: 'sick', emergency_leave: 'emergency' };
const TYPE_RE = { annual: /اعتياد|سنوي/, sick: /مرض/, emergency: /طارئ|عارض/ }; // نفس مطابقة معالج ملف الإجازة
const PER = { yearly: 1, monthly: 12, weekly: 52 };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const yearDays = (y) => ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);
const doy = (d) => Math.floor((Date.parse(d + 'T00:00:00Z') - Date.parse(d.slice(0, 4) + '-01-01T00:00:00Z')) / 864e5) + 1;
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();

// إعدادات نوع الإجازة جوه الملف (الأنواع بتتعرف بالاسم زي المعالج)
function typeCfg(prof, key, ltypes) {
  if (!prof || !prof.cfg || !Array.isArray(prof.types)) return null;
  for (const id of prof.types.map(String)) {
    const t = ltypes && ltypes[id];
    if (t && TYPE_RE[key].test(t.name) && prof.cfg[id]) return prof.cfg[id];
  }
  return null;
}

// المتاح من دورة السنة في تاريخ asOf. src = { amount, repeat, basis, add_after }
function entitle(src, asOf, hire) {
  const y = Number(asOf.slice(0, 4)), n = yearDays(y), d = doy(asOf);
  const amount = Number(src.amount) || 0, per = PER[src.repeat] || 1, full = amount * per;
  if (isDate(hire) && hire > asOf) return { avail: 0, full };                       // لسه ما اتعيّنش
  if (d - 1 < (Number(src.add_after) || 0)) return { avail: 0, full };              // الرصيد بيتضاف بعد add_after يوم من بداية السنة
  const hireSame = isDate(hire) && hire.slice(0, 4) === String(y), s = hireSame ? doy(hire) : 1;
  let avail;
  if (src.basis === 'accrual') avail = (full * Math.max(0, d - s + 1)) / n;       // استحقاق يومي تدريجي (اللي اتعيّن في السنة من تاريخ تعيينه)
  else if (per === 1) avail = amount;                                               // مدفوع مقدماً سنوي
  else if (per === 12) avail = amount * Math.max(0, Number(asOf.slice(5, 7)) - (hireSame ? Number(hire.slice(5, 7)) : 1) + 1);
  else avail = amount * Math.max(0, Math.ceil((d - s + 1) / 7));
  return { avail: Math.min(full, avail), full };
}

// رصيد نوع واحد (دالة صافية — مفيش قاعدة بيانات). used / pend = { سنة: أيام }
function balanceFor({ key, prof, cfg, annualCfg, user, asOf, used, pend, startYear }) {
  const year = Number(asOf.slice(0, 4));
  let src = null, legacy = null, unlimited = false;
  if (cfg && cfg.track) src = cfg;
  else if (key === 'emergency' && annualCfg && annualCfg.track && Number(annualCfg.em_amount) > 0) {
    // رصيد الطوارئ جوه الإجازة الاعتيادية (مدفوع مسبقاً أو تراكمي)
    const same = annualCfg.em_same !== false;
    src = { amount: annualCfg.em_amount, repeat: same ? annualCfg.repeat : annualCfg.em_repeat, basis: same ? annualCfg.basis : annualCfg.em_kind === 'cumulative' ? 'accrual' : 'prepaid', add_after: annualCfg.add_after, eoy: 'zero' };
  } else if (cfg && !cfg.track) unlimited = true;                                    // التتبع مقفول لنوع الإجازة ده
  else if (prof) legacy = Number(prof[key]) || 0;                                    // ملف قديم من غير تفاصيل أنواع
  else if (key === 'annual') legacy = Number(user.annual_leave_days) || 0;           // من غير ملف: رصيد الموظف نفسه
  else unlimited = true;

  let avail = 0, full = 0, carry = 0, eoy = 'zero';
  if (src) {
    const e = entitle(src, asOf, user.hire_date); avail = e.avail; full = e.full; eoy = src.eoy || 'zero';
    // الترحيل: اللي فاضل من السنة اللي فاتت (سنة واحدة لورا) — من أول سنة ترحيل بس عشان بيانات الأرصدة القديمة ما تتحسبش
    if (eoy === 'carry' && year - 1 >= startYear) carry = Math.max(0, entitle(src, `${year - 1}-12-31`, user.hire_date).avail - (used[year - 1] || 0));
  } else if (legacy !== null) {
    full = avail = legacy;
    unlimited = legacy <= 0 && key !== 'annual';                                     // 0 في المرضي/الطوارئ = بدون حد
    if (prof && prof.carry === true && key === 'annual') { eoy = 'carry'; if (year - 1 >= startYear) carry = Math.max(0, legacy - (used[year - 1] || 0)); }
  }
  const total = avail + carry, u = used[year] || 0, p = pend[year] || 0;
  return { key, unlimited, total: r2(total), avail: r2(avail), full: r2(full), carry: r2(carry), used: r2(u), pending: r2(p), remaining: r2(total - u - p), eoy };
}

// أرصدة موظف في تاريخ معين (الافتراضي النهارده): { annual, sick, emergency }
async function balances(user, asOf) {
  asOf = isDate(asOf) ? asOf : tzParts().date;
  const [pctx, st] = await Promise.all([getPolicyCtx(), settings()]);
  const prof = profileOf(user, pctx), year = Number(asOf.slice(0, 4));
  const rows = await db.all("SELECT type,from_date,to_date,status FROM requests WHERE user_id=? AND type IN ('annual_leave','sick_leave','emergency_leave') AND status IN ('approved','pending') AND to_date>=? AND from_date<=?", user.id, `${year - 1}-01-01`, `${year}-12-31`);
  const weekend = String(st.weekend_days || '').split(',').filter(Boolean).map(Number), hmap = holidayMap(pctx, `${year - 1}-01-01`, `${year}-12-31`);
  const startYear = Number(st.leave_start_year) || 0, annualCfg = typeCfg(prof, 'annual', pctx.ltypes);
  const out = { prof, asOf };
  for (const [type, key] of Object.entries(KEYS)) {
    const cfg = typeCfg(prof, key, pctx.ltypes), countOff = !cfg || cfg.r_count_off === true;
    const used = {}, pend = {};
    for (const r of rows) {
      if (r.type !== type) continue;
      for (const d of eachDay(r.from_date, r.to_date)) {
        if (!countOff && (weekend.includes(dow(d)) || hmap.has(d))) continue;        // العطلات الأسبوعية والرسمية مش بتتخصم من الرصيد (إلا لو الخيار شغال)
        const m = r.status === 'approved' ? used : pend, y = Number(d.slice(0, 4)); m[y] = (m[y] || 0) + 1;
      }
    }
    out[key] = { ...balanceFor({ key, prof, cfg, annualCfg, user, asOf, used, pend, startYear }), cfg };
  }
  return out;
}

// قواعد الطلب + الرصيد. بترجّع نص الخطأ أو null
async function checkLeaveRequest(user, type, from, to) {
  const key = KEYS[type];
  if (!key) return null;
  const [pctx, st] = await Promise.all([getPolicyCtx(), settings()]);
  const prof = profileOf(user, pctx), cfg = typeCfg(prof, key, pctx.ltypes);
  const weekend = String(st.weekend_days || '').split(',').filter(Boolean).map(Number), hmap = holidayMap(pctx, from, to);
  const isOff = (d) => weekend.includes(dow(d)) || hmap.has(d), label = REQUEST_TYPES[type];
  const profName = prof ? `«${prof.name}»` : '';
  if (cfg && cfg.r_edges === false && (isOff(from) || isOff(to))) return `ملف الإجازة ${profName} لا يسمح ببداية أو نهاية ${label} في يوم راحة أو عطلة`;
  if (key !== 'emergency' && cfg && cfg.r_deadline === true && Number(cfg.r_notice) > 0) {
    const now = tzParts(), hrs = (Date.parse(from + 'T00:00:00Z') - Date.parse(now.date + 'T00:00:00Z')) / 3600000 - now.minutes / 60;
    if (hrs < Number(cfg.r_notice)) return `لازم تقدّم ${label} قبل بدايتها بـ ${cfg.r_notice} ساعة على الأقل${key === 'annual' ? ' — لو الإجازة عاجلة قدّم «إجازة طارئة»' : ''}`;
  }
  const countOff = !cfg || cfg.r_count_off === true, need = {};
  for (const d of eachDay(from, to)) { if (!countOff && isOff(d)) continue; const y = d.slice(0, 4); need[y] = (need[y] || 0) + 1; }
  for (const [y, n] of Object.entries(need)) {
    const b = (await balances(user, y === from.slice(0, 4) ? from : `${y}-01-01`))[key];
    if (b.unlimited || n <= b.remaining + 1e-9) continue;
    const wait = b.total === 0 && b.full > 0 && cfg && Number(cfg.add_after) > 0 ? ` — رصيد ${label} بيتضاف بعد ${cfg.add_after} يوم من بداية السنة` : b.avail < b.full ? ' — الرصيد بيكتمل تدريجياً حسب الاستحقاق' : '';
    return `رصيد ${label} المتاح ${b.remaining} يوم (الرصيد ${b.total}${b.carry ? ` منها ${b.carry} مرحّلة` : ''}، المستخدم ${b.used}، المحجوز ${b.pending}) والمطلوب ${n} يوم${wait}`;
  }
  return null;
}

// نهاية السنة (تلقائي): اللي فاضل من الإجازة الاعتيادية بيتحول لمكافأة في مرتب الشهر الحالي لو «رصيد نهاية السنة = تحويل إلى مكافأة».
// الترحيل بيتحسب لوحده في الرصيد، والتصفير/اليدوي مفيهمش حاجة تتعمل. بيتسجل في leave_year_close فمفيش تكرار.
let _closedOn = '';
async function closeLeaveYears() {
  const now = tzParts();
  if (_closedOn === now.date) return 0;
  _closedOn = now.date;
  const st = await settings(), startYear = Number(st.leave_start_year) || 0;
  if (!startYear) return 0;
  const cur = Number(now.date.slice(0, 4));
  await db.run('CREATE TABLE IF NOT EXISTS leave_year_close (user_id INTEGER NOT NULL, year INTEGER NOT NULL, key TEXT NOT NULL, days DOUBLE PRECISION DEFAULT 0, amount DOUBLE PRECISION DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now(), PRIMARY KEY (user_id, year, key))');
  const users = await db.all('SELECT * FROM users WHERE active=1 AND is_admin=0 AND pending=0'), pctx = await getPolicyCtx();
  let n = 0;
  for (let y = Math.max(startYear, cur - 2); y < cur; y++) {
    for (const u of users) {
      const prof = profileOf(u, pctx), cfg = typeCfg(prof, 'annual', pctx.ltypes);
      if (!cfg || !cfg.track || cfg.eoy !== 'bonus' || (u.hire_date && u.hire_date > `${y}-12-31`)) continue;
      const b = (await balances(u, `${y}-12-31`)).annual, days = Math.max(0, r2(b.total - b.used)), amount = r2(adjustmentAmount(u, days, 'both', st));
      const ins = await db.run('INSERT INTO leave_year_close(user_id,year,key,days,amount) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING', u.id, y, 'annual', days, amount);
      if (!(ins && ins.rowCount) || !(amount > 0)) continue;
      await db.run('INSERT INTO adjustments(user_id,month,kind,amount,reason,created_by) VALUES(?,?,?,?,?,NULL)', u.id, now.date.slice(0, 7), 'bonus', amount, `تحويل رصيد الإجازة السنوية غير المستخدم عن ${y} (${days} يوم)`);
      await notify(u.id, `تم تحويل رصيد إجازتك غير المستخدم عن ${y} (${days} يوم) إلى مكافأة ${amount} جنيه`, 'adjust');
      n++;
    }
  }
  return n;
}
const _resetClose = () => { _closedOn = ''; };

module.exports = { balances, balanceFor, checkLeaveRequest, closeLeaveYears, entitle, typeCfg, _resetClose };