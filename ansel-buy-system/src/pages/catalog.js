// Katalog: do'kondagi hamma tovar, bitta tovarning sahifasi, tovar oynasi, Excel'dan yuklash, narx yorlig'i.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;

  const view = { q: '', cat: '', supplier: '', show: 'all', limit: 100, sortBy: -1, sortUp: false };
  const picked = new Set(); // belgilangan tovarlar

  // ---------- Ro'yxat ----------

  // Yorliq: [nomi, shart, doim ko'rinadimi]
  const SHOW = {
    all: ['Hammasi', (p) => !p.archived, true],
    low: ['Kam qolgan', (p, left) => !p.archived && !Core.isService(p) && left <= p.minQty, true],
    none: ['Tugagan', (p, left) => !p.archived && !Core.isService(p) && left <= 0, true],
    service: ['Xizmatlar', (p) => !p.archived && Core.isService(p)],
    old: ['Nofaol', (p) => p.archived],
  };

  App.productText = (p) => Fmt.key(`${p.name} ${p.category} ${p.sku} ${p.barcode} ${p.color} ${p.size} ${p.brand}`);

  function found() {
    const words = Fmt.key(view.q).split(' ').filter(Boolean);
    return [...App.state.products.values()].sort((a, b) => a.name.localeCompare(b.name)).filter((p) => {
      if (view.cat && p.category !== view.cat) return false;
      if (view.supplier && p.supplierId !== view.supplier) return false;
      const text = App.productText(p);
      return words.every((word) => text.includes(word));
    });
  }
  const matches = (p, show) => SHOW[show][1](p, Core.stockOf(App.state, p.id));
  const listed = () => found().filter((p) => matches(p, view.show));

  const detailsOf = (p) => [p.category, p.color, p.size].filter(Boolean).join(' · ');
  App.goodsCell = (p, note = detailsOf(p)) => html`
    <a class="goods-cell" href="#tovar-${p.id}">${UI.thumb(App.state, p)}<div><span class="link">${p.name}</span>${note ? html`<small>${note}</small>` : ''}</div></a>`;

  function leftCell(p) {
    if (Core.isService(p)) return html`<span class="mute">xizmat</span>`;
    const left = Core.stockOf(App.state, p.id);
    return html`<b class="${left <= 0 ? 'bad' : left <= p.minQty ? 'debt' : ''}">${left > 0 ? `${Fmt.qty(left)} ${p.unit}` : 'tugagan'}</b>`;
  }
  const stockIf = (p) => (Core.isService(p) ? null : Core.stockOf(App.state, p.id));
  const markupOf = (p) => (p.cost ? ((p.price - p.cost) / p.cost) * 100 : null);

  // "Excel" tugmasi chiqargan faylni qayta yuklasa ham bo'ladi: ustun nomlari goods.js dagi COLUMNS ga mos
  const cols = () => [
    { label: html`<input type="checkbox" data-pick="all" aria-label="Hammasini belgilash">`, role: 'pick', view: (p) => html`<input type="checkbox" data-pick="${p.id}" ${picked.has(p.id) ? raw('checked') : ''} aria-label="${p.name} — belgilash">` },
    { label: 'Nomi', role: 'main', get: (p) => p.name, view: (p) => App.goodsCell(p) },
    { label: 'Turi', get: (p) => p.category, screen: false },
    { label: 'Artikul', get: (p) => p.sku, opt: true, cls: 'nowrap' },
    { label: 'Shtrix-kod', get: (p) => p.barcode, screen: false },
    { label: 'Qoldiq', get: stockIf, as: 'qty', role: 'sum', view: leftCell },
    { label: "O'lchov", get: (p) => p.unit, screen: false },
    { label: 'Kelish narxi', get: (p) => p.cost || null, as: 'money' },
    { label: 'Sotuv narxi', get: (p) => p.price, as: 'money', view: (p) => html`<b>${money(p.price)}</b>` },
    { label: 'Ustama', get: markupOf, as: 'percent', opt: true },
    { label: 'Jami, sotuv narxida', get: (p) => (Core.isService(p) ? null : Core.lineSum(Core.stockOf(App.state, p.id), p.price)), as: 'money', opt: true },
    { label: 'Rangi', get: (p) => p.color, screen: false },
    { label: "O'lchami", get: (p) => p.size, screen: false },
    { label: 'Ishlab chiqaruvchi', get: (p) => p.brand, screen: false },
    { label: 'Kam qoldiq', get: (p) => p.minQty || null, as: 'qty', screen: false },
  ];

  function list() {
    const { state } = App;
    if (state.products.size === 0) {
      return html`<section class="card">${UI.empty("Hali tovar yo'q. Birinchi tovarni qo'shing yoki Excel'dagi tayyor ro'yxatni yuklang.", html`
        <div class="btn-row"><button type="button" class="btn primary" data-act="product-edit">${icon('plus')} Tovar qo'shish</button><button type="button" class="btn" data-act="import">${icon('upload', 18)} Excel'dan yuklash</button></div>`)}</section>`;
    }
    const all = found();
    const chips = Object.entries(SHOW).map(([key, [label, , always]]) => [key, label, all.filter((p) => matches(p, key)).length, always]).filter(([key, , count, always]) => always || count || view.show === key);
    const rows = all.filter((p) => matches(p, view.show));
    return html`
      ${UI.chips('show', chips, view.show)}
      <section class="card">${rows.length ? html`${UI.table(cols(), rows, { sort: view, limit: view.limit })}${UI.more(view, rows.length, 100)}` : UI.empty('Bunday tovar topilmadi.')}</section>`;
  }

  function bulk() {
    for (const id of picked) if (!App.state.products.has(id)) picked.delete(id);
    if (picked.size === 0) return '';
    const old = view.show === 'old';
    return html`
      <div class="bulk"><strong>${picked.size} ta tovar belgilandi</strong>
        ${old ? '' : html`
          <button type="button" class="btn small" data-act="bulk" data-id="in">${icon('truck', 18)} Kirim qilish</button>
          <button type="button" class="btn small" data-act="bulk" data-id="price">${icon('percent', 18)} Narxini o'zgartirish</button>
          <button type="button" class="btn small" data-act="bulk" data-id="labels">${icon('tag', 18)} Narx yorlig'i</button>
          <button type="button" class="btn small" data-act="bulk" data-id="category">${icon('list', 18)} Turini o'zgartirish</button>
          <button type="button" class="btn small" data-act="bulk" data-id="codes">${icon('barcode', 18)} Shtrix-kod berish</button>`}
        <button type="button" class="btn small" data-act="bulk" data-id="clear">${icon('x', 18)} Bekor</button>
      </div>`;
  }

  App.pages.katalog = {
    title: 'Katalog',
    view,
    live: { list, bulk },
    excel: () => ['Tovarlar', cols(), listed()],
    render() {
      const { state } = App;
      const s = Core.stockSummary(state);
      const cats = Core.categories(state);
      const suppliers = Goods.activeSuppliers(state);
      if (view.cat && !cats.includes(view.cat)) view.cat = '';
      return html`
        <div class="page-head"><h1>Katalog <span class="badge blue">${Core.activeProducts(state).length}</span></h1>
          <div class="btn-row">
            <button type="button" class="btn" data-act="import">${icon('upload', 18)} Excel'dan yuklash</button>
            ${state.products.size ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn primary" data-act="product-edit">${icon('plus')} Yangi tovar</button>
          </div>
        </div>
        ${UI.stats([
          { label: 'Necha xil tovar', value: s.kinds, note: [...s.units].filter(([, n]) => n > 0).map(([unit, n]) => `${Fmt.qty(n)} ${unit}`).join(', ') || "omborda tovar yo'q" },
          { label: 'Sotuv narxida', value: money(s.price), note: 'hammasi sotilsa tushadigan pul' },
          { label: 'Kelish narxida', value: money(s.cost), note: 'tovarga tikilgan pul' },
          { label: 'Kutilayotgan foyda', value: money(s.price - s.cost), note: s.cost ? `ustama o'rtacha ${UI.percent(((s.price - s.cost) / s.cost) * 100)}` : '' },
        ])}
        <div class="toolbar">
          ${UI.search('product-find', 'q', view.q, 'Nomi, artikul yoki shtrix-kod')}
          ${cats.length > 1 ? UI.filter('cat', [['', 'Hamma turi'], ...cats.map((c) => [c, c])], view.cat, "Turi bo'yicha") : ''}
          ${suppliers.length ? UI.filter('supplier', [['', 'Hamma yetkazib beruvchi'], ...suppliers.map((r) => [r.id, r.name])], view.supplier, 'Yetkazib beruvchi') : ''}
        </div>
        <div data-live="bulk"></div>
        <div data-live="list"></div>`;
    },
    onInput(el) {
      const { pick } = el.dataset;
      if (!pick) return;
      const ids = pick === 'all' ? listed().map((p) => p.id) : [pick];
      for (const id of ids) if (el.checked) picked.add(id); else picked.delete(id);
      if (pick === 'all') App.refresh('list', 'bulk'); else App.refresh('bulk');
      const all = document.querySelector('[data-pick="all"]');
      if (all) all.checked = picked.size > 0 && listed().every((p) => picked.has(p.id));
    },
  };

  const BULK = {
    clear: () => { picked.clear(); App.render(); },
    in: (ids) => App.newDoc('in', ids.filter((id) => !Core.isService(App.state.products.get(id)))),
    price: (ids) => App.newDoc('price', ids),
    labels: (ids) => App.forms.labels(ids.map((id) => ({ productId: id, qty: 1 }))),
    codes: (ids) => App.attempt(async () => {
      const { count } = await App.commit((s) => Goods.fillBarcodes(s, ids));
      toast(count ? `${count} ta tovarga shtrix-kod berildi` : 'Hammasida shtrix-kod bor');
    }),
    category: (ids) => UI.dialog({
      title: "Turini o'zgartirish", size: 'narrow',
      body: html`<p class="mute">${ids.length} ta tovar shu turga o'tadi.</p>${field('Turi', UI.textInput('category', '', 'maxlength="60" list="cats" placeholder="Masalan: Stullar"'))}${UI.dataList('cats', Core.categories(App.state))}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      onSubmit: async ({ category }) => {
        await App.commit((s) => Core.setCategory(s, ids, category));
        BULK.clear();
        toast('Saqlandi');
      },
      focus: '#f-category',
    }),
  };

  // ---------- Tovar oynasi ----------

  // id — tahrirlash, copyOf — shu tovarga o'xshash yangisi (masalan, boshqa rangi)
  App.forms.product = ({ id, copyOf, name = '', category = '', barcode = '', onSaved } = {}) => {
    const { state } = App;
    const old = id ? state.products.get(id) : null;
    const from = old || (copyOf ? { ...state.products.get(copyOf), barcode: '', sku: '' } : null);
    const service = Boolean(old && Core.isService(old));
    let photos = old ? [...old.photos] : [];
    let again = false; // saqlagach, keyingi tovar uchun oyna qayta ochilsin
    const value = (key, other = '') => (from ? from[key] : other);

    const photoList = () => html`
      <ul class="photos">
        ${photos.map((photo, i) => html`<li><img src="${typeof photo === 'string' ? state.photos.get(photo).thumb : photo.thumb}" alt=""><button type="button" class="icon-btn" data-act="photo-remove" data-id="${i}" aria-label="Rasmni olib tashlash">${icon('x', 18)}</button></li>`)}
        ${photos.length < Core.MAX_PHOTOS ? html`<li><label class="btn">${icon('image', 26)}Rasm qo'shish<input type="file" accept="image/*" multiple data-act-change="photo-add" class="hidden-file"></label></li>` : ''}
      </ul>`;
    const sync = (self) => {
      const v = self.values();
      const isService = service || v.kind === 'service';
      for (const el of self.el.querySelectorAll('[data-goods]')) el.hidden = isService;
      const gain = (v.price || 0) - (v.cost || 0);
      self.el.querySelector('.gain').textContent = v.cost && v.price ? `Ustama ${UI.percent((gain / v.cost) * 100)}, bittasidan foyda ${som(gain)}` : "Sotayotganda o'zgartirsa bo'ladi";
    };

    const self = UI.dialog({
      title: old ? 'Tovarni tahrirlash' : 'Yangi tovar', size: 'drawer',
      body: html`
        ${old ? '' : UI.seg('Nima sotiladi', 'kind', [['goods', 'Tovar'], ['service', 'Xizmat']], from ? from.kind : 'goods')}
        ${field('Nomi', UI.textInput('name', from ? from.name : name, 'maxlength="120" placeholder="Masalan: Stul Milano"'))}
        <div class="two">
          ${field('Kelish narxi', UI.moneyInput('cost', value('cost', null), 'placeholder="0"'), old && !service ? "O'rtacha tan narx, foyda shundan hisoblanadi" : 'Bilmasangiz, 0 yozing')}
          <label class="field"><span class="label">Sotuv narxi</span>${UI.moneyInput('price', value('price', null), 'placeholder="0"')}<small class="gain"></small></label>
        </div>
        <div class="two">
          ${old ? '' : html`<div data-goods>${field('Hozir nechta bor', UI.qtyInput('qty', null, 'placeholder="0"'))}</div>`}
          ${field("O'lchovi", UI.select('unit', Core.UNITS.map((u) => [u, u]), value('unit', 'dona')))}
          ${field('Turi', UI.textInput('category', value('category', category), 'maxlength="60" list="cats" placeholder="Masalan: Stullar"'))}
          <div data-goods>${field('Kam qoldi deb ogohlantirish', UI.qtyInput('minQty', value('minQty', null) || null, 'placeholder="0"'), 'Shuncha yoki kam qolsa')}</div>
        </div>
        ${UI.dataList('cats', Core.categories(state))}
        <div class="field"><span class="label">Rasmlari</span><div data-live="photos"></div></div>
        <div class="two">
          ${field('Artikul', html`<div class="with-btn">${UI.textInput('sku', value('sku'), 'maxlength="40"')}<button type="button" class="btn" data-act="sku-make">Yasash</button></div>`)}
          ${field('Shtrix-kod', html`<div class="with-btn">${UI.textInput('barcode', value('barcode', barcode), 'maxlength="64" inputmode="numeric" placeholder="Skanerlang"')}<button type="button" class="btn" data-act="code-make">Yasash</button></div>`)}
        </div>
        <div class="three">
          ${field('Rangi', UI.textInput('color', value('color'), 'maxlength="60"'))}
          ${field("O'lchami", UI.textInput('size', value('size'), 'maxlength="60"'))}
          ${field('Ishlab chiqaruvchi', UI.textInput('brand', value('brand'), 'maxlength="60"'))}
        </div>
        ${field('Tavsif', UI.textArea('note', value('note'), 'maxlength="500" placeholder="Ixtiyoriy"'))}`,
      foot: html`
        ${old ? '' : html`<button type="button" class="btn" data-act="save-more">Saqlab, yana qo'shish</button>`}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      live: { photos: photoList },
      actions: {
        'save-more': (el, dlg) => { again = true; dlg.submit(); },
        'photo-remove': (el, dlg) => { photos.splice(Number(el.dataset.id), 1); dlg.refresh(); },
        'sku-make': (el, dlg) => { dlg.form.elements.sku.value = Goods.nextSku(App.state, dlg.values().category); },
        'code-make': (el, dlg) => { dlg.form.elements.barcode.value = Goods.nextBarcode(App.state); },
      },
      onInput: (el, dlg) => sync(dlg),
      onSubmit: async (values) => {
        const more = again;
        again = false;
        const { product } = await App.commit((s) => Core.saveProduct(s, { ...values, id, photos }));
        toast(old ? 'Saqlandi' : `${product.name} qo'shildi`);
        if (more) setTimeout(() => App.forms.product({ category: product.category }), 0);
        else if (onSaved) onSaved(product);
      },
      focus: name ? '#f-cost' : '#f-name',
    });
    self.addPhotos = async (files) => {
      for (const file of [...files].slice(0, Core.MAX_PHOTOS - photos.length)) photos.push(await UI.shrinkImage(file));
      self.refresh();
    };
    sync(self);
  };

  // Bitta tovarni sanash. Ko'p tovar uchun — Inventarizatsiya.
  App.forms.count = (id) => {
    const p = App.state.products.get(id);
    const left = Core.stockOf(App.state, id);
    UI.dialog({
      title: 'Qoldiqni sanash', size: 'narrow',
      body: html`
        <p>${p.name}: dasturda <b>${Fmt.qty(left)} ${p.unit}</b></p>
        ${field(`Aslida nechta bor, ${p.unit}`, UI.qtyInput('qty', null, 'placeholder="0"'), "Farqi tarixga yozib qo'yiladi")}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      onSubmit: async (values) => {
        await App.commit((s) => Core.stockCount(s, { ...values, productId: id }));
        toast(`${p.name}: endi ${Fmt.qty(Core.stockOf(App.state, id))} ${p.unit}`);
      },
      focus: '#f-qty',
    });
  };

  // ---------- Tovar sahifasi ----------

  const card = { tab: 'moves', photo: 0, limit: 50 };

  const MOVES = { opening: "Boshlang'ich qoldiq", in: 'Kirim', out: 'Hisobdan chiqarildi', back: 'Yetkazib beruvchiga qaytdi', count: 'Sanash farqi', sale: 'Sotuv', return: 'Mijoz qaytardi' };
  function moveTitle(move) {
    if (move.saleId) return html`<button type="button" class="link" data-act="sale-open" data-id="${move.saleId}">${MOVES[move.type]} №${App.state.sales.get(move.saleId).no}</button>`;
    if (move.docId) return html`<a class="link" href="#hujjat-${move.docId}">${Goods.titleOf(App.state.docs.get(move.docId))}</a>`;
    return MOVES[move.type];
  }

  const movesTable = (p) => {
    const { state } = App;
    const moves = state.stockMoves.filter((m) => m.productId === p.id);
    let left = 0;
    const rows = moves.map((move) => { left = Core.round3(left + move.qty); return { move, left }; }).reverse();
    if (rows.length === 0) return html`<p class="mute">Hali harakat bo'lmagan.</p>`;
    const gone = ({ move }) => state.reversed.has(move.id) || Boolean(move.reversalOf);
    return html`${UI.table([
      { label: 'Vaqti', view: ({ move }) => `${Fmt.dateLong(move.day)}, ${Fmt.time(move.ts)}`, cls: 'nowrap' },
      { label: 'Amal', role: 'main', view: ({ move }) => html`${move.reversalOf ? 'Bekor qilindi: ' : ''}${moveTitle(move)}${state.reversed.has(move.id) ? html` <span class="badge">bekor qilingan</span>` : ''}` },
      { label: 'Izoh', role: 'wide-cell', view: ({ move }) => [move.reason, move.note].filter(Boolean).join(', ') },
      { label: 'Miqdor', as: 'qty', role: 'sum', view: ({ move }) => html`<b class="${move.qty > 0 ? 'ok' : 'bad'}">${move.qty > 0 ? '+' : ''}${Fmt.qty(move.qty)} ${p.unit}</b>` },
      { label: 'Keyin qoldi', as: 'qty', get: (r) => r.left },
      { label: '', role: 'acts', view: ({ move }) => (Core.canCancelStock(state, move) ? html`<button type="button" class="link mute" data-act="stock-cancel" data-id="${move.id}">Bekor qilish</button>` : '') },
    ], rows.slice(0, card.limit), { gone })}${UI.more(card, rows.length, 100)}`;
  };

  const priceTable = (p) => {
    const rows = Goods.priceHistory(App.state, p.id);
    if (rows.length === 0) return html`<p class="mute">Sotuv narxi hali o'zgarmagan.</p>`;
    return UI.table([
      { label: 'Vaqti', view: (r) => `${Fmt.dateLong(r.day)}, ${Fmt.time(r.ts)}`, cls: 'nowrap' },
      { label: 'Qanday', role: 'main', view: (r) => (r.doc.auto ? 'Tovar oynasida' : html`<a class="link" href="#hujjat-${r.doc.id}">${Goods.titleOf(r.doc)}</a>`) },
      { label: 'Eski narx', as: 'money', get: (r) => r.old },
      { label: 'Yangi narx', as: 'money', role: 'sum', view: (r) => html`<b>${money(r.price)}</b>` },
      { label: 'Farqi', as: 'percent', view: (r) => UI.delta(r.price, r.old) },
    ], rows);
  };

  const salesOf = (p) => [...App.state.sales.values()].filter((s) => s.items.some((item) => item.productId === p.id)).reverse();
  function salesTable(p) {
    const sales = salesOf(p);
    if (sales.length === 0) return html`<p class="mute">Hali sotilmagan.</p>`;
    return html`${UI.table([
      { label: 'Chek', role: 'main', view: (s) => html`<button type="button" class="link" data-act="sale-open" data-id="${s.id}">№${s.no}</button>` },
      { label: 'Vaqti', view: (s) => `${Fmt.dateLong(s.day)}, ${Fmt.time(s.ts)}`, cls: 'nowrap' },
      { label: 'Mijoz', view: (s) => (s.customerId ? html`<a class="link" href="#mijoz-${s.customerId}">${App.state.customers.get(s.customerId).name}</a>` : 'Oddiy xaridor') },
      { label: 'Soni', as: 'qty', view: (s) => `${Fmt.qty(Core.round3(Core.sum(s.items.filter((i) => i.productId === p.id), (i) => i.qty)))} ${p.unit}` },
      { label: 'Summa', as: 'money', role: 'sum', view: (s) => html`<b>${money(Core.sum(s.items.filter((i) => i.productId === p.id), (i) => i.sum))}</b>` },
    ], sales.slice(0, card.limit))}${UI.more(card, sales.length, 100)}`;
  }

  const owing = (p) => Core.openDebts(App.state).flatMap((row) => row.goods.filter((g) => g.productId === p.id).map((g) => ({ row, qty: g.qty })));
  const debtTable = (p) => {
    const rows = owing(p);
    if (rows.length === 0) return html`<p class="mute">Qarzga berilgani yo'q.</p>`;
    return UI.table([
      { label: 'Mijoz', role: 'main', view: ({ row }) => html`<a class="link" href="#mijoz-${row.customer.id}">${row.customer.name}</a>` },
      { label: 'Olgan sanasi', view: ({ row }) => Fmt.dateLong(row.day) },
      { label: 'Soni', as: 'qty', get: (r) => r.qty, unit: () => p.unit },
      { label: 'Qaytarishi kerak', view: ({ row }) => UI.dueBadge(row.dueDay) },
      { label: 'Chekdagi qarz', as: 'money', role: 'sum', view: ({ row }) => html`<b class="debt">${money(row.left)}</b>` },
    ], rows);
  };

  const TABS = [['moves', 'Kirim-chiqim tarixi', movesTable], ['sales', 'Sotuvlari', salesTable], ['price', 'Narx tarixi', priceTable], ['debt', 'Qarzga berilgani', debtTable]];

  App.pages.tovar = {
    title: 'Tovar',
    parent: 'katalog',
    view: card,
    render(id) {
      const { state } = App;
      const p = state.products.get(id);
      if (!p) return html`<div class="page-head"><h1>Tovar topilmadi</h1></div><p><a class="link" href="#katalog">Katalogga qaytish</a></p>`;
      const service = Core.isService(p);
      const today = Fmt.dayKey();
      const month = Stats.productRows(state, Fmt.addDays(today, -29), today).find((r) => r.product.id === id);
      const photos = Core.photosOf(state, p);
      const shown = photos[card.photo] || photos[0];
      const supplier = p.supplierId && state.suppliers.get(p.supplierId);
      const debt = Core.sum(owing(p), (r) => r.qty);
      const info = [
        ['Turi', p.category], ['Artikul', p.sku], ['Rangi', p.color], ["O'lchami", p.size], ['Ishlab chiqaruvchi', p.brand],
        ['Kam qoldi chegarasi', p.minQty ? `${Fmt.qty(p.minQty)} ${p.unit}` : ''], ['Tavsif', p.note],
      ].filter(([, text]) => text);
      return html`
        <a class="link back" href="#katalog">${icon('left', 18)} Katalog</a>
        <div class="page-head">
          <div class="who">${photos.length ? '' : UI.thumb(state, p, 'big')}<div><h1>${p.name}${p.archived ? html` <span class="badge">nofaol</span>` : ''}</h1><p class="mute">${detailsOf(p) || (service ? 'Xizmat' : 'Tovar')}</p></div></div>
          ${p.archived ? html`<button type="button" class="btn primary" data-act="product-restore" data-id="${id}">Faollashtirish</button>` : html`
            <div class="btn-row">
              ${service ? '' : html`
                <button type="button" class="btn primary" data-act="doc-new" data-type="in" data-id="${id}">${icon('truck', 18)} Kirim</button>
                <button type="button" class="btn" data-act="product-count" data-id="${id}">${icon('clip', 18)} Sanash</button>
                <button type="button" class="btn" data-act="labels" data-id="${id}">${icon('tag', 18)} Narx yorlig'i</button>`}
              <button type="button" class="btn" data-act="product-edit" data-id="${id}">${icon('edit', 18)} Tahrirlash</button>
            </div>`}
        </div>
        ${UI.stats([
          service ? null : { label: 'Omborda', value: Fmt.qty(Core.stockOf(state, id)), unit: p.unit, tone: Core.stockOf(state, id) <= 0 ? 'bad' : Core.stockOf(state, id) <= p.minQty ? 'debt' : '', note: debt ? `qarzga berilgani ${Fmt.qty(debt)} ${p.unit}` : '' },
          { label: 'Sotuv narxi', value: money(p.price) },
          { label: 'Kelish narxi', value: p.cost ? money(p.cost) : '—', note: p.cost ? `ustama ${UI.percent(markupOf(p))}` : 'yozilmagan' },
          { label: '30 kunda sotildi', value: Fmt.qty(month ? month.qty : 0), unit: p.unit, note: month && month.enough !== null ? `qoldiq ${month.enough} kunga yetadi` : '' },
        ])}
        <div class="item">
          <div class="stack">
            ${shown ? html`<section class="card gallery"><img src="${shown.data}" alt="${p.name}">
              ${photos.length > 1 ? html`<ul>${photos.map((photo, i) => html`<li><button type="button" data-act="view-set" data-key="photo" data-value="${i}" aria-pressed="${String(photo === shown)}" aria-label="${i + 1}-rasm"><img src="${photo.thumb}" alt=""></button></li>`)}</ul>` : ''}</section>` : ''}
            <section class="card"><h2>Ma'lumot</h2>
              <dl class="sums">${info.map(([label, text]) => html`<div><dt class="mute">${label}</dt><dd class="text">${text}</dd></div>`)}
                ${supplier ? html`<div><dt class="mute">Yetkazib beruvchi</dt><dd class="text"><a class="link" href="#yetkazuvchi-${supplier.id}">${supplier.name}</a></dd></div>` : ''}
                <div><dt class="mute">Shtrix-kod</dt><dd class="text">${p.barcode ? html`<span class="code">${raw(Code.svg(p.barcode))}<span>${p.barcode}</span></span>` : "yo'q"}</dd></div>
              </dl>
              ${p.archived ? '' : html`<div class="btn-row">
                <button type="button" class="btn small" data-act="product-copy" data-id="${id}">${icon('copy', 18)} O'xshash tovar</button>
                <button type="button" class="btn small ghost-bad" data-act="product-archive" data-id="${id}">${icon('trash', 18)} Nofaol qilish</button></div>`}
            </section>
          </div>
          <section class="card">${UI.tabs('tab', TABS.filter(([key]) => !service || key !== 'moves').map(([key, label]) => [key, label]), service && card.tab === 'moves' ? 'sales' : card.tab, 'page-tabs')}
            ${TABS.find(([key]) => key === (service && card.tab === 'moves' ? 'sales' : card.tab))[2](p)}</section>
        </div>`;
    },
  };

  // ---------- Excel'dan yuklash ----------

  // onDone berilsa (Kirim hujjati), soni ombor qoldig'iga emas, hujjat qatorlariga tushadi
  App.forms.importGoods = ({ onDone } = {}) => {
    let rows = null;
    const read = (self, load) => App.attempt(async () => {
      try { rows = Goods.readTable(App.state, await load()); self.error(''); } catch (err) { rows = null; self.error(UI.errorText(err)); }
      self.refresh();
    });
    const good = () => rows.filter((r) => !r.error);
    const source = () => (rows ? '' : html`
      <p>Birinchi qatorda ustun nomlari bo'lsin: <b>Nomi</b>, <b>Soni</b>, <b>Kelish narxi</b>, <b>Sotuv narxi</b>. Turi, artikul, shtrix-kod, o'lchov, rangi va o'lchami ham bo'lishi mumkin.</p>
      <div class="btn-row">
        <label class="btn primary">${icon('upload', 18)} Fayl tanlash<input type="file" accept=".xlsx,.xls,.csv" data-act-change="import-file" class="hidden-file"></label>
        <button type="button" class="btn only-local" data-act="import-sample">${icon('download', 18)} Namuna fayl</button>
      </div>
      ${field("Yoki Excel'dan nusxalab, shu yerga qo'ying", UI.textArea('paste', '', `placeholder="${Phone.here ? "Jadvalni belgilab, nusxa oling va shu yerga qo'ying" : 'Jadvalni belgilang, Ctrl+C, keyin shu yerda Ctrl+V'}"`))}`);
    const result = () => {
      if (!rows) return '';
      const bad = rows.length - good().length;
      const known = good().filter((r) => r.product).length;
      return html`
        <p><b>${rows.length}</b> ta qator o'qildi: ${good().length - known} ta yangi tovar${known ? `, ${known} tasi katalogda bor` : ''}${bad ? html`, <span class="bad">${bad} tasida xato bor, ular yuklanmaydi</span>` : ''}.</p>
        ${known ? html`${UI.check('update', "Katalogda bor tovarlarning narxi va ma'lumoti ham yangilansin")}${onDone ? '' : html`<p class="mute">Ularning soniga tegilmaydi: soni Kirim yoki Inventarizatsiya orqali o'zgaradi.</p>`}` : ''}
        ${UI.table([
          { label: 'Nomi', role: 'main', view: (r) => html`${r.input.name || '—'}${r.error ? html`<small class="bad">${r.line}-qator: ${r.error}</small>` : r.input.category ? html`<small>${r.input.category}</small>` : ''}` },
          { label: 'Soni', as: 'qty', get: (r) => r.input.qty ?? null },
          { label: 'Kelish', as: 'money', get: (r) => r.input.cost ?? null },
          { label: 'Sotuv', as: 'money', get: (r) => r.input.price ?? null },
          { label: '', role: 'sum', view: (r) => html`<span class="badge ${r.error ? 'bad' : r.product ? '' : 'ok'}">${r.error ? 'xato' : r.product ? 'bor' : 'yangi'}</span>` },
        ], [...rows].sort((a, b) => Boolean(b.error) - Boolean(a.error)).slice(0, 100))}
        ${rows.length > 100 ? html`<p class="mute">Birinchi 100 tasi ko'rsatildi.</p>` : ''}
        <button type="button" class="link" data-act="import-again">Boshqa fayl tanlash</button>`;
    };
    const self = UI.dialog({
      title: "Excel'dan yuklash", size: 'wide',
      body: html`<div data-live="source"></div><div data-live="result"></div>`,
      foot: html`<button type="submit" class="btn primary wide"><span data-live="button"></span></button>`,
      live: { source, result, button: () => (rows ? `${good().length} ta tovarni yuklash` : 'Yuklash') },
      actions: {
        'import-again': (el, dlg) => { rows = null; dlg.refresh(); },
        'import-sample': () => App.attempt(async () => UI.fileSaved(await UI.saveFile('Tovarlar namunasi.xlsx', Xlsx.build({
          name: 'Tovarlar', head: ['Nomi', 'Turi', 'Soni', "O'lchov", 'Kelish narxi', 'Sotuv narxi', 'Artikul', 'Shtrix-kod', 'Rangi', "O'lchami"],
          rows: [['Stul Milano', 'Stullar', 20, 'dona', 290000, 420000, 'STU-0001', '', "Yong'oq", ''], ['Mebel mato', 'Mato', 35.5, 'metr', 65000, 98000, '', '', 'Pushti', '']],
        })), 'Namuna fayl saqlandi', { title: 'Namuna fayl tayyor', text: "Shu jadvalni o'z tovarlaringiz bilan to'ldirib, keyin shu yerdan yuklang." })),
      },
      onInput: (el, dlg) => { if (el.name === 'paste' && el.value.trim()) read(dlg, () => Xlsx.readText(el.value)); },
      onSubmit: async ({ update }) => {
        if (!rows) throw new Core.UserError('Avval faylni tanlang');
        if (good().length === 0) throw new Core.UserError("Yuklanadigan tovar yo'q: hamma qatorda xato bor");
        const { done } = await App.commit((s) => Goods.importRows(s, rows, { update, stock: !onDone }));
        const fresh = done.filter((d) => d.isNew).length;
        toast([fresh ? `${fresh} ta yangi tovar qo'shildi` : '', done.length - fresh ? `${done.length - fresh} tasi avvaldan bor` : ''].filter(Boolean).join(', '));
        if (onDone) onDone(done);
      },
    });
    self.readFile = (file) => read(self, () => Xlsx.read(file));
  };

  // ---------- Narx yorlig'i ----------

  // items: [{ productId, qty }] — har bir tovardan nechta yorliq
  App.forms.labels = (items) => {
    const { state } = App;
    const saved = { size: '58x40', shop: true, price: true, code: true, ...Core.flagsOf(state).labels };
    const list = items.map((item) => ({ ...item, product: state.products.get(item.productId) }));
    const byStock = list.some((r) => !Core.isService(r.product) && Core.stockOf(state, r.productId) > 1);
    list.forEach((r, i) => { r.name = `n${i}`; });
    const sum = (values) => Core.sum(list, (r) => Math.round(values[r.name] || 0));
    const sync = (self) => { self.el.querySelector('.label-total').textContent = `Jami ${sum(self.values())} ta yorliq`; };
    const self = UI.dialog({
      title: "Narx yorlig'i", size: 'drawer',
      body: html`
        ${field("Yorliq o'lchami", UI.select('size', Print.LABELS.map(([key, label]) => [key, label]), saved.size))}
        ${UI.check('shop', "Do'kon nomi", saved.shop)}${UI.check('price', 'Narxi', saved.price)}${UI.check('code', 'Shtrix-kod', saved.code)}
        ${list.some((r) => !r.product.barcode) ? UI.check('make', "Shtrix-kodi yo'q tovarlarga yangi kod berilsin", true) : ''}
        <h3>Nechtadan</h3>
        ${byStock ? html`<div class="chips"><button type="button" data-act="labels-count" data-id="1">1 tadan</button><button type="button" data-act="labels-count" data-id="stock">Qoldiq bo'yicha</button></div>` : ''}
        <ul class="return-list">${list.map((r) => html`<li><label for="f-${r.name}"><strong>${r.product.name}</strong><small>${money(r.product.price)}${r.product.barcode ? ` · ${r.product.barcode}` : ''}</small></label>${UI.qtyInput(r.name, Math.max(1, Math.round(r.qty)))}</li>`)}</ul>`,
      foot: html`<p class="label-total mute"></p><button type="submit" class="btn primary">${icon('print')} Chop etish</button>`,
      actions: {
        'labels-count': (el, dlg) => {
          for (const r of list) dlg.form.elements[r.name].value = el.dataset.id === '1' ? '1' : String(Math.max(0, Math.round(Core.stockOf(App.state, r.productId))));
          sync(dlg);
        },
      },
      onInput: (el, dlg) => sync(dlg),
      onSubmit: async (values) => {
        const count = sum(values);
        if (count < 1) throw new Core.UserError('Nechta yorliq kerakligini yozing');
        if (count > 2000) throw new Core.UserError("Bir martada ko'pi bilan 2000 ta yorliq chiqadi");
        if (values.code && values.make) await App.commit((s) => Goods.fillBarcodes(s, list.map((r) => r.productId)));
        const { size, shop, price, code } = values;
        await App.commit((s) => Core.saveMeta(s, 'flags', { labels: { size, shop, price, code } }));
        Print.labels(App.state, list.map((r) => ({ product: App.state.products.get(r.productId), qty: Math.round(values[r.name] || 0) })), { size, shop, price, code });
      },
    });
    sync(self);
  };

  // ---------- Amallar ----------

  Object.assign(App.changes, {
    'photo-add': (el, self) => {
      const files = [...el.files];
      self.addPhotos(files).catch((err) => self.error(UI.errorText(err)));
    },
    'import-file': (el, self) => { if (el.files[0]) self.readFile(el.files[0]); },
  });

  Object.assign(App.actions, {
    'product-edit': (el) => App.forms.product({ id: el.dataset.id }),
    'product-copy': (el) => App.forms.product({ copyOf: el.dataset.id, onSaved: (p) => App.go(`tovar-${p.id}`) }),
    'product-count': (el) => App.forms.count(el.dataset.id),
    'product-archive': (el) => App.attempt(async () => {
      const p = App.state.products.get(el.dataset.id);
      const ok = await UI.ask({ title: 'Nofaol qilish', text: `${p.name} sotuvda va katalogda ko'rinmaydi. Eski sotuvlar va hisobotlarda qoladi, istalgan payt qayta faollashtirasiz.`, ok: 'Nofaol qilish', danger: true });
      if (!ok) return;
      await App.commit((s) => Core.archiveProduct(s, p.id));
      App.go('katalog');
      toast('Tovar nofaol qilindi');
    }),
    'product-restore': (el) => App.attempt(async () => { await App.commit((s) => Core.restoreProduct(s, el.dataset.id)); toast('Tovar yana sotuvda'); }),
    'stock-cancel': (el) => App.attempt(async () => {
      const move = App.state.stockMoves.find((m) => m.id === el.dataset.id);
      const p = App.state.products.get(move.productId);
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${p.name}, ${MOVES[move.type].toLowerCase()} ${Fmt.qty(move.qty)} ${p.unit}: qoldiq avvalgi holatga qaytadi.`,
      });
      if (!ok) return;
      await App.commit((s) => Core.cancelStockMove(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
    'catalog-low': () => { Object.assign(view, { show: 'low', q: '', cat: '', supplier: '' }); App.go('katalog'); },
    bulk: (el) => BULK[el.dataset.id]([...picked]),
    import: () => App.forms.importGoods(),
    labels: (el) => App.forms.labels([{ productId: el.dataset.id, qty: 1 }]),
  });
})();
