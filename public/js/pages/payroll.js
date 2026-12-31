'use strict';
/* pages/payroll.js — صفحة «المرتبات والخصومات» */

/* --- المرتبات (المالية) --- */

// أيقونات زرار التصفية وكروت الإجماليات
const pSvg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PIC = {
  funnel: pSvg('<path d="M3 5h18l-7 8v6l-4-2v-4z" fill="currentColor"/>'),
  net: pSvg('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11"/><path d="m9 14 2 2 4-4"/>'),
  paid: pSvg('<rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>'),
  wait: pSvg('<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.4-1.8-2.5-4.3-2.9"/>'),
  al: pSvg('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11"/><path d="M15 14h5"/>'),
  ot: pSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  pen: pSvg('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
  bo: pSvg('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>'),
  ded: pSvg('<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>'),
};

PAGES.payroll = async (view) => {
  const cur = S.paym || thisMonth();
  const [yy, mm] = cur.split('-');
  const nowY = Number(thisMonth().slice(0, 4));
  const f = S.payf = S.payf || { emp: '', dept: '', office: '', q: '', paid: 'unpaid', close: false };
  const sel = S.paysel = S.paysel || new Set(); let pageNo = 1;
  const show = f.show = f.show || {};
  const on = (k) => show[k] !== false;
  const hid = (k) => (on(k) ? '' : 'hidden');
  const opt = (k, l) => `<label class="pfm-ck"><span>${l}</span><input type="checkbox" data-show="${k}" ${on(k) ? 'checked' : ''}><i></i></label>`;
  view.innerHTML = `${financeTabs('payroll')}
    <div class="pay2 pfilters"><div class="pf-row">
      <label class="fsearch pf-q" data-f="emp" ${hid('emp')}>${ico('search')}<input id="pq" placeholder="اسم الموظف / الكود" value="${esc(f.q)}"></label>
      <select id="pyr" data-f="year" ${hid('year')}>${[nowY - 2, nowY - 1, nowY, nowY + 1].map((y) => `<option ${Number(yy) === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <select id="pmo" data-f="month" ${hid('month')}>${MONTHS_AR.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}" ${Number(mm) === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>
      <select id="poff" data-f="office" ${hid('office')}></select>
      <select id="pcur" data-f="cur" ${hid('cur')}><option value="">كل العملات</option><option value="EGP">جنيه مصري</option></select>
      <select id="pdep" data-f="dept" ${hid('dept')}></select>
      <select id="ppaid" data-f="paid" ${hid('paid')}><option value="">كل الحالات</option><option value="unpaid">غير مدفوع</option><option value="paid">مدفوع</option><option value="locked">مقفول</option></select>
      <select id="pemp" data-f="emp" ${hid('emp')}></select></div>
    <div class="pf-act noprint">
      <div class="pfm-wrap"><button class="pfm-btn" id="padd" type="button" aria-expanded="false">${PIC.funnel}<span>اضف تصفيه</span><b></b></button>
        <div class="pfm" id="pfm" hidden>${opt('year', 'التصفية حسب السنة')}${opt('month', 'التصفية حسب الشهر')}${opt('office', 'التصفية حسب المكاتب')}${opt('cur', 'التصفية حسب العملات')}${opt('dept', 'التصفية حسب الإدارات')}${opt('paid', 'التصفية حسب الحالة')}${opt('emp', 'التصفية حسب الموظف')}
          <label class="pfm-ck off" title="المرتبات في النظام شهرية"><span>التصفية حسب الأسبوع</span><input type="checkbox" disabled><i></i></label>
          <label class="pfm-sw"><input type="checkbox" id="pclose" ${f.close ? 'checked' : ''}><i></i><span>عرض كشوفات المرتبات الشهرية</span></label>
          <label class="pfm-sw off" title="غير متاح: لا يوجد موظفين مُدارين من الخارج"><input type="checkbox" disabled><i></i><span>إظهار الموظفين المُدارين من الخارج</span></label></div></div>
      <button class="link" id="prst">${ico('search')} إعادة تعيين المرشحات</button><button class="btn alt" id="expi" disabled>${ico('download')} تصدير مفردات المرتب</button><button class="btn alt" id="exp">${ico('download')} تصدير تقرير المرتبات</button><button class="btn alt" id="lockall" disabled>${ico('shield')} قفل الدفع</button><button class="btn" id="payall" disabled>${ico('check')} إتمام عملية الدفع</button><button class="btn alt" id="prt">${ico('print')} طباعة</button>
      <span class="muted small" id="pnote" style="margin-inline-start:auto"></span></div></div><div id="pcards" class="pay2"></div><div id="pt"></div>`;
  bindTabs(view, (t) => go(t));
  let data;
  const reload = () => { S.paym = `${$('#pyr').value}-${$('#pmo').value}`; PAGES.payroll(view); };
  $('#pmo').onchange = reload; $('#pyr').onchange = reload;
  $('#prt').onclick = () => print();
  const load = async () => {
    data = await api(`/payroll?month=${cur}${f.close ? '&close=1' : ''}`);
    const closeToggle = $('#pclose');
    if (closeToggle) {
      closeToggle.disabled = cur !== thisMonth() || !data.payable;
      closeToggle.closest('label')?.classList.toggle('off', closeToggle.disabled);
      closeToggle.closest('label')?.setAttribute('title', data.payable ? 'التصفية متاحة عند الإغلاق الفعلي للشهر' : 'تفعيل عملية الدفع متاح في آخر يوم بالشهر فقط');
    }
    const depts = [...new Set(data.rows.map((r) => r.department).filter(Boolean))];
    $('#pemp').innerHTML = `<option value="">اختر الموظف</option>${data.rows.map((r) => `<option value="${r.user_id}" ${String(f.emp) === String(r.user_id) ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}`;
    $('#pdep').innerHTML = `<option value="">تحديد القسم</option>${depts.map((d) => `<option ${f.dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}`;
    const offs = [...new Set(data.rows.flatMap((r) => (r.office || '').split('، ')).filter(Boolean))];
    $('#poff').innerHTML = `<option value="">جميع المكاتب</option>${offs.map((o) => `<option ${f.office === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}`;
    $('#poff').onchange = () => { f.office = $('#poff').value; pageNo = 1; draw(); };
    $('#ppaid').value = f.paid; $('#ppaid').onchange = () => { f.paid = $('#ppaid').value; pageNo = 1; draw(); };
    const menu = $('#pfm'), btn = $('#padd');
    const openMenu = (o) => { menu.hidden = !o; btn.setAttribute('aria-expanded', o); };
    btn.onclick = () => openMenu(menu.hidden);
    // الضغط بره القايمة أو Esc بيقفلها (المستمعين بيتشالوا لما الصفحة تترسم من جديد)
    if (PAGES.payroll.ac) PAGES.payroll.ac.abort();
    const { signal } = (PAGES.payroll.ac = new AbortController());
    document.addEventListener('click', (e) => { if (!e.target.closest('.pfm-wrap')) openMenu(false); }, { signal });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') openMenu(false); }, { signal });
    // إخفاء أي فلتر بيلغي قيمته عشان ما يفضلش مفلتر من غير ما يبان
    menu.querySelectorAll('[data-show]').forEach((c) => (c.onchange = () => {
      const k = c.dataset.show; show[k] = c.checked;
      view.querySelectorAll(`[data-f="${k}"]`).forEach((el) => (el.hidden = !c.checked));
      if (!c.checked) {
        if (k === 'emp') { f.emp = f.q = ''; $('#pemp').value = $('#pq').value = ''; }
        if (k === 'dept') { f.dept = ''; $('#pdep').value = ''; }
        if (k === 'office') { f.office = ''; $('#poff').value = ''; }
        if (k === 'paid') { f.paid = ''; $('#ppaid').value = ''; }
        pageNo = 1; draw();
      }
    }));
    // «عرض كشوفات المرتبات الشهرية»: تصفية الشهر — بتشتغل على الشهر الحالي
    $('#pclose').onchange = async (e) => {
      f.close = e.target.checked; openMenu(false);
      if (f.close && cur !== thisMonth()) { S.paym = thisMonth(); return PAGES.payroll(view); }
      await load();
    };
    $('#prst').onclick = () => { Object.assign(f, { emp: '', dept: '', office: '', q: '', paid: '', close: false, show: {} }); sel.clear(); pageNo = 1; PAGES.payroll(view); };
    $('#pemp').onchange = () => { f.emp = $('#pemp').value; pageNo = 1; draw(); }; $('#pdep').onchange = () => { f.dept = $('#pdep').value; pageNo = 1; draw(); };
    $('#pq').oninput = () => { f.q = $('#pq').value; pageNo = 1; draw(); };
    draw();
  };
  const draw = () => {
    const q = f.q.trim().toLowerCase();
    const base = data.rows.filter((r) => (!f.emp || String(r.user_id) === String(f.emp)) && (!f.dept || r.department === f.dept) && (!f.office || (r.office || '').split('، ').includes(f.office)) && (!q || r.name.toLowerCase().includes(q) || String(r.employee_code || '').toLowerCase().includes(q)));
    const rows = base.filter((r) => !f.paid || (f.paid === 'paid' ? !!r.paid : f.paid === 'locked' ? !!r.locked && !r.paid : !r.paid));
    const canPay = !!data.payable;
    const tot = (k) => rows.reduce((x, r) => x + (r[k] || 0), 0);
    const info = (k, r) => ` <button type="button" class="infob noprint" data-inf="${k}:${r.user_id}" title="عرض التفاصيل" aria-label="عرض التفاصيل">!</button>`;
    const earned = (r) => round2c(r.accrued_basic + r.accrued_allowances);
    const penAll = (r) => round2c((r.late_deduction || 0) + (r.absence_deduction || 0) + (r.penalties || 0));
    const mk = (r, k) => (r.manual_social === undefined ? (k === 'other' ? r.manual_deductions : 0) : r['manual_' + k]) || 0;
    const otherAmt = (r) => round2c(mk(r, 'other') + (r.loan_deduction || 0) + (r.unpaid_deduction || 0));
    const canAdj = (r) => has('payroll.manage') && !r.paid;
    const pen = (r, cat) => `${money(cat === 'other' ? otherAmt(r) : mk(r, cat))}${cat === 'other' && otherAmt(r) > 0 ? info('oth', r) : ''}${canAdj(r) ? ` <button type="button" class="pencil noprint" data-cat="${cat}:${r.user_id}" title="إضافة خصم" aria-label="إضافة خصم">${ico('edit')}</button>` : ''}`;
    // كروت الإجماليات: على كل المرشحات ما عدا «الحالة» عشان المدفوع وقيد الانتظار يبانوا مع بعض
    const sum = (fn) => round2c(base.reduce((t, r) => t + (fn(r) || 0), 0));
    const card = (k, label, v) => `<div class="pc pc-${k}"><span class="pc-ic">${PIC[k]}</span><span class="pc-l">${label}</span><span class="pc-v"><b>${Number(v.toFixed(2))}</b> جنيه مصري</span></div>`;
    $('#pcards').innerHTML = `<div class="pcards c3">${card('net', 'صافي المدفوعات الإجمالي', sum((r) => r.net))}${card('paid', 'إجمالي المدفوعات', sum((r) => (r.paid ? r.net : 0)))}${card('wait', 'عمليات الدفع قيد الانتظار', sum((r) => (r.paid ? 0 : r.net)))}</div>
      <div class="pcards c5">${card('al', 'البدلات', sum((r) => r.accrued_allowances))}${card('ot', 'الوقت الإضافي', sum((r) => r.overtime_pay))}${card('pen', 'الجزاءات', sum(penAll))}${card('bo', 'العلاوات', sum((r) => r.bonuses))}${card('ded', 'الخصومات', sum((r) => mk(r, 'social') + mk(r, 'medical') + mk(r, 'tax') + otherAmt(r)))}</div>`;
    const cols = [
      ['الأساسي', 'tb', (r) => money(r.accrued_basic), () => money(tot('accrued_basic'))],
      ['البدلات', 'tb', (r) => money(r.accrued_allowances), () => money(tot('accrued_allowances')), (r) => `${money(r.accrued_allowances)}${r.allowances > 0 ? info('al', r) : ''}`],
      ['الإجمالي', 'tb', (r) => money(earned(r)), () => money(rows.reduce((x, r) => x + earned(r), 0))],
      ['العلاوات', 'tg', (r) => money(r.bonuses), () => money(tot('bonuses')), (r) => `${money(r.bonuses)}${r.bonuses > 0 ? info('bo', r) : ''}`],
      ['الوقت الإضافي', 'tg', (r) => money(r.overtime_pay), () => money(tot('overtime_pay')), (r) => `${money(r.overtime_pay)}${r.overtime_pay > 0 ? info('ot', r) : ''}`],
      ['غير ذلك', 'tg', (r) => money(r.compensation_pay || 0), () => money(tot('compensation_pay'))],
      ['الجزاءات', 'tp', (r) => money(penAll(r)), () => money(rows.reduce((x, r) => x + penAll(r), 0)), (r) => `${money(penAll(r))}${penAll(r) > 0 ? info('pen', r) : ''}`],
      ['اجتماعي', 'tp', (r) => money(mk(r, 'social')), () => money(rows.reduce((x, r) => x + mk(r, 'social'), 0)), (r) => pen(r, 'social')],
      ['طبي', 'tp', (r) => money(mk(r, 'medical')), () => money(rows.reduce((x, r) => x + mk(r, 'medical'), 0)), (r) => pen(r, 'medical')],
      ['الضرائب', 'tp', (r) => money(mk(r, 'tax')), () => money(rows.reduce((x, r) => x + mk(r, 'tax'), 0)), (r) => pen(r, 'tax')],
      ['أخرى', 'tp', (r) => money(otherAmt(r)), () => money(rows.reduce((x, r) => x + otherAmt(r), 0)), (r) => pen(r, 'other')],
      ['مستحق الدفع', 'tw', (r) => money(r.net), () => money(tot('net'))],
      ['قيد الانتظار', 'tw', (r) => moneyInt(r.paid ? 0 : r.net), () => moneyInt(rows.reduce((x, r) => x + (r.paid ? 0 : r.net), 0))],
      ['مدفوع', 'tw', (r) => money(r.paid ? r.net : 0), () => money(rows.reduce((x, r) => x + (r.paid ? r.net : 0), 0)), (r) => `${money(r.paid ? r.net : 0)}${has('payroll.manage') && !r.paid && canPay ? ` <button type="button" class="pencil noprint" data-pay="${r.user_id}" title="تسجيل الدفع" aria-label="تسجيل الدفع">${ico('edit')}</button>` : ''}`],
    ];
    $('#pnote').textContent = `${MONTHS_AR[Number(mm) - 1]} ${yy} · ${data.close ? 'تصفية الشهر كامل (كأنه اتقفل النهارده)' : `محسوب لحد ${data.month === thisMonth() ? 'اليوم' : 'نهاية الشهر'}`}`;
    const PS = 10, pages = Math.max(1, Math.ceil(rows.length / PS)); if (pageNo > pages) pageNo = pages;
    const pr = rows.slice((pageNo - 1) * PS, pageNo * PS), allOn = rows.length && rows.every((r) => sel.has(r.user_id));
    const stb = (r) => (r.paid ? '<span class="pbadge ok">مدفوع</span>' : r.locked ? '<span class="pbadge lk">مقفول</span>' : '');
    const acts = (r) => `<div class="noprint pact3"><button class="link" data-sl="${r.user_id}">تفاصيل</button>${has('payroll.manage') && !r.paid && !r.locked ? `<button class="link" data-adj="${r.user_id}">+ بند</button>` : ''}${has('payroll.manage') && r.locked && !r.paid ? `<button class="link" data-unlock="${r.user_id}">فتح القفل</button>` : ''}${has('payroll.manage') && !r.paid && canPay ? `<button class="link" data-pay="${r.user_id}">دفع</button>` : ''}${S.me.user.is_admin && r.paid ? `<button class="link" data-unpay="${r.user_id}">إلغاء الصرف</button>` : ''}</div>`;
    $('#pt').innerHTML = `<div class="pay2 ptbox"><div class="tablewrap ptwrap"><table class="ptable pt2"><thead><tr><th class="who"><label class="ck"><input type="checkbox" id="selall" ${allOn ? 'checked' : ''}><i></i></label>الموظف</th>${cols.map(([h, c]) => `<th class="${c}">${h}</th>`).join('')}<th class="noprint"></th></tr></thead><tbody>
      ${pr.map((r) => `<tr class="${sel.has(r.user_id) ? 'on' : ''}"><td class="who"><label class="ck"><input type="checkbox" data-sel="${r.user_id}" ${sel.has(r.user_id) ? 'checked' : ''}><i></i></label><span class="nm" title="${esc(r.name)}">${esc(r.name)}</span>${stb(r)}</td>${cols.map(([, c, fn, , h]) => `<td class="${c}">${(h || fn)(r)}</td>`).join('')}<td class="noprint">${acts(r)}</td></tr>`).join('') || `<tr><td colspan="${cols.length + 2}" class="empty">لا توجد بيانات</td></tr>`}
      <tr class="totrow"><th class="who">الإجمالي (${rows.length})</th>${cols.map(([, c, , t]) => `<th class="${c}">${t()}</th>`).join('')}<th class="noprint"></th></tr></tbody></table></div>
      <div class="pgbar noprint"><span class="muted small">عرض ${rows.length ? (pageNo - 1) * PS + 1 : 0} إلى ${Math.min(pageNo * PS, rows.length)} من ${rows.length} إدخالات</span><div class="pgs"><button data-pg="${pageNo - 1}" ${pageNo <= 1 ? 'disabled' : ''}>›</button>${Array.from({ length: pages }, (_, i) => `<button data-pg="${i + 1}" class="${i + 1 === pageNo ? 'on' : ''}">${i + 1}</button>`).join('')}<button data-pg="${pageNo + 1}" ${pageNo >= pages ? 'disabled' : ''}>‹</button></div></div></div>`;
    const selRows = () => data.rows.filter((r) => sel.has(r.user_id));
    const early = () => (data.close && !data.ended ? 'تنبيه: الشهر لسه ما خلصش، وأي غياب أو تأخير بعد كده مش هيتحسب على الكشف ده.\n' : '');
    const sync = () => {
      const sr = selRows(), canM = has('payroll.manage');
      $('#payall').disabled = !canM || !canPay || !sr.some((r) => !r.paid); $('#lockall').disabled = !canM || !canPay || !sr.some((r) => !r.paid && !r.locked); $('#expi').disabled = !sr.length;
      $('#payall').style.display = $('#lockall').style.display = canM ? '' : 'none';
    };
    view.querySelectorAll('[data-sel]').forEach((c) => (c.onchange = () => { const id = Number(c.dataset.sel); c.checked ? sel.add(id) : sel.delete(id); c.closest('tr').classList.toggle('on', c.checked); const sa = $('#selall'); if (sa) sa.checked = rows.length && rows.every((r) => sel.has(r.user_id)); sync(); }));
    $('#selall').onchange = (e) => { rows.forEach((r) => (e.target.checked ? sel.add(r.user_id) : sel.delete(r.user_id))); draw(); };
    view.querySelectorAll('[data-pg]').forEach((b) => (b.onclick = () => { pageNo = Number(b.dataset.pg); draw(); }));
    view.querySelectorAll('[data-unlock]').forEach((b) => (b.onclick = () => run(b, async () => { await api('/payroll/unlock', 'POST', { user_id: b.dataset.unlock, month: data.month }); toast('تم فتح القفل'); load(); })));
    sync();
    $('#lockall').onclick = () => { const ids = selRows().filter((r) => !r.paid && !r.locked).map((r) => r.user_id); if (ids.length && confirm(early() + `قفل مرتبات ${ids.length} موظف لشهر ${data.month}؟ (هتتجمّد الأرقام ومش هينفع تضيف بنود)`)) run($('#lockall'), async () => { const x = await api('/payroll/lock', 'POST', { user_ids: ids, month: data.month, close: data.close }); toast(`تم قفل ${x.locked} مرتب`); load(); }); };
    $('#expi').onclick = () => { const sr = selRows(); printSlips(sr.map((r) => ({ ...r, month: data.month })), `مفردات المرتب - ${data.month}`); };
    view.querySelectorAll('[data-inf]').forEach((b) => (b.onclick = () => {
      const [k, id] = b.dataset.inf.split(':'), r = data.rows.find((x) => String(x.user_id) === id);
      if (k === 'pen') return penModal(r, data.month, load);
      if (k === 'ot') return otModal(r, data.month);
      if (k === 'bo') return bonusModal(r, data.month);
      if (k === 'oth') return otherModal(r, data.month);
      const head = `<h3>${k === 'pen' ? 'الجزاءات' : 'البدلات'}</h3><p class="muted small" style="margin:0 0 10px"><b>${esc(r.name)}</b> · ${MONTHS_AR[Number(mm) - 1]} ${yy}</p>`;
      let body;
      if (k === 'pen') {
        const L = (r.adjustments || []).filter((a) => a.kind === 'penalty');
        const rowsH = [['خصم التأخير', r.late_deduction, ''], ['خصم الغياب', r.absence_deduction, ''], ...L.map((a) => ['جزاء يدوي', a.amount, a.reason || '—'])].filter((x) => x[1] > 0);
        body = rowsH.length ? `<div class="tablewrap"><table class="ptinfo"><tr><th>البند</th><th>المبلغ</th><th>السبب</th></tr>${rowsH.map(([n, v, w]) => `<tr><td>${n}</td><td>${money(v)}</td><td>${esc(w)}</td></tr>`).join('')}<tr class="tot"><td>الإجمالي</td><td>${money(penAll(r))}</td><td></td></tr></table></div>` : '<p class="muted">لا توجد جزاءات.</p>';
      } else {
        body = `<div class="tablewrap"><table class="ptinfo"><tr><th>البند</th><th>القيمة</th></tr><tr><td>البدلات الشهرية</td><td>${money(r.allowances)}</td></tr><tr><td>أيام محتسبة</td><td>${r.accrued_days} من 30</td></tr><tr class="tot"><td>المستحق من البدلات</td><td>${money(r.accrued_allowances)}</td></tr></table></div>`;
      }
      modal(`${head}${body}<div class="actions" style="margin-top:12px"><button class="btn alt" data-close>إغلاق</button></div>`);
    }));
    view.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { const [c, id] = b.dataset.cat.split(':'); adjForm(data.rows.find((r) => String(r.user_id) === id), data.month, load, { kind: 'deduction', category: c }); }));
    view.querySelectorAll('[data-adj]').forEach((b) => (b.onclick = () => adjForm(data.rows.find((r) => r.user_id == b.dataset.adj), data.month, load)));
    view.querySelectorAll('[data-sl]').forEach((b) => (b.onclick = () => {
      const r = data.rows.find((x) => x.user_id == b.dataset.sl);
      const o = viewSlip(r, has('payroll.manage') && !r.paid && r.adjustments.length ? `<h3 style="margin:14px 0 6px">حذف بند</h3>${r.adjustments.map((a) => `<div class="row small" style="justify-content:space-between"><span>${(ADJ[a.kind] || ADJ.deduction)[0]} ${money(a.amount)} — ${esc(a.reason)}</span><button class="btn alt sm" data-rm="${a.id}">حذف</button></div>`).join('')}` : '');
      o.querySelectorAll('[data-rm]').forEach((x) => (x.onclick = () => run(x, async () => { await api('/adjustments/' + x.dataset.rm, 'DELETE'); o.close(); load(); })));
    }));
    view.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => { if (confirm(early() + 'تسجيل صرف مرتب الموظف لشهر ' + data.month + '؟ هيتقفل الكشف ومش هينفع تضيف عليه بنود.')) run(b, async () => { await api('/payroll/pay', 'POST', { user_id: b.dataset.pay, month: data.month, close: data.close }); toast('تم تسجيل الصرف'); load(); }); }));
    view.querySelectorAll('[data-unpay]').forEach((b) => (b.onclick = () => { if (confirm('إلغاء صرف المرتب؟ هيتحسب الشهر من جديد.')) run(b, async () => { await api('/payroll/unpay', 'POST', { user_id: b.dataset.unpay, month: data.month }); toast('تم إلغاء الصرف'); load(); }); }));
    $('#payall').onclick = () => { const ids = selRows().filter((r) => !r.paid).map((r) => r.user_id); if (ids.length && confirm(early() + `تسجيل صرف مرتبات ${ids.length} موظف لشهر ${data.month}؟`)) run($('#payall'), async () => { const x = await api('/payroll/pay', 'POST', { user_ids: ids, month: data.month, close: data.close }); ids.forEach((i) => sel.delete(i)); toast(`تم صرف ${x.paid} مرتب`); load(); }); };
    const CAT = [
      { k: 'basic', l: 'المرتب الأساسي', v: (r) => r.base_salary, on: 1 },
      { g: 'إضافة', k: 'allow', l: 'البدلات', v: (r) => r.accrued_allowances }, { g: 'إضافة', k: 'bonus', l: 'العلاوات', v: (r) => r.bonuses },
      { g: 'إضافة', k: 'ot', l: 'الوقت الإضافي', v: (r) => r.overtime_pay }, { g: 'إضافة', k: 'comp', l: 'غير ذلك (تعويضات)', v: (r) => r.compensation_pay || 0 }, { g: 'إضافة', k: 'gross', l: 'الإجمالي', v: (r) => r.gross },
      { g: 'الخصومات', k: 'pen', l: 'الجزاءات', v: (r) => penAll(r) }, { g: 'الخصومات', k: 'late', l: 'خصم التأخير', v: (r) => r.late_deduction || 0 }, { g: 'الخصومات', k: 'abs', l: 'خصم الغياب', v: (r) => r.absence_deduction || 0 },
      { g: 'الخصومات', k: 'soc', l: 'اجتماعي', v: (r) => mk(r, 'social') }, { g: 'الخصومات', k: 'med', l: 'طبي', v: (r) => mk(r, 'medical') }, { g: 'الخصومات', k: 'tax', l: 'الضرائب', v: (r) => mk(r, 'tax') }, { g: 'الخصومات', k: 'oth', l: 'أخرى', v: (r) => round2c(mk(r, 'other') + (r.unpaid_deduction || 0)) }, { g: 'الخصومات', k: 'ded', l: 'إجمالي الخصومات', v: (r) => r.total_deductions },
      { k: 'loans', l: 'قروض', v: (r) => r.loan_remaining || 0, on: 1 }, { k: 'inst', l: 'أقساط', v: (r) => r.loan_deduction || 0, on: 1 },
      { k: 'net', l: 'صافي المرتب', v: (r) => r.net, on: 1 }, { k: 'st', l: 'الحالة', v: (r) => (r.paid ? 'مدفوع' : r.locked ? 'مقفول' : 'غير مدفوع') },
    ];
    $('#exp').onclick = () => payExport(CAT, selRows().length ? selRows() : rows, selRows().length > 0, data.month);
  };
  load();
};
const round2c = (n) => Math.round(n * 100) / 100;
function adjForm(r, month, done, preset = {}) {
  const o = modal(`<h3>مكافأة / جزاء / خصم — ${esc(r.name)}</h3><form class="form" id="af">
    <label class="f">النوع<select name="kind"><option value="bonus">مكافأة</option><option value="penalty">جزاء</option><option value="deduction">خصم</option></select></label>
    <label class="f" id="catw" hidden>التصنيف<select name="category"><option value="">أخرى</option><option value="social">اجتماعي</option><option value="medical">طبي</option><option value="tax">الضرائب</option></select></label>
    ${adjAmtHtml()}
    <label class="f full">السبب<input name="reason" maxlength="200" required></label>
    <div class="actions full"><button type="button" class="btn alt" data-close>إلغاء</button><button class="btn">إضافة</button></div></form>`);
  const f = $('#af', o); adjAmtBind(f);
  const syncCat = () => { $('#catw', o).hidden = f.kind.value !== 'deduction'; };
  if (preset.kind) f.kind.value = preset.kind; if (preset.category) f.category.value = preset.category; f.kind.onchange = syncCat; syncCat();
  f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => { await api('/adjustments', 'POST', { user_id: r.user_id, month, kind: f.kind.value, category: f.kind.value === 'deduction' ? f.category.value : '', ...adjAmtPayload(f), reason: f.reason.value }); o.close(); toast('تمت الإضافة'); done(); }); };
}

