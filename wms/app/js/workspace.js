// The warehouse workspace: the ANSEL UZ "Sklad" screens, with the same tabs, layout and wording.
// Quantities change only through stock documents (post_stock_document). A quantity correction is a signed change
// (+ or -) on the server's current balance, never a typed absolute value, so it cannot overwrite someone else's change.
// The rules are checked on the server; this file shows the data and collects what the user types.
import { rpc, query, queryAll, sb, toAppError, AppError, describeError, allProducts, allPeople } from './api.js';
import { photosFor, photoSlot } from './photos.js';
import { el, toast, errorBox, openDialog, showSheet, field, fmtQty, fmtMoney, fmtDate, debounce, selectEl } from './ui.js';
import { t } from './i18n.js';
import { can } from './roles.js';
import { moveDialog, warehouseDialog, locationDialog, stockPoster } from './dialogs.js';
import { valueCard } from './value.js';
import { serverUsage, storageBanner } from './storage.js';
import { saveFile, csvText } from './files.js';
import { xlsxBytes, XLSX_MIME } from './xlsx.js';
import { PERIODS, loadAnalysis, analysisBody, saveAnalysisReport } from './analysis.js';
import { newId } from './ids.js';

// Screen state kept while the app is open (the same filters come back after switching tabs).
const ws = { tab: '', wh: '', row: '', q: '', low: false, logWh: '', logAct: '', logMode: 'moves', ana: { days: 30 } };
// The "Hammasi" choice: every active warehouse together. It is not a warehouse id, so it never matches one.
const ALL_WH = 'all';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekKeyOf = (d = new Date()) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return ymd(x);
};
const weekRange = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  const f = (x) => `${pad(x.getDate())}.${pad(x.getMonth() + 1)}.${x.getFullYear()}`;
  return `${f(new Date(y, m - 1, d))} – ${f(new Date(y, m - 1, d + 6))}`;
};
const fname = (s) => String(s || 'sklad').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'sklad';
const num = (x) => String(Math.round(Number(x || 0) * 1000) / 1000);
const byText = (a, b) => String(a ?? '').localeCompare(String(b ?? ''));
const clean = (s, max) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const locName = (l) => l.name || l.code;
const locLabel = (s) => s.location_name || s.location_code;
const isZero = (s) => Number(s.qty) <= 0;
const isLow = (s) => Number(s.min_stock) > 0 && Number(s.qty) > 0 && Number(s.qty) <= Number(s.min_stock);
// A place whose goods are all taken out does not list the product any more. Only the lines that still hold goods are shown.
const hasGoods = (s) => Number(s.qty) > 0;
const holatText = (s) => (isZero(s) ? t('Tugagan') : isLow(s) ? t('Kam') : t('Yetarli'));
const holat = (s) => el('span', { class: 'badge ' + (isZero(s) ? 'bad' : isLow(s) ? 'warn' : 'ok') }, holatText(s));
const badge = (text, cls) => el('span', { class: 'badge ' + cls }, text);
const empty = (text) => el('div', { class: 'empty' }, text);
// The product's name opens its page: where it is, its history with who moved what, and its actions.
const productLink = (id, name, test) => el('a', { href: '#/product/' + encodeURIComponent(id), class: 'linkbtn', 'data-test': test }, name);
const productPage = (id) => { location.hash = '#/product/' + encodeURIComponent(id); };
const qtyClass = (q) => (Number(q) > 0 ? 'plus' : Number(q) < 0 ? 'minus' : '');
const signed = (q, unit) => `${Number(q) > 0 ? '+' : Number(q) < 0 ? '−' : ''}${fmtQty(Math.abs(Number(q)))} ${unit || ''}`.trim();
const who = (name, iso) => el('div', {}, name || '—', el('br'), el('small', {}, fmtDate(iso)));
const MOVE_CLASS = { receipt: 'ok', dispatch: 'warn', transfer: 'purple', adjustment: 'info', opening: 'ok' };
const moveText = (type) => ({
  receipt: t('Kirim'), dispatch: t('Chiqim'), transfer: t("Ko'chirildi"), adjustment: t("Qo'lda tuzatish"), opening: t("Boshlang'ich qoldiq"),
})[type] ?? type;
const searchHit = (s, term) => [s.product_name, s.sku, s.barcode].some((x) => String(x || '').toLowerCase().includes(term));

// A table from column definitions: { label, cls } and rows of DOM nodes.
function grid(cols, rows) {
  return el('div', { class: 'tw' }, el('table', {},
    el('thead', {}, el('tr', {}, cols.map((c) => el('th', { class: c.cls || '' }, c.label)))),
    el('tbody', {}, rows)));
}

// A long list is drawn up to SHOW_MAX rows, with one note saying how many there are: thousands of rows would stall the
// screen. The CSV files and the totals always use the whole list.
const SHOW_MAX = 400;
const cut = (list) => list.slice(0, SHOW_MAX);
const cutNote = (total) => (total > SHOW_MAX
  ? el('p', { class: 'muted', 'data-test': 'list-cut' }, t('Ko‘rsatilgan: {n} ta, jami {total} ta. Aniqroq qidiring yoki CSV yuklab oling.', { n: SHOW_MAX, total }))
  : null);

// Input checks shared by the dialogs. They only give a clear message; the server checks again.
function amount(v, { positive = false, label = t('Miqdor') } = {}) {
  const x = Number(String(v ?? '').replace(',', '.').trim() || 0);
  if (!Number.isFinite(x) || x < 0 || (positive && x === 0)) {
    throw new AppError('invalid_input', positive ? t("{label} 0 dan katta bo'lishi kerak.", { label }) : t("{label} manfiy bo'lmasin.", { label }));
  }
  return Math.round(x * 1000) / 1000;
}

// ---------- photos: a JPEG of at most about 190 KB, stored with the product ----------
// The page's content rules allow images from data: addresses only, so a picked file is read as a data address.
const readAsDataUrl = (file) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result));
  fr.onerror = () => rej(new AppError('invalid_input', t('Rasm ochilmadi — JPG yoki PNG rasm tanlang')));
  fr.readAsDataURL(file);
});
const loadImg = (src) => new Promise((res, rej) => {
  const im = new Image();
  im.onload = () => res(im);
  im.onerror = () => rej(new AppError('invalid_input', t('Rasm ochilmadi — JPG yoki PNG rasm tanlang')));
  im.src = src;
});
export async function photoToDataUrl(file) {
  const img = await loadImg(await readAsDataUrl(file));
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new AppError('invalid_input', t('Rasm ochilmadi — boshqa rasm tanlang'));
  for (const [max, q] of [[720, 0.72], [560, 0.6], [420, 0.5]]) {
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', q);
    if (data.length <= 190000) return data;
  }
  throw new AppError('invalid_input', t('Rasm juda katta — boshqa rasm tanlang'));
}

// ---------- loading ----------
// The warehouses and the people are read on every screen. The product list and the units are read only on the two
// stock screens (the rows and the stock); the product list is kept for a minute (api.js).
async function loadBase(stockScreen) {
  const [warehouses, people, products, units] = await Promise.all([
    query('warehouses', (q) => q.eq('active', true).order('name', { ascending: true }).limit(200)),
    allPeople(),
    stockScreen ? allProducts() : [],
    stockScreen ? query('units', (q) => q.eq('active', true).order('code').limit(100)) : [],
  ]);
  // "Hammasi" needs at least two warehouses; otherwise the first warehouse is shown.
  const usable = ws.wh === ALL_WH ? warehouses.length > 1 : warehouses.some((w) => w.id === ws.wh);
  if (!usable) ws.wh = warehouses[0]?.id || '';
  return {
    warehouses,
    units,
    products: products.filter((p) => p.active),
    productById: new Map(products.map((p) => [p.id, p])),
    names: new Map(people.map((p) => [p.id, p.full_name])),
  };
}

async function loadWarehouse(whId) {
  if (!whId) return { locs: [], stock: [] };
  const [locs, stock] = await Promise.all([
    query('locations', (q) => q.eq('warehouse_id', whId).eq('active', true).order('code').order('id').limit(1000)),
    queryAll('v_stock', (q) => q.eq('warehouse_id', whId).eq('product_active', true).order('location_id').order('product_id')),
  ]);
  return { locs, stock };
}

