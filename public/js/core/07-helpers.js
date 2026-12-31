'use strict';
/* core/07-helpers.js — دوال مشتركة بين الصفحات: ساعات وتواريخ (fmt12/addDays/dmy/clock12) وقايمة منسدلة popMenu */
const fmt12 = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return `${String(h % 12 || 12).padStart(2, '0')}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'م' : 'ص'}`; };
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const timeAr = (iso) => (iso ? new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: TZ }) : '');
// عدد الأيام اللي بيتقسم عليها المرتب لحساب «أجر اليوم» (من الإعدادات ← المالية ← احتساب المرتب): عدد أيام الشهر الحالي أو رقم ثابت
const wageDaysFor = (st, d = new Date()) => (st && st.wage_days_mode === 'fixed' ? Number(st.wage_days_fixed) || 30 : new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
const dmy = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '—');
const dmyDash = (d) => `${new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
const clock12 = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ }) : '');
/* قائمة منسدلة صغيرة (زي قائمة ⋯ في الشاشة) */
function popMenu(btn, items) {
  document.querySelectorAll('.pmenu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'pmenu';
  m.innerHTML = items.map((it, i) => `<button data-i="${i}" class="${it.cls || ''}">${ico(it.ic)}<span>${it.t}</span></button>`).join('');
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  const top = r.bottom + 6 + m.offsetHeight > innerHeight ? r.top - 6 - m.offsetHeight : r.bottom + 6;
  m.style.top = Math.max(8, top) + 'px';
  m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  const close = () => { m.remove(); document.removeEventListener('click', close, true); window.removeEventListener('scroll', close, true); };
  m.querySelectorAll('button').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); close(); items[Number(b.dataset.i)].fn(); }));
  setTimeout(() => { document.addEventListener('click', close, true); window.addEventListener('scroll', close, true); });
}
/* زرار «اضف تصفيه»: قايمة بمربعات اختيار بتظهر/تخفي الفلاتر. items = [المفتاح, الاسم, سبب القفل (اختياري)] */
const filterMenu = (items, show, country = []) => {
  const row = ([k, l, off]) => `<label class="pfm-ck ${off ? 'off' : ''}" ${off ? `title="${off}"` : ''}><span>${l}</span><input type="checkbox" data-show="${k}" ${show[k] && !off ? 'checked' : ''} ${off ? 'disabled' : ''}><i></i></label>`;
  return `<div class="pfm-wrap"><button class="pfm-btn" type="button" aria-expanded="false"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg><span>اضف تصفيه</span><b></b></button><div class="pfm" hidden>${items.map(row).join('')}${country.length ? `<div class="pfm-h">حقول ذات صلة بالدولة</div>${country.map(row).join('')}` : ''}</div></div>`;
};
// لو القايمة هتخرج بره الشاشة من ناحية الشمال بنقلبها الناحية التانية
function openFilterMenu(menu) {
  menu.hidden = false; menu.style.insetInlineStart = menu.style.insetInlineEnd = '';
  if (menu.getBoundingClientRect().left < 8) { menu.style.insetInlineStart = 'auto'; menu.style.insetInlineEnd = '0'; }
}
// إظهار/إخفاء عناصر data-w حسب الاختيار. onToggle(المفتاح, ظاهر) بيصفّر قيمة الفلتر المخفي
function bindFilterMenu(root, show, onToggle) {
  const btn = root.querySelector('.pfm-btn'), menu = root.querySelector('.pfm');
  btn.onclick = () => { if (menu.hidden) openFilterMenu(menu); else menu.hidden = true; btn.setAttribute('aria-expanded', !menu.hidden); };
  menu.querySelectorAll('[data-show]').forEach((c) => (c.onchange = () => {
    const k = c.dataset.show; show[k] = c.checked;
    root.querySelectorAll(`[data-w="${k}"]`).forEach((el) => (el.hidden = !c.checked));
    onToggle(k, c.checked);
  }));
}
const filterWrap = (show, k, html) => html.replace(/^<(\w+) /, `<$1 data-w="${k}" ${show[k] ? '' : 'hidden '}`);
document.addEventListener('click', (e) => document.querySelectorAll('.pfm:not([hidden])').forEach((m) => { if (!m.parentElement.contains(e.target)) m.hidden = true; }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.pfm').forEach((m) => (m.hidden = true)); });

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
