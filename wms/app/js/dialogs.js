// Dialogs that change stock or places. Shared by the warehouse workspace and the administration screens.
// Every change goes through a public.* function; the forms only collect the values and show the server's answer.
import { rpc, queryAll, describeError, AppError } from './api.js';
import { el, field, selectEl, openDialog, toast, fmtQty, debounce } from './ui.js';
import { t } from './i18n.js';

export function warehouseDialog(w, done) {
  const v = (k, d = '') => (w && w[k] !== null && w[k] !== undefined ? w[k] : d);
  openDialog({
    title: w ? t('Skladni tahrirlash') : t('Yangi sklad'),
    body: el('div', { class: 'grid2' },
      field(t('Kod *'), el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 20, required: true })),
      field(t('Nomi *'), el('input', { class: 'input', name: 'name', value: v('name'), maxlength: 120, required: true })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' ' + t('Faol'))),
    onSubmit: async (fd) => {
      await rpc('save_warehouse', { p_id: w ? w.id : null, p_expected_version: w ? w.version : null,
        p_data: { code: fd.get('code'), name: fd.get('name'), active: fd.has('active') } });
      toast(t('Sklad saqlandi'));
      await done();
    },
  });
}

// A place (joy, row or rack) inside a warehouse. Stock is never typed here: it arrives through documents.
export function locationDialog(l, warehouses, selectedWh, done) {
  const v = (k, d = '') => (l && l[k] !== null && l[k] !== undefined ? l[k] : d);
  openDialog({
    title: l ? t('Joyni tahrirlash') : t('Yangi joy (qator)'),
    body: el('div', { class: 'grid2' },
      field(t('Sklad *'), selectEl('warehouse_id', warehouses.map((w) => [w.id, w.name]), v('warehouse_id', selectedWh))),
      field(t('Kod *'), el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 30, required: true, placeholder: t('masalan A-01') })),
      field(t('Nomi'), el('input', { class: 'input span2', name: 'name', value: v('name'), maxlength: 120 })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' ' + t('Faol'))),
    onSubmit: async (fd) => {
      await rpc('save_location', { p_id: l ? l.id : null, p_expected_version: l ? l.version : null,
        p_data: { warehouse_id: fd.get('warehouse_id'), code: fd.get('code'), name: fd.get('name') || '', active: fd.has('active') } });
      toast(t('Joy saqlandi'));
      await done();
    },
  });
}

// Posts a stock document. The same content after a failed try keeps its key, so goods are never moved twice.
export function stockPoster() {
  let key = crypto.randomUUID();
  let last = null;
  return (body) => {
    const next = JSON.stringify(body);
    if (next !== last) { last = next; key = crypto.randomUUID(); }
    return rpc('post_stock_document', { ...body, p_idempotency_key: key });
  };
}