// Every active warehouse together ("Hammasi"): the places and the stock lines, each line with its warehouse name.
async function loadAllWarehouses(warehouses) {
  const active = new Set(warehouses.map((w) => w.id));
  const [locs, stock] = await Promise.all([
    queryAll('locations', (q) => q.eq('active', true).order('code').order('id')),
    queryAll('v_stock', (q) => q.eq('product_active', true).order('warehouse_name').order('location_id').order('product_id')),
  ]);
  return { locs: locs.filter((l) => active.has(l.warehouse_id)), stock: stock.filter((s) => active.has(s.warehouse_id)) };
}

// ---------- stock dialogs: the four movements are in dialogs.js (moveDialog) ----------

async function createProduct(fd) {
  const name = clean(fd.get('name'), 200);
  if (!name) throw new AppError('invalid_input', t('Tovar nomini kiriting.'));
  const sku = String(fd.get('sku') || '').trim().toUpperCase() || 'T' + Date.now().toString(36).toUpperCase();
  const saved = await rpc('save_product', {
    p_id: null,
    p_expected_version: null,
    p_data: {
      sku, barcode: '', name, unit_code: String(fd.get('unit_code') || 'dona'), category_id: null,
      min_stock: amount(fd.get('min_stock'), { label: t('Minimal qoldiq') }),
      cost_price: amount(fd.get('cost_price'), { label: t('Tan narxi') }),
      sale_price: amount(fd.get('sale_price'), { label: t('Sotuv narxi') }),
      description: String(fd.get('description') || '').trim().slice(0, 2000),
      active: true,
    },
  });
  return saved.id;
}

// Quantity change for an existing product: a signed number (+ or -), applied to the server's current balance.
function deltaOf(v) {
  const x = Number(String(v ?? '0').replace(',', '.').replace('−', '-').trim() || 0);
  if (!Number.isFinite(x)) throw new AppError('invalid_input', t("O'zgarish raqam bo'lishi kerak."));
  return Math.round(x * 1000) / 1000;
}

// The product as it is now: the edit dialog saves against its version, so it is read again rather than taken from a list.
async function freshProduct(id) {
  const rows = await query('products', (q) => q.eq('id', id).limit(1));
  return rows[0] || null;
}
// The picture for the dialog preview; when it cannot be read, the dialog opens without it.
const photoOf = (id) => photosFor([id]).then((m) => m.get(id) || '', () => '');

// Adds a product to this place (a new one with an opening quantity, or one already in the catalogue),
// or edits the product shown in this place.
async function itemDialog(ctx, loc, s) {
  const editing = !!s;
  let p = null;
  try { p = editing ? await freshProduct(s.product_id) : null; } catch (e) { return toast(describeError(e), true); }
  if (editing && !p) return toast(t('Tovar topilmadi'), true);
  const photo = editing ? await photoOf(p.id) : '';
  const inPlace = new Set(ctx.stock.filter((x) => x.location_id === loc.id).map((x) => x.product_id));
  const existing = editing ? null : selectEl('existing', [['', t('— yangi tovar —')],
    ...ctx.products.filter((x) => !inPlace.has(x.id)).map((x) => [x.id, `${x.sku} · ${x.name}`])], '', { 'data-test': 'item-existing' });

  const preview = el('div', { class: 'pp', 'data-test': 'item-photo-preview' },
    editing && photo ? el('img', { class: 'photo-lg', src: photo, alt: '' }) : null);
  const photoInput = el('input', { type: 'file', name: 'photo', accept: 'image/*', 'data-test': 'item-photo' });
  photoInput.addEventListener('change', () => {
    const f = photoInput.files && photoInput.files[0];
    if (f) readAsDataUrl(f).then((src) => preview.replaceChildren(el('img', { class: 'photo-lg', src, alt: '' }))).catch(() => {});
  });
  const rmPhoto = editing && photo ? el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'rmPhoto' }), ' ' + t('Suratni olib tashlash')) : null;
  const name = el('input', { class: 'input', name: 'name', maxlength: 200, value: editing ? p.name : '', 'data-test': 'item-name' });
  const sku = el('input', { class: 'input', name: 'sku', maxlength: 40, value: editing ? p.sku : '', placeholder: t("Bo'sh qoldirsangiz avtomatik"), 'data-test': 'item-sku' });
  const unit = selectEl('unit_code', ctx.units.map((u) => [u.code, u.name]), editing ? p.unit_code : 'dona', { 'data-test': 'item-unit' });
  const minQty = el('input', { class: 'input', name: 'min_stock', type: 'number', step: 'any', min: '0', inputmode: 'decimal', value: editing ? num(p.min_stock) : '0' });
  const cost = el('input', { class: 'input', name: 'cost_price', type: 'number', step: 'any', min: '0', inputmode: 'decimal', value: editing ? num(p.cost_price) : '0' });
  const sale = el('input', { class: 'input', name: 'sale_price', type: 'number', step: 'any', min: '0', inputmode: 'decimal', value: editing ? num(p.sale_price) : '0' });
  const desc = el('textarea', { class: 'input', name: 'description', rows: 2, maxlength: 2000 }, editing ? p.description : '');
  const details = el('div', { class: 'grid2', 'data-test': 'item-details' },
    el('div', { class: 'span2' }, preview, rmPhoto, field(t('Surat (JPG yoki PNG)'), photoInput)),
    field(t('Nomi *'), name), field(t('Kod / artikul'), sku), field(t('Birlik'), unit),
    field(t('Minimal qoldiq (shundan kamaysa ogohlantiradi)'), minQty),
    field(t("Tan narxi (bir birlik, so'm)"), cost), field(t("Sotuv narxi (bir birlik, so'm)"), sale),
    el('div', { class: 'span2' }, field(t('Izoh'), desc)));
  // For a product that is already in the catalogue, only the quantity and the place matter: the details stay hidden.
  const newBlock = el('div', { 'data-test': 'item-new' }, details);
  if (existing) existing.addEventListener('change', () => { newBlock.hidden = !!existing.value; });
  const qtyField = editing
    ? field(t("Qoldiqni o'zgartirish (+ yoki −)"), el('input', { class: 'input', name: 'delta', type: 'text', inputmode: 'decimal', value: '0', 'data-test': 'item-delta' }),
      el('span', { class: 'sub' }, t('Hozirgi qoldiq: {qty} {unit}', { qty: fmtQty(s.qty), unit: s.unit_code })))
    : field(t("Boshlang'ich qoldiq"), el('input', { class: 'input', name: 'qty', type: 'number', step: 'any', min: '0', inputmode: 'decimal', value: '0', 'data-test': 'item-qty' }));
  const reason = editing ? field(t("Sabab (qoldiq o'zgarsa majburiy)"), el('input', { class: 'input', name: 'reason', maxlength: 200, 'data-test': 'item-reason', placeholder: t('Masalan: inventarizatsiya') })) : null;

  openDialog({
    title: editing ? t('Tovarni tahrirlash') : t("Yangi tovar qo'shish"),
    submitLabel: t('Saqlash'),
    body: el('div', {}, existing ? field(t('Mavjud tovar'), existing) : null, editing ? details : newBlock, qtyField, reason),
    onSubmit: async (fd) => {
      const post = stockPoster();
      if (!editing) {
        const existingId = String(fd.get('existing') || '');
        const productId = existingId || await createProduct(fd);
        const q = amount(fd.get('qty'), { label: t("Boshlang'ich qoldiq") });
        if (q > 0) await post({ p_doc_type: 'receipt', p_lines: [{ product_id: productId, location_id: loc.id, qty: q }], p_partner_id: null, p_reference: '', p_note: '' });
        const file = fd.get('photo');
        if (!existingId && file && file.size) await rpc('set_product_photo', { p_product: productId, p_photo: await photoToDataUrl(file) });
        toast(t('Tovar saqlandi'));
        await ctx.c.reload();
        return;
      }

      const newName = clean(fd.get('name'), 200);
      if (!newName) throw new AppError('invalid_input', t('Tovar nomini kiriting.'));
      const newSku = String(fd.get('sku') || '').trim().toUpperCase() || p.sku;
      const newUnit = String(fd.get('unit_code') || p.unit_code);
      const minV = amount(fd.get('min_stock'), { label: t('Minimal qoldiq') });
      const costV = amount(fd.get('cost_price'), { label: t('Tan narxi') });
      const saleV = amount(fd.get('sale_price'), { label: t('Sotuv narxi') });
      const descV = String(fd.get('description') || '').trim().slice(0, 2000);
      const changed = newName !== p.name || newSku !== p.sku || newUnit !== p.unit_code || minV !== Number(p.min_stock)
        || costV !== Number(p.cost_price) || saleV !== Number(p.sale_price) || descV !== (p.description || '');
      if (changed) {
        await rpc('save_product', { p_id: p.id, p_expected_version: p.version, p_data: {
          sku: newSku, barcode: p.barcode || '', name: newName, unit_code: newUnit, category_id: p.category_id || null,
          min_stock: minV, cost_price: costV, sale_price: saleV, description: descV, active: p.active } });
      }
      const file = fd.get('photo');
      if (file && file.size) await rpc('set_product_photo', { p_product: p.id, p_photo: await photoToDataUrl(file) });
      else if (fd.get('rmPhoto')) await rpc('set_product_photo', { p_product: p.id, p_photo: null });

      const delta = deltaOf(fd.get('delta'));
      if (delta !== 0) {
        const reason = clean(fd.get('reason'), 200);
        if (reason.length < 3) throw new AppError('invalid_input', t("Qoldiqni o'zgartirish uchun sabab yozing (kamida 3 belgi)."));
        await post({ p_doc_type: 'adjustment', p_lines: [{ product_id: p.id, location_id: loc.id, qty: delta }],
          p_partner_id: null, p_reference: '', p_note: reason });
      }
      toast(t('Tovar saqlandi'));
      await ctx.c.reload();
    },
  });
}

