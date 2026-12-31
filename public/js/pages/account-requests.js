'use strict';
/* pages/account-requests.js — حسابي: جدول طلباتي (reqTable) ونموذج طلب جديد (requestForm) وكشف الراتب (payslip) */
function payslip(m) {
  const line = (k, v, c) => `<tr><td>${k}</td><td class="num ${c || ''}">${money(v)}</td></tr>`;
  return `<div class="grid g2" style="align-items:start"><div class="tablewrap"><table style="min-width:0">
    ${line(`الأساسي المستحق (${m.accrued_days} يوم من ${m.wage_days || 30}، أجر اليوم ${money3(m.daily_rate)})`, m.accrued_basic)}${line('البدلات المستحقة', m.accrued_allowances)}${line('المكافآت', m.bonuses, 'pos')}${line(`وقت إضافي (${m.overtime_hours} س)`, m.overtime_pay, 'pos')}${m.compensation_pay ? line(`تعويض العمل في العطلات (${m.off_days_worked} يوم)`, m.compensation_pay, 'pos') : ''}${m.comp_days ? `<tr><td>أيام إجازة بدل مكتسبة</td><td class="num">${m.comp_days} يوم</td></tr>` : ''}
    <tr><th>الإجمالي</th><th class="num">${money(m.gross)}</th></tr>
    ${line(`خصم تأخير (${m.late_days} يوم) وانصراف مبكر (${m.early_minutes} د)`, m.late_deduction, 'neg')}${line(`خصم غياب (${m.absent_days} يوم)`, m.absence_deduction, 'neg')}${line('جزاءات', m.penalties, 'neg')}${line('خصومات أخرى', m.manual_deductions, 'neg')}
    <tr><th>الصافي</th><th class="num">${money(m.net)}</th></tr></table></div>
    <div class="card"><div class="muted small">أيام العمل ${m.work_days} · حضور ${m.present_days} · غياب ${m.absent_days} · إجازات ${m.leave_days} · تأخير ${m.late_days} يوم (${m.late_minutes} د)</div>
    ${m.adjustments.length ? `<h3 style="margin:12px 0 6px">بنود إضافية</h3>${m.adjustments.map((a) => { const t = ADJ[a.kind] || ADJ.deduction; return `<div class="row small" style="justify-content:space-between"><span>${t[2]} ${t[0]}: ${esc(a.reason || '—')}</span><b class="${t[1]}">${money(a.amount)}</b></div>`; }).join('')}` : ''}</div></div>`;
}
function reqTable(rows, manage) {
  if (!rows.length) return '<div class="card empty">لا توجد طلبات</div>';
  return `<div class="tablewrap"><table><tr>${manage ? '<th>الموظف</th>' : ''}<th>النوع</th><th>من</th><th>إلى</th><th>ساعات</th><th>السبب</th><th>الحالة</th><th></th></tr>
    ${rows.map((r) => `<tr>${manage ? `<td>${esc(r.user_name)}</td>` : ''}<td>${esc(TYPES()[r.type] || r.type)}</td><td>${fmtDate(r.from_date)}</td><td>${fmtDate(r.to_date)}</td><td>${r.hours || '—'}</td>
    <td style="white-space:normal;min-width:140px">${esc(r.reason || '')}${r.decision_note ? `<div class="muted small">رد: ${esc(r.decision_note)}</div>` : ''}</td>
    <td><span class="badge ${STATUS_AR[r.status][1]}">${STATUS_AR[r.status][0]}</span></td>
    <td>${manage ? (r.status === 'pending' && has('requests.approve') ? `<button class="btn sm ok" data-dec="approved" data-id="${r.id}">قبول</button> <button class="btn sm bad" data-dec="rejected" data-id="${r.id}">رفض</button>` : '')
      : (r.status === 'pending' ? `<button class="btn sm alt" data-del="${r.id}">حذف</button>` : '')}</td></tr>`).join('')}</table></div>`;
}
function requestForm(done, preset = {}) {
  const t = preset.date || todayStr();
  const behalf = !!preset.pickEmp && has('requests.approve'); // المدير بيحدد الطلب لمين
  const o = modal(`<h3>طلب جديد</h3><form class="form" id="rf">
    ${behalf ? `<label class="f full">الموظف (الطلب نيابةً عن)<select name="user_id" required><option value="">— اختار الموظف —</option><option value="${S.me.user.id}">لنفسي (${esc(S.me.user.name)})</option></select></label>` : ''}
    <label class="f full">نوع الطلب<select name="type">${Object.entries(OWN_TYPES()).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
    <label class="f">من تاريخ<input type="date" name="from_date" value="${t}" required></label>
    <label class="f" id="tod">إلى تاريخ<input type="date" name="to_date" value="${t}" required></label>
    <label class="f full" id="hrs" hidden>عدد الساعات<input type="number" name="hours" min="0.25" max="24" step="0.25"></label>
    <label class="f full" id="amt" hidden>المبلغ<input type="number" name="amount" min="1" step="0.01"></label>
    <label class="f full" id="ptn" hidden>الزميل<select name="partner"><option value="">— اختار —</option></select></label>
    <label class="f full">السبب / ملاحظات<textarea name="reason" rows="3" maxlength="500"></textarea></label>
    <div class="actions full"><button type="button" class="btn alt" data-close>إلغاء</button><button class="btn">إرسال الطلب</button></div></form>`);
  const f = $('#rf', o);
  if (preset.type) f.type.value = preset.type;
  const sync = () => { const h = ['overtime', 'permission'].includes(f.type.value), t = f.type.value; $('#hrs', o).hidden = !h; $('#amt', o).hidden = !['expense', 'loan'].includes(t); $('#ptn', o).hidden = !['shift_swap', 'leave_swap'].includes(t); $('#tod', o).hidden = h || ['attendance_edit', 'expense', 'loan', 'shift_swap'].includes(t); };
  api('/colleagues').then((l) => { $('select[name=partner]', o).innerHTML += l.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join(''); }).catch(() => {});
  f.type.onchange = sync; sync();
  if (behalf) api('/colleagues').then((l) => { f.elements.user_id.insertAdjacentHTML('beforeend', l.map((u) => `<option value="${u.id}">${esc(u.name)}${u.job_title ? ' — ' + esc(u.job_title) : ''}</option>`).join('')); }).catch((e) => toast(e.message, true));
  f.from_date.onchange = () => { if (f.to_date.value < f.from_date.value) f.to_date.value = f.from_date.value; };
  f.onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', f), async () => {
    const pt = f.partner && f.partner.value ? { partner_id: Number(f.partner.value), partner_name: f.partner.selectedOptions[0].textContent } : {};
    await api('/requests', 'POST', { type: f.type.value, from_date: f.from_date.value, to_date: f['to_date'].value, hours: f.hours.value, reason: f.reason.value, amount: f.amount.value || 0, meta: pt, user_id: behalf ? Number(f.elements.user_id.value) : undefined });
    o.close(); toast('تم إرسال الطلب'); done();
  }); };
}
