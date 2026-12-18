// Screens. Each screen returns a DOM node. Reads come from views and tables; writes only from public.* functions.
import { rpc, query, queryAll, describeError } from './api.js';
import { el, field, selectEl, table, openDialog, toast, fmtQty, fmtMoney, fmtDate, DOC_LABEL, errorBox, busy, debounce } from './ui.js';

export const LEVEL = { viewer: 0, operator: 1, manager: 2, admin: 3 };
export const can = (role, min) => (LEVEL[role] ?? -1) >= LEVEL[min];
const ROLE_LABEL = { admin: 'Administrator', manager: 'Menejer', operator: 'Operator', viewer: "Ko'ruvchi" };
export const roleLabel = (r) => ROLE_LABEL[r] || r;

const memo = {}; // filter state kept across re-renders of the same screen

const loading = () => el('p', { class: 'muted', role: 'status' }, 'Yuklanmoqda…');
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
const stat = (value, label, cls = '') => el('div', { class: 'stat ' + cls }, el('b', {}, String(value)), el('span', {}, label));
const badge = (text, cls) => el('span', { class: 'badge ' + cls }, text);
const activeBadge = (active) => (active ? badge('Faol', 'ok') : badge('Nofaol', 'gray'));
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
    title('Bosh sahifa'),
    el('div', { class: 'stats' },
      stat(products.length, 'Faol tovarlar'),
      stat(todayDocs.length, 'Bugungi hujjatlar'),
      stat(low.length, 'Kam qolgan tovarlar', low.length ? 'warn' : ''),
      stat(stock.filter((r) => Number(r.qty) > 0).length, "Qoldig'i bor joylar")),
    el('h2', {}, 'Minimal qoldiqdan kam tovarlar'),
    table([
      { label: 'Tovar', render: (r) => [r.name, el('span', { class: 'sub' }, r.sku)] },
      { label: 'Jami qoldiq', num: true, render: (r) => fmtQty(r.total) + ' ' + r.unit_code },
      { label: 'Minimal', num: true, render: (r) => fmtQty(r.min_stock) },
      { label: 'Holat', render: (r) => (r.total <= 0 ? badge('Tugagan', 'bad') : badge('Kam', 'warn')) },
    ], low, { empty: 'Hammasi yetarli' }),
    el('h2', { class: 'sec' }, "So'nggi hujjatlar"),
    table([
      { label: 'Hujjat', render: (r) => [r.doc_no, el('span', { class: 'sub' }, fmtDate(r.created_at))] },
      { label: 'Turi', render: (r) => DOC_LABEL[r.doc_type] || r.doc_type },
      { label: 'Hamkor / izoh', render: (r) => r.partner_name || r.reference || '—' },
      { label: 'Kim', render: (r) => r.created_by_name },
    ], recent, { empty: "Hujjat yo'q" }));
}

// ---------- stock by location ----------
async function stockView() {
  const st = memo.stock ??= { term: '', wh: '', onlyStock: true };
  const warehouses = await query('warehouses', (q) => q.eq('active', true).order('name', { ascending: true }).limit(200));
  const list = el('div');
  const note = el('div', { class: 'notice' }, "Natijalar ko'p: faqat birinchi 1000 tasi ko'rsatildi. Qidiruvni aniqlashtiring.");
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
        { label: 'Tovar', render: (r) => [r.product_name, el('span', { class: 'sub' }, `${r.sku}${r.barcode ? ' · ' + r.barcode : ''}`)] },
        { label: 'Joy', render: (r) => [`${r.warehouse_name} · ${r.location_code}`] },
        { label: 'Qoldiq', num: true, render: (r) => el('b', { 'data-test': 'qty' }, fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: 'Jami (hamma joy)', num: true, render: (r) => fmtQty(r.product_total_qty) },
        { label: 'Minimal', num: true, render: (r) => (Number(r.min_stock) ? fmtQty(r.min_stock) : '—') },
        { label: 'Holat', render: (r) => (Number(r.qty) <= 0 ? badge('Tugagan', 'gray')
          : Number(r.min_stock) > 0 && Number(r.product_total_qty) <= Number(r.min_stock) ? badge('Kam', 'warn') : badge('OK', 'ok')) },
      ], shown, { empty: "Qoldiq topilmadi" }));
    } catch (e) {
      list.replaceChildren(errorBox(e));
    }
  };
  const search = el('input', { class: 'input grow', type: 'search', placeholder: 'Tovar nomi, SKU yoki shtrix-kod', value: st.term, 'data-test': 'stock-search',
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 250) });
  const wh = selectEl('wh', [['', 'Barcha skladlar'], ...warehouses.map((w) => [w.id, w.name])], st.wh, {
    class: 'input fit', onchange: (e) => { st.wh = e.target.value; load(); } });
  const only = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: st.onlyStock,
    onchange: (e) => { st.onlyStock = e.target.checked; load(); } }), ' Faqat qoldig‘i bor');
  load();
  return el('section', {}, title('Qoldiq'), el('div', { class: 'toolbar' }, search, wh, only), note, list);
}