/* نافذة «الجزاء»: جزاءات الموظف يوم بيوم (غياب/تأخير/انصراف مبكر) مع تفعيل أو إلغاء تطبيقها على المرتب */
async function penModal(r, month, done) {
  const [y, m] = month.split('-').map(Number), last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  let rows;
  const fetchRows = async () => (await api(`/att/penalties?from=${month}-01&to=${last}&user_id=${r.user_id}`)).rows;
  try { rows = await fetchRows(); } catch (e) { return toast(e.message || 'تعذّر تحميل الجزاءات', true); }
  const canEdit = has('attendance.edit');
  const manual = (r.adjustments || []).filter((a) => a.kind === 'penalty').map((a) => ({ manual: true, date: String(a.created_at || '').slice(0, 10), value: 1, unit: 'جنيه', amount: a.amount, reason: a.reason || 'جزاء يدوي', applied: true }));
  const all = () => [...rows, ...manual].sort((p, q) => (p.date < q.date ? -1 : p.date > q.date ? 1 : 0));
  const o = modal('<div id="pmb"></div>');
  const box = o.querySelector('.modal'); box.classList.add('pmodal');
  const q2 = (n) => money(n), dm = (d) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
  const post = async (row, applied, note = '', extra = {}) => { await api('/att/penalties/flag', 'POST', { items: [{ user_id: row.user_id, date: row.date, kind: row.kind }], applied, note, ...extra }); Object.assign(row, { applied, note }); done(); };
  const draw = () => {
    const L = all(), tot = L.filter((x) => x.applied).reduce((t, x) => t + (x.amount || 0), 0);
    $('#pmb', o).innerHTML = `<div class="pmh"><h3>الجزاء</h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
      <div class="pmname"><b>${esc(r.name)}</b><span dir="ltr">${last}</span></div>
      <div class="pmbody"><table class="pmt"><thead><tr><th>التاريخ</th><th>الكمية</th><th>الوحدة</th><th>المبلغ</th><th>السبب</th><th></th></tr></thead><tbody>
        ${L.map((x, i) => `<tr><td dir="ltr">${dm(x.date)}</td><td>${typeof x.value === 'number' && !x.manual ? q2(x.value) : '—'}</td><td>${x.unit}</td><td>${q2(x.amount || 0)}</td><td>${esc(x.reason)}${x.edited ? ' <span class="pmtag">معدَّل</span>' : ''}</td>
          <td><div class="pmact">${x.manual ? '' : `<button class="sqb" data-pe="${i}" title="تفاصيل / تعديل">${ico('edit')}</button><label class="tgl"><input type="checkbox" data-pt="${i}" ${x.applied ? 'checked' : ''} ${canEdit ? '' : 'disabled'}><i></i></label>`}</div></td></tr>`).join('') || '<tr><td colspan="6" class="empty">لا توجد جزاءات في هذا الشهر</td></tr>'}
      </tbody></table></div><div class="pmfoot"><span class="muted">إجمالي الجزاءات المطبّقة</span><b>${money(tot)}</b></div>`;
    o.querySelectorAll('[data-close]').forEach((b) => (b.onclick = o.close));
    o.querySelectorAll('[data-pt]').forEach((c) => (c.onchange = () => run(null, async () => { const x = L[c.dataset.pt]; try { await post(x, c.checked); toast(c.checked ? 'تم تطبيق الجزاء على المرتب' : 'تم إلغاء تطبيق الجزاء'); draw(); } catch (e) { c.checked = !c.checked; throw e; } })));
    o.querySelectorAll('[data-pe]').forEach((b) => (b.onclick = () => dayModal(L[b.dataset.pe])));
  };
  const dayModal = (x) => {
    const wd = new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    const d = modal(`<div class="pmh"><h3><span class="bl">${esc(r.name)}</span> <span dir="ltr" class="pmdt">${wd} ${x.date.slice(8, 10)} - ${x.date.slice(5, 7)} - ${x.date.slice(0, 4)}</span></h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
      <div class="pmio"><div><b>تسجيل الحضور</b><span dir="ltr">${x.check_in ? clock12(x.check_in) : '-----'}</span></div><div><b>تسجيل الانصراف</b><span dir="ltr">${x.check_out ? clock12(x.check_out) : '-----'}</span></div></div>
      <div class="pmrow"><b>${esc(x.reason)}</b><span>خصم من <b class="bl">${x.from}</b></span><span>${q2(x.value)}</span><span>${x.unit}</span><span class="pmamt">${q2(x.amount || 0)} جنيه</span>
        ${canEdit ? `<button class="sqb" id="dpe" title="تعديل">${ico('edit')}</button>` : ''}<label class="tgl"><input type="checkbox" id="dpt" ${x.applied ? 'checked' : ''} ${canEdit ? '' : 'disabled'}><i></i></label><span class="pmapp">${x.applied ? 'مُطبَّق' : 'غير مُطبَّق'}</span></div>
      ${x.note ? `<p class="muted small" style="margin:10px 0 0">ملاحظة: ${esc(x.note)}</p>` : ''}`);
    d.querySelector('.modal').classList.add('pmodal', 'pmsmall');
    $('#dpt', d).onchange = (e) => run(null, async () => { try { await post(x, e.target.checked, x.note || ''); toast(e.target.checked ? 'تم تطبيق الجزاء على المرتب' : 'تم إلغاء تطبيق الجزاء'); d.close(); draw(); } catch (er) { e.target.checked = !e.target.checked; throw er; } });
    const pe = $('#dpe', d);
    if (pe) pe.onclick = () => {
      const UN = { 'الأيام': 'days', 'جنيه': 'fixed', 'الساعات': 'hours', 'الدقائق': 'minutes' }, cur = UN[x.unit] || 'days';
      const row = $('.pmrow', d), tgl = row.querySelector('.tgl'), app = row.querySelector('.pmapp');
      row.classList.add('pmedit');
      row.innerHTML = `<b>${esc(x.reason)}</b><span>خصم من <b class="bl">${x.from}</b></span><input type="number" id="ev" min="0" step="any" value="${x.value}"><select id="eu">${[['days', 'أيام'], ['fixed', 'مبلغ ثابت'], ['hours', 'ساعات'], ['minutes', 'دقائق']].map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${x.edited ? '<button type="button" class="link" id="ers">استرجاع الأصلي</button>' : ''}<span class="pmgrow"></span><button type="button" class="sqb bad" id="etr" title="حذف الجزاء (إعفاء من المرتب)">${ico('trash')}</button><button type="button" class="sqb okb" id="eok" title="حفظ">${ico('check')}</button>`;
      row.append(tgl, app);
      const refresh = async () => { rows = await fetchRows(); d.close(); draw(); done(); };
      $('#eok', d).onclick = () => run(null, async () => { const v = $('#ev', d).value; if (v === '' || !(Number(v) >= 0)) throw new Error('اكتب رقم صحيح (صفر أو أكتر)'); await api('/att/penalties/flag', 'POST', { items: [{ user_id: x.user_id, date: x.date, kind: x.kind }], applied: true, note: x.note || '', value: Number(v), unit: $('#eu', d).value }); toast('تم تعديل الجزاء'); await refresh(); });
      $('#etr', d).onclick = () => { if (confirm('حذف الجزاء ده (إعفاء الموظف منه في المرتب)؟')) run(null, async () => { await api('/att/penalties/flag', 'POST', { items: [{ user_id: x.user_id, date: x.date, kind: x.kind }], applied: false, note: x.note || '' }); toast('تم حذف الجزاء من المرتب'); await refresh(); }); };
      const rs = $('#ers', d); if (rs) rs.onclick = () => run(null, async () => { await api('/att/penalties/flag', 'POST', { items: [{ user_id: x.user_id, date: x.date, kind: x.kind }], applied: x.applied, note: x.note || '', reset: true }); toast('تم استرجاع القيمة الأصلية'); await refresh(); });
    };
  };
  draw();
}