async function removeRow(ctx, row) {
  const n = ctx.stock.filter((s) => s.location_id === row.id && Number(s.qty) > 0).length;
  if (n) return toast(t("Avval qatordagi {n} ta tovarni o'chiring yoki boshqa skladga ko'chiring", { n }), true);
  openDialog({
    title: t("Qatorni o'chirish"),
    submitLabel: t("O'chirish"),
    body: el('p', {}, t("«{name}» qatori ro'yxatdan olinadi. Qator tarixi saqlanadi.", { name: locName(row) })),
    onSubmit: async () => {
      await rpc('save_location', { p_id: row.id, p_expected_version: row.version,
        p_data: { warehouse_id: row.warehouse_id, code: row.code, name: row.name || '', active: false } });
      toast(t("Qator o'chirildi"));
      await ctx.c.reload();
    },
  });
}

// ---------- the page frame: warehouse chips, figures, tabs, then the tab's own toolbar and body ----------
const TAB_LIST = [
  ['rows', () => t('Qatorlar'), 'viewer'],
  ['stock', () => t('Ostatka'), 'viewer'],
  ['weekly', () => t('Haftalik hisobot'), 'viewer'],
  ['ai', () => t('AI yordamchi'), 'manager'],
  ['history', () => t('Tarix'), 'viewer'],
  ['backup', () => t('Zaxira'), 'manager'],
];

function chipsBar(ctx) {
  const pick = (id) => () => { ws.wh = id; ws.row = ''; ws.q = ''; ctx.c.reload(); };
  return el('div', { class: 'whs', 'data-test': 'wh-chips' },
    ctx.warehouses.length
      ? [
        // "Hammasi" appears when there are two or more warehouses: all of them together.
        ctx.warehouses.length > 1 ? el('button', { type: 'button', class: 'chip' + (ctx.all ? ' on' : ''), 'data-test': 'wh-chip-all',
          'aria-pressed': String(ctx.all), onclick: pick(ALL_WH) }, t('Hammasi')) : null,
        ...ctx.warehouses.map((w) => el('button', { type: 'button', class: 'chip' + (!ctx.all && w.id === ws.wh ? ' on' : ''), 'data-test': 'wh-chip',
          'aria-pressed': String(!ctx.all && w.id === ws.wh), onclick: pick(w.id) }, w.name)),
      ]
      : el('span', { class: 'muted' }, t("Hali sklad yo'q")),
    ctx.wh && ctx.canEdit ? el('button', { type: 'button', class: 'chip ghost', 'data-test': 'wh-rename', onclick: () => warehouseDialog(ctx.wh, ctx.c.reload) }, t("✎ nomini o'zgartirish")) : null,
    ctx.canEdit ? el('button', { type: 'button', class: 'chip add', 'data-test': 'wh-add', onclick: () => warehouseDialog(null, ctx.c.reload) }, t("+ Sklad qo'shish")) : null);
}

// "Hammasi": every product once, its quantity added up over the warehouses; the parts say how much is in each one.
function productTotals(ctx) {
  const by = new Map();
  for (const s of ctx.stock) {
    let g = by.get(s.product_id);
    if (!g) {
      g = { product_id: s.product_id, product_name: s.product_name, sku: s.sku, unit_code: s.unit_code,
        min_stock: s.min_stock, qty: 0, updated_at: s.updated_at, parts: new Map() };
      by.set(s.product_id, g);
    }
    g.qty += Number(s.qty);
    const part = g.parts.get(s.warehouse_id) || { name: s.warehouse_name, qty: 0 };
    part.qty += Number(s.qty);
    g.parts.set(s.warehouse_id, part);
    if (String(s.updated_at || '') > String(g.updated_at || '')) g.updated_at = s.updated_at;
  }
  return [...by.values()];
}

// "Hammasi" counts each product once (its total over the warehouses); a single warehouse counts its stock lines.
// Products that have run out are not counted here: they are no longer listed on any place (see the Katalog for them).
function statsBar(ctx) {
  const pool = ctx.all ? productTotals(ctx) : ctx.stock;
  const low = pool.filter(isLow).length;
  return el('div', { class: 'stats' }, [
    [ctx.locs.length, t('Qatorlar'), ''], [pool.length, t('Tovar turlari'), ''],
    [low, t('Kam qolgan'), low ? 'warn' : ''],
  ].map(([v, l, cls]) => el('div', { class: 'stat ' + cls }, el('b', {}, String(v)), el('span', {}, l))));
}

function tabsBar(ctx, id) {
  return el('nav', { class: 'tabs', 'aria-label': t('Bo‘limlar') }, TAB_LIST.filter(([, , min]) => can(ctx.role, min)).map(([tid, label]) =>
    el('a', { href: '#/' + tid, class: 'tab' + (tid === id ? ' on' : ''), 'data-test': 'tab-' + tid, 'aria-current': tid === id ? 'page' : null }, label())));
}

export async function renderTab(c, id) {
  // A search typed on one tab does not follow the user to another tab.
  if (ws.tab !== id) { ws.tab = id; ws.q = ''; }
  // On the first tab (the warehouse home), for managers and administrators: the stock value, and a warning when the
  // server is nearly full. Both are read together with the lists. If the server figures cannot be read, the warning is not shown.
  const manager = id === 'rows' && can(c.role, 'manager');
  const extra = manager ? Promise.all([valueCard(c).catch((e) => errorBox(e)), serverUsage().then(storageBanner, () => null)]) : null;
  // Only the two stock screens read the places and the stock lines; the other tabs read the warehouses and the people.
  const stockScreen = id === 'rows' || id === 'stock';
  const base = await loadBase(stockScreen);
  const all = ws.wh === ALL_WH;
  const wh = all ? null : base.warehouses.find((w) => w.id === ws.wh) || null;
  const loaded = !stockScreen ? { locs: [], stock: [] } : all ? await loadAllWarehouses(base.warehouses) : await loadWarehouse(wh?.id);
  // The product's balance of zero stays in the database (the history is kept); the screens show only the lines with goods.
  // So a product taken out of one place leaves that place, while the other places that still hold it keep their lines.
  const stock = loaded.stock.filter(hasGoods);
  const ctx = { c, role: c.role, canStock: can(c.role, 'operator'), canEdit: can(c.role, 'manager'), wh, all, ...base, ...loaded, stock };
  const tab = TABS[id];
  const data = tab.load ? await tab.load(ctx) : null;
  const holder = el('div', { class: 'tab-body' });
  const fill = () => holder.replaceChildren(tab.body(ctx, data, fill));
  const toolbar = tab.toolbar ? tab.toolbar(ctx, data, fill) : null;
  fill();
  const [valueNode, storageNode] = extra ? await extra : [null, null];
  return el('section', { class: 'ws', 'data-test': 'workspace' },
    storageNode,
    ctx.canStock ? null : el('div', { class: 'banner bad', 'data-test': 'viewer-banner' },
      el('span', {}, t("👀 Siz faqat ko'rish huquqiga egasiz: o'zgartirish tugmalari ko'rinmaydi. Administrator bilan bog'laning."))),
    chipsBar(ctx),
    valueNode,
    (wh || all) && ['rows', 'stock'].includes(id) ? statsBar(ctx) : null,
    tabsBar(ctx, id),
    toolbar,
    holder);
}

