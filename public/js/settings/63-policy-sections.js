'use strict';
/* settings/63-policy-sections.js — أقسام سياسة الجزاءات والوقت الإضافي (نفس الأقسام والمنطق في الموجّه والمتقدم)
 * القواعد بتتحسب في السيرفر (src/penalty-rules.js)، والمعاينة هنا بنفس المعادلات (polTierCharge في 60-policy-core.js). */

const TIER_UNITS = { minutes: 'دقيقة راتب (معامل)', hours: 'ساعة راتب', day_fraction: 'يوم', fixed: 'جنيه' };
const TIER_STEP = { minutes: [0.25, 0.25, 10], hours: [0.25, 0.25, 10], day_fraction: [0.25, 0.25, 10], fixed: [5, 1, 1000000] };
const TIER_DEF = { minutes: 1, hours: 1, day_fraction: 0.5, fixed: 50 };
const isOpenT = (v) => v === null || v === undefined || v === '';
const fN = (n) => String(Math.round(Number(n) * 100) / 100);
const dayW = (v) => (Number(v) === 1 ? 'يوم' : Number(v) === 0.5 ? 'نصف يوم' : Number(v) === 0.25 ? 'ربع يوم' : Number(v) === 2 ? 'يومين' : `${fN(v)} يوم`);
const hourW = (v) => (Number(v) === 1 ? 'ساعة' : Number(v) === 2 ? 'ساعتين' : `${fN(v)} ساعة`);
const dedText = (t) => (t.kind === 'minutes' ? `راتب ${fN(t.value)} دقيقة` : t.kind === 'hours' ? `راتب ${hourW(t.value)}` : t.kind === 'day_fraction' ? `راتب ${dayW(t.value)}` : `${fN(t.value)} جنيه`);

/* إعدادات النوعين: التأخير والانصراف المبكر نفس الأسئلة بنصوص مختلفة */
const KL = { k: 'late', on: 'late_on', grace: 'grace', method: 'late_method', tiers: 'tiers', over: 'late_over', rep: 'rep_late', rank: 'rank_late', gz: 'late_gz', repyn: 'late_rep', noun: 'التأخير', pp: 'متأخر', min: 'دقيقة تأخير',
  t: { qMethod: 'عندما يتأخر الموظف، كيف يُحسب الجزاء؟', dMethod: 'لست متأكدًا أيهما يناسبك؟ إذا كانت قاعدتك تشبه مثل «أي شخص يتأخر بين ٠ و١٥ دقيقة يُخصم منه راتب ساعة» – فهذه مبالغ محددة. أما إذا كان شخصان متأخران ١٠ و١١ دقيقة سيُخصم منهما مبلغان مختلفان قليلًا – فهذا بالدقيقة.',
    fixedD: 'جزاءات ثابتة حسب مقدار التأخير: نخصم راتب ساعة لأي شخص يتأخر بين 0 و15 دقيقة تأخير، وبين 15 و30 دقيقة تأخير ربع يوم', minD: 'كل دقيقة تأخير تُخصم كوقت عمل: التأخر 20 دقيقة يخصم راتب 20 دقيقة – أو ضعف ذلك إذا ضبط مُعامل',
    qFirst: 'هل يُطبق خصم حتى لو تأخر الموظف دقيقة واحدة فقط؟', yes: 'نعم – التأخير تأخير من الدقيقة الأولى', no: 'لا – نتجاوز عن القليل', skip: 'لا يحدث شيء حتى', qCost: 'لنحدد الآن تكلفة التأخير. نطاقًا تلو الآخر:', range: 'دقائق التأخير', add: 'وماذا لو تأخر أكثر من ذلك؟',
    qOver: 'وماذا لو تأخر أكثر من آخر نطاق؟', overAbs: 'يُحتسب غيابًا عن اليوم', overAbsD: 'يُطبق جزاء الغياب بدلًا من جزاء النطاق', overLast: 'استمرار تطبيق جزاء آخر نطاق', overLastD: 'حتى نهاية اليوم – التأخير لا يتحول أبدًا إلى غياب', qRep: 'هل يزيد الجزاء عند تكرار التأخير؟', word: 'التأخير' } };
const KE = { k: 'early', on: 'early_on', grace: 'early_grace', method: 'early_method', tiers: 'early_tiers', over: 'early_over', rep: 'rep_early', rank: 'rank_early', gz: 'early_gz', repyn: 'early_rep', noun: 'الانصراف المبكر', pp: 'مبكّرًا', min: 'دقيقة مبكرًا',
  t: { qMethod: 'عندما ينصرف الموظف قبل نهاية اليوم، كيف يُحسب الجزاء؟', dMethod: '',
    fixedD: 'جزاءات ثابتة حسب مقدار الانصراف المبكر: الانصراف قبل الموعد بما يصل إلى 30 دقيقة يخصم راتب ساعة؛ وبين 30 و60 دقيقة، نصف يوم', minD: 'كل دقيقة انصراف مبكر تُخصم كوقت عمل: الانصراف قبل 15 دقيقة يخصم راتب 15 دقيقة – أو الضعف مع المُعامل',
    qFirst: 'هل يُطبق خصم حتى لو انصرف الموظف قبل الموعد بدقيقة واحدة فقط؟', yes: 'نعم – من الدقيقة الأولى', no: 'لا – نتجاوز عن القليل', skip: 'لا يحدث شيء حتى', qCost: 'لنحدد الآن تكلفة الانصراف المبكر. نطاقًا تلو الآخر:', range: 'دقائق الانصراف المبكر', add: 'وماذا لو انصرف قبل ذلك أيضًا؟',
    qOver: 'وماذا لو انصرف قبل آخر نطاق؟', overAbs: 'يُحتسب غيابًا عن اليوم', overAbsD: 'يُطبق جزاء الغياب بدلًا من جزاء النطاق', overLast: 'استمرار تطبيق جزاء آخر نطاق', overLastD: 'مهما كان الانصراف مبكرًا – الانصراف المبكر لا يتحول أبدًا إلى غياب', qRep: 'هل يزيد الجزاء عند تكرار الانصراف المبكر؟', word: 'الانصراف المبكر' } };
const KA = { k: 'absent', rep: 'rep_absent', rank: 'rank_absent', repyn: 'absent_rep', t: { qRep: 'هل يزيد الجزاء عند التكرار؟' } };
const REP_KEYS = { late_rep: 'rep_late', early_rep: 'rep_early', absent_rep: 'rep_absent' };

