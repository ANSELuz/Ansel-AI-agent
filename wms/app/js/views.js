// Screens. Each screen returns a DOM node. Reads come from views and tables; writes only from public.* functions.
// Every text the user sees goes through t() (see i18n.js), so the Uzbek and Russian screens share one code path.
import { rpc, query, queryAll, describeError, AppError } from './api.js';
import { el, field, selectEl, table, openDialog, toast, fmtQty, fmtMoney, fmtDate, errorBox, busy, debounce } from './ui.js';
import { t } from './i18n.js';

export const LEVEL = { viewer: 0, operator: 1, manager: 2, admin: 3 };
export const can = (role, min) => (LEVEL[role] ?? -1) >= LEVEL[min];
const ROLES = ['admin', 'manager', 'operator', 'viewer'];

export function roleLabel(r) {
  switch (r) {
    case 'admin': return t('Administrator');
    case 'manager': return t('Menejer');
    case 'operator': return t('Operator');
    case 'viewer': return t("Ko'ruvchi");
    default: return r;
  }
}

function docLabel(type) {
  switch (type) {
    case 'receipt': return t('Kirim');
    case 'dispatch': return t('Chiqim');
    case 'transfer': return t("Ko'chirish");
    case 'adjustment': return t('Tuzatish');
    case 'opening': return t("Boshlang'ich qoldiq");
    default: return type;
  }
}

const memo = {}; // filter state kept across re-renders of the same screen

const loading = () => el('p', { class: 'muted', role: 'status' }, t('Yuklanmoqda…'));
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const stat = (value, label, cls = '') => el('div', { class: 'stat ' + cls }, el('b', {}, String(value)), el('span', {}, label));
const badge = (text, cls) => el('span', { class: 'badge ' + cls }, text);
const activeBadge = (active) => (active ? badge(t('Faol'), 'ok') : badge(t('Nofaol'), 'gray'));
const title = (text, ...actions) => el('div', { class: 'toolbar' }, el('h1', { class: 'grow' }, text), actions);

// Searches text fields with ilike and, when the term looks like a barcode, also matches it exactly.
async function searchRows(relation, o) {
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

// ---------- dashboard ----------
async function dashboard() {
  const [products, stock, todayDocs, recent] = await Promise.all([
    queryAll('products', (q) => q.eq('active', true).order('id')),
    queryAll('v_stock', (q) => q.order('product_id').order('location_id')),
    queryAll('v_documents', (q) => q.gte('created_at', startOfToday()).order('id')),
    query('v_documents', (q) => q.order('created_at', { ascending: false }).limit(8)),
  ]);
  const totals = new Map();
  for (const r of stock) totals.set(r.product_id, (totals.get(r.product_id) || 0) + Number(r.qty));
  const low = products
    .filter((p) => Number(p.min_stock) > 0 && (totals.get(p.id) || 0) <= Number(p.min_stock))
    .map((p) => ({ ...p, total: totals.get(p.id) || 0 }));
  return el('section', {},
    title(t('Bosh sahifa')),
    el('div', { class: 'stats' },
      stat(products.length, t('Faol tovarlar')),
      stat(todayDocs.length, t('Bugungi hujjatlar')),
      stat(low.length, t('Kam qolgan tovarlar'), low.length ? 'warn' : ''),
      stat(stock.filter((r) => Number(r.qty) > 0).length, t("Qoldig'i bor joylar"))),
    el('h2', {}, t('Minimal qoldiqdan kam tovarlar')),
    table([
      { label: t('Tovar'), render: (r) => [r.name, el('span', { class: 'sub' }, r.sku)] },
      { label: t('Jami qoldiq'), num: true, render: (r) => fmtQty(r.total) + ' ' + r.unit_code },
      { label: t('Minimal'), num: true, render: (r) => fmtQty(r.min_stock) },
      { label: t('Holat'), render: (r) => (r.total <= 0 ? badge(t('Tugagan'), 'bad') : badge(t('Kam'), 'warn')) },
    ], low, { empty: t('Hammasi yetarli') }),
    el('h2', { class: 'sec' }, t("So'nggi hujjatlar")),
    table([
      { label: t('Hujjat'), render: (r) => [r.doc_no, el('span', { class: 'sub' }, fmtDate(r.created_at))] },
      { label: t('Turi'), render: (r) => docLabel(r.doc_type) },
      { label: t('Hamkor / izoh'), render: (r) => r.partner_name || r.reference || '—' },
      { label: t('Kim'), render: (r) => r.created_by_name },
    ], recent, { empty: t("Hujjat yo'q") }));
}

// ---------- stock by location ----------
async function stockView() {
  const st = memo.stock ??= { term: '', wh: '', onlyStock: true };
  const warehouses = await query('warehouses', (q) => q.eq('active', true).order('name', { ascending: true }).limit(200));
  const list = el('div');
  const note = el('div', { class: 'notice' }, t("Natijalar ko'p: faqat birinchi 1000 tasi ko'rsatildi. Qidiruvni aniqlashtiring."));
  note.hidden = true;
  const load = async () => {
    list.replaceChildren(loading());
    try {
      const rows = await searchRows('v_stock', {
        term: st.term, textFields: ['product_name', 'sku'], barcodeField: 'barcode', orderBy: 'product_name', limit: 1000,
        keyOf: (r) => r.product_id + '|' + r.location_id,
        build: (q) => (st.wh ? q.eq('warehouse_id', st.wh) : q),
      });
      note.hidden = rows.length < 1000;
      const shown = st.onlyStock ? rows.filter((r) => Number(r.qty) > 0) : rows;
      list.replaceChildren(table([
        { label: t('Tovar'), render: (r) => [r.product_name, el('span', { class: 'sub' }, `${r.sku}${r.barcode ? ' · ' + r.barcode : ''}`)] },
        { label: t('Joy'), render: (r) => [`${r.warehouse_name} · ${r.location_code}`] },
        { label: t('Qoldiq'), num: true, render: (r) => el('b', { 'data-test': 'qty' }, fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: t('Jami (hamma joy)'), num: true, render: (r) => fmtQty(r.product_total_qty) },
        { label: t('Minimal'), num: true, render: (r) => (Number(r.min_stock) ? fmtQty(r.min_stock) : '—') },
        { label: t('Holat'), render: (r) => (Number(r.qty) <= 0 ? badge(t('Tugagan'), 'gray')
          : Number(r.min_stock) > 0 && Number(r.product_total_qty) <= Number(r.min_stock) ? badge(t('Kam'), 'warn') : badge(t('OK'), 'ok')) },
      ], shown, { empty: t('Qoldiq topilmadi') }));
    } catch (e) {
      list.replaceChildren(errorBox(e));
    }
  };
  const search = el('input', { class: 'input grow', type: 'search', placeholder: t('Tovar nomi, SKU yoki shtrix-kod'), value: st.term, 'data-test': 'stock-search',
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 250) });
  const wh = selectEl('wh', [['', t('Barcha skladlar')], ...warehouses.map((w) => [w.id, w.name])], st.wh, {
    class: 'input fit', onchange: (e) => { st.wh = e.target.value; load(); } });
  const only = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: st.onlyStock,
    onchange: (e) => { st.onlyStock = e.target.checked; load(); } }), ' ' + t('Faqat qoldig‘i bor'));
  load();
  return el('section', {}, title(t('Qoldiq')), el('div', { class: 'toolbar' }, search, wh, only), note, list);
}

