'use strict';
/* routes/attendance-admin.js — الحضور (إدارة): قائمة وتعديل يدوي وحذف */
const { isDate, isHHMM, toMin, workStartIso, zonedToUtc } = require('../lib/utils');
const { auth, need, wrap } = require('../src/middleware');
const { settings, tzParts } = require('../src/bootstrap');
const { audit, toId } = require('../src/helpers');
const { db, NOW } = require('../src/db');
const { LEAVE_TYPES } = require('../src/constants');
const { getPolicyCtx, graceOf, scheduleOf, syncAutoOvertime } = require('../src/payroll-engine');


// نهاية الوردية الفعلية: بتتأخر بقدر التأخير (الوردية جوه اليوم بس)
const endOf = (u, late) => Math.min(1439, toMin(u.shift_end) + (toMin(u.shift_end) > toMin(u.shift_start) ? Number(late) || 0 : 0));
module.exports = function register(app) {

/* ----- تعديل حالة يوم: إجازة / عطلة / غياب (الإجازة بتتسجل كطلب يوم واحد موافَق عليه) ----- */
const DAY_LEAVES = ['annual_leave', 'emergency_leave', 'sick_leave', 'unpaid_leave'];
const leavesOn = async (uid, date) => (await db.all("SELECT * FROM requests WHERE user_id=? AND status='approved' AND from_date<=? AND to_date>=? ORDER BY id DESC", uid, date, date))
  .filter((r) => LEAVE_TYPES.includes(r.type));
// بيلغي إجازات اليوم الواحد بس (الإجازة اللي على كذا يوم بتتعدّل من الطلبات)
async function clearDayLeaves(uid, date) {
  for (const r of await leavesOn(uid, date)) {
    if (r.from_date !== r.to_date) continue;
    let meta = {}; try { meta = JSON.parse(r.meta || '{}') || {}; } catch { /* تجاهل */ }
    if (meta.day_edit) await db.run('DELETE FROM requests WHERE id=?', r.id);
    else await db.run("UPDATE requests SET status='rejected', decision_note=? WHERE id=?", 'اتلغت من تعديل الحضور', r.id);
  }
}
app.get('/api/attendance/day-status', auth, need('attendance.edit'), wrap(async (req, res) => {
  const uid = toId(req.query.user_id);
  if (!uid || !isDate(req.query.date)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  const r = (await leavesOn(uid, req.query.date))[0];
  res.json({ type: r ? r.type : null });
}));
app.post('/api/attendance/day-status', auth, need('attendance.edit'), wrap(async (req, res) => {
  const { user_id, date, status, leave_type, note = '' } = req.body || {};
  const uid = toId(user_id), u = uid && await db.get('SELECT * FROM users WHERE id=?', uid);
  const type = status === 'leave' ? (DAY_LEAVES.includes(leave_type) ? leave_type : null) : { off: 'day_off', holiday: 'day_holiday', absent: '' }[status];
  if (!u || !isDate(date) || type === null || type === undefined) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  const long = (await leavesOn(u.id, date)).find((r) => r.from_date !== r.to_date);
  if (long) return res.status(409).json({ error: `اليوم ده ضمن إجازة من ${long.from_date} إلى ${long.to_date}، عدّلها من الطلبات` });
  await clearDayLeaves(u.id, date);
  const rec = await db.get('SELECT id FROM attendance WHERE user_id=? AND date=?', u.id, date);
  if (rec) { await db.run('DELETE FROM attendance WHERE id=?', rec.id); await syncAutoOvertime(u, date, null, await settings()); }
  if (type) {
    await db.run(`INSERT INTO requests(user_id,type,from_date,to_date,reason,status,meta,created_by,decided_by,decided_at) VALUES(?,?,?,?,?,'approved',?,?,?,${NOW})`,
      u.id, type, date, date, String(note || 'تعديل من سجل الحضور').slice(0, 200), JSON.stringify({ day_edit: 1 }), req.user.id, req.user.id);
  }
  await audit(req, 'attendance.day_status', `${u.name} ${date}`, type || 'absent');
  res.json({ ok: true });
}));

/* ----- سجل الحضور للجميع ----- */
app.get('/api/attendance', auth, need('attendance.view_all'), wrap(async (req, res) => {
  const now = tzParts().date;
  const from = isDate(req.query.from) ? req.query.from : now.slice(0, 7) + '-01';
  const to = isDate(req.query.to) ? req.query.to : now;
  const uid = toId(req.query.user_id);
  res.json(await db.all(`SELECT a.*, EXISTS(SELECT 1 FROM attendance_photos p WHERE p.attendance_id=a.id AND p.kind='in') AS in_photo, EXISTS(SELECT 1 FROM attendance_photos p WHERE p.attendance_id=a.id AND p.kind='out') AS out_photo, u.name AS user_name, u.department, u.job_title, u.location_ids, u.manager_id, m.name AS manager_name, u.shift_start, u.shift_end, u.username, u.phone, u.employee_code, ed.name AS edited_by_name FROM attendance a JOIN users u ON u.id=a.user_id LEFT JOIN users m ON m.id=u.manager_id LEFT JOIN users ed ON ed.id=a.edited_by
    WHERE a.date BETWEEN ? AND ? ${uid ? 'AND a.user_id=?' : ''} ORDER BY a.date DESC, u.name LIMIT 1000`, ...(uid ? [from, to, uid] : [from, to])));
}));
app.post('/api/attendance', auth, need('attendance.edit'), wrap(async (req, res) => {
  const { user_id, date, check_in, check_out, note = '' } = req.body || {};
  const uid = toId(user_id);
  const u = uid && await db.get('SELECT * FROM users WHERE id=?', uid);
  if (!u || !isDate(date)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  for (const t of [check_in, check_out]) if (t && !isHHMM(t)) return res.status(400).json({ error: 'صيغة الوقت غير صحيحة' });
  const tz = (await settings()).timezone || 'Africa/Cairo'; // (كانت +03:00 ثابتة، فكانت بتغلط ساعة شتاءً)
  const mk = (t) => (t ? zonedToUtc(date, t, tz).toISOString() : null);
  const ci = mk(check_in), co = mk(check_out);
  const pctx = await getPolicyCtx(), sch = scheduleOf(u, pctx), grace = graceOf(u, await settings(), pctx);
  // نفس قاعدة تسجيل الحضور بالبصمة: الوصول لحد نهاية نطاق الحضور (ci_to) + السماحية مش تأخير، وغير كده التأخير بيتحسب من بداية الوردية
  const start = toMin(u.shift_start), winEnd = sch && sch.ci_to && toMin(sch.ci_to) > start ? toMin(sch.ci_to) : start;
  const late = check_in && toMin(check_in) > winEnd + grace ? toMin(check_in) - start : 0;
  const early = check_out ? Math.max(0, endOf(u, late) - toMin(check_out)) : 0;
  await db.run(`INSERT INTO attendance(user_id,date,check_in,check_out,late_minutes,early_minutes,note,edited_by,work_start) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id,date) DO UPDATE SET work_start=excluded.work_start, check_in=excluded.check_in, check_out=excluded.check_out, late_minutes=excluded.late_minutes, early_minutes=excluded.early_minutes, note=excluded.note, edited_by=excluded.edited_by`,
    u.id, date, ci, co, late, early, String(note).slice(0, 200), req.user.id, ci ? workStartIso(ci, date, u.shift_start, tz) : null);
  if (check_in) await clearDayLeaves(u.id, date);
  await syncAutoOvertime(u, date, check_out ? toMin(check_out) : null, await settings());
  await audit(req, 'attendance.edit', `${u.name} ${date}`, `in=${check_in || '-'} out=${check_out || '-'}`);
  res.json({ ok: true });
}));
// تسجيل انصراف موظف نيابةً عنه (لمن عنده attendance.edit): بالوقت الحالي، ونفس حساب الانصراف المبكر والوقت الإضافي التلقائي زي بصمته
app.post('/api/attendance/checkout', auth, need('attendance.edit'), wrap(async (req, res) => {
  const uid = toId((req.body || {}).user_id);
  const u = uid && await db.get('SELECT * FROM users WHERE id=?', uid);
  if (!u || u.is_admin) return res.status(404).json({ error: 'الموظف غير موجود' });
  const now = tzParts(), st = await settings();
  const rec = await db.get('SELECT * FROM attendance WHERE user_id=? AND date=?', u.id, now.date);
  if (!rec || !rec.check_in) return res.status(400).json({ error: 'الموظف لم يسجّل حضوراً اليوم' });
  if (rec.check_out) return res.status(409).json({ error: 'تم تسجيل الانصراف بالفعل' });
  const early = Math.max(0, endOf(u, rec.late_minutes) - now.minutes);
  const note = ((rec.note ? rec.note + ' · ' : '') + 'انصراف سجّله ' + req.user.name).slice(0, 200);
  const up = await db.run('UPDATE attendance SET check_out=?, early_minutes=?, note=? WHERE id=? AND check_out IS NULL', new Date().toISOString(), early, note, rec.id);
  if (!up.rowCount) return res.status(409).json({ error: 'تم تسجيل الانصراف بالفعل' });
  await syncAutoOvertime(u, now.date, now.minutes, st);
  await audit(req, 'attendance.manual_checkout', `${u.name} ${now.date}`);
  res.json({ ok: true });
}));
/* ----- تسجيل حضور/انصراف يدوي من كارت الموظف: موعد العمل + المكاتب المتاحة للشاشة ----- */
app.get('/api/attendance/punch-info/:uid', auth, need('attendance.edit'), wrap(async (req, res) => {
  const u = await db.get('SELECT * FROM users WHERE id=?', toId(req.params.uid));
  if (!u || u.is_admin) return res.status(404).json({ error: 'الموظف غير موجود' });
  const pctx = await getPolicyCtx(), sch = scheduleOf(u, pctx);
  let ids = []; try { ids = JSON.parse(u.location_ids || '[]'); } catch { /* تجاهل */ }
  const all = await db.all('SELECT id, name FROM work_locations ORDER BY id');
  const mine = all.filter((l) => ids.includes(l.id));
  res.json({ shift_start: u.shift_start, shift_end: u.shift_end, schedule_name: (sch && sch.name) || '', offices: (mine.length ? mine : all).map((l) => l.name) });
}));
// (اسم المسار manual-punch عشان /api/attendance/punch بتاع تسجيل الموظف من التطبيق وكان بيسبق ده ويرفض الويب)
// kind=in: يفتح سجل اليوم بوقت الحضور (نفس حساب التأخير)، kind=out: يقفل سجل مفتوح (نفس حساب الانصراف المبكر والإضافي التلقائي)
app.post('/api/attendance/manual-punch', auth, need('attendance.edit'), wrap(async (req, res) => {
  const { user_id, kind, date, time, location = '', note = '' } = req.body || {};
  const u = await db.get('SELECT * FROM users WHERE id=?', toId(user_id));
  if (!u || u.is_admin) return res.status(404).json({ error: 'الموظف غير موجود' });
  if (!['in', 'out'].includes(kind) || !isDate(date) || !isHHMM(time)) return res.status(400).json({ error: 'بيانات غير صحيحة' });
  const st = await settings(), tz = st.timezone || 'Africa/Cairo', at = zonedToUtc(date, time, tz);
  if (at.getTime() > Date.now() + 5 * 60000) return res.status(400).json({ error: 'لا يمكن تسجيل وقت في المستقبل' });
  const iso = at.toISOString(), where = String(location || '').trim().slice(0, 80);
  const who = 'سجّله ' + req.user.name, userNote = String(note || '').trim();
  const mkNote = (old) => ([old, userNote, who].filter(Boolean).join(' · ')).slice(0, 200);
  if (kind === 'in') {
    const rec = await db.get('SELECT * FROM attendance WHERE user_id=? AND date=?', u.id, date);
    if (rec && rec.check_in) return res.status(409).json({ error: 'تم تسجيل الحضور بالفعل في هذا اليوم' });
    const pctx = await getPolicyCtx(), sch = scheduleOf(u, pctx), grace = graceOf(u, st, pctx);
    const start = toMin(u.shift_start), winEnd = sch && sch.ci_to && toMin(sch.ci_to) > start ? toMin(sch.ci_to) : start;
    const late = toMin(time) > winEnd + grace ? toMin(time) - start : 0;
    if (rec) await db.run('UPDATE attendance SET check_in=?, work_start=?, late_minutes=?, in_loc=?, note=?, edited_by=? WHERE id=? AND check_in IS NULL', iso, workStartIso(iso, date, u.shift_start, tz), late, where, mkNote(rec.note), req.user.id, rec.id);
    else await db.run('INSERT INTO attendance(user_id,date,check_in,late_minutes,in_loc,note,edited_by,work_start) VALUES(?,?,?,?,?,?,?,?)', u.id, date, iso, late, where, mkNote(''), req.user.id, workStartIso(iso, date, u.shift_start, tz));
    await audit(req, 'attendance.manual_checkin', `${u.name} ${date}`, `in=${time}`);
    return res.json({ ok: true });
  }
  // انصراف: السجل المفتوح في اليوم المختار، وإلا سجل اليوم اللي قبله (وردية عابرة لنص الليل)
  const prev = new Date(date + 'T00:00:00Z'); prev.setUTCDate(prev.getUTCDate() - 1);
  let rec = await db.get('SELECT * FROM attendance WHERE user_id=? AND date=?', u.id, date);
  if (!rec || !rec.check_in || rec.check_out) {
    const p = await db.get('SELECT * FROM attendance WHERE user_id=? AND date=?', u.id, prev.toISOString().slice(0, 10));
    rec = p && p.check_in && !p.check_out && toMin(u.shift_end) <= toMin(u.shift_start) ? p : rec;
  }
  if (!rec || !rec.check_in) return res.status(400).json({ error: 'الموظف لم يسجّل حضوراً في هذا اليوم' });
  if (rec.check_out) return res.status(409).json({ error: 'تم تسجيل الانصراف بالفعل' });
  if (new Date(iso) <= new Date(rec.check_in)) return res.status(400).json({ error: 'وقت الانصراف لازم يكون بعد وقت الحضور' });
  const early = rec.date === date ? Math.max(0, endOf(u, rec.late_minutes) - toMin(time)) : 0;
  const up = await db.run('UPDATE attendance SET check_out=?, early_minutes=?, out_loc=?, note=?, edited_by=? WHERE id=? AND check_out IS NULL', iso, early, where, mkNote(rec.note), req.user.id, rec.id);
  if (!up.rowCount) return res.status(409).json({ error: 'تم تسجيل الانصراف بالفعل' });
  await syncAutoOvertime(u, rec.date, toMin(time), st);
  await audit(req, 'attendance.manual_checkout', `${u.name} ${rec.date}`, `out=${time}`);
  res.json({ ok: true });
}));
app.delete('/api/attendance/:id', auth, need('attendance.edit'), wrap(async (req, res) => {
  const id = toId(req.params.id);
  if (id) {
    const a = await db.get('SELECT a.date, a.user_id, u.name AS user_name FROM attendance a JOIN users u ON u.id=a.user_id WHERE a.id=?', id);
    if (a) {
      await db.run('DELETE FROM attendance WHERE id=?', id);
      const uu = await db.get('SELECT * FROM users WHERE id=?', a.user_id);
      if (uu) await syncAutoOvertime(uu, a.date, null, await settings());
      await audit(req, 'attendance.delete', `${a.user_name} ${a.date}`);
    }
  }
  res.json({ ok: true });
}));
};