// ---------- products ----------
function productDialog(p, lookups, done) {
  const v = (k, d = '') => (p && p[k] !== null && p[k] !== undefined ? p[k] : d);
  const body = el('div', { class: 'grid2' },
    field('SKU *', el('input', { class: 'input', name: 'sku', value: v('sku'), maxlength: 40, required: true, 'data-test': 'p-sku' })),
    field('Shtrix-kod', el('input', { class: 'input', name: 'barcode', value: v('barcode'), maxlength: 64, inputmode: 'numeric', 'data-test': 'p-barcode' })),
    field('Nomi *', el('input', { class: 'input span2', name: 'name', value: v('name'), maxlength: 200, required: true, 'data-test': 'p-name' })),
    field('Birlik *', selectEl('unit_code', lookups.units.map((u) => [u.code, u.name]), v('unit_code', 'dona'))),
    field('Kategoriya', selectEl('category_id', [['', '—'], ...lookups.categories.map((c) => [c.id, c.name])], v('category_id', ''))),
    field('Minimal qoldiq', el('input', { class: 'input', name: 'min_stock', type: 'number', step: 'any', min: '0', value: v('min_stock', 0) })),
    field("Tan narxi (so'm)", el('input', { class: 'input', name: 'cost_price', type: 'number', step: '0.01', min: '0', value: v('cost_price', 0) })),
    field("Sotuv narxi (so'm)", el('input', { class: 'input', name: 'sale_price', type: 'number', step: '0.01', min: '0', value: v('sale_price', 0) })),
    field('Izoh', el('textarea', { class: 'input span2', name: 'description', maxlength: 2000 }, v('description'))),
    el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' Faol'));
  openDialog({
    title: p ? 'Tovarni tahrirlash' : 'Yangi tovar', body,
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
      toast('Tovar saqlandi');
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
        { label: 'Shtrix-kod', render: (r) => r.barcode || '—' },
        { label: 'Nomi', render: (r) => [r.name, el('span', { class: 'sub' }, catName[r.category_id] || '')] },
        { label: 'Birlik', render: (r) => r.unit_code },
        { label: 'Minimal', num: true, render: (r) => fmtQty(r.min_stock) },
        { label: 'Tan narxi', num: true, render: (r) => fmtMoney(r.cost_price) },
        { label: 'Sotuv narxi', num: true, render: (r) => fmtMoney(r.sale_price) },
        { label: 'Holat', render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', 'data-test': 'edit-product',
          onclick: () => productDialog(r, lookups, load) }, 'Tahrirlash') : '') },
      ], rows, { empty: 'Tovar topilmadi' }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const search = el('input', { class: 'input grow', type: 'search', placeholder: 'Nomi, SKU yoki shtrix-kod', value: st.term, 'data-test': 'product-search',
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 250) });
  load();
  return el('section', {},
    title('Tovarlar', canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-product',
      onclick: () => productDialog(null, lookups, load) }, '+ Yangi tovar') : null),
    el('div', { class: 'toolbar' }, search), list);
}

// ---------- warehouses and locations ----------
function warehouseDialog(w, done) {
  const v = (k, d = '') => (w && w[k] !== null && w[k] !== undefined ? w[k] : d);
  openDialog({
    title: w ? 'Skladni tahrirlash' : 'Yangi sklad',
    body: el('div', { class: 'grid2' },
      field('Kod *', el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 20, required: true })),
      field('Nomi *', el('input', { class: 'input', name: 'name', value: v('name'), maxlength: 120, required: true })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' Faol')),
    onSubmit: async (fd) => {
      await rpc('save_warehouse', { p_id: w ? w.id : null, p_expected_version: w ? w.version : null,
        p_data: { code: fd.get('code'), name: fd.get('name'), active: fd.has('active') } });
      toast('Sklad saqlandi');
      await done();
    },
  });
}

