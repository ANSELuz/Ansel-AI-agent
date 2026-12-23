// Yetkazib beruvchilar: kimdan qancha tovar keldi, qancha to'landi va qancha qarzimiz bor.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const view = { q: '', show: 'all', limit: 100, sortBy: -1, sortUp: false };
  const nameOf = (id) => App.state.suppliers.get(id).name;
  const NO_STATS = { bought: 0, paid: 0, returned: 0, docs: 0, last: null, products: new Set() };
  const statsOf = (id) => Goods.supplierStats(App.state).get(id) || NO_STATS;
  const debtOf = (id) => Goods.supplierDebtOf(App.state, id);

  // Musbat — biz qarzdormiz, manfiy — oldindan to'lab qo'yganmiz
  const owes = (n) => (n > 0 ? html`<b class="debt">${money(n)}</b>` : n < 0 ? html`<span class="ok">oldindan to'langan ${money(-n)}</span>` : html`<span class="mute">qarzimiz yo'q</span>`);

  // ---------- Ro'yxat ----------

  const cols = [
    { label: 'Nomi', role: 'main', get: (s) => s.name, view: (s) => html`<a class="link" href="#yetkazuvchi-${s.id}">${s.name}</a>${s.address || s.note ? html`<small>${[s.address, s.note].filter(Boolean).join(' · ')}</small>` : ''}` },
    { label: 'Telefon', get: (s) => s.phone, view: (s) => UI.phone(s.phone) || UI.nil, cls: 'nowrap' },
    { label: 'Kirimlar', as: 'count', get: (s) => statsOf(s.id).docs || null, opt: true },
    { label: 'Kelgan tovar', as: 'money', get: (s) => statsOf(s.id).bought || null },
    { label: "To'langan", as: 'money', get: (s) => statsOf(s.id).paid || null },
    { label: 'Oxirgi kirim', as: 'day', get: (s) => statsOf(s.id).last, opt: true },
    { label: 'Qarzimiz', as: 'money', role: 'sum', get: (s) => debtOf(s.id), view: (s) => owes(debtOf(s.id)) },
    { label: '', role: 'acts', view: (s) => (debtOf(s.id) > 0 ? html`<button type="button" class="btn small" data-act="supplier-pay" data-id="${s.id}">To'lov</button>` : '') },
  ];

  const SHOW = [['all', 'Hammasi', () => true], ['debt', 'Qarzimiz bor', (s) => debtOf(s.id) > 0], ['ahead', "Oldindan to'langan", (s) => debtOf(s.id) < 0]];
  function found() {
    const text = Fmt.key(view.q);
    const digits = Fmt.phoneDigits(view.q);
    return Goods.activeSuppliers(App.state).filter((s) => !text || Fmt.key(`${s.name} ${s.address} ${s.note}`).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(s.phone).includes(digits)));
  }
  const listed = () => found().filter(SHOW.find(([key]) => key === view.show)[2]);

  function list() {
    if (Goods.activeSuppliers(App.state).length === 0) {
      return html`<section class="card">${UI.empty("Hali yetkazib beruvchi yo'q. Kimdan tovar olishingizni qo'shing: undan qancha tovar kelgani, qancha to'laganingiz va qarzingiz ko'rinib turadi.", html`<button type="button" class="btn primary" data-act="supplier-edit">${icon('plus')} Yetkazib beruvchi qo'shish</button>`)}</section>`;
    }
    const all = found();
    const chips = SHOW.map(([key, label, test]) => [key, label, all.filter(test).length]).filter(([key, , n]) => key !== 'ahead' || n || view.show === key);
    const rows = listed();
    return html`${UI.chips('show', chips, view.show)}
      <section class="card">${rows.length ? html`${UI.table(cols, rows, { sort: view, limit: view.limit })}${UI.more(view, rows.length, 100)}` : UI.empty('Bunday yetkazib beruvchi topilmadi.')}</section>`;
  }

  App.pages.yetkazuvchilar = {
    title: 'Yetkazib beruvchilar',
    view,
    live: { list },
    excel: () => ['Yetkazib beruvchilar', cols, listed()],
    render() {
      const all = Goods.activeSuppliers(App.state);
      const owed = Core.sum(all, (s) => Math.max(0, debtOf(s.id)));
      const ahead = Core.sum(all, (s) => Math.max(0, -debtOf(s.id)));
      return html`
        <div class="page-head"><h1>Yetkazib beruvchilar <span class="badge blue">${all.length}</span></h1>
          <div class="btn-row">${all.length ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn primary" data-act="supplier-edit">${icon('plus')} Yangi yetkazib beruvchi</button></div></div>
        ${all.length ? UI.stats([
          { label: 'Jami qarzimiz', value: money(owed), tone: owed ? 'debt' : 'plain', note: `${all.filter((s) => debtOf(s.id) > 0).length} ta yetkazib beruvchiga` },
          { label: 'Jami kelgan tovar', value: money(Core.sum(all, (s) => statsOf(s.id).bought)) },
          { label: "Jami to'langan", value: money(Core.sum(all, (s) => statsOf(s.id).paid)) },
          ahead ? { label: "Oldindan to'langan", value: money(ahead) } : null,
        ]) : ''}
        <div class="toolbar">${UI.search('supplier-find', 'q', view.q, 'Nomi, telefon yoki manzil')}</div>
        <div data-live="list"></div>`;
    },
  };

  // ---------- Bitta yetkazib beruvchi ----------

  const card = { tab: 'ledger', limit: 100 };
  const MOVES = { purchase: 'Kirim', payment: "To'lov", return: 'Tovar qaytarildi', opening: 'Dasturdan oldingi qarz' };

  function ledgerTable(id) {
    const { state } = App;
    const rows = Goods.supplierLedger(state, id).reverse();
    if (rows.length === 0) return html`<p class="mute">Hali hisob-kitob bo'lmagan.</p>`;
    const gone = ({ move }) => state.reversed.has(move.id) || Boolean(move.reversalOf);
    const doc = (move) => move.docId && state.docs.get(move.docId);
    return html`${UI.table([
      { label: 'Sanasi', view: ({ move }) => `${Fmt.dateLong(move.day)}, ${Fmt.time(move.ts)}`, cls: 'nowrap' },
      {
        label: 'Amal', role: 'main',
        view: ({ move }) => html`${move.reversalOf ? 'Bekor qilindi: ' : ''}${MOVES[move.type]}${move.method ? `, ${Core.METHOD_LABELS[move.method].toLowerCase()}` : ''}${state.reversed.has(move.id) ? html` <span class="badge">bekor qilingan</span>` : ''}
          ${doc(move) ? html`<small><a class="link" href="#hujjat-${move.docId}">${Goods.titleOf(doc(move))}</a></small>` : move.note ? html`<small>${move.note}</small>` : ''}`,
      },
      { label: 'Summa', as: 'money', view: ({ move }) => html`<b class="${move.amount > 0 ? 'debt' : 'ok'}">${move.amount > 0 ? '+' : ''}${money(move.amount)}</b>` },
      { label: 'Keyin qarzimiz', as: 'money', role: 'sum', get: (r) => r.balance },
      { label: '', role: 'acts', view: ({ move }) => (Goods.canCancelSupplierMove(state, move) ? html`<button type="button" class="link mute" data-act="supplier-cancel" data-id="${move.id}">Bekor qilish</button>` : '') },
    ], rows.slice(0, card.limit), { gone })}${UI.more(card, rows.length, 100)}`;
  }

  function docsTable(id) {
    const docs = [...Goods.docsOf(App.state, 'in'), ...Goods.docsOf(App.state, 'out')].filter((d) => d.supplierId === id).sort((a, b) => (b.doneAt || b.ts) - (a.doneAt || a.ts));
    if (docs.length === 0) return html`<p class="mute">Hali kirim bo'lmagan.</p>`;
    const badge = { draft: html` <span class="badge warn">qoralama</span>`, canceled: html` <span class="badge">bekor qilingan</span>` };
    return html`${UI.table([
      { label: 'Hujjat', role: 'main', view: (d) => html`<a class="link" href="#hujjat-${d.id}">${Goods.titleOf(d)}</a>${badge[d.status] || ''}` },
      { label: 'Sanasi', view: (d) => Fmt.dateLong(Goods.dayOf(d)), cls: 'nowrap' },
      { label: 'Tovarlar', role: 'wide-cell', view: (d) => UI.goodsText(d.lines.slice(0, 4).map((l) => ({ ...App.state.products.get(l.productId), qty: l.qty || 0 }))) + (d.lines.length > 4 ? ` va yana ${d.lines.length - 4} xil` : '') },
      { label: "To'landi", as: 'money', get: (d) => (d.type === 'in' && d.status === 'done' ? d.paid : null) },
      { label: 'Summa', as: 'money', role: 'sum', view: (d) => (d.total === undefined ? UI.nil : html`<b>${d.type === 'out' ? '−' : ''}${money(d.total)}</b>`) },
    ], docs.slice(0, card.limit), { gone: (d) => d.status === 'canceled' })}${UI.more(card, docs.length, 100)}`;
  }

  // Undan kelgan tovarlar: jami soni, oxirgi kelish narxi va hozirgi qoldiq
  function goodsTable(id) {
    const { state } = App;
    const rows = new Map();
    for (const doc of Goods.docsOf(state, 'in')) {
      if (doc.supplierId !== id || doc.status !== 'done') continue;
      for (const line of doc.lines) {
        const row = rows.get(line.productId) || { product: state.products.get(line.productId), qty: 0, cost: line.cost, day: doc.doneDay, sum: 0 };
        row.qty = Core.round3(row.qty + line.qty);
        row.sum += Core.lineSum(line.qty, line.cost);
        rows.set(line.productId, row);
      }
    }
    if (rows.size === 0) return html`<p class="mute">Hali undan tovar kelmagan.</p>`;
    return UI.table([
      { label: 'Tovar', role: 'main', view: (r) => App.goodsCell(r.product) },
      { label: 'Jami keldi', as: 'qty', get: (r) => r.qty, unit: (r) => r.product.unit },
      { label: 'Oxirgi kelish narxi', as: 'money', get: (r) => r.cost },
      { label: 'Oxirgi marta', as: 'day', get: (r) => r.day },
      { label: 'Omborda', as: 'qty', get: (r) => Core.stockOf(state, r.product.id), unit: (r) => r.product.unit },
      { label: 'Summa', as: 'money', role: 'sum', get: (r) => r.sum },
    ], [...rows.values()].sort((a, b) => b.sum - a.sum));
  }

  const TABS = [['ledger', 'Hisob-kitob', ledgerTable], ['docs', 'Kirimlar', docsTable], ['goods', 'Tovarlari', goodsTable]];

  App.pages.yetkazuvchi = {
    title: 'Yetkazib beruvchi',
    parent: 'yetkazuvchilar',
    view: card,
    render(id) {
      const s = App.state.suppliers.get(id);
      if (!s) return html`<div class="page-head"><h1>Yetkazib beruvchi topilmadi</h1></div><p><a class="link" href="#yetkazuvchilar">Ro'yxatga qaytish</a></p>`;
      const debt = debtOf(id);
      const stats = statsOf(id);
      return html`
        <a class="link back" href="#yetkazuvchilar">${icon('left', 18)} Yetkazib beruvchilar</a>
        <div class="page-head">
          <div><h1>${s.name}${s.archived ? html` <span class="badge">o'chirilgan</span>` : ''}</h1><p class="mute">${s.phone || s.address || s.note ? UI.dots([UI.phone(s.phone), s.address, s.note]) : 'Telefon va manzil yozilmagan'}</p></div>
          ${s.archived ? '' : html`<div class="btn-row">
            <button type="button" class="btn primary" data-act="supplier-pay" data-id="${id}">${icon('wallet', 18)} To'lov</button>
            <button type="button" class="btn" data-act="doc-new" data-type="in" data-supplier="${id}">${icon('truck', 18)} Yangi kirim</button>
            <button type="button" class="btn" data-act="supplier-debt" data-id="${id}">${icon('plus', 18)} Eski qarz</button>
            <button type="button" class="btn" data-act="supplier-edit" data-id="${id}">${icon('edit', 18)} Tahrirlash</button></div>`}
        </div>
        ${UI.stats([
          debt < 0 ? { label: "Oldindan to'langan", value: money(-debt), tone: 'ok', note: 'keyingi kirimdan ayriladi' } : { label: 'Qarzimiz', value: debt ? money(debt) : "Yo'q", tone: debt ? 'debt' : 'plain' },
          { label: 'Kelgan tovar', value: money(stats.bought), note: `${stats.docs} ta kirim${stats.products.size ? `, ${stats.products.size} xil tovar` : ''}` },
          { label: "To'langan", value: money(stats.paid), note: stats.returned ? `${money(stats.returned)} tovar qaytarilgan` : '' },
          { label: 'Oxirgi kirim', value: stats.last ? Fmt.dateLong(stats.last) : '—', tone: 'plain' },
        ])}
        <section class="card">${UI.tabs('tab', TABS.map(([key, label]) => [key, label]), card.tab, 'page-tabs')}${TABS.find(([key]) => key === card.tab)[2](id)}</section>`;
    },
  };

  // ---------- Oynalar ----------

  App.forms.supplier = ({ id, onSaved } = {}) => {
    const old = id ? App.state.suppliers.get(id) : null;
    UI.dialog({
      title: old ? "Yetkazib beruvchi ma'lumotlari" : 'Yangi yetkazib beruvchi', size: 'drawer',
      body: html`
        ${field('Nomi', UI.textInput('name', old ? old.name : '', 'maxlength="120" placeholder="Masalan: Buxoro Mebel fabrikasi"'))}
        ${field('Telefon', UI.textInput('phone', old ? old.phone : '', 'maxlength="40" inputmode="tel" placeholder="+998"'))}
        ${field('Manzil', UI.textInput('address', old ? old.address : '', 'maxlength="200" placeholder="Ixtiyoriy"'))}
        ${field('Izoh', UI.textInput('note', old ? old.note : '', 'maxlength="300" placeholder="Ixtiyoriy"'))}
        ${old ? '' : field('Hozir unga qancha qarzimiz bor', UI.moneyInput('debt', null, 'placeholder="0"'), "Dasturdan oldingi qarz. Bo'lmasa, bo'sh qoldiring")}`,
      foot: html`
        ${old ? html`<button type="button" class="btn ghost-bad" data-act="supplier-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'supplier-delete': (el, self) => App.attempt(async () => {
          const ok = await UI.ask({ title: "Yetkazib beruvchini o'chirish", text: `${old.name} ro'yxatdan olib tashlanadi. Eski kirim va to'lovlar tarixda qoladi.`, ok: "O'chirish", danger: true });
          if (!ok) return;
          await App.commit((s) => Goods.archiveSupplier(s, id));
          self.close();
          App.go('yetkazuvchilar');
          toast("Yetkazib beruvchi o'chirildi");
        }),
      },
      onSubmit: async (values) => {
        const { record } = await App.commit((s) => Goods.saveSupplier(s, { ...values, id }));
        toast(old ? 'Saqlandi' : `${record.name} qo'shildi`);
        if (onSaved) onSaved(record);
      },
      focus: '#f-name',
    });
  };

  App.forms.supplierPay = (id) => {
    const debt = debtOf(id);
    const sync = (self) => {
      const left = debt - (self.values().amount || 0);
      const out = self.el.querySelector('.pay-result');
      out.className = `pay-result ${left > 0 ? 'debt' : 'ok'}`;
      out.innerHTML = html`<span>${left < 0 ? "Oldindan to'lov bo'lib turadi" : 'Keyin qarzimiz qoladi'}</span><strong>${som(Math.abs(left))}</strong>`;
    };
    const self = UI.dialog({
      title: "Yetkazib beruvchiga to'lov",
      body: html`
        <div class="pay-total"><span>${nameOf(id)}${debt < 0 ? ", oldindan to'langan" : 'ga qarzimiz'}</span><strong>${som(Math.abs(debt))}</strong></div>
        ${field("Qancha to'laymiz", UI.moneyInput('amount', null, 'placeholder="0"'))}
        ${debt > 0 ? html`<div class="chips"><button type="button" data-act="pay-all">Hammasi: ${money(debt)}</button></div>` : ''}
        ${UI.seg('Qaysi kassadan', 'method', UI.methodOptions, 'cash')}
        <p class="mute">Kassada: ${UI.byMethod(App.state.kassa)}</p>
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}
        <div class="pay-result"></div>`,
      foot: html`<button type="submit" class="btn primary wide">To'lovni saqlash</button>`,
      actions: { 'pay-all': (el, dlg) => { dlg.form.elements.amount.value = money(debt); sync(dlg); } },
      onInput: (el, dlg) => sync(dlg),
      onSubmit: async (values) => {
        await App.commit((s) => Goods.paySupplier(s, { ...values, supplierId: id }));
        toast(`${nameOf(id)}: ${som(values.amount)} to'landi`);
      },
      focus: '#f-amount',
    });
    sync(self);
  };

  App.forms.supplierDebt = (id) => UI.dialog({
    title: "Eski qarzimizni qo'shish", size: 'narrow',
    body: html`
      <p class="mute">Dasturdan oldin ${nameOf(id)}dan qarzga olingan tovar uchun. Ombor va kassaga ta'sir qilmaydi.</p>
      ${field('Qarz summasi', UI.moneyInput('amount', null, 'placeholder="0"'))}
      ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Masalan: 10 ta divan uchun"'))}`,
    foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
    onSubmit: async (values) => {
      await App.commit((s) => Goods.addSupplierDebt(s, { ...values, supplierId: id }));
      toast(`${nameOf(id)}ga ${som(values.amount)} qarz yozildi`);
    },
    focus: '#f-amount',
  });

  Object.assign(App.actions, {
    'supplier-edit': (el) => App.forms.supplier({ id: el.dataset.id, onSaved: (s) => { if (!el.dataset.id) App.go(`yetkazuvchi-${s.id}`); } }),
    'supplier-pay': (el) => App.forms.supplierPay(el.dataset.id),
    'supplier-debt': (el) => App.forms.supplierDebt(el.dataset.id),
    'supplier-cancel': (el) => App.attempt(async () => {
      const move = App.state.supplierMoves.find((m) => m.id === el.dataset.id);
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${MOVES[move.type]}, ${som(Math.abs(move.amount))}: hisob avvalgi holatga qaytadi${move.cashMoveId ? ', pul kassaga qaytadi' : ''}.`,
      });
      if (!ok) return;
      await App.commit((s) => Goods.cancelSupplierMove(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
  });
})();