// ---------- products ----------
function productDialog(p, lookups, done) {
  const v = (k, d = '') => (p && p[k] !== null && p[k] !== undefined ? p[k] : d);
  const body = el('div', { class: 'grid2' },
    field('SKU *', el('input', { class: 'input', name: 'sku', value: v('sku'), maxlength: 40, required: true, 'data-test': 'p-sku' })),
    field(t('Shtrix-kod'), el('input', { class: 'input', name: 'barcode', value: v('barcode'), maxlength: 64, inputmode: 'numeric', 'data-test': 'p-barcode' })),
    field(t('Nomi *'), el('input', { class: 'input span2', name: 'name', value: v('name'), maxlength: 200, required: true, 'data-test': 'p-name' })),
    field(t('Birlik *'), selectEl('unit_code', lookups.units.map((u) => [u.code, u.name]), v('unit_code', 'dona'))),
    field(t('Kategoriya'), selectEl('category_id', [['', '—'], ...lookups.categories.map((c) => [c.id, c.name])], v('category_id', ''))),
    field(t('Minimal qoldiq'), el('input', { class: 'input', name: 'min_stock', type: 'number', step: 'any', min: '0', value: v('min_stock', 0) })),
    field(t("Tan narxi (so'm)"), el('input', { class: 'input', name: 'cost_price', type: 'number', step: '0.01', min: '0', value: v('cost_price', 0) })),
    field(t("Sotuv narxi (so'm)"), el('input', { class: 'input', name: 'sale_price', type: 'number', step: '0.01', min: '0', value: v('sale_price', 0) })),
    field(t('Izoh'), el('textarea', { class: 'input span2', name: 'description', maxlength: 2000 }, v('description'))),
    el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' ' + t('Faol')));
  openDialog({
    title: p ? t('Tovarni tahrirlash') : t('Yangi tovar'), body,
    onSubmit: async (fd) => {
      await rpc('save_product', {
        p_id: p ? p.id : null,
        p_expected_version: p ? p.version : null,
        p_data: {
          sku: fd.get('sku'), barcode: fd.get('barcode'), name: fd.get('name'), unit_code: fd.get('unit_code'),
          category_id: fd.get('category_id') || null, min_stock: fd.get('min_stock') || '0',
          cost_price: fd.get('cost_price') || '0', sale_price: fd.get('sale_price') || '0',
          description: fd.get('description') || '', active: fd.has('active'),
        },
      });
      toast(t('Tovar saqlandi'));
      await done();
    },
  });
}

async function productsView(c) {
  const st = memo.products ??= { term: '' };
  const canEdit = can(c.role, 'manager');
  const [units, categories] = await Promise.all([
    query('units', (q) => q.eq('active', true).order('code', { ascending: true }).limit(200)),
    query('categories', (q) => q.eq('active', true).order('name', { ascending: true }).limit(500)),
  ]);
  const catName = Object.fromEntries(categories.map((x) => [x.id, x.name]));
  const lookups = { units, categories };
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    try {
      const rows = await searchRows('products', {
        term: st.term, textFields: ['name', 'sku'], barcodeField: 'barcode', orderBy: 'sku', limit: 500, keyOf: (r) => r.id,
      });
      list.replaceChildren(table([
        { label: 'SKU', render: (r) => el('b', {}, r.sku) },
        { label: t('Shtrix-kod'), render: (r) => r.barcode || '—' },
        { label: t('Nomi'), render: (r) => [r.name, el('span', { class: 'sub' }, catName[r.category_id] || '')] },
        { label: t('Birlik'), render: (r) => r.unit_code },
        { label: t('Minimal'), num: true, render: (r) => fmtQty(r.min_stock) },
        { label: t('Tan narxi'), num: true, render: (r) => fmtMoney(r.cost_price) },
        { label: t('Sotuv narxi'), num: true, render: (r) => fmtMoney(r.sale_price) },
        { label: t('Holat'), render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', 'data-test': 'edit-product',
          onclick: () => productDialog(r, lookups, load) }, t('Tahrirlash')) : '') },
      ], rows, { empty: t('Tovar topilmadi') }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const search = el('input', { class: 'input grow', type: 'search', placeholder: t('Nomi, SKU yoki shtrix-kod'), value: st.term, 'data-test': 'product-search',
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 250) });
  load();
  return el('section', {},
    title(t('Tovarlar'), canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-product',
      onclick: () => productDialog(null, lookups, load) }, t('+ Yangi tovar')) : null),
    el('div', { class: 'toolbar' }, search), list);
}