// ---------- tab: Qatorlar (rows, the items in each row, search) ----------
function itemsTable(ctx, list, withRow) {
  const rows = cut(list).map((s) => {
    const p = ctx.productById.get(s.product_id) || {};
    const b = (label, test, fn, cls = 'btn sm', title = label) => el('button', { type: 'button', class: cls, 'data-test': test, title, 'aria-label': title, onclick: fn }, label);
    const loc = ctx.locs.find((l) => l.id === s.location_id) || { id: s.location_id, code: s.location_code, warehouse_id: ctx.wh?.id };
    return el('tr', { 'data-test': 'item-row' },
      el('td', {}, photoSlot(s.product_id, 'th')),
      el('td', {}, productLink(s.product_id, s.product_name, 'item-name'),
        p.description ? el('br') : null, p.description ? el('small', {}, p.description.slice(0, 80)) : null),
      withRow ? el('td', {}, locLabel(s)) : null,
      el('td', {}, s.sku || '—'),
      el('td', { class: 'r' }, el('b', { 'data-test': 'row-qty' }, fmtQty(s.qty))),
      el('td', {}, s.unit_code),
      el('td', { class: 'hm' }, Number(s.min_stock) ? fmtQty(s.min_stock) : '—'),
      el('td', {}, holat(s)),
      el('td', { class: 'hm' }, who(ctx.names.get(p.created_by), p.created_at)),
      el('td', { class: 'hm' }, who(ctx.names.get(p.updated_by), p.updated_at)),
      el('td', { class: 'ac' }, el('div', { class: 'acts' },
        ctx.canStock ? b('＋ ' + t('Kirim'), 'act-in', () => moveDialog({ kind: 'in', productId: s.product_id, presetWh: loc.warehouse_id || ctx.wh?.id,
          presetLoc: s.location_id, done: () => ctx.c.reload() }), 'btn sm', t('Kirim')) : null,
        ctx.canStock ? b('− ' + t('Chiqim'), 'act-out', () => moveDialog({ kind: 'out', productId: s.product_id, presetWh: loc.warehouse_id || ctx.wh?.id,
          presetLoc: s.location_id, done: () => ctx.c.reload() }), 'btn sm', t('Chiqim')) : null,
        b('📜', 'act-history', () => productPage(s.product_id), 'btn sm ghost', t('Tarix')),
        ctx.canEdit ? b('✎', 'act-edit', () => itemDialog(ctx, loc, s), 'btn sm ghost', t('Tahrirlash')) : null,
        ctx.canStock ? b('⇄', 'act-move', () => moveDialog({ kind: 'move', productId: s.product_id, presetWh: loc.warehouse_id || ctx.wh?.id,
          presetLoc: s.location_id, done: () => ctx.c.reload() }), 'btn sm ghost', t("Boshqa skladga ko'chirish")) : null)));
  });
  return el('div', {}, grid([
    { label: '' }, { label: t('Tovar') }, withRow ? { label: t('Qator') } : null, { label: t('Kod') },
    { label: t('Qoldiq'), cls: 'r' }, { label: t('Birlik') }, { label: t('Min.'), cls: 'hm' }, { label: t('Holat') },
    { label: t("Qo'shgan"), cls: 'hm' }, { label: t("Oxirgi o'zgarish"), cls: 'hm' }, { label: t('Amallar') },
  ].filter(Boolean), rows), cutNote(list.length));
}

function rowCards(ctx) {
  const head = el('div', { class: 'bar' }, el('h3', {}, t('Qatorlar ({n})', { n: ctx.locs.length })),
    ctx.canEdit ? el('button', { type: 'button', class: 'btn pri', 'data-test': 'new-row',
      onclick: () => locationDialog(null, ctx.warehouses, ctx.wh.id, ctx.c.reload) }, t("+ Qator qo'shish")) : null);
  if (!ctx.locs.length) {
    return el('div', {}, head, empty(t("Hali qator yo'q. «+ Qator qo'shish» bilan boshlang, so'ng qator ichiga tovar qo'shasiz.")));
  }
  return el('div', {}, head, el('div', { class: 'rows-grid' }, ctx.locs.map((r) => {
    const its = ctx.stock.filter((s) => s.location_id === r.id);
    const attn = its.filter(isLow).length;
    return el('div', { class: 'rc', 'data-test': 'row-card' },
      el('h4', {}, locName(r)),
      el('div', { class: 'muted' }, t('Tovar turlari:'), ' ', el('b', {}, String(its.length)),
        attn ? [' · ', badge(t('Kam qolgan: {n}', { n: attn }), 'warn')] : null),
      el('div', { class: 'muted' }, el('small', {}, t('Yaratilgan: {date}', { date: fmtDate(r.created_at) }))),
      el('div', { class: 'acts' }, el('button', { type: 'button', class: 'btn pri sm', 'data-test': 'open-row',
        onclick: () => { ws.row = r.id; ws.q = ''; ctx.c.reload(); } }, t('Ichiga kirish →'))));
  })));
}

function rowDetail(ctx, row) {
  const items = ctx.stock.filter((s) => s.location_id === row.id).sort((a, b) => byText(a.product_name, b.product_name));
  const actions = el('div', { class: 'acts' },
    ctx.canStock ? el('button', { type: 'button', class: 'btn pri', 'data-test': 'add-item', onclick: () => itemDialog(ctx, row, null) }, t("+ Tovar qo'shish")) : null,
    ctx.canEdit ? el('button', { type: 'button', class: 'btn', 'data-test': 'row-rename',
      onclick: () => locationDialog(row, ctx.warehouses, ctx.wh.id, ctx.c.reload) }, t('✎ Nomi')) : null,
    ctx.canEdit ? el('button', { type: 'button', class: 'btn danger', 'data-test': 'row-delete', onclick: () => removeRow(ctx, row) }, t("🗑 Qatorni o'chirish")) : null);
  return el('div', {},
    el('div', { class: 'crumb' },
      el('button', { type: 'button', class: 'btn ghost sm', 'data-test': 'row-back', onclick: () => { ws.row = ''; ctx.c.reload(); } }, t('← Qatorlar')),
      el('span', { class: 'muted' }, ctx.wh.name + ' /'), el('b', {}, locName(row))),
    el('div', { class: 'bar' }, el('div', { class: 'muted' }, t('Qator yaratildi: {date}', { date: fmtDate(row.created_at) })), actions),
    items.length ? itemsTable(ctx, items, false) : empty(t("Bu qatorda hali tovar yo'q. «+ Tovar qo'shish» bilan qo'shing.")));
}

