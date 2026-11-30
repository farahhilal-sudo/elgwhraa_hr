'use strict';
/* settings/62-policy-wizard.js — معالج السياسات: المكونات الصغيرة + pwBind + policyWizard
 * وضعين على نفس البيانات:
 *  - متقدم: قسم لكل خطوة (التالي / عودة) مع لوحة «ماذا يعني هذا»
 *  - موجّه (cfg.survey): استبيان بأسئلة في صفحة واحدة بتتمرر، وجنبها قائمة الأقسام وتقدم الإجابات وملخص «هذا كل ما أخبرتنا به»
 * الأقسام نفسها (body) بتتعرض في الوضعين، والحقول بتتربط بـ pwBind. */

/* --- مكونات صغيرة للمعالج --- */
const pwNum = (attrs, v, unit) => `<div class="ufld"><input type="number" ${attrs} value="${esc(v ?? '')}">${unit ? `<span>${unit}</span>` : ''}</div>`;
const pwStep = (attrs, v, step, min, max) => `<div class="stp"><button type="button" data-sp="-1" data-step="${step}" aria-label="إنقاص">−</button><input type="number" step="${step}" min="${min}" max="${max}" ${attrs} value="${esc(v ?? '')}"><button type="button" data-sp="1" data-step="${step}" aria-label="زيادة">+</button></div>`;
const pwRadio = (name, val, opts, cls = '') => `<div class="rcs ${cls}">${opts.map(([v, t, s, dis]) => `<button type="button" class="rc ${String(val) === String(v) ? 'on' : ''}" data-rc="${name}" data-v="${v}" ${dis ? 'disabled' : ''}><span class="rd"></span><span><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span></button>`).join('')}</div>`;
const pwCheck = (key, on, t, s) => `<label class="cc ${on ? 'on' : ''}"><input type="checkbox" data-ck="${key}" ${on ? 'checked' : ''}><span><b>${t}</b><small>${s}</small></span></label>`;
const pwOff = (title, key, btn) => `<div class="pwoff"><b>${title}</b><p class="muted small">فعّله الأول عشان تقدر تضبط إعداداته.</p><button type="button" class="btn" data-enable="${key}">${btn}</button></div>`;
// بطاقة سؤال (qc) — في الوضع الموجّه كل سؤال بطاقة، وفي المتقدم بتتحول لحقل عادي جوه بطاقة القسم
const pwQ = (title, body, o = {}) => `<div class="qc" ${o.help ? `data-help="${o.help}"` : ''}>${o.scene ? `<p class="qs">${o.scene}</p>` : ''}${title ? `<h4 class="qt">${title}</h4>` : ''}${o.desc ? `<p class="qd">${o.desc}</p>` : ''}${body}</div>`;
const pwNote = (html) => `<div class="qn">${html}</div>`;

/* --- ربط الحقول (مشترك بين المعالج وصفحات الإعدادات) ---
 * h = { redraw(), help(k), onInput(k, d, old, root), onChange(k, d) → true لإعادة الرسم, onEnable(k, d) } */
function pwBind(root, d, h = {}) {
  root.querySelectorAll('[data-k]').forEach((el) => {
    el.oninput = () => { const old = d[el.dataset.k]; d[el.dataset.k] = el.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value; if (h.onInput) h.onInput(el.dataset.k, d, old, root); };
    el.onchange = () => { if (h.onChange && h.onChange(el.dataset.k, d)) setTimeout(h.redraw, 0); };
  });
  root.querySelectorAll('[data-ck]').forEach((el) => (el.onchange = () => { d[el.dataset.ck] = el.checked; el.closest('.cc').classList.toggle('on', el.checked); if (h.onChange && h.onChange(el.dataset.ck, d)) h.redraw(); else if (h.afterCk) h.afterCk(); }));
  root.querySelectorAll('[data-tg]').forEach((el) => (el.onchange = () => { d[el.dataset.tg] = el.checked; if (h.onChange && h.onChange(el.dataset.tg, d)) h.redraw(); else if (h.refresh) h.refresh(); }));
  root.querySelectorAll('[data-rc]').forEach((b) => (b.onclick = () => { const k = b.dataset.rc; d[k] = /^-?[\d.]+$/.test(b.dataset.v) ? Number(b.dataset.v) : b.dataset.v; if (h.onChange) h.onChange(k, d); h.redraw(); }));
  root.querySelectorAll('[data-enable]').forEach((b) => (b.onclick = () => { d[b.dataset.enable] = true; if (h.onEnable) h.onEnable(b.dataset.enable, d); h.redraw(); }));
  root.querySelectorAll('[data-sp]').forEach((b) => (b.onclick = () => {
    const inp = b.parentElement.querySelector('input'), step = Number(b.dataset.step) || 1;
    const min = inp.min === '' ? -Infinity : Number(inp.min), max = inp.max === '' ? Infinity : Number(inp.max);
    const nv = Math.min(max, Math.max(min, Math.round((Number(inp.value || 0) + step * Number(b.dataset.sp)) * 1000) / 1000));
    inp.value = nv; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
  }));
  if (h.help) root.querySelectorAll('[data-help]').forEach((el) => { el.addEventListener('focusin', () => h.help(el.dataset.help)); el.addEventListener('click', () => h.help(el.dataset.help)); });
  root.querySelectorAll('[data-k="name"]').forEach((el) => { const fl = () => el.classList.toggle('bad', !String(el.value).trim()); el.addEventListener('input', fl); fl(); });
}