/* --- نافذة «تصدير تقرير المرتبات»: اختيار الأعمدة وتنزيل Excel بالأعمدة المختارة بس --- */
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v === null ? d : v; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* تجاهل */ } };
function payExport(CAT, targets, isSel, month) {
  const all = CAT.map((c) => c.k), def = CAT.filter((c) => c.on).map((c) => c.k);
  let pick = new Set(lsGet('payExpCols', def).filter((k) => all.includes(k)));
  const tpls = () => lsGet('payExpTpls', {});
  const groups = [...new Set(CAT.map((c) => c.g).filter(Boolean))];
  const box = (k, l, cls = '') => `<label class="pxc ${cls}"><input type="checkbox" data-k="${k}"><i></i><span>${esc(l)}</span></label>`;
  const body = () => CAT.filter((c) => c.k === 'basic').map((c) => box(c.k, c.l)).join('')
    + groups.map((g) => `<div class="pxg">${box('g:' + g, g)}<div class="pxsub">${CAT.filter((c) => c.g === g).map((c) => box(c.k, c.l)).join('')}</div></div>`).join('')
    + CAT.filter((c) => ['loans', 'inst', 'net', 'st'].includes(c.k)).map((c) => box(c.k, c.l)).join('');
  const o = modal(`<div class="pmh"><h3>تصدير تقرير المرتبات</h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
    <div class="pxb"><label class="pxl">تصدير القالب<select id="pxt"></select></label>
      <div class="pxbox">${body()}</div>
      <div class="pxnote small muted" id="pxn"></div></div>
    <div class="pxf"><button class="btn" id="pxgo">تصدير</button><button class="btn alt" id="pxsv" type="button">حفظ الاختيار كقالب</button></div>`);
  o.querySelector('.modal').classList.add('pxm');
  const paint = () => {
    o.querySelectorAll('input[data-k]').forEach((i) => {
      const k = i.dataset.k;
      if (k.startsWith('g:')) { const ks = CAT.filter((c) => c.g === k.slice(2)).map((c) => c.k), n = ks.filter((x) => pick.has(x)).length; i.checked = n === ks.length; i.indeterminate = n > 0 && n < ks.length; } else i.checked = pick.has(k);
    });
    $('#pxn', o).textContent = `هيتصدّر ${targets.length} موظف ${isSel ? '(المحددين فقط)' : '(حسب المرشحات الحالية)'} · ${pick.size} عمود`;
    $('#pxgo', o).disabled = !pick.size || !targets.length;
  };
  const fillTpl = (sel = '') => { const t = tpls(); $('#pxt', o).innerHTML = `<option value="">تحديد خيار</option><option value="@def" ${sel === '@def' ? 'selected' : ''}>الافتراضي</option><option value="@all" ${sel === '@all' ? 'selected' : ''}>كل الأعمدة</option>${Object.keys(t).map((n) => `<option value="${esc(n)}" ${sel === n ? 'selected' : ''}>${esc(n)}</option>`).join('')}`; };
  fillTpl(); paint();
  $('#pxt', o).onchange = (e) => { const v = e.target.value; if (!v) return; pick = new Set(v === '@def' ? def : v === '@all' ? all : (tpls()[v] || []).filter((k) => all.includes(k))); paint(); };
  o.querySelectorAll('input[data-k]').forEach((i) => (i.onchange = () => {
    const k = i.dataset.k, ks = k.startsWith('g:') ? CAT.filter((c) => c.g === k.slice(2)).map((c) => c.k) : [k];
    ks.forEach((x) => (i.checked ? pick.add(x) : pick.delete(x))); paint();
  }));
  $('#pxsv', o).onclick = () => { const n = prompt('اسم القالب'); if (!n || !n.trim()) return; const t = tpls(); t[n.trim()] = all.filter((k) => pick.has(k)); lsSet('payExpTpls', t); fillTpl(n.trim()); toast('تم حفظ القالب'); };
  $('#pxgo', o).onclick = () => {
    const cols = CAT.filter((c) => pick.has(c.k)); lsSet('payExpCols', cols.map((c) => c.k));
    const num = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
    XL.download(`Company_Payroll_Report_${attStamp()}.xlsx`, { noTitle: true, plain: true, ltr: true, sheet: 'Worksheet',
      headers: ['الاسم', 'المكتب', 'المنصب', 'القسم', 'كود الموظف', ...cols.map((c) => c.l), 'طريقة الدفع', 'معلومات الدفع', 'الفترات النشطة'],
      widths: [40, 16, 19, 19, 15, ...cols.map(() => 19), 14, 16, 34],
      rows: targets.map((r) => [r.name, r.office || '', r.job_title || '', r.department || '', r.employee_code || '', ...cols.map((c) => num(c.v(r))), 'نقدي', '-', `From: ${r.active_from || ''} To: ${r.active_to || ''}`]) });
    o.close(); toast('تم تصدير التقرير');
  };
}

