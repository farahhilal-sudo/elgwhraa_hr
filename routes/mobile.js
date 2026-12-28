'use strict';
/* routes/mobile.js — واجهة تطبيق الموبايل (Flutter): /api/mobile/v1/*
 * بتترجم بيانات النظام لنفس الشكل اللي التطبيق متوقعه: كل رد ناجح بيتلف في { data: ... }، والأخطاء { error: "..." }.
 * العمليات (تسجيل حضور، طلبات، تسجيل دخول...) بتتحوّل لنفس مسارات الويب، فنفس القواعد والتحققات بتتطبق على الموبايل. */
const { eachDay, isDate, isMonth, monthRange, toMin } = require('../lib/utils');
const { db } = require('../src/db');
const { settings, tzParts } = require('../src/bootstrap');
const { auth, wrap } = require('../src/middleware');
const { can, toId } = require('../src/helpers');
const { ALL_TYPES, LEAVE_TYPES } = require('../src/constants');
const { getPolicyCtx, graceOf, holidayMap, profileOf, scheduleOf } = require('../src/payroll-engine');
const { parseCfg } = require('../src/shared');
const { monthRow } = require('./payroll');
const { balances: leaveBalances } = require('../src/leave-balance');
const { loanState } = require('../src/loans');

const BASE = '/api/mobile/v1';
const USERNAME_RE = /^[\p{L}\p{N}._-]{3,30}$/u;
const NOTIF_TITLES = {
  penalty: 'الجزاءات', hiring: 'التعيين', adjust: 'المكافآت والخصومات', doc_expiry: 'انتهاء المستندات', new_shift: 'وردية جديدة',
  comment_before: 'التعليقات قبل الحدث', comment_mine: 'التعليقات على طلباتي', signout_reminder: 'تذكير بتسجيل الانصراف', req_decision: 'قرارات الطلبات',
};
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const REQ_TYPE_IN = { annual_leave: 'annual_leave', sick_leave: 'sick_leave', unpaid_leave: 'unpaid_leave', permissions: 'permission', ignore_exception: 'ignore_exception', unpaid_permission: 'unpaid_permission' };
const kindLabel = { late: 'تأخير', early: 'انصراف مبكر', absent: 'غياب' };

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const d10 = (v) => String(v || '').slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
// تاريخ + HH:MM ← ISO من غير منطقة زمنية (الشركة هي المرجع، والتطبيق بيعرضه زي ما هو)
const localIso = (date, hm, dayOffset = 0) => {
  let d = date;
  if (dayOffset) { const x = new Date(date + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + dayOffset); d = x.toISOString().slice(0, 10); }
  const [h, m] = String(hm || '0:0').split(':').map(Number);
  return `${d}T${pad(h || 0)}:${pad(m || 0)}:00`;
};
// لحظة (UTC) ← ISO بتوقيت الشركة من غير منطقة
const instantIso = (v) => {
  if (!v) return null;
  const s = String(v), dt = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  if (Number.isNaN(dt.getTime())) return null;
  const p = tzParts(dt);
  return `${p.date}T${pad(Math.floor(p.minutes / 60))}:${pad(p.minutes % 60)}:${pad(Math.floor(dt.getTime() / 1000) % 60)}`;
};
const lastDay = (month) => monthRange(month)[1];
const statusOf = (s) => (['pending', 'approved', 'rejected'].includes(s) ? s : 'pending');