/* --- جمل وصفية --- */
const tierRangeText = (K, t) => (isOpenT(t.to) ? `من ${t.from} دقيقة ${K.pp === 'متأخر' ? 'تأخير' : 'انصراف مبكر'} فأكثر` : `من ${t.from} إلى ${t.to} دقيقة ${K.pp === 'متأخر' ? 'تأخير' : 'انصراف مبكر'}`);
function tierSentence(d, K) {
  const ts = d[K.tiers] || [], last = ts[ts.length - 1];
  const parts = ts.map((t) => `${tierRangeText(K, t)} ${t.kind === 'minutes' ? `كل دقيقة تُخصم ${dedText(t)}` : dedText(t)}.`);
  if (last && !isOpenT(last.to)) parts.push(d[K.over] === 'absent' ? `بعد النطاق الأخير، يُحتسب غيابًا عن اليوم.` : `بعد النطاق الأخير، يستمر جزاء آخر نطاق.`);
  return parts.join(' ');
}

/* --- أسئلة مشتركة --- */
const penDeductQ = () => pwQ('ومن أين تُخصم هذه الخصومات؟', pwRadio('deduct_from', 'salary', [['salary', 'من المرتب', 'يُخصم المبلغ من مرتب ذلك الشهر'], ['leave', 'من أيام إجازته أولًا، ثم من المرتب', 'الخصم من رصيد الإجازات غير متاح حتى الآن، فالخصم من المرتب فقط', true]], 'col'), { help: 'deduct' });
function repEditor(d, K) {
  const rules = d[K.rep] || [];
  return `<div class="rps">${rules.map((r, i) => `<div class="rr"><em>من المرة رقم</em>${pwNum(`min="2" max="99" data-rl="${K.rep}" data-ri="${i}" data-rk="from"`, r.from)}<em>فأكثر · الجزاء ×</em>${pwStep(`data-rl="${K.rep}" data-ri="${i}" data-rk="mult"`, r.mult, 0.25, 0.25, 10)}<button type="button" class="tdel" data-rdel="${i}" data-rl="${K.rep}" aria-label="حذف">×</button></div>`).join('')}
    <button type="button" class="tadd" data-radd="${K.rep}">${ico('plus')}<span>إضافة مستوى تكرار</span></button></div>`;
}
const penRepQ = (d, K, title) => pwQ(title || K.t.qRep, pwRadio(K.repyn, (d[K.rep] || []).length ? '1' : '0', [['0', 'لا – الجزاء نفسه في كل مرة'], ['1', 'نعم – يزيد الجزاء مع التكرار']], 'col') + ((d[K.rep] || []).length ? repEditor(d, K) : ''), { help: 'repeat', desc: (d[K.rep] || []).length ? 'العدّاد بيبدأ من جديد كل شهر. الجزاء بيتضاعف من المرة اللي تحددها.' : '' });
const penRankTg = (d, K) => swTog(K.rank, d[K.rank] !== false, 'احتساب العقوبات المطبقة فقط عند حساب المخالفات', 'العقوبة المحددة كغير مطبقة تبقى خارج سلّم التصعيد، فتحتفظ المرة التالية بترتيبها. هذا هو الافتراضي فقط للعقوبات الجديدة التي تنشئها هذه السياسة في هذا القسم – كل عقوبة تحتفظ بعلامتها الخاصة ويمكن تعديلها من قائمة الجزاءات.');

/* --- التأخير / الانصراف المبكر: نفس القسم بنصوص مختلفة --- */
function tierRow(d, K, t, i) {
  const [stp, mn, mx] = TIER_STEP[t.kind] || TIER_STEP.minutes, ts = d[K.tiers];
  const kinds = [...new Set([...(d[K.method] === 'periods' ? ['hours', 'day_fraction', 'fixed'] : ['minutes', 'hours', 'day_fraction', 'fixed']), t.kind])];
  const at = `data-ti="${i}" data-tl="${K.tiers}"`;
  return `<div class="tr" data-help="tier"><div class="trh"><span class="trd"></span><b>${K.t.range}</b>${ts.length > 1 ? `<button type="button" class="tdel" data-tdel="${i}" data-tl="${K.tiers}" aria-label="حذف الشريحة">×</button>` : ''}</div>
    <div class="trb"><div class="trr">${pwNum(`min="1" ${at} data-tk="from"`, t.from, 'د')}<i>←</i>${pwNum(`min="1" ${at} data-tk="to" placeholder="وما فوق"`, t.to ?? '', 'د')}<em>${K.pp}</em></div>
      <div class="trr"><em>خصم</em>${pwStep(`${at} data-tk="value"`, t.value, stp, mn, mx)}<select ${at} data-tk="kind">${kinds.map((k) => `<option value="${k}" ${t.kind === k ? 'selected' : ''}>${TIER_UNITS[k]}</option>`).join('')}</select></div></div></div>`;
}
function kindSection(d, st, K) {
  const T = K.t, ts = d[K.tiers] || [], last = ts[ts.length - 1], bounded = !!(last && !isOpenT(last.to)), first = Number(d[K.grace]) === 0;
  return `<div data-tiersec="${K.k}" data-lo="${bounded ? 1 : 0}">
    ${pwQ(T.qMethod, pwRadio(K.method, d[K.method], [['periods', 'مبالغ محددة', T.fixedD], ['minutes', 'بالدقيقة', T.minD]], 'col'), { desc: T.dMethod, help: 'method' })}
    ${pwQ(T.qFirst, pwRadio(K.gz, first ? 1 : 0, [[1, T.yes], [0, T.no]], 'two') + (first ? '' : `<div class="qrow"><span>${T.skip}</span>${pwNum(`min="1" max="240" data-k="${K.grace}"`, d[K.grace], 'د')}</div>`), { help: 'grace' })}
    ${pwQ(T.qCost, `${ts.map((t, i) => tierRow(d, K, t, i)).join('')}<button type="button" class="tadd" data-tadd="${K.tiers}">${ico('plus')}<span>${T.add}</span></button>
      ${bounded ? `<p class="qd tafter" id="tafter-${K.k}">بعد هذه النقطة، ${d[K.over] === 'absent' ? 'يُحتسب غيابًا عن اليوم' : 'يستمر جزاء آخر نطاق'} – بعد ${last.to} دقيقة من موعد البدء.</p>` : ''}
      <div class="qn" id="tsum-${K.k}">${esc(tierSentence(d, K))}</div>`, { help: 'tier' })}
    ${bounded ? pwQ(T.qOver, pwRadio(K.over, d[K.over] === 'absent' ? 'absent' : 'last', [['absent', T.overAbs, T.overAbsD], ['last', T.overLast, T.overLastD]], 'col'), { help: 'over' }) : ''}
    ${penDeductQ()}${penRepQ(d, K)}${penRankTg(d, K)}</div>`;
}
const lateTry = () => `<div class="pwcalc" data-help="calc"><b>جرّب حساب خصم</b><div class="row"><input type="number" id="pcs" placeholder="المرتب الشهري" value="6000"><input type="number" id="pch" placeholder="ساعات الوردية" value="8"><input type="number" id="pcm" placeholder="دقائق التأخير" value="45"><b id="pcr"></b></div></div>`;

