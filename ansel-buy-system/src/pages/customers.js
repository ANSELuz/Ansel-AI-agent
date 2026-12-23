// Mijozlar va qarzlar: mijozlar bazasi, guruhlar, kim qancha qarzdor, qarzga nima berilgan, to'lov qabul qilish.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const nameOf = (id) => App.state.customers.get(id).name;
  const debtOf = (c) => Core.debtOf(App.state, c.id);

  // ---------- Qarzga berilgan tovarlar jadvali ----------

  const goodsOf = (row) => (row.sale ? row.goods.map((g) => `${g.name} × ${Fmt.qty(g.qty)}${g.unit === 'dona' ? '' : ` ${g.unit}`}`).join(', ') : row.note || 'Tovari yozilmagan');
  const debtCols = (showCustomer) => [
    ...(showCustomer ? [
      { label: 'Mijoz', role: 'main', get: (r) => r.customer.name, view: (r) => html`<a class="link" href="#mijoz-${r.customer.id}">${r.customer.name}</a>` },
      { label: 'Telefon', get: (r) => r.customer.phone, screen: false },
    ] : []),
    {
      label: 'Qarzga berilgan tovar', role: showCustomer ? 'wide-cell' : 'main', get: goodsOf,
      view: (r) => (r.sale
        ? html`${r.goods.map((g) => html`<span class="good">${g.name} <b>${Fmt.qty(g.qty)} ${g.unit}</b></span>`)}<button type="button" class="link mute" data-act="sale-open" data-id="${r.sale.id}">Sotuv №${r.sale.no}</button>`
        : html`${goodsOf(r)} <small>daftardagi eski qarz</small>`),
    },
    { label: 'Sanasi', as: 'day', get: (r) => r.day, cls: 'nowrap' },
    {
      label: 'Qaytarishi kerak', as: 'day', get: (r) => r.dueDay,
      view: (r) => html`<button type="button" class="link nowrap" data-act="debt-due" data-id="${r.customer.id}" data-target="${r.id}">${r.dueDay ? Fmt.dateLong(r.dueDay) : "Muddat qo'yish"}</button> ${r.dueDay ? UI.dueBadge(r.dueDay) : ''}`,
    },
    { label: 'Qarz', as: 'money', get: (r) => r.amount },
    { label: "To'langan", as: 'money', get: (r) => r.amount - r.left, view: (r) => (r.amount === r.left ? '0' : money(r.amount - r.left)) },
    { label: 'Qoldi', as: 'money', role: 'sum', get: (r) => r.left, view: (r) => html`<b class="debt">${money(r.left)}</b>` },
    { label: '', role: 'acts', view: (r) => html`<button type="button" class="btn small" data-act="debt-pay" data-id="${r.customer.id}" data-target="${r.id}">To'lov</button>` },
  ];

  // ---------- Oynalar ----------

  const oldDebtFields = () => html`
    <div class="two">
      ${field('Qarz summasi', UI.moneyInput('debt', null, 'placeholder="0"'))}
      ${field('Nima olgan', UI.textInput('goods', '', 'maxlength="300" placeholder="Masalan: 1 ta divan"'))}
    </div>
    <div class="two">
      ${field('Qachon olgan', html`<input type="date" name="sinceDay" max="${Fmt.dayKey()}">`, "Yozilmasa, bugun deb olinadi")}
      ${field('Qachon qaytaradi', html`<input type="date" name="dueDay">`, "Yozilmasa, muddatsiz")}
    </div>`;

  App.forms.customer = ({ id, name = '', withDebt = false, onSaved } = {}) => {
    const old = id ? App.state.customers.get(id) : null;
    const value = (key) => (old ? old[key] || '' : '');
    const inGroups = new Set(old ? old.groupIds : []);
    const groups = () => {
      const list = Core.active(App.state, 'groups');
      return html`<div class="field"><span class="label">Guruhi</span>
        ${list.map((g) => html`<label class="check"><input type="checkbox" data-group="${g.id}" ${inGroups.has(g.id) ? raw('checked') : ''}><span>${g.name}${g.discount ? html` <small>${UI.percent(g.discount)} chegirma</small>` : ''}</span></label>`)}
        <button type="button" class="link" data-act="group-edit">${list.length ? 'Yangi guruh' : "Guruh ochish (masalan, chegirmasi bor doimiy mijozlar)"}</button></div>`;
    };
    UI.dialog({
      title: old ? "Mijoz ma'lumotlari" : 'Yangi mijoz', size: 'drawer',
      body: html`
        ${field('Ismi', UI.textInput('name', old ? old.name : name, 'maxlength="120" placeholder="Masalan: Aziz Karimov"'))}
        <div class="two">
          ${field('Telefon', UI.textInput('phone', value('phone'), 'maxlength="40" inputmode="tel" placeholder="+998"'))}
          ${field("Qo'shimcha telefon", UI.textInput('phone2', value('phone2'), 'maxlength="40" inputmode="tel" placeholder="Ixtiyoriy"'))}
        </div>
        ${field('Manzil', UI.textInput('address', value('address'), 'maxlength="200" placeholder="Ixtiyoriy"'))}
        ${field("Tug'ilgan kuni", html`<input type="date" name="birthday" max="${Fmt.dayKey()}" value="${value('birthday')}">`, 'Shu kun yaqinlashganda bosh sahifada chiqadi')}
        <div data-live="groups"></div>
        ${field('Izoh', UI.textInput('note', value('note'), 'maxlength="300" placeholder="Ixtiyoriy"'))}
        ${old ? '' : html`<details ${raw(withDebt ? 'open' : '')}><summary>Daftardagi eski qarzi bor</summary>${oldDebtFields()}</details>`}`,
      foot: html`
        ${old ? html`<button type="button" class="btn ghost-bad" data-act="customer-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      live: { groups },
      actions: {
        'group-edit': (el, self) => App.forms.group({ onSaved: (group) => { inGroups.add(group.id); self.refresh(); } }),
        'customer-delete': (el, self) => App.attempt(async () => {
          const ok = await UI.ask({ title: "Mijozni o'chirish", text: `${old.name} mijozlar ro'yxatidan olib tashlanadi. Eski sotuvlari hisobotlarda qoladi.`, ok: "O'chirish", danger: true });
          if (!ok) return;
          await App.commit((s) => Core.archiveCustomer(s, old.id));
          self.close();
          App.go('mijozlar');
          toast("Mijoz o'chirildi");
        }),
      },
      onInput: (el) => { const { group } = el.dataset; if (group) { if (el.checked) inGroups.add(group); else inGroups.delete(group); } },
      onSubmit: async (values) => {
        const { customer } = await App.commit((s) => Core.saveCustomer(s, { ...values, id, groupIds: [...inGroups] }));
        toast(old ? 'Saqlandi' : `${customer.name} qo'shildi`);
        if (onSaved) onSaved(customer);
      },
      focus: name ? '#f-phone' : '#f-name',
    });
  };

  App.forms.oldDebt = (customerId = null) => {
    const picker = UI.customerPicker(() => App.state, {
      value: customerId,
      onCreate: (name, done) => App.forms.customer({ name, onSaved: (customer) => done(customer.id) }),
    });
    UI.dialog({
      title: "Eski qarzni qo'shish",
      body: html`
        <p class="mute">Dasturdan oldin berilgan qarz uchun. Ombor va kassaga ta'sir qilmaydi.</p>
        <div class="field"><span class="label">Mijoz</span>${picker.view}</div>
        ${oldDebtFields()}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      live: picker.live, actions: picker.actions,
      onInput: (el, self) => picker.onInput(el, self),
      onSubmit: async (values) => {
        if (!picker.id) throw new Core.UserError('Mijozni tanlang');
        await App.commit((s) => Core.addOldDebt(s, { ...values, customerId: picker.id, amount: values.debt }));
        toast(`${nameOf(picker.id)}: ${som(values.debt)} qarz yozildi`);
      },
      focus: customerId ? '#f-debt' : '#customer-search',
    });
  };

  App.forms.pay = ({ customerId, targetId }) => {
    const { state } = App;
    const total = Core.debtOf(state, customerId);
    const target = targetId ? Core.customerDebts(state, customerId).find((row) => row.id === targetId) : null;
    const max = target ? target.left : total;
    const sync = (self) => {
      const v = self.values();
      const left = total - (v.amount || 0);
      const out = self.el.querySelector('.pay-result');
      out.className = `pay-result ${left > 0 ? 'debt' : 'ok'}`;
      out.innerHTML = left < 0 ? html`Qarzdan ko'p yozildi` : html`<span>Keyin qarzi qoladi</span><strong>${som(left)}</strong>`;
      self.el.querySelector('.forgive-note').hidden = v.method !== 'forgive';
    };
    const self = UI.dialog({
      title: "Qarz to'lovi",
      body: html`
        <div class="pay-total"><span>${nameOf(customerId)} qarzi</span><strong>${som(total)}</strong></div>
        ${target && max !== total ? html`<p class="mute">Shundan ${target.saleId ? `sotuv №${state.sales.get(target.saleId).no}` : 'eski qarz'} bo'yicha ${som(max)}. To'lov shu qarzga yoziladi.</p>` : ''}
        ${field("Qancha to'ladi", UI.moneyInput('amount', null, 'placeholder="0"'))}
        <div class="chips"><button type="button" data-act="pay-all">Hammasi: ${money(max)}</button></div>
        ${UI.seg("Qanday to'ladi", 'method', [...UI.methodOptions, ['forgive', 'Kechildi']], 'cash')}
        <p class="mute forgive-note" hidden>Kechilgan summa kassaga tushmaydi, hisobotda yo'qotish bo'lib ko'rinadi.</p>
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}
        <div class="pay-result"></div>`,
      foot: html`<button type="submit" class="btn primary wide">To'lovni saqlash</button>`,
      actions: { 'pay-all': (el, dlg) => { dlg.form.elements.amount.value = money(max); sync(dlg); } },
      onInput: (el, dlg) => sync(dlg),
      onSubmit: async (values) => {
        await App.commit((s) => Core.payDebt(s, { ...values, customerId, targetId }));
        const left = Core.debtOf(App.state, customerId);
        toast(`${nameOf(customerId)}: ${som(values.amount)} ${values.method === 'forgive' ? 'kechildi' : 'qabul qilindi'}, ${left ? `${som(left)} qarzi qoldi` : 'qarzi qolmadi'}`);
      },
      focus: '#f-amount',
    });
    sync(self);
  };

  App.forms.due = ({ customerId, targetId }) => {
    const row = Core.customerDebts(App.state, customerId).find((r) => r.id === targetId);
    const self = UI.dialog({
      title: 'Qaytarish muddati', size: 'narrow',
      body: html`
        <p>${nameOf(customerId)}, qarzi ${som(row.left)}.${row.dueDay ? ` Hozirgi muddat: ${Fmt.dateLong(row.dueDay)}.` : ''}</p>
        ${UI.dueField('Endi qachon qaytaradi', row.dueDay && row.dueDay >= Fmt.dayKey() ? row.dueDay : Fmt.addDays(Fmt.dayKey(), 7))}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: UI.dueActions,
      onInput: (el, dlg) => UI.syncDue(dlg),
      onSubmit: async ({ dueDay }) => {
        await App.commit((s) => Core.moveDueDay(s, { customerId, targetId, dueDay }));
        toast(`${nameOf(customerId)}: ${dueDay ? `muddat ${Fmt.dateLong(dueDay)}` : 'muddatsiz'}`);
      },
    });
    UI.syncDue(self);
  };

  // ---------- Mijozlar sahifasi ----------

  const view = { q: '', show: 'all', group: '', limit: 100, sortBy: -1, sortUp: false };
  const NONE = { count: 0, total: 0, last: null };
  const statsOf = (c) => Core.customerStats(App.state).get(c.id) || NONE;
  const groupNames = (c) => Core.groupsOf(App.state, c).map((g) => g.name).join(', ');

  const cols = () => [
    { label: 'Mijoz', role: 'main', get: (c) => c.name, view: (c) => html`<a class="link" href="#mijoz-${c.id}">${c.name}</a>${c.address ? html`<small>${c.address}</small>` : ''}` },
    { label: 'Telefon', get: (c) => c.phone, view: (c) => UI.phone(c.phone) || UI.nil, cls: 'nowrap' },
    { label: "Qo'shimcha telefon", get: (c) => c.phone2, screen: false },
    { label: 'Manzil', get: (c) => c.address, screen: false },
    ...(Core.active(App.state, 'groups').length ? [{ label: 'Guruhi', get: groupNames, opt: true }] : []),
    { label: 'Xaridlari', as: 'money', get: (c) => statsOf(c).total || null, view: (c) => (statsOf(c).count ? html`${money(statsOf(c).total)} <small>${statsOf(c).count} ta sotuv</small>` : UI.nil) },
    { label: 'Sotuvlar soni', as: 'count', get: (c) => statsOf(c).count, screen: false },
    { label: 'Oxirgi xarid', as: 'day', get: (c) => statsOf(c).last, opt: true },
    { label: "Tug'ilgan kuni", as: 'day', get: (c) => c.birthday, screen: false },
    { label: 'Izoh', get: (c) => c.note, screen: false },
    { label: 'Qarzi', as: 'money', role: 'sum', get: debtOf, view: (c) => (debtOf(c) ? html`<b class="debt">${money(debtOf(c))}</b>` : html`<span class="mute">qarzi yo'q</span>`) },
    { label: '', role: 'acts', view: (c) => (debtOf(c) ? html`<button type="button" class="btn small" data-act="debt-pay" data-id="${c.id}">To'lov</button>` : '') },
  ];

  const AWAY = 60; // shuncha kundan beri xarid qilmagan mijoz
  const SHOW = [
    ['all', 'Hammasi', () => true],
    ['debt', 'Qarzdorlar', (c) => debtOf(c) > 0],
    ['away', `${AWAY} kundan beri kelmagan`, (c) => statsOf(c).last && Fmt.daysBetween(statsOf(c).last, Fmt.dayKey()) > AWAY],
  ];

  function found() {
    const text = Fmt.key(view.q);
    const digits = Fmt.phoneDigits(view.q);
    return Core.activeCustomers(App.state).filter((c) => (!view.group || c.groupIds.includes(view.group))
      && (!text || Fmt.key(`${c.name} ${c.address} ${c.note}`).includes(text) || (digits.length >= 3 && [c.phone, c.phone2].some((phone) => Fmt.phoneDigits(phone).includes(digits)))));
  }
  const listed = () => found().filter(SHOW.find(([key]) => key === view.show)[2]);

  function customerList() {
    if (Core.activeCustomers(App.state).length === 0) {
      return html`<section class="card">${UI.empty("Hali mijoz yo'q. Doimiy xaridorlarni qo'shing: kim nima olgani va qancha qarzi borligi ko'rinib turadi.", html`<button type="button" class="btn primary" data-act="customer-edit">${icon('plus')} Mijoz qo'shish</button>`)}</section>`;
    }
    const all = found();
    const chips = SHOW.map(([key, label, test]) => [key, label, all.filter(test).length]).filter(([key, , n]) => key !== 'away' || n || view.show === key);
    const rows = listed();
    return html`${UI.chips('show', chips, view.show)}
      <section class="card">${rows.length ? html`${UI.table(cols(), rows, { sort: view, limit: view.limit })}${UI.more(view, rows.length, 100)}` : UI.empty('Bunday mijoz topilmadi.')}</section>`;
  }

  App.pages.mijozlar = {
    title: 'Mijozlar',
    view,
    live: { customers: customerList },
    excel: () => ['Mijozlar', cols(), listed()],
    render() {
      const { state } = App;
      const groups = Core.active(state, 'groups');
      if (view.group && !groups.some((g) => g.id === view.group)) view.group = '';
      const all = Core.activeCustomers(state);
      return html`
        <div class="page-head"><h1>Mijozlar <span class="badge blue">${all.length}</span></h1>
          <div class="btn-row">${all.length ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn primary" data-act="customer-edit">${icon('plus')} Yangi mijoz</button></div></div>
        <div class="toolbar">
          ${UI.search('customer-find', 'q', view.q, 'Ism, telefon yoki manzil')}
          ${groups.length ? UI.filter('group', [['', 'Hamma guruh'], ...groups.map((g) => [g.id, g.name])], view.group, 'Guruh') : ''}
        </div>
        <div data-live="customers"></div>`;
    },
  };

  // ---------- Bitta mijoz ----------

  const card = { tab: 'ledger', limit: 100 };
  const LEDGER = { sale: 'Sotuv', return: 'Tovar qaytdi', payment: "Qarz to'lovi", writeoff: 'Qarzdan kechildi', opening: 'Daftardagi eski qarz' };

  const ledgerCols = [
    { label: 'Sanasi', get: (r) => Fmt.dateShort(r.day), view: (r) => `${Fmt.dateLong(r.day)}, ${Fmt.time(r.ts)}`, cls: 'nowrap' },
    {
      label: 'Amal', role: 'main', get: (r) => `${LEDGER[r.type]}${r.sale ? ` №${r.sale.no}` : ''}`,
      view: (r) => {
        if (r.sale) return html`<button type="button" class="link" data-act="sale-open" data-id="${r.sale.id}">${LEDGER[r.type]} №${r.sale.no}</button><small>${UI.goodsText(r.ret ? r.ret.items : r.sale.items)}</small>`;
        return html`${r.move.reversalOf ? 'Bekor qilindi: ' : ''}${LEDGER[r.type]}${r.move.method ? `, ${Core.METHOD_LABELS[r.move.method].toLowerCase()}` : ''}${App.state.reversed.has(r.id) ? html` <span class="badge">bekor qilingan</span>` : ''}${r.move.note ? html`<small>${r.move.note}</small>` : ''}`;
      },
    },
    { label: 'Tovarlar', get: (r) => (r.sale ? UI.goodsText(r.ret ? r.ret.items : r.sale.items) : r.move.note), screen: false },
    { label: 'Summa', as: 'money', get: (r) => r.amount },
    { label: "Qarz o'zgarishi", as: 'money', get: (r) => r.delta, view: (r) => (r.delta ? html`<b class="${r.delta > 0 ? 'debt' : 'ok'}">${r.delta > 0 ? '+' : ''}${money(r.delta)}</b>` : '0') },
    { label: 'Keyin qarzi', as: 'money', role: 'sum', get: (r) => r.balance },
    { label: '', role: 'acts', view: (r) => (r.move && !r.move.reversalOf && !App.state.reversed.has(r.id) ? html`<button type="button" class="link mute" data-act="debt-cancel" data-id="${r.id}">Bekor qilish</button>` : '') },
  ];
  function ledgerTable(id) {
    const rows = Core.ledger(App.state, id).reverse();
    if (rows.length === 0) return html`<p class="mute">Hali hech qanday amal yo'q.</p>`;
    return html`${UI.table(ledgerCols, rows, { limit: card.limit, gone: (r) => r.move && (App.state.reversed.has(r.id) || r.move.reversalOf) })}${UI.more(card, rows.length, 100)}`;
  }

  function boughtTable(id) {
    const { goods } = Stats.customerCard(App.state, id);
    if (goods.length === 0) return html`<p class="mute">Hali hech narsa olmagan.</p>`;
    return UI.table([
      { label: 'Tovar', role: 'main', get: (g) => g.name },
      { label: 'Soni', as: 'qty', get: (g) => g.qty, unit: (g) => g.unit },
      { label: 'Summa', as: 'money', role: 'sum', get: (g) => g.sum },
    ], goods);
  }

  function notesList(id) {
    const today = Fmt.dayKey();
    const notes = [...App.state.notes.values()].filter((n) => n.customerId === id && !n.archived).sort((a, b) => Number(Boolean(a.doneAt)) - Number(Boolean(b.doneAt)) || b.ts - a.ts);
    return html`
      ${notes.length ? html`<ul class="rows">${notes.map((note) => App.noteRow(note, today))}</ul>` : html`<p class="mute">Qayd yo'q. Masalan, qaysi rangni so'ragani yoki qachon qo'ng'iroq qilish kerakligini yozib qo'ying.</p>`}
      <button type="button" class="btn small" data-act="note-edit" data-customer="${id}">${icon('plus', 18)} Qayd yoki eslatma</button>`;
  }

  const TABS = [['ledger', 'Hisob-kitob', ledgerTable], ['goods', 'Olgan tovarlari', boughtTable], ['notes', 'Qaydlar', notesList]];

  App.pages.mijoz = {
    title: 'Mijoz',
    parent: 'mijozlar',
    view: card,
    excel: (id) => [`Hisob-kitob ${nameOf(id).replace(/[^\p{L}\p{N} ]/gu, '')}`, ledgerCols, Core.ledger(App.state, id)],
    render(id) {
      const { state } = App;
      const c = state.customers.get(id);
      if (!c) return html`<div class="page-head"><h1>Mijoz topilmadi</h1></div><p><a class="link" href="#mijozlar">Mijozlar ro'yxati</a></p>`;
      const debt = Core.debtOf(state, id);
      const s = Stats.customerCard(state, id);
      const open = Core.openDebts(state).filter((row) => row.customer.id === id);
      const groups = Core.groupsOf(state, c);
      const info = [
        ['Telefon', UI.phone(c.phone)], ["Qo'shimcha telefon", UI.phone(c.phone2)], ['Manzil', c.address], ["Tug'ilgan kuni", c.birthday && Fmt.dateLong(c.birthday)],
        ['Guruhi', groups.length ? html`${groups.map((g) => html`<span class="badge blue">${g.name}${g.discount ? ` −${UI.percent(g.discount)}` : ''}</span> `)}` : ''],
        ['Izoh', c.note], ['Birinchi xaridi', s.first && Fmt.dateLong(s.first)], ['Necha marta kelgan', s.visits ? `${s.visits} kun` : ''],
        ['Berilgan chegirma', s.discount ? money(s.discount) : ''], ['Qaytargan tovari', s.returned ? money(s.returned) : ''],
      ].filter(([, text]) => text);
      return html`
        <a class="link back" href="#mijozlar">${icon('left', 18)} Mijozlar</a>
        <div class="page-head">
          <div class="who"><b class="face big">${App.initials(c.name)}</b><div><h1>${c.name}${c.archived ? html` <span class="badge">o'chirilgan</span>` : ''}</h1><p class="mute">${c.phone || c.address ? UI.dots([UI.phone(c.phone), c.address]) : 'Telefon va manzil yozilmagan'}</p></div></div>
          ${c.archived ? '' : html`
            <div class="btn-row">
              ${debt ? html`<button type="button" class="btn primary" data-act="debt-pay" data-id="${id}">${icon('wallet', 18)} To'lov qabul qilish</button>` : ''}
              <button type="button" class="btn" data-act="old-debt" data-id="${id}">${icon('plus', 18)} Eski qarz</button>
              <button type="button" class="btn" data-act="customer-edit" data-id="${id}">${icon('edit', 18)} Tahrirlash</button>
            </div>`}
        </div>
        ${UI.stats([
          { label: 'Hozirgi qarzi', value: debt ? money(debt) : "Yo'q", tone: debt ? 'debt' : 'plain', note: open.length ? `${open.length} ta to'lanmagan qarz` : "hammasi to'langan" },
          { label: 'Xaridlari', value: money(s.net), note: `${s.count} ta sotuv` },
          { label: "O'rtacha chek", value: s.count ? money(s.average) : '—', note: s.count > 1 ? `eng kattasi ${money(s.biggest)}` : '' },
          { label: 'Oxirgi xaridi', value: s.last ? Fmt.dateLong(s.last) : '—', tone: 'plain', note: s.last ? `${Fmt.daysBetween(s.last, Fmt.dayKey())} kun oldin`.replace(/^0 kun oldin$/, 'bugun') : '' },
        ])}
        ${open.length ? html`
          <section class="card"><div class="card-head"><h2>Qarzga olgan tovarlari</h2><button type="button" class="link" data-act="debt-text" data-id="${id}">${Phone.sends ? 'Eslatma yuborish' : 'Eslatma matnidan nusxa'}</button></div>
            ${UI.table(debtCols(false), open)}</section>` : ''}
        <div class="item">
          <section class="card"><h2>Ma'lumot</h2>
            ${info.length ? html`<dl class="sums">${info.map(([label, text]) => html`<div><dt class="mute">${label}</dt><dd class="text">${text}</dd></div>`)}</dl>` : html`<p class="mute">Hali hech narsa yozilmagan.</p>`}</section>
          <section class="card">
            <div class="card-head">${UI.tabs('tab', TABS.map(([key, label]) => [key, label]), card.tab, 'page-tabs')}${card.tab === 'ledger' && s.count ? html`<button type="button" class="link only-local" data-act="excel">Excel</button>` : ''}</div>
            ${TABS.find(([key]) => key === card.tab)[2](id)}</section>
        </div>`;
    },
  };

  // Telegram yoki SMS orqali yuborish uchun tayyor matn
  function reminderText(id) {
    const c = App.state.customers.get(id);
    const shop = Core.settingsOf(App.state);
    const open = Core.openDebts(App.state).filter((row) => row.customer.id === id);
    const due = open.find((row) => row.dueDay);
    return [
      `Assalomu alaykum, ${c.name}!`,
      `${shop.shopName} do'konidan ${som(Core.debtOf(App.state, id))} qarzingiz bor${due ? `, to'lov muddati: ${Fmt.dateShort(due.dueDay)}` : ''}.`,
      ...open.map((row) => `- ${Fmt.dateShort(row.day)}: ${goodsOf(row)}, qoldi ${som(row.left)}`),
      shop.phone ? `Savol bo'lsa: ${shop.phone}` : '',
    ].filter(Boolean).join('\n').replaceAll(Fmt.NBSP, ' ');
  }

  // ---------- Guruhlar ----------

  const groupView = { sortBy: -1, sortUp: false };
  function groupRows() {
    const { state } = App;
    return Core.active(state, 'groups').map((group) => {
      const people = Core.activeCustomers(state).filter((c) => c.groupIds.includes(group.id));
      return { group, people: people.length, total: Core.sum(people, (c) => statsOf(c).total), debt: Core.sum(people, debtOf) };
    });
  }
  const groupCols = [
    { label: 'Guruh', role: 'main', get: (r) => r.group.name, view: (r) => html`<button type="button" class="link" data-act="group-show" data-id="${r.group.id}">${r.group.name}</button>` },
    { label: 'Chegirma', as: 'percent', get: (r) => r.group.discount || null },
    { label: 'Mijozlar', as: 'count', get: (r) => r.people },
    { label: 'Xaridlari', as: 'money', get: (r) => r.total },
    { label: 'Qarzi', as: 'money', role: 'sum', get: (r) => r.debt, view: (r) => (r.debt ? html`<b class="debt">${money(r.debt)}</b>` : '0') },
    { label: '', role: 'acts', view: (r) => html`<button type="button" class="btn small" data-act="group-people" data-id="${r.group.id}">Mijozlarni tanlash</button> <button type="button" class="icon-btn" data-act="group-edit" data-id="${r.group.id}" aria-label="${r.group.name} — tahrirlash">${icon('edit', 18)}</button>` },
  ];

  App.pages.guruhlar = {
    title: 'Mijozlar guruhlari',
    view: groupView,
    render() {
      const rows = groupRows();
      return html`
        <div class="page-head"><div><h1>Mijozlar guruhlari</h1><p class="mute">Guruhdagi mijozga sotayotganda chegirma o'zi taklif qilinadi</p></div>
          <button type="button" class="btn primary" data-act="group-edit">${icon('plus')} Yangi guruh</button></div>
        <section class="card">${rows.length ? UI.table(groupCols, rows, { sort: groupView }) : UI.empty("Hali guruh yo'q. Masalan, \"Doimiy mijozlar\" yoki \"Ulgurji\" guruhini ochib, chegirma foizini belgilang.", html`<button type="button" class="btn primary" data-act="group-edit">${icon('plus')} Guruh ochish</button>`)}</section>`;
    },
  };

  App.forms.group = ({ id, onSaved } = {}) => {
    const old = id ? App.state.groups.get(id) : null;
    UI.dialog({
      title: old ? 'Guruh' : 'Yangi guruh', size: 'narrow',
      body: html`
        ${field('Nomi', UI.textInput('name', old ? old.name : '', 'maxlength="40" placeholder="Masalan: Doimiy mijozlar"'))}
        ${field('Chegirma, %', UI.qtyInput('discount', old && old.discount ? old.discount : null, 'placeholder="0"'), "To'lov oynasida taklif qilinadi, sotuvchi qo'shishi yoki qo'shmasligi mumkin")}`,
      foot: html`${old ? html`<button type="button" class="btn ghost-bad" data-act="group-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'group-delete': (el, self) => App.attempt(async () => {
          if (!await UI.ask({ title: "Guruhni o'chirish", text: `${old.name} guruhi o'chadi, ichidagi mijozlar ro'yxatda qoladi.`, ok: "O'chirish", danger: true })) return;
          await App.commit((s) => Core.archiveRecord(s, 'groups', id));
          self.close();
          toast("Guruh o'chirildi");
        }),
      },
      onSubmit: async (values) => {
        const { record } = await App.commit((s) => Core.saveGroup(s, { ...values, id }));
        toast('Saqlandi');
        if (onSaved) onSaved(record);
      },
      focus: '#f-name',
    });
  };

  // Guruhga kiradigan mijozlarni belgilash
  App.forms.groupPeople = (id) => {
    const group = App.state.groups.get(id);
    const all = Core.activeCustomers(App.state);
    const inside = new Set(all.filter((c) => c.groupIds.includes(id)).map((c) => c.id));
    let q = '';
    const people = () => {
      const text = Fmt.key(q);
      const digits = Fmt.phoneDigits(q);
      const rows = all.filter((c) => !text || Fmt.key(c.name).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(c.phone).includes(digits)));
      if (rows.length === 0) return html`<p class="mute">Bunday mijoz topilmadi.</p>`;
      return html`${rows.slice(0, 200).map((c) => html`<label class="check"><input type="checkbox" data-id="${c.id}" ${inside.has(c.id) ? raw('checked') : ''}><span>${c.name}${c.phone ? html` <small>${c.phone}</small>` : ''}</span></label>`)}${rows.length > 200 ? html`<p class="mute">Qolganini qidiruv orqali toping.</p>` : ''}`;
    };
    UI.dialog({
      title: `${group.name}: mijozlar`, size: 'drawer',
      body: html`<div class="search">${icon('search')}<input type="search" id="people-find" placeholder="Ism yoki telefon" autocomplete="off" aria-label="Mijoz qidirish"></div><div data-live="people"></div>`,
      foot: html`<button type="submit" class="btn primary wide"><span data-live="count"></span></button>`,
      live: { people, count: () => `Saqlash: ${inside.size} ta mijoz` },
      onInput: (el, self) => {
        if (el.id === 'people-find') { q = el.value; self.el.querySelector('[data-live="people"]').innerHTML = people(); return; }
        if (el.checked) inside.add(el.dataset.id); else inside.delete(el.dataset.id);
        self.el.querySelector('[data-live="count"]').textContent = `Saqlash: ${inside.size} ta mijoz`;
      },
      onSubmit: async () => {
        await App.commit((s) => Core.setMembers(s, id, [...inside]));
        toast(`${group.name}: ${inside.size} ta mijoz`);
      },
    });
  };

  // ---------- Qarzlar sahifasi ----------

  const debtView = { tab: 'people', q: '', limit: 100, sortBy: -1, sortUp: false };

  const peopleCols = [
    { label: 'Mijoz', role: 'main', get: (d) => d.customer.name, view: (d) => html`<a class="link" href="#mijoz-${d.customer.id}">${d.customer.name}</a><small>${d.count} ta qarz</small>` },
    { label: 'Telefon', get: (d) => d.customer.phone, view: (d) => UI.phone(d.customer.phone) || UI.nil, cls: 'nowrap' },
    { label: 'Eng yaqin muddat', as: 'day', get: (d) => d.dueDay, view: (d) => UI.dueBadge(d.dueDay) },
    { label: "Muddati o'tgani", as: 'money', get: (d) => d.overdue || null, view: (d) => (d.overdue ? html`<b class="bad">${money(d.overdue)}</b>` : UI.nil) },
    { label: 'Qarzi', as: 'money', role: 'sum', get: (d) => d.debt, view: (d) => html`<b class="debt">${money(d.debt)}</b>` },
    { label: '', role: 'acts', view: (d) => html`<button type="button" class="btn small" data-act="debt-pay" data-id="${d.customer.id}">To'lov</button>` },
  ];

  function debtRows() {
    const { state } = App;
    const text = Fmt.key(debtView.q);
    const digits = Fmt.phoneDigits(debtView.q);
    const byName = (c) => Fmt.key(c.name).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(c.phone).includes(digits));
    if (debtView.tab === 'goods') return Core.openDebts(state).filter((row) => !text || byName(row.customer) || Fmt.key(goodsOf(row)).includes(text));
    return Core.debtors(state).filter((d) => !text || byName(d.customer));
  }

  function debtList() {
    if (Core.openDebts(App.state).length === 0) return UI.empty("Hech kim qarzdor emas. Qarzga sotilgan tovarlar shu yerda ko'rinadi.");
    const rows = debtRows();
    if (rows.length === 0) return UI.empty(debtView.tab === 'goods' ? 'Topilmadi.' : 'Bunday qarzdor topilmadi.');
    const goods = debtView.tab === 'goods';
    return html`${goods ? html`<p class="mute">Qaytish vaqti yaqinlari yuqorida. Jami ${som(Core.sum(rows, (r) => r.left))}</p>` : ''}
      ${UI.table(goods ? debtCols(true) : peopleCols, rows, { sort: goods ? null : debtView, limit: debtView.limit })}${UI.more(debtView, rows.length, 100)}`;
  }

  App.pages.qarzlar = {
    title: 'Qarzlar',
    view: debtView,
    live: { debts: debtList },
    excel: () => (debtView.tab === 'goods' ? ['Qarzga berilgan tovarlar', debtCols(true), debtRows()] : ['Qarzdorlar', peopleCols, debtRows()]),
    render() {
      const { state } = App;
      const today = Fmt.dayKey();
      const open = Core.openDebts(state);
      const debtors = Core.debtors(state, today);
      const late = Core.sum(debtors, (d) => d.overdue);
      const week = open.filter((r) => r.dueDay && r.dueDay >= today && r.dueDay <= Fmt.addDays(today, 7));
      return html`
        <div class="page-head"><h1>Qarzlar</h1>
          <div class="btn-row">${open.length ? html`<button type="button" class="btn only-local" data-act="excel">${icon('download', 18)} Excel</button>` : ''}
            <button type="button" class="btn" data-act="old-debt">${icon('plus')} Eski qarz qo'shish</button></div></div>
        ${UI.stats([
          { label: 'Mijozlar qarzi jami', value: money(Core.totalDebt(state)), tone: debtors.length ? 'debt' : 'plain', note: `${debtors.length} ta mijoz` },
          { label: "Muddati o'tgan", value: money(late), tone: late ? 'bad' : 'plain', note: `${debtors.filter((d) => d.overdue).length} ta mijoz` },
          { label: '7 kun ichida qaytishi kerak', value: money(Core.sum(week, (r) => r.left)), tone: 'plain', note: `${week.length} ta qarz` },
        ])}
        <div class="toolbar">
          ${UI.tabs('tab', [['people', 'Kim qarzdor'], ['goods', 'Qarzga berilgan tovarlar']], debtView.tab)}
          ${UI.search('debt-find', 'q', debtView.q, 'Mijoz, telefon yoki tovar')}
        </div>
        <section class="card" data-live="debts"></section>`;
    },
  };

  Object.assign(App.actions, {
    'customer-edit': (el) => App.forms.customer({
      id: el.dataset.id, withDebt: Boolean(el.dataset.debt),
      onSaved: (customer) => { if (!el.dataset.id && !el.dataset.debt) App.go(`mijoz-${customer.id}`); },
    }),
    'group-edit': (el) => App.forms.group({ id: el.dataset.id }),
    'group-people': (el) => App.forms.groupPeople(el.dataset.id),
    'group-show': (el) => { Object.assign(view, { group: el.dataset.id, q: '', show: 'all' }); App.go('mijozlar'); },
    'old-debt': (el) => App.forms.oldDebt(el.dataset.id || null),
    'debt-text': (el) => UI.sendText(reminderText(el.dataset.id)),
    'debt-pay': (el) => {
      const { id, target, sale } = el.dataset;
      const row = sale ? Core.customerDebts(App.state, id).find((r) => r.saleId === sale) : null;
      App.forms.pay({ customerId: id, targetId: target || (row && row.id) || undefined });
    },
    'debt-due': (el) => App.forms.due({ customerId: el.dataset.id, targetId: el.dataset.target }),
    'debt-cancel': (el) => App.attempt(async () => {
      const move = App.state.debtMoves.find((m) => m.id === el.dataset.id);
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${LEDGER[move.type]}, ${som(Math.abs(move.amount))}: mijozning qarzi avvalgi holatga qaytadi${move.cashMoveId ? ', pul kassadan chiqariladi' : ''}.`,
      });
      if (!ok) return;
      await App.commit((s) => Core.cancelDebtMove(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
  });
})();
