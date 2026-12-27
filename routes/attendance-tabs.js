'use strict';
/* routes/attendance-tabs.js — تابات الحضور: الجزاءات (وإعفاؤها من المرتب) وتقويم العمل وسجل رصيد الإجازات */
const { eachDay, isDate, isMonth, monthRange, shiftMinutes } = require('../lib/utils');
const { auth, need, wrap } = require('../src/middleware');
const { settings, tzParts } = require('../src/bootstrap');
const { round2, toId } = require('../src/helpers');
const { db } = require('../src/db');
const { REQUEST_TYPES } = require('../src/constants');
const { dashData, dashRange, dashUsers, isWeekendDay } = require('../src/dash-data');
const { getPolicyCtx, getTiers, holidayMap, policiesFor, profileOf, scheduleFacts } = require('../src/payroll-engine');
const { absentDay, occurrences, partialDay, presentDay } = require('../src/penalty-rules');
const { balances: leaveBalances } = require('../src/leave-balance');
const { userRates } = require('../src/pay-rates');

module.exports = function register(app) {
// جزاءات الحضور (غياب/تأخير/انصراف مبكر) يوم بيوم، مع حالة التطبيق على المرتب (بنفس سياسات الجزاءات والعطلات)
const penHandler = wrap(async (req, res) => {
  const { from, to, today } = dashRange(req.query);
  const [st, tiers, all, pctx] = await Promise.all([settings(), getTiers(), dashUsers(req.query), getPolicyCtx()]);
  const uid = toId(req.query.user_id), users = uid ? all.filter((u) => u.id === uid) : all;
  // عدّاد تكرار الجزاءات بيبدأ كل شهر: بنحسب من أول شهر المدى، وبنعرض بس اللي في المدى
  const evalFrom = from.slice(0, 7) + '-01', occ = occurrences();
  const { att, covered } = await dashData(users, evalFrom, to), hmap = holidayMap(pctx, evalFrom, to);
  const flags = new Map((await db.all('SELECT * FROM penalty_flags WHERE date BETWEEN ? AND ?', evalFrom, to)).map((f) => [`${f.user_id}|${f.date}|${f.kind}`, f]));
  const lateFactor = parseFloat(st.late_factor || 1), rows = [];
  const UNIT_AR = { days: 'الأيام', fixed: 'جنيه', hours: 'الساعات', minutes: 'الدقائق' };
  // صف الشريحة زي موارد: «تأخير شريحة 2» والكمية = دقائق الراتب (دقائق التأخير بعد السماحية × المعامل) والوحدة «الدقائق» — مش مبلغ بالجنيه
  const tierRow = (x, rt, label) => {
    const tr = x.tier, w = Number(x.would) || 0;
    if (!tr) return { reason: label, value: round2(w), unit: 'جنيه' };
    const name = `${label} شريحة ${tr.index}`;
    if (tr.kind === 'minutes') return { reason: name, value: rt.hourlyRate > 0 ? round2(w / (rt.hourlyRate / 60)) : round2(tr.penMinutes), unit: 'الدقائق' };
    if (tr.kind === 'hours') return { reason: name, value: rt.hourlyRate > 0 ? round2(w / rt.hourlyRate) : round2(tr.value), unit: 'الساعات' };
    if (tr.kind === 'day_fraction') return { reason: name, value: rt.dailyRate > 0 ? round2(w / rt.dailyRate) : round2(tr.value), unit: 'الأيام' };
    return { reason: name, value: round2(w), unit: 'جنيه' };
  };
  const push = (u, d, kind, reason, value, unit, pending = false) => {
    if (d < from) return;
    const f = flags.get(`${u.id}|${d}|${kind}`);
    const inf = info.find((x) => x.u.id === u.id), at = att.get(u.id + '|' + d);
    const orig = { value, unit };
    if (f && f.ov_value !== null && f.ov_value !== undefined) { value = Number(f.ov_value); unit = UNIT_AR[f.ov_unit] || 'الأيام'; }
    const rt = inf.ratesAt(d.slice(0, 7)); // أجر اليوم حسب عدد أيام شهر اليوم ده
    const amount = round2(unit === 'الأيام' ? value * rt.dailyRate : unit === 'الساعات' ? value * rt.hourlyRate : unit === 'الدقائق' ? (value / 60) * rt.hourlyRate : value);
    rows.push({ user_id: u.id, user_name: u.name, department: u.department || '', date: d, kind, reason, value, unit, amount, edited: !!(f && f.ov_value !== null && f.ov_value !== undefined), orig_value: orig.value, orig_unit: orig.unit, check_in: at ? at.check_in : null, check_out: at ? at.check_out : null, from: 'المرتب', applied: f ? !!f.applied : !pending, pending: !f && pending, by: f ? f.by_name : '', at: f ? f.at : null, note: f ? f.note : '' });
  };
  const info = users.map((u) => {
    // نفس حقائق كشف المرتب (استراحة غير مدفوعة / وزن اليوم / لزوم الحضور) عشان أجر الدقيقة يطلع واحد في المالية وهنا
    const { pen } = policiesFor(u, pctx), { shiftHours, dayWeight, needPunch } = scheduleFacts(u, pctx);
    // الجزاءات بتتحسب على أجر اليوم/الساعة بتاع الجزاءات (الأساسي بس افتراضياً — إعداد penalty_basis، مع الحد الأقصى penalty_base_cap)
    return { u, pen, dayWeight, needPunch, ratesAt: (m) => { const r = userRates(u, m, st, shiftHours); return { ...r, dailyRate: r.penDailyRate, hourlyRate: r.penHourlyRate }; } };
  });
  for (const d of eachDay(evalFrom, to < today ? to : today)) {
    if (isWeekendDay(st, d) || hmap.has(d)) continue;
    for (const { u, pen, ratesAt, dayWeight, needPunch } of info) {
      const rates = ratesAt(d.slice(0, 7)), { dailyRate, hourlyRate } = rates, ym = d.slice(0, 7);
      if (d < u.hire_date) continue;
      const a = att.get(u.id + '|' + d), fl = (k) => flags.get(`${u.id}|${d}|${k}`);
      if (a && a.check_in) {
        if (pen) {
          const ev = presentDay(pen, { st, flags: { late: fl('late'), early: fl('early') }, late: a.late_minutes, early: a.early_minutes, rates, occ, uid: u.id, ym, weight: dayWeight });
          if (ev.late) { if (ev.late.asAbsent) push(u, d, 'late', 'جزاء تسجيل الحضور المتأخر', round2(ev.late.days), 'الأيام', ev.late.pending); else { const q = tierRow(ev.late, rates, 'تأخير'); push(u, d, 'late', q.reason, q.value, q.unit, ev.late.pending); } }
          if (ev.early) { if (ev.early.asAbsent) push(u, d, 'early', 'جزاء تسجيل الانصراف مبكرًا', round2(ev.early.days), 'الأيام', ev.early.pending); else { const q = tierRow(ev.early, rates, 'انصراف مبكر'); push(u, d, 'early', q.reason, q.value, q.unit, ev.early.pending); } }
          // «بدون تسجيل انصراف»: كان بيتخصم في المرتب من غير ما يظهر هنا (فمكانش ينفع تعفيه أو تعدّله). دلوقتي بيظهر زي باقي الجزاءات
          if (pen.partial_on && !a.check_out && d < today) { const pd = partialDay(pen, { f: fl('partial'), rates, occ, uid: u.id, ym }); push(u, d, 'partial', 'جزاء عدم تسجيل الانصراف', round2(pd.value), pd.unit === 'fixed' ? 'جنيه' : 'الأيام', pd.pending); }
        } else {
          const lm = a.late_minutes, em = a.early_minutes;
          if (lm > 0) {
            if (tiers.length) { const t = tiers.find((x) => lm >= x.from_minutes && (x.to_minutes === null || lm <= x.to_minutes)); if (t) push(u, d, 'late', `جزاء التأخير (${lm} دقيقة)`, t.value, t.kind === 'fixed' ? 'جنيه' : 'الأيام'); }
            else push(u, d, 'late', `جزاء التأخير (${lm} دقيقة)`, round2((lm / 60) * lateFactor), 'الساعات');
          }
          if (em > 0) push(u, d, 'early', 'جزاء تسجيل الانصراف مبكرًا', round2((em / 60) * lateFactor), 'الساعات');
        }
      } else if (!covered.has(u.id + '|' + d) && d < today && needPunch) {
        const ab = absentDay(pen, st, { f: fl('absent'), rates, occ, uid: u.id, ym, weight: dayWeight });
        if (!ab.off && ab.days > 0) push(u, d, 'absent', 'جزاء عدم الحضور', round2(ab.days), 'الأيام', ab.pending);
      }
    }
  }
  const reason = ['absent', 'late', 'early', 'partial'].includes(req.query.reason) ? req.query.reason : null;
  res.json({ rows: rows.filter((r) => !reason || r.kind === reason).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.user_name.localeCompare(b.user_name))).slice(0, 3000) });
});
app.get('/api/att/penalties', auth, need('attendance.view_all'), penHandler);
// جزاءاتي (تطبيق الموظف): نفس الحساب بالظبط لكن لحساب الموظف نفسه بس
app.get('/api/att/penalties/mine', auth, (req, res, next) => { req.query = { ...req.query, user_id: String(req.user.id) }; next(); }, penHandler);
app.post('/api/att/penalties/flag', auth, need('attendance.edit'), wrap(async (req, res) => {
  const items = Array.isArray(req.body && req.body.items) ? req.body.items.slice(0, 500) : [];
  const applied = req.body.applied === false || req.body.applied === 0 ? 0 : 1, note = String(req.body.note || '').slice(0, 200);
  if (!items.length) return res.status(400).json({ error: 'اختار عنصر واحد على الأقل' });
  for (const it of items) {
    const uid = toId(it.user_id);
    if (!uid || !isDate(it.date) || !['absent', 'late', 'early', 'partial'].includes(it.kind)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
    if (!(await db.get('SELECT id FROM users WHERE id=?', uid))) return res.status(404).json({ error: 'موظف غير موجود' });
    await db.run(`INSERT INTO penalty_flags(user_id,date,kind,applied,note,by_user,by_name,at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,date,kind) DO UPDATE SET applied=excluded.applied, note=excluded.note, by_user=excluded.by_user, by_name=excluded.by_name, at=excluded.at`,
      uid, it.date, it.kind, applied, note, req.user.id, req.user.name, new Date().toISOString());
  }
  const b = req.body || {}, hasOv = b.value !== undefined && b.value !== null && b.value !== '';
  if (hasOv && (!(Number(b.value) >= 0) || !['days', 'fixed', 'hours', 'minutes'].includes(b.unit))) return res.status(400).json({ error: 'قيمة التعديل غير صحيحة' });
  if (hasOv || b.reset) for (const it of items) await db.run('UPDATE penalty_flags SET ov_value=?, ov_unit=? WHERE user_id=? AND date=? AND kind=?', hasOv ? Number(b.value) : null, hasOv ? b.unit : null, toId(it.user_id), it.date, it.kind);
  res.json({ ok: true, count: items.length });
}));
// تقويم العمل: حالة كل يوم في الشهر + العطلات الأسبوعية والرسمية
app.get('/api/att/calendar', auth, need('attendance.view_all'), wrap(async (req, res) => {
  const month = isMonth(req.query.month) ? req.query.month : tzParts().date.slice(0, 7);
  const [first, last] = monthRange(month), today = tzParts().date;
  const [st, users, pctx] = await Promise.all([settings(), dashUsers({}), getPolicyCtx()]);
  const { att, covered } = await dashData(users, first, last), hmap = holidayMap(pctx, first, last), days = [];
  for (const d of eachDay(first, last)) {
    const row = { date: d, present: 0, late: 0, absent: 0, leave: 0, weekend: isWeekendDay(st, d), holidays: hmap.has(d) ? [String(hmap.get(d))] : [] };
    if (!row.weekend && !row.holidays.length) for (const u of users) {
      if (d < u.hire_date) continue;
      const a = att.get(u.id + '|' + d);
      if (a && a.check_in) a.late_minutes > 0 ? row.late++ : row.present++;
      else if (covered.has(u.id + '|' + d)) row.leave++;
      else if (d < today) row.absent++;
    }
    days.push(row);
  }
  res.json({ month, days, employees: users.length });
}));
// سجل رصيد الإجازات السنوية
app.get('/api/att/balance', auth, need('attendance.view_all'), wrap(async (req, res) => {
  const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : tzParts().date.slice(0, 4);
  const uid = toId(req.query.user_id), pctx = await getPolicyCtx(), users = (await dashUsers({})).filter((u) => !uid || u.id === uid), ids = new Set(users.map((u) => u.id));
  const reqs = (await db.all("SELECT * FROM requests WHERE status='approved' AND type IN ('annual_leave','sick_leave','emergency_leave') AND from_date LIKE ? ORDER BY from_date", year + '%')).filter((r) => ids.has(r.user_id));
  const rows = [];
  for (const u of users) {
    const lb = (await leaveBalances(u, `${year}-12-31`)).annual, open = lb.full + lb.carry; // الرصيد السنوي + المرحّل من السنة اللي فاتت
    let bal = open;
    rows.push({ user_id: u.id, user_name: u.name, date: `${year}-01-01`, type: 'رصيد افتتاحي', days: open, change: open, balance: bal });
    for (const r of reqs.filter((x) => x.user_id === u.id)) {
      const days = [...eachDay(r.from_date, r.to_date)].length, annual = r.type === 'annual_leave';
      if (annual) bal -= days;
      rows.push({ user_id: u.id, user_name: u.name, date: r.from_date, type: REQUEST_TYPES[r.type], days, change: annual ? -days : 0, balance: bal });
    }
  }
  res.json({ year, rows });
}));
};