/* --- ربط الشرائح والتكرار --- */
function tierBind(root, d, h) {
  root.querySelectorAll('[data-tiersec]').forEach((box) => {
    const K = box.dataset.tiersec === 'late' ? KL : KE;
    const upd = () => { const e = box.querySelector(`#tsum-${K.k}`); if (e) e.textContent = tierSentence(d, K); const a = box.querySelector(`#tafter-${K.k}`); if (a) { const ts = d[K.tiers], l = ts[ts.length - 1]; if (l && !isOpenT(l.to)) a.textContent = `بعد هذه النقطة، ${d[K.over] === 'absent' ? 'يُحتسب غيابًا عن اليوم' : 'يستمر جزاء آخر نطاق'} – بعد ${l.to} دقيقة من موعد البدء.`; } if (h.refresh) h.refresh(); };
    box.querySelectorAll('input[data-ti]').forEach((el) => {
      const t = () => d[el.dataset.tl][Number(el.dataset.ti)], k = el.dataset.tk;
      el.addEventListener('input', () => { t()[k] = el.value === '' ? (k === 'to' ? null : '') : Number(el.value); upd(); });
      el.addEventListener('change', () => { // لو آخر شريحة اتفتحت/اتقفلت لازم يظهر/يختفي سؤال «أكتر من آخر نطاق»
        const ts = d[K.tiers], l = ts[ts.length - 1], nowB = !!(l && !isOpenT(l.to));
        if (nowB !== (box.dataset.lo === '1')) setTimeout(h.redraw, 0); // مؤجّل: الـchange بييجي أثناء الـblur ومينفعش نمسح العنصر فيه
      });
    });
    box.querySelectorAll('select[data-ti]').forEach((sel) => (sel.onchange = () => { const t = d[sel.dataset.tl][Number(sel.dataset.ti)]; t.kind = sel.value; t.value = TIER_DEF[t.kind]; h.redraw(); }));
    box.querySelectorAll('[data-tdel]').forEach((b) => (b.onclick = () => { d[b.dataset.tl].splice(Number(b.dataset.tdel), 1); h.redraw(); }));
    const add = box.querySelector('[data-tadd]');
    if (add) add.onclick = () => {
      const list = d[K.tiers], l = list[list.length - 1];
      let from = (Number(d[K.grace]) || 0) + 1;
      if (l) { if (isOpenT(l.to)) l.to = Number(l.from) + 29; from = Number(l.to) + 1; }
      list.push({ from, to: null, kind: l ? l.kind : (d[K.method] === 'periods' ? 'day_fraction' : 'minutes'), value: l ? l.value : 1 });
      h.redraw();
    };
  });
  const sal = root.querySelector('#pcs'), hrs = root.querySelector('#pch'), mn = root.querySelector('#pcm'), res = root.querySelector('#pcr');
  if (sal) {
    const calc = () => {
      const daily = Number(sal.value) / wageDaysFor(SETV), hourly = daily / (Number(hrs.value) || 8), m = Number(mn.value);
      res.textContent = !(Number(sal.value) > 0) || !(m > 0) ? '' : m <= (Number(d.grace) || 0) ? 'لا يوجد خصم (داخل السماحية)' : (() => { const c = polTierCharge(d.tiers, m, daily, hourly, d.late_over); return c.beyond ? `يُحتسب غيابًا: ${money(daily * (Number(d.absence_factor) || 0))} جنيه` : `الخصم: ${money(c.amount)} جنيه`; })();
    };
    [sal, hrs, mn].forEach((x) => (x.oninput = calc)); calc();
  }
}
function repBind(root, d, h) {
  root.querySelectorAll('input[data-rl]').forEach((el) => el.addEventListener('input', () => { d[el.dataset.rl][Number(el.dataset.ri)][el.dataset.rk] = el.value === '' ? '' : Number(el.value); if (h.refresh) h.refresh(); }));
  root.querySelectorAll('[data-rdel]').forEach((b) => (b.onclick = () => { d[b.dataset.rl].splice(Number(b.dataset.rdel), 1); h.redraw(); }));
  root.querySelectorAll('[data-radd]').forEach((b) => (b.onclick = () => { const l = d[b.dataset.radd], x = l[l.length - 1]; l.push({ from: x ? Number(x.from) + 1 : 2, mult: x ? Number(x.mult) + 0.5 : 2 }); h.redraw(); }));
}
// تغييرات الحقول الوهمية (مش بتتخزن في السياسة) والتحويلات — مشتركة بين المعالج وصفحة الغياب
function penOnChange(k, dd) {
  if (k === 'late_gz' || k === 'early_gz') {
    const gk = k === 'late_gz' ? 'grace' : 'early_grace', tk = k === 'late_gz' ? 'tiers' : 'early_tiers', yes = dd[k] === 1; delete dd[k];
    const old = Number(dd[gk]) || 0, nw = yes ? 0 : (old > 0 ? old : 10);
    const t0 = (dd[tk] || [])[0]; if (t0 && Number(t0.from) === old + 1) t0.from = nw + 1;
    dd[gk] = nw; return true;
  }
  if (REP_KEYS[k]) { const yes = dd[k] === 1; delete dd[k]; dd[REP_KEYS[k]] = yes ? [{ from: 2, mult: 2 }] : []; return true; }
  if (k === 'late_method' || k === 'early_method') {
    const tk = k === 'late_method' ? 'tiers' : 'early_tiers';
    if (dd[k] === 'periods') (dd[tk] || []).forEach((t) => { if (t.kind === 'minutes') { t.kind = 'day_fraction'; t.value = 0.25; } });
    return true;
  }
  if (k === 'partial_on') { dd.partial_on = dd.partial_on === true || dd.partial_on === 'true'; if (dd.partial_on && !(Number(dd.partial_value) > 0)) dd.partial_value = 0.5; return true; }
  if (k === 'partial_kind') { dd.partial_value = dd.partial_kind === 'fixed' ? 50 : 0.5; return true; }
  if (k === 'rep_reset') { delete dd[k]; return false; }
  if (k === 'late_on' || k === 'early_on' || k === 'absence_on') return true;
  return false;
}
const penBind = (root, d, h) => { tierBind(root, d, h); repBind(root, d, h); };

