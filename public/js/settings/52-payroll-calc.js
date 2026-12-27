'use strict';
/* settings/52-payroll-calc.js — الإعدادات ← المالية ← احتساب المرتب
 * بيحدد قيمة «اليوم» في نوعين من الحسابات (نفس المعادلات في src/pay-rates.js على السيرفر):
 *  - أجر اليوم في المرتب = إجمالي المرتب ÷ عدد أيام الشهر (للاستحقاق، الغياب، التأخير والانصراف المبكر، الإضافي)
 *  - قيمة اليوم في المكافآت والجزاءات والخصومات بالأيام = المرتب ÷ 26 (قابل للتغيير)
 */
async function payrollCalcPage(box) {
  const mode0 = SETV.wage_days_mode === 'fixed' ? 'fixed' : 'month';
  box.innerHTML = `<div class="card sform"><h3>احتساب المرتب</h3>
    <p class="muted small" style="margin:4px 0 12px">حدد هنا القيمة اللي بيتقسم عليها المرتب لحساب «يوم» في كل نوع من الحسابات. التغيير بيتطبق على المرتبات اللي لسه ما اتصرفتش ولا اتقفلت، أما الكشوف المصروفة أو المقفولة فبتفضل بأرقامها.</p>
    <form class="form" id="pcf">
      <h4 class="full sec">أجر اليوم في المرتب</h4>
      <label class="f full">بيتحسب أجر اليوم بقسمة إجمالي المرتب (الأساسي + البدلات) على<select name="wage_days_mode"><option value="month" ${mode0 === 'month' ? 'selected' : ''}>عدد أيام الشهر الفعلي (28 / 29 / 30 / 31)</option><option value="fixed" ${mode0 === 'fixed' ? 'selected' : ''}>رقم ثابت لكل الشهور</option></select>
        <span class="muted small" style="font-weight:400">بيتطبق على: استحقاق المرتب، خصم الغياب، خصم التأخير والانصراف المبكر (بالدقيقة أو جزء من اليوم)، والتعويض عن العمل في العطلات.</span></label>
      <label class="f" id="pcfixw" ${mode0 === 'fixed' ? '' : 'hidden'}>عدد الأيام الثابت<input type="number" name="wage_days_fixed" min="1" max="31" step="1" value="${esc(SETV.wage_days_fixed || 30)}"></label>
      <label class="f full">جزاءات التأخير والانصراف المبكر والغياب بتتحسب على<select name="penalty_basis"><option value="basic" ${SETV.penalty_basis !== 'total' ? 'selected' : ''}>الأساسي بس (مثلاً أساسي 3000 + بدل 1000 ← أجر اليوم 100)</option><option value="total" ${SETV.penalty_basis === 'total' ? 'selected' : ''}>الأساسي + البدلات (أجر اليوم 133.33)</option></select>
        <span class="muted small" style="font-weight:400">استحقاق المرتب نفسه بيفضل على الأساسي + البدلات، والاختيار ده بيأثر على قيمة الجزاءات بس.</span></label>
        <label class="f">مقسوم أجر اليوم للجزاءات (على الأساسي) — ثابت 30 زي مواريد<input name="penalty_days_divisor" type="number" min="1" max="31" value="${SETV.penalty_days_divisor || 30}"></label>
      <label class="f">بداية ترحيل/تحويل أرصدة الإجازات (سنة)<input name="leave_start_year" type="number" min="0" max="2100" step="1" value="${esc(SETV.leave_start_year || 0)}">
        <span class="muted small" style="font-weight:400">أرصدة السنين قبل السنة دي مش بتترحّل ولا بتتحول لمكافأة تلقائي (عشان بيانات الإجازات القديمة ممكن تكون ناقصة). مثلاً 2027: أول إقفال في أول 2028.</span></label>
      <label class="f">الحد الأقصى لأساس الجزاءات (جنيه شهرياً) — 3000 زي مواريد<input name="penalty_base_cap" type="number" min="0" step="100" value="${esc(SETV.penalty_base_cap || 0)}">
        <span class="muted small" style="font-weight:400">لو الأساسي أكبر من الرقم ده الجزاء بيتحسب عليه هو (مثلاً أساسي 4000 والحد 3000 ← أجر اليوم 100). اتركه 0 لو عايز الجزاء على الأساسي كله.</span></label>
      <h4 class="full sec">المكافآت والجزاءات والخصومات</h4>
      <label class="f">قيمة اليوم = المرتب ÷<input type="number" name="adjust_days_divisor" min="1" max="31" step="1" value="${esc(SETV.adjust_days_divisor || 26)}">
        <span class="muted small" style="font-weight:400">بيتطبق لما تكتب مكافأة/جزاء/خصم «بالأيام» (صفحة المكافآت والجزاءات، الطلبات، التطبيق) وعلى جزاء تأخير المهام.</span></label>
      <div class="pwcalc full" style="margin-top:6px"><b>جرّب حساب</b>
        <div class="row" style="margin:8px 0"><input type="number" id="pcsal" min="0" step="100" value="6000" style="width:150px"><span class="muted small">إجمالي المرتب</span><input type="number" id="pcsh" min="1" max="24" step="0.5" value="8" style="width:90px"><span class="muted small">ساعات الوردية</span></div>
        <div id="pcres" class="small" style="line-height:1.9"></div></div>
      <div class="actions full" style="justify-content:flex-start"><button class="btn">حفظ الإعدادات</button></div></form></div>`;
  const f = $('#pcf', box);
  const cur = () => ({ mode: f.wage_days_mode.value, fixed: Number(f.wage_days_fixed.value) || 30, div: Number(f.adjust_days_divisor.value) || 26 });
  const calc = () => {
    const c = cur(), sal = Number($('#pcsal', box).value) || 0, sh = Number($('#pcsh', box).value) || 8;
    $('#pcfixw', box).hidden = c.mode !== 'fixed';
    const row = (days, label) => { const d = sal / days; return `<div>أجر اليوم ${label}: <b>${money(d)}</b> · أجر الساعة ${money(d / sh)} · دقيقة التأخير ${money(d / sh / 60)}</div>`; };
    $('#pcres', box).innerHTML = (c.mode === 'fixed' ? row(c.fixed, `(المرتب ÷ ${c.fixed})`) : [28, 30, 31].map((n) => row(n, `في شهر ${n} يوم`)).join(''))
      + `<div style="margin-top:6px">قيمة يوم جزاء أو مكافأة (المرتب ÷ ${c.div}): <b>${money(sal / c.div)}</b></div>`;
  };
  f.addEventListener('input', calc); f.addEventListener('change', calc); calc();
  f.onsubmit = (e) => { e.preventDefault(); run($('.btn', f), async () => {
    const c = cur();
    if (!(c.fixed >= 1 && c.fixed <= 31)) throw new Error('عدد الأيام الثابت بين 1 و 31');
    if (!(c.div >= 1 && c.div <= 31)) throw new Error('المقسوم عليه للمكافآت والجزاءات بين 1 و 31');
    const b = { penalty_basis: f.penalty_basis.value, penalty_days_divisor: String(f.penalty_days_divisor.value || 30), penalty_base_cap: String(Math.max(0, Number(f.penalty_base_cap.value) || 0)), leave_start_year: String(Math.max(0, parseInt(f.leave_start_year.value, 10) || 0)), wage_days_mode: c.mode, wage_days_fixed: String(c.fixed), adjust_days_divisor: String(c.div) };
    await api('/settings', 'PUT', b);
    Object.assign(SETV, b);
    toast('تم حفظ إعدادات احتساب المرتب');
  }); };
}