// QR labels: the scanner screen, the label page (where the goods are first, then the product and the rest), and the
// actions on a label. Every action is a database function; the page only sends the version and the request key.
import { rpc, query, queryAll } from './api.js';
import { el, field, selectEl, table, openDialog, toast, errorBox, fmtQty, fmtDate } from './ui.js';
import { t } from './i18n.js';
import { can } from './roles.js';
import { title, badge } from './common.js';
import { codeFrom, qrImage, qrSvgDocument, startScanner, ensureLabelLibrary, CODE_HINT } from './qr.js';
import { latestRate, moneyPair } from './value.js';
import { photoToDataUrl } from './workspace.js';
import { photosFor } from './photos.js';
import { saveFile } from './files.js';
import { newId } from './ids.js';

const newKey = () => newId(); // one key per open dialog: a double tap cannot post the same action twice
const goTag = (code) => { location.hash = '#/tag/' + encodeURIComponent(code); };
const kv = (label, value) => el('div', { class: 'kv' }, el('span', { class: 'sub' }, label), el('b', {}, value));

function eventLabel(action) {
  switch (action) {
    case 'created': return t('Yaratildi');
    case 'moved': return t('Ko‘chirildi');
    case 'edited': return t('Tahrirlandi');
    case 'written_off': return t('Spisat qilindi');
    case 'deleted': return t('O‘chirildi');
    default: return action;
  }
}

function eventDetail(e, unit) {
  const x = e.detail || {};
  switch (e.action) {
    case 'created': return `${fmtQty(x.qty)} ${unit}${x.received ? ' · ' + t('kirim {doc}', { doc: x.doc_no || '' }) : ''}`;
    case 'moved': return `${fmtQty(x.qty)} ${unit} · ${x.doc_no || ''}`;
    case 'edited': return (x.changed || []).map((c) => (c === 'photo' ? t('surat') : t('ma’lumot'))).join(', ');
    case 'written_off': return `${fmtQty(x.qty)} ${unit} · ${x.reason || ''} · ${x.doc_no || ''}`;
    case 'deleted': return t('holat: {s}', { s: x.status === 'written_off' ? t('spisanie') : t('faol') });
    default: return '';
  }
}

function statusBadge(tag) {
  if (tag.deleted_at) return badge(t('O‘chirilgan'), 'gray');
  return tag.status === 'written_off' ? badge(t('Spisanie qilingan'), 'bad') : badge(t('Faol'), 'ok');
}

// Places for the pickers, as "warehouse · code (name)".
async function placeOptions(exceptId = '') {
  const [warehouses, locations] = await Promise.all([
    query('warehouses', (q) => q.eq('active', true).order('name').limit(200)),
    queryAll('locations', (q) => q.eq('active', true).order('code').order('id')),
  ]);
  const wh = new Map(warehouses.map((w) => [w.id, w.name]));
  return locations
    .filter((l) => l.id !== exceptId)
    .map((l) => [l.id, `${wh.get(l.warehouse_id) || '—'} · ${l.code}${l.name ? ' (' + l.name + ')' : ''}`]);
}

// ---------- scanner ----------
export function scanView(c) {
  const video = el('video', { class: 'scan-video', 'data-test': 'scan-video', hidden: true, muted: true, playsinline: true });
  const status = el('p', { class: 'muted', role: 'status', 'data-test': 'scan-status' }, t('Kamerani yoqing yoki kodni qo‘lda kiriting.'));
  let scanner = null;
  const stopCam = () => { scanner?.stop(); scanner = null; };
  const found = (code) => { stopCam(); goTag(code); };
  const camBtn = el('button', { class: 'btn pri', type: 'button', 'data-test': 'scan-camera' }, t('Kamerani yoqish'));
  const offBtn = el('button', { class: 'btn ghost', type: 'button', hidden: true, onclick: () => {
    stopCam();
    video.hidden = true;
    offBtn.hidden = true;
    camBtn.hidden = false;
    status.textContent = t('Kamerani yoqing yoki kodni qo‘lda kiriting.');
  } }, t('Kamerani o‘chirish'));
  camBtn.addEventListener('click', async () => {
    camBtn.disabled = true;
    video.hidden = false;
    offBtn.hidden = false;
    try {
      scanner = await startScanner(video, found);
      camBtn.hidden = true;
      status.textContent = t('QR kodni kameraga tutib turing…');
    } catch (e) {
      video.hidden = true;
      offBtn.hidden = true;
      status.replaceChildren(errorBox(e));
    } finally {
      camBtn.disabled = false;
    }
  });
  const input = el('input', { class: 'input grow', name: 'code', placeholder: CODE_HINT, autocomplete: 'off', autocapitalize: 'characters',
    spellcheck: 'false', maxlength: 40, 'data-test': 'scan-code' });
  const manual = el('form', { class: 'scan-manual', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const code = codeFrom(input.value);
    if (!code) {
      status.replaceChildren(errorBox(new Error(t('Kod noto‘g‘ri. Format: {hint}', { hint: CODE_HINT }))));
      return;
    }
    found(code);
  } }, input, el('button', { class: 'btn pri', type: 'submit', 'data-test': 'scan-open' }, t('Ochish')));
  const newBtn = can(c.role, 'operator')
    ? el('button', { class: 'btn pri', type: 'button', 'data-test': 'new-tag', onclick: () => { stopCam(); createTagDialog(found); } }, t('+ Yangi QR yorliq'))
    : null;
  return el('section', { class: 'scan-page' },
    title(t('Skaner'), newBtn),
    el('div', { class: 'card scan-card' },
      el('div', { class: 'scan-frame' }, video, el('div', { class: 'scan-corners', 'aria-hidden': 'true' })),
      status,
      el('div', { class: 'actions' }, camBtn, offBtn)),
    el('div', { class: 'card' },
      el('h2', {}, t('Kodni qo‘lda kiriting')),
      manual,
      el('p', { class: 'muted' }, t('QR yorliqdagi kod: {hint}. Kod topilgach, tovar qayerdaligi va ma’lumotlari ochiladi.', { hint: CODE_HINT }))));
}

