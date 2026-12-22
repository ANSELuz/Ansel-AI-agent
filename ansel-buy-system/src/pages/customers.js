// Mijozlar va qarzlar: mijozlar bazasi, kim qancha qarzdor, qarzga nima berilgan, to'lov qabul qilish.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const nameOf = (id) => App.state.customers.get(id).name;

  // ---------- Qarzga berilgan tovarlar jadvali ----------

  const debtTable = (rows, { showCustomer = true } = {}) => {
    const today = Fmt.dayKey();
    return html`
      <table class="table">
        <thead><tr>${showCustomer ? html`<th>Mijoz</th>` : ''}<th>Qarzga berilgan tovar</th><th>Sanasi</th><th>Qaytarishi kerak</th><th class="num">Qarz</th><th class="num">To'langan</th><th class="num">Qoldi</th><th></th></tr></thead>
        <tbody>${rows.map((row) => html`
          <tr>
            ${showCustomer ? html`<td class="main"><a class="link" href="#mijoz-${row.customer.id}">${row.customer.name}</a></td>` : ''}
            <td class="${showCustomer ? 'wide-cell' : 'main'}">
              ${row.sale
                ? html`${row.goods.map((g) => html`<span class="good">${g.name} <b>${Fmt.qty(g.qty)} ${g.unit}</b></span>`)}<button type="button" class="link mute" data-act="sale-open" data-id="${row.sale.id}">Sotuv №${row.sale.no}</button>`
                : html`${row.note || 'Tovari yozilmagan'} <small>daftardagi eski qarz</small>`}
            </td>
            <td class="nowrap" data-l="Sanasi">${Fmt.dateLong(row.day)}</td>
            <td data-l="Qaytarishi kerak"><button type="button" class="link nowrap" data-act="debt-due" data-id="${row.customer.id}" data-target="${row.id}">${row.dueDay ? Fmt.dateLong(row.dueDay) : "Muddat qo'yish"}</button> ${row.dueDay ? UI.dueBadge(row.dueDay, today) : ''}</td>
            <td class="num" data-l="Qarz">${money(row.amount)}</td>
            <td class="num" data-l="To'langan">${money(row.amount - row.left)}</td>
            <td class="num sum"><b class="debt">${money(row.left)}</b></td>
            <td class="acts"><button type="button" class="btn small" data-act="debt-pay" data-id="${row.customer.id}" data-target="${row.id}">To'lov</button></td>
          </tr>`)}
        </tbody>
      </table>`;
  };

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
    UI.dialog({
      title: old ? "Mijoz ma'lumotlari" : 'Yangi mijoz',
      body: html`
        ${field('Ismi', UI.textInput('name', old ? old.name : name, 'maxlength="120" placeholder="Masalan: Aziz Karimov"'))}
        ${field('Telefon', UI.textInput('phone', old ? old.phone : '', 'maxlength="40" inputmode="tel" placeholder="+998"'))}
        ${field('Manzil', UI.textInput('address', old ? old.address : '', 'maxlength="200" placeholder="Ixtiyoriy"'))}
        ${field('Izoh', UI.textInput('note', old ? old.note : '', 'maxlength="300" placeholder="Ixtiyoriy"'))}
        ${old ? '' : html`<details ${raw(withDebt ? 'open' : '')}><summary>Daftardagi eski qarzi bor</summary>${oldDebtFields()}</details>`}`,
      foot: html`
        ${old ? html`<button type="button" class="btn ghost-bad" data-act="customer-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'customer-delete': (el, self) => App.attempt(async () => {
          const ok = await UI.ask({ title: "Mijozni o'chirish", text: `${old.name} mijozlar ro'yxatidan olib tashlanadi. Eski sotuvlari hisobotlarda qoladi.`, ok: "O'chirish", danger: true });
          if (!ok) return;
          await App.commit((s) => Core.archiveCustomer(s, old.id));
          self.close();
          App.go('mijozlar');
          toast("Mijoz o'chirildi");
        }),
      },
      onSubmit: async (values) => {
        const { customer } = await App.commit((s) => Core.saveCustomer(s, { ...values, id }));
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

  const view = { q: '', show: 'all', limit: 200 };

  function customerList() {
    const { state } = App;
    if (state.customers.size === 0) {
      return UI.empty("Hali mijoz yo'q. Doimiy xaridorlarni qo'shing: kim nima olgani va qancha qarzi borligi ko'rinib turadi.", html`<button type="button" class="btn primary" data-act="customer-edit">${icon('plus')} Mijoz qo'shish</button>`);
    }
    const text = Fmt.key(view.q);
    const digits = Fmt.phoneDigits(view.q);
    const stats = Core.customerStats(state);
    const list = Core.activeCustomers(state)
      .filter((c) => (view.show !== 'debt' || Core.debtOf(state, c.id) > 0)
        && (!text || Fmt.key(`${c.name} ${c.address}`).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(c.phone).includes(digits))));
    if (list.length === 0) return UI.empty('Bunday mijoz topilmadi.');
    return html`
      <table class="table">
        <thead><tr><th>Mijoz</th><th>Telefon</th><th class="num">Xaridlari</th><th class="opt">Oxirgi xarid</th><th class="num">Qarzi</th><th></th></tr></thead>
        <tbody>${list.slice(0, view.limit).map((c) => {
          const debt = Core.debtOf(state, c.id);
          const row = stats.get(c.id) || { count: 0, total: 0, last: null };
          return html`
            <tr>
              <td class="main"><a class="link" href="#mijoz-${c.id}">${c.name}</a>${c.address ? html`<small>${c.address}</small>` : ''}</td>
              <td class="nowrap">${c.phone || UI.nil}</td>
              <td class="num" data-l="Xaridlari">${row.count ? html`${money(row.total)} <small>${row.count} ta sotuv</small>` : UI.nil}</td>
              <td class="opt" data-l="Oxirgi xarid">${row.last ? Fmt.dateLong(row.last) : UI.nil}</td>
              <td class="num sum">${debt ? html`<b class="debt">${money(debt)}</b>` : html`<span class="mute">qarzi yo'q</span>`}</td>
              <td class="acts">${debt ? html`<button type="button" class="btn small" data-act="debt-pay" data-id="${c.id}">To'lov</button>` : ''}</td>
            </tr>`;
        })}</tbody>
      </table>
      ${list.length > view.limit ? html`<button type="button" class="btn" data-act="view-set" data-key="limit" data-value="${view.limit + 200}">Yana ko'rsatish</button>` : ''}`;
  }

  App.pages.mijozlar = {
    title: 'Mijozlar',
    view,
    live: { customers: customerList },
    render() {
      const { state } = App;
      const all = Core.activeCustomers(state);
      return html`
        <div class="page-head"><h1>Mijozlar</h1><button type="button" class="btn primary" data-act="customer-edit">${icon('plus')} Yangi mijoz</button></div>
        <div class="toolbar">
          <div class="search">${icon('search')}<input type="search" id="customer-find" data-bind="q" value="${view.q}" placeholder="Ism, telefon yoki manzil" autocomplete="off" aria-label="Mijoz qidirish"></div>
          <div class="tabs" role="group">
            <button type="button" data-act="view-set" data-key="show" data-value="all" aria-pressed="${String(view.show === 'all')}">Hammasi (${all.length})</button>
            <button type="button" data-act="view-set" data-key="show" data-value="debt" aria-pressed="${String(view.show === 'debt')}">Qarzdorlar (${Core.debtors(state).length})</button>
          </div>
        </div>
        <section class="card" data-live="customers"></section>`;
    },
  };

  // ---------- Bitta mijoz ----------

  const LEDGER = { sale: 'Sotuv', return: 'Tovar qaytdi', payment: "Qarz to'lovi", writeoff: 'Qarzdan kechildi', opening: 'Daftardagi eski qarz' };

  function ledgerTable(id) {
    const { state } = App;
    const rows = Core.ledger(state, id).reverse();
    if (rows.length === 0) return html`<p class="mute">Hali hech qanday amal yo'q.</p>`;
    return html`
      <table class="table">
        <thead><tr><th>Sanasi</th><th>Amal</th><th class="num">Summa</th><th class="num">Qarz o'zgarishi</th><th class="num">Keyin qarzi</th><th></th></tr></thead>
        <tbody>${rows.map((row) => {
          const gone = row.move && state.reversed.has(row.id);
          const undo = row.move && row.move.reversalOf;
          return html`
            <tr class="${gone || undo ? 'gone' : ''}">
              <td class="nowrap">${Fmt.dateLong(row.day)}, ${Fmt.time(row.ts)}</td>
              <td class="main">
                ${row.sale ? html`<button type="button" class="link" data-act="sale-open" data-id="${row.sale.id}">${LEDGER[row.type]} №${row.sale.no}</button><small>${UI.goodsText(row.ret ? row.ret.items : row.sale.items)}</small>`
                  : html`${undo ? 'Bekor qilindi: ' : ''}${LEDGER[row.type]}${row.move.method ? `, ${Core.METHOD_LABELS[row.move.method].toLowerCase()}` : ''}${gone ? html` <span class="badge">bekor qilingan</span>` : ''}${row.move.note ? html`<small>${row.move.note}</small>` : ''}`}
              </td>
              <td class="num" data-l="Summa">${money(row.amount)}</td>
              <td class="num" data-l="Qarz o'zgarishi">${row.delta ? html`<b class="${row.delta > 0 ? 'debt' : 'ok'}">${row.delta > 0 ? '+' : ''}${money(row.delta)}</b>` : '0'}</td>
              <td class="num sum">${money(row.balance)}</td>
              <td class="acts">${row.move && !gone && !undo ? html`<button type="button" class="link mute" data-act="debt-cancel" data-id="${row.id}">Bekor qilish</button>` : ''}</td>
            </tr>`;
        })}</tbody>
      </table>`;
  }

  App.pages.mijoz = {
    title: 'Mijoz',
    render(id) {
      const { state } = App;
      const c = state.customers.get(id);
      if (!c) return html`<div class="page-head"><h1>Mijoz topilmadi</h1></div><p><a class="link" href="#mijozlar">Mijozlar ro'yxati</a></p>`;
      const debt = Core.debtOf(state, id);
      const stats = Core.customerStats(state).get(id) || { count: 0, total: 0, last: null };
      const open = Core.openDebts(state).filter((row) => row.customer.id === id);
      return html`
        <a class="link back" href="#mijozlar">${icon('left', 18)} Mijozlar</a>
        <div class="page-head">
          <div><h1>${c.name}</h1><p class="mute">${[c.phone, c.address, c.note].filter(Boolean).join(' · ') || "Telefon va manzil yozilmagan"}</p></div>
          ${c.archived ? '' : html`<button type="button" class="btn" data-act="customer-edit" data-id="${id}">${icon('edit', 18)} Tahrirlash</button>`}
        </div>
        <div class="tiles-row">
          <div class="stat ${debt ? 'debt' : ''}"><span>Hozirgi qarzi</span><strong>${debt ? money(debt) : "Yo'q"}</strong><small>${open.length ? `${open.length} ta to'lanmagan qarz` : 'hammasi to\'langan'}</small></div>
          <div class="stat"><span>Jami xaridi</span><strong>${money(stats.total)}</strong><small>${stats.count} ta sotuv</small></div>
          <div class="stat"><span>Oxirgi xaridi</span><strong>${stats.last ? Fmt.dateLong(stats.last) : '—'}</strong></div>
        </div>
        ${c.archived ? '' : html`
          <div class="btn-row">
            ${debt ? html`<button type="button" class="btn primary" data-act="debt-pay" data-id="${id}">To'lov qabul qilish</button>` : ''}
            <button type="button" class="btn" data-act="old-debt" data-id="${id}">Eski qarz qo'shish</button>
          </div>`}
        ${open.length ? html`<section class="card"><h2>Qarzga olgan tovarlari</h2>${debtTable(open, { showCustomer: false })}</section>` : ''}
        <section class="card"><h2>Hamma hisob-kitob</h2>${ledgerTable(id)}</section>`;
    },
  };

  // ---------- Qarzlar sahifasi ----------

  const debtView = { tab: 'people', q: '' };

  function debtList() {
    const { state } = App;
    const text = Fmt.key(debtView.q);
    const digits = Fmt.phoneDigits(debtView.q);
    const byName = (c) => Fmt.key(c.name).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(c.phone).includes(digits));
    if (Core.openDebts(state).length === 0) return UI.empty("Hech kim qarzdor emas. Qarzga sotilgan tovarlar shu yerda ko'rinadi.");

    if (debtView.tab === 'goods') {
      const rows = Core.openDebts(state).filter((row) => !text || byName(row.customer) || Fmt.key(`${row.note} ${row.goods.map((g) => g.name).join(' ')}`).includes(text));
      return rows.length ? html`<p class="mute">Qaytish vaqti yaqinlari yuqorida. Jami ${som(Core.sum(rows, (r) => r.left))}</p>${debtTable(rows)}` : UI.empty('Topilmadi.');
    }
    const list = Core.debtors(state).filter((d) => !text || byName(d.customer));
    if (list.length === 0) return UI.empty('Bunday qarzdor topilmadi.');
    return html`
      <table class="table">
        <thead><tr><th>Mijoz</th><th>Telefon</th><th>Eng yaqin muddat</th><th class="num">Muddati o'tgani</th><th class="num">Qarzi</th><th></th></tr></thead>
        <tbody>${list.map((d) => html`
          <tr>
            <td class="main"><a class="link" href="#mijoz-${d.customer.id}">${d.customer.name}</a><small>${d.count} ta qarz</small></td>
            <td class="nowrap">${d.customer.phone || UI.nil}</td>
            <td data-l="Muddat">${UI.dueBadge(d.dueDay)}</td>
            <td class="num" data-l="Muddati o'tgani">${d.overdue ? html`<b class="bad">${money(d.overdue)}</b>` : UI.nil}</td>
            <td class="num sum"><b class="debt">${money(d.debt)}</b></td>
            <td class="acts"><button type="button" class="btn small" data-act="debt-pay" data-id="${d.customer.id}">To'lov</button></td>
          </tr>`)}
        </tbody>
      </table>`;
  }

  App.pages.qarzlar = {
    title: 'Qarzlar',
    view: debtView,
    live: { debts: debtList },
    render() {
      const { state } = App;
      const today = Fmt.dayKey();
      const open = Core.openDebts(state);
      const debtors = Core.debtors(state, today);
      const late = Core.sum(debtors, (d) => d.overdue);
      const week = Core.sum(open.filter((r) => r.dueDay && r.dueDay >= today && r.dueDay <= Fmt.addDays(today, 7)), (r) => r.left);
      return html`
        <div class="page-head"><h1>Qarzlar</h1><button type="button" class="btn" data-act="old-debt">${icon('plus')} Eski qarz qo'shish</button></div>
        <div class="tiles-row">
          <div class="stat debt"><span>Mijozlar qarzi jami</span><strong>${money(Core.totalDebt(state))}</strong><small>${debtors.length} ta mijoz</small></div>
          <div class="stat"><span>Muddati o'tgan</span><strong class="${late ? 'bad' : ''}">${money(late)}</strong><small>${debtors.filter((d) => d.overdue).length} ta mijoz</small></div>
          <div class="stat"><span>7 kun ichida qaytishi kerak</span><strong>${money(week)}</strong></div>
        </div>
        <div class="toolbar">
          <div class="tabs" role="group">
            <button type="button" data-act="view-set" data-key="tab" data-value="people" aria-pressed="${String(debtView.tab === 'people')}">Kim qarzdor</button>
            <button type="button" data-act="view-set" data-key="tab" data-value="goods" aria-pressed="${String(debtView.tab === 'goods')}">Qarzga berilgan tovarlar</button>
          </div>
          <div class="search">${icon('search')}<input type="search" id="debt-find" data-bind="q" value="${debtView.q}" placeholder="Mijoz, telefon yoki tovar" autocomplete="off" aria-label="Qarz qidirish"></div>
        </div>
        <section class="card" data-live="debts"></section>`;
    },
  };

  Object.assign(App.actions, {
    'customer-edit': (el) => App.forms.customer({
      id: el.dataset.id, withDebt: Boolean(el.dataset.debt),
      onSaved: (customer) => { if (!el.dataset.id && !el.dataset.debt) App.go(`mijoz-${customer.id}`); },
    }),
    'old-debt': (el) => App.forms.oldDebt(el.dataset.id || null),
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
