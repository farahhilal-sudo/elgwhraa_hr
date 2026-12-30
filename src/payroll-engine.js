'use strict';
const { loanSchedule } = require('./loans');
/* src/payroll-engine.js — محرك المرتبات: شرائح التأخير وسياسات الجزاءات والإضافي والعطلات وحساب الشهر (computeMonth) */
const { eachDay, hoursBetween, isDate, monthRange, shiftMinutes, toMin } = require('../lib/utils');
const { db, pool } = require('./db');
const { parseCfg, truthy } = require('./shared');
const { tzParts } = require('./bootstrap');
const { LEAVE_TYPES } = require('./constants');
const { notifyManagers, round2 } = require('./helpers');
const { isWeekendDay } = require('./dash-data');
const { userRates } = require('./pay-rates');
const { absentDay, ovMoney, partialDay, presentDay, occurrences, tierCharge } = require('./penalty-rules');


/* ---------- شرائح خصم التأخير ---------- */
async function getTiers() {
  return (await db.all('SELECT * FROM late_tiers ORDER BY from_minutes')).map((t) => ({
    id: t.id, from_minutes: t.from_minutes, to_minutes: t.to_minutes === null ? null : t.to_minutes, kind: t.kind, value: t.value,
  }));
}
// خصم يوم تأخير واحد حسب الشريحة المناسبة (لو مفيش شريحة مطابقة: صفر)
function tierDeduction(tiers, lateMin, dailyRate) {
  const t = tiers.find((x) => lateMin >= x.from_minutes && (x.to_minutes === null || lateMin <= x.to_minutes));
  if (!t) return 0;
  return t.kind === 'fixed' ? t.value : t.value * dailyRate;
}

/* ---------- سياسات الحضور (جزاءات + وقت إضافي) المربوطة بمواعيد العمل ---------- */
// السياسة بتتحدد من موعد العمل اللي بدايته ونهايته = وردية الموظف. لو مفيش سياسة مربوطة: بنرجع للإعدادات العامة زي ما كان.
let _pctx = { at: 0, v: null };
const invalidatePolicyCtx = () => { _pctx = { at: 0, v: null }; };
async function getPolicyCtx() {
  if (_pctx.v && Date.now() - _pctx.at < 5000) return _pctx.v;
  const rows = (await db.all("SELECT * FROM config_items WHERE kind IN ('schedule','penalty_policy','overtime_policy','holiday','compensation_rule','leave_profile','leave_type')")).map(parseCfg);
  const live = (k) => Object.fromEntries(rows.filter((r) => r.kind === k && r.active && !r.archived).map((r) => [String(r.id), r]));
  const list = (k) => rows.filter((r) => r.kind === k && r.active && !r.archived);
  const v = {
    schedules: rows.filter((r) => r.kind === 'schedule' && r.active), pen: live('penalty_policy'), ot: live('overtime_policy'),
    holidays: list('holiday'), comp: list('compensation_rule'), profiles: live('leave_profile'), ltypes: live('leave_type'),
  };
  _pctx = { at: Date.now(), v };
  return v;
}
const hhmm = (t) => { const [h, m] = String(t || '').split(':'); return `${Number(h)}:${String(Number(m) || 0).padStart(2, '0')}`; };
// موعد العمل المربوط بالموظف صراحةً (users.schedule_id)، لو لسه موجود ونشط
const linkedSchedule = (user, pctx) => (user.schedule_id ? pctx.schedules.find((s) => String(s.id) === String(user.schedule_id)) || null : null);
function policiesFor(user, pctx) {
  // الربط الصريح بموعد العمل أولاً (بيمنع الالتباس لو موعدين ليهم نفس البداية والنهاية بس سياسات مختلفة)، وغير كده المطابقة بالأوقات زي ما كانت
  const lk = linkedSchedule(user, pctx);
  const same = lk ? [lk] : pctx.schedules.filter((s) => hhmm(s.start) === hhmm(user.shift_start) && hhmm(s.end) === hhmm(user.shift_end));
  const pick = (idKey, pool) => { for (const s of same) { const p = s[idKey] && pool[String(s[idKey])]; if (p) return p; } return null; };
  return { pen: pick('penalty_id', pctx.pen), ot: pick('overtime_id', pctx.ot) };
}
// موعد العمل بتاع الموظف: المربوط به صراحةً، أو المطابق في البداية والنهاية. بيحدد إعدادات يوم العمل (نافذة الدخول، الوجه، الموقع...)
function scheduleOf(user, pctx) {
  return linkedSchedule(user, pctx) || pctx.schedules.find((s) => hhmm(s.start) === hhmm(user.shift_start) && hhmm(s.end) === hhmm(user.shift_end)) || null;
}
// سياسة الإضافي بتتجاهل ورديات العمل عن بُعد (موعد العمل فيه «السماح بالتسجيل من أي مكان»)
const otIgnored = (user, pctx, ot) => !!(ot && ot.ignore_remote && (scheduleOf(user, pctx) || {}).remote_override === true);
const graceOf = (user, st, pctx) => {
  const p = policiesFor(user, pctx).pen;
  return p && Number.isFinite(Number(p.grace)) ? Number(p.grace) : parseInt(st.grace_minutes || 0, 10);
};
// خصم يوم تأخير واحد حسب شرائح السياسة:
// "minutes" = (الدقائق داخل نطاق الشريحة ÷ 60 × أجر الساعة × المعامل) ، "fixed" / "day_fraction" = خصم ثابت للشريحة اللي التأخير وقع فيها
function policyLate(p, late, dailyRate, hourlyRate) {
  return tierCharge(p.tiers, late, dailyRate, hourlyRate, p.late_over).amount;
}
// ساعات الوقت الإضافي المحتسبة لطلب واحد حسب السياسة (بعد حد البداية، ثم الحد اليومي، ثم التقريب)
function policyOvertime(o, hours) {
  if (!o) return hours;
  if (!o.calc_on) return 0;
  const after = (Number(o.after_min) || 0) / 60;
  // after_excl (الافتراضي): الدقائق الأولى بتتشال من الاحتساب. لو false: لما الإضافي يوصل الحد بيتحسب كله
  let h = hours < after ? 0 : o.after_excl === false ? hours : hours - after;
  if (Number(o.cap_hours) > 0) h = Math.min(h, Number(o.cap_hours));
  const unit = (Number(o.round_unit) || 15) / 60;
  if (o.rounding === 'up') h = Math.ceil(h / unit - 1e-9) * unit;
  else if (o.rounding === 'down') h = Math.floor(h / unit + 1e-9) * unit;
  return h;
}

