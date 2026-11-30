'use strict';
/* pages/loans.js — القروض: بتتصرف في تاريخ الموافقة وبتتخصم من المرتب آخر يوم في الشهر */
/* محرر أقساط القرض: كل قسط بمبلغه وتاريخ خصمه من المرتب، ومجموع الأقساط لازم يساوي مبلغ القرض.
   بيستخدم في نموذج القرض (الإضافة والتعديل) وفي الموافقة على طلب قرض. ret.get() بيرجّع [{amount,due}] */
function loanInstEditor(box, { getAmount, getDate, rows }) {
  let list = (rows && rows.length ? rows : [{ amount: '', due: '' }]).map((x) => ({ amount: x.amount, due: x.due }));
  const monthEnd = (d, add) => { const [y, m] = (d || todayStr()).slice(0, 7).split('-').map(Number), x = new Date(Date.UTC(y, m - 1 + add + 1, 0)); return x.toISOString().slice(0, 10); };
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const total = () => r2(list.reduce((t, x) => t + (Number(x.amount) || 0), 0));
  const upd = () => { const t = total(), a = r2(getAmount()), ok = Math.abs(t - a) <= 0.01; const el = box.querySelector('[data-tot]'); el.innerHTML = `<span>إجمالي الأقساط: <b>EGP ${t}</b></span><span>مبلغ القرض: <b>EGP ${a}</b></span>`; el.classList.toggle('bad', !ok); };
  const draw = () => {
    box.innerHTML = `<div class="lih"><b>أقساط</b><button type="button" class="btn sm" data-add>＋ قسط جديد</button></div>
      <div class="lieq"><input type="number" min="1" max="60" step="1" value="${list.length}" data-n title="عدد الأقساط"><button type="button" class="btn alt sm" data-eq>توزيع شهري متساوي</button><span class="muted small">أول قسط آخر الشهر الحالي ثم كل شهر</span></div>
      ${list.map((x, i) => `<div class="lirow"><input type="number" min="0.01" step="any" data-i="${i}" data-k="amount" value="${esc(x.amount)}" placeholder="مبلغ القسط"><input type="date" data-i="${i}" data-k="due" value="${esc(x.due)}" title="تاريخ الخصم من المرتب"><button type="button" class="sqb bad" data-rm="${i}" title="حذف القسط" ${list.length < 2 ? 'disabled' : ''}>−</button></div>`).join('')}
      <div class="litot" data-tot></div>`;
    box.querySelectorAll('[data-i]').forEach((el) => (el.oninput = () => { list[el.dataset.i][el.dataset.k] = el.value; upd(); }));
    box.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { list.splice(Number(b.dataset.rm), 1); draw(); }));
    box.querySelector('[data-add]').onclick = () => { const last = list[list.length - 1]; list.push({ amount: '', due: last && last.due ? monthEnd(last.due, 1) : monthEnd(getDate(), 0) }); draw(); };
    box.querySelector('[data-eq]').onclick = () => {
      const n = Math.max(1, Math.min(60, parseInt(box.querySelector('[data-n]').value, 10) || 1)), a = r2(getAmount()); if (!(a > 0)) return toast('اكتب مبلغ القرض الأول');
      const each = r2(a / n); list = Array.from({ length: n }, (_, i) => ({ amount: i === n - 1 ? r2(a - each * (n - 1)) : each, due: monthEnd(getDate(), i) })); draw();
    };
    upd();
  };
  draw();
  return { get: () => list.map((x) => ({ amount: Number(x.amount), due: x.due })), refresh: upd, total };
}