/* --- التحقق --- */
function chkTiers(d, K) {
  const ts = [...(d[K.tiers] || [])].sort((a, b) => a.from - b.from);
  if (!ts.length) return `أضيف شريحة ${K.noun} واحدة على الأقل`;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], to = isOpenT(t.to) ? null : Number(t.to);
    if (!Number.isInteger(Number(t.from)) || Number(t.from) < 1) return `بداية شريحة ${K.noun} لازم تكون رقم صحيح 1 أو أكبر`;
    if (to !== null && (!Number.isInteger(to) || to < Number(t.from))) return `نهاية شريحة ${K.noun} لازم تكون رقم صحيح أكبر من أو يساوي بدايتها`;
    if (!(Number(t.value) > 0) || Number(t.value) > (t.kind === 'fixed' ? 1000000 : 10)) return `قيمة خصم ${K.noun} غير صحيحة`;
    if (i && (isOpenT(ts[i - 1].to) || Number(t.from) <= Number(ts[i - 1].to))) return `شرائح ${K.noun} متداخلة. بداية كل شريحة لازم تكون بعد نهاية اللي قبلها، والشريحة المفتوحة (وما فوق) تكون الأخيرة`;
  }
  return null;
}
function chkRep(d, K, label) {
  const r = d[K.rep] || [];
  for (let i = 0; i < r.length; i++) {
    if (!Number.isInteger(Number(r[i].from)) || Number(r[i].from) < 2) return `رقم المرة في تكرار ${label} لازم يكون 2 أو أكبر`;
    if (!(Number(r[i].mult) > 0 && Number(r[i].mult) <= 10)) return `معامل تكرار ${label} بين 0.1 و 10`;
    if (i && Number(r[i].from) <= Number(r[i - 1].from)) return `مستويات تكرار ${label} لازم تكون بترتيب تصاعدي`;
  }
  return null;
}
const chkKind = (d, K) => {
  if (!d[K.on]) return null;
  if (!(Number(d[K.grace]) >= 0 && Number(d[K.grace]) <= 240)) return `سماحية ${K.noun} بين 0 و 240 دقيقة`;
  return chkTiers(d, K) || (d[K.over] === 'absent' && !d.absence_on ? 'الغياب غير مفعّل، فمينفعش يتحول لغياب' : null) || chkRep(d, K, K.noun);
};
const chkAbsent = (d) => (!d.absence_on ? null : !(Number(d.absence_factor) >= 0 && Number(d.absence_factor) <= 10) ? 'معامل خصم الغياب بين 0 و 10' : chkRep(d, KA, 'الغياب'));
const chkPartial = (d) => (d.partial_on && !(Number(d.partial_value) > 0 && Number(d.partial_value) <= (d.partial_kind === 'fixed' ? 1000000 : 10)) ? 'قيمة خصم الانصراف الناقص غير صحيحة' : null);

/* --- أقسام سياسة الجزاءات --- */
const absNote = (d) => `${fN(d.absence_factor)} يوم يعني خصم راتب ${dayW(d.absence_factor)} عن كل غياب بدون مبرر.`;
const parNote = (d) => (d.partial_kind === 'fixed' ? `${fN(d.partial_value)} جنيه عن كل انصراف غير مسجل لم يتم تصحيحه.` : `${fN(d.partial_value)} يوم يعني خصم راتب ${dayW(d.partial_value)} عن كل انصراف غير مسجل لم يتم تصحيحه.`);
const penLive = (root, d) => { const a = root.querySelector('#absn'), p = root.querySelector('#parn'); if (a) a.textContent = absNote(d); if (p) p.textContent = parNote(d); };
const absentBody = (d) => `${pwQ('ما الجزاء على الغياب؟', `<div class="qrow"><span>خصم</span>${pwStep('data-k="absence_factor"', d.absence_factor, 0.25, 0, 10)}<span>يوم</span></div>
    <div class="qn" id="absn">${absNote(d)}</div>`, { desc: 'الغياب = يوم عمل لا يوجد فيه تسجيل حضور ولا إجازة معتمدة. المبلغ = المعامل × أجر اليوم.', help: 'absence' })}
  ${penDeductQ()}${penRepQ(d, KA)}${penRankTg(d, KA)}`;