function locationDialog(l, warehouses, selectedWh, done) {
  const v = (k, d = '') => (l && l[k] !== null && l[k] !== undefined ? l[k] : d);
  openDialog({
    title: l ? 'Joyni tahrirlash' : 'Yangi joy',
    body: el('div', { class: 'grid2' },
      field('Sklad *', selectEl('warehouse_id', warehouses.map((w) => [w.id, w.name]), v('warehouse_id', selectedWh))),
      field('Kod *', el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 30, required: true, placeholder: 'masalan A-01' })),
      field('Nomi', el('input', { class: 'input span2', name: 'name', value: v('name'), maxlength: 120 })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' Faol')),
    onSubmit: async (fd) => {
      await rpc('save_location', { p_id: l ? l.id : null, p_expected_version: l ? l.version : null,
        p_data: { warehouse_id: fd.get('warehouse_id'), code: fd.get('code'), name: fd.get('name') || '', active: fd.has('active') } });
      toast('Joy saqlandi');
      await done();
    },
  });
}

async function locationsView(c) {
  const st = memo.locations ??= { wh: '' };
  const canEdit = can(c.role, 'manager');
  const warehouses = await query('warehouses', (q) => q.order('name', { ascending: true }).limit(200));
  const whName = Object.fromEntries(warehouses.map((w) => [w.id, w.name]));
  const whBox = el('div');
  const locBox = el('div');
  const loadWh = async () => {
    const rows = await query('warehouses', (q) => q.order('name', { ascending: true }).limit(200));
    whBox.replaceChildren(table([
      { label: 'Kod', render: (r) => el('b', {}, r.code) },
      { label: 'Nomi', render: (r) => r.name },
      { label: 'Holat', render: (r) => activeBadge(r.active) },
      { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', onclick: () => warehouseDialog(r, c.reload) }, 'Tahrirlash') : '') },
    ], rows, { empty: "Sklad yo'q" }));
  };
  const loadLoc = async () => {
    locBox.replaceChildren(loading());
    try {
      const rows = await query('locations', (q) => {
        let x = q; if (st.wh) x = x.eq('warehouse_id', st.wh);
        return x.order('code', { ascending: true }).limit(1000);
      });
      locBox.replaceChildren(table([
        { label: 'Sklad', render: (r) => whName[r.warehouse_id] || '—' },
        { label: 'Joy kodi', render: (r) => el('b', {}, r.code) },
        { label: 'Nomi', render: (r) => r.name || '—' },
        { label: 'Holat', render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', 'data-test': 'edit-location',
          onclick: () => locationDialog(r, warehouses, st.wh, loadLoc) }, 'Tahrirlash') : '') },
      ], rows, { empty: "Joy yo'q" }));
    } catch (e) { locBox.replaceChildren(errorBox(e)); }
  };
  await loadWh();
  await loadLoc();
  const whFilter = selectEl('wh', [['', 'Barcha skladlar'], ...warehouses.map((w) => [w.id, w.name])], st.wh, {
    class: 'input fit', onchange: (e) => { st.wh = e.target.value; loadLoc(); } });
  return el('section', {},
    title('Skladlar', canEdit ? el('button', { class: 'btn pri', type: 'button', onclick: () => warehouseDialog(null, c.reload) }, '+ Yangi sklad') : null),
    whBox,
    title('Joylar (qator, rafa)', canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-location',
      onclick: () => locationDialog(null, warehouses, st.wh || warehouses[0]?.id, loadLoc) }, '+ Yangi joy') : null),
    el('div', { class: 'toolbar' }, whFilter), locBox);
}