// الموافقة على طلب قرض: المدير بيحدد عدد الأقساط وتواريخ التسديد (بتتخصم من المرتب في تاريخ كل قسط) قبل القبول. بيرجّع promise بنتيجة /decide
function loanApproveModal(r, note) {
  return new Promise((resolve, reject) => {
    let meta = {}; try { meta = JSON.parse(r.meta || '{}'); } catch { /* تجاهل */ }
    const amount = Number(r.amount) || 0, want = Math.max(1, Math.min(60, parseInt(meta.installments, 10) || 1)), today = todayStr();
    const end = (add) => { const [y, m] = today.slice(0, 7).split('-').map(Number); return new Date(Date.UTC(y, m + add, 0)).toISOString().slice(0, 10); };
    const each = Math.round((amount / want) * 100) / 100, rows = Array.from({ length: want }, (_, i) => ({ amount: i === want - 1 ? Math.round((amount - each * (want - 1)) * 100) / 100 : each, due: end(i + 1) }));
    let done = false;
    const o = modal(`<h3>الموافقة على قرض — ${esc(r.user_name || '')}</h3>
      <p class="muted small" style="margin:0 0 10px">مبلغ القرض المطلوب <b>${money(amount)}</b>${r.reason ? ' · ' + esc(r.reason) : ''}. حدد الأقساط وتاريخ سداد كل قسط (بتتخصم من المرتب في تاريخه).</p>
      <form class="form" id="lap"><label class="f full">الاسم<input name="name" value="سلفة" maxlength="80"></label>
        <label class="f full chk"><input type="checkbox" name="inc" checked> تضمين في كشوف المرتبات</label><div class="f full" id="lapi"></div>
        <div class="actions full"><button type="button" class="btn alt" data-close>إلغاء</button><button class="btn">موافقة</button></div></form>`);
    const f = $('#lap', o), ed = loanInstEditor($('#lapi', o), { getAmount: () => amount, getDate: () => today, rows });
    o.addEventListener('click', (e) => { if (e.target.closest('[data-close]') && !done) reject(new Error('تم إلغاء الموافقة')); });
    f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => {
      const res = await api(`/requests/${r.id}/decide`, 'POST', { decision: 'approved', note, loan: { name: f.name.value, include_payroll: f.inc.checked, schedule: ed.get() } });
      done = true; o.close(); resolve(res);
    }); };
  });
}

