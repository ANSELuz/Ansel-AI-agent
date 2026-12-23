// Catalog: the products with filters and pictures, and the product page. The product page has the four movements
// (Kirim, Chiqim, Ko'chirish, Tuzatish); then the warehouse and the place, the labels, the details and the history.
import { rpc, query, queryAll, allProducts, describeError } from './api.js';
import { el, field, selectEl, table, openDialog, showSheet, toast, errorBox, fmtQty, fmtDate, debounce } from './ui.js';
import { t } from './i18n.js';
import { can } from './roles.js';
import { memo, loading, title, badge, activeBadge, docLabel, partnerLine, codeOf } from './common.js';
import { latestRate, moneyPair } from './value.js';
import { photoSlot, photosFor } from './photos.js';
import { moveDialog } from './dialogs.js';

// "warehouse · code" for every place, by place id.
export async function placeMap() {
  const [warehouses, locations] = await Promise.all([
    query('warehouses', (q) => q.order('name').limit(200)),
    queryAll('locations', (q) => q.order('code').order('id')),
  ]);
  const wh = new Map(warehouses.map((w) => [w.id, w.name]));
  return new Map(locations.map((l) => [l.id, `${wh.get(l.warehouse_id) || '—'} · ${l.code}`]));
}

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
    field(t('Izoh'), el('textarea', { class: 'input span2', name: 'description', maxlength: 2000 }, v('description'))),
    el('label', { class: 'check span2' }, el('input', { type: 'checkbox', name: 'active', checked: v('active', true) }), ' ' + t('Faol')));
  openDialog({
    title: p ? t('Tovarni tahrirlash') : t('Yangi tovar'), body,
    onSubmit: async (fd) => {
      await rpc('save_product', {
        p_id: p ? p.id : null,
        p_expected_version: p ? p.version : null,
        p_data: {
          sku: codeOf(fd.get('sku'), { sku: true }), barcode: fd.get('barcode'), name: fd.get('name'), unit_code: fd.get('unit_code'),
          category_id: fd.get('category_id') || null, min_stock: fd.get('min_stock') || '0',
          cost_price: fd.get('cost_price') || '0', sale_price: p ? p.sale_price : '0', // not shown; a saved one is kept
          description: fd.get('description') || '', active: fd.has('active'),
        },
      });
      toast(t('Tovar saqlandi'));
      await done();
    },
  });
}

function productCard(p, totals, catName) {
  const total = totals.get(p.id) || 0;
  return el('a', { class: 'pcard', href: '#/product/' + encodeURIComponent(p.id), 'data-test': 'product-card' },
    photoSlot(p.id, 'th-lg'),
    el('span', { class: 'pc-main' },
      el('b', {}, p.name),
      el('span', { class: 'sub' }, [p.sku, p.barcode, catName[p.category_id]].filter(Boolean).join(' · ')),
      p.active ? null : badge(t('O‘chirilgan'), 'gray')),
    el('span', { class: 'pc-right' },
      el('b', { class: total <= 0 ? 'minus' : '' }, fmtQty(total) + ' ' + p.unit_code)));
}

// ---------- removing and bringing back ----------
// A product that was never used is deleted. One with a history is only taken off the catalogue and the lists, so
// the history keeps its name (the server decides which). Goods on a shelf and an active label come first.
function removeProduct(p, { total, used, label }) {
  const name = el('p', {}, el('b', {}, p.name), ` · ${p.sku}`);
  if (total > 0 || label) {
    const why = total > 0
      ? t('Omborda bu tovardan hali {qty} {unit} bor. Avval «Chiqim» yoki «Tuzatish» qilib qoldiqni nolga tushiring, keyin o‘chiring.', { qty: fmtQty(total), unit: p.unit_code })
      : t('Bu tovarda faol QR yorliq bor ({code}). Avval yorliqni ochib, uni o‘chiring.', { code: label.code });
    const sheet = showSheet({
      content: el('div', {}, el('h2', {}, t('Tovarni hozir o‘chirib bo‘lmaydi')), name, el('p', { class: 'notice', 'data-test': 'remove-blocked' }, why)),
      actions: el('div', { class: 'actions' }, el('button', { type: 'button', class: 'btn', onclick: () => sheet.close() }, t('Yopish'))),
    });
    return;
  }
  openDialog({
    title: t('Tovarni o‘chirish'),
    body: el('div', {}, name, el('p', { class: 'muted', 'data-test': 'remove-what' }, used
      ? t('Tovar katalog va ro‘yxatlardan olib tashlanadi. Harakatlar tarixi saqlanadi, kerak bo‘lsa «O‘chirilgan» bo‘limidan qaytarasiz.')
      : t('Bu tovar hali ishlatilmagan: butunlay o‘chiriladi va uni qaytarib bo‘lmaydi.'))),
    submitLabel: t('O‘chirish'),
    onSubmit: async () => {
      await rpc('remove_product', { p_id: p.id, p_expected_version: p.version });
      toast(t('Tovar o‘chirildi'));
      location.hash = '#/products';
    },
  });
}