// Puts a product into one place. It is a receipt, so it is posted like every other movement and stays in the history.
export function addToLocationDialog(loc, done) {
  const optionFor = (p) => el('option', { value: p.id }, `${p.sku} · ${p.name}`);
  const noneOption = () => el('option', { value: '' }, t('— tovar —'));
  const products = [];
  const list = el('select', { name: 'product_id', class: 'input', 'aria-label': t('Tovar'), 'data-test': 'add-product-select' }, noneOption());
  // Narrows the list to the search text. It also runs when the products arrive, so text typed earlier still applies.
  const applyFilter = () => {
    const term = search.value.trim().toLowerCase();
    const hits = term ? products.filter((p) => [p.name, p.sku, p.barcode].some((x) => String(x || '').toLowerCase().includes(term))) : products;
    list.replaceChildren(noneOption(), ...hits.map(optionFor));
    if (hits.length === 1) list.value = hits[0].id;
  };
  const search = el('input', { class: 'input', type: 'search', autocomplete: 'off', placeholder: t('Nomi, SKU yoki shtrix-kod'), 'data-test': 'add-product-search',
    oninput: debounce(applyFilter, 150) });
  const qty = el('input', { class: 'input', name: 'qty', type: 'number', inputmode: 'decimal', step: 'any', min: '0', placeholder: t('Miqdor'), 'data-test': 'add-qty' });
  const note = el('input', { class: 'input', name: 'note', maxlength: 500, placeholder: t('Izoh (ixtiyoriy)') });
  const post = stockPoster();
  openDialog({
    title: t('Joyga tovar qo‘shish: {code}', { code: loc.code }),
    submitLabel: t('Kirim qilish'),
    body: el('div', { class: 'grid2' },
      field(t('Qidirish'), search),
      field(t('Tovar *'), list),
      field(t('Miqdor *'), qty),
      field(t('Izoh'), note)),
    onSubmit: async (fd) => {
      const pid = fd.get('product_id');
      if (!pid) throw new AppError('invalid_input', t('Tovarni tanlang.'));
      const q = Number(String(fd.get('qty') || '').replace(',', '.'));
      if (!Number.isFinite(q) || q <= 0) throw new AppError('invalid_input', t("Miqdor 0 dan katta bo'lishi kerak."));
      const res = await post({ p_doc_type: 'receipt', p_lines: [{ product_id: pid, location_id: loc.id, qty: q }],
        p_partner_id: null, p_reference: '', p_note: String(fd.get('note') || '').trim() });
      toast(res.status === 'duplicate' ? t('Bu hujjat allaqachon saqlangan: {doc}', { doc: res.doc_no }) : t('Saqlandi: {doc}', { doc: res.doc_no }));
      await done();
    },
  });
  // The product list is loaded once the dialog is open; the search narrows it.
  queryAll('products', (q) => q.eq('active', true).order('sku').order('id')).then((all) => {
    products.push(...all);
    applyFilter();
  }).catch((e) => toast(describeError(e), true));
}

// Takes a product out of one place. It is a dispatch document: the form shows what is there, and the server checks it again.
export function takeFromRowDialog(row, item, done) {
  const post = stockPoster();
  const onHand = Number(item.qty);
  const qty = el('input', { class: 'input', name: 'qty', type: 'number', inputmode: 'decimal', step: 'any', min: '0', placeholder: t('Miqdor'), 'data-test': 'take-qty' });
  const note = el('input', { class: 'input', name: 'note', maxlength: 500, placeholder: t('Izoh (ixtiyoriy)') });
  openDialog({
    title: t('Joydan olish: {code}', { code: row.code }),
    submitLabel: t('Olish'),
    body: el('div', { class: 'grid2' },
      el('p', { class: 'span2' }, el('b', {}, item.product_name), ' · ', el('span', { class: 'sub' }, item.sku)),
      el('p', { class: 'span2 muted', 'data-test': 'take-available' }, t('Joyda bor: {qty} {unit}', { qty: fmtQty(onHand), unit: item.unit_code })),
      field(t('Miqdor *'), qty),
      field(t('Izoh'), note)),
    onSubmit: async (fd) => {
      const q = Number(String(fd.get('qty') || '').replace(',', '.'));
      if (!Number.isFinite(q) || q <= 0) throw new AppError('invalid_input', t("Miqdor 0 dan katta bo'lishi kerak."));
      if (q > onHand) throw new AppError('invalid_input', t('Joyda faqat {qty} {unit} bor.', { qty: fmtQty(onHand), unit: item.unit_code }));
      const res = await post({ p_doc_type: 'dispatch', p_lines: [{ product_id: item.product_id, location_id: row.id, qty: q }],
        p_partner_id: null, p_reference: '', p_note: String(fd.get('note') || '').trim() });
      toast(res.status === 'duplicate' ? t('Bu hujjat allaqachon saqlangan: {doc}', { doc: res.doc_no }) : t('Saqlandi: {doc}', { doc: res.doc_no }));
      await done();
    },
  });
}