function policyWizard(cfg) {
  const { d, steps, groups } = cfg;
  const init = JSON.stringify(d);
  const st = { i: 0, done: new Set(), guided: !!cfg.guided, help: true, col: {}, hk: 'details', cur: 0, touched: new Set(), seen: 0 };
  const o = document.createElement('div');
  o.className = 'overlay pwz';
  o.innerHTML = `<div class="pw" id="pw">
    <header class="pwh"><div class="pwt"><h2>${cfg.title}</h2><p>${cfg.subtitle}</p></div>
      <div class="pwc"><div class="seg" id="pwmode"><button data-mode="guided">${ico('bulb')}<span>موجّه</span></button><button data-mode="adv">${ico('menu')}<span>متقدم</span></button></div>
        <button class="pwhelp" id="pwhelp" type="button"><i></i><span>مساعدة</span></button>
        <button class="pwx" id="pwx" type="button" aria-label="إغلاق">×</button></div></header>
    <div class="pwb"><aside class="pwn" id="pwn"></aside><section class="pwm" id="pwm"></section><aside class="pwi" id="pwi"></aside></div>
    <footer class="pwfoot"><button class="btn" id="pwnext" type="button">التالي</button><button class="btn alt" id="pwsave" type="button">حفظ</button><button class="btn alt" id="pwcancel" type="button">إلغاء</button><button class="btn alt" id="pwback" type="button">عودة</button><span class="grow"></span><span class="muted small" id="pwsec"></span></footer></div>`;
  document.body.appendChild(o);
  const q = (s) => o.querySelector(s);
  if (cfg.noMode) q('#pwmode').remove();
  if (cfg.icon) q('.pwh').insertAdjacentHTML('afterbegin', `<span class="pwico">${ico(cfg.icon)}</span>`);
  const onKey = (e) => { if (e.key === 'Escape') tryClose(); };
  document.addEventListener('keydown', onKey);
  const close = () => { document.removeEventListener('keydown', onKey); o.remove(); };
  const tryClose = () => { if (JSON.stringify(d) === init || confirm('إغلاق من غير حفظ التعديلات؟')) close(); };
  const isSv = () => st.guided && !!cfg.survey;
  const isOff = (i) => !!(steps[i].off && steps[i].off(d));
  const h = { redraw: () => drawMain(), help: (k) => drawHelp(k), go: (i) => goTo(i), refresh: () => { if (isSv()) updSummary(); }, afterCk: () => (isSv() ? drawMain() : drawNav()), onInput: (k, dd, old, root) => { if (cfg.onInput) cfg.onInput(k, dd, old, root); if (isSv()) updSummary(); }, onChange: (k, dd) => (cfg.onChange ? cfg.onChange(k, dd) : false), onEnable: (k, dd) => { if (cfg.onEnable) cfg.onEnable(k, dd); } };
  const can = (i) => !st.guided || i <= st.i || st.done.has(i) || [...st.done, st.i].some((x) => x + 1 === i);

  /* ===== الوضع المتقدم: خطوة لكل قسم ===== */
  const drawNav = () => {
    const doneN = steps.filter((_, i) => st.done.has(i)).length;
    q('#pwn').innerHTML = `<div class="pwp"><div class="pwpl">${cfg.progressLabel}</div><div class="pwpb"><b>${doneN}/${steps.length}</b><span class="bar"><i style="width:${(doneN / steps.length) * 100}%"></i></span></div></div>
      ${groups.map((g) => { const dn = g.idx.filter((i) => st.done.has(i)).length; return `<div class="pwg"><div class="pwgh"><span>${g.title}</span><em class="${dn === g.idx.length ? 'ok' : ''}">${dn}/${g.idx.length}</em></div>
        ${g.idx.map((i) => `<button type="button" class="pws ${i === st.i ? 'on' : ''} ${st.done.has(i) ? 'done' : ''} ${isOff(i) ? 'dim' : ''}" data-go="${i}" ${can(i) ? '' : 'disabled'}><span class="pwsi">${st.done.has(i) && i !== st.i ? ico('check') : ico(steps[i].icon)}</span><span class="pwst"><b>${steps[i].title}</b><small>${isOff(i) ? 'غير مفعّل في السياسة' : steps[i].sub}</small></span></button>`).join('')}</div>`; }).join('')}`;
    o.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => goTo(Number(b.dataset.go))));
  };
  const drawHelp = (k) => {
    st.hk = k || st.hk;
    const hp = cfg.help[st.hk] || cfg.help.details;
    q('#pwi').innerHTML = `<div class="pwih"><span>ماذا يعني هذا</span><i>${ico('info')}</i></div><div class="pwic"><h4>${hp[0]}</h4><p>${hp[1]}</p>${hp[2] ? `<div class="pwwarn">${ico('info')}<span>${hp[2]}</span></div>` : ''}</div>`;
  };
  const lastIdx = () => { for (let i = steps.length - 1; i >= 0; i--) if (!st.guided || !isOff(i)) return i; return steps.length - 1; };
  const drawFoot = () => {
    const sv = isSv(), last = lastIdx();
    q('#pw').classList.toggle('sv-on', sv);
    q('#pwsec').textContent = sv ? '' : `القسم ${st.i + 1} من ${steps.length}`;
    q('#pwback').hidden = sv || st.i === 0;
    q('#pwnext').hidden = sv;
    q('#pwnext').textContent = st.i >= last ? 'حفظ' : 'التالي';
    q('#pwsave').hidden = sv ? false : (st.guided || st.i >= last);
    q('#pwsave').className = sv ? 'btn' : 'btn alt';
    if (q('#pwmode')) q('#pwmode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.mode === 'guided') === st.guided));
    q('#pw').classList.toggle('nohelp', sv || !st.help);
    q('#pwhelp').hidden = sv; q('#pwhelp').classList.toggle('off', !st.help);
  };

  function drawStep() {
    const s = steps[st.i];
    const y = q('#pwm').scrollTop;
    q('#pwm').innerHTML = `<div class="pwcard"><div class="pwch"><span class="pwnum">${st.i + 1}</span><div><h3>${s.title}</h3><p class="muted small">${s.sub}</p></div></div>${s.body(d, st)}</div>`;
    q('#pwm').scrollTop = y;
    pwBind(q('#pwm'), d, h);
    if (s.on) s.on(q('#pwm'), d, h, st);
    drawNav(); drawFoot(); drawHelp(s.help);
  }

  /* ===== الوضع الموجّه: استبيان في صفحة واحدة ===== */
  const vis = () => cfg.survey.filter((s) => !(s.off && s.off(d)));
  const secErr = (s) => (s.check ? s.check(d) : null);
  const isDone = (s, k) => !secErr(s) && (s.autoDone || st.touched.has(s.key) || k < st.seen);
  function drawSvNav() {
    const v = vis(), total = v.length + 1, doneN = v.filter((s, k) => isDone(s, k)).length;
    q('#pwn').innerHTML = `<div class="pwp"><div class="pwpl">الاستبيان</div><div class="pwpb"><b>${doneN}/${total}</b><span class="bar"><i style="width:${(doneN / total) * 100}%"></i></span></div></div>
      ${v.map((s, k) => `<button type="button" class="pws ${k === st.cur ? 'on' : ''}" data-svgo="${k}"><span class="pwsi">${isDone(s, k) && k !== st.cur ? ico('check') : ico(s.icon)}</span><span class="pwst"><b>${s.title}</b></span>${secErr(s) ? '<i class="pwdot"></i>' : ''}</button>`).join('')}
      <button type="button" class="pws sum ${st.cur === v.length ? 'on' : ''}" data-svgo="${v.length}"><span class="pwsi"><em>${total}</em></span><span class="pwst"><b>هذا كل ما أخبرتنا به</b></span></button>`;
  }
  function sumHtml() {
    return (cfg.summary ? cfg.summary(d) : []).map(([a, b]) => `<div class="sr"><b>${a}</b><span>${b}</span></div>`).join('');
  }
  function updSummary() { const el = q('#pwsum'); if (el) el.innerHTML = sumHtml(); drawSvNav(); }
  function drawSurvey() {
    const y = q('#pwm').scrollTop, v = vis();
    q('#pwm').innerHTML = `<div class="svw">${v.map((s, k) => `<section class="sv" data-sv="${k}" data-key="${s.key}">${s.intro ? `<p class="svi">${s.intro}</p>` : ''}${s.body(d, st)}</section>`).join('')}<section class="sv" data-sv="${v.length}"><div class="qc"><h4 class="qt">هذا كل ما أخبرتنا به</h4><div class="sum" id="pwsum">${sumHtml()}</div></div></section></div>`;
    q('#pwm').scrollTop = y;
    pwBind(q('#pwm'), d, h);
    q('#pwm').querySelectorAll('.sv[data-key]').forEach((el, k) => { const s = v[k]; if (s.on) s.on(el, d, h, st); });
    drawSvNav(); drawFoot();
  }
  const svScroll = () => {
    const m = q('#pwm'), secs = [...m.querySelectorAll('.sv')]; if (!secs.length) return;
    const top = m.getBoundingClientRect().top; let cur = 0;
    secs.forEach((el, k) => { if (el.getBoundingClientRect().top - top <= 70) cur = k; });
    if (m.scrollTop + m.clientHeight >= m.scrollHeight - 4) cur = secs.length - 1;
    if (cur !== st.cur) { st.cur = cur; st.seen = Math.max(st.seen, cur); drawSvNav(); }
  };
  const svGo = (k) => { const el = q(`.sv[data-sv="${k}"]`); if (el) { const m = q('#pwm'); m.scrollTo({ top: el.offsetTop - m.offsetTop - 8, behavior: 'smooth' }); } };
  const svTouch = (e) => { const sec = e.target.closest && e.target.closest('.sv[data-key]'); if (sec) { st.touched.add(sec.dataset.key); drawSvNav(); } };
  q('#pwm').addEventListener('scroll', svScroll);
  q('#pwm').addEventListener('input', svTouch); q('#pwm').addEventListener('click', svTouch);
  q('#pwn').addEventListener('click', (e) => { const b = e.target.closest('[data-svgo]'); if (b) svGo(Number(b.dataset.svgo)); });

  function drawMain() { if (isSv()) drawSurvey(); else drawStep(); }
  function goTo(i) {
    if (i === st.i || i < 0 || i >= steps.length || !can(i)) return;
    if (i > st.i) { const err = steps[st.i].check && !isOff(st.i) ? steps[st.i].check(d) : null; if (err) return toast(err, true); }
    st.done.add(st.i); st.i = i; drawMain();
  }
  function next() {
    const last = lastIdx();
    const err = isOff(st.i) ? null : (steps[st.i].check ? steps[st.i].check(d) : null);
    if (err) return toast(err, true);
    if (st.i >= last) return save();
    st.done.add(st.i);
    let j = st.i + 1;
    while (st.guided && j < last && isOff(j)) { st.done.add(j); j++; }
    st.i = j; drawMain();
  }
  function save() {
    if (isSv()) {
      const v = vis();
      for (let k = 0; k < v.length; k++) { const err = secErr(v[k]); if (err) { svGo(k); return toast(err, true); } }
    } else {
      for (let i = 0; i < steps.length; i++) {
        const err = !isOff(i) && steps[i].check ? steps[i].check(d) : null;
        if (err) { st.i = i; drawMain(); return toast(err, true); }
      }
    }
    run(q('#pwsave').hidden ? q('#pwnext') : q('#pwsave'), async () => { await cfg.onSave(d); close(); toast('تم الحفظ'); cfg.done(); });
  }

  q('#pwx').onclick = tryClose; q('#pwcancel').onclick = tryClose;
  o.addEventListener('mousedown', (e) => { if (e.target === o) tryClose(); });
  q('#pwback').onclick = () => { if (st.i > 0) { let j = st.i - 1; while (st.guided && j > 0 && isOff(j)) j--; st.i = j; drawMain(); } };
  q('#pwnext').onclick = next; q('#pwsave').onclick = save;
  q('#pwhelp').onclick = () => { st.help = !st.help; drawFoot(); };
  if (q('#pwmode')) q('#pwmode').querySelectorAll('button').forEach((b) => (b.onclick = () => {
    const g = b.dataset.mode === 'guided'; if (g === st.guided) return;
    st.guided = g; if (!g) st.i = Math.min(st.i, steps.length - 1); q('#pwm').scrollTop = 0; drawMain();
  }));
  drawMain();
}
