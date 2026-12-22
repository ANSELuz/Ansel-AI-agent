// Dialogs that change stock or places. Shared by the warehouse workspace, the product page and the administration screens.
// Every change goes through a public.* function; the forms only collect the values and show the server's answer.
import { rpc, query, queryAll, AppError } from './api.js';
import { el, field, selectEl, openDialog, toast, fmtQty } from './ui.js';
import { t } from './i18n.js';
import { newId } from './ids.js';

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
  let key = newId();
  let last = null;
  return (body) => {
    const next = JSON.stringify(body);
    if (next !== last) { last = next; key = newId(); }
    return rpc('post_stock_document', { ...body, p_idempotency_key: key });
  };
}

// The number the user typed: a comma is a decimal point, a minus sign may be the typographic one.
const numberOf = (v) => Number(String(v ?? '').replace(',', '.').replace('−', '-').trim());
const placeLabel = (l) => `${l.code}${l.name ? ' · ' + l.name : ''}`;

// The four stock movements of one product in one simple form: where, how much, and a note.
//   in   Kirim      receipt: goods come into a place
//   out  Chiqim     dispatch: goods leave a place (never more than the place holds)
//   move Ko'chirish transfer: from one place to another, also to another warehouse
//   fix  Tuzatish   adjustment: a signed change (+ or −) with a reason; manager and administrator only
// Used from the product page and from the warehouse rows. Each movement is a stock document, so it stays in the history.
// The server checks the rules again; the form shows the balance of the chosen place as a hint.
export async function moveDialog({ kind, productId, presetWh = '', presetLoc = '', done }) {
  const partnerKind = { in: 'supplier', out: 'customer' }[kind];
  const [products, warehouses, locations, stock, partners] = await Promise.all([
    query('products', (q) => q.eq('id', productId).limit(1)),
    query('warehouses', (q) => q.eq('active', true).order('name', { ascending: true }).limit(200)),
    queryAll('locations', (q) => q.eq('active', true).order('code').order('id')),
    query('v_stock', (q) => q.eq('product_id', productId).limit(500)),
    partnerKind ? queryAll('partners', (q) => q.eq('kind', partnerKind).eq('active', true).order('name').order('id')) : Promise.resolve([]),
  ]);
  const p = products[0];
  if (!p) throw new AppError('not_found', t('Tovar topilmadi'));
  const onHand = new Map(stock.map((s) => [s.location_id, Number(s.qty)]));
  const unit = p.unit_code;
  const titles = {
    in: t('Kirim: {name}', { name: p.name }), out: t('Chiqim: {name}', { name: p.name }),
    move: t("Ko'chirish: {name}", { name: p.name }), fix: t('Tuzatish: {name}', { name: p.name }),
  };

  // A warehouse select and a place select that follows it. The place list is filled from the locations of that warehouse.
  const placePair = (whId, locId, { prefer = 'any' } = {}) => {
    const whSel = selectEl('wh', warehouses.map((w) => [w.id, w.name]), whId, { 'data-test': 'mv-wh' });
    const locSel = el('select', { class: 'input', name: 'loc', 'data-test': 'mv-loc' });
    const fill = (wid, pick) => {
      const list = locations.filter((l) => l.warehouse_id === wid);
      // The place with goods comes first when a source is needed, so the usual choice is the one that has stock.
      const sorted = prefer === 'stock' ? [...list].sort((a, b) => (onHand.get(b.id) > 0) - (onHand.get(a.id) > 0)) : list;
      locSel.replaceChildren(...(sorted.length
        ? sorted.map((l) => el('option', { value: l.id, selected: l.id === pick }, placeLabel(l)))
        : [el('option', { value: '' }, t("(qator yo'q)"))]));
    };
    fill(whId, locId);
    whSel.addEventListener('change', () => fill(whSel.value, ''));
    return { whSel, locSel, fill };
  };

  const hint = el('p', { class: 'span2 muted', 'data-test': 'mv-hint' });
  const showHint = (locId) => { hint.textContent = t('Joyda bor: {qty} {unit}', { qty: fmtQty(onHand.get(locId) || 0), unit }); };

  const qty = el('input', { class: 'input', name: 'qty', type: 'number', inputmode: 'decimal', step: 'any', min: '0', 'data-test': 'mv-qty' });
  const note = el('input', { class: 'input', name: 'note', maxlength: 500, placeholder: t('Izoh (ixtiyoriy)') });
  const delta = el('input', { class: 'input', name: 'delta', type: 'text', inputmode: 'decimal', value: '0', 'data-test': 'mv-delta' });
  const reason = el('input', { class: 'input', name: 'reason', maxlength: 200, placeholder: t('Masalan: inventarizatsiya'), 'data-test': 'mv-reason' });

  // The first place of the chosen warehouse that has goods (out, move, fix), or the preset place.
  const startWh = presetWh || (locations.find((l) => l.id === presetLoc)?.warehouse_id) || warehouses[0]?.id || '';
  const startLoc = presetLoc || locations.find((l) => l.warehouse_id === startWh && onHand.get(l.id) > 0)?.id
    || locations.find((l) => l.warehouse_id === startWh)?.id || '';
  const from = placePair(startWh, startLoc, { prefer: kind === 'in' ? 'any' : 'stock' });
  from.locSel.addEventListener('change', () => showHint(from.locSel.value));
  from.whSel.addEventListener('change', () => showHint(from.locSel.value));
  showHint(startLoc);
  // The second place (move only): another warehouse may be chosen; the first place is never the target.
  const to = kind === 'move' ? placePair(startWh, '', { prefer: 'any' }) : null;
  if (to) {
    const firstOther = locations.find((l) => l.id !== startLoc && l.warehouse_id === startWh)
      || locations.find((l) => l.id !== startLoc);
    if (firstOther) { to.whSel.value = firstOther.warehouse_id; to.fill(firstOther.warehouse_id, firstOther.id); }
  }

  const sideHead = (label) => el('p', { class: 'span2 sub' }, el('b', {}, label));
  // A receipt may name its supplier and the invoice number, and a dispatch its customer. Each is optional and stays on the document.
  const partnerSel = partnerKind ? selectEl('partner_id', [['', t('— tanlang (ixtiyoriy)')], ...partners.map((x) => [x.id, `${x.name} (${x.code})`])], '', { 'data-test': 'mv-partner' }) : null;
  const partnerField = partnerKind ? field(kind === 'in' ? t("Ta'minotchi") : t('Mijoz'), partnerSel,
    partners.length ? null : t("Ro'yxat bo'sh. Uni menejer yoki administrator Menyu → Hamkorlar bo'limida to'ldiradi.")) : null;
  const ref = kind === 'in' ? el('input', { class: 'input', maxlength: 80, placeholder: t('Faktura, buyurtma yoki hujjat raqami'), 'data-test': 'mv-reference' }) : null;
  const fields = kind === 'move'
    ? [sideHead(t('Qayerdan *')), field(t('Sklad *'), from.whSel), field(t('Qator *'), from.locSel), hint,
      sideHead(t('Qayerga *')), field(t('Sklad *'), to.whSel), field(t('Qator *'), to.locSel),
      field(t('Miqdor *'), qty), field(t('Izoh'), note)]
    : kind === 'fix'
      ? [field(t('Sklad *'), from.whSel), field(t('Qator *'), from.locSel), hint,
        field(t("O'zgarish (+ yoki −) *"), delta), field(t('Sabab *'), reason)]
      : [field(t('Sklad *'), from.whSel), field(t('Qator *'), from.locSel), hint,
        field(t('Miqdor *'), qty),
        partnerField, ref ? field(t('Faktura / hujjat raqami'), ref) : null,
        field(t('Izoh'), note)];

  const submitLabel = { in: t('Kirim qilish'), out: t('Chiqim qilish'), move: t("Ko'chirish"), fix: t('Saqlash') }[kind];
  // A warehouse without rows cannot take or give goods: the message says what to do first.
  const noRowsText = t("Bu skladda qator yo'q. Avval «+ Qator qo'shish» bilan qator yarating.");
  const post = stockPoster();
  openDialog({
    title: titles[kind] || p.name,
    submitLabel,
    body: el('div', { class: 'grid2', 'data-test': 'move-' + kind }, fields),
    onSubmit: async () => {
      const src = from.locSel.value;
      if (!src) throw new AppError('invalid_input', noRowsText);
      const have = onHand.get(src) || 0;
      let res;
      if (kind === 'fix') {
        const d = numberOf(delta.value);
        if (!Number.isFinite(d)) throw new AppError('invalid_input', t("O'zgarish raqam bo'lishi kerak."));
        if (d === 0) throw new AppError('invalid_input', t("O'zgarish 0 dan farqli bo'lsin (+ yoki −)."));
        const why = String(reason.value || '').trim();
        if (why.length < 3) throw new AppError('invalid_input', t("Qoldiqni o'zgartirish uchun sabab yozing (kamida 3 belgi)."));
        if (d < 0 && -d > have) throw new AppError('invalid_input', t('Joyda faqat {qty} {unit} bor.', { qty: fmtQty(have), unit }));
        res = await post({ p_doc_type: 'adjustment', p_lines: [{ product_id: p.id, location_id: src, qty: Math.round(d * 1000) / 1000 }],
          p_partner_id: null, p_reference: '', p_note: why });
      } else {
        const q = numberOf(qty.value);
        if (!Number.isFinite(q) || q <= 0) throw new AppError('invalid_input', t("Miqdor 0 dan katta bo'lishi kerak."));
        if (kind === 'in') {
          res = await post({ p_doc_type: 'receipt', p_lines: [{ product_id: p.id, location_id: src, qty: q }],
            p_partner_id: partnerSel?.value || null, p_reference: ref ? ref.value.trim() : '', p_note: String(note.value || '').trim() });
        } else if (kind === 'out') {
          if (q > have) throw new AppError('invalid_input', t('Joyda faqat {qty} {unit} bor.', { qty: fmtQty(have), unit }));
          res = await post({ p_doc_type: 'dispatch', p_lines: [{ product_id: p.id, location_id: src, qty: q }],
            p_partner_id: partnerSel.value || null, p_reference: '', p_note: String(note.value || '').trim() });
        } else {
          const dst = to.locSel.value;
          if (!dst) throw new AppError('invalid_input', noRowsText);
          if (dst === src) throw new AppError('invalid_input', t("Joylar bir xil bo'lmasin."));
          if (q > have) throw new AppError('invalid_input', t('Joyda faqat {qty} {unit} bor.', { qty: fmtQty(have), unit }));
          res = await post({ p_doc_type: 'transfer', p_lines: [{ product_id: p.id, from_location_id: src, to_location_id: dst, qty: q }],
            p_partner_id: null, p_reference: '', p_note: String(note.value || '').trim().slice(0, 200) });
        }
      }
      toast(res.status === 'duplicate' ? t('Bu hujjat allaqachon saqlangan: {doc}', { doc: res.doc_no }) : t('Saqlandi: {doc}', { doc: res.doc_no }));
      if (done) await done();
    },
  });
}