// أيام العطلات الرسمية داخل مدى معيّن (Map: تاريخ ← اسم العطلة)، مع دعم التكرار السنوي
function holidayMap(pctx, first, last) {
  const m = new Map();
  const y0 = Number(first.slice(0, 4)), y1 = Number(last.slice(0, 4));
  for (const h of pctx.holidays || []) {
    if (!isDate(h.date)) continue;
    const to = isDate(h.to) && h.to >= h.date ? h.to : h.date;
    const span = [...eachDay(h.date, to)];
    if (span.length > 366) continue;
    const shifts = truthy(h.yearly) ? Array.from({ length: Math.max(1, y1 - y0 + 1) }, (_, i) => y0 + i - Number(h.date.slice(0, 4))) : [0];
    for (const sh of shifts) for (const d of span) { const nd = sh ? `${Number(d.slice(0, 4)) + sh}${d.slice(4)}` : d; if (nd >= first && nd <= last) m.set(nd, h.name); }
  }
  return m;
}
// قاعدة التعويض المناسبة ليوم عمل فيه الموظف في عطلة رسمية أو إجازة أسبوعية (الأخص أولاً ثم "الاثنين")
function compRuleFor(pctx, kinds) {
  const rules = pctx.comp || [];
  for (const k of kinds) { const r = rules.find((x) => x.applies === k); if (r) return r; }
  return rules.find((x) => x.applies === 'both') || null;
}
// الملف الافتراضي: بيتطبق على أي موظف من غير ملف إجازة (علامة «ملف افتراضي» جوه الملف)
const defaultProfile = (pctx) => Object.values((pctx && pctx.profiles) || {}).filter((p) => p.is_default === true || p.is_default === 'true' || p.is_default === 1).sort((a, b) => a.id - b.id)[0] || null;
const profileOf = (user, pctx) => (user.leave_profile_id && pctx.profiles && pctx.profiles[String(user.leave_profile_id)]) || defaultProfile(pctx);

