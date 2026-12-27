'use strict';
/* routes/settings.js — سجل التدقيق والإعدادات العامة */
const { adminOnly, auth, need, wrap } = require('../src/middleware');
const { db } = require('../src/db');
const { putSetting, resetSettingsCache, settings } = require('../src/bootstrap');
const { DEFAULT_SETTINGS } = require('../src/constants');
const { audit } = require('../src/helpers');


module.exports = function register(app) {

/* ----- سجل التدقيق (للمدير فقط) ----- */
app.get('/api/audit', auth, adminOnly, wrap(async (req, res) => {
  res.json(await db.all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300'));
}));

/* ----- الإعدادات ----- */
app.get('/api/settings', auth, need('settings.manage'), wrap(async (req, res) => {
  const s = await settings(); delete s.jwt_secret; res.json(s);
}));
app.put('/api/settings', auth, need('settings.manage'), wrap(async (req, res) => {
  const b = req.body || {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (b[k] === undefined) continue;
    const v = String(b[k]).trim();
    if (k === 'penalty_days_divisor' && !(Number(v) >= 1 && Number(v) <= 31)) return res.status(400).json({ error: 'مقسوم الجزاءات لازم بين 1 و 31' });
    if (k === 'leave_start_year' && !(Number(v) === 0 || (Number.isInteger(Number(v)) && Number(v) >= 2000 && Number(v) <= 2100))) return res.status(400).json({ error: 'سنة بداية الترحيل لازم تكون بين 2000 و2100 (أو 0)' });
    if (k === 'penalty_base_cap' && !(Number(v) >= 0 && Number(v) <= 10000000)) return res.status(400).json({ error: 'الحد الأقصى لأساس الجزاءات لازم يكون رقم موجب (أو 0 من غير حد)' });
    if (k === 'penalty_basis' && !['basic', 'total'].includes(v)) return res.status(400).json({ error: 'أساس الجزاءات غير صالح' });
    if (['work_lat', 'work_lng'].includes(k) && v !== '' && !isFinite(Number(v))) return res.status(400).json({ error: 'إحداثيات غير صحيحة' });
    if (['radius_m', 'grace_minutes', 'late_factor', 'absence_factor', 'overtime_factor', 'overtime_minute_rate'].includes(k) && !(Number(v) >= 0)) return res.status(400).json({ error: 'قيمة رقمية غير صحيحة' });
    if (k === 'wage_days_mode' && !['month', 'fixed'].includes(v)) return res.status(400).json({ error: 'طريقة حساب أجر اليوم غير صحيحة' });
    if (k === 'wage_days_fixed' && !(Number(v) >= 1 && Number(v) <= 31)) return res.status(400).json({ error: 'عدد أيام الشهر الثابت بين 1 و 31' });
    if (k === 'adjust_days_divisor' && !(Number(v) >= 1 && Number(v) <= 31)) return res.status(400).json({ error: 'المقسوم عليه للمكافآت والجزاءات بين 1 و 31' });
    if (['absence_on', 'absence_approval', 'absence_rank'].includes(k) && !['0', '1'].includes(v)) return res.status(400).json({ error: 'قيمة غير صحيحة' });
    if (k === 'absence_factor' && !(Number(v) >= 0 && Number(v) <= 10)) return res.status(400).json({ error: 'معامل خصم الغياب بين 0 و 10' });
    if (k === 'absence_rep') {
      let r; try { r = JSON.parse(v); } catch { r = null; }
      if (!Array.isArray(r) || r.length > 10 || r.some((x, i) => !(Number.isInteger(x && x.from) && x.from >= 2 && Number(x.mult) > 0 && Number(x.mult) <= 10 && (!i || x.from > r[i - 1].from)))) return res.status(400).json({ error: 'مستويات تكرار الغياب غير صحيحة' });
    }
    if (['signup_enabled', 'overtime_auto_approve'].includes(k) && !['0', '1'].includes(v)) return res.status(400).json({ error: 'قيمة غير صحيحة' });
    if (k === 'face_threshold' && !(Number(v) >= 0.3 && Number(v) <= 0.7)) return res.status(400).json({ error: 'حساسية الوجه بين 0.3 و 0.7' });
    if (k === 'timezone') {
      try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { return res.status(400).json({ error: 'المنطقة الزمنية غير صحيحة' }); }
    }
    await putSetting(k, v);
  }
  resetSettingsCache(); // نحمّل الإعدادات الجديدة فوراً
  await settings();
  await audit(req, 'settings.update', Object.keys(b).filter((k) => k in DEFAULT_SETTINGS).join(','));
  res.json({ ok: true });
}));
};