// "Hammasi" on the rows tab: every product once, with the total over the warehouses and how much is in each one.
function allProductsBody(ctx) {
  const term = ws.q.trim().toLowerCase();
  let list = productTotals(ctx);
  if (term) list = list.filter((g) => searchHit(g, term));
  list = list.sort((a, b) => byText(a.product_name, b.product_name));
  const head = el('div', { class: 'bar' }, el('h3', {}, t('Hamma skladlar: tovarlar ({n} ta)', { n: list.length })));
  const note = el('p', { class: 'muted' }, t('Barcha skladlar birlashtirilgan. Qatorlarga kirish uchun yuqoridan Sklad 1 yoki Sklad 2 ni tanlang.'));
  if (!list.length) return el('div', {}, head, note, empty(t('Hech narsa topilmadi')));
  return el('div', {}, head, note, grid([
    { label: '' }, { label: t('Tovar') }, { label: t('Kod') }, { label: t('Qoldiq'), cls: 'r' }, { label: t('Birlik') },
    { label: t('Min.'), cls: 'hm' }, { label: t('Holat') }, { label: t('Qayerda') },
  ], cut(list).map((g) => {
    const where = [...g.parts.values()].filter((p) => p.qty > 0).sort((a, b) => byText(a.name, b.name))
      .map((p) => el('div', {}, p.name + ': ', el('b', {}, fmtQty(p.qty))));
    return el('tr', { 'data-test': 'all-item' },
      el('td', {}, photoSlot(g.product_id, 'th')),
      el('td', {}, productLink(g.product_id, g.product_name, 'all-item-name')),
      el('td', {}, g.sku || '—'),
      el('td', { class: 'r' }, el('b', { 'data-test': 'all-qty' }, fmtQty(g.qty))),
      el('td', {}, g.unit_code),
      el('td', { class: 'hm' }, Number(g.min_stock) ? fmtQty(g.min_stock) : '—'),
      el('td', {}, holat(g)),
      el('td', {}, where.length ? where : '—'));
  })), cutNote(list.length));
}

const TABS = {
  rows: {
    toolbar(ctx, data, fill) {
      const schedule = debounce(fill, 150);
      return el('div', { class: 'toolbar' }, el('input', { class: 'input', type: 'search', autocomplete: 'off', value: ws.q,
        placeholder: t('Qidirish: tovar nomi yoki kodi…'), 'data-test': 'ws-search',
        oninput: (e) => { ws.q = e.target.value; schedule(); } }));
    },
    body(ctx) {
      if (ctx.all) return allProductsBody(ctx);
      if (!ctx.wh) return empty(t("Hali sklad yo'q. Yuqoridagi «+ Sklad qo'shish» tugmasi bilan birinchi skladni qo'shing."));
      const term = ws.q.trim().toLowerCase();
      if (term) {
        const list = ctx.stock.filter((s) => searchHit(s, term)).sort((a, b) => byText(a.product_name, b.product_name));
        return el('div', {}, el('div', { class: 'bar' }, el('h3', {}, t('Qidiruv natijalari ({n})', { n: list.length }))),
          list.length ? itemsTable(ctx, list, true) : empty(t('Hech narsa topilmadi')));
      }
      const row = ctx.locs.find((l) => l.id === ws.row);
      return row ? rowDetail(ctx, row) : rowCards(ctx);
    },
  },

  stock: {
    toolbar(ctx, data, fill) {
      const schedule = debounce(fill, 150);
      return el('div', { class: 'toolbar' },
        el('input', { class: 'input', type: 'search', autocomplete: 'off', value: ws.q, placeholder: t('Qidirish: tovar nomi yoki kodi…'),
          'data-test': 'stock-search', oninput: (e) => { ws.q = e.target.value; schedule(); } }),
        el('label', { class: 'chk' }, el('input', { type: 'checkbox', 'data-test': 'low-only', checked: ws.low,
          onchange: (e) => { ws.low = e.target.checked; fill(); } }), ' ' + t('Faqat kam qolgan')));
    },
    body(ctx) {
      if (!ctx.wh && !ctx.all) return empty(t("Hali sklad yo'q. Yuqoridagi «+ Sklad qo'shish» tugmasi bilan birinchi skladni qo'shing."));
      const term = ws.q.trim().toLowerCase();
      let list = ctx.stock;
      if (ws.low) list = list.filter(isLow);
      if (term) list = list.filter((s) => searchHit(s, term));
      // "Hammasi" lists the lines of every warehouse, the warehouse first.
      list = [...list].sort((a, b) => (ctx.all ? byText(a.warehouse_name, b.warehouse_name) : 0)
        || byText(locLabel(a), locLabel(b)) || byText(a.product_name, b.product_name));
      const title = ctx.all
        ? t('Ostatka — hamma skladlar ({n} ta)', { n: list.length })
        : t('Ostatka — {name} ({n} ta)', { name: ctx.wh.name, n: list.length });
      const buttons = el('div', { class: 'acts' },
        ctx.all ? null : el('button', { type: 'button', class: 'btn', 'data-test': 'csv-wh', onclick: () => saveFile(`ANSEL-UZ_${fname(ctx.wh.name)}_${ymd(new Date())}.csv`, stockCsv(ctx.stock, ctx.wh.name, ctx)) }, t('⬇ Joriy sklad (CSV)')),
        el('button', { type: 'button', class: 'btn', 'data-test': 'csv-all', onclick: async () => {
          const all = await queryAll('v_stock', (q) => q.eq('product_active', true).order('warehouse_name').order('location_id').order('product_id'));
          await saveFile(`ANSEL-UZ_hamma-skladlar_${ymd(new Date())}.csv`, stockCsv(all.filter(hasGoods), t('hamma skladlar'), ctx));
        } }, t('⬇ Barcha skladlar (CSV)')));
      return el('div', {},
        el('div', { class: 'bar' }, el('h3', {}, title), buttons),
        list.length ? grid([
          ...(ctx.all ? [{ label: t('Sklad') }] : []),
          { label: t('Qator') }, { label: t('Tovar') }, { label: t('Kod') }, { label: t('Qoldiq'), cls: 'r' }, { label: t('Birlik') },
          { label: t('Min.'), cls: 'hm' }, { label: t('Holat') }, { label: t('Yangilangan'), cls: 'hm' },
        ], cut(list).map((s) => el('tr', { 'data-test': 'stock-row' }, ctx.all ? el('td', {}, s.warehouse_name) : null, el('td', {}, locLabel(s)),
          el('td', {}, productLink(s.product_id, s.product_name, 'stock-item')),
          el('td', {}, s.sku || '—'), el('td', { class: 'r' }, el('b', { 'data-test': 'stock-qty' }, fmtQty(s.qty))), el('td', {}, s.unit_code),
          el('td', { class: 'hm' }, Number(s.min_stock) ? fmtQty(s.min_stock) : '—'), el('td', {}, holat(s)),
          el('td', { class: 'hm' }, fmtDate(s.updated_at))))) : empty(t("Ma'lumot topilmadi")), cutNote(list.length));
    },
  },

  weekly: {
    async load() {
      const { data, error } = await sb.from('stock_snapshots').select('week_key,taken_at,taken_by_name,line_count')
        .order('week_key', { ascending: false }).limit(200);
      if (error) throw toAppError(error);
      return data || [];
    },
    body(ctx, saved) {
      const wk = weekKeyOf();
      const cur = saved.find((x) => x.week_key === wk);
      const status = cur
        ? el('span', {}, badge(t('✓ Saqlangan'), 'ok'), ' ', el('span', { class: 'muted' }, `${cur.taken_by_name || '—'} · ${fmtDate(cur.taken_at)}`))
        : badge(t('Hali saqlanmagan'), 'warn');
      const save = ctx.canEdit ? el('button', { type: 'button', class: 'btn pri', 'data-test': 'snap-save',
        onclick: () => snapshot(ctx, wk) }, cur ? t('📥 Qayta saqlash va Excel yuklab olish') : t('📥 Ostatkani saqlash va Excel yuklab olish')) : null;
      return el('div', {},
        el('div', { class: 'panel' },
          el('div', { class: 'bar' }, el('div', {}, el('h3', {}, t('Bu hafta: {range}', { range: weekRange(wk) })),
            el('div', { class: 'mt' }, t('Holat: '), status)), save),
          el('p', { class: 'muted' }, t("Bu tugma barcha skladlardagi tovarlar qoldig'ini (ostatka) shu hafta sanasi bilan saqlaydi va Excel (.xlsx) faylni telefoningizga yuklab beradi. Har hafta bir marta bosish kifoya. Saqlangan haftalar pastda turadi; menejer va admin uchun sklad ostatkasini shu haftaga qaytarish ham mumkin."))),
        el('div', { class: 'bar mt' }, el('h3', {}, t('Saqlangan haftalar'))),
        saved.length ? grid([{ label: t('Hafta') }, { label: t('Saqlagan') }, { label: t('Tovar turlari'), cls: 'r' }, { label: '' }],
          saved.map((s) => el('tr', { 'data-test': 'snap-row' },
            el('td', {}, el('b', {}, s.week_key), el('br'), el('small', {}, weekRange(s.week_key))),
            el('td', {}, who(s.taken_by_name, s.taken_at)),
            el('td', { class: 'r' }, String(s.line_count)),
            el('td', { class: 'acts' },
              el('button', { type: 'button', class: 'btn sm', 'data-test': 'snap-dl', onclick: () => snapshotXlsx(s.week_key) }, t('⬇ Excel')),
              ctx.canEdit ? el('button', { type: 'button', class: 'btn sm', 'data-test': 'snap-restore', onclick: () => restoreDialog(ctx, s.week_key) }, t('↺ Tiklash')) : null)))) : empty(t("Hali saqlangan hafta yo'q")));
    },
  },

  ai: {
    load: () => loadAnalysis(ws.ana.days),
    body(ctx, A) {
      const bar = el('div', { class: 'bar' },
        el('div', {}, el('h3', {}, t('AI yordamchi')),
          el('div', { class: 'muted' }, t("Sarf, tugash muddati, buyurtma tavsiyasi, qiymat va g'ayrioddiy harakatlar. Ma'lumot holati: {time}", { time: fmtDate(new Date().toISOString()) }))),
        el('div', { class: 'acts' },
          el('select', { class: 'input', 'data-test': 'an-days', onchange: (e) => { ws.ana.days = Number(e.target.value); ctx.c.reload(); } },
            PERIODS.map((d) => el('option', { value: d, selected: d === ws.ana.days }, t("So'nggi {n} kun", { n: d })))),
          el('button', { type: 'button', class: 'btn', 'data-test': 'an-refresh', onclick: () => ctx.c.reload() }, t('↻ Yangilash')),
          el('button', { type: 'button', class: 'btn', 'data-test': 'an-csv', onclick: () => saveAnalysisReport(A) }, t('⬇ Hisobot (CSV)'))));
      return el('div', {}, bar, analysisBody(A));
    },
  },

  history: {
    async load(ctx) {
      // The journal is for managers and administrators; anyone else sees the movements.
      if (ws.logMode === 'journal' && !can(ctx.role, 'manager')) ws.logMode = 'moves';
      if (ws.logMode === 'labels') return labelRows();
      if (ws.logMode === 'journal') return journalRows();
      return moveRows();
    },
    toolbar(ctx) {
      const modeList = [['moves', t('Harakatlar')], ['labels', t('QR yorliqlar')], ...(can(ctx.role, 'manager') ? [['journal', t('Jurnal')]] : [])];
      const modes = el('div', { class: 'chips', role: 'group', 'aria-label': t('Tarix bo‘limi') },
        modeList.map(([key, label]) =>
          el('button', { class: 'chip', type: 'button', 'data-test': 'log-mode', 'data-mode': key, 'aria-pressed': String(ws.logMode === key),
            onclick: () => { ws.logMode = key; ctx.c.reload(); } }, label)));
      if (ws.logMode !== 'moves') return el('div', { class: 'toolbar' }, modes);
      return el('div', { class: 'toolbar' }, modes,
        selectEl('logWh', [['', t('Barcha skladlar')], ...ctx.warehouses.map((w) => [w.id, w.name])], ws.logWh,
          { 'data-test': 'log-wh', onchange: (e) => { ws.logWh = e.target.value; ctx.c.reload(); } }),
        selectEl('logAct', [['', t('Barcha amallar')], ...LOG_ACTS.map((k) => [k, actText(k)])], ws.logAct,
          { 'data-test': 'log-act', onchange: (e) => { ws.logAct = e.target.value; ctx.c.reload(); } }));
    },
    body(ctx, data) {
      if (data.mode === 'labels') return labelsBody(data);
      if (data.mode === 'journal') return journalBody(data);
      return movesBody(ctx, data);
    },
  },

  backup: {
    async load() {
      return Promise.all(COUNT_TABLES.map(async ([tbl]) => {
        const { count, error } = await sb.from(tbl).select('*', { count: 'exact', head: true });
        if (error) throw toAppError(error);
        return count ?? 0;
      }));
    },
    body(ctx, counts) {
      return el('div', { class: 'panel' },
        el('div', { class: 'bar' },
          el('div', {}, el('h3', {}, t('Hajm va zaxira')),
            el('div', { class: 'muted' }, t("Ma'lumotlar server bazasida saqlanadi. Oyiga bir marta zaxira olib, faylni telefon yoki kompyuteringizda saqlang."))),
          el('div', { class: 'acts' },
            el('button', { type: 'button', class: 'btn', 'data-test': 'usage-check', onclick: () => ctx.c.reload() }, t('↻ Hisoblash')),
            el('button', { type: 'button', class: 'btn pri', 'data-test': 'backup', onclick: () => backupDownload(ctx) }, t('⬇ Zaxira olish (JSON)')))),
        grid([{ label: t("Ma'lumot turi") }, { label: t('Yozuvlar soni'), cls: 'r' }],
          COUNT_TABLES.map(([, label], i) => el('tr', {}, el('td', {}, el('b', {}, label())), el('td', { class: 'r' }, String(counts[i]))))),
        el('p', { class: 'muted mt' }, t("Tiklash va arxivlash bu ilovada yo'q: ma'lumotni o'chirish va ombor harakatlarini chetlab o'tish qoidalarga zid. Zaxira faylini saqlab qo'ying.")));
    },
  },
};