// A removed product comes back as it was: saved again, switched on.
async function restoreProduct(p) {
  await rpc('save_product', { p_id: p.id, p_expected_version: p.version, p_data: {
    sku: p.sku, barcode: p.barcode || '', name: p.name, unit_code: p.unit_code, category_id: p.category_id || null,
    min_stock: String(p.min_stock), cost_price: String(p.cost_price), sale_price: String(p.sale_price),
    description: p.description || '', active: true } });
  toast(t('Tovar qaytarildi'));
}

// ---------- catalog ----------
export async function productsView(c) {
  const st = memo.products ??= { term: '', filter: 'all' };
  const canEdit = can(c.role, 'manager');
  const [units, categories] = await Promise.all([
    query('units', (q) => q.eq('active', true).order('code', { ascending: true }).limit(200)),
    query('categories', (q) => q.eq('active', true).order('name', { ascending: true }).limit(500)),
  ]);
  const catName = Object.fromEntries(categories.map((x) => [x.id, x.name]));
  const lookups = { units, categories };
  const chipBox = el('div', { class: 'chips', role: 'group', 'aria-label': t('Filtr') });
  const list = el('div');
  const load = async () => {
    list.replaceChildren(loading());
    try {
      // The totals need only each line's product and quantity. The product list is kept for a minute (api.js).
      const [products, stock] = await Promise.all([
        allProducts(),
        queryAll('v_stock', (q) => q.order('product_id').order('location_id'), 'product_id,qty'),
      ]);
      const totals = new Map();
      for (const r of stock) totals.set(r.product_id, (totals.get(r.product_id) || 0) + Number(r.qty));
      const isLow = (p) => p.active && Number(p.min_stock) > 0 && (totals.get(p.id) || 0) <= Number(p.min_stock);
      const isZero = (p) => p.active && !((totals.get(p.id) || 0) > 0);
      // A removed product (inactive) is listed only under "O‘chirilgan".
      const isListed = (p) => p.active;
      const counts = { all: products.filter(isListed).length, low: products.filter(isLow).length, zero: products.filter(isZero).length,
        inactive: products.filter((p) => !p.active).length };
      const pass = { all: isListed, low: isLow, zero: isZero, inactive: (p) => !p.active }[st.filter] || isListed;
      const term = st.term.trim().toLowerCase();
      const match = (p) => !term || [p.name, p.sku, p.barcode].some((x) => String(x || '').toLowerCase().includes(term));
      const rows = products.filter((p) => pass(p) && match(p));
      const shown = rows.slice(0, 300);
      // The pictures are not read here: each card reads its own when it comes into view (photos.js).
      chipBox.replaceChildren(...[['all', t('Hammasi'), counts.all], ['low', t('Kam qolgan'), counts.low],
        ['zero', t('Qoldig‘i yo‘q'), counts.zero], ['inactive', t('O‘chirilgan'), counts.inactive]].map(([key, label, n]) =>
        el('button', { class: 'chip', type: 'button', 'aria-pressed': String(st.filter === key), 'data-filter': key,
          onclick: () => { st.filter = key; load(); } }, `${label} (${n})`)));
      list.replaceChildren(shown.length
        ? el('div', { class: 'cards', 'data-test': 'product-list' }, shown.map((p) => productCard(p, totals, catName)),
            rows.length > shown.length ? el('p', { class: 'muted' }, t('Yana {n} ta tovar bor — qidiruvni aniqlashtiring', { n: rows.length - shown.length })) : null)
        : el('div', { class: 'empty' }, t('Tovar topilmadi')));
    } catch (e) { list.replaceChildren(errorBox(e)); }
  };
  const search = el('input', { class: 'input grow', type: 'search', placeholder: t('Nomi, SKU yoki shtrix-kod'), value: st.term, 'data-test': 'product-search',
    oninput: debounce((e) => { st.term = e.target.value; load(); }, 250) });
  load();
  return el('section', {},
    title(t('Katalog'), canEdit ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-product',
      onclick: () => productDialog(null, lookups, load) }, t('+ Yangi tovar')) : null),
    el('div', { class: 'toolbar' }, search),
    chipBox,
    list);
}