module.exports = function register(app) {
  /* بيحوّل الطلب لمسار الويب المقابل (مع تعديل الجسم/الرد). الرد الناجح بيتلف في { data } */
  const via = (target, { body, out, appMode } = {}) => (req, res, next) => {
    Promise.resolve().then(async () => (body ? body(req.body || {}, req) : req.body)).then((b) => {
      req.body = b; const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = target + q;
      if (appMode) req.headers['x-app-mode'] = '1';
      const orig = res.json.bind(res);
      res.json = (payload) => { if (res.statusCode >= 400) return orig(payload); try { return orig({ data: out ? out(payload, req) : payload }); } catch (e) { res.status(e.status || 400); return orig({ error: e.message }); } };
      app.handle(req, res, next);
    }).catch((e) => res.status(e.status || 400).json({ error: e.message || 'بيانات غير صحيحة' }));
  };
  // سجل بسيط لطلبات الموبايل (الطريقة، المسار، الحالة، الزمن) عشان تتبع أي بطء من لوج الاستضافة
  app.use(BASE, (req, res, next) => {
    const t0 = Date.now(), url = req.originalUrl.split('?')[0];
    res.on('finish', () => console.log(`[mobile] ${req.method} ${url} ${res.statusCode} ${Date.now() - t0}ms`));
    next();
  });
  // للمدير/المالك: ?user_id=X بيخلّي نفس مسارات الموظف (الجدول/السجل/الإحصائيات/الطلبات) ترجع بيانات الموظف ده
  const authAs = (req, res, next) => auth(req, res, async () => {
    try {
      const id = toId(req.query.user_id);
      if (id && id !== req.user.id) {
        if (!(req.user.is_admin || can(req.user, 'dashboard.view'))) return res.status(403).json({ error: 'ليس لديك صلاحية' });
        const t = await db.get('SELECT * FROM users WHERE id=?', id);
        if (!t) return res.status(404).json({ error: 'الموظف غير موجود' });
        req.user = t;
      }
      next();
    } catch (e) { console.error(e); res.status(500).json({ error: 'خطأ في الخادم' }); }
  });
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const get = (path, ...h) => app.get(BASE + path, ...h);
  const send = (res, data) => res.json({ data });

  /* ---------------- الدخول والتسجيل ---------------- */
  // الدخول باسم المستخدم أو البريد أو الموبايل
  app.post(BASE + '/auth/login', via('/api/login', {
    body: async (b) => {
      const id = String(b.identifier || b.username || '').trim().toLowerCase();
      if (!id) throw fail(400, 'اكتب اسم المستخدم أو البريد الإلكتروني');
      const u = await db.get("SELECT username FROM users WHERE lower(username)=? OR (email<>'' AND lower(email)=?) OR (phone<>'' AND phone=?) ORDER BY (lower(username)=?) DESC LIMIT 1", id, id, id, id);
      return { username: u ? u.username : id, password: b.password };
    },
    out: (p) => { if (p.user && p.user.must_change) throw fail(403, 'دي كلمة مرور مؤقتة: سجّل دخولك من الموقع مرة واحدة وغيّرها، وبعدين ادخل من التطبيق'); return { token: p.token, user: p.user }; },
  }));
  app.post(BASE + '/auth/register', via('/api/signup', {
    body: async (b) => {
      const email = String(b.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail(400, 'اكتب بريد إلكتروني صحيح');
      if (await db.get("SELECT 1 FROM users WHERE email<>'' AND lower(email)=?", email)) throw fail(409, 'البريد الإلكتروني مستخدم من قبل');
      let username = USERNAME_RE.test(email) ? email : email.split('@')[0].replace(/[^\p{L}\p{N}._-]/gu, '').slice(0, 26);
      if (username.length < 3) username = (username + 'user').slice(0, 26);
      for (let i = 0; i < 20 && await db.get('SELECT 1 FROM users WHERE lower(username)=?', username.toLowerCase()); i++) username = `${username.slice(0, 26)}${Math.floor(Math.random() * 900 + 100)}`;
      return { name: b.name, username, password: b.password, phone: b.phone, _email: email, _company: String(b.company || '').slice(0, 100) };
    },
    out: (p, req) => {
      // نحفظ البريد مع الحساب الجديد (بانتظار موافقة المدير)
      db.run("UPDATE users SET email=? WHERE lower(username)=? AND pending=1", req.body._email, String(req.body.username).toLowerCase()).catch(() => {});
      return { ok: true };
    },
  }));
  // نسيت كلمة المرور: بيوصل طلب للإدارة (مفيش إرسال بريد من النظام) وهي اللي بتديك كلمة مؤقتة
  app.post(BASE + '/auth/forgot-password', via('/api/forgot-password', {
    body: async (b) => {
      const id = String(b.email || b.identifier || '').trim().toLowerCase();
      if (!id) throw fail(400, 'اكتب اسم المستخدم أو البريد الإلكتروني');
      const u = await db.get("SELECT username FROM users WHERE lower(username)=? OR (email<>'' AND lower(email)=?) LIMIT 1", id, id);
      return { username: u ? u.username : id, note: 'طلب من تطبيق الموبايل' };
    },
    out: () => ({ ok: true, manual: true }),
  }));
  app.post(BASE + '/auth/logout', (req, res) => send(res, { ok: true }));

  /* ---------------- المدير / المالك: لوحة الشركة والطلبات الواردة (نفس صلاحيات الويب) ---------------- */
  get('/admin/dashboard', auth, via('/api/dashboard'));
  get('/admin/requests', auth, via('/api/requests'));
  app.post(BASE + '/admin/requests/:id/decide', auth, (req, res, next) => {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: 'رقم الطلب غير صحيح' });
    via('/api/requests/' + id + '/decide')(req, res, next);
  });

  // جزاءات كل الموظفين (للأدمن) + تطبيق/إلغاء جزاء — نفس مسارات الويب وصلاحياتها
  get('/admin/penalties', auth, via('/api/att/penalties'));
  app.post(BASE + '/admin/penalties/flag', auth, via('/api/att/penalties/flag'));
  // تقديم طلب (مكافأة/خصم/قرض…) نيابةً عن موظف — نفس تحققات الويب
  app.post(BASE + '/admin/requests', auth, via('/api/requests'));

  // اختيارات شاشات الأدمن: الموظفون (بقسمهم ومكاتبهم) + الأقسام + المكاتب + فئات المصروفات
  const isMgr = (u) => !!(u.is_admin || can(u, 'dashboard.view') || can(u, 'requests.view_all'));
  const EXPENSE_CATS = ['مستلزمات مكتبية', 'ضيافة', 'مواصلات وانتقالات', 'صيانة', 'اتصالات وإنترنت', 'نظافة', 'أخرى'];
  get('/admin/meta', auth, wrap(async (req, res) => {
    if (!isMgr(req.user)) return res.status(403).json({ error: 'ليس لديك صلاحية' });
    const [users, locs] = await Promise.all([
      db.all('SELECT id,name,job_title,department,location_ids FROM users WHERE active=1 AND pending=0 AND is_admin=0 ORDER BY name'),
      db.all('SELECT id,name FROM work_locations WHERE active=1 ORDER BY id')]);
    const { parseIds } = require('../src/helpers');
    send(res, {
      employees: users.map((u) => ({ id: u.id, name: u.name, job_title: u.job_title || '', department: u.department || '', office_ids: parseIds(u.location_ids) })),
      departments: [...new Set(users.map((u) => u.department).filter(Boolean))].sort(),
      offices: locs.map((l) => ({ id: l.id, name: l.name })),
      expense_categories: EXPENSE_CATS,
    });
  }));

  /* ---------------- المصروفات النثرية (الأدمن) ---------------- */
  const canExpenses = (u) => !!(u.is_admin || can(u, 'payroll.manage') || can(u, 'payroll.view'));
  get('/admin/expenses', auth, wrap(async (req, res) => {
    if (!canExpenses(req.user)) return res.status(403).json({ error: 'ليس لديك صلاحية' });
    const w = [], args = [];
    if (isDate(d10(req.query.from))) { w.push('incurred_on>=?'); args.push(d10(req.query.from)); }
    if (isDate(d10(req.query.to))) { w.push('incurred_on<=?'); args.push(d10(req.query.to)); }
    if (toId(req.query.location_id)) { w.push('location_id=?'); args.push(toId(req.query.location_id)); }
    if (req.query.category) { w.push('category=?'); args.push(String(req.query.category).slice(0, 80)); }
    const rows = await db.all(`SELECT * FROM petty_expenses ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY incurred_on DESC, id DESC LIMIT 500`, ...args);
    send(res, rows.map((r) => ({ id: r.id, office: r.location_name || '', category: r.category, amount: Number(r.amount) || 0, currency: r.currency, date: r.incurred_on, notes: r.notes || '', on_behalf: r.on_behalf_name || '', created_by: r.created_by_name || '' })));
  }));
  app.post(BASE + '/admin/expenses', auth, wrap(async (req, res) => {
    if (!canExpenses(req.user)) return res.status(403).json({ error: 'ليس لديك صلاحية' });
    const b = req.body || {}, amount = Number(b.amount), date = d10(b.date);
    if (!(amount > 0) || amount > 100000000) return res.status(400).json({ error: 'اكتب المبلغ' });
    if (!isDate(date)) return res.status(400).json({ error: 'اختار تاريخ صحيح' });
    const category = String(b.category || '').trim().slice(0, 80);
    if (!category) return res.status(400).json({ error: 'اختار الفئة' });
    const loc = toId(b.location_id) && await db.get('SELECT id,name FROM work_locations WHERE id=?', toId(b.location_id));
    const behalf = toId(b.on_behalf_user) && await db.get('SELECT id,name FROM users WHERE id=? AND is_admin=0', toId(b.on_behalf_user));
    const id = await db.insert('INSERT INTO petty_expenses(location_id,location_name,category,amount,currency,incurred_on,notes,on_behalf_user,on_behalf_name,created_by,created_by_name) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      loc ? loc.id : null, loc ? loc.name : '', category, amount, String(b.currency || 'EGP').slice(0, 8).toUpperCase(), date, String(b.notes || '').slice(0, 500), behalf ? behalf.id : null, behalf ? behalf.name : '', req.user.id, req.user.name);
    send(res, { id });
  }));

  // قائمة الموظفين ليوم معين (للمالك/المدير): حالة الحضور + أماكن/صور الدخول والانصراف
  get('/admin/employees', auth, wrap(async (req, res) => {
    if (!(req.user.is_admin || can(req.user, 'dashboard.view'))) return res.status(403).json({ error: 'ليس لديك صلاحية' });
    const date = isDate(d10(req.query.date)) ? d10(req.query.date) : tzParts().date;
    const [users, att, pctx] = await Promise.all([
      db.all('SELECT * FROM users WHERE active=1 AND pending=0 AND is_admin=0 ORDER BY name'),
      db.all('SELECT * FROM attendance WHERE date=?', date), getPolicyCtx()]);
    const byUser = Object.fromEntries(att.map((a) => [a.user_id, a]));
    const [st0, leaveReqs, locs] = await Promise.all([settings(),
      db.all("SELECT user_id,type,from_date,to_date FROM requests WHERE status='approved' AND to_date>=? AND from_date<=?", date, date),
      db.all('SELECT id,name FROM work_locations WHERE active=1 ORDER BY id')]);
    const today0 = tzParts().date, dow0 = new Date(date + 'T00:00:00Z').getUTCDay();
    const isOff0 = String(st0.weekend_days || '').split(',').filter(Boolean).map(Number).includes(dow0) || holidayMap(pctx, date, date).has(date);
    const onLeave = new Set(leaveReqs.filter((r) => LEAVE_TYPES.includes(r.type)).map((r) => r.user_id));
    const photos = att.length ? await db.all('SELECT attendance_id,kind FROM attendance_photos WHERE attendance_id = ANY(?::int[])', att.map((a) => a.id)) : [];
    const hasPhoto = new Set(photos.map((p) => `${p.attendance_id}|${p.kind}`));
    const rec = (a, kind, iso, loc, lat, lng) => (iso ? { time: instantIso(iso), place: loc || '', lat: lat == null ? null : Number(lat), lng: lng == null ? null : Number(lng), photo_url: hasPhoto.has(`${a.id}|${kind}`) ? `/api/attendance/${a.id}/photo/${kind}` : null } : null);
    send(res, users.map((u) => {
      const a = byUser[u.id], sch = scheduleOf(u, pctx);
      return {
        id: u.id, name: u.name, job_title: u.job_title || '', department: u.department || '', avatar_url: `/api/users/${u.id}/avatar`,
        shift_name: (sch && sch.name) || '', shift_start: u.shift_start || '', shift_end: u.shift_end || '',
        sign_in: a ? rec(a, 'in', a.check_in, a.in_loc, a.in_lat, a.in_lng) : null,
        sign_out: a ? rec(a, 'out', a.check_out, a.out_loc, a.out_lat, a.out_lng) : null,
        late_minutes: a ? Number(a.late_minutes) || 0 : 0,
        // present | late | dayOff | leave | absent | pending (النهاردة ولسه) | upcoming (يوم جاي)
        day_state: a && a.check_in ? (Number(a.late_minutes) > 0 ? 'late' : 'present')
          : date > today0 ? 'upcoming' : isOff0 ? 'dayOff' : onLeave.has(u.id) ? 'leave' : date === today0 ? 'pending' : 'absent',
        locations: (() => { const ids = require('../src/helpers').parseIds(u.location_ids); const m = locs.filter((l) => ids.includes(l.id)); return (m.length ? m : locs).map((l) => l.name); })(),
      };
    }));
  }));

  // تعديل حضور موظف / تسجيل انصراف نيابةً عنه (محتاجين attendance.edit — نفس الويب)
  app.post(BASE + '/admin/attendance', auth, via('/api/attendance'));
  app.post(BASE + '/admin/attendance/checkout', auth, via('/api/attendance/checkout'));

  /* ---------------- الحساب ---------------- */
  get('/me', auth, wrap(async (req, res) => {
    const u = req.user;
    send(res, { id: u.id, name: u.name, job_title: u.job_title || '', department: u.department || '', username: u.username, is_admin: !!u.is_admin, permissions: (() => { try { const a = JSON.parse(u.permissions || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } })(), email: u.email || '', phone: u.phone || '', must_change: !!u.must_change, avatar_url: `/api/users/${u.id}/avatar` });
  }));
  get('/me/details', auth, wrap(async (req, res) => {
    const u = req.user; let ids = []; try { ids = JSON.parse(u.location_ids || '[]'); } catch { /* تجاهل */ }
    const offices = ids.length ? await db.all('SELECT name FROM work_locations WHERE id = ANY(?::int[])', ids) : [];
    send(res, { date_of_birth: u.birth_date || '', gender: u.gender || '', marital_status: u.marital_status || '', office: offices.map((o) => o.name).join('، '), department: u.department || '', job_title: u.job_title || '' });
  }));
  app.post(BASE + '/me/password', auth, via('/api/me/password', { body: (b) => ({ old_password: b.old_password || b.current_password || '', new_password: b.new_password || b.password || '' }) }));

  /* ---------------- الجدول وتسجيل الحضور ---------------- */
  get('/schedule', authAs, wrap(async (req, res) => {
    const today = tzParts().date, from = isDate(d10(req.query.from)) ? d10(req.query.from) : today, u = req.user;
    let to = isDate(d10(req.query.to)) ? d10(req.query.to) : from;
    if (to < from) to = from;
    if (to > new Date(new Date(from + 'T00:00:00Z').getTime() + 62 * 864e5).toISOString().slice(0, 10)) to = new Date(new Date(from + 'T00:00:00Z').getTime() + 62 * 864e5).toISOString().slice(0, 10);
    const [st, pctx, att, reqs, tiers] = await Promise.all([settings(), getPolicyCtx(),
      db.all('SELECT date,check_in,check_out,in_loc,out_loc,late_minutes,early_minutes FROM attendance WHERE user_id=? AND date BETWEEN ? AND ?', u.id, from, to),
      db.all("SELECT type,from_date,to_date FROM requests WHERE user_id=? AND status='approved' AND to_date>=? AND from_date<=?", u.id, from, to),
      require('../src/payroll-engine').getTiers()]);
    const weekend = String(st.weekend_days || '').split(',').filter(Boolean).map(Number), hmap = holidayMap(pctx, from, to), sch = scheduleOf(u, pctx);
    // رقم شريحة التأخير (ترتيبها بين الشرائح)، أو null لو مفيش شريحة مطابقة
    const tierOf = (m) => { const i = tiers.findIndex((t) => m >= t.from_minutes && (t.to_minutes === null || m <= t.to_minutes)); return i < 0 ? null : i + 1; };
    const recOf = (a) => (a && a.check_in ? {
      sign_in: { time: instantIso(a.check_in), place: a.in_loc || '' },
      sign_out: a.check_out ? { time: instantIso(a.check_out), place: a.out_loc || '' } : null,
      late_minutes: Number(a.late_minutes) || 0, late_tier: Number(a.late_minutes) > 0 ? tierOf(Number(a.late_minutes)) : null,
    } : null);
    const byDate = Object.fromEntries(att.map((a) => [a.date, a])), leave = new Set();
    for (const r of reqs) if (LEAVE_TYPES.includes(r.type)) for (const d of eachDay(r.from_date, r.to_date)) leave.add(d);
    const s = toMin(u.shift_start), e = toMin(u.shift_end), over = e <= s;
    const open = sch && sch.earliest_in ? sch.earliest_in : `${pad(Math.floor(Math.max(0, s - 30) / 60))}:${pad(Math.max(0, s - 30) % 60)}`;
    const close = sch && sch.final_in ? sch.final_in : sch && sch.ci_to ? sch.ci_to : u.shift_end;
    const days = [...eachDay(from, to)].map((d) => {
      const a = byDate[d], dow = new Date(d + 'T00:00:00Z').getUTCDay(), off = weekend.includes(dow) || hmap.has(d) || leave.has(d);
      const shift = off && !(a && a.check_in) ? null : { start: localIso(d, u.shift_start), end: localIso(d, u.shift_end, over ? 1 : 0), sign_in_from: localIso(d, open), sign_in_to: localIso(d, close, over && toMin(close) <= s ? 1 : 0) };
      return { date: d, shift, signed_in: !!(a && a.check_in), signed_out: !!(a && a.check_out), record: recOf(a) };
    });
    send(res, days);
  }));
  // تسجيل حضور/انصراف: { type: 'in'|'out', lat, lng, photo (data:image/jpeg;base64,..), descriptor? }
  app.post(BASE + '/attendance/punch', auth, via('/api/attendance/punch', { appMode: true }));

  /* ---------------- سجل الحضور ---------------- */
  get('/schedule/history', authAs, wrap(async (req, res) => {
    const y = Number(req.query.year), m = Number(req.query.month);
    const month = y > 2000 && m >= 1 && m <= 12 ? `${y}-${pad(m)}` : tzParts().date.slice(0, 7);
    const [first, last] = monthRange(month), today = tzParts().date, u = req.user;
    const [st, att, reqs, pctx, brk] = await Promise.all([settings(),
      db.all('SELECT * FROM attendance WHERE user_id=? AND date BETWEEN ? AND ?', u.id, first, last),
      db.all("SELECT type,from_date,to_date FROM requests WHERE user_id=? AND status='approved' AND to_date>=? AND from_date<=?", u.id, first, last),
      getPolicyCtx(), db.all('SELECT * FROM breaks WHERE user_id=? AND date BETWEEN ? AND ?', u.id, first, last)]);
    const weekend = String(st.weekend_days || '').split(',').filter(Boolean).map(Number), hmap = holidayMap(pctx, first, last);
    const byDate = Object.fromEntries(att.map((a) => [a.date, a])), leave = new Set(), over = toMin(u.shift_end) <= toMin(u.shift_start);
    for (const r of reqs) if (LEAVE_TYPES.includes(r.type)) for (const d of eachDay(r.from_date, r.to_date)) leave.add(d);
    const photos = att.length ? await db.all('SELECT attendance_id,kind FROM attendance_photos WHERE attendance_id = ANY(?::int[])', att.map((a) => a.id)) : [];
    const hasPhoto = new Set(photos.map((p) => `${p.attendance_id}|${p.kind}`));
    const days = [];
    for (const d of eachDay(first, last < today ? last : today)) {
      if (d < u.hire_date) continue;
      const a = byDate[d], dow = new Date(d + 'T00:00:00Z').getUTCDay();
      let status = 'absent';
      if (a && a.check_in) status = 'present'; else if (weekend.includes(dow) || hmap.has(d)) status = 'dayOff'; else if (leave.has(d)) status = 'leave';
      const secs = brk.filter((b) => b.date === d && b.end_at).reduce((t, b) => t + Math.max(0, (new Date(b.end_at) - new Date(b.start_at)) / 1000), 0);
      const rec = (kind, iso, loc, lat, lng) => (iso ? { time: instantIso(iso), photo_url: hasPhoto.has(`${a.id}|${kind}`) ? `/api/attendance/${a.id}/photo/${kind}` : null, location_name: loc || '', lat: lat == null ? null : Number(lat), lng: lng == null ? null : Number(lng), is_remote: false } : null);
      days.push({
        date: d, status, sign_in: a ? rec('in', a.check_in, a.in_loc, a.in_lat, a.in_lng) : null, sign_out: a ? rec('out', a.check_out, a.out_loc, a.out_lat, a.out_lng) : null,
        break_seconds: Math.round(secs), shift_start: localIso(d, u.shift_start), shift_end: localIso(d, u.shift_end, over ? 1 : 0),
      });
    }
    send(res, days.reverse());
  }));
  // طلب تصحيح حضور: بيتحوّل لطلب «تعديل حضور» بيراجعه المدير (المرفقات مش بتتخزن حالياً)
  app.post(BASE + '/attendance/corrections', auth, via('/api/requests', {
    body: (b) => {
      const date = d10(b.date), tm = (v) => { const raw = String(v || ''), x = /[zZ]|[+-]\d{2}:?\d{2}$/.test(raw) ? instantIso(raw) || '' : raw; return x.length >= 16 ? x.slice(11, 16) : ''; };
      const ci = tm(b.sign_in), co = tm(b.sign_out);
      if (!isDate(date) || !ci) throw fail(400, 'اختار اليوم ووقت الحضور');
      return { type: 'attendance_edit', from_date: date, to_date: date, reason: `[حضور ${ci}${co ? ' / انصراف ' + co : ''}${b.work_remotely ? ' / عن بُعد' : ''}] ${String(b.comment || '')}`.slice(0, 480), meta: { check_in: ci, check_out: co, remote: !!b.work_remotely } };
    },
    out: () => ({ ok: true }),
  }));

  /* ---------------- لوحة المعلومات ---------------- */
  get('/dashboard', authAs, wrap(async (req, res) => {
    const y = Number(req.query.year), m = Number(req.query.month), u = req.user;
    const month = y > 2000 && m >= 1 && m <= 12 ? `${y}-${pad(m)}` : tzParts().date.slice(0, 7), year = month.slice(0, 4);
    const [first, last] = monthRange(month), pctx = await getPolicyCtx(), prof = profileOf(u, pctx);
    const [st, tiers] = [await settings(), await require('../src/payroll-engine').getTiers()];
    const used = async (t) => (await db.all("SELECT from_date,to_date FROM requests WHERE user_id=? AND type=? AND status='approved' AND from_date LIKE ?", u.id, t, year + '%')).reduce((s, r) => s + [...eachDay(r.from_date, r.to_date)].length, 0);
    const [annualUsed, sickUsed, perm, att, mission, row] = await Promise.all([used('annual_leave'), used('sick_leave'),
      db.get("SELECT COALESCE(SUM(hours),0) AS h FROM requests WHERE user_id=? AND type IN ('permission','unpaid_permission') AND status='approved' AND from_date LIKE ?", u.id, month + '%'),
      db.all('SELECT check_in,check_out,work_start FROM attendance WHERE user_id=? AND date BETWEEN ? AND ? AND check_in IS NOT NULL', u.id, first, last),
      db.all("SELECT from_date,to_date FROM requests WHERE user_id=? AND type='work_mission' AND status='approved' AND to_date>=? AND from_date<=?", u.id, first, last),
      monthRow(u, month, st, tiers)]);
    const hours = att.reduce((t, a) => t + (a.check_out ? Math.max(0, (new Date(a.check_out) - new Date(a.work_start || a.check_in)) / 3600000) : 0), 0);
    const remote = new Set(); for (const r of mission) for (const d of eachDay(r.from_date < first ? first : r.from_date, r.to_date > last ? last : r.to_date)) remote.add(d);
    const daily = Number(row.daily_rate) || 0, penMoney = (Number(row.late_deduction) || 0) + (Number(row.absence_deduction) || 0) + (Number(row.penalties) || 0);
    const lb = await leaveBalances(u), left = (b) => (b.unlimited ? 0 : Math.max(0, b.remaining));
    send(res, {
      balance: { annual_leave: Math.max(0, lb.annual.remaining), sick_leaves: left(lb.sick), emergency_leave: left(lb.emergency), permissions: r2(perm.h) },
      statistics: { hours_worked: r2(hours), absent_days: row.absent_days || 0, remote_days: remote.size, penalties: daily ? r2(penMoney / daily) : 0, attended_days: att.length },
    });
  }));

  /* ---------------- الطلبات ---------------- */
  get('/requests', authAs, wrap(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const rows = await db.all(`SELECT * FROM requests WHERE user_id=? AND type NOT IN ('expense','day_off','day_holiday') ${status ? 'AND status=?' : ''} ORDER BY id DESC LIMIT 200`, ...(status ? [req.user.id, status] : [req.user.id]));
    send(res, rows.map((r) => ({ id: r.id, title: ALL_TYPES[r.type] || r.type, status: statusOf(r.status), date: r.from_date })));
  }));
  app.post(BASE + '/requests', auth, via('/api/requests', {
    body: (b) => {
      const type = REQ_TYPE_IN[b.type] || b.type, date = d10(b.date), to = isDate(d10(b.to_date)) ? d10(b.to_date) : date;
      if (!ALL_TYPES[type]) throw fail(400, 'نوع الطلب غير صالح');
      return { type, from_date: date, to_date: to, hours: Number(b.hours) || 0, reason: String(b.comment || b.reason || '') };
    },
    out: (p) => ({ id: p.id }),
  }));

  /* ---------------- المطالبات (النفقات) ---------------- */
  get('/claims', auth, wrap(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const rows = await db.all(`SELECT * FROM requests WHERE user_id=? AND type='expense' ${status ? 'AND status=?' : ''} ORDER BY id DESC LIMIT 200`, ...(status ? [req.user.id, status] : [req.user.id]));
    send(res, rows.map((r) => ({ id: r.id, title: r.reason || 'مطالبة', amount: Number(r.amount) || 0, status: statusOf(r.status), date: r.from_date })));
  }));
  app.post(BASE + '/claims', auth, via('/api/requests', {
    body: (b) => { const date = d10(b.incurred_at || b.date); return { type: 'expense', from_date: date, to_date: date, amount: Number(b.amount) || 0, reason: String(b.reason || ''), meta: {} }; },
    out: (p) => ({ id: p.id }),
  }));

  /* ---------------- القروض ---------------- */
  get('/loans', auth, wrap(async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
    const today = tzParts().date;
    const reqs = await db.all(`SELECT * FROM requests WHERE user_id=? AND type='loan' ${status ? 'AND status=?' : ''} ORDER BY id DESC LIMIT 200`, ...(status ? [req.user.id, status] : [req.user.id]));
    const loans = await db.all('SELECT * FROM loans WHERE user_id=? ORDER BY id DESC LIMIT 200', req.user.id);
    const byReq = new Map(loans.filter((l) => l.request_id).map((l) => [Number(l.request_id), l]));
    const item = (id, loan, base) => {
      if (!loan) return { id, ...base };
      const s = loanState(loan, today);
      return { id, ...base, amount: Number(loan.amount) || 0, installments: Number(loan.installments) || 1, paid: s.paid, remaining: s.remaining };
    };
    const out = reqs.map((r) => {
      let meta = {};
      try { meta = JSON.parse(r.meta || '{}') || {}; } catch (e) { /* meta تالفة */ }
      return item(r.id, byReq.get(Number(r.id)), { amount: Number(r.amount) || 0, installments: Math.max(1, parseInt(meta.installments, 10) || 1), status: statusOf(r.status), date: r.from_date, reason: r.reason || '' });
    });
    // القروض اللي المدير أضافها بنفسه من الموقع (من غير طلب) بتظهر مع المعتمدة
    if (!status || status === 'approved') {
      for (const l of loans.filter((x) => !x.request_id)) out.push(item(-l.id, l, { status: 'approved', date: l.disbursed_on, reason: l.name || '' }));
    }
    send(res, out);
  }));
  app.post(BASE + '/loans', auth, via('/api/requests', {
    body: (b) => {
      const date = tzParts().date, installments = Math.min(60, Math.max(1, parseInt(b.installments, 10) || 1));
      return { type: 'loan', from_date: date, to_date: date, amount: Number(b.amount) || 0, reason: String(b.reason || ''), meta: { installments } };
    },
    out: (p) => ({ id: p.id }),
  }));

  /* ---------------- الجزاءات ---------------- */
  get('/penalties', auth, wrap(async (req, res) => {
    const today = tzParts().date, to = isDate(d10(req.query.to)) ? d10(req.query.to) : today;
    const from = isDate(d10(req.query.from)) ? d10(req.query.from) : new Date(new Date(to + 'T00:00:00Z').getTime() - 90 * 864e5).toISOString().slice(0, 10);
    const data = await new Promise((ok, no) => {
      const oj = res.json.bind(res);
      req.url = '/api/att/penalties/mine?' + new URLSearchParams({ from, to }).toString(); req.query = { from, to };
      res.json = (p) => (res.statusCode >= 400 ? (res.json = oj, oj(p)) : (res.json = oj, ok(p)));
      app.handle(req, res, no);
    });
    if (res.headersSent) return;
    const list = (data && data.rows) || [];
    const dailyCache = {}, [st, tiers] = [await settings(), await require('../src/payroll-engine').getTiers()];
    const dailyOf = async (month) => (dailyCache[month] = dailyCache[month] || (Number((await monthRow(req.user, month, st, tiers)).pen_daily_rate) || 0));
    const out = [];
    for (const p of list) {
      const daily = await dailyOf(p.date.slice(0, 7));
      const days = p.unit === 'الأيام' ? Number(p.value) : daily ? Number(p.amount) / daily : 0;
      out.push({ id: `${p.date}|${p.kind}`, days: r2(days), value: r2(p.value), unit: p.unit === 'الأيام' ? 'days' : p.unit === 'الساعات' ? 'hours' : p.unit === 'الدقائق' ? 'minutes' : 'fixed', amount: r2(p.amount), title: `${kindLabel[p.kind] || p.kind}${p.reason ? ' — ' + p.reason : ''}`, deduct_from: 'fromSalary', date: p.date, applied: !!p.applied });
    }
    const only = String(req.query.applied) === 'true';
    send(res, out.filter((x) => !only || x.applied).sort((a, b) => (a.date < b.date ? 1 : -1)));
  }));

  /* ---------------- التكليفات ---------------- */
  get('/assignments', auth, wrap(async (req, res) => {
    const u = req.user, st = String(req.query.status || '');
    const rows = (await db.all("SELECT * FROM config_items WHERE kind='assignment' ORDER BY id DESC LIMIT 500")).map(parseCfg)
      .filter((r) => r.active && (String(r.name) === u.name || String(r.user_id || r.emp_id || r.employee_id || '') === String(u.id)));
    const list = rows.map((r) => ({ id: r.id, title: r.task || r.name || 'تكليف', description: r.notes || '', due_date: d10(r.to || r.from || r.created_at) || tzParts().date, done: r.status === 'done' }));
    send(res, list.filter((x) => st === 'done' ? x.done : st === 'open' ? !x.done : true));
  }));

  /* ---------------- المكافآت والخصومات ---------------- */
  get('/adjustments', auth, wrap(async (req, res) => {
    const type = req.query.type === 'deduction' ? 'deduction' : 'bonus';
    const rows = await db.all(`SELECT a.id, a.month, a.kind, a.amount, a.reason, c.name AS created_by_name,
      EXISTS(SELECT 1 FROM payslips p WHERE p.user_id=a.user_id AND p.month=a.month) AS paid
      FROM adjustments a LEFT JOIN users c ON c.id=a.created_by WHERE a.user_id=? ORDER BY a.id DESC LIMIT 300`, req.user.id);
    send(res, rows.filter((r) => (type === 'bonus' ? r.kind === 'bonus' : r.kind !== 'bonus'))
      .map((r) => ({ id: r.id, title: r.reason || (type === 'bonus' ? 'مكافأة' : 'خصم'), amount: Number(r.amount) || 0, unit: 'EGP', payable_at: lastDay(r.month), paid: !!r.paid, created_by: r.created_by_name || '', type })));
  }));

  /* ---------------- المرتبات ---------------- */
  get('/payroll', auth, wrap(async (req, res) => {
    const u = req.user, nowM = tzParts().date.slice(0, 7), year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : nowM.slice(0, 4);
    const [st, tiers] = [await settings(), await require('../src/payroll-engine').getTiers()], from = u.hire_date.slice(0, 7), months = [];
    for (let m = 12; m >= 1; m--) { const k = `${year}-${pad(m)}`; if (k >= from && k <= nowM) months.push(k); }
    const rows = await Promise.all(months.map((m) => monthRow(u, m, st, tiers)));
    const L = (label, amount) => (Number(amount) ? { label, amount: r2(amount) } : null);
    send(res, rows.map((r, i) => ({
      id: months[i], title: `${AR_MONTHS[Number(months[i].slice(5, 7)) - 1]} ${months[i].slice(0, 4)}`, paid: !!r.paid, net: r2(r.net),
      lines: [L('المرتب الأساسي المستحق', r.accrued_basic), L('البدلات', r.accrued_allowances), L('العلاوات', r.bonuses), L('الوقت الإضافي', r.overtime_pay), L('التعويضات', r.compensation_pay),
        L('خصم التأخير والانصراف', -r.late_deduction), L('خصم الغياب', -r.absence_deduction), L('الإجازات والأذونات بدون مرتب', -r.unpaid_deduction), L('الجزاءات', -r.penalties), L('خصومات أخرى', -r.manual_deductions), L('أقساط القروض', -r.loan_deduction)].filter(Boolean),
    })));
  }));

  /* ---------------- الإشعارات ---------------- */
  get('/notifications', auth, wrap(async (req, res) => {
    if (String(req.query.announcements) === 'true') {
      const today = tzParts().date;
      const rows = (await db.all("SELECT * FROM config_items WHERE kind='announcement' AND active=1 ORDER BY id DESC LIMIT 50")).map(parseCfg).filter((r) => (!r.from || r.from <= today) && (!r.to || r.to >= today));
      return send(res, rows.map((r) => ({ id: r.id, title: r.name || 'إعلان', body: r.text || '', created_at: instantIso(r.created_at), is_announcement: true })));
    }
    const where = ['user_id=?'], args = [req.user.id];
    const from = d10(req.query.from), to = d10(req.query.to);
    if (isDate(from)) { where.push('created_at>=?'); args.push(from + ' 00:00:00'); }
    if (isDate(to)) { where.push('created_at<=?'); args.push(to + ' 23:59:59'); }
    const rows = await db.all(`SELECT id,text,cat,created_at FROM notifications WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 100`, ...args);
    send(res, rows.map((r) => ({ id: r.id, title: NOTIF_TITLES[r.cat] || 'إشعار', body: r.text, created_at: instantIso(r.created_at), is_announcement: false })));
  }));
  const prefsOf = (u) => { let p = {}; try { p = JSON.parse(u.notif_prefs || '{}'); } catch { /* تجاهل */ } return p; };
  get('/notifications/settings', auth, wrap(async (req, res) => {
    const p = prefsOf(req.user), dflt = { hiring: true, adjust: true };
    send(res, Object.keys(NOTIF_TITLES).map((k) => ({ key: k, title: NOTIF_TITLES[k], email: p[k] && p[k].email !== undefined ? !!p[k].email : !!dflt[k], push: p[k] && p[k].push !== undefined ? !!p[k].push : !!dflt[k] })));
  }));
  app.put(BASE + '/notifications/settings/:key', auth, wrap(async (req, res) => {
    const k = req.params.key; if (!NOTIF_TITLES[k]) return res.status(400).json({ error: 'نوع إشعار غير صالح' });
    const p = prefsOf(req.user); p[k] = { email: !!req.body.email, push: !!req.body.push };
    await db.run('UPDATE users SET notif_prefs=? WHERE id=?', JSON.stringify(p), req.user.id);
    send(res, { ok: true });
  }));
  get('/employees', auth, wrap(async (req, res) => {
    send(res, (await db.all('SELECT id,name FROM users WHERE active=1 AND is_admin=0 AND pending=0 ORDER BY name')).map((u) => ({ id: u.id, name: u.name })));
  }));

  // أي مسار تاني تحت /mobile/v1 غير معروف
  app.use(BASE, (req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
};