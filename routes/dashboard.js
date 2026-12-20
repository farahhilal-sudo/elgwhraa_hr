'use strict';
/* routes/dashboard.js — لوحة المعلومات: /dashboard و /dash/* */
const { eachDay, isDate, shiftMinutes, toMin } = require('../lib/utils');
const { db } = require('../src/db');
const { round2, toId } = require('../src/helpers');
const { dashData, dashRange, dashUsers, isWeekendDay } = require('../src/dash-data');
const { settings, tzParts } = require('../src/bootstrap');
const { ALL_TYPES, LEAVE_TYPES, REQUEST_TYPES } = require('../src/constants');
const { auth, need, wrap } = require('../src/middleware');
const { getPolicyCtx, getTiers, graceOf, holidayMap, otIgnored, otPayFor, policiesFor, policyOvertime, profileOf, scheduleFacts, tierDeduction } = require('../src/payroll-engine');
const { absentDay, occurrences, partialDay, presentDay } = require('../src/penalty-rules');
const { userRates } = require('../src/pay-rates');


module.exports = function register(app) {
// حضور/تأخير/غياب/إجازة لكل يوم في المدى (العطلات الأسبوعية والرسمية مش بتتحسب)
app.get('/api/dash/daily', auth, need('dashboard.view'), wrap(async (req, res) => {
  const { from, to, today } = dashRange(req.query);
  const [st, users, pctx] = await Promise.all([settings(), dashUsers(req.query), getPolicyCtx()]);
  const { att, covered } = await dashData(users, from, to), hmap = holidayMap(pctx, from, to), days = [];
  for (const d of eachDay(from, to)) {
    const row = { date: d, present: 0, late: 0, absent: 0, leave: 0 };
    if (!isWeekendDay(st, d) && !hmap.has(d)) for (const u of users) {
      if (d < u.hire_date) continue;
      const a = att.get(u.id + '|' + d);
      if (a && a.check_in) a.late_minutes > 0 ? row.late++ : row.present++;
      else if (covered.has(u.id + '|' + d)) row.leave++;
      else if (d < today) row.absent++;
    }
    days.push(row);
  }
  res.json({ days });
}));
// الطلبات حسب النوع والحالة
app.get('/api/dash/requests', auth, need('dashboard.view'), wrap(async (req, res) => {
  const { from, to } = dashRange(req.query);
  const users = await dashUsers(req.query), ids = new Set(users.map((u) => u.id));
  const only = ALL_TYPES[req.query.type] ? req.query.type : null;
  const rows = Object.entries(ALL_TYPES).filter(([k]) => !only || k === only).map(([k, label]) => ({ type: k, label, total: 0, pending: 0, approved: 0, rejected: 0 }));
  const by = Object.fromEntries(rows.map((r) => [r.type, r]));
  for (const r of await db.all('SELECT user_id,type,status FROM requests WHERE from_date BETWEEN ? AND ?', from, to)) {
    if (!ids.has(r.user_id) || !by[r.type]) continue;
    by[r.type].total++; if (r.status in by[r.type]) by[r.type][r.status]++;
  }
  const totals = rows.reduce((t, r) => ({ total: t.total + r.total, pending: t.pending + r.pending, approved: t.approved + r.approved, rejected: t.rejected + r.rejected }), { total: 0, pending: 0, approved: 0, rejected: 0 });
  res.json({ rows, totals });
}));
// توزيع تسجيلات الحضور والانصراف على ساعات اليوم
app.get('/api/dash/hourly', auth, need('dashboard.view'), wrap(async (req, res) => {
  const { from, to } = dashRange(req.query);
  const users = await dashUsers(req.query), ids = new Set(users.map((u) => u.id));
  const inn = Array(24).fill(0), out = Array(24).fill(0);
  for (const a of await db.all('SELECT user_id,check_in,check_out FROM attendance WHERE date BETWEEN ? AND ?', from, to)) {
    if (!ids.has(a.user_id)) continue;
    if (a.check_in) inn[Math.floor(tzParts(new Date(a.check_in)).minutes / 60)]++;
    if (a.check_out) out[Math.floor(tzParts(new Date(a.check_out)).minutes / 60)]++;
  }
  res.json({ in: inn, out });
}));
// تجميع لكل موظف في المدى: غياب، تأخير، إضافي، ساعات عمل، وقيمها (نفس منطق computeMonth)
app.get('/api/dash/agg', auth, need('dashboard.view'), wrap(async (req, res) => {
  const { from, to, today } = dashRange(req.query);
  const [st, tiers, users, pctx] = await Promise.all([settings(), getTiers(), dashUsers(req.query), getPolicyCtx()]);
  const upto = to < today ? to : today, lateFactor = parseFloat(st.late_factor || 1);
  // عدّاد تكرار الجزاءات بيبدأ كل شهر: بنحسب من أول شهر المدى، وبنجمّع بس من بداية المدى
  const evalFrom = from.slice(0, 7) + '-01', hmap = holidayMap(pctx, evalFrom, to);
  const { att, covered } = await dashData(users, evalFrom, to);
  const { otReqs } = await dashData(users, from, to);
  const fm = new Map((await db.all('SELECT user_id,date,kind,applied,ov_value,ov_unit FROM penalty_flags WHERE date BETWEEN ? AND ?', evalFrom, to)).map((f) => [`${f.user_id}|${f.date}|${f.kind}`, f]));
  const occ = occurrences();
  const list = users.map((u) => {
    const { pen, ot } = policiesFor(u, pctx);
    const { shiftHours, dayWeight, needPunch } = scheduleFacts(u, pctx); // نفس حقائق كشف المرتب (استراحة/وزن/لزوم الحضور)
    const rateAt = (m) => userRates(u, m, st, shiftHours); // أجر اليوم بيتغير حسب عدد أيام كل شهر في المدى
    let absentDays = 0, absentMoney = 0, lateMinutes = 0, earlyMinutes = 0, earlyMoney = 0, tierTotal = 0, partialTotal = 0, worked = 0;
    if (evalFrom <= upto) for (const d of eachDay(evalFrom, upto)) {
      if (d < u.hire_date || isWeekendDay(st, d) || hmap.has(d)) continue;
      const inRange = d >= from, rates = rateAt(d.slice(0, 7)), { dailyRate, hourlyRate } = rates;
      const a = att.get(u.id + '|' + d), fl = (k) => fm.get(`${u.id}|${d}|${k}`), ym = d.slice(0, 7);
      if (a && a.check_in) {
        if (pen) {
          const ev = presentDay(pen, { st, flags: { late: fl('late'), early: fl('early') }, late: a.late_minutes, early: a.early_minutes, rates, occ, uid: u.id, ym, weight: dayWeight });
          if (!inRange) continue;
          if (ev.late && ev.late.charged && !ev.late.edited) lateMinutes += ev.lm;
          if (ev.early && ev.early.charged && !ev.early.edited) earlyMinutes += ev.em;
          for (const [r, isEarly] of [[ev.late, false], [ev.early, true]]) if (r) { if (r.asAbsent) absentMoney += r.amount; else if (isEarly) earlyMoney += r.amount; else tierTotal += r.amount; }
          if (pen.partial_on && !a.check_out && d < today) { const pd = partialDay(pen, { f: fl('partial'), rates, occ, uid: u.id, ym }); if (pd.charged) partialTotal += pd.amount; }
        } else {
          if (!inRange) continue;
          const lm = a.late_minutes, em = a.early_minutes, wl = (fl('late') && !fl('late').applied), we = (fl('early') && !fl('early').applied);
          if (!wl) lateMinutes += lm; if (!we) { earlyMinutes += em; earlyMoney += (em / 60) * hourlyRate * lateFactor; }
          if (lm > 0 && !wl) tierTotal += tierDeduction(tiers, lm, dailyRate);
        }
        if (inRange && a.check_out) worked += Math.max(0, (new Date(a.check_out) - new Date(a.work_start || a.check_in)) / 60000);
      } else if (!covered.has(u.id + '|' + d) && d < today && needPunch) {
        const f = fl('absent'), ab = absentDay(pen, st, { f, rates, occ, uid: u.id, ym, weight: dayWeight });
        if (inRange) { if (!(f && !f.applied)) absentDays++; absentMoney += ab.amount; }
      }
    }
    const endRates = rateAt((to < today ? to : today).slice(0, 7)); // الإضافي مش متسجّل بتاريخ يومه هنا، فبنستخدم أجر آخر شهر في المدى
    const lateOnly = pen ? (pen.late_on ? tierTotal : 0) : (tiers.length ? tierTotal : (lateMinutes / 60) * endRates.hourlyRate * lateFactor);
    const otHours = otIgnored(u, pctx, ot) ? 0 : (otReqs.get(u.id) || []).reduce((t, h) => t + policyOvertime(ot, h), 0);
    return { id: u.id, name: u.name, department: u.department || '', job_title: u.job_title || '', absent_days: absentDays, late_minutes: lateMinutes,
      absence_deduction: round2(absentMoney), late_deduction: round2(lateOnly + earlyMoney + partialTotal),
      // الإضافي بيتحسب من أجر ساعة المرتب الأساسي بس (زي كشف المرتب) — قبل كده كانت اللوحة بتحسبه من الأساسي + البدلات فبيطلع أعلى من المرتب
      overtime_minutes: Math.round(otHours * 60), overtime_pay: otPayFor(ot, otHours, endRates.basicHourly, st), worked_minutes: Math.round(worked) };
  });
  const ids = new Set(users.map((u) => u.id));
  const adj = (await db.all('SELECT user_id,month,kind,amount FROM adjustments WHERE month BETWEEN ? AND ?', from.slice(0, 7), to.slice(0, 7))).filter((a) => ids.has(a.user_id));
  res.json({ users: list, adj, currency: st.currency });
}));

app.get('/api/dashboard', auth, need('dashboard.view'), wrap(async (req, res) => {
  const now = tzParts();
  const [st, users, attRows, leaveRows, pending, pctx] = await Promise.all([
    settings(),
    dashUsers(req.query),
    db.all('SELECT * FROM attendance WHERE date=?', now.date),
    db.all("SELECT user_id FROM requests WHERE status='approved' AND from_date<=? AND to_date>=? AND type IN ('annual_leave','sick_leave','emergency_leave','work_mission')", now.date, now.date),
    db.get("SELECT COUNT(*)::int AS c FROM requests WHERE status='pending'"),
    getPolicyCtx(),
  ]);
  const att = Object.fromEntries(attRows.map((a) => [a.user_id, a]));
  const leaves = leaveRows.map((r) => r.user_id);
  const dow = new Date(now.date + 'T00:00:00Z').getUTCDay();
  const weekendToday = String(st.weekend_days).split(',').map(Number).includes(dow) || holidayMap(pctx, now.date, now.date).has(now.date);
  const list = users.map((u) => {
    const a = att[u.id];
    let status = 'absent';
    if (a && a.check_in) status = a.late_minutes > 0 ? 'late' : 'present';
    else if (leaves.includes(u.id)) status = 'leave';
    else if (weekendToday) status = 'off';
    else if (now.minutes < toMin(u.shift_start) + graceOf(u, st, pctx)) status = 'not_yet';
    return { id: u.id, name: u.name, job_title: u.job_title, department: u.department, status, check_in: a?.check_in || null, check_out: a?.check_out || null, late_minutes: a?.late_minutes || 0 };
  });
  const count = (s) => list.filter((x) => x.status === s).length;
  res.json({
    date: now.date, total: list.length, present: count('present'), late: count('late'), absent: count('absent'),
    leave: count('leave'), not_yet: count('not_yet'), off: count('off'),
    pending_requests: pending.c,
    no_schedule: users.filter((u) => !u.shift_start || !u.shift_end).length,
    missing_face: users.filter((u) => !u.face_descriptor && !u.is_admin).length, list,
  });
}));
};