// Label getters, so the table names follow the language chosen at the moment they are shown.
const COUNT_TABLES = [
  ['warehouses', () => t('Skladlar')], ['locations', () => t('Qatorlar')], ['products', () => t('Tovarlar')],
  ['stock_balances', () => t('Qoldiq yozuvlari')], ['stock_documents', () => t('Hujjatlar')], ['stock_transactions', () => t('Harakatlar')],
  ['partners', () => t('Hamkorlar')], ['activity_log', () => t('Faollik jurnali')], ['stock_snapshots', () => t('Haftalik ostatka')],
  ['product_photos', () => t('Tovar suratlari')],
];
const BACKUP_TABLES = [
  ['warehouses', ['id']], ['locations', ['id']], ['units', ['code']], ['categories', ['id']], ['products', ['id']],
  ['partners', ['id']], ['stock_balances', ['product_id', 'location_id']], ['stock_documents', ['id']],
  ['stock_transactions', ['id']], ['activity_log', ['id']], ['stock_snapshots', ['week_key']], ['product_photos', ['product_id']],
];

function stockCsv(list, title, ctx) {
  const sorted = [...list].sort((a, b) => byText(a.warehouse_name, b.warehouse_name) || byText(locLabel(a), locLabel(b)) || byText(a.product_name, b.product_name));
  return csvText([
    ['ANSEL UZ — ostatka', title, t('Sana: {date}', { date: ymd(new Date()) })], [],
    [t('Sklad'), t('Qator'), t('Tovar'), t('Kod'), t('Birlik'), t('Qoldiq'), t('Minimal qoldiq'), t('Holat'), t("Qo'shgan"), t("Oxirgi o'zgartirgan"), t('Oxirgi yangilanish')],
    ...sorted.map((s) => {
      const p = ctx.productById.get(s.product_id) || {};
      return [s.warehouse_name, locLabel(s), s.product_name, s.sku, s.unit_code, num(s.qty), Number(s.min_stock) ? num(s.min_stock) : '',
        holatText(s), ctx.names.get(p.created_by) || '', ctx.names.get(p.updated_by) || '', fmtDate(s.updated_at)];
    }),
  ]);
}

