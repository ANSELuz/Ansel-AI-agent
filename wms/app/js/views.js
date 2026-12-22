// Screens. Each screen returns a DOM node. Reads come from views and tables; writes only from public.* functions.
// Every text the user sees goes through t() (see i18n.js), so the Uzbek and Russian screens share one code path.
import { rpc, query, queryAll, describeError } from './api.js';
import { el, field, selectEl, table, openDialog, toast, fmtQty, fmtDate, errorBox, busy } from './ui.js';
import { t } from './i18n.js';
import { ROLES, can, roleLabel } from './roles.js';
import { WORKSPACE_ROUTES } from './workspace.js';
import { memo, loading, activeBadge, title, productLink, partnerLink } from './common.js';
import { productsView, productView } from './catalog.js';
import { scanView, tagView } from './tags.js';
import { serverUsage, storageCard } from './storage.js';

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
        { label: t('Nomi'), render: (r) => partnerLink(r.id, r.name, 'partner-link') },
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

// The page of one customer or supplier: who they are, how much of each product they took or brought, and every movement.
// Only the movements that name them are here. Naming one is optional, so a dispatch saved without a customer is in nobody's history.
const PARTNER_ROWS = 300;
async function partnerView(c) {
  const [rows, moves] = await Promise.all([
    query('partners', (q) => q.eq('id', c.arg).limit(1)),
    queryAll('v_transactions', (q) => q.eq('partner_id', c.arg).order('created_at', { ascending: false }).order('id', { ascending: false }),
      'created_at,doc_no,reference,note,created_by_name,product_id,sku,product_name,unit_code,warehouse_name,location_code,qty'),
  ]);
  const p = rows[0];
  if (!p) return el('section', {}, title(t('Hamkor')), errorBox(t('Hamkor topilmadi')));
  const isSupplier = p.kind === 'supplier';
  memo.partners = { kind: p.kind }; // "← Hamkorlar" opens the list this partner is in

  // How much of each product, over all the movements; the list below shows only the newest ones.
  const totals = new Map();
  for (const m of moves) {
    const sum = totals.get(m.product_id) || { ...m, qty: 0, docs: new Set() };
    sum.qty = Math.round((sum.qty + Math.abs(Number(m.qty))) * 1000) / 1000;
    sum.docs.add(m.doc_no);
    totals.set(m.product_id, sum);
  }
  const product = { label: t('Tovar'), render: (r) => [productLink(r.product_id, r.product_name, 'partner-product'), el('span', { class: 'sub' }, r.sku)] };
  const amount = (label) => ({ label, num: true, render: (r) => el('b', {}, `${fmtQty(Math.abs(Number(r.qty)))} ${r.unit_code}`) });

  const known = [[t('Telefon'), p.phone], ['Email', p.email], [t('Manzil'), p.address], ['STIR / INN', p.tax_id], [t('Izoh'), p.note]];
  const details = el('section', { class: 'card', 'data-test': 'partner-details' },
    el('div', { class: 'eyebrow' }, `${isSupplier ? t("Ta'minotchi") : t('Mijoz')} · ${p.code}`),
    known.filter(([, value]) => value).map(([label, value]) => el('div', { class: 'kv' }, el('span', { class: 'sub' }, label), el('b', {}, value))),
    p.active ? null : el('div', { class: 'row-wrap' }, activeBadge(false)),
    can(c.role, 'manager') ? el('div', { class: 'actions' }, el('button', { class: 'btn', type: 'button', 'data-test': 'edit-partner',
      onclick: () => partnerDialog(p, p.kind, () => c.reload()) }, t('Tahrirlash'))) : null);

  const history = moves.length
    ? [
      el('section', { class: 'card', 'data-test': 'partner-totals' },
        el('h2', {}, isSupplier ? t('Keltirgan tovarlari') : t('Olgan tovarlari')),
        table([product, amount(t('Jami')),
          { label: t('Necha marta'), num: true, render: (r) => r.docs.size },
        ], [...totals.values()])),
      el('section', { class: 'card', 'data-test': 'partner-history' },
        el('h2', {}, isSupplier ? t('Kirimlar tarixi ({n})', { n: moves.length }) : t('Chiqimlar tarixi ({n})', { n: moves.length })),
        table([
          { label: t('Vaqt'), render: (r) => fmtDate(r.created_at) },
          product, amount(t('Miqdor')),
          { label: t('Sklad / tafsilot'), render: (r) => [r.warehouse_name, el('span', { class: 'sub' }, [r.location_code, r.doc_no, r.reference, r.note].filter(Boolean).join(' · '))] },
          { label: t('Xodim'), render: (r) => r.created_by_name || '—' },
        ], moves.slice(0, PARTNER_ROWS)),
        moves.length > PARTNER_ROWS ? el('p', { class: 'muted' }, t("Oxirgi 300 ta harakat ko'rsatilgan.")) : null),
    ]
    : el('div', { class: 'empty', 'data-test': 'partner-empty' }, isSupplier
      ? t("Hali kirim yo'q. Kirim qilishda shu ta'minotchi tanlansa, tovarlar shu yerda ko'rinadi.")
      : t("Hali chiqim yo'q. Chiqim qilishda shu mijoz tanlansa, tovarlar shu yerda ko'rinadi."));

  return el('section', {},
    el('div', { class: 'crumb mt' }, el('button', { type: 'button', class: 'btn ghost sm', 'data-test': 'partner-back',
      onclick: () => { location.hash = '#/partners'; } }, t('← Hamkorlar'))),
    title(p.name), details, history);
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

// ---------- server size (managers and administrators) ----------
// The menu's own section: how full the database is, the plan and what still fits. The figures are read again each time
// the screen opens. If they cannot be read, the screen shows the reason instead.
async function serverView(c) {
  let body;
  try {
    body = storageCard(c, await serverUsage({ fresh: true }));
  } catch (e) {
    body = errorBox(e);
  }
  return el('section', { 'data-test': 'server-view' }, title(t('Server hajmi')), body);
}

// ---------- routes ----------
// Titles are getters, so the menu and the page title follow the language chosen at the moment they are read.
export const ROUTES = [
  ...WORKSPACE_ROUTES, // the warehouse home and its tabs (Qatorlar, Ostatka, Haftalik hisobot, AI, Tarix, Zaxira)
  { id: 'products', get title() { return t('Katalog'); }, min: 'viewer', render: productsView },
  { id: 'product', get title() { return t('Tovar'); }, min: 'viewer', detail: true, render: productView },
  { id: 'scan', get title() { return t('Skaner'); }, min: 'viewer', render: scanView },
  { id: 'tag', get title() { return t('QR yorliq'); }, min: 'viewer', detail: true, render: tagView },
  { id: 'partners', get title() { return t('Hamkorlar'); }, min: 'viewer', render: partnersView },
  { id: 'partner', get title() { return t('Hamkor'); }, min: 'viewer', detail: true, render: partnerView },
  { id: 'server', get title() { return t('Server hajmi'); }, min: 'manager', render: serverView },
  { id: 'settings', get title() { return t('Sozlamalar'); }, min: 'manager', render: settingsView },
  { id: 'users', get title() { return t('Foydalanuvchilar'); }, min: 'admin', render: usersView },
];
