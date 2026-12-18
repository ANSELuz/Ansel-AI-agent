// Screens. Each screen returns a DOM node. Reads come from views and tables; writes only from public.* functions.
// Every text the user sees goes through t() (see i18n.js), so the Uzbek and Russian screens share one code path.
import { rpc, query, queryAll, describeError } from './api.js';
import { el, field, selectEl, table, openDialog, toast, fmtQty, fmtMoney, fmtDate, errorBox, busy, debounce } from './ui.js';
import { t } from './i18n.js';
import { ROLES, can, roleLabel } from './roles.js';
import { addToLocationDialog, takeFromRowDialog, warehouseDialog, locationDialog } from './dialogs.js';
import { WORKSPACE_ROUTES } from './workspace.js';
import { docLabel, memo, loading, startOfToday, stat, badge, activeBadge, title, searchRows } from './common.js';
import { homeView } from './home.js';
import { productsView, productView } from './catalog.js';
import { ledgerView } from './ledger.js';
import { scanView, tagView } from './tags.js';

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
  const [categories, products, locations] = await Promise.all([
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
  ...WORKSPACE_ROUTES, // the warehouse workspace: its tabs are listed in the page, not in the menu
  { id: 'dashboard', get title() { return t('Bosh sahifa'); }, min: 'viewer', render: homeView },
  { id: 'receive', get title() { return t('Kirim'); }, min: 'operator', render: (c) => docForm(c, 'receipt') },
  { id: 'transfer', get title() { return t("Ko'chirish"); }, min: 'operator', render: (c) => docForm(c, 'transfer') },
  { id: 'adjust', get title() { return t('Tuzatish'); }, min: 'manager', render: (c) => docForm(c, 'adjustment') },
  { id: 'documents', get title() { return t('Hujjatlar'); }, min: 'viewer', render: ledgerView },
  { id: 'products', get title() { return t('Tovarlar'); }, min: 'viewer', render: productsView },
  { id: 'product', get title() { return t('Tovar'); }, min: 'viewer', detail: true, render: productView },
  { id: 'scan', get title() { return t('Skaner'); }, min: 'viewer', render: scanView },
  { id: 'tag', get title() { return t('QR yorliq'); }, min: 'viewer', detail: true, render: tagView },
  { id: 'locations', get title() { return t('Skladlar va joylar'); }, min: 'viewer', render: locationsView },
  { id: 'partners', get title() { return t('Hamkorlar'); }, min: 'viewer', render: partnersView },
  { id: 'activity', get title() { return t('Faollik jurnali'); }, min: 'manager', render: activityView },
  { id: 'settings', get title() { return t('Sozlamalar'); }, min: 'manager', render: settingsView },
  { id: 'users', get title() { return t('Foydalanuvchilar'); }, min: 'admin', render: usersView },
];
