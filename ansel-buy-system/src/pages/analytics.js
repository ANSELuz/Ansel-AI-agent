// Tahlil hisobotlari: umumiy ko'rsatkichlar, tovarlar, sotuvchilar, mijozlar, foyda va pul oqimi.
// Har birida davr tanlanadi, raqamlar oldingi shunday davr bilan solishtiriladi va Excel'ga chiqadi.

(() => {
  'use strict';

  const { html, icon } = UI;
  const { som, money } = Fmt;
  const excelButton = html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>`;
  const head = (title, note) => html`<div class="page-head"><div><h1>${title}</h1><p class="mute">${note}</p></div><div class="btn-row">${excelButton}</div></div>`;
  const toolbar = (view, extra = '') => html`<div class="toolbar">${UI.rangeBar(view, UI.LONG_RANGES)}${extra}</div>`;
  const before = (from, to) => { const old = Stats.previousRange(from, to); return [old.from, old.to]; };

  // ---------- Umumiy ----------

  const shop = { range: 'month' };

  // Ko'rsatkich kartasi: hozirgi qiymat va oldingi davrga nisbatan o'zgarish
  const METRICS = [
    ['Sof savdo', (r) => r.net, money, (r) => (r.returned ? `${money(r.returned)} qaytgan` : '')],
    ['Foyda', (r) => r.profit, money, (r) => (r.net ? `savdoning ${UI.percent(r.margin)}` : '')],
    ['Sotuvlar soni', (r) => r.count, money, (r) => (r.returns ? `${r.returns} ta qaytarish` : '')],
    ["O'rtacha chek", (r) => r.average, money],
    ['Bitta chekda', (r) => r.perSale, (n) => Fmt.qty(Math.round(n * 10) / 10), null, 'tovar'],
    ["O'rtacha ustama", (r) => r.markup, UI.percent],
    ['Berilgan chegirma', (r) => r.discount, money, (r) => (r.discount ? `chekning ${UI.percent(r.discountPercent)}` : '')],
    ['Qarzga sotildi', (r) => r.credit, money, (r) => (r.credit && r.total ? `savdoning ${UI.percent((r.credit / r.total) * 100)}` : '')],
  ];

  App.pages.umumiy = {
    title: 'Umumiy hisobot',
    view: shop,
    excel: () => {
      const { unit, rows } = Stats.series(App.state, ...UI.rangeOf(shop));
      return ['Umumiy hisobot', [
        { label: { hour: 'Soat', day: 'Kun', month: 'Oy' }[unit], get: (r) => (unit === 'day' ? Fmt.dateShort(r.day) : r.key) },
        { label: 'Sotuvlar soni', as: 'count', get: (r) => r.now.count }, { label: 'Savdo', as: 'money', get: (r) => r.now.total },
        { label: 'Qaytgan', as: 'money', get: (r) => r.now.returned }, { label: 'Sof savdo', as: 'money', get: (r) => r.now.net },
        { label: 'Chegirma', as: 'money', get: (r) => r.now.discount }, { label: 'Qarzga', as: 'money', get: (r) => r.now.credit },
        { label: 'Foyda', as: 'money', get: (r) => r.now.net - r.now.cost },
      ], rows];
    },
    render() {
      const { state } = App;
      const [from, to] = UI.rangeOf(shop);
      const old = before(from, to);
      const now = Stats.overview(state, from, to);
      const last = Stats.overview(state, ...old);
      const goods = Stats.productRows(state, from, to);
      const top = goods.filter((r) => r.net > 0).slice(0, 10);
      const sellers = Stats.sellerRows(state, from, to).filter((r) => r.net > 0);
      const series = Stats.series(state, from, to);
      return html`
        ${head('Umumiy hisobot', UI.rangeTitle(from, to))}
        ${toolbar(shop)}
        ${UI.stats(METRICS.map(([label, get, show, note, unit]) => ({ label, unit, value: show(get(now)), change: UI.delta(get(now), get(last)), note: note ? note(now) : '' })), 'metrics')}
        <section class="card"><h2>Savdo ${{ hour: 'soatlar', day: 'kunlar', month: 'oylar' }[series.unit]} bo'yicha</h2>
          ${UI.chart(UI.points(series), { now: 'Shu davr', before: series.unit === 'month' ? '' : `Oldingi davr, ${UI.rangeTitle(...old)}` })}</section>
        <div class="columns">
          <section class="card"><div class="card-head"><h2>Eng ko'p sotilgan tovarlar</h2><a class="link" href="#tovar-hisoboti">Hammasi</a></div>
            ${top.length ? UI.rank(top.map((r) => ({ name: r.product.name, value: r.net, note: `${Fmt.qty(r.qty)} ${r.product.unit}, foyda ${money(r.profit)}`, image: UI.thumb(state, r.product), href: `tovar-${r.product.id}` }))) : html`<p class="mute">Bu davrda savdo bo'lmagan.</p>`}</section>
          <div class="stack">
            <section class="card"><h2>Savdo qanday to'landi</h2>${App.paySplit(Core.report(state, from, to))}</section>
            <section class="card"><h2>Tovar turlari</h2>${goods.length ? UI.rank(Stats.categoryRows(goods).filter((r) => r.net > 0).slice(0, 8).map((r) => ({ name: r.category, value: r.net, note: `${UI.percent(r.share)}, ${r.kinds} xil tovar` }))) : html`<p class="mute">Bu davrda savdo bo'lmagan.</p>`}</section>
            ${sellers.some((r) => r.seller) ? html`<section class="card"><div class="card-head"><h2>Xodimlar</h2><a class="link" href="#sotuvchi-hisoboti">Batafsil</a></div>
              ${UI.rank(sellers.map((r) => ({ name: r.seller ? r.seller.name : 'Xodim tanlanmagan', value: r.net, note: `${r.count} ta sotuv` })))}</section>` : ''}
          </div>
        </div>`;
    },
  };

  // ---------- Tovarlar ----------

  const goodsView = { range: 'month', tab: 'sold', q: '', cat: '', days: '30', limit: 100, sortBy: -1, sortUp: false };
  const unitOf = (r) => r.product.unit;
  const goodsMain = { label: 'Tovar', role: 'main', get: (r) => r.product.name, view: (r) => App.goodsCell(r.product, r.product.category) };
  const fileCols = [{ label: 'Turi', get: (r) => r.product.category, screen: false }, { label: 'Artikul', get: (r) => r.product.sku, screen: false }];
  const qtyCol = (label, get, extra) => ({ label, as: 'qty', get: (r) => get(r) || null, ...extra });

  const GOODS = {
    sold: {
      label: 'Sotilgan tovarlar', none: "Bu davrda savdo bo'lmagan.",
      rows: () => Stats.productRows(App.state, ...UI.rangeOf(goodsView)),
      cols: [
        goodsMain, ...fileCols,
        { label: 'Sotildi', as: 'qty', get: (r) => r.qty, unit: unitOf },
        qtyCol('Qaytdi', (r) => r.back, { opt: true }),
        { label: 'Foyda', as: 'money', get: (r) => r.profit }, { label: 'Foyda, %', as: 'percent', get: (r) => r.margin, opt: true },
        { label: 'Savdodagi ulushi', as: 'percent', get: (r) => r.share, opt: true },
        { label: 'Qoldiq', as: 'qty', get: (r) => r.left, unit: unitOf },
        { label: 'Yetadi, kun', as: 'count', get: (r) => r.enough, view: (r) => (r.enough === null ? UI.nil : html`<span class="${r.enough <= 7 ? 'debt' : ''}">${money(r.enough)}</span>`) },
        { label: 'Sof savdo', as: 'money', role: 'sum', get: (r) => r.net, view: (r) => html`<b>${money(r.net)}</b>` },
      ],
      note: (rows) => `${rows.length} xil tovar, savdo ${som(Core.sum(rows, (r) => r.net))}, foyda ${som(Core.sum(rows, (r) => r.profit))}`,
    },
    slow: {
      label: 'Sekin sotilayotgan', none: "Bunday tovar yo'q: hammasi sotilib turibdi.", fixed: true,
      rows: () => Stats.slowStock(App.state, Number(goodsView.days)),
      cols: [
        goodsMain, ...fileCols,
        { label: 'Omborda', as: 'qty', get: (r) => r.left, unit: unitOf },
        { label: 'Oxirgi harakat', as: 'day', get: (r) => r.since },
        { label: 'Necha kundan beri', as: 'count', get: (r) => r.idle, view: (r) => html`<b class="${r.idle > 90 ? 'bad' : 'debt'}">${r.idle} kun</b>` },
        { label: 'Bog\'langan pul', as: 'money', role: 'sum', get: (r) => r.value, view: (r) => html`<b>${money(r.value)}</b>` },
      ],
      note: (rows) => `${rows.length} xil tovar, ularga ${som(Core.sum(rows, (r) => r.value))} pul bog'langan`,
    },
    flow: {
      label: 'Tovar harakati', none: "Bu davrda harakat bo'lmagan.",
      rows: () => Stats.stockFlow(App.state, ...UI.rangeOf(goodsView)),
      cols: [
        goodsMain, ...fileCols, { label: "O'lchov", get: unitOf, screen: false },
        qtyCol('Boshida', (r) => r.start), qtyCol('Keldi', (r) => r.in), qtyCol('Sotildi', (r) => r.sold), qtyCol('Mijoz qaytardi', (r) => r.back, { opt: true }),
        qtyCol('Chiqarildi', (r) => r.out, { opt: true }), qtyCol('Sanash farqi', (r) => r.count, { opt: true }),
        { label: 'Oxirida', as: 'qty', role: 'sum', get: (r) => r.end, view: (r) => html`<b>${Fmt.qty(r.end)} ${unitOf(r)}</b>` },
      ],
      note: (rows) => `${rows.length} xil tovar`,
    },
    kinds: {
      label: 'Turlari', none: "Bu davrda savdo bo'lmagan.", plain: true,
      rows: () => Stats.categoryRows(Stats.productRows(App.state, ...UI.rangeOf(goodsView))),
      cols: [
        { label: 'Turi', role: 'main', get: (r) => r.category }, { label: 'Necha xil', as: 'count', get: (r) => r.kinds },
        { label: 'Foyda', as: 'money', get: (r) => r.profit }, { label: 'Savdodagi ulushi', as: 'percent', get: (r) => r.share },
        { label: 'Sof savdo', as: 'money', role: 'sum', get: (r) => r.net, view: (r) => html`<b>${money(r.net)}</b>` },
      ],
      note: () => '',
    },
  };
  function goodsRows() {
    const tab = GOODS[goodsView.tab];
    const words = Fmt.key(goodsView.q).split(' ').filter(Boolean);
    return tab.rows().filter((r) => tab.plain || ((!goodsView.cat || r.product.category === goodsView.cat) && words.every((word) => App.productText(r.product).includes(word))));
  }
  function goodsTable() {
    const tab = GOODS[goodsView.tab];
    const rows = goodsRows();
    if (rows.length === 0) return UI.empty(goodsView.q || goodsView.cat ? 'Bunday tovar topilmadi.' : tab.none);
    return html`${tab.note(rows) ? html`<p class="mute">${tab.note(rows)}</p>` : ''}${UI.table(tab.cols, rows, { sort: goodsView, limit: goodsView.limit })}${UI.more(goodsView, rows.length, 100)}`;
  }

  App.pages['tovar-hisoboti'] = {
    title: 'Tovarlar hisoboti',
    view: goodsView,
    live: { goods: goodsTable },
    excel: () => [GOODS[goodsView.tab].label, GOODS[goodsView.tab].cols, goodsRows()],
    render() {
      const tab = GOODS[goodsView.tab];
      const cats = Core.categories(App.state);
      if (goodsView.shown !== goodsView.tab) Object.assign(goodsView, { shown: goodsView.tab, sortBy: -1, limit: 100 }); // har jadvalning o'z ustunlari bor
      return html`
        ${head('Tovarlar hisoboti', tab.fixed ? "Omborda turib qolgan, ko'pdan beri sotilmagan tovarlar" : UI.rangeTitle(...UI.rangeOf(goodsView)))}
        ${UI.tabs('tab', Object.entries(GOODS).map(([key, { label }]) => [key, label]), goodsView.tab, 'page-tabs')}
        <div class="toolbar">
          ${tab.fixed ? UI.tabs('days', [['30', '30 kundan beri'], ['60', '60 kun'], ['90', '90 kun']], goodsView.days) : UI.rangeBar(goodsView, UI.LONG_RANGES)}
          ${tab.plain ? '' : html`${UI.search('goods-find', 'q', goodsView.q, 'Tovar nomi yoki kodi')}${cats.length > 1 ? UI.filter('cat', [['', 'Hamma turi'], ...cats.map((c) => [c, c])], goodsView.cat, "Turi bo'yicha") : ''}`}
        </div>
        <section class="card" data-live="goods"></section>`;
    },
  };

  // ---------- Sotuvchilar ----------

  const sellerView = { range: 'month', sortBy: -1, sortUp: false };
  const sellerCols = [
    { label: 'Xodim', role: 'main', get: (r) => (r.seller ? r.seller.name : 'Xodim tanlanmagan'), view: (r) => (r.seller ? html`<b>${r.seller.name}</b>${r.seller.archived ? html` <span class="badge">ishlamaydi</span>` : ''}` : html`<span class="mute">Xodim tanlanmagan</span>`) },
    { label: 'Sotuvlar', as: 'count', get: (r) => r.count }, { label: "O'rtacha chek", as: 'money', get: (r) => r.average || null },
    { label: 'Berilgan chegirma', as: 'money', get: (r) => r.discount || null, opt: true }, { label: 'Qaytgan', as: 'money', get: (r) => r.returned || null, opt: true },
    { label: 'Foyda', as: 'money', get: (r) => r.profit }, { label: 'Ulushi', as: 'percent', get: (r) => r.share },
    { label: 'Foizi', as: 'percent', get: (r) => (r.seller && r.seller.percent) || null },
    { label: 'Foizdan haqi', as: 'money', get: (r) => r.bonus || null, view: (r) => (r.bonus ? html`<b>${money(r.bonus)}</b>` : UI.nil) },
    { label: 'Sof savdo', as: 'money', role: 'sum', get: (r) => r.net, view: (r) => html`<b>${money(r.net)}</b>` },
  ];
  App.pages['sotuvchi-hisoboti'] = {
    title: 'Sotuvchilar hisoboti',
    view: sellerView,
    excel: () => ['Sotuvchilar', sellerCols, Stats.sellerRows(App.state, ...UI.rangeOf(sellerView))],
    render() {
      const [from, to] = UI.rangeOf(sellerView);
      const rows = Stats.sellerRows(App.state, from, to);
      if (App.state.sellers.size === 0) {
        return html`<div class="page-head"><h1>Sotuvchilar hisoboti</h1></div><section class="card">${UI.empty("Kim qancha sotganini ko'rish uchun avval xodimlarni qo'shing. Keyin ishlayotgan xodimni menyuning pastida tanlaysiz.", html`<a class="btn primary" href="#xodimlar">Xodim qo'shish</a>`)}</section>`;
      }
      return html`
        ${head('Sotuvchilar hisoboti', UI.rangeTitle(from, to))}
        ${toolbar(sellerView)}
        ${rows.some((r) => r.net > 0) ? html`<section class="card"><h2>Kim qancha sotdi</h2>${UI.rank(rows.filter((r) => r.net > 0).map((r) => ({ name: r.seller ? r.seller.name : 'Xodim tanlanmagan', value: r.net, note: `${r.count} ta sotuv, ${UI.percent(r.share)}` })))}</section>` : ''}
        <section class="card">${UI.table(sellerCols, rows, { sort: sellerView })}
          <p class="mute">Foizdan haqi: xodim sozlamasida yozilgan foiz sof savdoga ko'paytiriladi.</p></section>`;
    },
  };

  // ---------- Mijozlar ----------

  const clientView = { range: 'month', limit: 100, sortBy: -1, sortUp: false };
  const clientCols = [
    { label: 'Mijoz', role: 'main', get: (r) => r.customer.name, view: (r) => html`<a class="link" href="#mijoz-${r.customer.id}">${r.customer.name}</a>${r.isNew ? html` <span class="badge ok">yangi</span>` : ''}` },
    { label: 'Yangi mijoz', get: (r) => (r.isNew ? 'ha' : ''), screen: false },
    { label: 'Telefon', get: (r) => r.customer.phone, cls: 'nowrap' },
    { label: 'Sotuvlar', as: 'count', get: (r) => r.count }, { label: "O'rtacha chek", as: 'money', get: (r) => r.average || null },
    { label: 'Chegirma', as: 'money', get: (r) => r.discount || null, opt: true }, { label: 'Foyda', as: 'money', get: (r) => r.profit, opt: true },
    { label: 'Hozirgi qarzi', as: 'money', get: (r) => r.debt || null, view: (r) => (r.debt ? html`<b class="debt">${money(r.debt)}</b>` : UI.nil) },
    { label: 'Sof savdo', as: 'money', role: 'sum', get: (r) => r.net, view: (r) => html`<b>${money(r.net)}</b>` },
  ];
  App.pages['mijoz-hisoboti'] = {
    title: 'Mijozlar hisoboti',
    view: clientView,
    excel: () => ['Mijozlar hisoboti', clientCols, Stats.customerRows(App.state, ...UI.rangeOf(clientView)).rows],
    render() {
      const [from, to] = UI.rangeOf(clientView);
      const { rows, fresh, regular, unknown } = Stats.customerRows(App.state, from, to);
      return html`
        ${head('Mijozlar hisoboti', UI.rangeTitle(from, to))}
        ${toolbar(clientView)}
        ${UI.stats([
          { label: 'Yangi mijozlar', value: fresh.people, note: `${money(fresh.net)} so'mlik xarid` },
          { label: 'Avvaldan keladiganlar', value: regular.people, note: `${money(regular.net)} so'mlik xarid` },
          { label: 'Mijozi yozilmagan sotuvlar', value: unknown.count, note: `${money(unknown.net)} so'm` },
        ])}
        <section class="card">${rows.length ? html`${UI.table(clientCols, rows, { sort: clientView, limit: clientView.limit })}${UI.more(clientView, rows.length, 100)}` : UI.empty("Bu davrda ismi yozilgan mijoz xarid qilmagan.")}</section>`;
    },
  };

  // ---------- Foyda va zarar ----------

  const moneyView = { range: 'month', tab: 'profit' };

  // [nomi, summa, turi]: total — ajratib ko'rsatiladigan yig'indi, minus — ayriladigan
  function profitRows(r) {
    return [
      { key: 'total', label: 'Jami savdo', sum: r.total },
      { key: 'returned', label: 'Qaytgan tovar', sum: -r.returned },
      { key: 'net', label: 'Sof savdo', sum: r.net, strong: true },
      { key: 'cost', label: 'Sotilgan tovarning kelish narxi', sum: -(r.net - r.profit) },
      { key: 'profit', label: 'Savdodan foyda', sum: r.profit, strong: true },
      ...r.expenses.map((e) => ({ key: e.category, label: e.label, sum: -e.amount })),
      { key: 'losses', label: "Yo'qotishlar", note: 'singan tovar, sanash farqi, kechilgan qarz', sum: -r.losses },
      { key: 'result', label: 'Sof foyda', sum: r.netProfit, strong: true },
    ];
  }
  // Ikki davr qatorlari yonma-yon: oldingi davrda bo'lib, hozir yo'q xarajat ham ko'rinsin
  function profitTable() {
    const [from, to] = UI.rangeOf(moneyView);
    const now = profitRows(Core.report(App.state, from, to));
    const old = profitRows(Core.report(App.state, ...before(from, to)));
    const gone = old.filter((row) => !now.some((r) => r.key === row.key)).map((row) => ({ ...row, sum: 0 }));
    const at = now.findIndex((row) => row.key === 'losses');
    return [...now.slice(0, at), ...gone, ...now.slice(at)].map((row) => ({ ...row, last: (old.find((r) => r.key === row.key) || { sum: 0 }).sum }));
  }
  const bold = (row, value) => (row.strong ? html`<b class="${row.key === 'result' && value < 0 ? 'bad' : ''}">${money(value)}</b>` : money(value));
  const profitCols = [
    { label: "Ko'rsatkich", role: 'main', get: (r) => r.label, view: (r) => html`${r.strong ? html`<b>${r.label}</b>` : r.label}${r.note ? html`<small>${r.note}</small>` : ''}` },
    { label: 'Oldingi davr', as: 'money', get: (r) => r.last, view: (r) => html`<span class="mute">${money(r.last)}</span>` },
    { label: "O'zgarish", as: 'percent', opt: true, get: (r) => (r.last ? ((r.sum - r.last) / Math.abs(r.last)) * 100 : null), view: (r) => (r.strong ? UI.delta(r.sum, r.last) || UI.nil : UI.nil) },
    { label: 'Shu davr', as: 'money', role: 'sum', get: (r) => r.sum, view: (r) => bold(r, r.sum) },
  ];

  const flowRows = () => {
    const flow = Stats.cashFlow(App.state, ...UI.rangeOf(moneyView));
    return [...flow.in.map((r) => ({ ...r, way: 'Kirim' })), ...flow.out.map((r) => ({ ...r, way: 'Chiqim' }))];
  };
  const monthRows = () => Stats.months(App.state, 12).slice().reverse();
  const worthRows = () => {
    const w = Stats.worth(App.state);
    return [
      { label: 'Umumiy kassa', sum: w.kassa, href: 'kassa' }, { label: "Do'kondagi tovar, kelish narxida", sum: w.stock, href: 'katalog' },
      { label: 'Mijozlar qarzi', sum: w.debts, href: 'qarzlar' }, { label: 'Yetkazib beruvchilarga qarzimiz', sum: -w.owed, href: 'yetkazuvchilar' }, { label: "Do'kon puli jami", sum: w.total, strong: true },
    ];
  };
  const minus = (n) => (n ? html`<span class="mute">−${money(n)}</span>` : '0');

  const MONEY = {
    profit: {
      label: 'Foyda va zarar', name: 'Foyda va zarar', cols: profitCols, rows: profitTable,
      view() {
        const rows = profitTable();
        const cols = rows.some((r) => r.last) ? profitCols : [profitCols[0], profitCols[3]]; // oldingi davrda yozuv yo'q
        return html`<section class="card">${UI.table(cols, rows, { cls: 'keep' })}</section>`;
      },
    },
    flow: {
      label: 'Pul oqimi', name: 'Pul oqimi',
      cols: [{ label: "Yo'nalishi", get: (r) => r.way }, { label: 'Turi', get: (r) => r.label }, { label: 'Summa', as: 'money', get: (r) => (r.way === 'Kirim' ? r.amount : -r.amount) }], rows: flowRows,
      view() {
        const [from, to] = UI.rangeOf(moneyView);
        const flow = Stats.cashFlow(App.state, from, to);
        const { opening, closing } = Core.report(App.state, from, to).kassa;
        const side = (title, rows, total, cls) => html`<section class="card"><h2>${title}</h2><dl class="sums">${rows.map((r) => html`<div><dt>${r.label}</dt><dd>${money(r.amount)}</dd></div>`)}<div class="strong ${cls}"><dt>Jami</dt><dd>${som(total)}</dd></div></dl></section>`;
        return html`
          ${UI.stats([
            { label: 'Davr boshida kassada', value: money(opening.total), tone: 'plain' }, { label: 'Kirim', value: money(flow.inTotal), tone: 'ok' },
            { label: 'Chiqim', value: money(flow.outTotal), tone: 'bad' }, { label: 'Davr oxirida kassada', value: money(closing.total) },
          ])}
          <div class="columns">${side('Qayerdan kirdi', flow.in, flow.inTotal, 'ok')}${side('Nimaga chiqdi', flow.out, flow.outTotal, 'bad')}</div>`;
      },
    },
    months: {
      label: "Oylar bo'yicha", name: "Oylar bo'yicha", fixed: true, rows: monthRows,
      cols: [
        { label: 'Oy', role: 'main', get: (r) => `${Fmt.monthName(r.month)} ${r.month.slice(0, 4)}` },
        { label: 'Savdodan foyda', as: 'money', get: (r) => r.profit }, { label: 'Xarajatlar', as: 'money', get: (r) => r.expenses, view: (r) => minus(r.expenses) },
        { label: "Yo'qotishlar", as: 'money', get: (r) => r.losses, opt: true }, { label: 'Sof foyda', as: 'money', get: (r) => r.netProfit, view: (r) => html`<b class="${r.netProfit < 0 ? 'bad' : 'ok'}">${money(r.netProfit)}</b>` },
        { label: 'Sof savdo', as: 'money', role: 'sum', get: (r) => r.net, view: (r) => html`<b>${money(r.net)}</b>` },
      ],
      view() {
        const rows = monthRows();
        return html`
          <section class="card"><h2>Sof savdo, oxirgi 12 oy</h2>${UI.chart([...rows].reverse().map((r) => ({ name: `${Fmt.monthName(r.month)} ${r.month.slice(0, 4)}`, tick: Fmt.monthShort(r.month), value: r.net, note: `sof foyda ${money(r.netProfit)}` })))}</section>
          <section class="card">${UI.table(MONEY.months.cols, rows)}</section>`;
      },
    },
    worth: {
      label: "Do'kon puli", name: "Do'kon puli", fixed: true, rows: worthRows, cols: [{ label: 'Nima', get: (r) => r.label }, { label: 'Summa', as: 'money', get: (r) => r.sum }],
      view: () => html`<section class="card"><h2>Hozir do'konda qancha pul bor</h2>
        <dl class="sums">${worthRows().map((r) => html`<div class="${r.strong ? 'strong' : ''}"><dt>${r.href ? html`<a class="link" href="#${r.href}">${r.label}</a>` : r.label}</dt><dd>${som(r.sum)}</dd></div>`)}</dl>
        <p class="mute">Kassadagi pul, ombordagi tovar (kelish narxida) va mijozlardagi qarz qo'shilib, yetkazib beruvchilarga qarzimiz ayriladi.</p></section>`,
    },
  };

  App.pages.moliya = {
    title: 'Foyda va zarar',
    view: moneyView,
    excel: () => { const tab = MONEY[moneyView.tab]; return [tab.name, tab.cols, tab.rows()]; },
    render() {
      const tab = MONEY[moneyView.tab];
      return html`
        ${head('Foyda va zarar', tab.fixed ? `Bugungi holat, ${Fmt.dateFull(Fmt.dayKey())}` : UI.rangeTitle(...UI.rangeOf(moneyView)))}
        ${UI.tabs('tab', Object.entries(MONEY).map(([key, { label }]) => [key, label]), moneyView.tab, 'page-tabs')}
        ${tab.fixed ? '' : toolbar(moneyView)}
        ${tab.view()}`;
    },
  };
})();