// ---------- label page ----------
export async function tagView(c) {
  const code = codeFrom(c.arg);
  if (!code) return el('section', {}, title(t('QR yorliq')), errorBox(new Error(t('Kod noto‘g‘ri. Format: {hint}', { hint: CODE_HINT }))));
  const d = await rpc('qr_tag_lookup', { p_code: code });
  const { tag, product, location, warehouse, on_shelf: onShelf, free_qty: free, events } = d;
  const unit = product.unit_code;
  const [rate, photos] = await Promise.all([latestRate(), photosFor([product.id]), ensureLabelLibrary()]);
  const active = tag.status === 'active' && !tag.deleted_at;
  const again = () => c.reload();
  const act = (label, fn, cls = '') => el('button', { class: 'btn ' + cls, type: 'button', onclick: fn, 'data-test': 'tag-act' }, label);
  const photo = tag.photo || photos.get(product.id) || '';

  // First: where the goods are.
  const where = el('section', { class: 'card where', 'data-test': 'tag-where' },
    el('div', { class: 'eyebrow' }, t('Qayerda')),
    el('h2', { 'data-test': 'tag-warehouse' }, warehouse.name),
    el('p', { class: 'where-loc', 'data-test': 'tag-location' },
      t('Joy: {code}{name}', { code: location.code, name: location.name ? ' · ' + location.name : '' })),
    el('div', { class: 'kv3' },
      kv(t('Joyda (qoldiq)'), `${fmtQty(onShelf)} ${unit}`),
      kv(t('Yorliqda'), `${fmtQty(tag.qty)} ${unit}`),
      kv(t('Yorliqsiz'), `${fmtQty(free)} ${unit}`)),
    el('div', { class: 'row-wrap' }, statusBadge(tag),
      tag.deleted_at ? el('span', { class: 'sub' }, t('O‘chirdi: {who}, {when}', { who: tag.deleted_by_name || '—', when: fmtDate(tag.deleted_at) })) : null,
      tag.written_off_at ? el('span', { class: 'sub' }, t('Spisat qildi: {who}, {when}', { who: tag.written_off_by_name || '—', when: fmtDate(tag.written_off_at) })) : null));

  // Then: the product.
  const product_card = el('section', { class: 'card', 'data-test': 'tag-product' },
    el('div', { class: 'tag-prod' },
      photo ? el('img', { class: 'photo-lg', src: photo, alt: '' }) : el('div', { class: 'photo-lg ph' }, '📦'),
      el('div', {},
        el('h2', {}, product.name),
        el('p', { class: 'sub' }, `SKU ${product.sku}${product.barcode ? ' · ' + product.barcode : ''}`),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Tan narxi')), el('b', {}, ...moneyPair(product.cost_price, rate))),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Sotuv narxi')), el('b', {}, ...moneyPair(product.sale_price, rate))),
        el('div', { class: 'kv' }, el('span', { class: 'sub' }, t('Birlik')), el('b', {}, unit)))));

  // The label itself.
  const label = el('section', { class: 'card' },
    el('div', { class: 'label-box' },
      el('img', { class: 'qr-img', src: qrImage(tag.code), alt: tag.code, 'data-test': 'tag-qr' }),
      el('div', {},
        el('b', { class: 'code', 'data-test': 'tag-code' }, tag.code),
        tag.info ? el('p', { 'data-test': 'tag-info' }, tag.info) : el('p', { class: 'muted' }, t('Ma’lumot kiritilmagan')),
        el('p', { class: 'sub' }, t('Yaratdi: {who}, {when}', { who: tag.created_by_name || '—', when: fmtDate(tag.created_at) })),
        el('button', { class: 'btn small', type: 'button', 'data-test': 'tag-save-qr',
          onclick: () => saveFile(tag.code + '.svg', qrSvgDocument(tag.code), 'image/svg+xml') }, t('QR rasmni saqlash')))),
    tag.write_off_reason ? el('p', { 'data-test': 'tag-reason' }, t('Spisanie sababi: {reason}', { reason: tag.write_off_reason })) : null);

  const actions = el('div', { class: 'actions wrap', 'data-test': 'tag-actions' },
    active && can(c.role, 'operator') ? act(t('Ko‘chirish'), () => moveTagDialog(d, again), 'pri') : null,
    active && can(c.role, 'operator') ? act(t('Tahrirlash'), () => editTagDialog(d, again)) : null,
    active && can(c.role, 'manager') ? act(t('Spisanie'), () => writeOffDialog(d, again), 'danger') : null,
    !tag.deleted_at && can(c.role, 'manager') ? act(t('O‘chirish'), () => deleteTagDialog(d, again), 'danger') : null);

  // Last: everything that happened to the label, with the names of those who did it.
  const history = el('section', { class: 'card', 'data-test': 'tag-history' },
    el('h2', {}, t('Tarix')),
    el('p', { class: 'muted' }, t('Kim qo‘shgan, kim ko‘chirgan, kim spisat qilgan yoki o‘chirgan — hammasi saqlanadi.')),
    table([
      { label: t('Vaqt'), render: (e) => fmtDate(e.created_at) },
      { label: t('Amal'), render: (e) => eventLabel(e.action) },
      { label: t('Tafsilot'), render: (e) => eventDetail(e, unit) },
      { label: t('Kim'), render: (e) => e.actor_name || '—' },
    ], events, { empty: t('Tarix yo‘q') }));

  return el('section', { class: 'tag-page' }, title(t('QR yorliq')), where, product_card, label, actions, history);
}