// ---------- partners ----------
function partnerDialog(p, kind, done) {
  const v = (k, d = '') => (p && p[k] !== null && p[k] !== undefined ? p[k] : d);
  const kindLabel = (p ? p.kind : kind) === 'supplier' ? "Ta'minotchi" : 'Mijoz';
  openDialog({
    title: p ? `${kindLabel}ni tahrirlash` : `Yangi ${kindLabel.toLowerCase()}`,
    body: el('div', { class: 'grid2' },
      field('Kod *', el('input', { class: 'input', name: 'code', value: v('code'), maxlength: 20, required: true })),
      field('Nomi *', el('input', { class: 'input', name: 'name', value: v('name'), maxlength: 160, required: true })),
      field('Telefon', el('input', { class: 'input', name: 'phone', value: v('phone'), maxlength: 40, inputmode: 'tel' })),
      field('Email', el('input', { class: 'input', name: 'email', value: v('email'), maxlength: 120, inputmode: 'email' })),
      field('Manzil', el('input', { class: 'input span2', name: 'address', value: v('address'), maxlength: 300 })),
      field('STIR / INN', el('input', { class: 'input', name: 'tax_id', value: v('tax_id'), maxlength: 30 })),
      field('Izoh', el('input', { class: 'input', name: 'note', value: v('note'), maxlength: 500 })),
      el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' Faol')),
    onSubmit: async (fd) => {
      await rpc('save_partner', { p_id: p ? p.id : null, p_expected_version: p ? p.version : null,
        p_data: { kind: p ? p.kind : kind, code: fd.get('code'), name: fd.get('name'), phone: fd.get('phone') || '',
          email: fd.get('email') || '', address: fd.get('address') || '', tax_id: fd.get('tax_id') || '',
          note: fd.get('note') || '', active: fd.has('active') } });
      toast('Saqlandi');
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
        { label: 'Kod', render: (r) => el('b', {}, r.code) },
        { label: 'Nomi', render: (r) => r.name },
        { label: 'Telefon', render: (r) => r.phone || '—' },
        { label: 'Email', render: (r) => r.email || '—' },
        { label: 'STIR', render: (r) => r.tax_id || '—' },
        { label: 'Holat', render: (r) => activeBadge(r.active) },
        { label: '', render: (r) => (canEdit ? el('button', { class: 'btn small', type: 'button', onclick: () => partnerDialog(r, st.kind, load) }, 'Tahrirlash') : '') },
      ], rows, { empty: "Hamkor yo'q" }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const tab = (kind, label) => el('button', { type: 'button', 'aria-pressed': st.kind === kind ? 'true' : 'false',
    onclick: () => { st.kind = kind; c.reload(); } }, label);
  load();
  return el('section', {},
    title('Hamkorlar', canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-partner',
      onclick: () => partnerDialog(null, st.kind, load) }, '+ Yangi') : null),
    el('div', { class: 'tabs' }, tab('supplier', "Ta'minotchilar"), tab('customer', 'Mijozlar')), list);
}