const partialBody = (d, st) => {
  if (!st.guided && !d.partial_on) return pwOff('الانصراف الناقص غير مفعّل في هذه السياسة', 'partial_on', 'تفعيل الانصراف الناقص');
  const on = d.partial_on === true;
  return `${pwQ('عندما يسجل الموظف حضوره ولا يسجل انصرافه، ماذا يحدث لهذا اليوم؟', pwRadio('partial_on', on ? 'true' : 'false', [['false', 'نحتسب اليوم يوم عمل ونكمل', 'نفترض أنه يومه بشكل طبيعي: بلا جزاء'], ['true', 'يتم تطبيق جزاء']], 'col'),
    { desc: 'يتعلق هذا بنسيان تسجيل الانصراف – عمل الموظف يومه لكن لا يوجد سجل لانصرافه. يمكن دائمًا تصحيح الخطأ غير المقصود لاحقًا؛ يستطيع المسؤول تصحيح السجل، أو الموافقة على طلب التصحيح المقدم من الموظف. ولا يُطبق الجزاء إلا إذا لم يُصحح.', help: 'partial' })}
    ${on ? `${pwQ('ما الجزاء على عدم تسجيل الانصراف؟', `${pwRadio('partial_kind', d.partial_kind, [['day_fraction', 'جزء من أجر اليوم', '0.5 = نصف يوم'], ['fixed', 'مبلغ ثابت', 'بالجنيه']], 'two')}<div class="qrow"><span>خصم</span>${pwStep('data-k="partial_value"', d.partial_value, d.partial_kind === 'fixed' ? 5 : 0.25, 0, d.partial_kind === 'fixed' ? 1000000 : 10)}<span>${d.partial_kind === 'fixed' ? 'جنيه' : 'يوم'}</span></div>
      <div class="qn" id="parn">${parNote(d)}</div>`, { help: 'partial' })}${penDeductQ()}` : ''}`;
};
const detailsBody = (d) => `${pwQ('ماذا نسمي هذه السياسة؟', `<input data-k="name" value="${esc(d.name)}" maxlength="120" placeholder="الاسم" autocomplete="off"><p class="bad-msg">هذا الحقل مطلوب.</p>`, { desc: 'اسم تتعرف عليه بسهولة عند ربطها بموعد عمل – غالبًا الفريق أو العقد الذي تتبعه.', help: 'details' })}
  ${pwQ('أيٌّ من هذه يترتب عليه جزاء على الموظف؟ حدد كل ما ينطبق.', `<div class="ccs">${pwCheck('late_on', d.late_on, 'الوصول متأخرًا', 'الحضور بعد موعد البدء دون إذن')}${pwCheck('early_on', d.early_on, 'الانصراف مبكرًا', 'الانصراف قبل انتهاء اليوم دون إذن')}${pwCheck('absence_on', d.absence_on, 'عدم الحضور', 'لا يوجد تسجيل حضور على الإطلاق')}${pwCheck('partial_on', d.partial_on, 'تسجيل الحضور دون تسجيل الانصراف', 'يوم به حضور لكن بدون انصراف (يُصحَّح لاحقًا)')}</div>`, { desc: 'حدد فقط ما يترتب عليه جزاء فعلًا. إذا كان التأخير غير مستحب لكن لا يُعاقَب عليه أبدًا، فلا تحدده.', help: 'pick' })}
  ${swTog('require_approval', d.require_approval, 'يتطلب الموافقة قبل الخصم من الرواتب', 'كل جزاء تنتجه هذه السياسة ينتظر في قائمة الجزاءات حتى يتم قبوله. عند الإيقاف، يصل الجزاء إلى الرواتب بمجرد احتسابه.')}`;

function penaltySections() {
  const det = { key: 'details', title: 'السياسة', sub: 'اسم السياسة والجزاءات التي تغطيها', icon: 'file', help: 'details', autoDone: true, intro: 'أولًا: ماذا يحدث عند مخالفة قواعد الحضور. أجب بما يحدث فعلًا، وليس بما تنص عليه اللائحة.', body: detailsBody, check: (d) => (String(d.name || '').trim() ? null : 'اكتب اسم السياسة') };
  const mk = (key, title, sub, icon, help, K, off, extra) => ({ key, title, sub, icon, help, off, body: (d, st) => (off(d) && !st.guided ? pwOff(`${title} غير مفعّل في هذه السياسة`, K.on, `تفعيل ${K.noun}`) : `${kindSection(d, st, K)}${extra || ''}`), on: (root, d, h) => penBind(root, d, h), check: (d) => chkKind(d, K) });
  const late = { ...mk('late', 'الوصول متأخرًا', 'الوصول بعد بداية الوردية', 'timer', 'grace', KL, (d) => !d.late_on), body: (d, st) => (!d.late_on && !st.guided ? pwOff('التأخير غير مفعّل في هذه السياسة', 'late_on', 'تفعيل التأخير') : `${kindSection(d, st, KL)}${lateTry()}`) };
  const early = mk('early', 'الانصراف مبكرًا', 'الانصراف قبل نهاية الوردية', 'logout', 'early', KE, (d) => !d.early_on);
  const absent = { key: 'absent', title: 'عدم الحضور', sub: 'لا يوجد تسجيل حضور على الإطلاق', icon: 'user', help: 'absence', off: (d) => !d.absence_on, body: (d, st) => (!d.absence_on && !st.guided ? pwOff('الغياب غير مفعّل في هذه السياسة', 'absence_on', 'تفعيل الغياب') : absentBody(d)), on: (root, d, h) => repBind(root, d, h), check: chkAbsent };
  const partial = { key: 'partial', title: 'بدون تسجيل انصراف', sub: 'يوم به تسجيل حضور دون تسجيل انصراف', icon: 'clockoff', help: 'partial', body: partialBody, check: chkPartial };
  const counter = { key: 'counter', title: 'عداد التكرار', sub: 'متى يبدأ العدّ من جديد', icon: 'swap', help: 'repeat', guidedOnly: true,
    body: () => pwQ('متى يبدأ عدّ مرات التكرار من جديد؟', pwRadio('rep_reset', 'month', [['month', 'يبدأ من جديد كل شهر', 'عدّاد كل مخالفة بيتصفّر أول كل شهر'], ['never', 'لا يبدأ من جديد', 'غير متاح حاليًا', true]], 'col'), { desc: 'ينطبق على التأخير والانصراف المبكر والغياب لو فعّلت «يزيد الجزاء مع التكرار».', help: 'repeat' }) };
  return {
    steps: [det, { ...absent, off: (d) => !d.absence_on }, { ...late }, { ...early }, { ...partial, off: (d) => !d.partial_on }],
    survey: [det, late, early, absent, partial, counter],
  };
}
function penSummary(d) {
  const rows = [], dedFrom = ['مخصومة من', 'من المرتب'], repTxt = (r) => (r && r.length ? r.map((x) => `من المرة ${x.from}: ×${fN(x.mult)}`).join('، ') : 'العقوبة نفسها في كل مرة');
  const kindRows = (K) => {
    const ts = d[K.tiers] || [], l = ts[ts.length - 1];
    if (d[K.method] === 'minutes' && ts.length === 1) rows.push([`كل ${K.min}`, dedText(ts[0])]);
    else ts.forEach((t) => rows.push([tierRangeText(K, t), dedText(t)]));
    if (l && !isOpenT(l.to)) rows.push(['بعد النطاق الأخير', d[K.over] === 'absent' ? `يُحتسب غيابًا عن اليوم – بعد ${l.to} دقيقة من موعد البدء` : 'يستمر جزاء آخر نطاق']);
    rows.push(['لا يحدث شيء حتى', `${d[K.grace] || 0} دقيقة`], dedFrom, ['مع التكرار', repTxt(d[K.rep])]);
  };
  if (d.late_on) kindRows(KL);
  if (d.early_on) kindRows(KE);
  if (d.absence_on) { rows.push(['عدم الحضور على الإطلاق', `خصم ${fN(d.absence_factor)} يوم من المرتب`]); if ((d.rep_absent || []).length) rows.push(['مع تكرار الغياب', repTxt(d.rep_absent)]); }
  rows.push(['انصراف غير مسجل', d.partial_on ? (d.partial_kind === 'fixed' ? `خصم ${fN(d.partial_value)} جنيه` : `خصم ${fN(d.partial_value)} يوم من المرتب`) : 'يُحتسب يوم عمل بلا جزاء']);
  if (d.require_approval) rows.push(['الموافقة', 'كل جزاء ينتظر موافقة قبل الخصم']);
  rows.push(['عدد مرات التكرار', 'يبدأ من جديد كل شهر']);
  return rows;
}

