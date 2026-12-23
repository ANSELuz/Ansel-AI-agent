// Helpers shared by the screens: document labels, small builders and links, the search over text fields, and grouping by day.
import { query, AppError } from './api.js';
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

// Codes (warehouse, row, supplier, product) are saved in capitals without spaces. People type them the way they say
// them ("B 1 qator"), so spaces and other marks become dashes: B-1-QATOR. A code that is already valid stays as it is.
// What cannot be turned into a code (Russian letters, for example) is refused here, in the reader's language.
export function codeOf(value, { sku = false } = {}) {
  const typed = String(value ?? '').trim();
  const valid = sku ? /^[A-Z0-9][A-Z0-9._-]*$/i : /^[A-Z0-9][A-Z0-9-]*$/i;
  if (!typed || valid.test(typed)) return typed.toUpperCase();
  const made = typed.replace(/['`´ʻʼ‘’]/g, '').replace(sku ? /[^\p{L}\p{N}._-]+/gu : /[^\p{L}\p{N}]+/gu, '-')
    .replace(/-{2,}/g, '-').replace(/^[._-]+|[._-]+$/g, '').toUpperCase();
  if (!valid.test(made)) throw new AppError('invalid_input', t("Kodda faqat lotin harflari va raqam bo'lsin, masalan: B-1."));
  return made;
}

// The name of a product or a supplier opens its page, with its history of who moved what.
export const productLink = (id, name, test) => el('a', { href: '#/product/' + encodeURIComponent(id), class: 'linkbtn', 'data-test': test }, name);
export const partnerLink = (id, name, test) => el('a', { href: '#/partner/' + encodeURIComponent(id), class: 'linkbtn', 'data-test': test }, name);
// The supplier that a receipt names; nothing when none was chosen.
export const partnerLine = (m) => (m.partner_id && m.doc_type === 'receipt'
  ? el('div', {}, el('small', {}, `${t("Ta'minotchi")}: `), partnerLink(m.partner_id, m.partner_name, 'move-partner'))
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