// ---------- document forms: receipt, dispatch, transfer, adjustment ----------
async function docForm(c, type) {
  const isTransfer = type === 'transfer';
  const isAdjust = type === 'adjustment';
  const partnerKind = type === 'receipt' ? 'supplier' : type === 'dispatch' ? 'customer' : null;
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
  const productOpts = [['', '— tovar —'], ...products.map((p) => [p.id, `${p.sku} · ${p.name}`])];
  const locOpts = [['', '— joy —'], ...locations.map((l) => [l.id, `${whName[l.warehouse_id] ? whName[l.warehouse_id] + ' · ' : ''}${l.code}`])];
  const headings = { receipt: 'Kirim — tovar qabul qilish', dispatch: 'Chiqim — tovar berish', transfer: "Ko'chirish — skladlar orasida", adjustment: 'Tuzatish — inventarizatsiya' };

  const sess = { lines: [], key: crypto.randomUUID(), payload: null, lastLoc: locations[0]?.id || '' };
  const bc = el('input', { class: 'input grow', placeholder: 'Shtrix-kod (skanerlang yoki yozing, Enter)', inputmode: 'numeric', autocomplete: 'off', 'data-test': 'barcode' });
  const linesBox = el('div', { class: 'lines' });
  const errBox = el('div', { role: 'alert' });
  const okBox = el('div', { role: 'status' });
  const partnerSel = partnerKind ? selectEl('partner_id', [['', '— tanlang (ixtiyoriy)'], ...partners.map((p) => [p.id, `${p.name} (${p.code})`])], '', { 'data-test': 'partner' }) : null;
  const ref = el('input', { class: 'input', maxlength: 80, placeholder: 'Faktura, buyurtma yoki hujjat raqami', 'data-test': 'reference' });
  const note = el('input', { class: 'input', maxlength: 500, placeholder: isAdjust ? 'Sabab (majburiy)' : 'Izoh (ixtiyoriy)', 'data-test': 'note' });
  const submit = el('button', { class: 'btn pri', type: 'button', 'data-test': 'submit-doc' }, 'Saqlash');

  const hint = (pid, lid) => (pid && lid ? `Mavjud: ${fmtQty(onHand.get(pid + '|' + lid) ?? 0)} ${prodById.get(pid)?.unit_code || ''}` : '');
  const newLine = (pid = '') => ({ product_id: pid, location_id: sess.lastLoc, to_location_id: '', qty: '', dir: '+' });

  function lineRow(l, i) {
    const locSel = (val, label, onchange) => selectEl('loc', locOpts, val, { 'aria-label': label, onchange });
    const prod = selectEl('product', productOpts, l.product_id, { 'aria-label': `${i + 1}-qator tovari`, 'data-test': 'line-product',
      onchange: (e) => { l.product_id = e.target.value; renderLines(); } });
    const qty = el('input', { class: 'input', type: 'number', inputmode: 'decimal', step: 'any', min: '0', placeholder: 'Miqdor',
      value: l.qty, 'aria-label': `${i + 1}-qator miqdori`, 'data-test': 'line-qty', oninput: (e) => { l.qty = e.target.value; } });
    const remove = el('button', { class: 'btn ghost danger', type: 'button', 'aria-label': `${i + 1}-qatorni o'chirish`,
      onclick: () => { sess.lines.splice(i, 1); renderLines(); } }, '✕');
    const dirSel = isAdjust ? selectEl('dir', [['+', "+ qo'shish"], ['-', "− kamaytirish"]], l.dir, {
      'aria-label': 'yo‘nalish', onchange: (e) => { l.dir = e.target.value; } }) : null;
    if (isTransfer) {
      return el('div', { class: 'line transfer' }, prod,
        el('div', {}, el('span', { class: 'sub' }, 'Qayerdan'),
          locSel(l.location_id, `${i + 1}-qator qayerdan`, (e) => { l.location_id = e.target.value; sess.lastLoc = l.location_id || sess.lastLoc; renderLines(); }),
          el('span', { class: 'sub' }, hint(l.product_id, l.location_id))),
        el('div', {}, el('span', { class: 'sub' }, 'Qayerga'),
          locSel(l.to_location_id, `${i + 1}-qator qayerga`, (e) => { l.to_location_id = e.target.value; })),
        qty, remove);
    }
    return el('div', { class: 'line' }, prod,
      el('div', {}, locSel(l.location_id, `${i + 1}-qator joy`, (e) => { l.location_id = e.target.value; sess.lastLoc = l.location_id || sess.lastLoc; renderLines(); }),
        el('span', { class: 'sub' }, hint(l.product_id, l.location_id))),
      dirSel ? el('div', {}, dirSel) : null,
      qty, remove);
  }
  function renderLines() {
    if (!sess.lines.length) {
      linesBox.replaceChildren(el('div', { class: 'empty' }, "Qator yo'q. Shtrix-kodni yozing yoki «+ Bo‘sh qator» tugmasini bosing."));
      return;
    }
    linesBox.replaceChildren(...sess.lines.map((l, i) => lineRow(l, i)));
  }
  function addByBarcode() {
    const code = bc.value.trim();
    if (!code) return;
    const p = products.find((x) => x.barcode === code) || products.find((x) => x.sku === code.toUpperCase());
    if (!p) { toast(`Tovar topilmadi: ${code}`, true); return; }
    const empty = sess.lines.find((l) => !l.product_id);
    if (empty) empty.product_id = p.id; else sess.lines.push(newLine(p.id));
    bc.value = '';
    renderLines();
    bc.focus();
    toast(`Qo'shildi: ${p.name}`);
  }
  bc.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addByBarcode(); } });

  const fail = (msg) => { errBox.replaceChildren(errorBox(msg)); okBox.replaceChildren(); return null; };

  async function send() {
    errBox.replaceChildren(); okBox.replaceChildren();
    if (!sess.lines.length) return fail("Kamida bitta qator qo'shing");
    const lines = [];
    for (const [i, l] of sess.lines.entries()) {
      const n = i + 1;
      if (!l.product_id) return fail(`${n}-qator: tovar tanlang`);
      const q = Number(String(l.qty).replace(',', '.'));
      if (!Number.isFinite(q) || q <= 0) return fail(`${n}-qator: miqdor 0 dan katta bo'lishi kerak`);
      if (isTransfer) {
        if (!l.location_id || !l.to_location_id) return fail(`${n}-qator: qayerdan va qayerga joyni tanlang`);
        if (l.location_id === l.to_location_id) return fail(`${n}-qator: joylar bir xil bo'lmasin`);
        lines.push({ product_id: l.product_id, from_location_id: l.location_id, to_location_id: l.to_location_id, qty: q });
      } else {
        if (!l.location_id) return fail(`${n}-qator: joyni tanlang`);
        lines.push({ product_id: l.product_id, location_id: l.location_id, qty: isAdjust && l.dir === '-' ? -q : q });
      }
    }
    if (isAdjust && note.value.trim().length < 3) return fail('Tuzatish uchun sabab yozing (kamida 3 belgi)');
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
        toast(res.status === 'duplicate' ? `Bu hujjat allaqachon saqlangan: ${res.doc_no}` : `Saqlandi: ${res.doc_no}`);
        await c.reload();
      } catch (e) {
        errBox.replaceChildren(errorBox(e));
      }
    });
  }
  submit.addEventListener('click', send);

  const addLineButton = el('button', { class: 'btn ghost', type: 'button', 'data-test': 'add-line',
    onclick: () => { sess.lines.push(newLine()); renderLines(); } }, '+ Bo‘sh qator');
  sess.lines.push(newLine());
  renderLines();

  return el('section', { class: 'docform' },
    title(headings[type]),
    el('div', { class: 'panel' },
      el('div', { class: 'toolbar' }, bc, el('button', { class: 'btn', type: 'button', onclick: addByBarcode }, "+ Qo'shish"), addLineButton),
      linesBox,
      el('div', { class: 'grid2' },
        partnerSel ? field(partnerKind === 'supplier' ? "Ta'minotchi" : 'Mijoz', partnerSel) : null,
        field(isAdjust ? 'Hujjat (ixtiyoriy)' : 'Faktura / hujjat raqami', ref),
        field(isAdjust ? 'Sabab *' : 'Izoh', note)),
      errBox, okBox,
      el('div', { class: 'actions' }, submit)));
}

