'use strict';
/* routes/live-location.js — الخريطة المباشرة: آخر موقع للموظف طول ما هو مسجّل حضور ولسه ما سجّلش انصراف
 * - التطبيق بيبعت الموقع كل دقيقة تقريبًا (POST /api/me/ping) وبيقف أول ما الموظف يسجّل الانصراف.
 * - السيرفر بيحفظ آخر نقطة بس (مفيش سجل مسارات)، وبيمسحها عند الانصراف. */
const { isLatLng, haversine } = require('../lib/utils');
const { auth, need, wrap } = require('../src/middleware');
const { tzParts } = require('../src/bootstrap');
const { dashUsers } = require('../src/dash-data');
const { db } = require('../src/db');

const STALE_MIN = 10; // بعد كده الموقع بيتعلّم «قديم»
const yesterday = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

module.exports = function register(app) {
  app.post('/api/me/ping', auth, wrap(async (req, res) => {
    const u = req.user; if (u.is_admin) return res.json({ tracking: false });
    const { lat, lng, acc } = req.body || {};
    const open = await db.get('SELECT 1 AS ok FROM attendance WHERE user_id=? AND date>=? AND check_in IS NOT NULL AND check_out IS NULL', u.id, yesterday(tzParts().date));
    if (!open) { await db.run('DELETE FROM live_locations WHERE user_id=?', u.id); return res.json({ tracking: false }); }
    if (!isLatLng(lat, lng)) return res.status(400).json({ error: 'موقع غير صالح' });
    const a = Number(acc); const accuracy = Number.isFinite(a) && a >= 0 ? Math.min(a, 99999) : null;
    await db.run(`INSERT INTO live_locations(user_id,lat,lng,acc,at) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET lat=excluded.lat,lng=excluded.lng,acc=excluded.acc,at=excluded.at`, u.id, lat, lng, accuracy, new Date().toISOString());
    res.json({ tracking: true });
  }));

  app.get('/api/att/live', auth, need('attendance.view_all'), wrap(async (req, res) => {
    const users = await dashUsers(req.query), byId = Object.fromEntries(users.map((u) => [u.id, u]));
    const [open, locs, pings] = await Promise.all([
      db.all('SELECT user_id, check_in, in_lat, in_lng FROM attendance WHERE date>=? AND check_in IS NOT NULL AND check_out IS NULL', yesterday(tzParts().date)),
      db.all('SELECT id,name,lat,lng,radius_m FROM work_locations WHERE active=1 ORDER BY id'),
      db.all('SELECT * FROM live_locations'),
    ]);
    const ping = Object.fromEntries(pings.map((p) => [p.user_id, p])), now = Date.now();
    const people = open.filter((o) => byId[o.user_id]).map((o) => {
      const u = byId[o.user_id], p = ping[u.id];
      const r = { id: u.id, name: u.name, job_title: u.job_title || '', department: u.department || '', check_in: o.check_in, lat: null, lng: null, acc: null, at: null, age_min: null, stale: true, place: null, inside: null };
      // الموقع: آخر نقطة مباشرة من التطبيق لو موجودة وحديثة، وإلا موقع تسجيل الحضور (متسجّل مع البصمة)
      const live = p && now - new Date(p.at).getTime() <= STALE_MIN * 60000 && new Date(p.at) > new Date(o.check_in), hasIn = isLatLng(o.in_lat, o.in_lng);
      const src = live ? { lat: p.lat, lng: p.lng, acc: p.acc, at: p.at, source: 'live' } : hasIn ? { lat: o.in_lat, lng: o.in_lng, acc: null, at: o.check_in, source: 'checkin' } : null;
      if (src) {
        Object.assign(r, src); r.age_min = Math.max(0, Math.round((now - new Date(src.at).getTime()) / 60000)); r.stale = false;
        const best = locs.map((l) => ({ l, d: haversine(src.lat, src.lng, l.lat, l.lng) })).sort((a, b) => a.d - b.d)[0];
        if (best) { r.inside = best.d <= best.l.radius_m; r.place = r.inside ? best.l.name : null; r.nearest = best.l.name; r.dist_m = Math.round(best.d); }
      }
      return r;
    });
    res.json({ people, locations: locs, stale_min: STALE_MIN, now: new Date(now).toISOString() });
  }));
};