/* --- أقسام سياسة الوقت الإضافي --- */
function overtimeSections() {
  const nameQ = (d) => pwQ('ماذا نسمي هذه السياسة؟', `<input data-k="name" value="${esc(d.name)}" maxlength="120" placeholder="الاسم" autocomplete="off"><p class="bad-msg">هذا الحقل مطلوب.</p>`, { desc: 'اسم تتعرف عليه بسهولة عند ربطها بموعد عمل – غالبًا الفريق أو العقد الذي تتبعه.', help: 'details' });
  const nameChk = (d) => (String(d.name || '').trim() ? null : 'اكتب اسم السياسة');
  const det = { key: 'details', title: 'السياسة', sub: 'الاسم', icon: 'file', help: 'details', autoDone: true, intro: 'بضعة أسئلة عن طريقة احتساب الوقت الإضافي في شركتك. أجب بما يحدث فعلًا، لا بما هو مكتوب في اللائحة.', body: (d) => nameQ(d), check: nameChk };
  const pay = { key: 'pay', title: 'هل يُعوَّض أصلًا؟', sub: 'هل الساعات الإضافية تُدفع', icon: 'dollar', help: 'calc',
    body: (d) => `${pwQ('هل تُعوَّض تلك الساعات الإضافية ماليًا؟', pwRadio('calc_on', d.calc_on ? 'true' : 'false', [['true', 'نعم', 'الساعات الإضافية المعتمدة بتتدفع'], ['false', 'لا', 'لا تُحتسب الساعات بعد الانصراف']], 'two'), { scene: 'لنفترض أن يوم العمل ينتهي الساعة ٥، لكن أحدهم بقي حتى ٧ لإنهاء تسليم عاجل.', help: 'calc' })}
      ${d.calc_on ? `${pwQ('بأي معامل يُحسب أجر الساعة الإضافية؟', pwStep('data-k="factor"', d.factor, 0.25, 0.25, 10), { desc: 'أجر الساعة الإضافية = أجر الساعة العادية × المعامل (مثلًا 1.5 أو 2).', help: 'factor' })}
      ${pwQ('هل تُقرَّب الساعات؟', pwRadio('rounding', d.rounding, [['none', 'الدقائق الفعلية', 'من غير تقريب'], ['up', 'تقريب للأعلى'], ['down', 'تقريب للأسفل']], 'col') + (d.rounding !== 'none' ? `<div class="qrow"><span>وحدة التقريب</span><select data-k="round_unit">${[5, 10, 15, 30, 60].map((n) => `<option value="${n}" ${Number(d.round_unit) === n ? 'selected' : ''}>${n} دقيقة</option>`).join('')}</select></div>` : ''), { help: 'rounding' })}` : ''}`,
    check: (d) => (!d.calc_on ? null : !(Number(d.factor) > 0 && Number(d.factor) <= 10) ? 'معامل الوقت الإضافي بين 0.1 و 10' : null) };
  const start = { key: 'start', title: 'متى يبدأ الاحتساب', sub: 'الدقائق قبل بداية الاحتساب', icon: 'timer', help: 'start', off: (d) => !d.calc_on,
    body: (d) => pwQ('كم من الوقت بعد نهاية اليوم قبل أن يبدأ احتسابه وقتًا إضافيًا؟', pwRadio('ot_after', Number(d.after_min) > 0 ? 'after' : 'first', [['first', 'من الدقيقة الأولى', 'كل دقيقة إضافية تُحتسب، مهما قصرت'], ['after', 'بعد وقت محدد', 'التجاوزات القصيرة لا تُحتسب إطلاقًا']], 'col')
      + (Number(d.after_min) > 0 ? `<div class="qrow"><span>يبدأ الاحتساب بعد</span>${pwNum('min="1" max="600" data-k="after_min"', d.after_min, 'د')}</div>${swTog('after_excl', d.after_excl !== false, 'استبعاد هذا الوقت من الاحتساب', 'لو مفعّل: الدقائق دي بتتشال من الإضافي (يتحسب اللي بعدها بس). لو مقفول: لما الإضافي يوصل الحد بيتحسب كله من أول دقيقة.')}` : ''),
      { scene: 'لنفترض أن أحدهم بقي ١٠ دقائق بعد نهاية يومه – غالبًا لإنهاء رسالة بريد، لا وقتًا إضافيًا حقيقيًا.', help: 'start' }),
    check: (d) => (d.calc_on && !(Number(d.after_min) >= 0 && Number(d.after_min) <= 600) ? 'بداية الاحتساب بين 0 و 600 دقيقة' : null) };
  const open = { key: 'open', title: 'كيف يبدأ الطلب', sub: 'من يفتح طلب الوقت الإضافي', icon: 'key', help: 'open', off: (d) => !d.calc_on,
    body: (d) => pwQ('كيف يُفتح طلب الوقت الإضافي؟', pwRadio('ot_start', d.ot_start, [['system', 'النظام يبدأه', 'يرصد النظام الوقت الإضافي ويفتح طلبًا تلقائيًا – ويظل الطلب بحاجة إلى موافقة قبل أن يُحتسب أي شيء'], ['employee', 'الموظف يطلب أولًا', 'يطلبون إذنًا للعمل الإضافي في ذلك اليوم؛ والبقاء متأخرًا دون طلب لا يبدأ شيئًا']], 'col'), { scene: 'لنفترض أنهم عملوا ساعتين إضافيتين يوم الثلاثاء.', help: 'open' }) };
  const cap = { key: 'cap', title: 'الحد اليومي', sub: 'أقصى ساعات إضافية في اليوم', icon: 'clock', help: 'cap', off: (d) => !d.calc_on,
    body: (d) => pwQ('هل هناك حد لعدد ساعات الوقت الإضافي المحتسبة في اليوم الواحد؟', pwRadio('ot_cap', Number(d.cap_hours) > 0 ? 'yes' : 'no', [['no', 'لا', 'مهما بلغ الوقت الإضافي الذي يعملونه، يُحتسب كاملًا (بعد الموافقة)'], ['yes', 'نعم، هناك حد']], 'col') + (Number(d.cap_hours) > 0 ? `<div class="qrow"><span>الحد اليومي</span>${pwNum('min="0.25" max="24" step="0.25" data-k="cap_hours"', d.cap_hours, 'س')}</div>` : ''), { scene: 'لنفترض أن أحدهم بقي خمس ساعات إضافية في يوم واحد.', help: 'cap' }),
    check: (d) => (d.calc_on && !(Number(d.cap_hours) >= 0 && Number(d.cap_hours) <= 24) ? 'الحد اليومي بين 0 و 24 ساعة' : null) };
  const remote = { key: 'remote', title: 'الورديات عن بُعد', sub: 'تجاهل الإضافي في العمل عن بُعد', icon: 'pin', help: 'remote', off: (d) => !d.calc_on,
    body: (d) => pwQ('هل يُتجاهل الوقت الإضافي في الورديات عن بُعد؟', pwRadio('ignore_remote', d.ignore_remote ? 'true' : 'false', [['true', 'نعم'], ['false', 'لا']], 'two'), { desc: 'موعد العمل اللي فيه «السماح بالتسجيل من أي مكان» (إعدادات مواعيد العمل). لو «نعم»: مفيش إضافي ولا طلب تلقائي لموظفي المواعيد دي.', help: 'remote' }) };
  // المتقدم: صفحة واحدة
  const adv = { key: 'adv', title: 'تفاصيل السياسة', sub: 'الاسم وإعدادات الاحتساب', icon: 'file', help: 'details',
    body: (d, st) => `${nameQ(d)}${pwNote('يُكتب الحد بالدقائق بعد وقت الانصراف المحسوب – لا كوقت على الساعة أبدًا. وكل موعد عمل مرتبط يوفّر وقت انصرافه المحسوب الخاص به.')}
      ${swTog('calc_on', d.calc_on, 'تفعيل تتبع العمل الإضافي', 'قم بتمكين هذا لتفعيل جميع إعدادات تتبع وحساب العمل الإضافي لشركتك.')}
      ${d.calc_on ? `${pwQ('كم عدد الدقائق المطلوبة لبدء احتساب العمل الإضافي؟', pwNum('min="0" max="600" data-k="after_min"', d.after_min, 'دقائق'), { help: 'start' })}
      ${pwQ('معامل أجر الساعة الإضافية', pwStep('data-k="factor"', d.factor, 0.25, 0.25, 10), { help: 'factor' })}
      ${pwQ('التقريب', pwRadio('rounding', d.rounding, [['none', 'الدقائق الفعلية', 'من غير تقريب'], ['up', 'تقريب للأعلى'], ['down', 'تقريب للأسفل']]) + (d.rounding !== 'none' ? `<div class="qrow"><span>وحدة التقريب</span><select data-k="round_unit">${[5, 10, 15, 30, 60].map((n) => `<option value="${n}" ${Number(d.round_unit) === n ? 'selected' : ''}>${n} دقيقة</option>`).join('')}</select></div>` : ''), { help: 'rounding' })}
      <button type="button" class="xtra ${st.extra ? 'on' : ''}" id="xtra">إعدادات إضافية <em>– اختياري</em>${ico('chev')}</button>
      ${st.extra ? `<div class="xtrab">${swTog('ot_emp', d.ot_start === 'employee', 'هل يتطلب إذنًا للعمل الإضافي؟', 'لو مفعّل: الموظف هو اللي يطلب الإضافي الأول، والنظام ما بيفتحش طلب تلقائي.')}${swTog('after_excl', d.after_excl !== false, 'هل يتم استبعاد الوقت المطلوب من فترة طلب العمل الإضافي؟', 'الدقائق الأولى (حد البداية) بتتشال من الإضافي المحتسب.')}${swTog('cap_on', Number(d.cap_hours) > 0, 'هل يجب تقييد العمل الإضافي يوميًا؟', 'حد أقصى لساعات الإضافي المحتسبة في اليوم.')}${Number(d.cap_hours) > 0 ? `<div class="qrow">${pwNum('min="0.25" max="24" step="0.25" data-k="cap_hours"', d.cap_hours, 'س')}</div>` : ''}${swTog('ignore_remote', d.ignore_remote, 'هل يُتجاهل الوقت الإضافي في الورديات عن بُعد؟', 'موعد العمل اللي فيه «السماح بالتسجيل من أي مكان».')}</div>` : ''}
      <div class="pwcalc" data-help="sim"><b>جرّب حساب</b><div class="row"><input type="number" id="osh" step="0.25" placeholder="ساعات الطلب" value="2.4"><b id="osr"></b></div></div>` : ''}`,
    on: (root, d, h, st) => {
      const x = root.querySelector('#xtra'); if (x) x.onclick = () => { st.extra = !st.extra; h.redraw(); };
      const i = root.querySelector('#osh'), r = root.querySelector('#osr'); if (i) { const c = () => { r.textContent = Number(i.value) > 0 ? `المحتسب: ${Math.round(polOtCalc(d, Number(i.value)) * 100) / 100} ساعة × ${d.factor}` : ''; }; i.oninput = c; c(); }
    },
    check: (d) => nameChk(d) || (!d.calc_on ? null : !(Number(d.after_min) >= 0 && Number(d.after_min) <= 600) ? 'بداية الاحتساب بين 0 و 600 دقيقة' : !(Number(d.cap_hours) >= 0 && Number(d.cap_hours) <= 24) ? 'الحد اليومي بين 0 و 24 ساعة (0 = بدون حد)' : !(Number(d.factor) > 0 && Number(d.factor) <= 10) ? 'معامل الوقت الإضافي بين 0.1 و 10' : null) };
  return { steps: [adv], survey: [det, pay, start, open, cap, remote] };
}
function otSummary(d) {
  if (!d.calc_on) return [['تعويض الوقت الإضافي', 'لا يُحتسب (لا تُدفع الساعات بعد الانصراف)']];
  const r = [['يبدأ الحساب', Number(d.after_min) > 0 ? `بعد ${d.after_min} دقيقة${d.after_excl === false ? ' (ثم يُحتسب كله)' : ''}` : 'من أول دقيقة إضافية'], ['يبدأ الطلب', d.ot_start === 'employee' ? 'الموظف يطلب أولًا' : 'النظام يفتح الطلب تلقائيًا (بانتظار الموافقة)'],
    ['الحد اليومي', Number(d.cap_hours) > 0 ? `${fN(d.cap_hours)} ساعة` : 'بدون حد'], ['الورديات عن بُعد', d.ignore_remote ? 'يُتجاهل الإضافي' : 'لا تُتجاهل'], ['معامل الأجر', `×${fN(d.factor)}`]];
  r.push(['التقريب', d.rounding === 'up' ? `للأعلى · ${d.round_unit} د` : d.rounding === 'down' ? `للأسفل · ${d.round_unit} د` : 'الدقائق الفعلية']);
  return r;
}
function otOnChange(k, dd) {
  const bool = (v) => v === true || v === 'true';
  if (k === 'calc_on') { dd.calc_on = bool(dd.calc_on); return true; }
  if (k === 'ignore_remote') { dd.ignore_remote = bool(dd.ignore_remote); return true; }
  if (k === 'ot_after') { const first = dd.ot_after === 'first'; delete dd.ot_after; dd.after_min = first ? 0 : (Number(dd.after_min) > 0 ? dd.after_min : 15); return true; }
  if (k === 'ot_cap') { const no = dd.ot_cap === 'no'; delete dd.ot_cap; dd.cap_hours = no ? 0 : (Number(dd.cap_hours) > 0 ? dd.cap_hours : 4); return true; }
  if (k === 'ot_emp') { dd.ot_start = dd.ot_emp ? 'employee' : 'system'; delete dd.ot_emp; return true; }
  if (k === 'cap_on') { dd.cap_hours = dd.cap_on ? 4 : 0; delete dd.cap_on; return true; }
  if (k === 'after_min' || k === 'round_unit') { if (k === 'round_unit') dd.round_unit = Number(dd.round_unit); return false; }
  if (k === 'after_excl') return false;
  return false;
}