// ---------- warehouses and locations ----------
function warehouseDialog(w, done) {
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
function locationDialog(l, warehouses, selectedWh, done) {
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
function stockPoster() {
  let key = crypto.randomUUID();
  let last = null;
  return (body) => {
    const next = JSON.stringify(body);
    if (next !== last) { last = next; key = crypto.randomUUID(); }
    return rpc('post_stock_document', { ...body, p_idempotency_key: key });
  };
}

// Puts a product into one place. It is a receipt, so it is posted like every other movement and stays in the history.
function addToLocationDialog(loc, done) {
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
function takeFromRowDialog(row, item, done) {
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

// One warehouse: its places (rows), the products in each place, and the actions that change them.
async function warehouseScreen(c, st, warehouses, canEdit) {
  const canStock = can(c.role, 'operator');
  const wh = warehouses.find((w) => w.id === st.open);
  const [locs, stock] = await Promise.all([
    queryAll('locations', (q) => q.eq('warehouse_id', wh.id).order('code').order('id')),
    queryAll('v_stock', (q) => q.eq('warehouse_id', wh.id).order('location_id').order('product_id')),
  ]);
  const kinds = new Map(); // place id -> number of products with stock
  for (const r of stock) if (Number(r.qty) > 0) kinds.set(r.location_id, (kinds.get(r.location_id) || 0) + 1);

  const back = el('button', { class: 'btn ghost', type: 'button', 'data-test': 'back-warehouses',
    onclick: () => { st.open = ''; st.row = ''; c.reload(); } }, t('← Barcha skladlar'));
  const rowsTable = table([
    { label: t('Kod'), render: (r) => el('b', {}, r.code) },
    { label: t('Nomi'), render: (r) => r.name || '—' },
    { label: t('Tovar turlari'), num: true, render: (r) => String(kinds.get(r.id) || 0) },
    { label: t('Holat'), render: (r) => activeBadge(r.active) },
    { label: '', render: (r) => el('span', { class: 'row-actions' },
      el('button', { class: 'btn small', type: 'button', 'data-test': 'open-row', onclick: () => { st.row = r.id; c.reload(); } }, t('Tovarlar')),
      canStock ? el('button', { class: 'btn small pri', type: 'button', 'data-test': 'add-to-row', onclick: () => addToLocationDialog(r, c.reload) }, t('+ Tovar')) : null,
      canEdit ? el('button', { class: 'btn small', type: 'button', 'data-test': 'edit-location', onclick: () => locationDialog(r, warehouses, wh.id, c.reload) }, t('Tahrirlash')) : null) },
  ], locs, { empty: t("Bu skladda joy yo'q. «+ Yangi qator» bilan qo'shing.") });

  let rowPanel = null;
  const row = locs.find((l) => l.id === st.row);
  if (row) {
    const items = stock.filter((r) => r.location_id === row.id && Number(r.qty) > 0);
    rowPanel = el('section', { class: 'panel', 'data-test': 'row-panel' },
      title(t('{code} — tovarlar', { code: row.code }), canStock ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'add-product-row',
        onclick: () => addToLocationDialog(row, c.reload) }, t("+ Tovar qo'shish")) : null),
      table([
        { label: t('Tovar'), render: (r) => [r.product_name, el('span', { class: 'sub' }, r.sku)] },
        { label: t('Qoldiq'), num: true, render: (r) => el('b', { 'data-test': 'row-qty' }, fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: '', render: (r) => (canStock ? el('button', { class: 'btn small', type: 'button', 'data-test': 'take-from-row',
          onclick: () => takeFromRowDialog(row, r, c.reload) }, t('Olish')) : '') },
      ], items, { empty: t("Bu joyda tovar yo'q") }),
      el('div', { class: 'actions' }, el('button', { class: 'btn ghost', type: 'button',
        onclick: () => { st.row = ''; c.reload(); } }, t('Yopish'))));
  }

  return el('section', { 'data-test': 'warehouse-screen' },
    back,
    title(t('Sklad: {name}', { name: wh.name }), canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-row',
      onclick: () => locationDialog(null, warehouses, wh.id, c.reload) }, t('+ Yangi qator')) : null),
    el('h2', {}, t('Joylar (qator, rafa)')),
    rowsTable,
    rowPanel);
}

async function locationsView(c) {
  const st = memo.locations ??= { wh: '', open: '', row: '' };
  const canEdit = can(c.role, 'manager');
  const warehouses = await query('warehouses', (q) => q.order('name', { ascending: true }).limit(200));
  if (st.open && !warehouses.some((w) => w.id === st.open)) { st.open = ''; st.row = ''; }
  if (st.open) return warehouseScreen(c, st, warehouses, canEdit);

  const whName = Object.fromEntries(warehouses.map((w) => [w.id, w.name]));
  const whBox = el('div');
  const locBox = el('div');
  const loadWh = async () => {
    const rows = await query('warehouses', (q) => q.order('name', { ascending: true }).limit(200));
    whBox.replaceChildren(table([
      { label: t('Kod'), render: (r) => el('b', {}, r.code) },
      { label: t('Nomi'), render: (r) => r.name },
      { label: t('Holat'), render: (r) => activeBadge(r.active) },
      { label: '', render: (r) => el('span', { class: 'row-actions' },
        el('button', { class: 'btn small pri', type: 'button', 'data-test': 'open-warehouse',
          onclick: () => { st.open = r.id; st.row = ''; c.reload(); } }, t('Ochish')),
        canEdit ? el('button', { class: 'btn small', type: 'button', onclick: () => warehouseDialog(r, c.reload) }, t('Tahrirlash')) : null) },
    ], rows, { empty: t("Sklad yo'q") }));
  };
  const loadLoc = async () => {
    locBox.replaceChildren(loading());
    try {
      const rows = await query('locations', (q) => {
        let x = q; if (st.wh) x = x.eq('warehouse_id', st.wh);
        return x.order('code', { ascending: true }).limit(1000);
      });
      locBox.replaceChildren(table([
        { label: t('Sklad'), render: (r) => whName[r.warehouse_id] || '—' },
        { label: t('Joy kodi'), render: (r) => el('b', {}, r.code) },
        { label: t('Nomi'), render: (r) => r.name || '—' },
        { label: t('Holat'), render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', 'data-test': 'edit-location',
          onclick: () => locationDialog(r, warehouses, st.wh, loadLoc) }, t('Tahrirlash')) : '') },
      ], rows, { empty: t("Joy yo'q") }));
    } catch (e) { locBox.replaceChildren(errorBox(e)); }
  };
  await loadWh();
  await loadLoc();
  const whFilter = selectEl('wh', [['', t('Barcha skladlar')], ...warehouses.map((w) => [w.id, w.name])], st.wh, {
    class: 'input fit', onchange: (e) => { st.wh = e.target.value; loadLoc(); } });
  return el('section', {},
    title(t('Skladlar'), canEdit ? el('button', { class: 'btn pri', type: 'button', onclick: () => warehouseDialog(null, c.reload) }, t('+ Yangi sklad')) : null),
    whBox,
    title(t('Joylar (qator, rafa)'), canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-location',
      onclick: () => locationDialog(null, warehouses, st.wh || warehouses[0]?.id, loadLoc) }, t('+ Yangi joy')) : null),
    el('div', { class: 'toolbar' }, whFilter), locBox);
}

// ---------- partners ----------
function partnerDialog(p, kind, done) {
  const v = (k, d = '') => (p && p[k] !== null && p[k] !== undefined ? p[k] : d);
  const isSupplier = (p ? p.kind : kind) === 'supplier';
  openDialog({
    title: p
      ? (isSupplier ? t("Ta'minotchini tahrirlash") : t('Mijozni tahrirlash'))
      : (isSupplier ? t("Yangi ta'minotchi") : t('Yangi mijoz')),
    body: el('div', { class: 'grid2' },
      field(t('Kod *'), el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 20, required: true })),
      field(t('Nomi *'), el('input', { class: 'input', name: 'name', value: v('name'), maxlength: 160, required: true })),
      field(t('Telefon'), el('input', { class: 'input', name: 'phone', value: v('phone'), maxlength: 40, inputmode: 'tel' })),
      field('Email', el('input', { class: 'input', name: 'email', value: v('email'), maxlength: 120, inputmode: 'email' })),
      field(t('Manzil'), el('input', { class: 'input span2', name: 'address', value: v('address'), maxlength: 300 })),
      field('STIR / INN', el('input', { class: 'input', name: 'tax_id', value: v('tax_id'), maxlength: 30 })),
      field(t('Izoh'), el('input', { class: 'input', name: 'note', value: v('note'), maxlength: 500 })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' ' + t('Faol'))),
    onSubmit: async (fd) => {
      await rpc('save_partner', { p_id: p ? p.id : null, p_expected_version: p ? p.version : null,
        p_data: { kind: p ? p.kind : kind, code: fd.get('code'), name: fd.get('name'), phone: fd.get('phone') || '',
          email: fd.get('email') || '', address: fd.get('address') || '', tax_id: fd.get('tax_id') || '',
          note: fd.get('note') || '', active: fd.has('active') } });
      toast(t('Saqlandi'));
      await done();
    },
  });
}