// Level of one saved line: empty, low (at or below the minimum) or enough.
function snapLevel(x) {
  if (Number(x.qty) <= 0) return 'zero';
  return Number(x.min) > 0 && Number(x.qty) <= Number(x.min) ? 'low' : 'ok';
}

// The weekly stock as an Excel file: a sheet with every line, and a sheet with the count of lines per warehouse.
function snapXlsx(items, wk, by, at) {
  const level = () => ({ zero: t('Tugagan'), low: t('Kam'), ok: t('Yetarli') });
  const head = [t('Sklad'), t('Qator'), t('Tovar'), t('Kod'), t('Birlik'), t('Qoldiq'), t('Minimal qoldiq'), t('Holat')];
  const top = [['ANSEL UZ — haftalik ostatka'], [weekRange(wk)], [t('Saqlagan: {name}', { name: by || '—' })], [fmtDate(at)], []];
  const lines = items.map((x) => [x.warehouse, x.location_name || x.location, x.product, x.sku, x.unit,
    Number(x.qty) || 0, Number(x.min) > 0 ? Number(x.min) : null, level()[snapLevel(x)]]);
  const perWarehouse = new Map();
  for (const x of items) {
    const c = perWarehouse.get(x.warehouse) || { n: 0, zero: 0, low: 0, ok: 0 };
    c.n += 1;
    c[snapLevel(x)] += 1;
    perWarehouse.set(x.warehouse, c);
  }
  const summary = [...perWarehouse].sort(([a], [b]) => byText(a, b)).map(([wh, c]) => [wh, c.n, c.zero, c.low, c.ok]);
  return xlsxBytes([
    { name: t('Ostatka'), rows: [...top, head, ...lines], widths: [18, 26, 40, 14, 10, 12, 16, 12], headerRow: top.length + 1 },
    { name: t('Xulosa'), rows: [['ANSEL UZ — haftalik ostatka xulosasi'], [weekRange(wk)], [],
      [t('Sklad'), t('Tovar qatorlari'), t('Tugagan'), t('Kam'), t('Yetarli')], ...summary],
    widths: [24, 16, 12, 12, 12], headerRow: 4 },
  ]);
}

async function snapshot(ctx, wk) {
  const res = await rpc('save_stock_snapshot', { p_week_key: wk });
  toast(t('Ostatka saqlandi: {n} ta qator', { n: res.line_count }));
  await saveFile(`ANSEL-UZ_ostatka_${wk}.xlsx`, snapXlsx(res.items || [], wk, res.taken_by_name, res.taken_at), XLSX_MIME);
  await ctx.c.reload();
}

async function snapshotXlsx(week) {
  const { data, error } = await sb.from('stock_snapshots').select('items,taken_by_name,taken_at').eq('week_key', week).single();
  if (error) throw toAppError(error);
  await saveFile(`ANSEL-UZ_ostatka_${week}.xlsx`, snapXlsx(data.items || [], week, data.taken_by_name, data.taken_at), XLSX_MIME);
}

// Puts one warehouse's stock back to a saved week. Only the lines that differ from that week change, each as an
// adjustment in the history; goods that are not in the saved week are not touched. The server checks the role and
// does the work. This dialog shows the preview first and collects the warehouse and the reason.
async function restoreDialog(ctx, week) {
  const { data, error } = await sb.from('stock_snapshots').select('items').eq('week_key', week).single();
  if (error) throw toAppError(error);
  const items = data.items || [];
  const legacy = items.length > 0 && !items.some((x) => x.warehouse_id);
  const LEGACY = t("Bu hafta ostatkasi eski usulda saqlangan (tovar ID'lari yo'q), shuning uchun tiklab bo'lmaydi. Shu haftani qayta saqlang.");
  const box = el('div', { 'data-test': 'restore-preview' });
  const reason = el('input', { class: 'input', name: 'reason', maxlength: 200, 'data-test': 'restore-reason' });
  let changed = 0;
  let seq = 0;
  let key = newId();
  let last = null;

  const render = (rows) => {
    const changes = rows.filter((r) => r.status === 'change');
    const skipped = rows.filter((r) => r.status === 'inactive');
    const same = rows.filter((r) => r.status === 'same').length;
    changed = changes.length;
    if (!rows.length) return legacy ? errorBox(LEGACY) : empty(t("Bu zaxirada tanlangan sklad uchun qator yo'q"));
    return el('div', {},
      el('p', { class: 'muted', 'data-test': 'restore-summary' }, t("Tiklanadi: {a} ta qator. O'zgarmaydi: {b} ta. O'tkazib yuboriladi (tovar yoki qator o'chirilgan): {c} ta.",
        { a: changes.length, b: same, c: skipped.length })),
      changes.length || skipped.length ? grid([{ label: t('Qator') }, { label: t('Tovar') }, { label: t('Hozir'), cls: 'r' },
        { label: t('Zaxirada'), cls: 'r' }, { label: t("O'zgarish"), cls: 'r' }, { label: t('Holat') }],
      [...changes, ...skipped].map((r) => el('tr', { 'data-test': 'restore-row' }, el('td', {}, r.location_code),
        el('td', {}, r.product_name), el('td', { class: 'r' }, fmtQty(r.current_qty)), el('td', { class: 'r' }, fmtQty(r.snapshot_qty)),
        el('td', { class: 'r' }, r.status === 'change' ? signed(r.delta, r.unit_code) : '—'),
        el('td', {}, r.status === 'change' ? t('Tiklanadi') : t("O'tkazib yuboriladi"))))) : null);
  };

  let whSelect;
  const show = async () => {
    const my = ++seq;
    const rows = await rpc('preview_stock_restore', { p_week_key: week, p_warehouse: whSelect.value });
    if (my === seq) box.replaceChildren(render(rows || []));
  };
  whSelect = selectEl('warehouse', ctx.warehouses.map((w) => [w.id, w.name]), ctx.wh?.id || '',
    { 'data-test': 'restore-wh', onchange: () => show().catch((e) => box.replaceChildren(errorBox(e))) });

  openDialog({
    title: t('Ostatkani tiklash — {range}', { range: weekRange(week) }),
    submitLabel: t('Tiklash'),
    wide: true,
    body: el('div', {},
      el('p', { class: 'muted' }, t("Tanlangan sklad ostatkasi shu haftadagi holatga qaytariladi. Har bir o'zgarish tarixda tuzatish hujjati sifatida yoziladi. Ro'yxatda bo'lmagan tovarlarga tegilmaydi.")),
      field(t('Sklad'), whSelect),
      field(t('Sabab (kamida 3 ta belgi)'), reason),
      box),
    onSubmit: async (fd) => {
      if (legacy) throw new Error(LEGACY);
      const wh = whSelect.value;
      const why = String(fd.get('reason') || '').trim();
      if (!wh) throw new Error(t('Skladni tanlang'));
      if (why.length < 3) throw new Error(t('Sabab kamida 3 ta belgi bo‘lsin'));
      if (!changed) throw new Error(t("Bu skladda tiklanadigan o'zgarish yo'q"));
      // The same content after a failed try keeps its key, so the stock is never restored twice.
      const payload = JSON.stringify([week, wh, why]);
      if (payload !== last) { last = payload; key = newId(); }
      const res = await rpc('restore_stock_snapshot', { p_week_key: week, p_warehouse: wh, p_idempotency_key: key, p_reason: why });
      toast(res.status === 'duplicate' ? t('Bu tiklash avval bajarilgan') : t('Tiklandi: {n} ta qator ({doc})', { n: res.line_count, doc: res.doc_no }));
      await ctx.c.reload();
    },
  });
  show().catch((e) => box.replaceChildren(errorBox(e)));
}

// The whole database as one JSON file: every table, read in pages. Used as the backup before any change.
async function backupDownload(ctx) {
  const collections = {};
  for (const [tbl, orderBy] of BACKUP_TABLES) {
    collections[tbl] = await queryAll(tbl, (q) => orderBy.reduce((x, col) => x.order(col), q));
  }
  const text = JSON.stringify({ app: 'ANSEL UZ', exportedAt: new Date().toISOString(), by: ctx.names.get(ctx.c.user?.id) || '', collections });
  await saveFile(`ANSEL-UZ_zaxira_${ymd(new Date())}.json`, text, 'application/json;charset=utf-8');
}

