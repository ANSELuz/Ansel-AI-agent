// Tovar hujjatlari: kirim, inventarizatsiya, qayta baholash, hisobdan chiqarish.
//
// Tugallanmagan hujjat (qoralama) shu yerda ishchi nusxada turadi va yozilgan sari o'zi saqlanib boradi:
// sahifadan chiqib ketilsa yoki kompyuter o'chsa ham, qolgan joyidan davom ettiriladi.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;

  const KINDS = {
    in: { page: 'kirim', title: 'Kirim', add: 'Yangi kirim', finish: 'Kirimni yakunlash', done: "Tovar omborga qo'shildi", none: "Hali kirim yo'q. Yangi tovar kelganda shu yerda hujjat oching: soni omborga qo'shiladi, puli hisobga olinadi." },
    count: { page: 'inventarizatsiya', title: 'Inventarizatsiya', add: 'Yangi inventarizatsiya', finish: 'Sanashni yakunlash', done: "Qoldiqlar to'g'rilandi", none: "Hali inventarizatsiya o'tkazilmagan. Do'kondagi tovarni sanab chiqing, dastur kam va ortiqcha chiqqanini ko'rsatadi." },
    price: { page: 'narxlar', title: 'Qayta baholash', add: "Narxlarni o'zgartirish", finish: 'Yangi narxlarni saqlash', done: "Narxlar o'zgardi", none: "Hali narxlar o'zgartirilmagan. Ko'p tovar narxini birdaniga foizga yoki summaga o'zgartirsangiz, tarixi shu yerda qoladi." },
    out: { page: 'chiqim', title: 'Hisobdan chiqarish', add: 'Yangi hujjat', finish: 'Hisobdan chiqarish', done: 'Tovar hisobdan chiqarildi', none: "Singan, yo'qolgan yoki yetkazib beruvchiga qaytarilgan tovarlar shu yerda hisobdan chiqariladi." },
  };
  const STATUS = { draft: ['warn', 'qoralama'], done: ['ok', 'yakunlangan'], canceled: ['', 'bekor qilingan'] };
  const badge = (doc) => html`<span class="badge ${STATUS[doc.status][0]}">${STATUS[doc.status][1]}</span>`;
  const productOf = (line) => App.state.products.get(line.productId);
  const leftOf = (p) => Core.stockOf(App.state, p.id);
  const supplierOf = (doc) => (doc.supplierId ? App.state.suppliers.get(doc.supplierId) : null);

  const totalOf = (doc) => doc.total ?? Core.sum(doc.lines, (l) => Core.lineSum(l.qty || 0, l.cost ?? productOf(l).cost));
  function unitsText(lines, name = 'qty') {
    const units = new Map();
    for (const line of lines) units.set(productOf(line).unit, Core.round3((units.get(productOf(line).unit) || 0) + (line[name] || 0)));
    return [...units].filter(([, n]) => n).map(([unit, n]) => `${Fmt.qty(n)} ${unit}`).join(', ');
  }

  // ---------- Ro'yxatlar ----------

  const dateCell = (doc) => `${Fmt.dateLong(Goods.dayOf(doc))}, ${Fmt.time(doc.doneAt || doc.ts)}`;
  const base = (doc) => html`<a class="link" href="#hujjat-${doc.id}">${Goods.titleOf(doc)}</a> ${doc.status === 'done' ? '' : badge(doc)}${doc.auto ? html`<small>tovar oynasida, ${productOf(doc.lines[0]).name}</small>` : doc.note ? html`<small>${doc.note}</small>` : ''}`;
  const COLS = {
    in: [
      { label: 'Yetkazib beruvchi', get: (d) => (supplierOf(d) ? supplierOf(d).name : d.supplier || ''), view: (d) => (supplierOf(d) ? html`<a class="link" href="#yetkazuvchi-${d.supplierId}">${supplierOf(d).name}</a>` : d.supplier || UI.nil) },
      { label: 'Tovarlar', get: (d) => unitsText(d.lines), view: (d) => `${d.lines.length} xil, ${unitsText(d.lines) || '0'}`, opt: true },
      { label: "To'landi", as: 'money', get: (d) => (d.status === 'done' ? d.paid : null) },
      { label: 'Summa', as: 'money', role: 'sum', get: totalOf, view: (d) => html`<b>${money(totalOf(d))}</b>` },
    ],
    out: [
      { label: 'Sababi', get: (d) => d.reason, view: (d) => html`${d.reason || UI.nil}${supplierOf(d) ? html`<small>${supplierOf(d).name}</small>` : ''}` },
      { label: 'Tovarlar', role: 'wide-cell', get: (d) => d.lines.map((l) => `${productOf(l).name} × ${Fmt.qty(l.qty || 0)}`).join(', '), view: (d) => html`${d.lines.slice(0, 3).map((l) => `${productOf(l).name} × ${Fmt.qty(l.qty || 0)}`).join(', ')}${d.lines.length > 3 ? ` va yana ${d.lines.length - 3} xil` : ''}` },
      { label: 'Summa, kelish narxida', as: 'money', role: 'sum', get: totalOf, view: (d) => html`<b>${money(totalOf(d))}</b>` },
    ],
    count: [
      { label: 'Nima sanaldi', get: (d) => d.category || 'Hamma tovar' },
      { label: 'Sanalgan', as: 'count', get: (d) => d.lines.length, view: (d) => `${d.lines.length} xil` },
      { label: 'Kam chiqdi', as: 'money', get: (d) => d.short ?? null, view: (d) => (d.short ? html`<b class="bad">−${money(d.short)}</b>` : d.status === 'done' ? '0' : UI.nil) },
      { label: 'Ortiqcha chiqdi', as: 'money', role: 'sum', get: (d) => d.extra ?? null, view: (d) => (d.extra ? html`<b class="ok">+${money(d.extra)}</b>` : d.status === 'done' ? '0' : UI.nil) },
    ],
    price: [
      { label: 'Tovarlar', as: 'count', role: 'sum', get: (d) => d.lines.length, view: (d) => `${d.lines.length} ta tovar` },
    ],
  };
  const listCols = (type) => [
    { label: 'Hujjat', role: 'main', get: Goods.titleOf, view: base },
    { label: 'Sanasi', get: Goods.dayOf, as: 'day', view: dateCell, cls: 'nowrap' },
    ...COLS[type],
    ...(App.state.sellers.size ? [{ label: 'Xodim', get: (d) => App.sellerName(d.by), opt: true }] : []),
    { label: 'Holati', get: (d) => STATUS[d.status][1], screen: false },
  ];

  const SUMMARY = {
    in: () => {
      const month = Fmt.dayKey().slice(0, 7);
      const docs = Goods.docsOf(App.state, 'in').filter((d) => d.status === 'done' && d.doneDay.startsWith(month));
      const owed = Goods.totalSupplierDebt(App.state);
      return UI.stats([
        { label: 'Shu oyda keldi', value: money(Core.sum(docs, (d) => d.total)), note: `${docs.length} ta kirim` },
        { label: 'Shundan to\'landi', value: money(Core.sum(docs, (d) => d.paid)) },
        { label: 'Yetkazib beruvchilarga qarzimiz', value: money(owed), tone: owed > 0 ? 'debt' : 'plain', href: 'yetkazuvchilar' },
      ]);
    },
  };

  for (const [type, kind] of Object.entries(KINDS)) {
    const view = { q: '', show: 'all', limit: 100 };
    const found = () => {
      const words = Fmt.key(view.q).split(' ').filter(Boolean);
      return Goods.docsOf(App.state, type).filter((d) => {
        const text = Fmt.key(`${Goods.titleOf(d)} ${d.no} ${d.note} ${d.reason} ${supplierOf(d) ? supplierOf(d).name : ''} ${d.lines.map((l) => productOf(l).name).join(' ')}`);
        return words.every((word) => text.includes(word));
      });
    };
    const list = () => {
      const all = found();
      const rows = all.filter((d) => view.show === 'all' || d.status === view.show);
      if (Goods.docsOf(App.state, type).length === 0) return html`<section class="card">${UI.empty(kind.none, html`<button type="button" class="btn primary" data-act="doc-new" data-type="${type}">${icon('plus')} ${kind.add}</button>`)}</section>`;
      const chips = [['all', 'Hammasi'], ['draft', 'Qoralama'], ['done', 'Yakunlangan'], ['canceled', 'Bekor qilingan']]
        .map(([key, label]) => [key, label, key === 'all' ? all.length : all.filter((d) => d.status === key).length]).filter(([key, , n]) => key === 'all' || n || view.show === key);
      return html`${UI.chips('show', chips, view.show)}
        <section class="card">${rows.length ? html`${UI.table(listCols(type), rows, { limit: view.limit, gone: (d) => d.status === 'canceled' })}${UI.more(view, rows.length, 100)}` : UI.empty('Bunday hujjat topilmadi.')}</section>`;
    };
    App.pages[kind.page] = {
      title: kind.title,
      view,
      live: { list },
      excel: () => [kind.title, listCols(type), found().filter((d) => view.show === 'all' || d.status === view.show)],
      render: () => html`
        <div class="page-head"><h1>${kind.title}</h1>
          <div class="btn-row">${Goods.docsOf(App.state, type).length ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn primary" data-act="doc-new" data-type="${type}">${icon('plus')} ${kind.add}</button></div></div>
        ${SUMMARY[type] ? SUMMARY[type]() : ''}
        <div class="toolbar">${UI.search('doc-search', 'q', view.q, type === 'in' ? 'Raqami, yetkazib beruvchi yoki tovar' : 'Raqami, tovar yoki izoh')}</div>
        <div data-live="list"></div>`,
    };
  }

  // ---------- Ishchi nusxa ----------

  // doc — tahrirdagi hujjat, saved — uning oxirgi saqlangan holati (hali saqlanmagan bo'lsa bo'sh)
  let work = null;
  const finder = { q: '', at: 0 };
  const view = { tab: 'all', limit: 100, way: 'markup', value: '', step: '1000' };
  let fresh = null; // oxirgi qo'shilgan tovar: qatori ajralib turadi

  function openDoc(id) {
    const saved = App.state.docs.get(id);
    if (saved && saved.status !== 'draft') return saved;
    const mine = work && work.doc.id === id && work.doc.lines.every((line) => App.state.products.has(line.productId))
      && (saved ? JSON.stringify(saved) === work.saved : !work.saved);
    if (mine) return work.doc;
    if (!saved) return null;
    work = { doc: structuredClone(saved), saved: JSON.stringify(saved), dirty: false, timer: 0 };
    return work.doc;
  }

  function changed() {
    work.dirty = true;
    clearTimeout(work.timer);
    work.timer = setTimeout(() => App.attempt(save), 600);
  }
  // Ekran qayta chizilmaydi: odam shu payt yozayotgan bo'ladi
  async function save() {
    const mine = work;
    if (!mine || !mine.dirty) return;
    clearTimeout(mine.timer);
    if (!mine.saved && mine.doc.lines.length === 0) return; // bo'sh hujjat ro'yxatda paydo bo'lmasin
    mine.dirty = false;
    try {
      await App.commit((state) => Goods.saveDraft(state, mine.doc), { quiet: true });
      mine.saved = JSON.stringify(App.state.docs.get(mine.doc.id));
      const note = document.querySelector('.saved-note');
      if (note) note.textContent = `Saqlandi, ${Fmt.time(Date.now())}`;
    } catch (err) {
      mine.dirty = true;
      throw err;
    }
  }

  const allowed = (type, p) => type === 'price' || !Core.isService(p);
  function newLine(type, p) {
    if (type === 'in') return { productId: p.id, qty: 1, cost: p.cost, price: p.price };
    if (type === 'price') return { productId: p.id, price: p.price };
    return { productId: p.id, qty: 1 };
  }

  App.newDoc = (type, productIds = [], fields = {}) => {
    const products = productIds.map((id) => App.state.products.get(id));
    const doc = Goods.newDoc(App.state, type, { ...fields, lines: products.map((p) => newLine(type, p)) });
    if (type === 'out' && !doc.reason) [doc.reason] = Goods.OUT_REASONS;
    if (work) App.attempt(save);
    work = { doc, saved: '', dirty: false, timer: 0 };
    Object.assign(finder, { q: '', at: 0 });
    Object.assign(view, { tab: 'all', limit: 100, value: '' });
    fresh = null;
    App.go(`hujjat-${doc.id}`);
    if (products.length) changed();
  };

  // ---------- Qator qo'shish ----------

  const lineOf = (id) => work.doc.lines.find((line) => line.productId === id);

  // add — skaner o'qiganda soni bittaga oshadi; ro'yxatdan tanlansa, kursor shu qatorga o'tadi
  function putLine(p, add) {
    const { doc } = work;
    let line = lineOf(p.id);
    if (doc.type === 'count') {
      if (!line) { line = { productId: p.id, expected: leftOf(p), counted: null }; doc.lines.unshift(line); }
      if (add) line.counted = Core.round3((line.counted || 0) + 1);
    } else if (line) {
      if (add && doc.type !== 'price') line.qty = Core.round3((line.qty || 0) + 1);
    } else {
      line = newLine(doc.type, p);
      doc.lines.unshift(line);
    }
    fresh = p.id;
    changed();
  }

  function pickProduct(id) {
    putLine(App.state.products.get(id), false);
    clearFinder();
    App.refresh('lines', 'totals');
    const cell = document.querySelector(`[data-line="${id}"] input[data-col]`);
    if (cell) { cell.focus(); cell.select(); }
  }

  function scanCode(code) {
    const { type } = work.doc;
    const p = Core.activeProducts(App.state).find((x) => x.barcode && x.barcode === code);
    if (!p || !allowed(type, p)) {
      toast(p ? `${p.name} — xizmat, ombori yo'q` : `Topilmadi: ${code}`, true);
      finder.q = code;
      document.getElementById('doc-find').value = code;
      App.refresh('suggest');
      return;
    }
    putLine(p, true);
    clearFinder();
    App.refresh('lines', 'totals');
  }

  function clearFinder() {
    Object.assign(finder, { q: '', at: 0 });
    const input = document.getElementById('doc-find');
    if (input) input.value = '';
    App.refresh('suggest');
  }

  function options() {
    const words = Fmt.key(finder.q).split(' ').filter(Boolean);
    if (words.length === 0) return [];
    return Core.activeProducts(App.state).filter((p) => { const text = App.productText(p); return allowed(work.doc.type, p) && words.every((word) => text.includes(word)); }).slice(0, 8);
  }
  function suggest() {
    if (!work || !finder.q.trim() || work.doc.type === 'count') return '';
    const list = options();
    return html`
      <ul class="suggest">
        ${list.map((p, i) => html`<li><button type="button" class="${i === finder.at ? 'on' : ''}" data-act="line-add" data-id="${p.id}">${UI.thumb(App.state, p)}<strong>${p.name}</strong><span>${lineOf(p.id) ? "qo'shilgan" : `${Fmt.qty(leftOf(p))} ${p.unit} · ${money(p.price)}`}</span></button></li>`)}
        ${work.doc.type === 'in' ? html`<li><button type="button" class="add" data-act="line-new">${icon('plus', 18)} Yangi tovar: <strong>${finder.q.trim()}</strong></button></li>` : list.length ? '' : html`<li><button type="button" disabled>Bunday tovar topilmadi</button></li>`}
      </ul>`;
  }

  // ---------- Qatorlar jadvali ----------

  const cell = (id, col, value, type) => html`<input type="text" inputmode="${type === 'money' ? 'numeric' : 'decimal'}" data-type="${type}" data-col="${col}" data-id="${id}" value="${value === null || value === undefined ? '' : type === 'money' ? money(value) : String(value).replace('.', ',')}" autocomplete="off">`;
  const markup = (cost, price) => (cost ? Math.round(((price - cost) / cost) * 1000) / 10 : null);
  const nameCell = (p, note) => App.goodsCell(p, note);
  const removeCell = (id) => html`<td class="acts"><button type="button" class="icon-btn" data-act="line-remove" data-id="${id}" aria-label="Qatorni olib tashlash">${icon('x', 18)}</button></td>`;
  const row = (id, content, cls = '') => html`<tr data-line="${id}" class="${id === fresh ? 'fresh' : ''} ${cls}">${content}</tr>`;

  const EDIT = {
    in: {
      head: html`<th>Tovar</th><th class="num">Soni</th><th class="num">Kelish narxi</th><th class="num">Ustama, %</th><th class="num">Sotuv narxi</th><th class="num">Summa</th><th></th>`,
      row: (line, p) => row(p.id, html`
        <td class="main">${nameCell(p, `omborda ${Fmt.qty(leftOf(p))} ${p.unit}`)}</td>
        <td class="num slim" data-l="Soni">${cell(p.id, 'qty', line.qty, 'qty')}</td>
        <td class="num" data-l="Kelish narxi">${cell(p.id, 'cost', line.cost, 'money')}</td>
        <td class="num slim" data-l="Ustama, %">${cell(p.id, 'markup', markup(line.cost, line.price), 'qty')}</td>
        <td class="num" data-l="Sotuv narxi">${cell(p.id, 'price', line.price, 'money')}</td>
        <td class="num" data-l="Summa"><b data-sum>${money(Core.lineSum(line.qty || 0, line.cost || 0))}</b></td>${removeCell(p.id)}`),
    },
    out: {
      head: html`<th>Tovar</th><th class="num">Omborda</th><th class="num">Chiqadi</th><th class="num">Summa</th><th></th>`,
      row: (line, p) => row(p.id, html`
        <td class="main">${nameCell(p)}</td>
        <td class="num" data-l="Omborda">${Fmt.qty(leftOf(p))} ${p.unit}</td>
        <td class="num slim" data-l="Chiqadi">${cell(p.id, 'qty', line.qty, 'qty')}</td>
        <td class="num" data-l="Summa"><b data-sum>${money(Core.lineSum(line.qty || 0, p.cost))}</b></td>${removeCell(p.id)}`, (line.qty || 0) > leftOf(p) ? 'wrong' : ''),
    },
    price: {
      head: html`<th>Tovar</th><th class="num">Kelish narxi</th><th class="num">Hozirgi narx</th><th class="num">Yangi narx</th><th class="num">Farqi</th><th></th>`,
      row: (line, p) => row(p.id, html`
        <td class="main">${nameCell(p)}</td>
        <td class="num" data-l="Kelish narxi">${p.cost ? money(p.cost) : UI.nil}</td>
        <td class="num" data-l="Hozirgi narx">${money(p.price)}</td>
        <td class="num" data-l="Yangi narx">${cell(p.id, 'price', line.price, 'money')}</td>
        <td class="num" data-l="Farqi"><b data-sum>${priceDiff(line, p)}</b></td>${removeCell(p.id)}`),
    },
  };
  function priceDiff(line, p) {
    const diff = (line.price || 0) - p.price;
    return html`<span class="${diff > 0 ? 'ok' : diff < 0 ? 'bad' : 'mute'}">${diff > 0 ? '+' : ''}${money(diff)}</span>`;
  }

  // Inventarizatsiya: sanaladigan hamma tovar ro'yxatda, sanalgani hujjat qatoriga yoziladi
  const COUNT_TABS = {
    all: ['Hammasi', () => true],
    done: ['Sanalgan', (r) => r.counted !== null],
    left: ['Sanalmagan', (r) => r.counted === null],
    short: ['Kam', (r) => r.counted !== null && r.counted < r.expected],
    extra: ['Ortiqcha', (r) => r.counted !== null && r.counted > r.expected],
  };
  function countRows(doc) {
    const scope = Goods.countScope(App.state, doc.category);
    const inScope = new Set(scope.map((p) => p.id));
    const lines = new Map(doc.lines.map((line) => [line.productId, line]));
    const others = doc.lines.filter((line) => !inScope.has(line.productId)).map(productOf);
    return [...scope, ...others].map((p) => {
      const line = lines.get(p.id);
      const counted = line && line.counted !== null && line.counted !== undefined ? line.counted : null;
      return { p, counted, expected: counted === null ? leftOf(p) : line.expected };
    });
  }
  function countCells({ p, counted, expected }) {
    const diff = counted === null ? null : Core.round3(counted - expected);
    return html`${diff === null ? UI.nil : html`<b class="${diff < 0 ? 'bad' : diff > 0 ? 'ok' : 'mute'}">${diff > 0 ? '+' : ''}${Fmt.qty(diff)} ${p.unit}</b>${diff ? html`<small>${money(Core.lineSum(diff, p.cost))}</small>` : ''}`}`;
  }
  function countTable(doc) {
    const words = Fmt.key(finder.q).split(' ').filter(Boolean);
    const all = countRows(doc);
    if (all.length === 0) return UI.empty("Sanash uchun avval katalogga tovar qo'shing.", html`<a class="btn" href="#katalog">Katalog</a>`);
    const chips = Object.entries(COUNT_TABS).map(([key, [label, test]]) => [key, label, all.filter(test).length]);
    const rows = all.filter(COUNT_TABS[view.tab][1]).filter(({ p }) => words.every((word) => App.productText(p).includes(word)))
      .sort((a, b) => Number(b.p.id === fresh) - Number(a.p.id === fresh));
    return html`${UI.chips('tab', chips, view.tab)}
      ${rows.length ? html`<table class="table edit-table"><thead><tr><th>Tovar</th><th class="num">Dasturda</th><th class="num">Sanaldi</th><th class="num">Farqi</th></tr></thead>
        <tbody>${rows.slice(0, view.limit).map((r) => row(r.p.id, html`
          <td class="main">${nameCell(r.p, r.p.category)}</td>
          <td class="num" data-l="Dasturda">${Fmt.qty(r.expected)} ${r.p.unit}</td>
          <td class="num slim" data-l="Sanaldi">${cell(r.p.id, 'counted', r.counted, 'qty')}</td>
          <td class="num" data-l="Farqi" data-diff>${countCells(r)}</td>`))}</tbody></table>${UI.more(view, rows.length, 100)}` : UI.empty('Bunday tovar topilmadi.')}`;
  }

  function lines() {
    if (!work) return '';
    const { doc } = work;
    if (doc.type === 'count') return countTable(doc);
    if (doc.lines.length === 0) return UI.empty("Hujjat bo'sh. Tovarni yuqorida nomi bilan qidiring yoki skaner bilan o'qiting.");
    return html`<table class="table edit-table"><thead><tr>${EDIT[doc.type].head}</tr></thead><tbody>${doc.lines.slice(0, view.limit).map((line) => EDIT[doc.type].row(line, productOf(line)))}</tbody></table>${UI.more(view, doc.lines.length, 100)}`;
  }

  // Katakka yozilganda faqat shu qatorning hisoblanadigan joylari yangilanadi
  function setCell(el) {
    const { col, id } = el.dataset;
    const { doc } = work;
    const p = App.state.products.get(id);
    const tr = el.closest('tr');
    const value = el.dataset.type === 'money' ? Fmt.parseMoney(el.value) : Fmt.parseQty(el.value);
    const show = (name, next) => { tr.querySelector(`[data-col="${name}"]`).value = next === null ? '' : name === 'price' ? money(next) : String(next).replace('.', ','); };
    if (doc.type === 'count') {
      let line = lineOf(id);
      if (value === null) doc.lines = doc.lines.filter((l) => l.productId !== id);
      else {
        if (!line) { line = { productId: id, counted: null }; doc.lines.unshift(line); }
        if (line.counted === null) line.expected = leftOf(p); // qoldiq sanalgan paytdagisi bilan solishtiriladi
        line.counted = value;
      }
      tr.querySelector('[data-diff]').innerHTML = countCells({ p, counted: value, expected: line && value !== null ? line.expected : leftOf(p) });
    } else {
      const line = lineOf(id);
      if (col === 'markup') {
        const price = Goods.suggestPrice(line, 'markup', value, Number(view.step));
        if (price) { line.price = price; show('price', price); }
      } else line[col] = value;
      if (doc.type === 'in' && (col === 'cost' || col === 'price')) show('markup', markup(line.cost, line.price || 0));
      const sum = tr.querySelector('[data-sum]');
      if (doc.type === 'price') sum.innerHTML = priceDiff(line, p); else sum.textContent = money(Core.lineSum(line.qty || 0, line.cost ?? p.cost));
      if (doc.type === 'out') tr.classList.toggle('wrong', (value || 0) > leftOf(p));
    }
    changed();
    App.refresh('totals');
  }

  // ---------- Yon tomondagi hisob ----------

  const sumRow = (label, value, cls = '') => html`<div class="${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const paidOf = (doc) => Core.sum(Core.METHODS, (m) => (doc.pay && doc.pay[m]) || 0);

  const TOTALS = {
    in(doc) {
      const cost = Core.sum(doc.lines, (l) => Core.lineSum(l.qty || 0, l.cost || 0));
      const price = Core.sum(doc.lines, (l) => Core.lineSum(l.qty || 0, l.price || 0));
      const paid = paidOf(doc);
      const named = Boolean(doc.supplierId || (doc.supplier || '').trim());
      const rest = cost - paid;
      return html`
        <dl class="sums">
          ${sumRow('Tovar', doc.lines.length ? `${doc.lines.length} xil, ${unitsText(doc.lines) || '0'}` : '0')}
          ${sumRow('Sotuv narxida', money(price))}${sumRow('Kutilayotgan foyda', money(price - cost))}
          ${sumRow("To'lash kerak", som(cost), 'strong')}
          ${paid ? sumRow("Hozir to'lanadi", money(paid)) : ''}
          ${rest > 0 ? sumRow(named ? "Qarzimiz bo'lib yoziladi" : "To'lanmagan", money(rest), 'debt strong') : rest < 0 ? sumRow("Ortiqcha to'lov", money(-rest), 'bad strong') : ''}
        </dl>
        ${rest > 0 && !named && cost ? html`<p class="mute">Qarz yozilishi uchun yetkazib beruvchini kiriting.</p>` : ''}`;
    },
    out: (doc) => html`<dl class="sums">${sumRow('Tovar', doc.lines.length ? `${doc.lines.length} xil, ${unitsText(doc.lines)}` : '0')}${sumRow('Summa, kelish narxida', som(totalOf(doc)), 'strong')}</dl>`,
    price(doc) {
      const touched = doc.lines.filter((l) => l.price && l.price !== productOf(l).price);
      const change = Core.sum(touched, (l) => Core.lineSum(Core.isService(productOf(l)) ? 0 : leftOf(productOf(l)), l.price - productOf(l).price));
      return html`<dl class="sums">${sumRow('Hujjatdagi tovar', `${doc.lines.length} ta`)}${sumRow("Narxi o'zgaradi", `${touched.length} ta`, 'strong')}${sumRow("Do'kondagi tovar narxi", html`${change > 0 ? '+' : ''}${money(change)}`)}</dl>`;
    },
    count(doc) {
      const rows = countRows(doc);
      const done = rows.filter((r) => r.counted !== null);
      const value = (list) => Core.sum(list, (r) => Core.lineSum(Math.abs(r.counted - r.expected), r.p.cost));
      const [short, extra] = [value(done.filter(COUNT_TABS.short[1])), value(done.filter(COUNT_TABS.extra[1]))];
      return html`
        <p><b>${done.length}</b> <span class="mute">/ ${rows.length} xil tovar sanaldi</span></p>
        <div class="meter"><i style="width:${rows.length ? (done.length / rows.length) * 100 : 0}%"></i></div>
        <dl class="sums">${sumRow('Kam chiqdi', short ? `−${money(short)}` : '0', short ? 'bad' : '')}${sumRow('Ortiqcha chiqdi', extra ? `+${money(extra)}` : '0', extra ? 'ok' : '')}${sumRow('Farqi, kelish narxida', som(extra - short), 'strong')}</dl>`;
    },
  };
  const totals = () => (work ? TOTALS[work.doc.type](work.doc) : '');

  const supplierField = (doc) => html`${field('Yetkazib beruvchi', html`<input type="text" data-doc="supplier" value="${supplierOf(doc) ? supplierOf(doc).name : doc.supplier || ''}" list="suppliers" maxlength="120" placeholder="Kimdan keldi" autocomplete="off">`)}${UI.dataList('suppliers', Goods.activeSuppliers(App.state).map((s) => s.name))}`;
  const noteField = (doc) => field('Izoh', html`<input type="text" data-doc="note" value="${doc.note || ''}" maxlength="300" placeholder="Ixtiyoriy" autocomplete="off">`);
  const SIDE = {
    in: (doc) => html`
      ${supplierField(doc)}
      <div class="field"><span class="label">Hozir kassadan to'lanadi</span>
        <div class="three">${Core.METHODS.map((m) => html`<label class="field"><span class="mute">${Core.METHOD_LABELS[m]}</span><input type="text" inputmode="numeric" data-type="money" data-pay="${m}" value="${doc.pay && doc.pay[m] ? money(doc.pay[m]) : ''}" placeholder="0" autocomplete="off"></label>`)}</div>
        <small>Kassada: ${UI.byMethod(App.state.kassa)}</small></div>
      ${noteField(doc)}`,
    out: (doc) => html`
      ${field('Sababi', html`<select data-doc="reason">${Goods.OUT_REASONS.map((r) => html`<option value="${r}" ${raw(r === doc.reason ? 'selected' : '')}>${r}</option>`)}</select>`)}
      <div data-back ${raw(doc.reason === Goods.BACK ? '' : 'hidden')}>${supplierField(doc)}</div>${noteField(doc)}`,
    price: noteField,
    count: (doc) => html`
      ${field('Nima sanaladi', html`<select data-doc="category">${[['', 'Hamma tovar'], ...Core.categories(App.state).map((c) => [c, c])].map(([key, label]) => html`<option value="${key}" ${raw(key === (doc.category || '') ? 'selected' : '')}>${label}</option>`)}</select>`)}
      ${noteField(doc)}
      <p class="mute">Sanash davomida savdoni to'xtatish shart emas: har bir tovar o'zi sanalgan paytdagi qoldiq bilan solishtiriladi.</p>`,
  };

  // Hamma qator narxini birdaniga hisoblash
  const WAYS = [['markup', 'Kelish narxiga ustama, %'], ['percent', "Hozirgi narxni foizga, %"], ['sum', "Hozirgi narxni summaga, so'm"], ['fixed', "Hammasiga bitta narx, so'm"]];
  const priceBar = (type) => html`
    <div class="bar">
      ${type === 'price' ? field('Qanday hisoblansin', html`<select data-bar="way">${WAYS.map(([key, label]) => html`<option value="${key}" ${raw(key === view.way ? 'selected' : '')}>${label}</option>`)}</select>`) : ''}
      ${field(type === 'price' ? 'Qancha' : 'Hammasiga ustama, %', html`<input type="text" data-bar="value" value="${view.value}" placeholder="${type === 'price' ? "Masalan: 10 yoki -5" : 'Masalan: 40'}" autocomplete="off">`)}
      ${field('Yaxlitlash', html`<select data-bar="step">${['1', '100', '500', '1000', '5000', '10000'].map((n) => html`<option value="${n}" ${raw(n === view.step ? 'selected' : '')}>${n === '1' ? 'yaxlitlanmasin' : `${money(n)} gacha`}</option>`)}</select>`)}
      <button type="button" class="btn" data-act="lines-reprice">Hammasiga qo'llash</button>
    </div>`;

  function repriceAll() {
    const { doc } = work;
    const way = doc.type === 'in' ? 'markup' : view.way;
    const text = String(view.value).replace(/\s/g, '').replace(',', '.').replace('−', '-');
    const value = Number(text);
    if (!text || !Number.isFinite(value)) { toast('Avval qancha ekanini yozing', true); return; }
    if (doc.lines.length === 0) { toast("Avval tovar qo'shing", true); return; }
    let missed = 0;
    for (const line of doc.lines) {
      const p = productOf(line);
      const next = Goods.suggestPrice({ cost: line.cost ?? p.cost, price: p.price }, way, value, Number(view.step));
      if (next) line.price = next; else missed += 1;
    }
    changed();
    App.refresh('lines', 'totals');
    toast(missed ? `${missed} ta tovarning kelish narxi yo'q, ular o'zgarmadi` : "Narxlar hisoblandi, ko'rib chiqib saqlang", missed > 0);
  }

  // ---------- Qoralama sahifasi ----------

  const draftPage = (doc) => {
    const kind = KINDS[doc.type];
    const count = doc.type === 'count';
    return html`
      <a class="link back" href="#${kind.page}">${icon('left', 18)} ${kind.title}</a>
      <div class="page-head">
        <div><h1>${Goods.titleOf(doc)} ${badge(doc)}</h1><p class="mute saved-note">O'zi saqlanib boradi, keyin davom ettirsangiz ham bo'ladi</p></div>
        <div class="btn-row">
          ${count ? html`<button type="button" class="btn only-local" data-act="count-sheet">${icon('print', 18)} Sanash varag'i</button>` : ''}
          ${doc.type === 'in' ? html`<button type="button" class="btn" data-act="lines-import">${icon('upload', 18)} Excel'dan</button>` : ''}
          <button type="button" class="btn ghost-bad" data-act="doc-drop">${icon('trash', 18)} O'chirish</button>
        </div>
      </div>
      <div class="doc-grid">
        <section class="card">
          <div class="finder-row">
            <div class="finder">
              <div class="search">${icon('search')}<input type="search" id="doc-find" value="${finder.q}" placeholder="${count ? "Tovar nomi yoki skaner: har o'qiganda bittaga oshadi" : "Tovar qo'shish: nomi yoki shtrix-kodi"}" autocomplete="off" aria-label="Tovar qidirish"></div>
              <div data-live="suggest"></div>
            </div>
            ${doc.type === 'price' ? html`<select data-bar="category" aria-label="Turi bo'yicha qo'shish"><option value="">Turi bo'yicha qo'shish</option><option value="*">Hamma tovar</option>${Core.categories(App.state).map((c) => html`<option value="${c}">${c}</option>`)}</select>` : ''}
            ${doc.type === 'in' ? html`<button type="button" class="btn" data-act="line-new">${icon('plus', 18)} Yangi tovar</button>` : ''}
          </div>
          ${doc.type === 'in' || doc.type === 'price' ? priceBar(doc.type) : ''}
          <div data-live="lines"></div>
        </section>
        <section class="card doc-side">
          ${SIDE[doc.type](doc)}
          <hr><div data-live="totals"></div>
          <button type="button" class="btn primary big wide" data-act="doc-finish">${icon('check')} ${kind.finish}</button>
        </section>
      </div>`;
  };

  // ---------- Yakunlangan hujjat ----------

  const VIEW = {
    in: () => [
      { label: 'Soni', as: 'qty', get: (l) => l.qty, unit: (l) => productOf(l).unit },
      { label: 'Kelish narxi', as: 'money', get: (l) => l.cost },
      { label: 'Sotuv narxi', as: 'money', get: (l) => l.price, view: (l) => html`${money(l.price)}${l.oldPrice && l.oldPrice !== l.price ? html`<small>oldin ${money(l.oldPrice)}</small>` : ''}` },
      { label: 'Summa', as: 'money', role: 'sum', get: (l) => Core.lineSum(l.qty, l.cost) },
    ],
    out: () => [
      { label: 'Soni', as: 'qty', get: (l) => l.qty, unit: (l) => productOf(l).unit },
      { label: 'Kelish narxi', as: 'money', get: (l) => l.cost },
      { label: 'Summa', as: 'money', role: 'sum', get: (l) => Core.lineSum(l.qty, l.cost) },
    ],
    count: () => [
      { label: 'Dasturda', as: 'qty', get: (l) => l.expected, unit: (l) => productOf(l).unit },
      { label: 'Sanaldi', as: 'qty', get: (l) => l.counted, unit: (l) => productOf(l).unit },
      { label: 'Farqi', as: 'qty', role: 'sum', get: (l) => l.diff, view: (l) => (l.diff ? html`<b class="${l.diff < 0 ? 'bad' : 'ok'}">${l.diff > 0 ? '+' : ''}${Fmt.qty(l.diff)}</b>` : '0') },
      { label: 'Farq summasi', as: 'money', get: (l) => (l.diff ? Core.lineSum(l.diff, l.cost) : null) },
    ],
    price: () => [
      { label: 'Eski narx', as: 'money', get: (l) => l.old },
      { label: 'Yangi narx', as: 'money', role: 'sum', get: (l) => l.price },
      { label: 'Farqi', as: 'money', get: (l) => l.price - l.old, view: (l) => html`<b class="${l.price > l.old ? 'ok' : 'bad'}">${l.price > l.old ? '+' : ''}${money(l.price - l.old)}</b>` },
    ],
  };
  const viewCols = (doc) => [{ label: 'Tovar', role: 'main', get: (l) => productOf(l).name, view: (l) => App.goodsCell(productOf(l)) }, { label: 'Artikul', get: (l) => productOf(l).sku, screen: false }, { label: 'Shtrix-kod', get: (l) => productOf(l).barcode, screen: false }, ...VIEW[doc.type]()];
  const viewLines = (doc) => (doc.type === 'count' ? [...doc.lines].sort((a, b) => Number(b.diff !== 0) - Number(a.diff !== 0)) : doc.lines);

  function facts(doc) {
    if (doc.type === 'in') {
      return [
        { label: 'Kirim summasi', value: money(doc.total), note: `${doc.lines.length} xil, ${unitsText(doc.lines)}` },
        { label: "Kassadan to'landi", value: money(doc.paid), note: doc.paid ? Core.METHODS.filter((m) => doc.pay[m]).map((m) => `${Core.METHOD_LABELS[m]} ${money(doc.pay[m])}`).join(', ') : '' },
        doc.supplierId ? { label: 'Qarzga olindi', value: money(doc.total - doc.paid), tone: doc.total > doc.paid ? 'debt' : 'plain' } : null,
      ];
    }
    if (doc.type === 'out') return [{ label: 'Summa, kelish narxida', value: money(doc.total), note: unitsText(doc.lines) }, { label: 'Sababi', value: doc.reason, tone: 'plain' }];
    if (doc.type === 'count') {
      return [
        { label: 'Sanalgan', value: `${doc.lines.length} xil`, note: doc.category || 'hamma tovar' },
        { label: 'Kam chiqdi', value: money(doc.short), tone: doc.short ? 'bad' : 'plain' }, { label: 'Ortiqcha chiqdi', value: money(doc.extra), tone: doc.extra ? 'ok' : 'plain' },
      ];
    }
    return [{ label: "Narxi o'zgargan tovar", value: `${doc.lines.length} ta` }];
  }

  const donePage = (doc) => {
    const kind = KINDS[doc.type];
    const supplier = supplierOf(doc);
    return html`
      <a class="link back" href="#${kind.page}">${icon('left', 18)} ${kind.title}</a>
      <div class="page-head">
        <div><h1>${Goods.titleOf(doc)} ${badge(doc)}</h1>
          <p class="mute">${Fmt.dateFull(Goods.dayOf(doc))}, ${Fmt.time(doc.doneAt || doc.ts)}${App.sellerName(doc.by) ? ` · ${App.sellerName(doc.by)}` : ''}${supplier ? html` · <a class="link" href="#yetkazuvchi-${supplier.id}">${supplier.name}</a>` : ''}${doc.note ? ` · ${doc.note}` : ''}</p></div>
        <div class="btn-row">
          ${doc.type === 'in' || doc.type === 'price' ? html`<button type="button" class="btn" data-act="doc-labels" data-id="${doc.id}">${icon('tag', 18)} Narx yorlig'i</button>` : ''}
          <button type="button" class="btn only-local" data-act="doc-print" data-id="${doc.id}">${icon('print', 18)} Chop etish</button>
          <button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>
          ${doc.status === 'done' ? html`<button type="button" class="btn ghost-bad" data-act="doc-cancel" data-id="${doc.id}">${icon('back', 18)} Bekor qilish</button>` : ''}
        </div>
      </div>
      ${UI.stats(facts(doc))}
      <section class="card">${UI.table(viewCols(doc), viewLines(doc))}</section>`;
  };

  const scanned = UI.scanner((el) => Boolean(el.dataset.col || el.dataset.pay || el.dataset.bar));

  App.pages.hujjat = {
    title: 'Hujjat',
    view,
    parent: (id) => { const doc = openDoc(id); return doc ? KINDS[doc.type].page : 'katalog'; },
    live: { lines, totals, suggest },
    excel: (id) => { const doc = App.state.docs.get(id); return [Goods.titleOf(doc), viewCols(doc), viewLines(doc)]; },
    render(id) {
      const doc = openDoc(id);
      if (!doc || doc.status === 'dropped') return html`<div class="page-head"><h1>Hujjat topilmadi</h1></div><p><a class="link" href="#kirim">Kirim hujjatlari</a></p>`;
      return doc.status === 'draft' ? draftPage(doc) : donePage(doc);
    },
    onShow(id) {
      const input = document.getElementById('doc-find');
      if (input && !work.doc.lines.length && window.matchMedia('(pointer: fine)').matches && !UI.topDialog()) input.focus({ preventScroll: true });
      if (!input && work && work.doc.id === id) work = null;
    },
    onHide: () => { if (work) App.attempt(save); },
    onLeave() {
      if (work) App.attempt(save);
      Object.assign(finder, { q: '', at: 0 });
    },
    onInput(el) {
      const { doc: name, pay, bar, col } = el.dataset;
      if (col) { setCell(el); return; }
      if (el.id === 'doc-find') {
        Object.assign(finder, { q: el.value, at: 0 });
        App.refresh(work.doc.type === 'count' ? 'lines' : 'suggest');
        return;
      }
      if (bar === 'category') {
        const have = new Set(work.doc.lines.map((l) => l.productId));
        const add = Core.activeProducts(App.state).filter((p) => !have.has(p.id) && (el.value === '*' || p.category === el.value));
        work.doc.lines.push(...add.map((p) => newLine('price', p)));
        el.value = '';
        if (add.length) changed();
        App.refresh('lines', 'totals');
        return;
      }
      if (bar) { view[bar] = el.value; return; }
      const { doc } = work;
      if (pay) doc.pay = { ...doc.pay, [pay]: Fmt.parseMoney(el.value) };
      else if (name === 'supplier') {
        const known = Goods.activeSuppliers(App.state).find((s) => Fmt.key(s.name) === Fmt.key(el.value));
        doc.supplierId = known ? known.id : null;
        doc.supplier = known ? '' : el.value;
      } else if (name) {
        doc[name] = el.value;
        if (name === 'reason') document.querySelector('[data-back]').hidden = el.value !== Goods.BACK;
        if (name === 'category') App.refresh('lines');
      } else return;
      changed();
      App.refresh('totals');
    },
    onKey(event) {
      const input = document.getElementById('doc-find');
      if (!input) return;
      const code = scanned(event);
      if (code) { event.preventDefault(); scanCode(code); input.focus(); return; }
      if (event.target === input) { findKey(event, input); return; }
      if (event.key === 'Enter' && event.target.dataset.col) {
        // Enter keyingi katakka, qator tugasa qidiruvga qaytaradi
        event.preventDefault();
        const cells = [...event.target.closest('tr').querySelectorAll('input[data-col]')];
        const next = work.doc.type === 'count' ? null : cells[cells.indexOf(event.target) + 1];
        const to = next || input;
        to.focus();
        to.select();
        return;
      }
      if (UI.isLooseKey(event)) input.focus();
    },
  };

  function findKey(event, input) {
    const count = work.doc.type === 'count';
    if (event.key === 'Escape' && finder.q) { event.preventDefault(); clearFinder(); if (count) App.refresh('lines'); return; }
    const list = options();
    if (!count && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && list.length) {
      event.preventDefault();
      finder.at = (finder.at + (event.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length;
      App.refresh('suggest');
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const text = finder.q.trim();
    if (!text) return;
    if (/^\d{6,}$/.test(text) || Core.activeProducts(App.state).some((p) => p.barcode === text)) { scanCode(text); input.select(); return; }
    const chosen = list[count ? 0 : finder.at];
    if (chosen) pickProduct(chosen.id); else if (work.doc.type === 'in') newProduct(); else toast(`Topilmadi: ${text}`, true);
  }

  // Ro'yxatda yo'q tovar: shu yerning o'zida ochiladi va hujjatga qo'shiladi
  function newProduct() {
    const text = finder.q.trim();
    const code = /^\d{6,}$/.test(text);
    App.forms.product({
      name: code ? '' : text, barcode: code ? text : '',
      onSaved: (p) => {
        if (!work || !allowed(work.doc.type, p)) return;
        const opening = leftOf(p);
        putLine(p, false);
        // Soni tovar oynasida yozilgan bo'lsa, u boshlang'ich qoldiq bo'lib tushdi. Kirimda ikki marta sanalmasin
        if (opening > 0) toast(`${p.name}: ${Fmt.qty(opening)} ${p.unit} qoldiqqa yozildi. Hujjatdagi sonini tekshiring`, true);
        clearFinder();
        App.refresh('lines', 'totals');
      },
    });
  }

  // ---------- Yakunlash ----------

  async function finishDoc() {
    const { doc } = work;
    if (doc.type === 'count') { finishCount(doc); return; }
    const op = { in: Goods.receive, out: Goods.writeOff, price: Goods.reprice }[doc.type];
    clearTimeout(work.timer);
    await App.attempt(async () => {
      if (!work.saved) { work.dirty = true; }
      await save();
      await App.commit((state) => op(state, { ...doc, pay: doc.pay }));
      toast(`${Goods.titleOf(doc)}: ${KINDS[doc.type].done.toLowerCase()}`);
    });
  }

  function finishCount(doc) {
    const rows = countRows(doc);
    const missed = rows.filter((r) => r.counted === null && r.expected > 0);
    const done = rows.filter((r) => r.counted !== null);
    if (done.length === 0) { toast('Hali hech bir tovar sanalmagan', true); return; }
    UI.dialog({
      title: 'Sanashni yakunlash', size: missed.length ? '' : 'narrow',
      body: html`
        ${TOTALS.count(doc)}
        ${missed.length ? html`<hr><p><b>${missed.length} xil tovar sanalmagan.</b> Ular bilan nima qilinsin?</p>
          <label class="check"><input type="radio" name="rest" value="keep" checked><span>Tegilmasin, qoldig'i o'zicha qolsin</span></label>
          <label class="check"><input type="radio" name="rest" value="zero"><span>Do'konda yo'q deb hisoblansin, qoldig'i 0 bo'ladi</span></label>` : ''}`,
      foot: html`<button type="submit" class="btn primary wide">Yakunlash</button>`,
      onSubmit: async ({ rest }) => {
        if (!work.saved) work.dirty = true;
        await save();
        await App.commit((state) => Goods.finishCount(state, { ...doc, lines: doc.lines.filter((l) => l.counted !== null), rest: rest || 'keep' }));
        toast(`${Goods.titleOf(doc)}: ${KINDS.count.done.toLowerCase()}`);
      },
    });
  }

  // ---------- Chop etish ----------

  const paperCols = (doc) => [{ label: 'Tovar', role: 'main', view: (l) => productOf(l).name }, ...VIEW[doc.type]()];
  const SIGNS = { count: ['Sanadi', 'Tekshirdi'], price: ["O'zgartirdi", 'Tasdiqladi'] };
  function printDoc(doc) {
    const [left, right] = SIGNS[doc.type] || ['Topshirdi', 'Qabul qildi'];
    const supplier = supplierOf(doc);
    Print.sheet(`${Goods.titleOf(doc)}, ${Fmt.dateFull(Goods.dayOf(doc))}`, html`
      ${supplier || doc.reason || doc.note ? html`<p>${[supplier && `Yetkazib beruvchi: ${supplier.name}`, doc.reason && `Sababi: ${doc.reason}`, doc.note].filter(Boolean).join('. ')}</p>` : ''}
      <section class="card">${UI.table(paperCols(doc), viewLines(doc), { cls: 'keep' })}
        ${doc.total !== undefined ? html`<dl class="sums"><div class="strong"><dt>Jami</dt><dd>${som(doc.total)}</dd></div>${doc.type === 'in' ? html`<div><dt>To'landi</dt><dd>${som(doc.paid)}</dd></div>${doc.total > doc.paid ? html`<div><dt>Qarzga olindi</dt><dd>${som(doc.total - doc.paid)}</dd></div>` : ''}` : ''}</dl>` : ''}
        ${doc.type === 'count' ? html`<dl class="sums"><div><dt>Kam chiqdi</dt><dd>${som(doc.short)}</dd></div><div><dt>Ortiqcha chiqdi</dt><dd>${som(doc.extra)}</dd></div></dl>` : ''}
      </section>
      <div class="sign"><p>${left}</p><p>${right}</p></div>`);
  }

  // Qog'ozda sanash uchun: tovar ro'yxati va bo'sh katak
  function printCountSheet() {
    const rows = countRows(work.doc);
    Print.sheet(`Sanash varag'i: ${work.doc.category || 'hamma tovar'}, ${Fmt.dateFull(Fmt.dayKey())}`, html`
      <section class="card">${UI.table([
        { label: '№', view: (r) => rows.indexOf(r) + 1 },
        { label: 'Tovar', role: 'main', view: (r) => r.p.name }, { label: 'Turi', view: (r) => r.p.category }, { label: 'Artikul', view: (r) => r.p.sku },
        { label: 'Sanaldi', cls: 'blank', view: () => '' }, { label: "O'lchov", view: (r) => r.p.unit },
      ], rows, { cls: 'keep' })}</section><div class="sign"><p>Sanadi</p><p>Tekshirdi</p></div>`);
  }

  // ---------- Amallar ----------

  Object.assign(App.actions, {
    'doc-new': (el) => App.newDoc(el.dataset.type, el.dataset.id ? [el.dataset.id] : [], el.dataset.supplier ? { supplierId: el.dataset.supplier } : {}),
    'line-add': (el) => pickProduct(el.dataset.id),
    'line-new': newProduct,
    'line-remove': (el) => {
      work.doc.lines = work.doc.lines.filter((l) => l.productId !== el.dataset.id);
      changed();
      App.refresh('lines', 'totals');
    },
    'lines-reprice': repriceAll,
    'lines-import': () => App.forms.importGoods({
      onDone: (done) => {
        for (const { product: p, input } of done) {
          if (Core.isService(p)) continue;
          const line = lineOf(p.id) || newLine('in', p);
          if (!lineOf(p.id)) work.doc.lines.push(line);
          Object.assign(line, { qty: input.qty || line.qty, cost: input.cost || line.cost, price: input.price || line.price });
        }
        changed();
        App.refresh('lines', 'totals');
      },
    }),
    'doc-finish': finishDoc,
    'doc-drop': () => App.attempt(async () => {
      const { doc, saved } = work;
      const { page } = KINDS[doc.type];
      if (doc.lines.length && !await UI.ask({ title: "Hujjatni o'chirish", text: `${Goods.titleOf(doc)} qoralamasi o'chadi. Omborga hech narsa yozilmagan.`, ok: "O'chirish", danger: true })) return;
      clearTimeout(work.timer);
      work = null;
      if (saved) await App.commit((state) => Goods.dropDraft(state, doc.id), { quiet: true });
      App.go(page);
      toast("Qoralama o'chirildi");
    }),
    'doc-cancel': (el) => App.attempt(async () => {
      const doc = App.state.docs.get(el.dataset.id);
      const effect = {
        in: `Kelgan tovar ombordan qaytib chiqadi${doc.paid ? ", to'langan pul kassaga qaytadi" : ''}${doc.supplierId ? ', yetkazib beruvchi bilan hisob ham tiklanadi' : ''}.`,
        out: 'Tovar omborga qaytadi.', count: "Qoldiqlar sanashdan oldingi holatga qaytadi.", price: 'Tovarlarga eski narxi qaytariladi. Keyin yana o\'zgargan narxlarga tegilmaydi.',
      }[doc.type];
      if (!await UI.ask({ title: `${Goods.titleOf(doc)}ni bekor qilish`, text: effect, ok: 'Bekor qilish', danger: true })) return;
      await App.commit((state) => Goods.cancelDoc(state, doc.id));
      toast('Hujjat bekor qilindi');
    }),
    'doc-labels': (el) => {
      const doc = App.state.docs.get(el.dataset.id);
      App.forms.labels(doc.lines.filter((l) => !productOf(l).archived).map((l) => ({ productId: l.productId, qty: doc.type === 'in' && Core.WHOLE_UNITS.has(productOf(l).unit) ? l.qty : 1 })));
    },
    'doc-print': (el) => printDoc(App.state.docs.get(el.dataset.id)),
    'count-sheet': printCountSheet,
  });
})();