async function partnersView(c) {
  const st = memo.partners ??= { kind: 'supplier' };
  const canEdit = can(c.role, 'manager');
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    try {
      const rows = await query('partners', (q) => q.eq('kind', st.kind).order('name', { ascending: true }).limit(1000));
      list.replaceChildren(table([
        { label: t('Kod'), render: (r) => el('b', {}, r.code) },
        { label: t('Nomi'), render: (r) => r.name },
        { label: t('Telefon'), render: (r) => r.phone || '—' },
        { label: 'Email', render: (r) => r.email || '—' },
        { label: 'STIR', render: (r) => r.tax_id || '—' },
        { label: t('Holat'), render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', onclick: () => partnerDialog(r, st.kind, load) }, t('Tahrirlash')) : '') },
      ], rows, { empty: t("Hamkor yo'q") }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const tab = (kind, label) => el('button', { type: 'button', 'aria-pressed': st.kind === kind ? 'true' : 'false',
    onclick: () => { st.kind = kind; c.reload(); } }, label);
  load();
  return el('section', {},
    title(t('Hamkorlar'), canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-partner',
      onclick: () => partnerDialog(null, st.kind, load) }, t('+ Yangi')) : null),
    el('div', { class: 'tabs' }, tab('supplier', t("Ta'minotchilar")), tab('customer', t('Mijozlar'))), list);
}

// ---------- document forms: receipt, transfer, adjustment ----------
// Taking goods out is done from the warehouse rows (takeFromRowDialog), not from a separate form.
async function docForm(c, type) {
  const isTransfer = type === 'transfer';
  const isAdjust = type === 'adjustment';
  const partnerKind = type === 'receipt' ? 'supplier' : null;
  const [products, locations, warehouses, stock, partners] = await Promise.all([
    queryAll('products', (q) => q.eq('active', true).order('sku').order('id')),
    queryAll('locations', (q) => q.eq('active', true).order('code').order('id')),
    query('warehouses', (q) => q.eq('active', true).order('name').limit(200)),
    queryAll('v_stock', (q) => q.order('product_id').order('location_id')),
    partnerKind ? queryAll('partners', (q) => q.eq('kind', partnerKind).eq('active', true).order('name').order('id')) : Promise.resolve([]),
  ]);
  const whName = Object.fromEntries(warehouses.map((w) => [w.id, w.name]));
  const prodById = new Map(products.map((p) => [p.id, p]));
  const onHand = new Map(stock.map((r) => [r.product_id + '|' + r.location_id, Number(r.qty)]));
  const productOpts = [['', t('— tovar —')], ...products.map((p) => [p.id, `${p.sku} · ${p.name}`])];
  const locOpts = [['', t('— joy —')], ...locations.map((l) => [l.id, `${whName[l.warehouse_id] ? whName[l.warehouse_id] + ' · ' : ''}${l.code}`])];
  const headings = {
    receipt: t('Kirim — tovar qabul qilish'),
    transfer: t("Ko'chirish — skladlar orasida"), adjustment: t('Tuzatish — inventarizatsiya'),
  };

  const sess = { lines: [], key: crypto.randomUUID(), payload: null, lastLoc: locations[0]?.id || '' };
  const bc = el('input', { class: 'input grow', placeholder: t('Shtrix-kod (skanerlang yoki yozing, Enter)'), inputmode: 'numeric', autocomplete: 'off', 'data-test': 'barcode' });
  const linesBox = el('div', { class: 'lines' });
  const errBox = el('div', { role: 'alert' });
  const okBox = el('div', { role: 'status' });
  const partnerSel = partnerKind ? selectEl('partner_id', [['', t('— tanlang (ixtiyoriy)')], ...partners.map((p) => [p.id, `${p.name} (${p.code})`])], '', { 'data-test': 'partner' }) : null;
  const ref = el('input', { class: 'input', maxlength: 80, placeholder: t('Faktura, buyurtma yoki hujjat raqami'), 'data-test': 'reference' });
  const note = el('input', { class: 'input', maxlength: 500, placeholder: isAdjust ? t('Sabab (majburiy)') : t('Izoh (ixtiyoriy)'), 'data-test': 'note' });
  const submit = el('button', { class: 'btn pri', type: 'button', 'data-test': 'submit-doc' }, t('Saqlash'));

  const hint = (pid, lid) => (pid && lid ? t('Mavjud: {qty} {unit}', { qty: fmtQty(onHand.get(pid + '|' + lid) ?? 0), unit: prodById.get(pid)?.unit_code || '' }) : '');
  const newLine = (pid = '') => ({ product_id: pid, location_id: sess.lastLoc, to_location_id: '', qty: '', dir: '+' });

  function lineRow(l, i) {
    const n = i + 1;
    const locSel = (val, label, onchange) => selectEl('loc', locOpts, val, { 'aria-label': label, onchange });
    const prod = selectEl('product', productOpts, l.product_id, { 'aria-label': t('{n}-qator tovari', { n }), 'data-test': 'line-product',
      onchange: (e) => { l.product_id = e.target.value; renderLines(); } });
    const qty = el('input', { class: 'input', type: 'number', inputmode: 'decimal', step: 'any', min: '0', placeholder: t('Miqdor'),
      value: l.qty, 'aria-label': t('{n}-qator miqdori', { n }), 'data-test': 'line-qty', oninput: (e) => { l.qty = e.target.value; } });
    const remove = el('button', { class: 'btn ghost danger', type: 'button', 'aria-label': t("{n}-qatorni o'chirish", { n }),
      onclick: () => { sess.lines.splice(i, 1); renderLines(); } }, '✕');
    const dirSel = isAdjust ? selectEl('dir', [['+', t("+ qo'shish")], ['-', t('− kamaytirish')]], l.dir, {
      'aria-label': t('yo‘nalish'), onchange: (e) => { l.dir = e.target.value; } }) : null;
    if (isTransfer) {
      return el('div', { class: 'line transfer' }, prod,
        el('div', {}, el('span', { class: 'sub' }, t('Qayerdan')),
          locSel(l.location_id, t('{n}-qator qayerdan', { n }), (e) => { l.location_id = e.target.value; sess.lastLoc = l.location_id || sess.lastLoc; renderLines(); }),
          el('span', { class: 'sub' }, hint(l.product_id, l.location_id))),
        el('div', {}, el('span', { class: 'sub' }, t('Qayerga')),
          locSel(l.to_location_id, t('{n}-qator qayerga', { n }), (e) => { l.to_location_id = e.target.value; })),
        qty, remove);
    }
    return el('div', { class: 'line' }, prod,
      el('div', {}, locSel(l.location_id, t('{n}-qator joy', { n }), (e) => { l.location_id = e.target.value; sess.lastLoc = l.location_id || sess.lastLoc; renderLines(); }),
        el('span', { class: 'sub' }, hint(l.product_id, l.location_id))),
      dirSel ? el('div', {}, dirSel) : null,
      qty, remove);
  }
  function renderLines() {
    if (!sess.lines.length) {
      linesBox.replaceChildren(el('div', { class: 'empty' }, t("Qator yo'q. Shtrix-kodni yozing yoki «+ Bo‘sh qator» tugmasini bosing.")));
      return;
    }
    linesBox.replaceChildren(...sess.lines.map((l, i) => lineRow(l, i)));
  }
  function addByBarcode() {
    const code = bc.value.trim();
    if (!code) return;
    const p = products.find((x) => x.barcode === code) || products.find((x) => x.sku === code.toUpperCase());
    if (!p) { toast(t('Tovar topilmadi: {code}', { code }), true); return; }
    const empty = sess.lines.find((l) => !l.product_id);
    if (empty) empty.product_id = p.id; else sess.lines.push(newLine(p.id));
    bc.value = '';
    renderLines();
    bc.focus();
    toast(t("Qo'shildi: {name}", { name: p.name }));
  }
  bc.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addByBarcode(); } });

  const fail = (msg) => { errBox.replaceChildren(errorBox(msg)); okBox.replaceChildren(); return null; };

  async function send() {
    errBox.replaceChildren(); okBox.replaceChildren();
    if (!sess.lines.length) return fail(t("Kamida bitta qator qo'shing"));
    const lines = [];
    for (const [i, l] of sess.lines.entries()) {
      const n = i + 1;
      if (!l.product_id) return fail(t('{n}-qator: tovar tanlang', { n }));
      const q = Number(String(l.qty).replace(',', '.'));
      if (!Number.isFinite(q) || q <= 0) return fail(t("{n}-qator: miqdor 0 dan katta bo'lishi kerak", { n }));
      if (isTransfer) {
        if (!l.location_id || !l.to_location_id) return fail(t('{n}-qator: qayerdan va qayerga joyni tanlang', { n }));
        if (l.location_id === l.to_location_id) return fail(t("{n}-qator: joylar bir xil bo'lmasin", { n }));
        lines.push({ product_id: l.product_id, from_location_id: l.location_id, to_location_id: l.to_location_id, qty: q });
      } else {
        if (!l.location_id) return fail(t('{n}-qator: joyni tanlang', { n }));
        lines.push({ product_id: l.product_id, location_id: l.location_id, qty: isAdjust && l.dir === '-' ? -q : q });
      }
    }
    if (isAdjust && note.value.trim().length < 3) return fail(t('Tuzatish uchun sabab yozing (kamida 3 belgi)'));
    const body = { p_doc_type: type, p_lines: lines, p_partner_id: partnerSel ? partnerSel.value || null : null,
      p_reference: ref.value.trim(), p_note: note.value.trim() };
    // Same content as the last try (for example after a network error) keeps the key, so nothing is posted twice.
    // Changed content gets a new key.
    const payload = JSON.stringify(body);
    if (payload !== sess.payload) { sess.payload = payload; sess.key = crypto.randomUUID(); }
    return busy(submit, async () => {
      try {
        const res = await rpc('post_stock_document', { ...body, p_idempotency_key: sess.key });
        sess.lines = []; sess.payload = null; sess.key = crypto.randomUUID();
        toast(res.status === 'duplicate' ? t('Bu hujjat allaqachon saqlangan: {doc}', { doc: res.doc_no }) : t('Saqlandi: {doc}', { doc: res.doc_no }));
        await c.reload();
      } catch (e) {
        errBox.replaceChildren(errorBox(e));
      }
    });
  }
  submit.addEventListener('click', send);

  const addLineButton = el('button', { class: 'btn ghost', type: 'button', 'data-test': 'add-line',
    onclick: () => { sess.lines.push(newLine()); renderLines(); } }, t('+ Bo‘sh qator'));
  sess.lines.push(newLine());
  renderLines();

  return el('section', { class: 'docform' },
    title(headings[type]),
    el('div', { class: 'panel' },
      el('div', { class: 'toolbar' }, bc, el('button', { class: 'btn', type: 'button', onclick: addByBarcode }, t("+ Qo'shish")), addLineButton),
      linesBox,
      el('div', { class: 'grid2' },
        partnerSel ? field(partnerKind === 'supplier' ? t("Ta'minotchi") : t('Mijoz'), partnerSel) : null,
        field(isAdjust ? t('Hujjat (ixtiyoriy)') : t('Faktura / hujjat raqami'), ref),
        field(isAdjust ? t('Sabab *') : t('Izoh'), note)),
      errBox, okBox,
      el('div', { class: 'actions' }, submit)));
}