// ---------- documents (history) ----------
async function showDocument(doc) {
  const lines = await query('v_transactions', (q) => q.eq('document_id', doc.id).order('line_no', { ascending: true }).limit(500));
  openDialog({
    title: `${doc.doc_no} — ${DOC_LABEL[doc.doc_type] || doc.doc_type}`, wide: true, submitLabel: 'Yopish',
    body: el('div', {},
      el('p', { class: 'muted' }, [fmtDate(doc.created_at), ' · ', doc.created_by_name, doc.partner_name ? ' · ' + doc.partner_name : '', doc.reference ? ' · ' + doc.reference : '']),
      doc.note ? el('p', {}, doc.note) : null,
      table([
        { label: 'Tovar', render: (r) => [r.product_name, el('span', { class: 'sub' }, r.sku)] },
        { label: 'Joy', render: (r) => `${r.warehouse_name} · ${r.location_code}` },
        { label: 'Miqdor', num: true, render: (r) => el('b', { class: Number(r.qty) < 0 ? 'minus' : 'plus' }, (Number(r.qty) > 0 ? '+' : '') + fmtQty(r.qty) + ' ' + r.unit_code) },
        { label: 'Qoldiq (keyin)', num: true, render: (r) => fmtQty(r.balance_after) },
      ], lines, { empty: 'Qatorlar yo‘q' })),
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
        { label: 'Hujjat', render: (r) => [el('b', {}, r.doc_no), el('span', { class: 'sub' }, fmtDate(r.created_at))] },
        { label: 'Turi', render: (r) => DOC_LABEL[r.doc_type] || r.doc_type },
        { label: 'Hamkor / hujjat', render: (r) => [r.partner_name || '—', el('span', { class: 'sub' }, r.reference || '')] },
        { label: 'Izoh', render: (r) => r.note || '—' },
        { label: 'Kim', render: (r) => r.created_by_name },
        { label: 'Qatorlar', num: true, render: (r) => String(r.line_count) },
      ], rows, {
        empty: "Hujjat topilmadi",
        rowProps: (r) => ({ class: 'clickable', 'data-test': 'doc-row', onclick: () => showDocument(r) }),
      }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const types = [['', 'Barcha turlar'], ['receipt', 'Kirim'], ['dispatch', 'Chiqim'], ['transfer', "Ko'chirish"], ['adjustment', 'Tuzatish']];
  load();
  return el('section', {}, title('Hujjatlar'),
    el('div', { class: 'toolbar' },
      selectEl('type', types, st.type, { class: 'input fit', onchange: (e) => { st.type = e.target.value; load(); } }),
      el('input', { class: 'input grow', type: 'search', placeholder: 'Hujjat raqami (masalan KIR-2026-000001)', value: st.term,
        oninput: debounce((e) => { st.term = e.target.value; load(); }, 300) })),
    list);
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
        { label: 'Vaqt', render: (r) => fmtDate(r.occurred_at) },
        { label: 'Kim', render: (r) => el('b', {}, r.actor_name || '—') },
        { label: 'Amal', render: (r) => r.action },
        { label: 'Obyekt', render: (r) => r.entity },
        { label: 'Tafsilot', render: (r) => el('span', { class: 'sub' }, Object.entries(r.details || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')) },
      ], rows, { empty: "Yozuv yo'q" }));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  load();
  return el('section', {}, title('Faollik jurnali'),
    el('div', { class: 'toolbar' }, el('input', { class: 'input grow', type: 'search', placeholder: 'Amal bo‘yicha qidirish (masalan post_receipt)', value: st.term,
      oninput: debounce((e) => { st.term = e.target.value; load(); }, 300) })),
    list);
}

// ---------- users (admin) ----------
async function usersView() {
  const rows = await query('profiles', (q) => q.order('full_name', { ascending: true }).limit(500));
  const body = rows.map((u) => {
    const name = el('input', { class: 'input', value: u.full_name, maxlength: 120, 'aria-label': 'Ism' });
    const role = selectEl('role', Object.entries(ROLE_LABEL), u.role, { 'aria-label': 'Rol' });
    const active = el('input', { type: 'checkbox', checked: u.active, 'aria-label': 'Faol' });
    const save = el('button', { class: 'btn small pri', type: 'button', 'data-test': 'save-user' }, 'Saqlash');
    save.addEventListener('click', () => busy(save, async () => {
      try {
        await rpc('admin_set_profile', { p_user: u.id, p_role: role.value, p_active: active.checked, p_full_name: name.value });
        toast('Foydalanuvchi saqlandi');
      } catch (e) { toast(describeError(e), true); }
    }));
    return { cells: [name, role, el('label', { class: 'check' }, active), save], u };
  });
  return el('section', {}, title('Foydalanuvchilar'),
    el('div', { class: 'notice' }, "Yangi foydalanuvchini Supabase'da Authentication → Users → Invite user orqali qo'shing. U bu ro'yxatda faolsiz holatda paydo bo'ladi: rolini tanlab, faollashtiring."),
    rows.length ? el('div', { class: 'tablewrap' }, el('table', { class: 'grid' },
      el('thead', {}, el('tr', {}, ['Ism', 'Rol', 'Faol', ''].map((h) => el('th', {}, h)))),
      el('tbody', {}, body.map((b) => el('tr', {}, b.cells.map((cell, i) => el('td', { 'data-label': ['Ism', 'Rol', 'Faol', ''][i] }, cell))))))) : el('div', { class: 'empty' }, "Foydalanuvchi yo'q"));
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
    field('Kod (lotin, raqam)', el('input', { class: 'input', name: 'code', maxlength: 12, 'data-test': 'unit-code' })),
    field('Nomi', el('input', { class: 'input', name: 'name', maxlength: 40 })));
  const unitBox = el('div');
  const reloadUnits = async () => {
    const rows = await query('units', (q) => q.order('code', { ascending: true }).limit(200));
    unitBox.replaceChildren(table([
      { label: 'Kod', render: (r) => el('b', {}, r.code) },
      { label: 'Nomi', render: (r) => r.name },
      { label: 'Holat', render: (r) => activeBadge(r.active) },
    ], rows, { empty: "Birlik yo'q" }));
  };
  const saveUnit = el('button', { class: 'btn pri', type: 'button', 'data-test': 'save-unit' }, "Birlik qo'shish");
  saveUnit.addEventListener('click', () => busy(saveUnit, async () => {
    const code = unitForm.querySelector('[name=code]').value.trim();
    const name = unitForm.querySelector('[name=name]').value.trim();
    try {
      await rpc('save_unit', { p_code: code, p_data: { name, active: true } });
      toast('Birlik saqlandi');
      await reloadUnits();
    } catch (e) { toast(describeError(e), true); }
  }));
  await reloadUnits();

  const catName = Object.fromEntries(categories.map((x) => [x.id, x.name]));
  const catSel = selectEl('parent_id', [['', '— yo‘q (asosiy)'], ...categories.map((x) => [x.id, x.name])], '');
  const catName2 = el('input', { class: 'input', maxlength: 120, 'aria-label': 'Kategoriya nomi', 'data-test': 'cat-name' });
  const saveCat = el('button', { class: 'btn pri', type: 'button', 'data-test': 'save-cat' }, "Kategoriya qo'shish");
  saveCat.addEventListener('click', () => busy(saveCat, async () => {
    try {
      await rpc('save_category', { p_id: null, p_expected_version: null, p_data: { name: catName2.value.trim(), parent_id: catSel.value || null, active: true } });
      toast('Kategoriya saqlandi');
      await c.reload();
    } catch (e) { toast(describeError(e), true); }
  }));

  let integrity = el('div');
  const checkBtn = el('button', { class: 'btn', type: 'button', 'data-test': 'integrity' }, 'Tekshirish');
  checkBtn.addEventListener('click', () => busy(checkBtn, async () => {
    integrity.replaceChildren(loading());
    try {
      const rows = await rpc('check_stock_integrity');
      if (!rows.length) {
        integrity.replaceChildren(el('div', { class: 'ok-box', role: 'status' }, 'Xatolik topilmadi: qoldiqlar harakatlar tarixiga to‘liq mos.'));
      } else {
        const pn = Object.fromEntries(products.map((p) => [p.id, p.sku]));
        const ln = Object.fromEntries(locations.map((l) => [l.id, l.code]));
        integrity.replaceChildren(el('div', { class: 'error', role: 'alert' }, `${rows.length} ta nomuvofiqlik topildi. Administrator bilan bog‘laning.`),
          table([
            { label: 'Tovar', render: (r) => pn[r.mismatch_product_id] || r.mismatch_product_id },
            { label: 'Joy', render: (r) => ln[r.mismatch_location_id] || r.mismatch_location_id },
            { label: 'Qoldiq', num: true, render: (r) => fmtQty(r.balance_qty) },
            { label: 'Harakatlar yig‘indisi', num: true, render: (r) => fmtQty(r.ledger_qty) },
          ], rows));
      }
    } catch (e) { integrity.replaceChildren(errorBox(e)); }
  }));

  return el('section', {}, title('Sozlamalar'),
    el('div', { class: 'panel' }, el('h2', {}, 'Birliklar'), unitBox,
      el('div', { class: 'toolbar' }, unitForm), saveUnit),
    el('div', { class: 'panel' }, el('h2', {}, 'Kategoriyalar'),
      el('div', { class: 'tablewrap' }, table([
        { label: 'Nomi', render: (r) => r.name },
        { label: 'Ota kategoriya', render: (r) => catName[r.parent_id] || '—' },
        { label: 'Holat', render: (r) => activeBadge(r.active) },
      ], categories, { empty: "Kategoriya yo'q" })),
      el('div', { class: 'grid2' }, field('Nomi', catName2), field('Ota kategoriya', catSel)),
      el('div', { class: 'actions' }, saveCat)),
    admin ? el('div', { class: 'panel' }, el('h2', {}, 'Qoldiq tekshiruvi'),
      el('p', { class: 'muted' }, 'Har bir joydagi qoldiq harakatlar tarixining yig‘indisiga mosligini tekshiradi.'),
      checkBtn, integrity) : null);
}

