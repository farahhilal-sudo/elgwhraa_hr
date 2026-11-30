'use strict';
/* routes/loans.js — القروض: بتتصرف في تاريخ الموافقة وبتتخصم من المرتب آخر يوم في الشهر */
const { auth, need, wrap } = require('../src/middleware');
const { db } = require('../src/db');
const { tzParts } = require('../src/bootstrap');
const { toId, notify } = require('../src/helpers');
const { isDate } = require('../lib/utils');
const { equalSchedule, loanState, normalizeSchedule } = require('../src/loans');

module.exports = function register(app) {
const decorate = (l, today) => ({ ...l, ...loanState(l, today) });

// schedule = [{amount,due}] (أقساط بتواريخها)؛ لو مش مبعوت بنعمل installments أقساط شهرية متساوية من شهر الصرف
async function createLoan({ user_id, name, amount, installments, schedule, include_payroll, date, note, request_id, by }) {
  const today = tzParts().date, on = isDate(date) ? date : today;
  const sched = schedule && schedule.length ? schedule : equalSchedule(Number(amount), installments, on.slice(0, 7));
  installments = sched.length;
  const lid = await db.insert('INSERT INTO loans(user_id,name,amount,installments,disbursed_on,start_month,schedule,include_payroll,note,request_id,created_by,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    user_id, String(name || 'سلفة').slice(0, 80), Number(amount), installments, on, sched[0].due.slice(0, 7), JSON.stringify(sched), include_payroll === false || include_payroll === 0 ? 0 : 1, String(note || '').slice(0, 300), request_id || null, by ? by.id : null, by ? by.name : '');
  try { await notify(user_id, `تمت الموافقة على ${String(name || 'سلفة').slice(0, 80)} بقيمة ${Number(amount)} جنيه على ${installments} ${installments > 1 ? 'أقساط' : 'قسط'}، وتبدأ الخصم من شهر ${sched[0].due.slice(0, 7)}`, 'adjust'); } catch (e) { console.error('loan notify failed:', e.message); }
  return lid;
}
app.locals.createLoan = createLoan;

app.get('/api/loans', auth, need('payroll.view'), wrap(async (req, res) => {
  const today = tzParts().date, w = [], args = [];
  if (toId(req.query.user_id)) { w.push('l.user_id=?'); args.push(toId(req.query.user_id)); }
  if (isDate(req.query.from)) { w.push('l.disbursed_on>=?'); args.push(req.query.from); }
  if (isDate(req.query.to)) { w.push('l.disbursed_on<=?'); args.push(req.query.to); }
  if (req.query.q) { w.push('(u.name ILIKE ? OR u.username ILIKE ? OR u.phone ILIKE ? OR l.name ILIKE ?)'); const q = `%${String(req.query.q).slice(0, 60)}%`; args.push(q, q, q, q); }
  const rows = await db.all(`SELECT l.*, u.name AS user_name, u.job_title FROM loans l JOIN users u ON u.id=l.user_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY l.id DESC LIMIT 1000`, ...args);
  const st = String(req.query.status || '');
  const out = rows.map((l) => decorate(l, today)).filter((l) => !st || l.state === st);
  const employees = await db.all('SELECT id,name FROM users WHERE active=1 AND is_admin=0 ORDER BY name');
  res.json({ rows: out, employees });
}));
// قرضي: القروض الخاصة بالموظف نفسه (بأقساطها) — للتطبيق
app.get('/api/loans/mine', auth, wrap(async (req, res) => {
  const today = tzParts().date, rows = await db.all('SELECT * FROM loans WHERE user_id=? ORDER BY id DESC', req.user.id);
  res.json({ rows: rows.map((l) => decorate(l, today)) });
}));
app.post('/api/loans', auth, need('payroll.manage'), wrap(async (req, res) => {
  const b = req.body || {}, uid = toId(b.user_id), amount = Number(b.amount);
  const u = uid && await db.get('SELECT id,name FROM users WHERE id=?', uid);
  if (!u) return res.status(400).json({ error: 'اختار الموظف' });
  if (!(amount > 0) || amount > 100000000) return res.status(400).json({ error: 'اكتب مبلغ القرض' });
  let schedule = null, inst = Number(b.installments) || 1;
  if (Array.isArray(b.schedule)) { const n = normalizeSchedule(b.schedule, amount); if (n.error) return res.status(400).json({ error: n.error }); schedule = n.schedule; }
  else if (!Number.isInteger(inst) || inst < 1 || inst > 60) return res.status(400).json({ error: 'عدد الأقساط من 1 إلى 60' });
  const id = await createLoan({ user_id: uid, name: b.name, amount, installments: inst, schedule, include_payroll: b.include_payroll !== false && b.include_payroll !== 0, date: b.date, note: b.note, by: req.user });
  res.json({ ok: true, id });
}));
app.get('/api/loans/:id', auth, need('payroll.view'), wrap(async (req, res) => {
  const l = await db.get('SELECT l.*, u.name AS user_name FROM loans l JOIN users u ON u.id=l.user_id WHERE l.id=?', toId(req.params.id));
  if (!l) return res.status(404).json({ error: 'القرض غير موجود' });
  res.json(decorate(l, tzParts().date));
}));
app.put('/api/loans/:id', auth, need('payroll.manage'), wrap(async (req, res) => {
  const id = toId(req.params.id), l = await db.get('SELECT * FROM loans WHERE id=?', id), b = req.body || {};
  if (!l) return res.status(404).json({ error: 'القرض غير موجود' });
  const cur = decorate(l, tzParts().date);
  const name = b.name !== undefined ? String(b.name).slice(0, 80) : l.name, note = b.note !== undefined ? String(b.note).slice(0, 300) : l.note;
  let inst = l.installments, amount = l.amount, sched = l.schedule, start = l.start_month;
  if (b.installments !== undefined || b.amount !== undefined || b.schedule !== undefined) {
    if (cur.paid > 0) return res.status(400).json({ error: 'اتحصّل جزء من القرض، مينفعش تغيير المبلغ أو الأقساط' });
    amount = Number(b.amount ?? l.amount);
    if (!(amount > 0)) return res.status(400).json({ error: 'المبلغ غير صحيح' });
    if (Array.isArray(b.schedule)) { const n = normalizeSchedule(b.schedule, amount); if (n.error) return res.status(400).json({ error: n.error }); sched = JSON.stringify(n.schedule); inst = n.schedule.length; start = n.schedule[0].due.slice(0, 7); }
    else {
      inst = Number(b.installments ?? l.installments);
      if (!Number.isInteger(inst) || inst < 1 || inst > 60) return res.status(400).json({ error: 'عدد الأقساط من 1 إلى 60' });
      const es = equalSchedule(amount, inst, l.start_month); sched = JSON.stringify(es); start = l.start_month;
    }
  }
  const inc = b.include_payroll === undefined ? (l.include_payroll === 0 ? 0 : 1) : (b.include_payroll === false || b.include_payroll === 0 ? 0 : 1);
  const status = b.status === 'cancelled' ? 'cancelled' : b.status === 'active' ? 'active' : l.status;
  await db.run('UPDATE loans SET name=?, note=?, installments=?, amount=?, schedule=?, start_month=?, include_payroll=?, status=? WHERE id=?', name, note, inst, amount, sched, start, inc, status, id);
  res.json({ ok: true });
}));
app.delete('/api/loans/:id', auth, need('payroll.manage'), wrap(async (req, res) => {
  const id = toId(req.params.id), l = await db.get('SELECT * FROM loans WHERE id=?', id);
  if (!l) return res.status(404).json({ error: 'القرض غير موجود' });
  if (loanState(l, tzParts().date).paid > 0) { await db.run("UPDATE loans SET status='cancelled' WHERE id=?", id); return res.json({ ok: true, cancelled: true }); }
  await db.run('DELETE FROM loans WHERE id=?', id);
  res.json({ ok: true });
}));
};
