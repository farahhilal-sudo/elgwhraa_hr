'use strict';
/* settings/53-absence-settings.js — الإعدادات ← الحضور ← سياسة الغياب
 * القواعد العامة للغياب (المعامل، التكرار، الموافقة) للموظفين اللي موعد عملهم مش مربوط بسياسة جزاءات.
 * الموظف المربوط بسياسة جزاءات بتحكمه قواعد الغياب اللي جوه السياسة (نفس الأسئلة بالظبط). المعادلات في src/penalty-rules.js */
async function absencePage(box) {
  let rep = [];
  try { const r = JSON.parse(SETV.absence_rep || '[]'); if (Array.isArray(r)) rep = r; } catch { /* تجاهل */ }
  const d = { absence_on: SETV.absence_on !== '0', absence_factor: Number(SETV.absence_factor || 1), rep_absent: rep, require_approval: SETV.absence_approval === '1', rank_absent: SETV.absence_rank !== '0', deduct_from: 'salary' };
  const mult = (n) => { let m = 1; for (const r of [...d.rep_absent].sort((a, b) => a.from - b.from)) if (n >= Number(r.from)) m = Number(r.mult); return m; };
  const draw = () => {
    box.innerHTML = `<div class="card sform pwabs"><h3>سياسة الغياب</h3>
      <p class="muted small" style="margin:4px 0 12px">الغياب = يوم عمل مفيهوش تسجيل حضور ولا إجازة معتمدة. الإعدادات دي بتتطبق على الموظفين اللي موعد عملهم <b>مش مربوط</b> بسياسة جزاءات. اللي مربوط بسياسة بتحكمه قواعد الغياب جوه السياسة (الإعدادات ← الحضور ← سياسات الجزاءات).</p>
      ${swTog('absence_on', d.absence_on, 'خصم الغياب', 'لو مقفول: الغياب بيتسجل في التقارير بس مفيش خصم من المرتب.')}
      ${d.absence_on ? `${absentBody(d)}${swTog('require_approval', d.require_approval, 'يتطلب الموافقة قبل الخصم من الرواتب', 'كل غياب بيستنى في «قائمة الجزاءات» لحد ما حد يقبله، وبعدها بيوصل للمرتب.')}
      <div class="pwcalc"><b>جرّب حساب</b><div class="row" style="margin:8px 0"><input type="number" id="absal" min="0" step="100" value="6000"><span class="muted small">إجمالي المرتب</span></div><div id="abres" class="small" style="line-height:1.9"></div></div>` : ''}
      <div class="actions" style="justify-content:flex-start;margin-top:12px"><button class="btn" id="absave">حفظ الإعدادات</button></div></div>`;
    const h = { redraw: draw, onChange: penOnChange, refresh: calc, onInput: () => { penLive(box, d); calc(); } };
    pwBind(box, d, h); repBind(box, d, h); calc();
    $('#absave', box).onclick = (e) => run(e.target, async () => {
      const err = chkAbsent(d); if (err) throw new Error(err);
      const b = { absence_on: d.absence_on ? '1' : '0', absence_factor: String(Number(d.absence_factor) || 0), absence_rep: JSON.stringify(d.rep_absent.map((r) => ({ from: Number(r.from), mult: Number(r.mult) }))), absence_approval: d.require_approval ? '1' : '0', absence_rank: d.rank_absent !== false ? '1' : '0' };
      await api('/settings', 'PUT', b); Object.assign(SETV, b); toast('تم حفظ سياسة الغياب');
    });
  };
  function calc() {
    const sal = $('#absal', box), out = $('#abres', box); if (!sal || !out) return;
    const go = () => { const daily = Number(sal.value) / wageDaysFor(SETV); out.innerHTML = [1, 2, 3, 4].map((n) => `<div>الغياب رقم ${n} في الشهر: <b>${money(daily * (Number(d.absence_factor) || 0) * mult(n))}</b></div>`).join(''); };
    sal.oninput = go; go();
  }
  draw();
}
