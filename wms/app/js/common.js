// Helpers shared by the screens: document labels, small builders and links, the search over text fields, and grouping by day.
import { query } from './api.js';
import { el } from './ui.js';
import { t } from './i18n.js';

export function docLabel(type) {
  switch (type) {
    case 'receipt': return t('Kirim');
    case 'dispatch': return t('Chiqim');
    case 'transfer': return t("Ko'chirish");
    case 'adjustment': return t('Tuzatish');
    case 'opening': return t("Boshlang'ich qoldiq");
    default: return type;
  }
}

export const memo = {}; // filter state kept across re-renders of the same screen

export const loading = () => el('p', { class: 'muted', role: 'status' }, t('Yuklanmoqda…'));
export const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
export const stat = (value, label, cls = '') => el('div', { class: 'stat ' + cls }, el('b', {}, String(value)), el('span', {}, label));
export const badge = (text, cls) => el('span', { class: 'badge ' + cls }, text);
export const activeBadge = (active) => (active ? badge(t('Faol'), 'ok') : badge(t('Nofaol'), 'gray'));
export const title = (text, ...actions) => el('div', { class: 'toolbar' }, el('h1', { class: 'grow' }, text), actions);

// The name of a product, a customer or a supplier opens its page, with its history of who moved what.
export const productLink = (id, name, test) => el('a', { href: '#/product/' + encodeURIComponent(id), class: 'linkbtn', 'data-test': test }, name);
export const partnerLink = (id, name, test) => el('a', { href: '#/partner/' + encodeURIComponent(id), class: 'linkbtn', 'data-test': test }, name);
// Who a movement names: the supplier of a receipt or the customer of a dispatch. Nothing when none was chosen.
export const partnerLine = (m) => (m.partner_id
  ? el('div', {}, el('small', {}, `${m.doc_type === 'receipt' ? t("Ta'minotchi") : t('Mijoz')}: `), partnerLink(m.partner_id, m.partner_name, 'move-partner'))
  : null);

// Searches text fields with ilike and, when the term looks like a barcode, also matches it exactly.
export async function searchRows(relation, o) {
  const term = String(o.term || '').trim();
  const jobs = [];
  const exec = (filter) => query(relation, (q) => {
    let x = o.build ? o.build(q) : q;
    if (filter) x = filter(x);
    return x.order(o.orderBy, { ascending: true }).limit(o.limit || 500);
  });
  if (!term) jobs.push(exec(null));
  else {
    for (const f of o.textFields) jobs.push(exec((x) => x.ilike(f, `%${term}%`)));
    if (o.barcodeField && /^[0-9A-Za-z-]{4,}$/.test(term)) jobs.push(exec((x) => x.eq(o.barcodeField, term)));
  }
  const parts = await Promise.all(jobs);
  const seen = new Map();
  for (const list of parts) for (const r of list) seen.set(o.keyOf(r), r);
  return [...seen.values()];
}

// Rows grouped by the local day of their timestamp, newest day first (the rows arrive newest first).
export function groupByDay(rows, field = 'created_at') {
  const groups = new Map();
  for (const r of rows) {
    const d = new Date(r[field]);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()];
}

// 2026-12-18 -> 18.12.2026
export const dayTitle = (key) => { const [y, m, d] = key.split('-'); return `${d}.${m}.${y}`; };
