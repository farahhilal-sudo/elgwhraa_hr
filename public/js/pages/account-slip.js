'use strict';
/* pages/account-slip.js — حسابي: كشف المرتب (عرض وطباعة) ودوال التاريخ الخاصة بيه */

/* --- حسابي --- */
const gbp = (n) => `${money(n)} £`;
const shiftLabel = (a, b) => {
  const f = (hhmm, sep) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''}${sep}${h >= 12 ? 'pm' : 'am'}`; };
  return `(${f(a, ' ')}-${f(b, '.')})`;
};
const monthName = (m) => `${MONTHS_AR[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const daysBetween = (a, b) => { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) n++; return n; };

/* كشف المرتب (مفردات المرتب): نفس الـ HTML للعرض والطباعة */
function slipHtml(m) {
  const mo = m.month, last = monthRange(mo)[1];
  const L = (k, v, cls = '') => `<div class="sl ${cls}"><span>${k}</span><b>${v}</b></div>`;
  const earned = m.accrued_basic + m.accrued_allowances;
  return `<div class="slipcard"><div class="slhead"><div><div class="muted small">${esc(S.me.settings.company_name)}</div><h3>${esc(m.name)}</h3><div class="muted small">${esc([m.job_title, m.department].filter(Boolean).join(' · '))}</div></div>
      <div class="slper"><div class="muted small">فترة الصرف</div><b dir="ltr">${dmy(mo + '-01')} - ${dmy(last)}</b><div class="muted small">${m.paid ? 'مدفوع ' + dmy(String(m.paid_at).slice(0, 10)) : 'قيد الحساب (لم يُصرف بعد)'}</div></div></div>
    <div class="slsec">المستحقات</div>
    ${L(`المرتب الأساسي المستحق <small class="muted">(${m.accrued_days} يوم من ${m.wage_days || 30} · أجر اليوم ${money3(m.daily_rate)})</small>`, gbp(m.accrued_basic))}${L('البدلات المستحقة', gbp(m.accrued_allowances))}${L('إجمالي المرتب', gbp(earned), 'tot')}
    ${L('المكافآت', gbp(m.bonuses))}${L(`وقت إضافي <small class="muted">(${m.overtime_hours} س)</small>`, gbp(m.overtime_pay))}${m.compensation_pay ? L('تعويض العمل في العطلات', gbp(m.compensation_pay)) : ''}
    <div class="slsec">الاستقطاعات</div>
    ${L(`خصم التأخير <small class="muted">(${m.late_days} يوم${m.early_minutes ? ' + انصراف مبكر ' + m.early_minutes + ' د' : ''})</small>`, `(${gbp(m.late_deduction)})`, 'neg')}${L(`خصم الغياب <small class="muted">(${m.absent_days} يوم)</small>`, `(${gbp(m.absence_deduction)})`, 'neg')}
    ${L('الجزاءات', `(${gbp(m.penalties)})`, 'neg')}${L('خصومات أخرى', `(${gbp(m.manual_deductions)})`, 'neg')}${m.loan_deduction ? L('قسط القرض', `(${gbp(m.loan_deduction)})`, 'neg') : ''}${m.unpaid_deduction ? L('إجازات وأذونات بدون مرتب', `(${gbp(m.unpaid_deduction)})`, 'neg') : ''}${L('إجمالي الخصومات', gbp(m.total_deductions), 'tot')}
    <div class="slnet"><span>صافي المرتب</span><b>${gbp(m.net)}</b></div>
    <div class="muted small" style="margin-top:10px">أيام العمل ${m.work_days} · حضور ${m.present_days} · غياب ${m.absent_days} · إجازات ${m.leave_days} · تأخير ${m.late_days} يوم (${m.late_minutes} د)</div>
    ${m.adjustments && m.adjustments.length ? `<div class="slsec">البنود الإضافية</div>${m.adjustments.map((a) => { const t = ADJ[a.kind] || ADJ.deduction; return L(`${t[0]}: ${esc(a.reason || '—')}`, gbp(a.amount), t[1]); }).join('')}` : ''}</div>`;
}
/* مفردات المرتب بصيغة PDF (صفحة لكل موظف) */
function slipPdfHtml(m, i = 1, n = 1) {
  const r = (k, v, cls = '') => `<tr class="${cls}"><td class="k">${k}</td><td class="v">${v}</td></tr>`;
  const earned = (m.accrued_basic || 0) + (m.accrued_allowances || 0);
  const ded = [
    ['خصم التأخير', m.late_deduction], ['خصم الغياب', m.absence_deduction],
    ['الجزاءات', m.penalties], ['خصومات أخرى', m.manual_deductions], ['قسط القرض', m.loan_deduction], ['إجازات وأذونات بدون مرتب', m.unpaid_deduction],
  ].filter(([, v]) => Number(v) > 0).map(([k, v]) => r(k, gbp(v))).join('');
  return `
  <div class="pg${i === n ? ' last' : ''}">
    <div class="ttl">مفردات المرتب لشهر</div>
    <div class="ttl m">${monthName(m.month)}</div>
    <hr>
    <div class="sec">معلومات الموظف</div>
    <table class="info"><tr><th>الاسم</th><th>المنصب</th><th>القسم</th><th>المكتب</th></tr>
      <tr><td class="nm">${esc(m.name)}</td><td><b>${esc(m.job_title || '—')}</b></td><td><b>${esc(m.department || '—')}</b></td><td><b>${esc(m.office || '—')}</b></td></tr></table>
    <table class="rows">
      <tr><td colspan="2" class="sec">الأرباح</td></tr>
      ${r('المرتب الأساسي', gbp(m.accrued_basic))}
      ${r('البدلات', gbp(m.accrued_allowances))}
      ${r('إجمالي المرتب', gbp(earned), 'blue')}
      ${r('العِلاوات', gbp(m.bonuses))}
      ${r('ساعات العمل الإضافية', gbp(m.overtime_pay))}
      ${m.compensation_pay ? r('تعويض العمل في العطلات', gbp(m.compensation_pay)) : ''}
      <tr><td colspan="2" class="sec red">خصومات لمرة واحدة</td></tr>
      ${ded}
      ${r('إجمالي الخصومات', gbp(m.total_deductions))}
    </table>
    <div class="net"><div class="sec2">صافي المرتب</div><div class="amt">${gbp(m.net)}</div></div>
    <hr class="b">
    <div class="ft">page ${i} / ${n}</div>
  </div>`;
}
function printSlips(list, title = 'مفردات المرتب') {
  if (!list || !list.length) return;
  const w = window.open('', '_blank');
  if (!w) return toast('اسمح بالنوافذ المنبثقة عشان تتحمل النسخة PDF', true);
  const css = `
  @page{size:A4;margin:12mm 14mm}
  *{box-sizing:border-box} body{margin:0;background:#fff;color:#222;font-family:'Cairo','Poppins',Arial,sans-serif;font-size:13px}
  .pg{position:relative;height:268mm;border-top:1.5px solid #222;padding-top:70px;page-break-after:always;break-after:page;overflow:hidden} .pg.last{page-break-after:auto;break-after:auto}
  .ttl{text-align:center;color:#0aa0d8;font-weight:700;font-size:13px} .ttl.m{font-weight:400;font-size:15px;margin-top:14px}
  hr{border:0;border-top:1px solid #ddd;margin:16px 0 26px} hr.b{margin-top:22px}
  .sec{color:#0aa0d8;font-weight:700;font-size:12.5px;padding:8px 0 4px;text-align:right} .sec.red{color:#e05252}
  table{width:100%;border-collapse:collapse}
  .info th{color:#8a94a6;font-size:11px;font-weight:600;text-align:right;padding:6px 0;width:25%}
  .info td{text-align:right;padding:8px 0;font-size:12.5px;vertical-align:top} .info td.nm{font-family:Arial,sans-serif;font-size:15px;direction:ltr;text-align:right}
  .rows{margin-top:46px} .rows td{padding:5px 0;border-bottom:1px solid #eee;font-size:12.5px}
  .rows td.k{width:50%;font-weight:700;text-align:right} .rows td.v{width:50%;direction:ltr;text-align:right;font-family:Arial,sans-serif;font-size:15px}
  .rows tr.blue td{color:#0aa0d8} .rows td.sec{border-bottom:0;padding-top:12px}
  .net{text-align:center;margin-top:36px} .net .sec2{color:#0aa0d8;font-weight:700;font-size:13px}
  .net .amt{color:#0aa0d8;font-size:17px;font-family:Arial,sans-serif;direction:ltr;margin-top:14px}
  .ft{position:absolute;bottom:0;left:0;right:0;border-top:1.5px solid #222;padding-top:3px;font:11px Arial,sans-serif;direction:ltr;text-align:left}`;
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&display=swap" rel="stylesheet"><style>${css}</style></head><body>${list.map((m, i) => slipPdfHtml(m, i + 1, list.length)).join('')}</body></html>`);
  w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 700);
}
function printSlip(m) { printSlips([m], `مفردات المرتب - ${m.name} - ${m.month}`); }
function viewSlip(m, extra = '') {
  const o = modal(`<div class="slbar"><div><h3>مفردات المرتب – ${esc(m.name)}</h3><div class="muted small">${esc([m.job_title, m.department].filter(Boolean).join(' · '))} · ${monthName(m.month)} · £</div></div>
    <div class="row"><button class="btn" id="slpdf">${ico('download')} تحميل PDF</button><button class="iconbtn" data-close aria-label="إغلاق">✕</button></div></div>${slipHtml(m)}${extra}`);
  o.classList.add('wide');
  $('#slpdf', o).onclick = () => printSlip(m);
  return o;
}