// ---------- dialogs ----------
// A new label. The goods must be on the shelf, or "receive" writes a receipt for them first.
export async function createTagDialog(onDone) {
  const [products, places] = await Promise.all([
    queryAll('products', (q) => q.eq('active', true).order('sku').order('id')),
    placeOptions(),
  ]);
  const key = newKey();
  let chosenPhoto = null;
  const product = selectEl('product', [['', t('— tovar —')], ...products.map((p) => [p.id, `${p.sku} · ${p.name}`])], '', { 'data-test': 'tag-product-select' });
  const location = selectEl('location', [['', t('— joy —')], ...places], '', { 'data-test': 'tag-location-select' });
  const qty = el('input', { class: 'input', name: 'qty', type: 'number', step: 'any', min: '0.001', inputmode: 'decimal', required: true,
    placeholder: t('Miqdor'), 'data-test': 'tag-qty' });
  const receive = el('input', { type: 'checkbox', name: 'receive', 'data-test': 'tag-receive' });
  const info = el('textarea', { class: 'input', name: 'info', maxlength: 500, rows: 2, placeholder: t('Masalan: qora rang, 2-qator'), 'data-test': 'tag-info-input' });
  const preview = el('div', { class: 'pp' });
  const photoInput = el('input', { type: 'file', name: 'photo', accept: 'image/*', 'data-test': 'tag-photo' });
  photoInput.addEventListener('change', () => {
    const f = photoInput.files?.[0];
    chosenPhoto = null;
    preview.replaceChildren();
    if (!f) return;
    photoToDataUrl(f).then((src) => { chosenPhoto = src; preview.replaceChildren(el('img', { class: 'photo-lg', src, alt: '' })); })
      .catch((e) => preview.replaceChildren(errorBox(e)));
  });
  openDialog({
    title: t('Yangi QR yorliq'),
    body: el('div', { class: 'dlg-body' },
      el('p', { class: 'muted' }, t('Tovar joyda bo‘lsa, shu miqdorga yorliq beriladi. «Kirim sifatida qabul qilish» belgilansa, avval kirim yoziladi.')),
      field(t('Tovar *'), product),
      field(t('Qayerda (joy) *'), location),
      el('div', { class: 'grid2' },
        field(t('Miqdor *'), qty),
        el('label', { class: 'field check' }, receive, el('span', {}, t('Kirim sifatida qabul qilish')))),
      field(t("Ma'lumot"), info, t('Ixtiyoriy, 500 belgigacha')),
      field(t('Surat (ixtiyoriy)'), photoInput),
      preview),
    submitLabel: t('Yaratish'),
    onSubmit: async (fd) => {
      if (!fd.get('product') || !fd.get('location')) throw new Error(t('Tovar va joyni tanlang'));
      const r = await rpc('create_qr_tag', {
        p_idempotency_key: key, p_product: fd.get('product'), p_location: fd.get('location'), p_qty: fd.get('qty'),
        p_receive: fd.has('receive'), p_info: fd.get('info') || '', p_photo: chosenPhoto,
      });
      toast(t('QR yorliq yaratildi: {code}', { code: r.code }));
      onDone(r.code);
    },
  });
}

