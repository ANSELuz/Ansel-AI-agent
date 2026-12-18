// Transactions: the stock documents by day (with the write-offs), and the QR labels with who made, changed, wrote off
// or deleted each one. Nothing is removed from these lists; a deleted label stays and shows who deleted it.
import { query, queryAll } from './api.js';
import { el, table, openDialog, errorBox, fmtQty, fmtDate, debounce } from './ui.js';
import { t } from './i18n.js';
import { memo, loading, title, badge, groupByDay, dayTitle, docLabel } from './common.js';
import { placeMap } from './catalog.js';

const KINDS = () => [
  ['all', t('Hammasi')], ['receipt', t('Kirim')], ['transfer', t("Ko'chirish")], ['adjustment', t('Tuzatish')],
  ['writeoff', t('Spisanie')], ['labels', t('QR yorliqlar')],
];

export async function ledgerView() {
  const st = memo.ledger ??= { kind: 'all', term: '' };
  const chipBox = el('div', { class: 'chips', role: 'group', 'aria-label': t('Tur') });
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    chipBox.replaceChildren(...KINDS().map(([key, label]) => el('button', { class: 'chip', type: 'button', 'data-kind': key,
      'aria-pressed': String(st.kind === key), onclick: () => { st.kind = key; load(); } }, label)));
    try {
      list.replaceChildren(st.kind === 'labels' ? await labelsList() : await docsList(st));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const search = el('input', { class: 'input grow', type: 'search', value: st.term, 'data-test': 'doc-search',
    placeholder: t('Hujjat raqami (masalan KIR-2026-000001)'),
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 300) });
  load();
  return el('section', {}, title(t('Tranzaksiyalar')), el('div', { class: 'toolbar' }, search), chipBox, list);
}

async function docsList(st) {
  const rows = await query('v_documents', (q) => {
    let x = q;
    if (st.kind === 'receipt' || st.kind === 'transfer' || st.kind === 'adjustment') x = x.eq('doc_type', st.kind);
    if (st.kind === 'writeoff') x = x.eq('doc_type', 'adjustment').ilike('reference', 'SPISANIE%');
    if (st.term.trim()) x = x.ilike('doc_no', `%${st.term.trim()}%`);
    return x.order('created_at', { ascending: false }).limit(300);
  });
  if (!rows.length) return el('div', { class: 'empty' }, t('Hujjat topilmadi'));
  return el('div', { 'data-test': 'doc-days' }, groupByDay(rows).map(([day, items]) =>
    el('section', { class: 'day' },
      el('h3', { class: 'day-title' }, dayTitle(day), el('span', { class: 'sub' }, ' · ' + items.length)),
      table([
        { label: t('Hujjat'), render: (r) => [el('b', {}, r.doc_no), el('span', { class: 'sub' }, fmtDate(r.created_at))] },
        { label: t('Turi'), render: (r) => (r.doc_type === 'adjustment' && String(r.reference || '').startsWith('SPISANIE') ? t('Spisanie') : docLabel(r.doc_type)) },
        { label: t('Hamkor / hujjat'), render: (r) => [r.partner_name || '—', el('span', { class: 'sub' }, r.reference || '')] },
        { label: t('Izoh'), render: (r) => r.note || '—' },
        { label: t('Kim'), render: (r) => r.created_by_name },
        { label: t('Qatorlar'), num: true, render: (r) => String(r.line_count) },
      ], items, {
        empty: t('Hujjat topilmadi'),
        rowProps: (r) => ({ class: 'clickable', 'data-test': 'doc-row', onclick: () => showDocument(r) }),
      }))));
}

// Who made the label, and what happened to it since.
function labelStatus(r) {
  if (r.deleted_at) return [badge(t('O‘chirilgan'), 'gray'), el('span', { class: 'sub' }, t('O‘chirdi: {who}', { who: r.deleted_by_name || '—' }))];
  if (r.status === 'written_off') {
    return [badge(t('Spisanie'), 'bad'),
      el('span', { class: 'sub' }, t('Spisdi: {who} · {reason}', { who: r.written_off_by_name || '—', reason: r.write_off_reason || '' }))];
  }
  return [badge(t('Faol'), 'ok')];
}

async function labelsList() {
  const [tags, products, places] = await Promise.all([
    query('qr_tags', (q) => q.order('created_at', { ascending: false }).limit(300)),
    queryAll('products', (q) => q.order('sku').order('id')),
    placeMap(),
  ]);
  if (!tags.length) return el('div', { class: 'empty' }, t('QR yorliq yo‘q'));
  const names = new Map(products.map((p) => [p.id, p.name]));
  return el('div', { 'data-test': 'label-days' }, groupByDay(tags).map(([day, items]) =>
    el('section', { class: 'day' },
      el('h3', { class: 'day-title' }, dayTitle(day), el('span', { class: 'sub' }, ' · ' + items.length)),
      table([
        { label: t('Vaqt'), render: (r) => fmtDate(r.created_at) },
        { label: t('Kod'), render: (r) => el('a', { href: '#/tag/' + encodeURIComponent(r.code), 'data-test': 'label-row-link' }, r.code) },
        { label: t('Tovar / joy'), render: (r) => [names.get(r.product_id) || '—', el('span', { class: 'sub' }, places.get(r.location_id) || '')] },
        { label: t('Miqdor'), num: true, render: (r) => fmtQty(r.qty) },
        { label: t('Holat'), render: (r) => labelStatus(r) },
        { label: t('Kim qo‘shdi'), render: (r) => r.created_by_name || '—' },
        { label: t('Oxirgi o‘zgartirgan'), render: (r) => r.updated_by_name || '—' },
      ], items, { empty: t('QR yorliq yo‘q') }))));
}

// One document with its lines: where each product went, and the balance after the line.
async function showDocument(doc) {
  const lines = await query('v_transactions', (q) => q.eq('document_id', doc.id).order('line_no', { ascending: true }).limit(500));
  openDialog({
    title: `${doc.doc_no} — ${docLabel(doc.doc_type)}`, wide: true, submitLabel: t('Yopish'),
    body: el('div', {},
      el('p', { class: 'muted' }, [fmtDate(doc.created_at), ' · ', doc.created_by_name, doc.partner_name ? ' · ' + doc.partner_name : '', doc.reference ? ' · ' + doc.reference : '']),
      doc.note ? el('p', {}, doc.note) : null,
      table([
        { label: t('Tovar'), render: (r) => [r.product_name, el('span', { class: 'sub' }, r.sku)] },
        { label: t('Joy'), render: (r) => `${r.warehouse_name} · ${r.location_code}` },
        { label: t('Miqdor'), num: true, render: (r) => el('b', { class: Number(r.qty) < 0 ? 'minus' : 'plus' }, (Number(r.qty) > 0 ? '+' : '') + fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: t('Qoldiq (keyin)'), num: true, render: (r) => fmtQty(r.balance_after) },
      ], lines, { empty: t('Qatorlar yo‘q') })),
    onSubmit: () => {},
  });
}
