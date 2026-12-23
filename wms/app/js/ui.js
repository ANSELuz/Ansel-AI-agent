// Small DOM helpers. Text always goes through textContent, never innerHTML, so data cannot inject markup.
import { describeError } from './api.js';
import { t } from './i18n.js';

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

export function field(label, control, hint) {
  return el('label', { class: 'field' }, el('span', {}, label), control, hint ? el('span', { class: 'sub' }, hint) : null);
}

export function selectEl(name, options, selected = '', props = {}) {
  return el('select', { name, class: 'input', ...props },
    options.map(([value, label]) => el('option', { value, selected: String(value) === String(selected) }, label)));
}

// Lower case without apostrophes, so "o‘tov", "o'tov" and "otov" are found alike.
const plain = (s) => String(s ?? '').toLowerCase().replace(/['`´ʻʼ‘’]/g, '');
const SHOWN = 10;

// A long list (the products) with a search box above it: typing shows the matching entries and a tap picks one.
// The list itself stays and keeps the value, so the form reads it as before.
//   words(value)  more text an entry can be found by (the barcode)
//   taken         entries that cannot be picked here, as [label, why, more text]
export function searchSelect(select, { words = () => '', taken = [] } = {}) {
  // data-nofocus: an opening dialog must not put the cursor here, or the phone's keyboard covers the form at once.
  const input = el('input', { class: 'input', type: 'search', placeholder: t('Qidirish: tovar nomi yoki kodi…'),
    'aria-label': t('Qidirish: tovar nomi yoki kodi…'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search',
    'data-nofocus': true, 'data-test': 'pick-search' });
  const hits = el('div', { class: 'pick-hits', hidden: true, 'data-test': 'pick-hits' });
  const matching = () => {
    const parts = plain(input.value).split(/\s+/).filter(Boolean);
    const has = (text) => { const low = plain(text); return parts.every((p) => low.includes(p)); };
    if (!parts.length) return { typed: false, open: [], closed: [] };
    return { typed: true,
      open: [...select.options].filter((o) => o.value && has(`${o.textContent} ${words(o.value)}`)),
      closed: taken.filter(([label, , more]) => has(`${label} ${more || ''}`)) };
  };
  const pick = (value) => {
    select.value = value;
    input.value = '';
    hits.hidden = true;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  input.addEventListener('input', () => {
    const { typed, open, closed } = matching();
    const appears = typed && hits.hidden;
    hits.replaceChildren(...[
      ...open.slice(0, SHOWN).map((o) => el('button', { type: 'button', onclick: () => pick(o.value) }, o.textContent)),
      ...closed.slice(0, 3).map(([label, why]) => el('p', { class: 'off' }, label, el('span', { class: 'sub' }, why))),
      open.length > SHOWN ? el('p', { class: 'off' }, t('Yana {n} ta bor. Aniqroq yozing.', { n: open.length - SHOWN })) : null,
      typed && !open.length && !closed.length ? el('p', { class: 'off' }, t('Bunday tovar topilmadi.')) : null,
    ].filter(Boolean));
    hits.hidden = !typed;
    if (appears) input.scrollIntoView({ block: 'start' }); // the matches stay above the phone's keyboard
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // the keyboard's search key must not send the form
    const { open } = matching();
    if (open.length === 1) pick(open[0].value);
    else input.blur(); // puts the keyboard away, so the matches can be seen
  });
  return el('div', { class: 'pick' }, input, hits, select);
}

export function fmtQty(n) {
  const x = Number(n) || 0;
  const [int, dec] = String(Math.abs(x)).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (x < 0 ? '−' : '') + grouped + (dec ? ',' + dec : '');
}

export function fmtMoney(n) {
  return fmtQty(Math.round(Number(n) || 0));
}

const pad = (n) => String(n).padStart(2, '0');
export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function table(cols, rows, { rowProps, empty = t("Ma'lumot yo'q") } = {}) {
  if (!rows.length) return el('div', { class: 'empty' }, empty);
  const head = el('thead', {}, el('tr', {}, cols.map((c) => el('th', { class: c.num ? 'num' : '' }, c.label))));
  const body = el('tbody', {}, rows.map((r) => el('tr', rowProps ? rowProps(r) : {},
    cols.map((c) => el('td', { class: c.num ? 'num' : '', 'data-label': c.label }, c.render(r))))));
  return el('div', { class: 'tablewrap' }, el('table', { class: 'grid' }, head, body));
}

export function toast(message, bad = false) {
  const node = document.getElementById('toast');
  node.textContent = message;
  node.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.className = 'toast'; }, 3600);
}

export function errorBox(err) {
  return el('div', { class: 'error', role: 'alert' }, typeof err === 'string' ? err : describeError(err));
}

// Opens a modal form. onSubmit(formData) may throw; the message is shown in the dialog and the dialog stays open.
export function openDialog({ title, body, submitLabel = t('Saqlash'), onSubmit, wide = false }) {
  const dlg = document.getElementById('dlg');
  const err = el('div', { class: 'error', role: 'alert', hidden: true });
  const submit = el('button', { type: 'submit', class: 'btn pri' }, submitLabel);
  const cancel = el('button', { type: 'button', class: 'btn ghost', onclick: () => dlg.close() }, t('Bekor qilish'));
  const form = el('form', { class: 'dlgform', novalidate: true, autocomplete: 'off' },
    el('h2', {}, title), body, err, el('div', { class: 'actions' }, cancel, submit));
  if (wide) dlg.style.width = 'min(980px, calc(100vw - 24px))';
  else dlg.style.width = '';
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    err.hidden = true;
    try {
      await onSubmit(new FormData(form), form);
      dlg.close();
    } catch (e2) {
      err.textContent = describeError(e2);
      err.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  dlg.replaceChildren(form);
  if (!dlg.open) dlg.showModal();
  const first = form.querySelector('input:not([data-nofocus]), select, textarea');
  if (first) first.focus();
  return form;
}

export function closeDialog() {
  const dlg = document.getElementById('dlg');
  if (dlg.open) dlg.close();
}

// Runs an async action on a button: disables it while running, so a double tap sends one request.
export async function busy(button, fn) {
  if (button.disabled) return;
  button.disabled = true;
  try { return await fn(); } finally { button.disabled = false; }
}

export function debounce(fn, ms = 250) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

// A dialog with ready content (the item card, a history): no form, the caller brings the buttons.
export function showSheet({ content, actions = null, wide = false }) {
  const dlg = document.getElementById('dlg');
  dlg.style.width = wide ? 'min(980px, calc(100vw - 24px))' : '';
  dlg.replaceChildren(el('div', { class: 'dlgcontent' }, content, actions));
  if (!dlg.open) dlg.showModal();
  return dlg;
}