// ---------- documents (history) ----------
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

async function documentsView() {
  const st = memo.docs ??= { type: '', term: '' };
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    try {
      const rows = await query('v_documents', (q) => {
        let x = q;
        if (st.type) x = x.eq('doc_type', st.type);
        if (st.term.trim()) x = x.ilike('doc_no', `%${st.term.trim()}%`);
        return x.order('created_at', { ascending: false }).limit(200);
      });
      list.replaceChildren(table([
        { label: t('Hujjat'), render: (r) => [el('b', {}, r.doc_no), el('span', { class: 'sub' }, fmtDate(r.created_at))] },
        { label: t('Turi'), render: (r) => docLabel(r.doc_type) },
        { label: t('Hamkor / hujjat'), render: (r) => [r.partner_name || '—', el('span', { class: 'sub' }, r.reference || '')] },
        { label: t('Izoh'), render: (r) => r.note || '—' },
        { label: t('Kim'), render: (r) => r.created_by_name },
        { label: t('Qatorlar'), num: true, render: (r) => String(r.line_count) },
      ], rows, {
        empty: t('Hujjat topilmadi'),
        rowProps: (r) => ({ class: 'clickable', 'data-test': 'doc-row', onclick: () => showDocument(r) }),
      }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const types = [['', t('Barcha turlar')], ['receipt', t('Kirim')], ['dispatch', t('Chiqim')], ['transfer', t("Ko'chirish")], ['adjustment', t('Tuzatish')]];
  load();
  return el('section', {}, title(t('Hujjatlar')),
    el('div', { class: 'toolbar' },
      selectEl('type', types, st.type, { class: 'input fit', onchange: (e) => { st.type = e.target.value; load(); } }),
      el('input', { class: 'input grow', type: 'search', placeholder: t('Hujjat raqami (masalan KIR-2026-000001)'), value: st.term,
        oninput: debounce((e) => { st.term = e.target.value; load(); }, 300) })),
    list);
}

// ---------- movement history: who added, took or moved what, and when ----------
// Reads v_transactions, the same rows as the document lines, so every movement shows its person and time.
function actionLabel(type) {
  switch (type) {
    case 'receipt': return t("Qo'shildi");
    case 'dispatch': return t('Olindi');
    case 'transfer': return t("Ko'chirildi");
    case 'adjustment': return t('Tuzatildi');
    case 'opening': return t("Boshlang'ich qoldiq");
    default: return type;
  }
}

const HISTORY_LIMIT = 300;
const PRODUCT_MATCH_LIMIT = 100;

async function historyView() {
  const st = memo.history ??= { person: '', product: '', type: '' };
  const list = el('div');
  let seq = 0; // only the newest request may draw the list, so a slow older answer cannot overwrite it
  const load = async () => {
    const mine = ++seq;
    list.replaceChildren(loading());
    try {
      // Product text is matched on the products table first; the history is then filtered by those product ids.
      let productIds = null;
      const notes = [];
      if (st.product.trim()) {
        const found = await searchRows('products', { term: st.product, textFields: ['name', 'sku'], barcodeField: 'barcode',
          orderBy: 'sku', keyOf: (p) => p.id, limit: PRODUCT_MATCH_LIMIT });
        productIds = found.map((p) => p.id);
        if (found.length >= PRODUCT_MATCH_LIMIT) notes.push(el('p', { class: 'muted' }, t('Ko‘p tovar mos keldi: aniqroq yozing.')));
      }
      let rows = [];
      if (!productIds || productIds.length) {
        rows = await query('v_transactions', (q) => {
          let x = q;
          if (st.type) x = x.eq('doc_type', st.type);
          if (st.person.trim()) x = x.ilike('created_by_name', `%${st.person.trim()}%`);
          if (productIds) x = x.in('product_id', productIds);
          return x.order('created_at', { ascending: false }).order('document_id').order('line_no')
            .limit(HISTORY_LIMIT + 1);
        });
      }
      if (rows.length > HISTORY_LIMIT) {
        notes.push(el('p', { class: 'muted' }, t("So'nggi {n} ta harakat ko'rsatilmoqda. Filtr bilan toraytiring.", { n: HISTORY_LIMIT })));
        rows = rows.slice(0, HISTORY_LIMIT);
      }
      if (mine !== seq) return;
      list.replaceChildren(...notes, table([
        { label: t('Vaqt'), render: (r) => fmtDate(r.created_at) },
        { label: t('Kim'), render: (r) => el('b', {}, r.created_by_name || '—') },
        { label: t('Amal'), render: (r) => actionLabel(r.doc_type) },
        { label: t('Tovar'), render: (r) => [r.product_name, el('span', { class: 'sub' }, r.sku)] },
        { label: t('Joy'), render: (r) => `${r.warehouse_name} · ${r.location_code}` },
        { label: t('Miqdor'), num: true, render: (r) => el('b', { class: Number(r.qty) < 0 ? 'minus' : 'plus' }, (Number(r.qty) > 0 ? '+' : '') + fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: t('Qoldiq (keyin)'), num: true, render: (r) => fmtQty(r.balance_after) },
        { label: t('Hujjat'), render: (r) => el('b', {}, r.doc_no) },
      ], rows, {
        empty: t("Harakat yo'q"),
        rowProps: (r) => ({ class: 'clickable', 'data-test': 'history-row', onclick: () => showDocument({ ...r, id: r.document_id }) }),
      }));
    } catch (e) { if (mine === seq) list.replaceChildren(errorBox(e)); }
  };
  // The text fields keep their state at once and only the reload waits, so a type change right after typing uses the current text.
  const reload = debounce(load, 300);
  const types = [['', t('Barcha amallar')], ['receipt', actionLabel('receipt')], ['dispatch', actionLabel('dispatch')],
    ['transfer', actionLabel('transfer')], ['adjustment', actionLabel('adjustment')]];
  load();
  return el('section', {}, title(t('Harakatlar tarixi')),
    el('div', { class: 'toolbar' },
      el('input', { class: 'input', type: 'search', placeholder: t("Kim (ism bo'yicha)"), value: st.person, 'data-test': 'history-person',
        oninput: (e) => { st.person = e.target.value; reload(); } }),
      el('input', { class: 'input grow', type: 'search', placeholder: t('Tovar nomi yoki SKU'), value: st.product, 'data-test': 'history-product',
        oninput: (e) => { st.product = e.target.value; reload(); } }),
      selectEl('type', types, st.type, { class: 'input fit', 'data-test': 'history-type', onchange: (e) => { st.type = e.target.value; load(); } })),
    list);
}

// ---------- analytics (manager and admin): how much and how often goods leave, how long the stock lasts, its value ----------
// The numbers come from stock_analytics (migration 0006). The sentences above the table use only those numbers.
const cmp = (x, y) => (x === y ? 0 : x < y ? -1 : 1);
const ANALYTICS_SORTS = {
  days: (a, b) => cmp(a.days_left ?? Infinity, b.days_left ?? Infinity),
  taken: (a, b) => cmp(b.out_count, a.out_count) || cmp(b.out_qty, a.out_qty),
  value: (a, b) => cmp(b.stock_value, a.stock_value),
  sku: (a, b) => cmp(a.sku, b.sku),
};
const analyticsSortOptions = () => [
  ['days', t('Yetish muddati')], ['taken', t("Eng ko'p olingan")], ['value', t("Qiymat bo'yicha")], ['sku', t("SKU bo'yicha")],
];

// Plain sentences built from the numbers. This is a forecast from the history, not a language model.
function analyticsInsights(rows, st) {
  const out = [];
  if (rows.length && rows[0].period_days < st.days) {
    out.push(t("Tarixda atigi {n} kun ma'lumot bor. Hisob shu kunlar bo'yicha qilindi, prognoz vaqt o'tishi bilan aniqlashadi.", { n: rows[0].period_days }));
  }
  const taken = rows.filter((r) => r.out_qty > 0).sort(ANALYTICS_SORTS.taken);
  if (taken.length) {
    const top = taken[0];
    out.push(t("Eng ko'p olinadigan tovar: {name} — {count} marta olingan, jami {qty} {unit}.",
      { name: top.name, count: top.out_count, qty: fmtQty(top.out_qty), unit: top.unit_code }));
  }
  const soon = rows.filter((r) => r.on_hand > 0 && r.days_left !== null && r.days_left <= 7).sort(ANALYTICS_SORTS.days);
  if (soon.length) {
    out.push(t("7 kundan kam yetadigan tovarlar: {n} ta. Eng yaqini: {name} — taxminan {days} kun.",
      { n: soon.length, name: soon[0].name, days: Math.max(0, Math.round(soon[0].days_left)) }));
  }
  const gone = rows.filter((r) => r.on_hand <= 0 && r.out_qty > 0).length;
  if (gone) out.push(t("Tugagan tovarlar (shu davrda olingan edi): {n} ta.", { n: gone }));
  const rising = rows.filter((r) => r.trend_pct !== null && r.trend_pct >= 20).length;
  const falling = rows.filter((r) => r.trend_pct !== null && r.trend_pct <= -20).length;
  if (rising) out.push(t("Olinishi 20% dan ko'proq oshgan tovarlar: {n} ta.", { n: rising }));
  if (falling) out.push(t("Olinishi 20% dan ko'proq kamaygan tovarlar: {n} ta.", { n: falling }));
  const toOrder = rows.filter((r) => r.suggest_qty > 0);
  if (toOrder.length) {
    const sum = toOrder.reduce((s, r) => s + r.suggest_qty * r.cost_price, 0);
    out.push(t("{target} kunlik zaxira uchun buyurtma tavsiya etiladigan tovarlar: {n} ta (taxminan {sum} so'm).",
      { target: st.target, n: toOrder.length, sum: fmtMoney(sum) }));
  }
  const noCost = rows.filter((r) => r.on_hand > 0 && !(r.cost_price > 0)).length;
  if (noCost) out.push(t("Tan narxi kiritilmagan tovarlar: {n} ta. Ularning qiymati hisoblanmaydi.", { n: noCost }));
  return out.length ? out : [t("Hozircha e'tibor talab qiladigan narsa yo'q.")];
}

function daysLeftCell(r) {
  if (!(r.on_hand > 0)) return el('span', { class: 'badge bad' }, t('Tugagan'));
  if (r.days_left === null) return el('span', { class: 'muted' }, t('Olinmagan'));
  const d = Math.round(r.days_left);
  const cls = d <= 7 ? 'bad' : d <= 14 ? 'warn' : 'ok';
  return el('span', { class: 'badge ' + cls }, d < 1 ? t('1 kundan kam') : t('{n} kun', { n: d }));
}

function analyticsBody(rows, st) {
  const sorted = [...rows].sort(ANALYTICS_SORTS[st.sort] || ANALYTICS_SORTS.days);
  const total = rows.reduce((s, r) => s + Number(r.stock_value), 0);
  const inStock = rows.filter((r) => r.on_hand > 0);
  const soon = inStock.filter((r) => r.days_left !== null && r.days_left <= 7).length;
  const noCost = inStock.filter((r) => !(r.cost_price > 0)).length;
  return el('div', {},
    el('div', { class: 'stats', 'data-test': 'an-stats' },
      stat(fmtMoney(total), t("Ombor qiymati (so'm)")),
      stat(inStock.length, t("Qoldig'i bor tovarlar")),
      stat(soon, t('7 kundan kam yetadi'), soon ? 'warn' : ''),
      stat(noCost, t("Tan narxi yo'q"), noCost ? 'warn' : '')),
    el('h2', {}, t('Xulosa')),
    el('ul', { class: 'insights', 'data-test': 'an-insights' }, analyticsInsights(rows, st).map((x) => el('li', {}, x))),
    el('h2', { class: 'sec' }, t('Tovarlar')),
    table([
      { label: t('Tovar'), render: (r) => [r.name, el('span', { class: 'sub' }, r.sku)] },
      { label: t('Qoldiq'), num: true, render: (r) => fmtQty(r.on_hand) + ' ' + r.unit_code },
      { label: t("Qiymat (so'm)"), num: true, render: (r) => (r.cost_price > 0 ? fmtMoney(r.stock_value) : el('span', { class: 'badge warn' }, t("Tan narxi yo'q"))) },
      { label: t('Olingan (marta)'), num: true, render: (r) => String(r.out_count) },
      { label: t('Olingan (jami)'), num: true, render: (r) => (r.out_qty > 0 ? fmtQty(r.out_qty) + ' ' + r.unit_code : '—') },
      { label: t("Kunlik o'rtacha"), num: true, render: (r) => (r.out_qty > 0 ? fmtQty(r.daily_rate) : '—') },
      { label: t('Yetadi'), num: true, render: daysLeftCell },
      { label: t('Trend'), num: true, render: (r) => (r.trend_pct === null ? el('span', { class: 'muted' }, '—') : (r.trend_pct > 0 ? '+' : '') + fmtQty(r.trend_pct) + '%') },
      { label: t('Tavsiya buyurtma'), num: true, render: (r) => (r.suggest_qty > 0 ? fmtQty(r.suggest_qty) + ' ' + r.unit_code : '—') },
    ], sorted, { empty: t("Qoldig'i bor yoki shu davrda olingan tovar yo'q") }));
}

async function analyticsView() {
  const st = memo.analytics ??= { days: 30, target: 30, warehouse: '', sort: 'days' };
  const warehouses = await query('warehouses', (q) => q.order('name', { ascending: true }).limit(200));
  let cached = [];
  const box = el('div');
  const show = () => box.replaceChildren(analyticsBody(cached, st));
  const load = async () => {
    box.replaceChildren(loading());
    try {
      cached = await rpc('stock_analytics', { p_days: st.days, p_target_days: st.target, p_warehouse: st.warehouse || null });
      show();
    } catch (e) { box.replaceChildren(errorBox(e)); }
  };
  const reloadOn = (key, options) => selectEl(key, options, st[key], { class: 'input fit', 'data-test': 'an-' + key,
    onchange: (e) => { st[key] = key === 'warehouse' ? e.target.value : Number(e.target.value); load(); } });
  load();
  return el('section', {}, title(t('Analitika va prognoz')),
    el('div', { class: 'toolbar' },
      reloadOn('days', [[7, t('7 kun')], [30, t('30 kun')], [90, t('90 kun')]]),
      reloadOn('target', [[14, t('14 kunlik zaxira')], [30, t('30 kunlik zaxira')], [60, t('60 kunlik zaxira')]]),
      reloadOn('warehouse', [['', t('Barcha skladlar')], ...warehouses.map((w) => [w.id, w.name])]),
      selectEl('sort', analyticsSortOptions(), st.sort, { class: 'input fit', 'data-test': 'an-sort',
        onchange: (e) => { st.sort = e.target.value; show(); } })),
    el('p', { class: 'muted' }, t("Prognoz ombordagi qoldiq va tanlangan davrda olingan miqdor o'rtachasiga asoslanadi. Bu sun'iy intellekt modeli emas, oddiy hisob-kitob.")),
    box);
}

// ---------- activity log (manager and admin) ----------
async function activityView() {
  const st = memo.activity ??= { term: '' };
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    try {
      const rows = await query('activity_log', (q) => {
        let x = q;
        if (st.term.trim()) x = x.ilike('action', `%${st.term.trim()}%`);
        return x.order('occurred_at', { ascending: false }).limit(300);
      });
      list.replaceChildren(table([
        { label: t('Vaqt'), render: (r) => fmtDate(r.occurred_at) },
        { label: t('Kim'), render: (r) => el('b', {}, r.actor_name || '—') },
        { label: t('Amal'), render: (r) => r.action },
        { label: t('Obyekt'), render: (r) => r.entity },
        { label: t('Tafsilot'), render: (r) => el('span', { class: 'sub' }, Object.entries(r.details || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')) },
      ], rows, { empty: t("Yozuv yo'q") }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  load();
  return el('section', {}, title(t('Faollik jurnali')),
    el('div', { class: 'toolbar' }, el('input', { class: 'input grow', type: 'search', placeholder: t('Amal bo‘yicha qidirish (masalan post_receipt)'), value: st.term,
      oninput: debounce((e) => { st.term = e.target.value; load(); }, 300) })),
    list);
}

// ---------- users (admin) ----------
async function usersView() {
  const rows = await query('profiles', (q) => q.order('full_name', { ascending: true }).limit(500));
  const body = rows.map((u) => {
    const name = el('input', { class: 'input', value: u.full_name, maxlength: 120, 'aria-label': t('Ism') });
    const role = selectEl('role', ROLES.map((r) => [r, roleLabel(r)]), u.role, { 'aria-label': t('Rol') });
    const active = el('input', { type: 'checkbox', checked: u.active, 'aria-label': t('Faol') });
    const save = el('button', { class: 'btn small pri', type: 'button', 'data-test': 'save-user' }, t('Saqlash'));
    save.addEventListener('click', () => busy(save, async () => {
      try {
        await rpc('admin_set_profile', { p_user: u.id, p_role: role.value, p_active: active.checked, p_full_name: name.value });
        toast(t('Foydalanuvchi saqlandi'));
      } catch (e) { toast(describeError(e), true); }
    }));
    return { cells: [name, role, el('label', { class: 'check' }, active), save], u };
  });
  const heads = [t('Ism'), t('Rol'), t('Faol'), ''];
  return el('section', {}, title(t('Foydalanuvchilar')),
    el('div', { class: 'notice' }, t("Yangi foydalanuvchini Supabase'da Authentication → Users → Invite user orqali qo'shing. U bu ro'yxatda faolsiz holatda paydo bo'ladi: rolini tanlab, faollashtiring.")),
    rows.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))),
      el('tbody', {}, body.map((b) => el('tr', {}, b.cells.map((cell, i) => el('td', { 'data-label': heads[i] }, cell))))))) : el('div', { class: 'empty' }, t("Foydalanuvchi yo'q")));
}

// ---------- settings: units, categories, integrity ----------
async function settingsView(c) {
  const admin = can(c.role, 'admin');
  const [units, categories, products, locations] = await Promise.all([
    query('units', (q) => q.order('code', { ascending: true }).limit(200)),
    query('categories', (q) => q.order('name', { ascending: true }).limit(500)),
    admin ? queryAll('products', (q) => q.order('id')) : Promise.resolve([]),
    admin ? queryAll('locations', (q) => q.order('id')) : Promise.resolve([]),
  ]);

  const unitForm = el('div', { class: 'grid2' },
    field(t('Kod (lotin, raqam)'), el('input', { class: 'input', name: 'code', maxlength: 12, 'data-test': 'unit-code' })),
    field(t('Nomi'), el('input', { class: 'input', name: 'name', maxlength: 40 })));
  const unitBox = el('div');
  const reloadUnits = async () => {
    const rows = await query('units', (q) => q.order('code', { ascending: true }).limit(200));
    unitBox.replaceChildren(table([
      { label: t('Kod'), render: (r) => el('b', {}, r.code) },
      { label: t('Nomi'), render: (r) => r.name },
      { label: t('Holat'), render: (r) => activeBadge(r.active) },
    ], rows, { empty: t("Birlik yo'q") }));
  };
  const saveUnit = el('button', { class: 'btn pri', type: 'button', 'data-test': 'save-unit' }, t("Birlik qo'shish"));
  saveUnit.addEventListener('click', () => busy(saveUnit, async () => {
    const code = unitForm.querySelector('[name=code]').value.trim();
    const name = unitForm.querySelector('[name=name]').value.trim();
    try {
      await rpc('save_unit', { p_code: code, p_data: { name, active: true } });
      toast(t('Birlik saqlandi'));
      await reloadUnits();
    } catch (e) { toast(describeError(e), true); }
  }));
  await reloadUnits();

  const catName = Object.fromEntries(categories.map((x) => [x.id, x.name]));
  const catSel = selectEl('parent_id', [['', t('— yo‘q (asosiy)')], ...categories.map((x) => [x.id, x.name])], '');
  const catName2 = el('input', { class: 'input', maxlength: 120, 'aria-label': t('Kategoriya nomi'), 'data-test': 'cat-name' });
  const saveCat = el('button', { class: 'btn pri', type: 'button', 'data-test': 'save-cat' }, t("Kategoriya qo'shish"));
  saveCat.addEventListener('click', () => busy(saveCat, async () => {
    try {
      await rpc('save_category', { p_id: null, p_expected_version: null, p_data: { name: catName2.value.trim(), parent_id: catSel.value || null, active: true } });
      toast(t('Kategoriya saqlandi'));
      await c.reload();
    } catch (e) { toast(describeError(e), true); }
  }));

  const integrity = el('div');
  const checkBtn = el('button', { class: 'btn', type: 'button', 'data-test': 'integrity' }, t('Tekshirish'));
  checkBtn.addEventListener('click', () => busy(checkBtn, async () => {
    integrity.replaceChildren(loading());
    try {
      const rows = await rpc('check_stock_integrity');
      if (!rows.length) {
        integrity.replaceChildren(el('div', { class: 'ok-box', role: 'status' }, t('Xatolik topilmadi: qoldiqlar harakatlar tarixiga to‘liq mos.')));
      } else {
        const pn = Object.fromEntries(products.map((p) => [p.id, p.sku]));
        const ln = Object.fromEntries(locations.map((l) => [l.id, l.code]));
        integrity.replaceChildren(el('div', { class: 'error', role: 'alert' }, t('{n} ta nomuvofiqlik topildi. Administrator bilan bog‘laning.', { n: rows.length })),
          table([
            { label: t('Tovar'), render: (r) => pn[r.mismatch_product_id] || r.mismatch_product_id },
            { label: t('Joy'), render: (r) => ln[r.mismatch_location_id] || r.mismatch_location_id },
            { label: t('Qoldiq'), num: true, render: (r) => fmtQty(r.balance_qty) },
            { label: t('Harakatlar yig‘indisi'), num: true, render: (r) => fmtQty(r.ledger_qty) },
          ], rows));
      }
    } catch (e) { integrity.replaceChildren(errorBox(e)); }
  }));

  return el('section', {}, title(t('Sozlamalar')),
    el('div', { class: 'panel' }, el('h2', {}, t('Birliklar')), unitBox,
      el('div', { class: 'toolbar' }, unitForm), saveUnit),
    el('div', { class: 'panel' }, el('h2', {}, t('Kategoriyalar')),
      el('div', { class: 'tablewrap' }, table([
        { label: t('Nomi'), render: (r) => r.name },
        { label: t('Ota kategoriya'), render: (r) => catName[r.parent_id] || '—' },
        { label: t('Holat'), render: (r) => activeBadge(r.active) },
      ], categories, { empty: t("Kategoriya yo'q") })),
      el('div', { class: 'grid2' }, field(t('Nomi'), catName2), field(t('Ota kategoriya'), catSel)),
      el('div', { class: 'actions' }, saveCat)),
    admin ? el('div', { class: 'panel' }, el('h2', {}, t('Qoldiq tekshiruvi')),
      el('p', { class: 'muted' }, t('Har bir joydagi qoldiq harakatlar tarixining yig‘indisiga mosligini tekshiradi.')),
      checkBtn, integrity) : null);
}

// ---------- routes ----------
// Titles are getters, so the menu and the page title follow the language chosen at the moment they are read.
export const ROUTES = [
  { id: 'dashboard', get title() { return t('Bosh sahifa'); }, min: 'viewer', render: dashboard },
  { id: 'stock', get title() { return t('Qoldiq'); }, min: 'viewer', render: stockView },
  { id: 'receive', get title() { return t('Kirim'); }, min: 'operator', render: (c) => docForm(c, 'receipt') },
  { id: 'transfer', get title() { return t("Ko'chirish"); }, min: 'operator', render: (c) => docForm(c, 'transfer') },
  { id: 'adjust', get title() { return t('Tuzatish'); }, min: 'manager', render: (c) => docForm(c, 'adjustment') },
  { id: 'documents', get title() { return t('Hujjatlar'); }, min: 'viewer', render: documentsView },
  { id: 'history', get title() { return t('Harakatlar tarixi'); }, min: 'viewer', render: historyView },
  { id: 'analytics', get title() { return t('Analitika'); }, min: 'manager', render: analyticsView },
  { id: 'products', get title() { return t('Tovarlar'); }, min: 'viewer', render: productsView },
  { id: 'locations', get title() { return t('Skladlar va joylar'); }, min: 'viewer', render: locationsView },
  { id: 'partners', get title() { return t('Hamkorlar'); }, min: 'viewer', render: partnersView },
  { id: 'activity', get title() { return t('Faollik jurnali'); }, min: 'manager', render: activityView },
  { id: 'settings', get title() { return t('Sozlamalar'); }, min: 'manager', render: settingsView },
  { id: 'users', get title() { return t('Foydalanuvchilar'); }, min: 'admin', render: usersView },
];