/* --- فتح المعالج --- */
const POL_NEW = {
  penalty_policy: () => ({ name: '', grace: 10, early_grace: 0, late_on: true, early_on: false, partial_on: false, absence_on: true, absence_factor: 1, early_factor: 1, late_method: 'minutes', early_method: 'minutes', late_over: 'last', early_over: 'last',
    partial_kind: 'day_fraction', partial_value: 0.5, deduct_from: 'salary', require_approval: false, rep_late: [], rep_early: [], rep_absent: [], rank_late: true, rank_early: true, rank_absent: true,
    tiers: [{ from: 11, to: null, kind: 'minutes', value: 1 }], early_tiers: [{ from: 1, to: null, kind: 'minutes', value: 1 }] }),
  overtime_policy: () => ({ name: '', calc_on: true, after_min: 0, after_excl: true, ot_start: 'system', cap_hours: 0, ignore_remote: false, factor: 1.5, rounding: 'none', round_unit: 15 }),
};
function openPolicyWizard(spec, it, reload) {
  const isPen = spec.kind === 'penalty_policy';
  const d = it ? { ...POL_NEW[spec.kind](), ...Object.fromEntries(spec.keys.map((k) => [k, clone(k === 'name' ? it.name : it[k])]).filter(([, v]) => v !== null && v !== undefined)) } : POL_NEW[spec.kind]();
  if (isPen) {
    const nt = (a) => (Array.isArray(a) ? a : []).map((t) => ({ ...t, to: t.to === undefined || t.to === '' ? null : t.to }));
    d.tiers = nt(d.tiers); d.early_tiers = nt(d.early_tiers);
    if (!d.early_tiers.length) d.early_tiers = [{ from: 1, to: null, kind: 'minutes', value: Number(d.early_factor) || 1 }]; // سياسة قديمة: معامل واحد
    if (!d.tiers.length) d.tiers = POL_NEW.penalty_policy().tiers.map((t) => ({ ...t, from: (Number(d.grace) || 0) + 1 }));
    for (const k of ['late_over', 'early_over']) if (d[k] !== 'absent') d[k] = 'last'; // القديم (مفيش جزاء بعد آخر نطاق) بقى «يستمر جزاء آخر نطاق» عند الحفظ
    d.partial_on = d.partial_on === true || d.partial_on === 'true';
  }
  const sec = isPen ? penaltySections() : overtimeSections();
  policyWizard({
    d, guided: true, steps: sec.steps, survey: sec.survey, summary: isPen ? penSummary : otSummary, help: HELP[spec.kind],
    groups: isPen ? [{ title: 'السياسة', idx: [0] }, { title: 'بنود الجزاءات', idx: [1, 2, 3, 4] }] : [{ title: 'السياسة', idx: [0] }],
    title: `${it ? 'تعديل' : 'إضافة'} ${isPen ? 'سياسة الجزاءات' : 'سياسة الوقت الإضافي'}`,
    subtitle: isPen ? 'التأخير والغياب والانصراف المبكر والانصراف الناقص – تُكتب مرة واحدة وتُربط بكل موعد عمل تحكمه' : 'الحد الأدنى والحد الأقصى والتقريب للوقت المعمول بعد وقت الانصراف المحسوب',
    progressLabel: isPen ? 'سياسة الجزاءات' : 'سياسة الوقت الإضافي',
    onInput: (k, dd, old, root) => {
      if (k === 'grace' && dd.tiers && dd.tiers[0] && Number(dd.tiers[0].from) === Number(old) + 1) { dd.tiers[0].from = (Number(dd.grace) || 0) + 1; const f = root.querySelector('[data-tl="tiers"][data-ti="0"][data-tk="from"]'); if (f) f.value = dd.tiers[0].from; }
      if (k === 'early_grace' && dd.early_tiers && dd.early_tiers[0] && Number(dd.early_tiers[0].from) === Number(old) + 1) { dd.early_tiers[0].from = (Number(dd.early_grace) || 0) + 1; const f = root.querySelector('[data-tl="early_tiers"][data-ti="0"][data-tk="from"]'); if (f) f.value = dd.early_tiers[0].from; }
      if (k === 'round_unit') dd.round_unit = Number(dd.round_unit);
      penLive(root, dd);
    },
    onChange: isPen ? penOnChange : otOnChange,
    onEnable: (k, dd) => { if (k === 'partial_on' && !(Number(dd.partial_value) > 0)) dd.partial_value = 0.5; if (k === 'late_on' && !dd.tiers.length) dd.tiers = [{ from: (Number(dd.grace) || 0) + 1, to: null, kind: 'minutes', value: 1 }]; },
    onSave: (dd) => spec.saveWith(it, dd), done: reload,
  });
}