/* تفاصيل الوقت الإضافي (علامة ! جنب الوقت الإضافي) */
function otModal(r, month) {
  const dm = (d) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`, last = r.overtime_items && r.overtime_items.length ? r.overtime_items[0].pay_date : `${month}-01`;
  const L = r.overtime_items || [];
  const o = modal(`<div class="pmh"><h3>الوقت الإضافي</h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
    <div class="pmname"><b>${esc(r.name)}</b><span dir="ltr">${last}</span></div>
    <div class="pmbody"><table class="pmt"><thead><tr><th>اليوم</th><th>الفترة الزمنية</th><th>الوقت الإضافي المستحق الدفع</th><th>المبلغ</th><th>قُبل بواسطة</th><th>يُدفع للموظف في</th><th>المرتبات</th></tr></thead><tbody>
    ${L.map((x) => `<tr><td dir="ltr">${dm(x.date)}</td><td dir="ltr">M ${x.minutes}</td><td dir="ltr">M ${x.pay_minutes}</td><td>${money(x.amount)}</td><td>${esc(x.by || '—')}</td><td dir="ltr">${dm(x.pay_date)}</td><td dir="ltr">${dm(x.pay_date)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">لا توجد تفاصيل</td></tr>'}
    </tbody></table></div><div class="pmfoot"><span class="muted">إجمالي الوقت الإضافي</span><b>${money(r.overtime_pay)}</b></div>`);
  o.querySelector('.modal').classList.add('pmodal');
}
/* تفاصيل خانة «أخرى» (علامة !): أقساط القروض + الخصومات اليدوية + الإجازات والأذونات بدون مرتب */
function otherModal(r, month) {
  const dm = (d) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '—');
  const L = [
    ...(r.loan_items || []).map((x) => ['قسط قرض', `${x.name} (${x.n} من ${x.of})`, x.due, x.amount]),
    ...(r.adjustments || []).filter((a) => a.kind === 'deduction' && !['social', 'medical', 'tax'].includes(a.category)).map((a) => ['خصم', a.reason || '—', String(a.created_at || '').slice(0, 10), a.amount]),
  ];
  if (r.unpaid_deduction > 0) L.push(['بدون مرتب', `إجازة ${r.unpaid_leave_days || 0} يوم · إذن ${r.unpaid_permission_hours || 0} ساعة`, '', r.unpaid_deduction]);
  const total = L.reduce((t, x) => t + x[3], 0);
  const o = modal(`<div class="pmh"><h3>أخرى</h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
    <div class="pmname"><b>${esc(r.name)}</b><span dir="ltr">${month}</span></div>
    <div class="pmbody"><table class="pmt"><thead><tr><th>البند</th><th>التفاصيل</th><th>التاريخ</th><th>المبلغ</th></tr></thead><tbody>
    ${L.map(([k, d, at, v]) => `<tr><td>${k}</td><td>${esc(d)}</td><td dir="ltr">${dm(at)}</td><td>${money(v)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">لا توجد بنود</td></tr>'}
    </tbody></table></div><div class="pmfoot"><span class="muted">الإجمالي</span><b>${money(total)}</b></div>`);
  o.querySelector('.modal').classList.add('pmodal');
}
/* تفاصيل العلاوات (علامة ! جنب العلاوات) */
function bonusModal(r, month) {
  const L = (r.adjustments || []).filter((a) => a.kind === 'bonus'), dm = (d) => (d ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : '—');
  const o = modal(`<div class="pmh"><h3>العلاوات</h3><button class="pmx" data-close aria-label="إغلاق">✕</button></div>
    <div class="pmname"><b>${esc(r.name)}</b><span dir="ltr">${month}</span></div>
    <div class="pmbody"><table class="pmt"><thead><tr><th>التاريخ</th><th>المبلغ</th><th>السبب</th></tr></thead><tbody>
    ${L.map((a) => `<tr><td dir="ltr">${dm(String(a.created_at || '').slice(0, 10))}</td><td>${money(a.amount)}</td><td>${esc(a.reason || '—')}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">لا توجد علاوات</td></tr>'}
    </tbody></table></div><div class="pmfoot"><span class="muted">إجمالي العلاوات</span><b>${money(r.bonuses)}</b></div>`);
  o.querySelector('.modal').classList.add('pmodal');
}