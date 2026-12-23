// Tranzaksiyalar: hamma sotuv, qaytarilgan tovar va qarz to'lovlari kunma-kun.

(() => {
  'use strict';

  const { html, icon } = UI;
  const { money } = Fmt;
  const view = { range: 'week', q: '', show: 'all', method: '', seller: '', limit: 100 };
  const SHOW = [['all', 'Hammasi'], ['sale', 'Sotuvlar'], ['credit', 'Qarzga sotilgan'], ['return', 'Qaytarishlar'], ['pay', "Qarz to'lovlari"]];

  App.sellerName = (id) => (id && App.state.sellers.has(id) ? App.state.sellers.get(id).name : '');
  const nameOf = (id) => (id ? App.state.customers.get(id).name : '');

  // Davrdagi yozuvlar, yangisi tepada
  function records(from, to) {
    const { state } = App;
    const inside = (r) => r.day >= from && r.day <= to;
    const rows = [
      ...[...state.sales.values()].filter(inside).map((sale) => ({
        id: sale.id, kind: 'sale', ts: sale.ts, day: sale.day, by: sale.by, title: `Sotuv №${sale.no}`, sale, customerId: sale.customerId, items: sale.items,
        amount: sale.total, methods: Core.METHODS.filter((m) => sale.paid[m] > 0), credit: sale.debt,
      })),
      ...[...state.returns.values()].filter(inside).map((ret) => {
        const sale = state.sales.get(ret.saleId);
        return { id: sale.id, kind: 'return', ts: ret.ts, day: ret.day, by: ret.by, title: `Qaytarish, sotuv №${sale.no}`, sale, customerId: ret.customerId, items: ret.items, amount: -ret.total, methods: ret.method ? [ret.method] : [], credit: 0 };
      }),
      ...state.debtMoves.filter((m) => m.type === 'payment' && inside(m) && !m.reversalOf && !state.reversed.has(m.id)).map((m) => ({
        id: m.id, kind: 'pay', ts: m.ts, day: m.day, by: m.by, title: "Qarz to'lovi", customerId: m.customerId, items: [], amount: -m.amount, methods: [m.method], credit: 0, note: m.note,
      })),
    ];
    return rows.sort((a, b) => b.ts - a.ts);
  }

  const kindOf = (row, show) => show === 'all' || row.kind === show || (show === 'credit' && row.credit > 0);

  // Tanlangan davr va filtrlarga mos yozuvlar (yorliqdagi tur bundan mustasno: yorliqlar sonini ko'rsatadi)
  function filtered() {
    const [from, to] = UI.rangeOf(view);
    const text = Fmt.key(view.q).replace(/^s(\d+)$/, '№$1'); // chekdagi kod skaner bilan o'qildi
    const digits = Fmt.phoneDigits(view.q);
    return records(from, to).filter((row) => (!view.method || row.methods.includes(view.method))
      && (!view.seller || row.by === view.seller)
      && (!text || Fmt.key(`${row.title} ${nameOf(row.customerId)} ${App.sellerName(row.by)} ${row.items.map((i) => i.name).join(' ')}`).includes(text)
        || (digits.length >= 4 && row.customerId && Fmt.phoneDigits(App.state.customers.get(row.customerId).phone).includes(digits))));
  }

  const wayText = (row) => [...row.methods.map((m) => Core.METHOD_LABELS[m]), row.credit ? 'Qarzga' : ''].filter(Boolean).join(' + ');
  const cols = () => [
    { label: 'Sana', get: (r) => r.day, as: 'day', screen: false },
    { label: 'Vaqti', get: (r) => Fmt.time(r.ts), cls: 'nowrap' },
    {
      label: 'Amal', role: 'main', get: (r) => r.title,
      view: (r) => (r.sale ? html`<button type="button" class="link" data-act="sale-open" data-id="${r.id}">${r.title}</button>` : html`<a class="link" href="#mijoz-${r.customerId}">${r.title}</a>`),
    },
    { label: 'Mijoz', get: (r) => nameOf(r.customerId), view: (r) => (r.customerId ? html`<a class="link" href="#mijoz-${r.customerId}">${nameOf(r.customerId)}</a>` : html`<span class="nil">—</span>`) },
    { label: 'Tovarlar', role: 'wide-cell', get: (r) => (r.items.length ? UI.goodsText(r.items) : r.note || ''), view: (r) => (r.items.length ? UI.goodsText(r.items) : r.note || '') },
    ...(App.state.sellers.size ? [{ label: 'Xodim', get: (r) => App.sellerName(r.by), opt: true }] : []),
    { label: "To'lov", get: wayText, view: (r) => html`${r.methods.map((m) => Core.METHOD_LABELS[m]).join(' + ')}${r.credit ? html` <span class="badge warn">qarz ${money(r.credit)}</span>` : ''}` },
    {
      label: 'Summa', as: 'money', role: 'sum', get: (r) => r.amount,
      view: (r) => html`<b class="${r.kind === 'return' ? 'bad' : r.kind === 'pay' ? 'ok' : ''}">${r.kind === 'pay' ? '+' : ''}${money(r.amount)}</b>`,
    },
    { label: 'Qarzga', as: 'money', get: (r) => r.credit || null, screen: false },
  ];

  function dayHead(day, rows) {
    const mine = rows.filter((r) => r.day === day);
    const sales = mine.filter((r) => r.kind === 'sale');
    const net = Core.sum(mine.filter((r) => r.kind !== 'pay'), (r) => r.amount);
    const paid = Core.sum(mine.filter((r) => r.kind === 'pay'), (r) => r.amount);
    const near = Fmt.dateNear(day);
    return html`${near.replace(/^./, (ch) => ch.toUpperCase())}${near === Fmt.dateLong(day) ? '' : `, ${Fmt.dateLong(day)}`}, ${Fmt.weekday(day)}
      <span>${[sales.length ? `${sales.length} ta sotuv` : '', net ? money(net) : '', paid ? `qarzdan +${money(paid)}` : ''].filter(Boolean).join(' · ')}</span>`;
  }

  function list() {
    const all = filtered();
    const rows = all.filter((row) => kindOf(row, view.show));
    const counts = SHOW.map(([key, label]) => [key, label, all.filter((row) => kindOf(row, key)).length]);
    if (App.state.sales.size === 0) return UI.empty("Hali sotuv bo'lmagan. Birinchi sotuvdan keyin hammasi shu yerda ko'rinadi.", html`<a class="btn primary" href="#sotuv">Yangi sotuv</a>`);
    return html`
      ${UI.chips('show', counts, view.show)}
      <section class="card">${rows.length ? html`
        ${UI.table(cols(), rows.slice(0, view.limit), { group: { key: (r) => r.day, head: (day) => dayHead(day, rows) } })}
        ${UI.more(view, rows.length, 100)}` : UI.empty('Bunday yozuv topilmadi.')}
      </section>`;
  }

  App.pages.tranzaksiyalar = {
    title: 'Tranzaksiyalar',
    view,
    live: { list },
    excel: () => ['Tranzaksiyalar', cols(), filtered().filter((row) => kindOf(row, view.show))],
    render() {
      const sellers = [...App.state.sellers.values()];
      return html`
        <div class="page-head"><h1>Tranzaksiyalar</h1>
          <div class="btn-row"><button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button><a class="btn primary" href="#sotuv">${icon('plus')} Yangi sotuv</a></div></div>
        <div class="toolbar">
          ${UI.rangeBar(view)}
          ${UI.search('history-find', 'q', view.q, 'Chek raqami, mijoz, telefon yoki tovar')}
          ${UI.filter('method', [['', "Hamma to'lov"], ...UI.methodOptions], view.method, "To'lov turi")}
          ${sellers.length ? UI.filter('seller', [['', 'Hamma xodim'], ...sellers.map((s) => [s.id, s.name])], view.seller, 'Xodim') : ''}
        </div>
        <div data-live="list"></div>`;
    },
  };
})();
