'use strict';
/* pages/attendance-log.js — صفحة «سجل الحضور» وتفاصيل الحضور والتسجيل اليدوي */

/* --- سجل الحضور للجميع --- */
ATT_VIEWS.attendance = async (view) => {
  const emps = has('employees.view') ? await api('/employees') : [];
  const af = S.attf || {}; S.attf = null;
  const first = af.from || thisMonth() + '-01';
  view.innerHTML = `<div class="page-head"><h2>سجل الحضور</h2><div class="row noprint">${has('attendance.edit') ? '<button class="btn" id="man">+ تسجيل يدوي</button>' : ''}<button class="btn alt" id="exp">تصدير Excel</button></div></div>
    <div class="card form" style="margin-bottom:12px;grid-template-columns:repeat(3,1fr)"><label class="f">من<input type="date" id="f1" value="${first}"></label><label class="f">إلى<input type="date" id="f2" value="${af.to || todayStr()}"></label>
    <label class="f">الموظف<select id="f3"><option value="">الكل</option>${emps.filter((e) => !e.is_admin).map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label></div><div id="al"></div>`;
  let rows = [];
  const load = async () => {
    rows = await api(`/attendance?from=${$('#f1').value}&to=${$('#f2').value}&user_id=${$('#f3').value}`);
    // لما تختار موظف: أيام الغياب والإجازات والعطلات بتظهر هي كمان عشان تتعدّل
    const u = emps.find((e) => String(e.id) === $('#f3').value);
    let extra = [];
    if (u && $('#f1').value && $('#f2').value >= $('#f1').value) {
      const from = daysBetween($('#f1').value, $('#f2').value) > 93 ? addDays($('#f2').value, -92) : $('#f1').value;
      const sm = await api(`/employees/${u.id}/summary`);
      extra = (await attDaysOf(u, from, $('#f2').value, rows, sm)).filter((x) => !(x.a && x.a.check_in));
    }
    const KIND = { abs: 'غائب', leave: 'إجازة', off: 'عطلة', wait: 'لم يسجل الحضور بعد' };
    const dayRow = (x) => `<tr><td>${fmtDate(x.d)}</td><td>${esc(u.name)}</td><td colspan="6" class="${x.kind === 'abs' ? 'neg' : 'muted'}">${KIND[x.kind]}</td><td>${has('attendance.edit') ? `<button class="btn alt sm" data-day="${x.d}">تعديل</button>` : ''}</td></tr>`;
    const list = [...rows.map((a) => ({ d: a.date, a })), ...extra.map((x) => ({ d: x.d, x }))].sort((p, q) => q.d.localeCompare(p.d));
    $('#al').innerHTML = list.length ? `${u ? '' : '<div class="muted small" style="margin-bottom:8px">اختار موظف عشان تظهر أيام الغياب والإجازات وتعدّلها</div>'}<div class="tablewrap"><table><tr><th>اليوم</th><th>الموظف</th><th>حضور</th><th>انصراف</th><th>تأخير</th><th>مبكر</th><th>تطابق الوجه</th><th>الموقع</th><th></th></tr>
      ${list.map(({ a, x }) => x ? dayRow(x) : `<tr><td>${fmtDate(a.date)}</td><td>${esc(a.user_name)}</td><td>${fmtTime(a.check_in)}</td><td>${fmtTime(a.check_out)}</td><td class="${a.late_minutes ? 'neg' : ''}">${a.late_minutes} د</td><td class="${a.early_minutes ? 'neg' : ''}">${a.early_minutes} د</td>
      <td>${a.in_face != null ? (100 - Math.round(a.in_face * 100)) + '%' : (a.note ? 'يدوي' : '—')}</td><td>${a.in_loc ? esc(a.in_loc) + ' ' : ''}${a.in_lat != null ? `<a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${a.in_lat},${a.in_lng}">خريطة</a>` : '—'}</td>
      <td>${has('attendance.edit') ? `<button class="btn alt sm" data-ed="${a.id}">تعديل</button> <button class="btn alt sm" data-rm="${a.id}">حذف</button>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="card empty">لا توجد سجلات</div>';
    view.querySelectorAll('[data-day]').forEach((b) => (b.onclick = () => manualAtt(emps, { user_id: u.id, date: b.dataset.day, id: null }, load)));
    view.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { if (confirm('حذف السجل؟')) run(b, async () => { await api('/attendance/' + b.dataset.rm, 'DELETE'); load(); }); }));
    view.querySelectorAll('[data-ed]').forEach((b) => (b.onclick = () => { const a = rows.find((r) => r.id == b.dataset.ed); manualAtt(emps, a, load); }));
  };
  ['f1', 'f2', 'f3'].forEach((i) => ($('#' + i).onchange = load));
  if ($('#man')) $('#man').onclick = () => manualAtt(emps, null, load);
  $('#exp').onclick = (e) => run(e.currentTarget, async () => {
    let from = $('#f1').value, to = $('#f2').value;
    if (!from || !to || to < from) throw new Error('حدد فترة صحيحة');
    if (daysBetween(from, to) > 93) from = addDays(to, -92);
    const sel = $('#f3').value, list = emps.filter((x) => !x.is_admin && !x.pending && (sel ? String(x.id) === sel : x.active));
    if (!list.length) throw new Error('لا يوجد موظفون للتصدير');
    await exportAttHistory(list, from, to);
  });
  load();
};
const locBox = (a, kind) => {
  const has = hasLL(a, kind), ph = !!a[kind + '_photo'];
  return `<div class="locbox"><h4>${kind === 'in' ? 'موقع تسجيل الحضور' : 'موقع تسجيل الانصراف'}</h4>
    <div class="locmap phwrap">${has ? mapFrame(a[kind + '_lat'], a[kind + '_lng']) : '<div class="locnone">لا يوجد موقع مسجل</div>'}${ph ? `<img class="locphoto" alt="صورة البصمة" data-aid="${a.id}" data-kind="${kind}" hidden>` : ''}</div>
    ${a['check_' + kind] ? `<div class="muted small" style="margin-top:6px">${fmtTime(a['check_' + kind])}${a[kind + '_loc'] ? ' · ' + esc(a[kind + '_loc']) : ''}</div>` : ''}</div>`;
};
// نافذة الموبايل لعرض موقع/صورة حضور موظف (للمدير)
function attViewModal(u, rec, day, kind0) {
  let kind = kind0 === 'out' && rec.check_out ? 'out' : 'in', photoView = false;
  const dt = new Date(day + 'T00:00:00').toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: 'long', year: 'numeric' });
  const o = modal('<div class="avm"></div>');
  const draw = () => {
    const iso = rec['check_' + kind], place = rec[kind + '_loc'] || '', hasPh = !!rec[kind + '_photo'];
    const tm = iso ? new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: TZ }) : '—';
    $('.avm', o).innerHTML = `<div class="avm-top"><span class="avm-name">${esc(u.name)}</span><span class="avm-date">${esc(dt)}</span></div>
      <div class="avm-tabs"><button data-k="in" class="${kind === 'in' ? 'on' : ''}">تسجيل الدخول</button><button data-k="out" class="${kind === 'out' ? 'on' : ''}" ${rec.check_out ? '' : 'disabled'}>تسجيل الخروج</button></div>
      ${photoView
        ? `<div class="avm-photo phwrap">${hasPh ? `<img alt="صورة البصمة" data-aid="${rec.id}" data-kind="${kind}" hidden>` : ''}<div class="avm-none">${hasPh ? 'جارٍ تحميل الصورة...' : 'لا توجد صورة لهذا التسجيل'}</div></div>`
        : `${place ? `<div class="avm-place">${esc(place)}</div>` : ''}<div class="avm-map">${hasLL(rec, kind) ? mapFrame(rec[kind + '_lat'], rec[kind + '_lng']) : '<div class="avm-none">لا يوجد موقع مسجل</div>'}</div>`}
      <div class="avm-btns"><span class="avm-pill">${esc(tm)}<span class="avm-ic ${kind}">${kind === 'in' ? '⇥' : '⇤'}</span></span>
        <button class="avm-pill tog" id="avtog">${photoView ? `${esc(place || 'الموقع')} ${ICO_PIN}` : `صورة ${ICO_EYE}`}</button></div>
      <button class="avm-back" data-close>عودة</button>`;
    o.querySelectorAll('[data-close]').forEach((b) => (b.onclick = o.close));
    o.querySelectorAll('.avm-tabs [data-k]').forEach((b) => (b.onclick = () => { kind = b.dataset.k; draw(); }));
    $('#avtog', o).onclick = () => { photoView = !photoView; draw(); };
    fillPhotos(o);
    o.querySelectorAll('.avm-photo img').forEach((img) => (img.onload = () => { const n = img.parentElement.querySelector('.avm-none'); if (n) n.remove(); }));
  };
  draw();
}
// شاشة «تعديل بيانات الحضور» (الشكل الجديد): الحالة + المسجّل/القيمة الجديدة + المواقع والصور
const DAY_LEAVE_OPTS = [['annual_leave', 'إجازة اعتيادية (مدفوعة)'], ['emergency_leave', 'إجازة عارضة (مدفوعة)'], ['sick_leave', 'إجازة مرضية (مدفوعة)'], ['unpaid_leave', 'إجازة غير مدفوعة (خصم يوم)']];
async function attEditModal(emps, a, done) {
  const { type: oldType } = await api(`/attendance/day-status?user_id=${a.user_id}&date=${a.date}`);
  const emp = emps.find((e) => e.id === a.user_id) || { name: a.user_name || '', shift_start: '09:00', shift_end: '17:00' };
  const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');
  const t12 = (hhmm) => (hhmm ? fmt12(hhmm) : '—');
  const dnames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], dd = (d) => { const x = new Date(d + 'T00:00:00Z'); return `${dnames[x.getUTCDay()]} ${x.getUTCDate()}`; };
  const dshort = (d) => `${dd(d)}/${d.slice(5, 7)}`;
  const weekend = String(S.me.settings.weekend_days || '').split(',').filter(Boolean).map(Number);
  const hasRec = !!(a.id && a.check_in);
  const wd = new Date(a.date + 'T00:00:00Z').getUTCDay();
  const oldSt = hasRec ? 'present' : oldType === 'day_off' ? 'off' : oldType === 'day_holiday' ? 'holiday' : oldType ? 'leave' : weekend.includes(wd) ? 'off' : 'absent';
  const oldLv = oldSt === 'leave' ? oldType : '';
  const lvName = (k) => (DAY_LEAVE_OPTS.find((x) => x[0] === k) || [0, TYPES()[k] || '—'])[1];
  const STN = { present: 'حاضر', leave: 'إجازة', absent: 'غائب', off: 'عطلة', holiday: 'عطلة رسمية' };
  const long = new Date(a.date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }).replace(/(\d+)\/(\d+)\/(\d+)/, (m, mo, dy, y) => `${dy.padStart(2, '0')}/${mo.padStart(2, '0')}/${y}`);
  const oldIn = hm(a.check_in), oldOut = hm(a.check_out), prev = addDays(a.date, -1), next = addDays(a.date, 1);
  const days = (name) => [prev, a.date, next].map((d) => `<label class="am-day ${d === a.date ? 'on' : 'dis'}"><input type="radio" name="${name}" ${d === a.date ? 'checked' : 'disabled'}>${dd(d)}</label>`).join('');
  const oldTxt = (iso, t) => (iso ? `${dshort(a.date)} · ${fmt12(t)}` : '—');
  const o = modal(`<div class="am-head"><span class="am-ico">${ico('clock')}</span><div class="am-t"><h3>تعديل بيانات الحضور</h3><div class="sub">${esc(emp.name)} · ${esc(long)} · ${esc(t12(emp.shift_start))} - ${esc(t12(emp.shift_end))}</div></div><span class="am-tag">تعديل المدير</span><button class="am-x" data-close aria-label="إغلاق">×</button></div>
    <div class="am-body">
      <div class="am-card"><h4>اليوم <span class="sub">ما الذي تغيّر مقارنة بما تم تسجيله</span></h4><hr class="am-hr">
        <div class="am-lbl">الحالة</div>
        <div class="am-seg" id="amSeg">${['present', 'leave', 'absent', 'off', 'holiday'].map((k) => `<button type="button" data-s="${k}" class="${k === oldSt ? 'on' : ''}">${STN[k]}</button>`).join('')}</div>
        <div class="am-tbl">
          <div class="am-tr h"><span></span><span>المسجّل</span><span></span><span>القيمة الجديدة</span></div>
          <div class="am-tr"><span class="k">الحالة</span><span class="old">${STN[oldSt]}</span><span class="arr">←</span><span class="nv" id="amNewSt">${STN[oldSt]}</span></div>
          <div class="am-tr" id="amRowLv"><span class="k">نوع الإجازة</span><span class="old">${oldLv ? esc(lvName(oldLv)) : '—'}</span><span class="arr">←</span><label class="am-time" style="display:flex"><select id="amLv" style="width:100%;border:0;background:transparent;font-family:inherit"><option value="">تحديد خيار</option>${DAY_LEAVE_OPTS.map(([k, n]) => `<option value="${k}" ${k === oldLv ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
          <div class="am-tr"><span class="k">نوع اليوم</span><span class="old">يوم كامل</span><span class="arr">←</span><span><span class="am-pill">يوم كامل</span></span></div>
          <div class="am-tr"><span class="k">موعد العمل المناسب</span><span class="old">${esc(t12(emp.shift_start))} - ${esc(t12(emp.shift_end))}</span><span class="arr">←</span><span><span class="am-pill">${esc(t12(emp.shift_start))} - ${esc(t12(emp.shift_end))} · الإصدار الحالي</span></span></div>
          <div class="am-tr" id="amRowIn"><span class="k">تسجيل الحضور</span><span class="old">${esc(oldTxt(a.check_in, oldIn))}</span><span class="arr">←</span><div class="am-days">${days('din')}<label class="am-time"><input type="time" id="amIn" value="${oldIn}"></label></div></div>
          <div class="am-tr" id="amRowOut"><span class="k">تسجيل الانصراف</span><span class="old">${esc(oldTxt(a.check_out, oldOut))}</span><span class="arr">←</span><div class="am-days">${days('dout')}<label class="am-time"><input type="time" id="amOut" value="${oldOut}"></label></div></div>
        </div>
        <div class="am-lbl" style="margin-top:16px">سبب التعديل</div><div class="am-time" style="display:flex"><input id="amNote" style="width:100%" dir="rtl" placeholder="سبب التعديل" value="${esc(a.note || '')}"></div></div>
      ${hasRec ? `<div class="am-card"><div class="am-kv2"><span>دقائق التأخير</span><b>${Number(a.late_minutes || 0).toFixed(2)}</b></div><hr class="am-hr"><div class="am-kv2"><span>دقائق الانصراف المبكر</span><b>${Number(a.early_minutes || 0).toFixed(2)}</b></div></div>` : ''}
      ${a.id && !IS_APP ? `<div class="am-card"><h4>مواقع تسجيل الحضور والانصراف</h4><hr class="am-hr"><div class="am-maps">${[['out', 'موقع تسجيل الانصراف'], ['in', 'موقع تسجيل الحضور']].map(([k, t]) => `<div class="am-map"><h5>${t}</h5><div class="locmap phwrap">${hasLL(a, k) ? mapFrame(a[k + '_lat'], a[k + '_lng']) : '<div class="locnone">لا يوجد موقع مسجل</div>'}${a[k + '_photo'] ? `<img class="locphoto" alt="صورة البصمة" data-aid="${a.id}" data-kind="${k}" hidden>` : ''}</div></div>`).join('')}</div></div>` : ''}
    </div>
    <div class="am-foot"><button class="btn" id="amSave">حفظ التغييرات</button><button class="btn alt" data-close style="min-width:90px">إلغاء</button><span class="chg"><span class="muted" id="amChgT">لا توجد تغييرات بعد</span><b id="amChgN">0 التغييرات</b></span></div>`);
  o.querySelector('.modal').classList.add('attm');
  fillPhotos(o);
  let st = oldSt;
  const upd = () => {
    const ch = [];
    if (st !== oldSt) ch.push('الحالة');
    if (st === 'present') { if ($('#amIn', o).value !== oldIn) ch.push('الحضور'); if ($('#amOut', o).value !== oldOut) ch.push('الانصراف'); if ($('#amNote', o).value !== (a.note || '')) ch.push('الملاحظة'); }
    if (st === 'leave' && $('#amLv', o).value !== oldLv) ch.push('نوع الإجازة');
    $('#amRowLv', o).style.display = st === 'leave' ? '' : 'none';
    $('#amNewSt', o).textContent = STN[st];
    ['amRowIn', 'amRowOut'].forEach((i) => ($('#' + i, o).style.opacity = st === 'present' ? '' : '.4'));
    $('#amChgN', o).textContent = `${ch.length} التغييرات`;
    $('#amChgT', o).textContent = ch.length ? ch.join('، ') : 'لا توجد تغييرات بعد';
    $('#amSave', o).disabled = !ch.length || (st === 'present' && !$('#amIn', o).value) || (st === 'leave' && !$('#amLv', o).value);
  };
  o.querySelectorAll('#amSeg [data-s]').forEach((b) => (b.onclick = () => { st = b.dataset.s; o.querySelectorAll('#amSeg button').forEach((x) => x.classList.toggle('on', x === b)); upd(); }));
  o.addEventListener('input', upd); upd();
  $('#amSave', o).onclick = () => run($('#amSave', o), async () => {
    if (st !== 'present') await api('/attendance/day-status', 'POST', { user_id: a.user_id, date: a.date, status: st, leave_type: $('#amLv', o).value, note: $('#amNote', o).value });
    else await api('/attendance', 'POST', { user_id: a.user_id, date: a.date, check_in: $('#amIn', o).value, check_out: $('#amOut', o).value, note: $('#amNote', o).value || 'تعديل يدوي' });
    o.close(); toast('تم الحفظ'); done();
  });
}
function manualAtt(emps, a, done) {
  if (a) return attEditModal(emps, a, done).catch((e) => toast(e.message, true));
  const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '');
  const isEdit = a && !a.manual_new;
  const emp = a && emps.find((e) => e.id === a.user_id);
  const head = isEdit
    ? `<div class="atthead"><div><h3 style="margin:0">تعديل بيانات الحضور</h3><div class="muted small">${esc((emp && emp.name) || a.user_name || '')} · ${esc(fmtDate(a.date))}${emp ? ` · (${esc(fmt12(emp.shift_start))} - ${esc(fmt12(emp.shift_end))})` : ''}</div></div><span class="badge-admin">تعديل المدير</span></div>`
    : '<h3>تسجيل حضور يدوي</h3>';
  const o = modal(`${head}<form class="form" id="mf">
    <label class="f full">الموظف<select name="user_id" ${a ? 'disabled' : ''}>${emps.filter((e) => !e.is_admin).map((e) => `<option value="${e.id}" ${a && a.user_id === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
    <label class="f">التاريخ<input type="date" name="date" value="${a?.date || todayStr()}" ${a ? 'readonly' : ''} required></label>
    <label class="f">ملاحظة<input name="note" value="${esc(a?.note)}" placeholder="سبب التعديل"></label>
    <label class="f">الحضور<input type="time" name="check_in" value="${hm(a?.check_in)}"></label>
    <label class="f">الانصراف<input type="time" name="check_out" value="${hm(a?.check_out)}"></label>
    ${isEdit && !IS_APP && a.id ? `<div class="locsec full"><h4>مواقع تسجيل الحضور والانصراف</h4><div class="locgrid">${locBox(a, 'in')}${locBox(a, 'out')}</div></div>` : ''}
    <div class="actions full efoot"><span class="chg"><b id="chgn">0 التغييرات</b> <span class="muted" id="chgt">لا توجد تغييرات بعد</span></span><span class="grow"></span><button type="button" class="btn alt" data-close>${isEdit ? 'إلغاء' : 'إلغاء'}</button><button class="btn" id="msave">${isEdit ? 'حفظ التغييرات' : 'حفظ'}</button></div></form>`);
  if (isEdit) o.classList.add('att');
  const f = $('#mf', o);
  if (isEdit) fillPhotos(o);
  // عدّاد التغييرات: الحفظ مايتفعّلش إلا لو فيه تعديل فعلاً
  const FIELDS = { check_in: 'الحضور', check_out: 'الانصراف', note: 'الملاحظة' }, init = {};
  Object.keys(FIELDS).forEach((k) => (init[k] = f[k].value));
  const upd = () => {
    const ch = Object.keys(FIELDS).filter((k) => f[k].value !== init[k]);
    $('#chgn', o).textContent = `${ch.length} التغييرات`;
    $('#chgt', o).textContent = ch.length ? ch.map((k) => FIELDS[k]).join('، ') : 'لا توجد تغييرات بعد';
    if (isEdit) $('#msave', o).disabled = !ch.length;
  };
  if (!isEdit) $('.chg', o).hidden = true;
  f.addEventListener('input', upd); upd();
  f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => {
    await api('/attendance', 'POST', { user_id: a ? a.user_id : f.user_id.value, date: f.date.value, check_in: f.check_in.value, check_out: f.check_out.value, note: f.note.value || 'تعديل يدوي' });
    o.close(); toast('تم الحفظ'); done();
  }); };
}

/* تسجيل حضور/انصراف يدوي من كارت الموظف: موعد العمل + اليوم والوقت + الموقع + ملاحظة */
async function punchModal(u, kind, done) {
  const isIn = kind === 'in', label = isIn ? 'تسجيل الحضور' : 'تسجيل الانصراف';
  let info = { shift_start: u.shift_start, shift_end: u.shift_end, schedule_name: '', offices: [] };
  try { info = await api('/attendance/punch-info/' + u.id); } catch { /* نكمل بوردية الموظف من القائمة */ }
  const today = todayStr(), days = [];
  for (let i = 0; i <= 6; i++) { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - i); days.push(d.toISOString().slice(0, 10)); }
  const dlab = (d) => { const x = new Date(d + 'T00:00:00Z'); return `${x.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`; };
  const nowHM = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  const hrs = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return m ? `${h}:${String(m).padStart(2, '0')}` : String(h); };
  let sel = today;
  const o = modal(`<div class="pm-head"><button class="pm-x" data-close aria-label="إغلاق">×</button><h3>${esc(u.name)} - ${esc(dlab(today))}</h3></div>
    <div class="pm-body">
      <div class="pm-sec"><span class="pm-l">موعد العمل</span><b class="pm-sch" dir="auto">${info.schedule_name ? esc(info.schedule_name) + ' ' : ''}من ${esc(hrs(info.shift_start))} حتى ${esc(hrs(info.shift_end))} ${ico('clock')}</b></div>
      <div class="pm-sec"><span class="pm-l">وقت تسجيل ${isIn ? 'الحضور' : 'الانصراف'}</span>
        <div class="pm-when"><div class="pm-days" id="pmDays">${days.map((d) => `<button type="button" class="pm-day ${d === sel ? 'on' : ''}" data-d="${d}" dir="ltr"><i></i><span>${esc(dlab(d))}</span></button>`).join('')}</div>
          <label class="pm-time" dir="ltr"><input type="time" id="pmTime" value="${nowHM}">${ico('clock')}</label></div></div>
      <label class="pm-sec"><span class="pm-l">الموقع</span><select id="pmLoc"><option value="">تحديد خيار</option>${(info.offices || []).map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>
      <label class="pm-sec"><span class="pm-l">ملاحظة</span><textarea id="pmNote" rows="4" placeholder="ملاحظة" maxlength="150"></textarea></label>
    </div>
    <div class="pm-foot"><button class="btn" id="pmGo">${label}</button></div>`);
  o.querySelectorAll('.pm-day').forEach((b) => (b.onclick = () => { sel = b.dataset.d; o.querySelectorAll('.pm-day').forEach((x) => x.classList.toggle('on', x === b)); }));
  $('#pmGo', o).onclick = (e) => run(e.currentTarget, async () => {
    const time = $('#pmTime', o).value; if (!time) throw new Error('اختار وقت التسجيل');
    await api('/attendance/manual-punch', 'POST', { user_id: u.id, kind, date: sel, time, location: $('#pmLoc', o).value, note: $('#pmNote', o).value });
    o.close(); toast(isIn ? 'تم تسجيل الحضور' : 'تم تسجيل الانصراف'); if (done) done();
  });
}