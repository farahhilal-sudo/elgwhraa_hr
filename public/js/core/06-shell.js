'use strict';
/* core/06-shell.js — الإطار العام: القائمة الجانبية والتنقل (go) و renderShell و boot وتغيير كلمة المرور والإشعارات، وسجل الصفحات PAGES */
// تثبيت التطبيق: في المتصفح بس (لو مثبّت فعلاً الزرار ما بيظهرش)
const IS_APP = document.documentElement.classList.contains('is-app');
let installEv = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; });
function installApp() {
  if (installEv) { installEv.prompt(); installEv.userChoice.finally(() => { installEv = null; }); return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  modal(`<h3>تثبيت التطبيق</h3><p>${ios ? 'من Safari: اضغط زرار المشاركة <b>⬆</b> ثم <b>إضافة إلى الشاشة الرئيسية</b>.' : 'من قائمة المتصفح (⋮): اختار <b>تثبيت التطبيق</b> أو <b>إضافة إلى الشاشة الرئيسية</b>.'}</p>
    <p class="muted small">بعد التثبيت افتحه من أيقونته على الشاشة، وهيظهر كتطبيق بشريط سفلي من غير شريط المتصفح.</p><div class="actions"><button class="btn" data-close>تمام</button></div>`);
}
// قائمة بمجموعات (زي الشاشة): عنصر مفرد أو مجموعة فيها عناصر فرعية
const ATT_TABS = [
  ['att_calendar', 'تقويم العمل', 'users'], ['attendance', 'سجل الحضور', 'clock'], ['att_penalties', 'الجزاءات', 'grid'], ['att_assign', 'التكليفات', 'clock'],
  ['att_taskrules', 'قواعد المهام', 'clock'], ['att_balance', 'سجل الرصيد', 'file'], ['att_open_in', 'تسجيلات الوصول المفتوحة', 'file'], ['att_checkins', 'تسجيلات الوصول', 'file'], ['att_open_shifts', 'الورديات المفتوحة', 'clock'], ['att_live', 'الخريطة المباشرة', 'pin'],
];
const MENU = [
  { id: 'dashboard', ic: 'grid', t: 'لوحة المعلومات', ok: () => has('dashboard.view') },
  { id: 'me', ic: 'user', t: 'حسابي', ok: () => !S.me.user.is_admin }, // المالك مش موظف: مفيش صفحة حسابي
  { g: 'emp', ic: 'users', t: 'الموظفون', items: [
    ['employees', 'الموظفون', () => has('employees.view'), 'users'], ['workgroups', 'مجموعات العمل', () => has('employees.view'), 'clock'],
    ['teams', 'فرق العمل', () => has('employees.view'), 'users'], ['emp_procedures', 'إجراءات الموظفين', () => has('employees.view'), 'user'],
    ['emp_docs', 'مستندات الموظفين', () => has('employees.view'), 'file'], ['org_chart', 'الهيكل التنظيمي', () => has('employees.view'), 'grid'],
    ['transfers_log', 'سجل النقل', () => has('employees.view'), 'file'], ['title_changes', 'تغيير المسمى الوظيفي', () => has('employees.view'), 'users'],
    ['suspension_log', 'سجل الإيقاف', () => has('employees.view'), 'file'], ['pending_suspensions', 'الإيقافات المعلقة', () => has('employees.view'), 'file'],
    ['permissions', 'الصلاحيات', () => S.me.user.is_admin, 'lock']] },
  { g: 'rq', ic: 'file', t: 'الطلبات', items: [
    ['requests', 'وارد', () => has('requests.view_all'), 'rq_in'], ['req_out', 'صادر', () => true, 'rq_out'], ['req_settings', 'الإعدادات', () => has('settings.manage'), 'rq_gear']] },
  { g: 'att', ic: 'clock', t: 'الحضور', items: [
    ['home', 'تسجيل الحضور', () => IS_APP, 'clock'], // تسجيل الحضور من التطبيق فقط (مفيش صفحة تسجيل في الويب)
    ...ATT_TABS.map(([k, l, ic]) => [k, l, () => has('attendance.view_all'), ic])] },
  { g: 'tk', ic: 'check', t: 'المهام', items: [['tasks', 'المهام', () => true, 'tk_list'], ['task_rules', 'قواعد التعيين', () => has('employees.view'), 'tk_rules']] },
  { g: 'pj', ic: 'case', t: 'المشاريع', items: [['projects', 'المشاريع', () => has('employees.view'), 'tk_list'], ['project_report', 'تقرير المشاريع', () => has('employees.view'), 'tk_rep']] },
  { g: 'hdoc', ic: 'file', t: 'مستندات الموارد البشرية', items: [['hd_requests', 'الطلبات', () => has('employees.view'), 'hd_doc'], ['hd_letters', 'الخطابات الصادرة', () => has('employees.view'), 'hd_doc'], ['hd_templates', 'القوالب', () => has('employees.view'), 'hd_tpl']] },
  { g: 'asset', ic: 'case', t: 'إدارة الأصول', items: [['as_assets', 'أصول الشركة', () => has('employees.view'), 'hd_box'], ['as_requests', 'طلبات الأصول', () => has('employees.view'), 'hd_box'], ['as_types', 'أنواع الأصول', () => has('employees.view'), 'hd_box'], ['as_locations', 'مكان التخزين', () => has('employees.view'), 'hd_box'], ['as_scrap', 'الأصول الخردة', () => has('employees.view'), 'hd_box'], ['as_log', 'سجل الأصول', () => has('employees.view'), 'hd_box']] },
  { g: 'fin', ic: 'wallet', t: 'المالية', items: [
    ['payroll', 'المرتبات', () => has('payroll.view'), 'dollar'], ['bonuses', 'المكافآت', () => has('payroll.view'), 'gift'], ['deductions', 'الخصومات', () => has('payroll.view'), 'shield'], ['tiers', 'سياسة الخصومات', () => has('settings.manage'), 'timer'], ['loans', 'قروض', () => has('payroll.view'), 'wallet']] },
  { id: 'reports', ic: 'chart', t: 'التقارير', ok: () => has('reports.view') },
  { g: 'set', ic: 'sliders', t: 'الإعدادات', items: [
    ['set_company', 'شركة', () => has('settings.manage'), 'building'], ['set_attendance', 'الحضور', () => has('settings.manage'), 'clock'],
    ['set_finance', 'المالية', () => has('settings.manage'), 'wallet'], ['set_documents', 'المستندات', () => has('settings.manage'), 'file'],
    ['set_automation', 'قواعد أتمتة النظام', () => has('settings.manage')], ['set_overrides', 'قواعد تجاوز الإشعارات', () => has('settings.manage')],
    ['set_misc', 'إعدادات متنوعة', () => has('settings.manage'), 'sliders']] },
];
const menuVisible = () => MENU.map((m) => (m.g ? { ...m, items: m.items.filter((i) => i[2]()) } : m)).filter((m) => (m.g ? m.items.length : m.ok()));
const allPages = () => [...menuVisible().flatMap((m) => (m.g ? m.items.map((i) => i[0]) : [m.id])), ...(has('requests.view_all') ? ['requests_classic'] : [])];
/* زرار الرجوع: يرجع خطوة جوه الموقع ومايخرجش منه (أول مدخل في التاريخ = حارس بنرجّع منه لنفس الصفحة) */
let _navInit = false;
function navInit() {
  if (_navInit) return; _navInit = true;
  try {
    history.replaceState({ base: true }, '');
    history.pushState({ p: S.page || 'home' }, '');
    window.addEventListener('popstate', (e) => {
      const st = e.state || {};
      if (st.p && st.p !== S.page) { S.empProfileId = null; S.page = st.p; S.q = ''; renderShell(); window.scrollTo(0, 0); }
      else if (!st.p) history.pushState({ p: S.page || 'home' }, ''); // وصلنا للحارس: خليك في الموقع
    });
  } catch { /* تجاهل */ }
}
function go(page, opts = {}) {
  navInit();
  if (page !== S.page) { try { history.pushState({ p: page }, ''); } catch { /* تجاهل */ } }
  S.empProfileId = null; S.page = page; if (opts.tab) S.metab = opts.tab; S.q = opts.q || ''; renderShell(); window.scrollTo(0, 0);
}
function menuHtml(sheet) {
  return menuVisible().map((m) => {
    if (!m.g) return `<button class="navi ${m.id === S.page ? 'on' : ''}" data-p="${m.id}">${ico(m.ic)}<span>${m.t}</span></button>`;
    // مجموعة واحدة بس مفتوحة (اللي فيها الصفحة الحالية)، وباقي المجموعات بتتقفل لما تفتح غيرها
    const has_on = m.items.some((i) => i[0] === S.page), open = sheet || has_on;
    return `<div class="navgrp ${open ? 'open' : ''} ${has_on ? 'cur' : ''}"><button class="navi navg" data-g="${m.g}" data-first="${m.items[0][0]}">${ico(m.ic)}<span>${m.t}</span>${ico('chev', 'chev')}</button>
      <div class="sub">${m.items.map((i) => `<button class="navi sm ${i[0] === S.page ? 'on' : ''}" data-p="${i[0]}">${i[3] ? ico(i[3]) : ''}<span>${i[1]}</span></button>`).join('')}</div></div>`;
  }).join('');
}
function menuSheet() {
  const o = modal(`<h3>القائمة</h3><nav class="nav sheetnav">${menuHtml(true)}</nav>
    <div class="row" style="margin-top:14px"><button class="btn alt" id="spw" style="flex:1">${ico('lock')} كلمة المرور</button><button class="btn alt" id="slo" style="flex:1">${ico('logout')} خروج</button></div>
    ${IS_APP ? '' : `<button class="btn alt" id="sin" style="width:100%;margin-top:8px">${ico('download')} تثبيت التطبيق</button>`}`);
  o.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => { o.close(); go(b.dataset.p); }));
  $('#spw', o).onclick = () => { o.close(); changePassword(); };
  $('#slo', o).onclick = () => { o.close(); logout(); };
  if ($('#sin', o)) $('#sin', o).onclick = () => { o.close(); installApp(); };
}
function renderShell() {
  S.open = S.open || {};
  if (!allPages().includes(S.page) && !(IS_APP && (S.page === 'menu' || S.page === 'dashboard' || (typeof APP_PAGES !== 'undefined' && APP_PAGES.includes(S.page))))) S.page = IS_APP ? 'home' : (allPages().includes('dashboard') ? 'dashboard' : allPages()[0] || 'me'); // الويب مفيهوش صفحة تسجيل حضور
  S.pg = {};
  const u = S.me.user, canSearch = has('employees.view');
  // التطبيق (الشكل المرجعي): الجدول · لوحة المعلومات · طلباتي · القائمة. الموقع زي ما هو.
  const third = IS_APP ? (has('employees.view') ? ['employees', t('Employees'), 'b_team'] : ['a_requests', t('My Requests'), 'b_req']) : has('employees.view') ? ['employees', 'الموظفون', 'b_team'] : ['me:attendance', 'سجل', 'b_clock'];
  const bnav = IS_APP ? [['home', t('Schedule'), 'b_sched'], ['dashboard', t('Dashboard'), 'b_dash'], null, third, ['menu', t('Menu'), 'b_menu']]
    : [['home', 'الجدول', 'b_sched'], ['dashboard', 'لوحة المعلومات', 'b_dash'], null, third, ['menu', 'القائمة', 'b_menu']];
  const isOn = (k) => (k === 'menu' ? !['home', 'dashboard', third[0] === 'employees' ? 'employees' : third[0] === 'a_requests' ? 'a_requests' : 'me'].includes(S.page) : (k === S.page || (k === 'me:attendance' && S.page === 'me')));
  $('#app').innerHTML = `<div class="shell">
    <header class="topbar">
      <button class="iconbtn hmb" id="hmb" aria-label="القائمة">${ico('menu')}</button>
      <div class="brand"><img src="/logo.png" alt=""><span>GWHRAA HR</span></div>
      ${canSearch ? `<form class="search" id="srch">${ico('search')}<input id="sq" placeholder="ابحث عن موظف بالاسم أو اسم المستخدم أو الهاتف..." autocomplete="off"></form>` : '<div class="grow"></div>'}
      <div class="chip" id="cdate">${ico('calendar')}<span dir="ltr"></span></div>
      <div class="chip" id="cclk">${ico('clock')}<span dir="ltr">--:--:--</span></div>
      <button class="iconbtn" id="bell">${ico('bell')}${S.me.unread ? `<span class="dot">${S.me.unread}</span>` : ''}</button>
      <div class="usermenu"><button class="chip userchip" id="um"><span class="avatar sm">${esc(initials(u.name))}</span><span class="uname">${esc(u.name)}</span>${ico('chev')}</button>
        <div class="dropdown" id="umd" hidden>${IS_APP ? '' : `<button id="inst">${ico('download')} تثبيت التطبيق</button>`}<button id="pw">${ico('lock')} تغيير كلمة المرور</button><button id="lo">${ico('logout')} تسجيل الخروج</button></div></div>
    </header>
    <aside class="side"><div class="side-head">${ico('menu')}<span>القائمة</span></div><nav class="nav" id="nav">${menuHtml(false)}</nav></aside>
    ${IS_APP ? appHeader() : `<header class="mtop"><div class="avatar big">${esc(initials(u.name))}</div>
      <div class="info"><b>${esc(u.name)}</b><span>${esc(u.job_title || (u.is_admin ? 'مدير النظام' : 'موظف'))}</span><span>${esc(u.department || '')}</span></div>
      <button class="iconbtn" id="mbell">${ico('bell')}${S.me.unread ? `<span class="dot">${S.me.unread}</span>` : ''}</button></header>`}
    <main class="content" id="view"></main>
    <nav class="bottom"><div class="bbg" aria-hidden="true"><i></i><svg viewBox="0 0 128 66" preserveAspectRatio="none"><path d="M0 0C26 0 30 31 64 31S102 0 128 0V66H0z"/></svg><i></i></div>${bnav.map((n) => (n ? `<button data-b="${n[0]}" class="${isOn(n[0]) ? 'on' : ''}"><span class="bi">${fi(n[2])}</span><span>${n[1]}</span></button>` : '<span class="gap"></span>')).join('')}
      <button class="fab" id="fab" aria-label="+">${fi('plus')}</button></nav>
  </div>`;
  const bind = (root) => {
    root.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => go(b.dataset.p)));
    // الضغط على المجموعة بيفتح أول صفحة فيها على طول (والتابات اللي جوه الصفحة بتختار منها)، والمجموعة اللي كانت مفتوحة بتتقفل
    root.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => {
      const first = b.dataset.first;
      if (!first || (b.parentElement.classList.contains('cur') && S.page === first)) return;
      if (first === 'employees') S.emptab = 'list';
      go(first);
    }));
  };
  bind($('#nav'));
  document.querySelectorAll('.bottom [data-b]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.b;
    if (k === 'menu') { if (IS_APP) go('menu'); else menuSheet(); } else if (k === 'me:attendance') go('me', { tab: 'attendance' }); else { if (k === 'employees') S.emptab = 'list'; go(k); }
  }));
  $('#fab').onclick = quickSheet;
  if ($('#hmb')) $('#hmb').onclick = menuSheet;
  if ($('#inst')) $('#inst').onclick = installApp;
  $('#bell').onclick = showNotes; if ($('#mbell')) $('#mbell').onclick = showNotes;
  if (IS_APP) bindAppHeader();
  // زر عائم لإضافة موظف جديد (الويب فقط، لمن عنده صلاحية إدارة الموظفين)
  if (!IS_APP && has('employees.manage') && !$('#efab')) {
    const fb = document.createElement('button'); fb.id = 'efab'; fb.className = 'efab'; fb.type = 'button'; fb.title = 'إضافة موظف جديد'; fb.setAttribute('aria-label', 'إضافة موظف جديد');
    fb.innerHTML = `${ico('user')}<span class="efp">＋</span><span class="eft">موظف جديد</span>`;
    fb.onclick = () => empForm(null, () => { if (S.page === 'employees') go('employees'); else toast('تمت إضافة الموظف'); });
    document.body.appendChild(fb);
  }
  $('#um').onclick = (e) => { e.stopPropagation(); $('#umd').hidden = !$('#umd').hidden; };
  document.onclick = () => { const d = $('#umd'); if (d) d.hidden = true; };
  $('#lo').onclick = () => logout(); $('#pw').onclick = changePassword;
  if ($('#srch')) $('#srch').onsubmit = (e) => { e.preventDefault(); go('employees', { q: $('#sq').value.trim() }); };
  const tick = () => {
    const c = $('#cclk span'); if (!c) return clearInterval(renderShell.t);
    const n = new Date();
    c.textContent = n.toLocaleTimeString('en-US', { timeZone: TZ });
    $('#cdate span').textContent = n.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ }).replace(/,/g, '');
  };
  tick(); clearInterval(renderShell.t); renderShell.t = setInterval(tick, 1000);
  if (!S.me.user.is_admin && !window.__faceWarm) { window.__faceWarm = 1; setTimeout(() => loadFace().catch(() => {}), 2500); }
  (PAGES[S.page] || PAGES.home)($('#view'));
}
async function boot() {
  try {
    // الطلبين مع بعض (كانوا ورا بعض): التحميل الأول أسرع
    const [meta, me] = await Promise.all([S.meta || api('/meta'), api('/me')]);
    S.meta = meta; S.me = me;
  } catch { return renderLogin(); }
  if (S.me.user.must_change) return forcePassword();
  renderShell();
  liveTrack();
}
function forcePassword() {
  $('#app').innerHTML = `<div class="login"><form class="card" id="pf">
    <h2 style="margin-bottom:6px">اختار كلمة مرور جديدة</h2>
    <p class="muted" style="margin:0 0 14px">لازم تغيّر كلمة المرور المؤقتة قبل ما تكمل.</p>
    <div class="grid"><label class="f">كلمة المرور الجديدة (6 أحرف على الأقل)<input name="n" type="password" minlength="6" required autocomplete="new-password"></label>
    <button class="btn big" style="font-size:16px;padding:12px">حفظ ومتابعة</button></div></form></div>`;
  $('#pf').onsubmit = (e) => { e.preventDefault(); run($('button', e.target), async () => { const r = await api('/me/password', 'POST', { new_password: e.target.n.value }); if (r.token) { S.token = r.token; localStorage.setItem('tk', r.token); } await boot(); }); };
}
function changePassword() {
  const o = modal(`<h3>تغيير كلمة المرور</h3><form class="grid" id="cp">
    <label class="f">الحالية<input name="o" type="password" required></label>
    <label class="f">الجديدة<input name="n" type="password" minlength="6" required></label>
    <div class="actions"><button type="button" class="btn alt" data-close>إلغاء</button><button class="btn">حفظ</button></div></form>`);
  $('#cp', o).onsubmit = (e) => { e.preventDefault(); run($('.btn:not(.alt)', e.target), async () => { const r = await api('/me/password', 'POST', { old_password: e.target.o.value, new_password: e.target.n.value }); if (r.token) { S.token = r.token; localStorage.setItem('tk', r.token); } o.close(); toast('تم تغيير كلمة المرور'); }); };
}
// الإشعار يودّي للصفحة المطلوبة: بنستنتج الوجهة من نوع/نص الإشعار، ولو الصفحة مش متاحة للمستخدم مفيش تنقّل
function noteTarget(n) {
  const x = String((n && n.text) || ''), mgr = has('requests.view_all'), pages = allPages(), has_ = (id) => pages.includes(id) || (IS_APP && typeof APP_PAGES !== 'undefined' && APP_PAGES.includes(id));
  let r = null;
  if (/طلب مستند جديد/.test(x)) r = ['hd_requests'];
  else if (/طلب أصل جديد/.test(x)) r = ['as_requests'];
  else if (/طلب إنشاء حساب/.test(x)) r = ['employees', null, 'pending'];
  else if (/استعادة كلمة المرور/.test(x)) r = ['employees', null, 'resets'];
  else if (/طلب جديد|وقت إضافي تلقائي|طلب جزاء تلقائي|بانتظار موافقتك|محتاج موافقتك/.test(x)) r = [mgr ? 'requests' : (IS_APP ? 'a_requests' : 'req_out')];
  else if (/تم (قبول|رفض) طلبك|نيابةً عنك|تم (إصدار|رفض) .*(مستند|خطاب)|الموافقة على طلب الأصل|رفض طلب الأصل/.test(x)) r = [IS_APP ? 'a_requests' : (/أصل/.test(x) ? 'as_requests' : /مستند|خطاب/.test(x) ? 'hd_letters' : 'req_out')];
  else if (/مهمة/.test(x) || (n && n.cat === 'task')) r = ['tasks'];
  else if (/تسليمك أصل/.test(x)) r = ['as_assets'];
  else if (/تم صرف مرتب/.test(x)) r = [IS_APP ? 'a_payroll' : 'me', { tab: 'payroll' }];
  else if (/تمت إضافة (مكافأة|جزاء|خصم)/.test(x)) r = [IS_APP ? 'a_adjust' : 'me', { tab: 'payroll' }];
  else if (/بصمة الوجه|قبول حسابك/.test(x)) r = ['home'];
  if (!r) return null;
  if (r[0] === 'me' && !has_('me')) return null;
  return has_(r[0]) ? r : null;
}
function noteGo(n, after) {
  const t = noteTarget(n); if (!t) return false;
  if (after) after();
  if (t[2]) S.emptab = t[2];
  go(t[0], t[1] || undefined);
  return true;
}
async function showNotes() {
  const rows = await api('/notifications');
  const nm = modal(`<h3>الإشعارات</h3><div class="notes">${rows.length ? rows.map((n, i) => `<div class="note ${n.read ? '' : 'new'} ${noteTarget(n) ? 'go' : ''}" data-ni="${i}">${esc(n.text)}<div class="muted small">${esc(n.created_at)} UTC</div></div>`).join('') : '<div class="empty">لا توجد إشعارات</div>'}</div>
    <div class="actions"><button class="btn" data-close>إغلاق</button></div>`);
  nm.querySelectorAll('.note.go').forEach((el) => (el.onclick = () => noteGo(rows[Number(el.dataset.ni)], () => nm.close())));
  if (S.me.unread) { await api('/notifications/read', 'POST'); S.me.unread = 0; document.querySelectorAll('#bell .dot, #abell .dot, #mbell .dot').forEach((d) => d.remove()); }
}

/* ====== الصفحات ====== */
const PAGES = {};
window.addEventListener('load', () => setTimeout(navInit, 0));