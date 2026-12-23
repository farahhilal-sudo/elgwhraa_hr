'use strict';
/* pages/live-map.js — الحضور ← الخريطة المباشرة: مكان كل موظف مسجّل حضور دلوقتي (آخر موقع بعته التطبيق) + مواقع العمل.
 * بتتحدّث لوحدها كل 30 ثانية. الخريطة: Leaflet + OpenStreetMap (بتتحمّل من الإنترنت أول ما تفتح الصفحة). */
let _leafP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return (_leafP = _leafP || new Promise((ok, no) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    s.onload = ok; s.onerror = () => { _leafP = null; no(new Error('تعذّر تحميل الخريطة، اتأكد من الإنترنت')); }; document.head.appendChild(s);
  }));
}
ATT_VIEWS.att_live = async (body) => {
  await loadLeaflet();
  body.innerHTML = `<div class="card lm"><div class="lmh"><div><h3>الخريطة المباشرة</h3><span class="muted small" id="lmsub"></span></div>
    <div class="lmk" id="lmk"></div>${has('settings.manage') ? '<select id="lmmode" class="sm" title="وضع التتبع"><option value="shift">التتبع أثناء الحضور فقط</option><option value="always">التتبع طول اليوم (24 ساعة)</option></select>' : ''}<button class="btn alt sm" id="lmref">تحديث</button></div>
    <div class="lmg"><div id="lmmap" class="lmmap"></div><div class="lmlist" id="lmlist"></div></div>
    <p class="muted small" style="margin:8px 0 0">مكان كل موظف مأخوذ من موقع تسجيل حضوره (بيظهر حتى لو التطبيق اتقفل). لو التطبيق مفتوح عنده، الموقع بيتحدّث لحظيًا. في وضع «طول اليوم» بيظهر كمان الموظفين خارج الدوام اللي وافقوا على التتبع من التطبيق.</p></div>`;
  const map = L.map('lmmap', { zoomControl: true }).setView([30.05, 31.24], 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap', referrerPolicy: 'origin-when-cross-origin' }).addTo(map);
  const layer = L.layerGroup().addTo(map), sites = L.layerGroup().addTo(map), marks = {};
  let first = true, timer = null;
  const color = (p) => (p.lat == null ? '#9ca3af' : p.off_shift ? '#64748b' : p.inside ? '#16a34a' : '#ea580c');
  const status = (p) => (p.lat == null ? 'مفيش موقع مسجّل مع الحضور' : p.off_shift ? 'خارج الدوام (غير مسجّل حضور)' + (p.inside ? ` · داخل «${esc(p.place)}»` : '') : p.inside ? `داخل «${esc(p.place)}»` : `خارج مواقع العمل${p.nearest ? ` (${p.dist_m} م من «${esc(p.nearest)}»)` : ''}`);
  const hm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  const ago = (p) => (p.lat == null ? '' : p.source === 'checkin' ? `عند الحضور ${hm(p.at)}` : p.age_min < 1 ? 'مباشر الآن' : `مباشر منذ ${p.age_min} د`);
  const icon = (p) => L.divIcon({ className: 'lmpin', html: `<i style="background:${color(p)}">${esc((p.name || '?').trim().charAt(0))}</i>`, iconSize: [34, 34], iconAnchor: [17, 17] });
  async function draw() {
    if (!document.body.contains(body)) { clearInterval(timer); map.remove(); return; }
    const d = await api('/att/live'), pts = [];
    sites.clearLayers(); layer.clearLayers();
    d.locations.forEach((l) => { L.circle([l.lat, l.lng], { radius: l.radius_m, color: '#0ea5e9', weight: 1.5, fillOpacity: 0.08 }).bindTooltip(esc(l.name), { direction: 'top' }).addTo(sites); pts.push([l.lat, l.lng]); });
    d.people.forEach((p) => { if (p.lat == null) return; const m = L.marker([p.lat, p.lng], { icon: icon(p) }).bindPopup(`<b>${esc(p.name)}</b><br>${esc(p.job_title)}<br>${status(p)}<br><span dir="ltr">${ago(p)}</span>`).addTo(layer); marks[p.id] = m; pts.push([p.lat, p.lng]); });
    const md = $('#lmmode', body); if (md && md.dataset.set !== '1') { md.value = d.mode; md.dataset.set = '1'; }
    const withLoc = d.people.filter((p) => p.lat != null), out = withLoc.filter((p) => !p.inside).length, none = d.people.length - withLoc.length;
    $('#lmk', body).innerHTML = `<span class="lmc g">${withLoc.length - out} داخل مواقع العمل</span><span class="lmc o">${out} خارج</span><span class="lmc x">${none} بدون موقع</span>`;
    $('#lmsub', body).textContent = `${d.people.filter((p) => !p.off_shift).length} موظف مسجّل حضور دلوقتي${d.people.some((p) => p.off_shift) ? ` + ${d.people.filter((p) => p.off_shift).length} خارج الدوام` : ''} · آخر تحديث ${new Date(d.now).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ })}`;
    const sorted = [...d.people].sort((a, b) => (a.lat == null) - (b.lat == null) || (a.inside === b.inside ? 0 : a.inside ? 1 : -1) || a.name.localeCompare(b.name, 'ar'));
    $('#lmlist', body).innerHTML = sorted.map((p) => `<button class="lmrow" data-u="${p.id}"><i style="background:${color(p)}">${esc((p.name || '?').trim().charAt(0))}</i><span><b>${esc(p.name)}</b><small>${status(p)}</small></span><em>${ago(p)}</em></button>`).join('') || '<div class="empty">مفيش موظف مسجّل حضور دلوقتي</div>';
    body.querySelectorAll('.lmrow').forEach((b) => (b.onclick = () => { const m = marks[b.dataset.u]; if (m) { map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 16)); m.openPopup(); } else toast('الموظف ده مفيش موقع مسجّل مع حضوره (تسجيل يدوي أو بدون GPS)'); }));
    if (first && pts.length) { map.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 17 }); first = false; }
  }
  const md0 = $('#lmmode', body); if (md0) md0.onchange = () => run(md0, async () => { await api('/settings', 'PUT', { live_track_mode: md0.value }); toast(md0.value === 'always' ? 'التتبع طول اليوم شغّال (لمن وافق من الموظفين على التطبيق)' : 'التتبع أثناء الحضور فقط'); safe(); });
  const safe = () => draw().catch((e) => toast(e.message));
  $('#lmref', body).onclick = safe; await draw(); setTimeout(() => map.invalidateSize(), 200);
  timer = setInterval(() => { if (!document.hidden || !document.body.contains(body)) safe(); }, 120000);
};