// ---------- routes ----------
export const ROUTES = [
  { id: 'dashboard', title: 'Bosh sahifa', min: 'viewer', render: dashboard },
  { id: 'stock', title: 'Qoldiq', min: 'viewer', render: stockView },
  { id: 'receive', title: 'Kirim', min: 'operator', render: (c) => docForm(c, 'receipt') },
  { id: 'dispatch', title: 'Chiqim', min: 'operator', render: (c) => docForm(c, 'dispatch') },
  { id: 'transfer', title: "Ko'chirish", min: 'operator', render: (c) => docForm(c, 'transfer') },
  { id: 'adjust', title: 'Tuzatish', min: 'manager', render: (c) => docForm(c, 'adjustment') },
  { id: 'documents', title: 'Hujjatlar', min: 'viewer', render: documentsView },
  { id: 'products', title: 'Tovarlar', min: 'viewer', render: productsView },
  { id: 'locations', title: 'Skladlar va joylar', min: 'viewer', render: locationsView },
  { id: 'partners', title: 'Hamkorlar', min: 'viewer', render: partnersView },
  { id: 'activity', title: 'Faollik jurnali', min: 'manager', render: activityView },
  { id: 'settings', title: 'Sozlamalar', min: 'manager', render: settingsView },
  { id: 'users', title: 'Foydalanuvchilar', min: 'admin', render: usersView },
];