function moveTagDialog(d, done) {
  const key = newKey();
  return placeOptions(d.location.id).then((places) => {
    const to = selectEl('to', [['', t('— qayerga —')], ...places], '', { 'data-test': 'move-to' });
    openDialog({
      title: t('Ko‘chirish: {code}', { code: d.tag.code }),
      body: el('div', {},
        el('p', { class: 'muted' }, t('{qty} {unit} tovar shu joyga ko‘chiriladi. Skladlar orasida ham ko‘chirish mumkin. Hujjat tarixda qoladi.',
          { qty: fmtQty(d.tag.qty), unit: d.product.unit_code })),
        field(t('Qayerga *'), to)),
      submitLabel: t("Ko'chirish"),
      onSubmit: async (fd) => {
        if (!fd.get('to')) throw new Error(t('Qayerga ko‘chirishni tanlang'));
        await rpc('move_qr_tag', { p_tag: d.tag.id, p_to_location: fd.get('to'), p_expected_version: d.tag.version, p_idempotency_key: key });
        toast(t('Ko‘chirildi'));
        await done();
      },
    });
  });
}

function editTagDialog(d, done) {
  const info = el('textarea', { class: 'input', name: 'info', maxlength: 500, rows: 3, 'data-test': 'tag-info-edit' }, d.tag.info || '');
  const file = el('input', { type: 'file', name: 'photo', accept: 'image/*', 'data-test': 'tag-photo-edit' });
  const rm = d.tag.photo ? el('label', { class: 'field check' }, el('input', { type: 'checkbox', name: 'rmPhoto' }), el('span', {}, t('Suratni olib tashlash'))) : null;
  openDialog({
    title: t('Yorliqni tahrirlash: {code}', { code: d.tag.code }),
    body: el('div', { class: 'dlg-body' }, field(t("Ma'lumot"), info), field(t('Yangi surat (ixtiyoriy)'), file), rm),
    onSubmit: async (fd) => {
      const f = fd.get('photo');
      let photo = d.tag.photo || null;
      if (f && f.size) photo = await photoToDataUrl(f);
      if (fd.has('rmPhoto')) photo = null;
      await rpc('update_qr_tag', { p_tag: d.tag.id, p_expected_version: d.tag.version, p_info: fd.get('info') || '', p_photo: photo });
      toast(t('Saqlandi'));
      await done();
    },
  });
}

function writeOffDialog(d, done) {
  const key = newKey();
  const reason = el('input', { class: 'input', name: 'reason', maxlength: 200, required: true, minlength: 3,
    placeholder: t('Masalan: singan, muddati o‘tgan'), 'data-test': 'writeoff-reason' });
  openDialog({
    title: t('Spisanie: {code}', { code: d.tag.code }),
    body: el('div', {},
      el('p', { class: 'muted' }, t('{qty} {unit} tovar hisobdan chiqariladi (tuzatish hujjati bilan). Yorliq va uning tarixi saqlanib qoladi.',
        { qty: fmtQty(d.tag.qty), unit: d.product.unit_code })),
      field(t('Sabab (majburiy)'), reason)),
    submitLabel: t('Spisat qilish'),
    onSubmit: async (fd) => {
      await rpc('write_off_qr_tag', { p_tag: d.tag.id, p_reason: fd.get('reason') || '', p_expected_version: d.tag.version, p_idempotency_key: key });
      toast(t('Spisat qilindi'));
      await done();
    },
  });
}

function deleteTagDialog(d, done) {
  openDialog({
    title: t('Yorliqni o‘chirish: {code}', { code: d.tag.code }),
    body: el('p', {}, t('Yorliq o‘chirilgan deb belgilanadi: kim o‘chirgani va tarixi saqlanadi. Tovar qoldig‘i o‘zgarmaydi.')),
    submitLabel: t("O'chirish"),
    onSubmit: async () => {
      await rpc('delete_qr_tag', { p_tag: d.tag.id, p_expected_version: d.tag.version });
      toast(t('O‘chirildi'));
      await done();
    },
  });
}