// ---------- product page ----------
// Per person: how much each one brought in, took out and adjusted, from this product's history.
function personSums(hist) {
  const sums = new Map();
  for (const h of hist) {
    const k = h.created_by_name || '—';
    const a = sums.get(k) || { name: k, kirim: 0, chiqim: 0, tuz: 0 };
    const q = Number(h.qty) || 0;
    if (h.doc_type === 'adjustment') a.tuz += q;
    else if (q > 0) a.kirim += q;
    else a.chiqim += -q;
    sums.set(k, a);
  }
  return [...sums.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// The product page: the actions on the product (Kirim, Chiqim, Ko'chirish, Tuzatish) come first, then where the goods
// are (warehouse first), the labels, the details, and the history with who moved what.
export async function productView(c) {
  const id = c.arg;
  const canEdit = can(c.role, 'manager');
  const canStock = can(c.role, 'operator');
  const [rows, stock, tags, places, rate, photos, history, units, categories] = await Promise.all([
    query('products', (q) => q.eq('id', id).limit(1)),
    query('v_stock', (q) => q.eq('product_id', id).order('warehouse_name').order('location_code').limit(500)),
    query('qr_tags', (q) => q.eq('product_id', id).order('created_at', { ascending: false }).limit(200)),
    placeMap(),
    latestRate(),
    photosFor([id]),
    query('v_transactions', (q) => q.eq('product_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300)),
    query('units', (q) => q.eq('active', true).order('code', { ascending: true }).limit(200)),
    query('categories', (q) => q.eq('active', true).order('name', { ascending: true }).limit(500)),
  ]);
  const p = rows[0];
  if (!p) return el('section', {}, title(t('Tovar')), errorBox(new Error(t('Tovar topilmadi'))));
  const photo = photos.get(p.id);
  const onShelf = stock.filter((r) => Number(r.qty) > 0);
  const total = onShelf.reduce((s, r) => s + Number(r.qty), 0);
  const unit = p.unit_code;
  // The movement dialogs start from the first place that has goods.
  const first = onShelf[0] || null;
  const act = (kind, label, test, cls = 'btn') => el('button', { type: 'button', class: cls, 'data-test': test,
    onclick: () => moveDialog({ kind, productId: p.id, presetWh: first?.warehouse_id || '', presetLoc: first?.location_id || '',
      done: () => c.reload() }) }, label);
  // Removing it. A product that was ever moved or labelled is kept for its history.
  const used = history.length > 0 || tags.length > 0;
  const label = tags.find((x) => x.status === 'active' && !x.deleted_at) || null;
  const removeButton = () => el('button', { type: 'button', class: 'btn danger', 'data-test': 'act-remove',
    onclick: () => removeProduct(p, { total, used, label }) }, t('O‘chirish'));
  // No goods are posted to a removed product (the server refuses), so it offers only to come back.
  const actions = p.active && (canStock || canEdit) ? el('div', { class: 'acts', 'data-test': 'product-actions' },
    canStock ? act('in', '＋ ' + t('Kirim'), 'act-in', 'btn pri') : null,
    canStock ? act('out', '− ' + t('Chiqim'), 'act-out') : null,
    canStock ? act('move', '⇄ ' + t("Ko'chirish"), 'act-move') : null,
    canEdit ? act('fix', '✎ ' + t('Tuzatish'), 'act-fix') : null,
    canEdit ? removeButton() : null) : null;
  const restore = async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await restoreProduct(p);
      await c.reload();
    } catch (err) {
      toast(describeError(err), true);
      button.disabled = false;
    }
  };
  const gone = p.active ? null : el('div', { class: 'notice', 'data-test': 'product-removed' },
    el('p', {}, t('Bu tovar o‘chirilgan: katalog va ro‘yxatlarda ko‘rinmaydi, tarixi saqlanadi.')),
    canEdit ? el('div', { class: 'acts' },
      el('button', { type: 'button', class: 'btn pri', 'data-test': 'act-restore', onclick: restore }, t('Qaytarish')),
      used ? null : removeButton()) : null);

  // Warehouse and place first: where the goods are, place by place.
  const where = el('section', { class: 'card where', 'data-test': 'product-where' },
    el('div', { class: 'eyebrow' }, t('Qayerda')),
    onShelf.length
      ? el('div', {},
          table([
            { label: t('Sklad'), render: (r) => r.warehouse_name },
            { label: t('Joy'), render: (r) => [r.location_code, el('span', { class: 'sub' }, r.location_name || '')] },
            { label: t('Qoldiq'), num: true, render: (r) => el('b', {}, fmtQty(r.qty) + ' ' + unit) },
          ], onShelf),
          el('p', { class: 'where-total', 'data-test': 'product-total' }, t('Jami qoldiq: {qty} {unit}', { qty: fmtQty(total), unit })))
      : el('p', { class: 'muted' }, t('Qoldiq yo‘q')));

  // Then: the labels on this product (a deleted label stays in the list, with who deleted it).
  const labels = el('section', { class: 'card', 'data-test': 'product-labels' },
    el('h2', {}, t('QR yorliqlar')),
    table([
      { label: t('Kod'), render: (r) => el('a', { href: '#/tag/' + encodeURIComponent(r.code), 'data-test': 'label-link' }, r.code) },
      { label: t('Joy'), render: (r) => places.get(r.location_id) || '—' },
      { label: t('Miqdor'), num: true, render: (r) => fmtQty(r.qty) + ' ' + unit },
      { label: t('Holat'), render: (r) => (r.deleted_at ? badge(t('O‘chirilgan'), 'gray')
        : r.status === 'written_off' ? badge(t('Spisanie'), 'bad') : badge(t('Faol'), 'ok')) },
      { label: t('Kim qo‘shdi'), render: (r) => r.created_by_name || '—' },
      { label: t('Kim o‘chirdi / spisdi'), render: (r) => r.deleted_by_name || r.written_off_by_name || '—' },
    ], tags, { empty: t('QR yorliq yo‘q') }));

  // Details: the picture, the codes, the cost price in so'm and dollars.
  const details = el('section', { class: 'card', 'data-test': 'product-details' },
    el('div', { class: 'tag-prod' },
      photo ? el('img', { class: 'photo-lg', src: photo, alt: '' }) : el('div', { class: 'photo-lg ph' }, '📦'),
      el('div', {},
        el('h2', { 'data-test': 'product-name' }, p.name),
        el('p', { class: 'sub' }, `SKU ${p.sku}`),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Shtrix-kod')), el('b', {}, p.barcode || '—')),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Birlik')), el('b', {}, unit)),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Minimal qoldiq')), el('b', {}, fmtQty(p.min_stock))),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Tan narxi')), el('b', {}, ...moneyPair(p.cost_price, rate))),
        el('div', { class: 'row-wrap' }, p.active ? activeBadge(true) : badge(t('O‘chirilgan'), 'gray')))),
    p.description ? el('p', { class: 'desc' }, p.description) : null,
    canEdit ? el('div', { class: 'actions' }, el('button', { class: 'btn', type: 'button', 'data-test': 'edit-product',
      onclick: () => productDialog(p, { units, categories }, () => c.reload()) }, t('Tahrirlash'))) : null);

  // Last: who brought in, took out and adjusted this product, and the movements themselves.
  const sums = personSums(history);
  const movements = el('section', { class: 'card', 'data-test': 'product-history' },
    el('h2', {}, t("Kim qancha qo'shdi va oldi")),
    table([
      { label: t('Kim'), render: (r) => el('b', {}, r.name) },
      { label: t("Qo'shgan / kirim"), num: true, render: (r) => el('span', { class: 'plus' }, `+${fmtQty(r.kirim)} ${unit}`) },
      { label: t('Olgan / chiqim'), num: true, render: (r) => el('span', { class: 'minus' }, `−${fmtQty(r.chiqim)} ${unit}`) },
      { label: t('Tuzatish'), num: true, render: (r) => (r.tuz ? (r.tuz > 0 ? '+' : '') + fmtQty(r.tuz) + ' ' + unit : '—') },
    ], sums, { empty: t('Harakat yo‘q') }),
    el('h2', { class: 'mt' }, t('Harakatlar tarixi ({n})', { n: history.length })),
    table([
      { label: t('Vaqt'), render: (r) => fmtDate(r.created_at) },
      { label: t('Hujjat'), render: (r) => [r.doc_no, el('span', { class: 'sub' }, docLabel(r.doc_type)), partnerLine(r)] },
      { label: t('Joy'), render: (r) => `${r.warehouse_name} · ${r.location_code}` },
      { label: t('Miqdor'), num: true, render: (r) => el('b', { class: Number(r.qty) < 0 ? 'minus' : 'plus' },
        (Number(r.qty) > 0 ? '+' : '') + fmtQty(r.qty) + ' ' + unit) },
      { label: t('Qoldiq (keyin)'), num: true, render: (r) => fmtQty(r.balance_after) + ' ' + unit },
      { label: t('Kim'), render: (r) => r.created_by_name || '—' },
    ], history, { empty: t('Harakat yo‘q') }),
    history.length >= 300 ? el('p', { class: 'muted' }, t("Oxirgi 300 ta harakat ko'rsatilgan.")) : null);

  return el('section', { class: 'product-page' }, title(p.name), gone, actions, where, labels, details, movements);
}