// قيمة الإضافي: لو الوردية مربوطة بسياسة إضافي بتحكم هي (المعامل). غير كده: كل دقيقة بقيمة الدقيقة (الافتراضي 2 جنيه). لو القيمة صفر: أجر الساعة × المعامل.
// hourlyRate هنا = أجر الساعة من المرتب الأساسي بس (من غير الحافز): دقيقة الإضافي = ضعف دقيقة الموظف (المعامل الافتراضي 2)
function otPayFor(ot, hours, hourlyRate, st) {
  if (ot) return round2(hours * hourlyRate * (Number(ot.factor) || 0));
  const rate = parseFloat(st.overtime_minute_rate);
  return rate > 0 ? round2(Math.round(hours * 60) * rate) : round2(hours * hourlyRate * parseFloat(st.overtime_factor || 2));
}
// الإضافي التلقائي: بيتحسب من لحظة إكمال ساعات الدوام (وقت الحضور الفعلي + مدة الشفت) مش من نهاية الشفت الرسمية.
// مثال شفت 9:00–6:00 (9 ساعات): حضر 9:30 ← ساعاته بتخلص 6:30، فانصراف 6:15 مفيهوش إضافي، وانصراف 6:45 = 15 دقيقة إضافي.
// الحضور قبل بداية الشفت ما بيقدّمش النهاية (الحساب من بداية الشفت).
async function syncAutoOvertime(u, date, outMin, st) {
  const start = toMin(u.shift_start);
  let end = toMin(u.shift_end);
  if (end > start) {
    const a = await db.get('SELECT check_in FROM attendance WHERE user_id=? AND date=?', u.id, date);
    if (a && a.check_in) end = Math.min(1439, Math.max(end, Math.max(tzParts(new Date(a.check_in)).minutes, start) + (end - start)));
  }
  const pctx = await getPolicyCtx();
  const off = isWeekendDay(st, date) || holidayMap(pctx, date, date).has(date); // أيام العطل ليها قاعدة التعويض
  const otp = policiesFor(u, pctx).ot;
  const byEmployee = !!(otp && otp.ot_start === 'employee') || otIgnored(u, pctx, otp); // السياسة بتقول: الموظف هو اللي يطلب الإضافي الأول، فمفيش طلب تلقائي
  const extra = !off && !byEmployee && outMin !== null && outMin !== undefined && end > start ? Math.max(0, outMin - end) : 0;
  const ex = await db.get("SELECT * FROM requests WHERE user_id=? AND type='overtime' AND auto=1 AND from_date=?", u.id, date);
  if (extra < 1) { if (ex && ex.status !== 'rejected') await db.run('DELETE FROM requests WHERE id=?', ex.id); return 0; }
  if (ex) { if (ex.status !== 'rejected') await db.run('UPDATE requests SET hours=? WHERE id=?', extra / 60, ex.id); return extra; }
  const auto = st.overtime_auto_approve !== '0';
  await db.run('INSERT INTO requests(user_id,type,from_date,to_date,hours,reason,status,auto,decision_note,decided_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    u.id, 'overtime', date, date, extra / 60, `وقت إضافي تلقائي: ${extra} دقيقة بعد نهاية الشفت`, auto ? 'approved' : 'pending', 1, auto ? 'اعتماد تلقائي' : '', auto ? new Date().toISOString() : null);
  if (!auto) await notifyManagers(`طلب وقت إضافي تلقائي من ${u.name}: ${extra} دقيقة بعد نهاية الشفت (${date}) — محتاج موافقتك`, u.id);
  return extra;
}

/* ---------- حساب شهر لموظف (حضور + غياب + خصومات + مرتب) ---------- */
// opts.close = «تصفية الشهر»: بنحسب كأن الشهر اتقفل النهارده (باقي الأيام بتتحسب كاملة، والإجازات بدون مرتب وأقساط القروض المستحقة لحد آخر الشهر بتتخصم)
async function computeMonth(user, month, st, tiers = [], opts = {}) {
  const [first, last] = monthRange(month);
  const today = tzParts().date;
  const close = !!opts.close && first <= today; // التصفية مالهاش معنى على شهر لسه ما بدأش
  let upto = close || last < today ? last : today;
  // موظف موقوف: الأيام بعد الإيقاف مش بتتحسب (غياب مثلاً). القدام من غير تاريخ إيقاف: لحد آخر يوم حضور في الشهر.
  if (!user.active && !user.is_admin) {
    const lastAtt = user.suspended_at ? null : (await db.get('SELECT MAX(date) AS d FROM attendance WHERE user_id=? AND date BETWEEN ? AND ?', user.id, first, last)).d;
    const cut = user.suspended_at || lastAtt || '0000-00-00';
    if (cut < upto) upto = cut;
  }
  const weekend = String(st.weekend_days || '').split(',').filter(Boolean).map(Number);
  const [att, reqs, adj, pctx, loanRows] = await Promise.all([
    db.all('SELECT * FROM attendance WHERE user_id=? AND date BETWEEN ? AND ?', user.id, first, last),
    db.all("SELECT * FROM requests WHERE user_id=? AND status='approved' AND to_date>=? AND from_date<=?", user.id, first, last),
    db.all('SELECT * FROM adjustments WHERE user_id=? AND month=? ORDER BY id', user.id, month),
    getPolicyCtx(),
    db.all("SELECT * FROM loans WHERE user_id=? AND status='active'", user.id),
  ]);
  const { pen, ot } = policiesFor(user, pctx);
  const skipOt = otIgnored(user, pctx, ot);
  const attByDate = Object.fromEntries(att.map((a) => [a.date, a]));
  const flagRows = await db.all('SELECT date,kind,applied,ov_value,ov_unit FROM penalty_flags WHERE user_id=? AND date BETWEEN ? AND ?', user.id, first, last);
  const flagMap = new Map(flagRows.map((f) => [f.date + '|' + f.kind, f]));
  const waived = new Set(flagRows.filter((f) => !f.applied).map((f) => f.date + '|' + f.kind));
  // تعديل يدوي لقيمة جزاء يوم معيّن (بدل القيمة اللي بتطلع من السياسة): بيتحسب مبلغه بدل الحساب العادي
  const ovMap = new Map(flagRows.filter((f) => f.applied && f.ov_value !== null && f.ov_value !== undefined).map((f) => [f.date + '|' + f.kind, f]));
  const occ = occurrences();
  const covered = new Set(), unpaidDaysSet = new Set();
  const shiftOver = toMin(user.shift_end) > toMin(user.shift_start) && tzParts().minutes >= toMin(user.shift_end); // وردية النهارده خلصت
  let overtimeHours = 0, permissionHours = 0, unpaidPermHours = 0, unpaidLeaveCount = 0;
  const otRaw = []; // طلبات الإضافي المحسوبة (للتفاصيل في صفحة المرتبات)
  for (const r of reqs) {
    if (LEAVE_TYPES.includes(r.type)) for (const d of eachDay(r.from_date, r.to_date)) { covered.add(d); if (r.type === 'unpaid_leave') unpaidDaysSet.add(d); }
    if (r.type === 'unpaid_permission' && r.from_date >= first && r.from_date <= last) unpaidPermHours += r.hours || 0;
    if (r.type === 'overtime' && !skipOt && r.from_date >= first && r.from_date <= last) { const ph = policyOvertime(ot, r.hours || 0); overtimeHours += ph; otRaw.push({ r, ph }); }
    if (r.type === 'permission' && r.from_date >= first && r.from_date <= last) permissionHours += r.hours || 0;
  }
  // ملف الإجازة والاستراحة: لو الاستراحة غير مدفوعة بتتشال من ساعات الوردية المدفوعة (بيرتفع أجر الساعة)
  const prof = profileOf(user, pctx);
  const sch = scheduleOf(user, pctx);
  // (الاستراحة غير المدفوعة ووزن اليوم وساعات الوردية: من مصدر واحد مشترك مع تاب الجزاءات واللوحة عشان الأرقام تطلع واحدة)
  const { unpaidBreak, dayWeight, needPunch, shiftHours } = scheduleFacts(user, pctx);
  // أجر اليوم = (الأساسي + الحافز/البدلات) ÷ عدد أيام الشهر (من الإعدادات ← المالية ← احتساب المرتب)
  const { wageDays, dailyRate, hourlyRate, basicHourly, penDailyRate, penHourlyRate } = userRates(user, month, st, shiftHours);
  const hmap = holidayMap(pctx, first, last);
  let absentMoney = 0, lateOvMoney = 0, earlyOvMoney = 0, penLate = 0, penEarly = 0;
  let presentDays = 0, absentDays = 0, leaveDays = 0, lateMinutes = 0, earlyMinutes = 0, workDays = 0, lateDays = 0, lateTierTotal = 0, partialDays = 0, partialTotal = 0;
  let holidayDays = 0, offDaysWorked = 0, compDays = 0, compPay = 0;
  if (first <= upto) {
    for (const d of eachDay(first, upto)) {
      const dow = new Date(d + 'T00:00:00Z').getUTCDay();
      if (d < user.hire_date) continue;
      const isWeekend = weekend.includes(dow), hol = hmap.get(d);
      // الإجازة الأسبوعية والعطلات الرسمية: مش يوم عمل (مفيش غياب ولا تأخير). ولو اشتغل فيها بتتطبق قاعدة التعويض
      if (isWeekend || hol) {
        if (hol && !isWeekend) holidayDays++;
        const a0 = attByDate[d];
        if (a0 && a0.check_in) {
          const rule = compRuleFor(pctx, [...(hol ? ['holiday'] : []), ...(isWeekend ? ['weekend'] : [])]);
          const hrs = hoursBetween(a0.work_start || a0.check_in, a0.check_out); // (كانت بتستخدم toMin على تاريخ ISO فبترجع NaN وقاعدة التعويض ما بتتطبقش أبداً)
          if (rule && hrs >= (Number(rule.min_hours) || 0) && (Number(rule.min_hours) > 0 ? !!a0.check_out : true)) {
            offDaysWorked++;
            if (rule.mode === 'time_off') compDays += Number(rule.days) || 1;
            else compPay += dailyRate * (Number(rule.factor) || 0);
          }
        }
        continue;
      }
      workDays++;
      const a = attByDate[d];
      if (a && a.check_in) {
        presentDays++;
        if (pen) {
          // مع السياسة: كل حاجة من src/penalty-rules.js (سماحية، شرائح، تكرار، موافقة، غياب بعد آخر نطاق)
          const ev = presentDay(pen, { st, flags: { late: flagMap.get(d + '|late'), early: flagMap.get(d + '|early') }, late: a.late_minutes, early: a.early_minutes, rates: { dailyRate: penDailyRate, hourlyRate: penHourlyRate }, occ, uid: user.id, ym: month, weight: dayWeight });
          if (ev.lm > 0) lateDays++;
          if (ev.late && ev.late.charged && !ev.late.edited) lateMinutes += ev.lm;
          if (ev.early && ev.early.charged && !ev.early.edited) earlyMinutes += ev.em;
          if (ev.late) { if (ev.late.asAbsent) absentMoney += ev.late.amount; else penLate += ev.late.amount; }
          if (ev.early) { if (ev.early.asAbsent) absentMoney += ev.early.amount; else penEarly += ev.early.amount; }
        } else {
          const lm = a.late_minutes, em = a.early_minutes;
          const wl = waived.has(d + '|late'), we = waived.has(d + '|early');
          const ol = lm > 0 ? ovMap.get(d + '|late') : null, oe = em > 0 ? ovMap.get(d + '|early') : null;
          if (ol) lateOvMoney += ovMoney(ol, penDailyRate, penHourlyRate); if (oe) earlyOvMoney += ovMoney(oe, penDailyRate, penHourlyRate);
          lateMinutes += wl || ol ? 0 : lm; earlyMinutes += we || oe ? 0 : em;
          if (lm > 0) { lateDays++; if (!wl && !ol) lateTierTotal += tierDeduction(tiers, lm, penDailyRate); }
        }
        // انصراف ناقص: يوم فات فيه حضور من غير انصراف
        if (pen && pen.partial_on && !a.check_out && d < today) {
          const pd = partialDay(pen, { f: flagMap.get(d + '|partial'), rates: { dailyRate: penDailyRate, hourlyRate: penHourlyRate }, occ, uid: user.id, ym: month });
          if (pd.charged) { partialDays++; partialTotal += pd.amount; }
        }
      }
      else if (covered.has(d)) { leaveDays++; if (unpaidDaysSet.has(d)) unpaidLeaveCount++; }
      else if ((d < today || (close && d === today && shiftOver)) && needPunch) {
        const f = flagMap.get(d + '|absent');
        const ab = absentDay(pen, st, { f, rates: { dailyRate: penDailyRate, hourlyRate: penHourlyRate }, occ, uid: user.id, ym: month, weight: dayWeight });
        if (!(f && !f.applied)) absentDays++; // الغياب المُعفى منه (اتلغى) مش بيتعدّ
        absentMoney += ab.amount;
      }
    }
  }
  const lateFactor = parseFloat(st.late_factor || 1);
  // لو فيه شرائح: التأخير بيتخصم حسبها. لو مفيش: بالدقيقة (دقائق التأخير ÷ 60 × أجر الساعة)
  // لو الموظف وردية مربوطة بسياسة جزاءات: السياسة هي اللي بتحكم (شرائحها + تفعيل كل بند). غير كده: الإعدادات العامة زي ما كانت.
  const lateOnly = pen ? penLate : (tiers.length ? lateTierTotal : (lateMinutes / 60) * penHourlyRate * lateFactor);
  const earlyDeduction = pen ? penEarly : (earlyMinutes / 60) * penHourlyRate * lateFactor;
  const lateDeduction = round2(lateOnly + earlyDeduction + partialTotal + lateOvMoney + earlyOvMoney);
  const absenceDeduction = round2(absentMoney);
  const overtimePay = otPayFor(ot, overtimeHours, basicHourly, st);
  const dIds = [...new Set(otRaw.map((x) => x.r.decided_by).filter(Boolean))];
  const dNames = dIds.length ? Object.fromEntries((await db.all('SELECT id,name FROM users WHERE id = ANY(?::int[])', dIds)).map((u) => [u.id, u.name])) : {};
  const overtimeItems = otRaw.sort((a, b) => (a.r.from_date < b.r.from_date ? -1 : 1)).map(({ r, ph }) => ({ date: r.from_date, minutes: Math.round((r.hours || 0) * 60), pay_minutes: Math.round(ph * 60), amount: otPayFor(ot, ph, basicHourly, st), by: r.decided_by ? dNames[r.decided_by] || '' : 'اعتماد تلقائي', pay_date: last }));
  const sumKind = (k) => round2(adj.filter((a) => a.kind === k).reduce((s, a) => s + a.amount, 0));
  const bonuses = sumKind('bonus'), manualDeductions = sumKind('deduction'), penalties = sumKind('penalty');
  const sumCat = (c) => round2(adj.filter((x) => x.kind === 'deduction' && (x.category || '') === c).reduce((t, x) => t + x.amount, 0));
  const manualSocial = sumCat('social'), manualMedical = sumCat('medical'), manualTax = sumCat('tax'), manualOther = round2(manualDeductions - manualSocial - manualMedical - manualTax);
  // المرتب بيتحسب يوم بيوم: كل يوم بيعدّي (من أول الشهر أو من تاريخ التعيين) بيستحق فيه الموظف أجر يوم = (الأساسي + البدلات) ÷ عدد أيام الشهر
  // الشهر المنتهي = كل أيام الشهر (مرتب كامل)، والشهر الجاري = الأيام اللي خلصت (النهارده بيتحسب لما يوم العمل يخلص: انصراف أو نهاية الوردية)
  const startAcc = user.hire_date > first ? user.hire_date : first;
  // أجر اليوم بيتحسب لما «يوم العمل يخلص»: الموظف يسجّل انصراف، أو ساعات الوردية تخلص (الوقت عدّى نهاية الوردية). غير كده اليوم لسه ما اتحسبش؛ أما الجزاءات (تأخير...) فبتتحسب فوراً
  const t0 = attByDate[today], nowMin = tzParts().minutes;
  const dayEnded = (t0 && t0.check_out) || (toMin(user.shift_end) > toMin(user.shift_start) && nowMin >= toMin(user.shift_end));
  const yesterday = new Date(new Date(today + 'T00:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
  // آخر يوم في الشهر: المرتب كله (الأساسي والبدلات) بيتجمّع من أول اليوم، من غير ما نستنى نهاية الوردية
  const lastDayReached = close || today >= last;
  const accUpto = close ? upto : lastDayReached || (upto >= today && dayEnded) ? (upto < today ? upto : today) : (upto < yesterday ? upto : yesterday);
  const elapsed = startAcc <= accUpto ? [...eachDay(startAcc, accUpto)].length : 0;
  // الشهر الكامل = المرتب كله، بشرط إن الموظف اتعيّن قبل أول الشهر ومااتوقفش في نصه
  // (قبل كده الموظف الموقوف في نص شهر فات كان بياخد مرتب الشهر كامل لأن الشرط ما كانش بيبص على تاريخ الإيقاف)
  const fullMonth = lastDayReached && user.hire_date <= first && upto >= last;
  const accruedDays = fullMonth ? wageDays : Math.min(wageDays, elapsed);
  const accruedBasic = round2(((Number(user.base_salary) || 0) / wageDays) * accruedDays), accruedAllowances = round2(((Number(user.allowances) || 0) / wageDays) * accruedDays);
  const compensationPay = round2(compPay);
  const gross = round2(accruedBasic + accruedAllowances + bonuses + overtimePay + compensationPay);
  // قسط القرض بيتحصل آخر يوم في الشهر: بيدخل المرتب لما الشهر يخلص (أو اليوم يبقى آخر يوم فيه)
  const loanItems = loanRows.filter((l) => l.include_payroll !== 0).flatMap((l) => loanSchedule(l, today).filter((x) => x.month === month && x.due <= (close ? last : today)).map((x) => ({ loan_id: l.id, name: l.name, n: x.n, of: l.installments, amount: x.amount, due: x.due })));
  const loanDeduction = round2(loanItems.reduce((t, x) => t + x.amount, 0));
  // الإجازة والإذن بدون مرتب: بيتخصم أجر الأيام/الساعات (من غير جزاء غياب)
  const unpaidDeduction = round2(unpaidLeaveCount * dailyRate + unpaidPermHours * hourlyRate);
  const totalDeductions = round2(lateDeduction + absenceDeduction + manualDeductions + penalties + loanDeduction + unpaidDeduction);
  return {
    user_id: user.id, name: user.name, job_title: user.job_title, department: user.department, month,
    base_salary: user.base_salary, allowances: user.allowances, accrued_days: accruedDays, accrued_basic: accruedBasic, accrued_allowances: accruedAllowances,
    daily_rate: dailyRate, pen_daily_rate: penDailyRate, wage_days: wageDays,
    work_days: workDays, present_days: presentDays, absent_days: absentDays, leave_days: leaveDays,
    late_days: lateDays, late_minutes: lateMinutes, early_minutes: earlyMinutes, partial_days: partialDays, overtime_hours: overtimeHours, permission_hours: permissionHours,
    penalty_policy: pen ? pen.name : null, overtime_policy: ot ? ot.name : null, leave_profile: prof ? prof.name : null,
    holiday_days: holidayDays, off_days_worked: offDaysWorked, comp_days: compDays, compensation_pay: compensationPay,
    overtime_pay: overtimePay, overtime_items: overtimeItems, bonuses, late_deduction: lateDeduction, absence_deduction: absenceDeduction, unpaid_deduction: unpaidDeduction, unpaid_leave_days: unpaidLeaveCount, unpaid_permission_hours: unpaidPermHours,
    manual_deductions: manualDeductions, manual_social: manualSocial, manual_medical: manualMedical, manual_tax: manualTax, manual_other: manualOther, penalties, loan_deduction: loanDeduction, loan_items: loanItems, gross, total_deductions: totalDeductions,
    net: round2(gross - totalDeductions), adjustments: adj,
  };
}

// حقائق موعد عمل الموظف اللي بتأثر على أسعار الجزاءات: الاستراحة غير المدفوعة، وزن اليوم، لزوم تسجيل الحضور، وساعات الوردية المدفوعة.
// مصدر واحد لكشف المرتب وتاب الجزاءات واللوحة (قبل كده كل واحد كان بيحسبها لوحده فأجر الدقيقة كان بيطلع مختلف بين المالية ونافذة الجزاء)
function scheduleFacts(user, pctx) {
  const prof = profileOf(user, pctx), sch = scheduleOf(user, pctx);
  // لو موعد العمل متفعّل فيه «تجاوز إعدادات الاستراحة»: استراحة الموعد هي غير المدفوعة بدل ملف الإجازة
  const unpaidBreak = sch && sch.break_override === true ? Math.max(0, Number(sch.brk) || 0) : prof && prof.break_paid === false ? Math.max(0, Number(prof.break_min) || 0) : 0;
  return {
    unpaidBreak,
    dayWeight: sch && Number(sch.weight) > 0 ? Number(sch.weight) : 1, // وزن يوم العمل (نصف يوم = 0.5)
    needPunch: !(sch && sch.require_start === false), // لو تسجيل الدخول مش مطلوب: اليوم من غير حضور مش غياب
    shiftHours: Math.max(1, (shiftMinutes(user.shift_start, user.shift_end) - unpaidBreak) / 60),
  };
}
module.exports = { scheduleFacts, otIgnored, computeMonth, getPolicyCtx, getTiers, graceOf, scheduleOf, holidayMap, invalidatePolicyCtx, otPayFor, policiesFor, policyLate, policyOvertime, profileOf, syncAutoOvertime, tierDeduction };