// ---------- Tarix: the history of stock movements, the QR labels (write-offs included) and the activity journal ----------
const LOG_ACTS = ['receipt', 'dispatch', 'transfer', 'adjustment', 'writeoff', 'opening'];
const actText = (k) => (k === 'writeoff' ? t('Spisanie') : moveText(k));
const isWriteoff = (l) => l.doc_type === 'adjustment' && String(l.reference || '').startsWith('SPISANIE');

async function moveRows() {
  let locIds = null;
  if (ws.logWh) locIds = (await queryAll('locations', (q) => q.eq('warehouse_id', ws.logWh).order('id'))).map((l) => l.id);
  if (locIds && !locIds.length) return { mode: 'moves', rows: [], cut: false };
  const rows = await query('v_transactions', (q) => {
    let x = q;
    if (ws.logAct === 'writeoff') x = x.eq('doc_type', 'adjustment').ilike('reference', 'SPISANIE%');
    else if (ws.logAct) x = x.eq('doc_type', ws.logAct);
    if (locIds) x = x.in('location_id', locIds);
    return x.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300);
  });
  return { mode: 'moves', rows, cut: rows.length >= 300 };
}

async function labelRows() {
  const [tags, products, locs, whs] = await Promise.all([
    query('qr_tags', (q) => q.order('created_at', { ascending: false }).limit(300)),
    queryAll('products', (q) => q.order('sku').order('id')),
    queryAll('locations', (q) => q.order('code').order('id')),
    query('warehouses', (q) => q.order('name').limit(200)),
  ]);
  const wh = new Map(whs.map((w) => [w.id, w.name]));
  return { mode: 'labels', rows: tags, cut: tags.length >= 300,
    names: new Map(products.map((p) => [p.id, p.name])),
    places: new Map(locs.map((l) => [l.id, `${wh.get(l.warehouse_id) || '—'} · ${l.code}`])) };
}

async function journalRows() {
  const rows = await query('activity_log', (q) => q.order('occurred_at', { ascending: false }).limit(300));
  return { mode: 'journal', rows, cut: rows.length >= 300 };
}

function movesBody(ctx, data) {
  const list = data.rows;
  return el('div', {},
    el('div', { class: 'bar' }, el('h3', {}, t('Tarix (oxirgi {n} ta amal)', { n: list.length })),
      el('span', { class: 'muted' }, t('Kim, qachon, nima qilgani shu yerda saqlanadi. Tovar nomini bossangiz, uning tarixi ochiladi'))),
    list.length ? grid([{ label: t('Vaqt') }, { label: t('Kim') }, { label: t('Amal') }, { label: t('Nima') }, { label: t('Miqdor'), cls: 'r' }, { label: t('Sklad / tafsilot') }],
      list.map((l) => el('tr', { 'data-test': 'hist-row' },
        el('td', {}, fmtDate(l.created_at)),
        el('td', {}, el('b', {}, l.created_by_name || '—')),
        el('td', {}, badge(isWriteoff(l) ? t('Spisanie') : moveText(l.doc_type), isWriteoff(l) ? 'bad' : MOVE_CLASS[l.doc_type] || 'gray')),
        el('td', {}, productLink(l.product_id, l.product_name, 'hist-item'), el('br'), el('small', {}, l.sku || '')),
        el('td', { class: 'r ' + qtyClass(l.qty) }, el('b', {}, signed(l.qty, l.unit_code))),
        el('td', {}, l.warehouse_name || '', el('br'), el('small', {}, [l.location_code, l.doc_no, l.reference, l.note].filter(Boolean).join(' · ')))))) : empty(t("Tarix bo'sh")),
    data.cut ? el('p', { class: 'muted' }, t("Oxirgi 300 ta amal ko'rsatilgan. Filtr bilan aniqlashtiring.")) : null);
}

// Each QR label with who made it, and what happened to it since. Nothing is removed; a deleted label stays.
function labelsBody(data) {
  return el('div', {},
    el('div', { class: 'bar' }, el('h3', {}, t('QR yorliqlar tarixi ({n} ta)', { n: data.rows.length })),
      el('span', { class: 'muted' }, t("Kim yaratgan, kim spisgan yoki o‘chirgan — hech narsa o‘chmaydi, hammasi shu yerda"))),
    data.rows.length ? grid([{ label: t('Vaqt') }, { label: t('Kod') }, { label: t('Tovar / joy') }, { label: t('Miqdor'), cls: 'r' },
      { label: t('Holat') }, { label: t('Kim qo‘shdi') }, { label: t("Oxirgi o'zgartirgan") }],
    data.rows.map((r) => el('tr', { 'data-test': 'label-row' },
      el('td', {}, fmtDate(r.created_at)),
      el('td', {}, el('a', { href: '#/tag/' + encodeURIComponent(r.code), 'data-test': 'label-row-link' }, r.code)),
      el('td', {}, data.names.get(r.product_id) || '—', el('br'), el('small', {}, data.places.get(r.location_id) || '')),
      el('td', { class: 'r' }, fmtQty(r.qty)),
      el('td', {}, labelStatus(r)),
      el('td', {}, r.created_by_name || '—'),
      el('td', {}, r.updated_by_name || '—')))) : empty(t('QR yorliq yo‘q')),
    data.cut ? el('p', { class: 'muted' }, t("Oxirgi 300 ta yorliq ko'rsatilgan.")) : null);
}

function labelStatus(r) {
  if (r.deleted_at) return [badge(t('O‘chirilgan'), 'gray'), el('small', { class: 'muted' }, ' ' + t('O‘chirdi: {who}', { who: r.deleted_by_name || '—' }))];
  if (r.status === 'written_off') {
    return [badge(t('Spisanie'), 'bad'),
      el('small', { class: 'muted' }, ' ' + t('Spisdi: {who} · {reason}', { who: r.written_off_by_name || '—', reason: r.write_off_reason || '' }))];
  }
  return [badge(t('Faol'), 'ok')];
}

// The activity journal: who changed what in the settings, the goods and the places.
function journalBody(data) {
  return el('div', {},
    el('div', { class: 'bar' }, el('h3', {}, t('Faollik jurnali ({n} ta yozuv)', { n: data.rows.length })),
      el('span', { class: 'muted' }, t("Kim, qachon, nimani o'zgartirgani"))),
    data.rows.length ? grid([{ label: t('Vaqt') }, { label: t('Kim') }, { label: t('Amal') }, { label: t('Obyekt') }, { label: t('Tafsilot') }],
      data.rows.map((r) => el('tr', { 'data-test': 'journal-row' },
        el('td', {}, fmtDate(r.occurred_at)),
        el('td', {}, el('b', {}, r.actor_name || '—')),
        el('td', {}, r.action),
        el('td', {}, r.entity || ''),
        el('td', {}, el('small', {}, Object.entries(r.details || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')))))) : empty(t("Yozuv yo'q")),
    data.cut ? el('p', { class: 'muted' }, t("Oxirgi 300 ta yozuv ko'rsatilgan.")) : null);
}

// The pages of the workspace, in the order of the tabs. The menu does not list them; the tabs do.
export const WORKSPACE_ROUTES = [
  { id: 'rows', workspace: true, get title() { return t('Qatorlar'); }, min: 'viewer', render: (c) => renderTab(c, 'rows') },
  { id: 'stock', workspace: true, get title() { return t('Ostatka'); }, min: 'viewer', render: (c) => renderTab(c, 'stock') },
  { id: 'weekly', workspace: true, get title() { return t('Haftalik hisobot'); }, min: 'viewer', render: (c) => renderTab(c, 'weekly') },
  { id: 'ai', workspace: true, get title() { return t('AI yordamchi'); }, min: 'manager', render: (c) => renderTab(c, 'ai') },
  { id: 'history', workspace: true, get title() { return t('Tarix'); }, min: 'viewer', render: (c) => renderTab(c, 'history') },
  { id: 'backup', workspace: true, get title() { return t('Zaxira'); }, min: 'manager', render: (c) => renderTab(c, 'backup') },
];