PAGES.loans = async (view) => {
  const F = (S.loanf = S.loanf || { user: '', q: '', st: 'active', from: '', to: '' });
  const STL = { active: ['جارية', 'lw'], done: ['منتهية', 'ld'], cancelled: ['ملغاة', 'lc'] };
  const dmy = (d) => (d ? `${d.slice(0, 4)} - ${d.slice(5, 7)} - ${d.slice(8, 10)}` : '—');
  view.innerHTML = `${financeTabs('loans')}<div class="lnbar">
      <div class="lnrow"><label class="dfi"><select id="lu"><option value="">اختار الموظف</option></select></label>
        <label class="dfi grow"><input id="lq" placeholder="كود / الموظف / الهاتف" value="${esc(F.q)}"></label>
        <label class="dfi"><select id="ls"><option value="">كل الحالات</option>${Object.entries(STL).map(([k, v]) => `<option value="${k}" ${F.st === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label></div>
      <div class="lnrow"><label class="dfi dfd"><input type="date" id="lf" value="${F.from}" title="ممنوح من"></label><label class="dfi dfd"><input type="date" id="lt" value="${F.to}" title="ممنوح على"></label>
        <button class="btn alt" id="lr">إعادة تعيين المرشحات</button><span class="grow"></span>
        ${exportCsvBtn('lex')}${has('payroll.manage') ? '<button class="btn" id="ladd">+ قرض جديد</button>' : ''}</div></div>
    <div id="lt-body"></div>`;
  bindTabs(view, (t) => go(t));
  let data;
  const load = async () => {
    const qs = new URLSearchParams({ user_id: F.user, q: F.q, status: F.st, from: F.from, to: F.to });
    data = await api('/loans?' + qs);
    const u = $('#lu', view); if (u.options.length < 2) u.innerHTML += data.employees.map((e) => `<option value="${e.id}" ${String(F.user) === String(e.id) ? 'selected' : ''}>${esc(e.name)}</option>`).join('');
    $('#lt-body', view).innerHTML = `<div class="tablewrap"><table class="lnt"><thead><tr><th>الموظف</th><th>الاسم</th><th>المبلغ الإجمالي</th><th>متبقي</th><th>أقساط</th><th>أُنشئ بواسطة</th><th>ملحوظة</th><th>ممنوح في</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${data.rows.map((l) => `<tr><td class="lnu">${esc(l.user_name)}</td><td>${esc(l.name)}</td><td>${money(l.amount)} جنيه مصري</td><td>${money(l.remaining)} جنيه مصري</td><td>${l.installments}</td><td>${esc(l.created_by_name || '—')}</td><td>${esc(l.note || '')}</td><td dir="ltr">${dmy(l.disbursed_on)}</td><td><span class="${STL[l.state][1]}">${STL[l.state][0]}</span></td>
        <td class="lnact"><button class="sqb" data-lv="${l.id}" title="عرض الأقساط">${ico('eye')}</button>${has('payroll.manage') ? `<button class="sqb" data-le="${l.id}" title="تعديل">${ico('edit')}</button><button class="sqb bad" data-ld="${l.id}" title="حذف">${ico('trash')}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">لا توجد قروض</td></tr>'}</tbody></table></div>
      <p class="lnfoot muted small">عرض ${data.rows.length ? 1 : 0} إلى ${data.rows.length} من ${data.rows.length} إدخالات</p>`;
    view.querySelectorAll('[data-lv]').forEach((b) => (b.onclick = () => showLoan(data.rows.find((l) => String(l.id) === b.dataset.lv))));
    view.querySelectorAll('[data-le]').forEach((b) => (b.onclick = () => editLoan(data.rows.find((l) => String(l.id) === b.dataset.le))));
    view.querySelectorAll('[data-ld]').forEach((b) => (b.onclick = () => { const l = data.rows.find((x) => String(x.id) === b.dataset.ld); if (confirm(l.paid > 0 ? 'اتحصّل جزء من القرض ده، هيتم إلغاؤه بدل حذفه. متأكدة؟' : 'حذف القرض ده؟')) run(b, async () => { await api('/loans/' + l.id, 'DELETE'); toast('تم'); load(); }); }));
  };
  const showLoan = (l) => {
    const o = modal(`<h3>${esc(l.name)} — ${esc(l.user_name)}</h3><p class="muted small" style="margin:0 0 10px">المبلغ ${money(l.amount)} · اتصرف في ${l.disbursed_on} · متبقي ${money(l.remaining)}</p>
      <div class="tablewrap"><table class="ptinfo"><tr><th>القسط</th><th>تاريخ الاستحقاق</th><th>المبلغ</th><th>الحالة</th></tr>${l.schedule.map((x) => `<tr><td>${x.n}</td><td dir="ltr">${x.due}</td><td>${money(x.amount)}</td><td>${l.state === 'cancelled' ? 'ملغي' : x.collected ? 'اتحصّل' : 'قادم'}</td></tr>`).join('')}</table></div>
      <div class="actions" style="margin-top:12px"><button class="btn alt" data-close>إغلاق</button></div>`);
    o.querySelector('.modal').style.maxWidth = '560px';
  };
  const form = (l) => {
    const locked = l && l.paid > 0;
    return `<form class="form" id="lf2">
      <label class="f full">الاسم<input name="name" value="${esc(l ? l.name : 'سلفة')}" maxlength="80"></label>
      ${l ? `<label class="f full">الموظف<input value="${esc(l.user_name)}" disabled></label>` : `<label class="f full">الموظف<select name="user_id" required><option value="">اختار الموظف</option>${data.employees.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>`}
      <label class="f">مبلغ القرض<input type="number" name="amount" min="1" step="any" required value="${l ? l.amount : ''}" ${locked ? 'disabled' : ''}></label>
      <label class="f">العملة<input value="جنيه مصري" disabled></label>
      <label class="f full">ممنوح في<input type="date" name="date" value="${l ? l.disbursed_on : todayStr()}" ${l ? 'disabled' : ''}></label>
      <label class="f full chk"><input type="checkbox" name="inc" ${!l || l.include_payroll !== 0 ? 'checked' : ''}> تضمين في كشوف المرتبات (الأقساط بتتخصم من المرتب في تاريخ كل قسط)</label>
      <div class="f full" id="linst"></div>
      <label class="f full">ملحوظة<input name="note" maxlength="300" value="${esc(l ? l.note || '' : '')}"></label>
      <div class="actions full"><button type="button" class="btn alt" data-close>إلغاء</button><button class="btn">${l ? 'حفظ' : 'إضافة'}</button></div></form>`;
  };
  // يربط محرر الأقساط بالنموذج. لو القرض اتحصّل منه جزء، الأقساط مقفولة (بتتعرض للقراءة بس)
  const mountForm = (o, l) => {
    const f = $('#lf2', o), locked = l && l.paid > 0;
    if (locked) { $('#linst', o).innerHTML = `<div class="lih"><b>أقساط</b></div>${l.schedule.map((x) => `<div class="lirow ro"><span>${money(x.amount)}</span><span dir="ltr">${x.due}</span><span class="muted small">${x.collected ? 'اتحصّل' : 'قادم'}</span></div>`).join('')}<p class="muted small">اتحصّل جزء من القرض، فالأقساط مقفولة.</p>`; return { f, ed: null }; }
    const ed = loanInstEditor($('#linst', o), { getAmount: () => Number(f.amount.value) || 0, getDate: () => f.date.value, rows: l ? l.schedule.map((x) => ({ amount: x.amount, due: x.due })) : null });
    f.amount.addEventListener('input', ed.refresh);
    return { f, ed };
  };
  const editLoan = (l) => {
    const o = modal(`<h3>تعديل القرض</h3>${form(l)}`), { f, ed } = mountForm(o, l);
    f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => {
      const b = { name: f.name.value, note: f.note.value, include_payroll: f.inc.checked };
      if (ed) { b.amount = f.amount.value; b.schedule = ed.get(); }
      await api('/loans/' + l.id, 'PUT', b); o.close(); toast('تم الحفظ'); load();
    }); };
  };
  if ($('#ladd', view)) $('#ladd', view).onclick = () => {
    const o = modal(`<h3>قرض جديد</h3>${form(null)}`), { f, ed } = mountForm(o, null);
    f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => { await api('/loans', 'POST', { user_id: f.user_id.value, name: f.name.value, amount: f.amount.value, date: f.date.value, note: f.note.value, include_payroll: f.inc.checked, schedule: ed.get() }); o.close(); toast('تم إضافة القرض'); load(); }); };
  };
  $('#lu', view).onchange = (e) => { F.user = e.target.value; load(); };
  $('#ls', view).onchange = (e) => { F.st = e.target.value; load(); };
  $('#lf', view).onchange = (e) => { F.from = e.target.value; load(); };
  $('#lt', view).onchange = (e) => { F.to = e.target.value; load(); };
  let tm; $('#lq', view).oninput = (e) => { F.q = e.target.value; clearTimeout(tm); tm = setTimeout(load, 300); };
  $('#lr', view).onclick = () => { S.loanf = null; PAGES.loans(view); };
  $('#lex', view).onclick = () => csv('loans.csv', [['الموظف', 'الاسم', 'المبلغ', 'متبقي', 'أقساط', 'ممنوح في', 'الحالة'], ...data.rows.map((l) => [l.user_name, l.name, l.amount, l.remaining, l.installments, l.disbursed_on, STL[l.state][0]])]);
  load();
};
