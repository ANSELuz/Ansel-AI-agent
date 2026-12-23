// Kassa: qancha pul bor, qayerdan kirdi, nimaga chiqdi; smenalar va kirim-chiqim turlari.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const view = { range: 'today', method: '', type: '', limit: 100 };
  const labelOf = (move) => Core.cashType(App.state, move.category).label;

  // ---------- Kassa yozuvlari ----------

  function about(move) {
    const { state } = App;
    const customer = move.customerId ? state.customers.get(move.customerId) : null;
    const supplier = move.supplierId ? state.suppliers.get(move.supplierId) : null;
    const doc = move.docId ? state.docs.get(move.docId) : null;
    return { customer, supplier, doc, sale: move.saleId ? state.sales.get(move.saleId) : null, note: supplier && move.note === supplier.name ? '' : move.note };
  }
  function describe(move) {
    const { customer, supplier, doc, sale, note } = about(move);
    return html`
      ${sale ? html`<button type="button" class="link" data-act="sale-open" data-id="${sale.id}">Sotuv №${sale.no}</button> ` : ''}
      ${doc ? html`<a class="link" href="#hujjat-${doc.id}">${Goods.titleOf(doc)}</a> ` : ''}
      ${customer ? html`<a class="link" href="#mijoz-${customer.id}">${customer.name}</a> ` : ''}
      ${supplier ? html`<a class="link" href="#yetkazuvchi-${supplier.id}">${supplier.name}</a> ` : ''}${note}`;
  }
  function plain(move) {
    const { customer, supplier, doc, sale, note } = about(move);
    return [sale && `Sotuv №${sale.no}`, doc && Goods.titleOf(doc), customer && customer.name, supplier && supplier.name, note].filter(Boolean).join(', ');
  }

  const cols = (showDay, withActions) => [
    { label: 'Sana', as: 'day', get: (m) => m.day, screen: false },
    { label: 'Vaqti', get: (m) => Fmt.time(m.ts), view: (m) => `${showDay ? `${Fmt.dateLong(m.day)}, ` : ''}${Fmt.time(m.ts)}`, cls: 'nowrap' },
    {
      label: 'Nima uchun', role: 'main', get: (m) => `${m.reversalOf ? 'Bekor qilindi: ' : ''}${labelOf(m)}`,
      view: (m) => html`${m.reversalOf ? 'Bekor qilindi: ' : ''}${labelOf(m)}${App.state.reversed.has(m.id) ? html` <span class="badge">bekor qilingan</span>` : ''}`,
    },
    { label: 'Izoh', role: 'wide-cell', get: plain, view: describe },
    ...(App.state.sellers.size ? [{ label: 'Xodim', get: (m) => App.sellerName(m.by), opt: true }] : []),
    { label: 'Kassa', get: (m) => Core.METHOD_LABELS[m.method] },
    { label: 'Summa', as: 'money', role: 'sum', get: (m) => Core.signed(m), view: (m) => { const n = Core.signed(m); return html`<b class="${n > 0 ? 'ok' : 'bad'}">${n > 0 ? '+' : ''}${money(n)}</b>`; } },
    ...(withActions ? [{ label: '', role: 'acts', view: (m) => (Goods.canCancelCash(App.state, m) ? html`<button type="button" class="link mute" data-act="cash-cancel" data-id="${m.id}">Bekor qilish</button>` : '') }] : []),
  ];
  App.cashTable = (moves, showDay = false, withActions = true, limit = Infinity) => UI.table(cols(showDay, withActions), moves, { limit, gone: (m) => m.reversalOf || App.state.reversed.has(m.id) });

  // view.type: 'in', 'out' yoki kirim-chiqim turining kaliti
  const listed = () => {
    const [from, to] = UI.rangeOf(view);
    return App.state.cashMoves.filter((m) => m.day >= from && m.day <= to && (!view.method || m.method === view.method)
      && (!view.type || m.kind === view.type || m.category === view.type)).reverse();
  };
  function list() {
    const [from, to] = UI.rangeOf(view);
    const moves = listed();
    if (moves.length === 0) return UI.empty("Bu davrda kassada harakat bo'lmagan.");
    // Kassalar orasidagi o'tkazma umumiy kassa uchun kirim ham, chiqim ham emas
    const total = (kind) => Core.sum(moves.filter((m) => m.kind === kind && (view.method || !m.pairId)), (m) => m.amount);
    return html`
      <p class="flow"><span>Kirim <b class="ok">+${money(total('in'))}</b></span><span>Chiqim <b class="bad">−${money(total('out'))}</b></span></p>
      ${App.cashTable(moves, from !== to, true, view.limit)}${UI.more(view, moves.length, 100)}`;
  }

  // Filtrdagi turlar: faqat kassada ishlatilganlari
  function usedTypes() {
    const used = new Set(App.state.cashMoves.map((m) => m.category));
    return [...used].map((key) => [key, Core.cashType(App.state, key).label]).sort((a, b) => a[1].localeCompare(b[1]));
  }

  App.pages.kassa = {
    title: 'Kassa',
    view,
    live: { cash: list },
    excel: () => ['Kassa', cols(true, false), listed()],
    render() {
      const { kassa } = App.state;
      return html`
        <div class="page-head">
          <h1>Kassa</h1>
          <div class="btn-row">
            <button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>
            <button type="button" class="btn" data-act="cash-move">${icon('swap')} O'tkazish</button>
            <button type="button" class="btn primary" data-act="cash-add" data-kind="out">${icon('minus')} Chiqim</button>
            <button type="button" class="btn primary" data-act="cash-add" data-kind="in">${icon('plus')} Kirim</button>
          </div>
        </div>
        ${UI.stats([
          { label: 'Umumiy kassa', value: money(Core.kassaTotal(App.state)), tone: 'whole' },
          ...Core.METHODS.map((m) => ({ label: Core.METHOD_LABELS[m], value: money(kassa[m]) })),
        ])}
        <div class="toolbar">
          ${UI.rangeBar(view, UI.LONG_RANGES)}
          ${UI.filter('type', [['', 'Kirim va chiqim'], ['in', 'Faqat kirim'], ['out', 'Faqat chiqim'], ...usedTypes()], view.type, 'Kirim yoki chiqim turi')}
          ${UI.filter('method', [['', 'Hamma kassa'], ...UI.methodOptions], view.method, 'Qaysi kassa')}
        </div>
        <section class="card" data-live="cash"></section>`;
    },
  };

  // ---------- Kirim, chiqim, o'tkazma ----------

  function openCash(kind) {
    const empty = App.state.cashMoves.length === 0;
    let chosen = kind === 'in' ? (empty ? 'opening' : 'otherIn') : '';
    const types = () => html`
      ${UI.select('category', [...(kind === 'in' ? [] : [['', 'Tanlang']]), ...Core.manualCashTypes(App.state, kind).map((t) => [t.key, t.label])], chosen)}`;
    UI.dialog({
      title: kind === 'in' ? 'Kassaga kirim' : 'Kassadan chiqim',
      body: html`
        <p class="mute">${kind === 'in' ? "Savdo va qarz to'lovlari kassaga o'zi tushadi, ularni bu yerda yozmang." : "Tovar uchun to'langan pulni bu yerda yozmang: Kirim hujjatida yoki yetkazib beruvchi sahifasida yoziladi."}</p>
        ${field('Summa', UI.moneyInput('amount', null, 'placeholder="0"'))}
        <div class="field"><span class="label">Nima uchun</span><div class="with-btn"><div data-live="types"></div><button type="button" class="btn" data-act="type-add">${icon('plus', 18)} Yangi tur</button></div></div>
        ${UI.seg(kind === 'in' ? 'Qaysi kassaga' : 'Qaysi kassadan', 'method', UI.methodOptions, 'cash')}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      live: { types },
      actions: { 'type-add': (el, self) => App.forms.cashType({ kind, onSaved: (type) => { chosen = type.id; self.refresh(); } }) },
      onInput: (el) => { if (el.name === 'category') chosen = el.value; },
      onSubmit: async (values) => {
        await App.commit((s) => Core.addCash(s, values));
        toast(`${som(values.amount)} ${kind === 'in' ? 'kirim' : 'chiqim'} yozildi`);
      },
      focus: '#f-amount',
    });
  }

  function openMove() {
    const { kassa } = App.state;
    const options = Core.METHODS.map((m) => [m, `${Core.METHOD_LABELS[m]}: ${money(kassa[m])}`]);
    UI.dialog({
      title: "Kassalar orasida o'tkazish",
      body: html`
        <p class="mute">Masalan, naqd pul kartaga qo'yildi. Umumiy kassa o'zgarmaydi.</p>
        <div class="two">${field('Qayerdan', UI.select('from', options, 'cash'))}${field('Qayerga', UI.select('to', options, 'card'))}</div>
        ${field('Summa', UI.moneyInput('amount', null, 'placeholder="0"'))}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary wide">O'tkazish</button>`,
      onSubmit: async (values) => {
        await App.commit((s) => Core.moveCash(s, values));
        toast(`${som(values.amount)} o'tkazildi`);
      },
      focus: '#f-amount',
    });
  }

  // ---------- Smenalar ----------
  // Smena — kassa ikki marta yopilgan oraliq. Kunni yopish smenani ham yopadi.

  const shiftView = { limit: 60 };
  const diffCell = (diff) => (diff === 0 ? html`<span class="ok">to'g'ri</span>` : html`<b class="${diff < 0 ? 'bad' : 'ok'}">${diff > 0 ? '+' : ''}${money(diff)}</b>`);
  const when = (ts) => `${Fmt.dateLong(Fmt.dayKey(ts))}, ${Fmt.time(ts)}`;
  const startOf = (shift) => shift.since || shift.first;
  const shiftCols = () => [
    { label: 'Yopilgan', role: 'main', get: (s) => `${Fmt.dateShort(s.closing.day)} ${Fmt.time(s.closing.ts)}`, view: (s) => html`<button type="button" class="link" data-act="shift-open" data-id="${s.closing.id}">${when(s.closing.ts)}</button>` },
    ...(App.state.sellers.size ? [{ label: 'Yopgan', get: (s) => App.sellerName(s.closing.by) }] : []),
    { label: 'Sotuvlar', as: 'count', get: (s) => s.count, opt: true },
    { label: 'Savdo', as: 'money', get: (s) => s.net },
    { label: 'Kutilgan naqd', as: 'money', get: (s) => s.closing.expected },
    { label: 'Sanalgan naqd', as: 'money', get: (s) => s.closing.counted },
    { label: 'Olib ketildi', as: 'money', get: (s) => s.closing.taken || null, opt: true },
    { label: 'Farqi', as: 'money', role: 'sum', get: (s) => s.closing.diff, view: (s) => diffCell(s.closing.diff) },
  ];
  const closedShifts = () => Stats.shifts(App.state).filter((s) => s.closing).reverse();

  App.pages.smenalar = {
    title: 'Smenalar',
    view: shiftView,
    excel: () => ['Smenalar', shiftCols(), closedShifts()],
    render() {
      const { state } = App;
      const now = Stats.shifts(state).at(-1);
      const rows = closedShifts();
      return html`
        <div class="page-head"><div><h1>Smenalar</h1><p class="mute">Kunni yopganingizda smena yopiladi va keyingisi boshlanadi</p></div>
          <div class="btn-row">${rows.length ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn primary" data-act="day-close">${icon('lock', 18)} Smenani yopish</button></div></div>
        <section class="card"><h2>Hozirgi smena${startOf(now) ? html` <span class="badge ok">${when(startOf(now))} dan</span>` : ''}</h2>
          ${UI.stats([
            { label: "Boshida naqd", value: money(now.opening), tone: 'plain' },
            { label: 'Naqd kirim', value: money(now.in.cash), tone: 'plain' },
            { label: 'Naqd chiqim', value: money(now.out.cash), tone: 'plain' },
            { label: "Kassada bo'lishi kerak", value: money(state.kassa.cash), note: 'naqd pul' },
            { label: 'Savdo', value: money(now.net), tone: 'plain', note: `${now.count} ta sotuv` },
          ], 'small')}</section>
        <section class="card"><h2>Yopilgan smenalar</h2>${rows.length ? html`${UI.table(shiftCols(), rows, { limit: shiftView.limit })}${UI.more(shiftView, rows.length, 60)}` : UI.empty("Hali smena yopilmagan. Kechqurun naqd pulni sanab, smenani yoping: dastur kam yoki ortiqcha chiqqanini ko'rsatadi.")}</section>`;
    },
  };

  function openShift(id) {
    const shift = Stats.shifts(App.state).find((s) => s.closing && s.closing.id === id);
    const { closing } = shift;
    const line = (label, row) => html`<tr><td class="main">${label}</td>${Core.METHODS.map((m) => html`<td class="num ${row[m] ? '' : 'zero'}" data-l="${Core.METHOD_LABELS[m]}">${money(row[m])}</td>`)}</tr>`;
    UI.dialog({
      title: `Smena, ${Fmt.dateLong(closing.day)}`,
      body: html`
        <p class="mute">${startOf(shift) ? `${when(startOf(shift))} – ` : ''}${when(closing.ts)}${App.sellerName(closing.by) ? `, ${App.sellerName(closing.by)} yopgan` : ''}</p>
        <table class="table kassa-table"><thead><tr><th></th>${Core.METHODS.map((m) => html`<th class="num">${Core.METHOD_LABELS[m]}</th>`)}</tr></thead>
          <tbody>${line('Kirim', shift.in)}${line('Chiqim', shift.out)}</tbody></table>
        <dl class="sums">
          <div><dt>Savdo, ${shift.count} ta sotuv</dt><dd>${money(shift.net)}</dd></div>
          <div><dt>Boshida naqd</dt><dd>${money(shift.opening)}</dd></div>
          <div><dt>Kutilgan naqd</dt><dd>${money(closing.expected)}</dd></div>
          <div class="strong"><dt>Sanalgan naqd</dt><dd>${money(closing.counted)}</dd></div>
          <div><dt>Farqi</dt><dd>${diffCell(closing.diff)}</dd></div>
          <div><dt>Olib ketildi</dt><dd>${money(closing.taken)}</dd></div>
          <div><dt>Keyingi smenaga qoldi</dt><dd>${money(closing.counted - closing.taken)}</dd></div>
        </dl>${closing.note ? html`<p>Izoh: ${closing.note}</p>` : ''}`,
      foot: html`<button type="submit" class="btn primary wide">Yopish</button>`,
    });
  }

  // ---------- Kirim-chiqim turlari ----------

  function typeList(kind, title) {
    const { state } = App;
    const month = Fmt.dayKey().slice(0, 7);
    const spent = new Map();
    for (const m of state.cashMoves) if (m.day.startsWith(month)) spent.set(m.category, (spent.get(m.category) || 0) + m.amount);
    return html`
      <section class="card"><div class="card-head"><h2>${title}</h2><button type="button" class="link" data-act="type-edit" data-kind="${kind}">Yangi tur</button></div>
        ${UI.table([
          { label: 'Nomi', role: 'main', view: (t) => t.label },
          { label: 'Shu oyda', as: 'money', role: 'sum', view: (t) => (spent.get(t.key) ? html`<b>${money(spent.get(t.key))}</b>` : html`<span class="mute">0</span>`) },
          { label: '', role: 'acts', view: (t) => (t.own ? html`<button type="button" class="icon-btn" data-act="type-edit" data-id="${t.key}" aria-label="${t.label} — tahrirlash">${icon('edit', 18)}</button>` : '') },
        ], Core.manualCashTypes(state, kind), { cls: 'keep' })}</section>`;
  }

  App.pages.toifalar = {
    title: 'Kirim-chiqim turlari',
    render: () => html`
      <div class="page-head"><div><h1>Kirim-chiqim turlari</h1><p class="mute">Pul nimaga ketayotgani hisobotda shu turlar bo'yicha ajratib ko'rsatiladi</p></div></div>
      <div class="columns">${typeList('out', 'Chiqim turlari')}${typeList('in', 'Kirim turlari')}</div>`,
  };

  App.forms.cashType = ({ id, kind = 'out', onSaved } = {}) => {
    const old = id ? App.state.cashTypes.get(id) : null;
    UI.dialog({
      title: old ? 'Tur' : (kind === 'in' ? 'Yangi kirim turi' : 'Yangi chiqim turi'), size: 'narrow',
      body: field('Nomi', UI.textInput('label', old ? old.label : '', `maxlength="60" placeholder="Masalan: ${kind === 'in' ? 'Ijaradan tushum' : "Qo'riqlash xizmati"}"`)),
      foot: html`${old ? html`<button type="button" class="btn ghost-bad" data-act="type-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'type-delete': (el, self) => App.attempt(async () => {
          await App.commit((s) => Core.archiveRecord(s, 'cashTypes', id));
          self.close();
          toast("Tur o'chirildi, eski yozuvlari qoladi");
        }),
      },
      onSubmit: async ({ label }) => {
        const { record } = await App.commit((s) => Core.saveCashType(s, { id, label, kind }));
        toast('Saqlandi');
        if (onSaved) onSaved(record);
      },
      focus: '#f-label',
    });
  };

  Object.assign(App.actions, {
    'cash-add': (el) => openCash(el.dataset.kind),
    'cash-move': openMove,
    'shift-open': (el) => openShift(el.dataset.id),
    'type-edit': (el) => App.forms.cashType({ id: el.dataset.id, kind: el.dataset.kind }),
    'cash-cancel': (el) => App.attempt(async () => {
      const move = App.state.cashMoves.find((m) => m.id === el.dataset.id);
      const also = move.debtMoveId ? ' Mijozning qarzi ham qaytib tiklanadi.' : move.supplierMoveId ? ' Yetkazib beruvchiga qarzimiz ham qaytib tiklanadi.' : '';
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${labelOf(move)}, ${som(move.amount)}: kassa avvalgi holatga qaytadi.${also}`,
      });
      if (!ok) return;
      await App.commit((s) => Goods.cancelCash(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
  });
})();
