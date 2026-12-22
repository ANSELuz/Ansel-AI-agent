// Sotuv: tovar tanlash, chek, to'lov, sotuvlar tarixi, tovarni qaytarib olish.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;

  const TILE_LIMIT = 60;
  const view = { tab: 'new', q: '', cat: '', range: 'week', find: '', limit: 100 };
  const lines = () => App.cart.lines;
  const product = (id) => App.state.products.get(id);

  // ---------- Chek hisobi ----------

  function totals() {
    const subtotal = Core.sum(lines(), (line) => Core.lineSum(line.qty || 0, line.price || 0));
    return { subtotal, total: subtotal - (App.cart.discount || 0) };
  }
  const inCart = (id) => Core.round3(Core.sum(lines().filter((line) => line.productId === id), (line) => line.qty || 0));

  function cartChanged() {
    App.saveCart();
    App.refresh();
  }

  function addToCart(id) {
    const item = product(id);
    const left = Core.available(App.state, item);
    if (inCart(id) + 1 > left) {
      toast(left > 0 ? `${item.name}: omborda ${Fmt.qty(left)} ${item.unit} bor, hammasi chekda` : `${item.name} tugagan. Yangi kelgan bo'lsa, avval Tovarlar bo'limida kirim qiling`, true);
      return;
    }
    const line = lines().find((l) => l.productId === id);
    if (line) line.qty = Core.round3((line.qty || 0) + 1);
    else lines().push({ productId: id, qty: 1, price: item.price });
    cartChanged();
  }

  // ---------- Tovar tanlash ----------

  function matches() {
    const { state } = App;
    const words = Fmt.key(view.q).split(' ').filter(Boolean);
    const code = view.q.trim();
    const sold = Core.popularity(state);
    const rank = (p) => (Core.available(state, p) > 0 ? 1e6 : 0) + (sold.get(p.id) || 0);
    return Core.activeProducts(state)
      .filter((p) => {
        if (view.cat && p.category !== view.cat) return false;
        if (code && p.barcode === code) return true;
        const text = Fmt.key(`${p.name} ${p.category} ${p.sku}`);
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => rank(b) - rank(a));
  }

  function tiles() {
    const { state } = App;
    const list = matches();
    if (list.length === 0) {
      return state.products.size === 0
        ? UI.empty("Sotish uchun avval tovar qo'shing.", html`<button type="button" class="btn primary" data-act="product-edit">${icon('plus')} Tovar qo'shish</button>`)
        : UI.empty('Bunday tovar topilmadi.');
    }
    return html`
      <div class="tiles">${list.slice(0, TILE_LIMIT).map((p) => {
        const left = Core.available(state, p);
        const count = inCart(p.id);
        return html`
          <button type="button" class="tile ${count ? 'on' : ''} ${left > 0 ? '' : 'out'}" data-act="cart-add" data-id="${p.id}">
            <span class="name">${p.name}</span>
            <span class="price">${money(p.price)}</span>
            <span class="left ${left <= p.minQty ? 'low' : ''}">${left === Infinity ? 'xizmat' : left > 0 ? `${Fmt.qty(left)} ${p.unit} bor` : 'tugagan'}</span>
            ${count ? html`<b class="count">${Fmt.qty(count)}</b>` : ''}
          </button>`;
      })}</div>
      ${list.length > TILE_LIMIT ? html`<p class="mute">Yana ${list.length - TILE_LIMIT} ta tovar bor. Nomini yozib qidiring.</p>` : ''}`;
  }

  // Chekdagi kod o'qilsa (S125), shu sotuv ochiladi
  function saleByCode(code) {
    const no = /^s(\d+)$/i.test(code) ? Number(code.slice(1)) : 0;
    return no ? [...App.state.sales.values()].find((s) => s.no === no) : null;
  }

  // Qidiruvda Enter: shtrix-kod to'liq mos kelsa o'sha tovar, bo'lmasa ro'yxatdagi birinchisi
  function enterSearch(input) {
    const code = view.q.trim();
    if (!code) return;
    const sale = saleByCode(code);
    if (sale) { view.q = ''; input.value = ''; App.refresh('tiles'); openSale(sale.id); return; }
    const exact = Core.activeProducts(App.state).find((p) => p.barcode && p.barcode === code);
    const found = exact || (/^\d{6,}$/.test(code) ? null : matches().find((p) => Core.available(App.state, p) > 0));
    if (!found) { toast(`Topilmadi: ${code}`, true); input.select(); return; }
    view.q = '';
    input.value = '';
    addToCart(found.id);
    App.refresh('tiles');
  }

  // Kursor chekdagi miqdor yoki narxda qolgan bo'lsa ham skaner ishlasin
  const scannedIntoField = UI.scanner((el) => Boolean(el.dataset.cart));

  // ---------- Chek ----------

  function cartLines() {
    if (lines().length === 0) return html`<p class="mute cart-empty">Tovarni bosing, u shu yerga tushadi.</p>`;
    return html`
      <ul class="lines">${lines().map((line, i) => {
        const p = product(line.productId);
        return html`
          <li data-line="${i}">
            <div class="line-top"><strong>${p.name}</strong><button type="button" class="icon-btn" data-act="cart-remove" data-id="${i}" aria-label="${p.name} — olib tashlash">${icon('x', 18)}</button></div>
            <div class="line-row">
              <div class="stepper">
                <button type="button" data-act="cart-step" data-id="${i}" data-step="-1" aria-label="Kamaytirish">${icon('minus', 18)}</button>
                <input type="text" inputmode="decimal" data-cart="qty" data-id="${i}" value="${line.qty === null ? '' : String(line.qty).replace('.', ',')}" aria-label="Miqdor, ${p.unit}">
                <button type="button" data-act="cart-step" data-id="${i}" data-step="1" aria-label="Ko'paytirish">${icon('plus', 18)}</button>
              </div>
              <span class="mute">×</span>
              <input type="text" inputmode="numeric" class="line-price" data-type="money" data-cart="price" data-id="${i}" value="${line.price === null ? '' : money(line.price)}" aria-label="Narxi">
              <b class="line-sum">${money(Core.lineSum(line.qty || 0, line.price || 0))}</b>
            </div>
            <p class="line-warn" ${raw(isCheap(line) ? '' : 'hidden')}>Kelish narxidan past</p>
          </li>`;
      })}</ul>`;
  }
  const isCheap = (line) => line.price !== null && line.price < product(line.productId).cost;

  function cartTotal() {
    const { subtotal, total } = totals();
    return html`
      ${App.cart.discount ? html`<div class="sum-row"><span>Chegirmasiz</span><span>${money(subtotal)}</span></div>` : ''}
      <div class="sum-row total"><span>Jami</span><strong>${som(total)}</strong></div>`;
  }

  const cartBar = () => (lines().length ? html`
    <button type="button" class="cart-bar" data-act="cart-open">
      ${icon('cart')}<span>${lines().length} xil tovar</span><strong>${som(totals().total)}</strong>
    </button>` : '');

  const saleTab = () => {
    const cats = [...new Set(Core.activeProducts(App.state).map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (view.cat && !cats.includes(view.cat)) view.cat = '';
    return html`
      <div class="pos">
        <section class="shelf">
          <div class="search">${icon('search')}<input type="search" id="pos-search" data-bind="q" value="${view.q}" placeholder="Tovar nomi yoki shtrix-kod" autocomplete="off" aria-label="Tovar qidirish"></div>
          ${cats.length > 1 ? html`<div class="chips scroll">${[['', 'Hammasi'], ...cats.map((c) => [c, c])].map(([key, label]) => html`
            <button type="button" data-act="view-set" data-key="cat" data-value="${key}" aria-pressed="${String(view.cat === key)}">${label}</button>`)}</div>` : ''}
          <div data-live="tiles"></div>
        </section>
        <aside class="cart" aria-label="Chek">
          <div class="paper">
            <header><h2>Chek</h2>
              <button type="button" class="link" data-act="cart-clear">Tozalash</button>
              <button type="button" class="icon-btn cart-close" data-act="cart-close" aria-label="Yopish">${icon('x')}</button>
            </header>
            <div data-live="cartLines"></div>
            <div class="cart-foot">
              <label class="sum-row"><span>Chegirma, so'm</span><input type="text" inputmode="numeric" data-type="money" data-cart="discount" value="${App.cart.discount ? money(App.cart.discount) : ''}" placeholder="0"></label>
              <div data-live="cartTotal"></div>
              <button type="button" class="btn primary big wide" data-act="checkout">To'lovga o'tish <kbd>F4</kbd></button>
            </div>
          </div>
        </aside>
        <div data-live="cartBar" class="cart-bar-slot"></div>
      </div>`;
  };

  // ---------- To'lov ----------

  function openCheckout() {
    if (lines().length === 0) { toast('Avval tovar tanlang', true); return; }
    const bad = lines().find((line) => !line.qty || line.price === null);
    if (bad) { toast(`${product(bad.productId).name}: miqdor va narxni kiriting`, true); return; }
    let { total } = totals();
    if (total < 0) { toast("Chegirma chek summasidan katta bo'lmaydi", true); return; }

    const picker = UI.customerPicker(() => App.state, {
      onCreate: (name, done) => App.forms.customer({ name, onSaved: (customer) => done(customer.id) }),
    });
    const given = (self) => {
      const v = self.values();
      const [cash, card, transfer] = Core.METHODS.map((m) => v[m] || 0);
      return { cash, card, transfer, rest: total - cash - card - transfer, over: card + transfer > total };
    };
    const sync = (self) => {
      const { cash, card, transfer, rest, over } = given(self);
      const state = [['cash', cash], ['card', card], ['transfer', transfer]].filter(([, n]) => n > 0);
      const now = state.length === 0 ? 'debt' : state.length === 1 && rest <= 0 ? state[0][0] : '';
      for (const btn of self.el.querySelectorAll('[data-act="pay-with"]')) btn.setAttribute('aria-pressed', String(btn.dataset.id === now && total > 0));
      self.el.querySelector('.due-box').hidden = rest <= 0;
      UI.syncDue(self);
      const out = self.el.querySelector('.pay-result');
      out.className = `pay-result ${over ? 'bad' : rest > 0 ? 'debt' : rest < 0 ? 'ok' : ''}`;
      out.innerHTML = over ? html`Karta va o'tkazma chek summasidan oshib ketdi`
        : rest > 0 ? html`<span>Qarzga qoladi</span><strong>${som(rest)}</strong>`
          : rest < 0 ? html`<span>Qaytim</span><strong>${som(-rest)}</strong>` : html`<span>To'liq to'landi</span>`;
    };
    const setPay = (self, method) => {
      for (const m of Core.METHODS) self.form.elements[m].value = m === method ? money(total) : '';
      sync(self);
    };

    // Mijoz chegirmasi bor guruhda bo'lsa, shu yerda taklif qilinadi
    const offerOf = () => {
      const group = picker.id && Core.discountOf(App.state, App.state.customers.get(picker.id));
      return group ? { group, cut: Math.round((totals().subtotal * group.discount) / 100) } : null;
    };
    const offer = () => {
      const deal = offerOf();
      if (!deal) return '';
      const on = App.cart.discount === deal.cut;
      return html`<div class="offer"><span>${deal.group.name}: ${UI.percent(deal.group.discount)} chegirma, <b>−${money(deal.cut)}</b></span><button type="button" class="btn small" data-act="offer">${on ? 'Olib tashlash' : "Qo'llash"}</button></div>`;
    };
    const useOffer = (el, dlg) => {
      const { cut } = offerOf();
      const method = dlg.el.querySelector('[data-act="pay-with"][aria-pressed="true"]');
      App.cart.discount = App.cart.discount === cut ? null : cut;
      App.saveCart();
      App.render();
      total = totals().total;
      dlg.el.querySelector('.pay-total strong').textContent = som(total);
      dlg.refresh();
      if (method && method.dataset.id !== 'debt') setPay(dlg, method.dataset.id); else sync(dlg);
    };

    const self = UI.dialog({
      title: "To'lov", size: 'wide',
      body: html`
        <div class="pay-total"><span>To'lash kerak</span><strong>${som(total)}</strong></div>
        <div class="tabs four" role="group" aria-label="To'lov turi">
          ${[...UI.methodOptions, ['debt', 'Qarzga']].map(([key, label]) => html`<button type="button" data-act="pay-with" data-id="${key}">${label}</button>`)}
        </div>
        <div class="three">${UI.methodOptions.map(([key, label]) => field(label, UI.moneyInput(key, key === 'cash' ? total : null, 'placeholder="0"')))}</div>
        <div class="pay-result" aria-live="polite"></div>
        <div class="field"><span class="label">Mijoz <small>(qarzga sotilsa, albatta tanlang)</small></span>${picker.view}<div data-live="offer"></div></div>
        <div class="due-box" hidden>${UI.dueField('Qarzni qachon qaytaradi', Fmt.addDays(Fmt.dayKey(), 30))}</div>
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary big wide">${icon('check')} Sotuvni yakunlash</button>`,
      live: { ...picker.live, offer },
      actions: {
        ...picker.actions, ...UI.dueActions, offer: useOffer,
        'pay-with': (el, dlg) => {
          setPay(dlg, el.dataset.id);
          if (el.dataset.id === 'debt' && !picker.id) dlg.el.querySelector('#customer-search').focus();
        },
      },
      onInput: (el, dlg) => { if (!picker.onInput(el, dlg)) sync(dlg); },
      onSubmit: async (values) => {
        const { sale } = await App.commit((state) => Core.sell(state, {
          items: lines(), discount: App.cart.discount || 0, customerId: picker.id,
          pay: { cash: values.cash, card: values.card, transfer: values.transfer }, dueDay: values.dueDay, note: values.note,
        }));
        App.cart = { lines: [], discount: null };
        App.saveCart();
        document.body.classList.remove('cart-shown');
        App.render();
        setTimeout(() => sold(sale), 0); // avval to'lov oynasi yopilsin
      },
      focus: '#f-cash',
    });
    sync(self);
  }

  function sold(sale) {
    UI.dialog({
      title: `Sotuv №${sale.no} saqlandi`, size: 'narrow',
      body: html`
        <div class="sold">
          <span class="ok-mark">${icon('check', 40)}</span>
          <p class="figure">${som(sale.total)}</p>
          ${sale.change ? html`<div class="pay-result ok"><span>Qaytim bering</span><strong>${som(sale.change)}</strong></div>` : ''}
          ${sale.debt ? html`<div class="pay-result debt"><span>Qarzga yozildi: ${buyer(sale)}</span><strong>${som(sale.debt)}</strong></div>` : ''}
        </div>`,
      foot: html`
        <button type="button" class="btn only-local" data-act="receipt" data-id="${sale.id}">${icon('print')} Chek chiqarish</button>
        <button type="submit" class="btn primary">Yangi sotuv</button>`,
      onClose: () => focusSearch(),
    });
  }

  // Telefonda klaviatura o'zidan o'zi chiqib ketmasin
  function focusSearch() {
    const input = document.getElementById('pos-search');
    if (input && window.matchMedia('(pointer: fine)').matches && !UI.topDialog()) input.focus({ preventScroll: true });
  }

  // ---------- Sotuvlar tarixi ----------

  function payText(sale) {
    const ways = Core.METHODS.filter((m) => sale.paid[m] > 0).map((m) => Core.METHOD_LABELS[m]);
    const left = Core.saleDebtLeft(App.state, sale);
    return html`${ways.join(' + ')}${sale.debt ? html` <span class="badge ${left ? 'warn' : 'ok'}">${left ? `qarz ${money(left)}` : 'qarzi yopilgan'}</span>` : ''}`;
  }
  const buyer = (sale) => (sale.customerId ? App.state.customers.get(sale.customerId).name : 'Oddiy xaridor');

  App.salesTable = (sales, showDay = false) => html`
    <table class="table">
      <thead><tr><th>№</th><th>Vaqti</th><th>Mijoz</th><th>Tovarlar</th><th class="num">Jami</th><th>To'lov</th></tr></thead>
      <tbody>${sales.map((sale) => {
        const back = Core.sum(App.state.returnsBySale.get(sale.id) || [], (r) => r.total);
        return html`
          <tr data-act="sale-open" data-id="${sale.id}">
            <td class="main"><button type="button" class="link">№${sale.no}</button></td>
            <td class="nowrap">${showDay ? `${Fmt.dateLong(sale.day)}, ` : ''}${Fmt.time(sale.ts)}</td>
            <td>${buyer(sale)}</td>
            <td class="wide-cell">${UI.goodsText(sale.items)}</td>
            <td class="num sum"><b>${money(sale.total)}</b>${back ? html`<small class="bad">${money(back)} qaytgan</small>` : ''}</td>
            <td>${payText(sale)}</td>
          </tr>`;
      })}</tbody>
    </table>`;

  function salesList() {
    const [from, to] = UI.rangeOf(view);
    const text = Fmt.key(view.find);
    const list = [...App.state.sales.values()].reverse()
      .filter((s) => s.day >= from && s.day <= to)
      .filter((s) => !text || Fmt.key(`${s.no} ${buyer(s)} ${s.items.map((i) => i.name).join(' ')}`).includes(text));
    if (list.length === 0) return UI.empty(text ? 'Bunday sotuv topilmadi.' : "Bu davrda sotuv bo'lmagan.");
    return html`
      <p class="mute">${list.length} ta sotuv, jami ${som(Core.sum(list, (s) => s.total))}</p>
      ${App.salesTable(list.slice(0, view.limit), from !== to)}
      ${list.length > view.limit ? html`<button type="button" class="btn" data-act="view-set" data-key="limit" data-value="${view.limit + 200}">Yana ko'rsatish</button>` : ''}`;
  }

  // ---------- Sotuv tafsiloti ----------

  function openSale(id) {
    const sale = App.state.sales.get(id);
    const detail = () => {
      const { state } = App;
      const back = Core.returnedQty(state, sale);
      const returns = state.returnsBySale.get(sale.id) || [];
      const left = Core.saleDebtLeft(state, sale);
      const canReturn = sale.items.some((item, i) => back[i] < item.qty);
      return html`
        <p class="mute">${Fmt.dateFull(sale.day)}, ${Fmt.time(sale.ts)} · ${sale.customerId ? html`<a class="link" href="#mijoz-${sale.customerId}">${buyer(sale)}</a>` : buyer(sale)}</p>
        <table class="table keep">
          <thead><tr><th>Tovar</th><th class="num">Soni</th><th class="num">Narxi</th><th class="num">Summa</th></tr></thead>
          <tbody>${sale.items.map((item, i) => html`
            <tr><td>${item.name}${back[i] ? html`<small class="bad">${Fmt.qty(back[i])} ${item.unit} qaytgan</small>` : ''}</td>
              <td class="num">${Fmt.qty(item.qty)} ${item.unit}</td><td class="num">${money(item.price)}</td><td class="num">${money(item.sum)}</td></tr>`)}
          </tbody>
        </table>
        <dl class="sums">
          ${sale.discount ? html`<div><dt>Chegirma</dt><dd>−${money(sale.discount)}</dd></div>` : ''}
          <div class="strong"><dt>Jami</dt><dd>${som(sale.total)}</dd></div>
          ${Core.METHODS.filter((m) => sale.paid[m]).map((m) => html`<div><dt>${Core.METHOD_LABELS[m]}</dt><dd>${money(sale.paid[m])}</dd></div>`)}
          ${sale.debt ? html`<div class="debt"><dt>Qarzga berilgan</dt><dd>${money(sale.debt)}</dd></div>
            <div class="${left ? 'debt strong' : ''}"><dt>Qarzdan qolgani</dt><dd>${left ? som(left) : "to'liq to'langan"}</dd></div>` : ''}
          ${returns.map((r) => html`<div class="bad"><dt>${Fmt.dateLong(r.day)} kuni qaytgan</dt><dd>−${money(r.total)}</dd></div>`)}
        </dl>
        ${sale.note ? html`<p class="mute">Izoh: ${sale.note}</p>` : ''}
        <div class="btn-row">
          <button type="button" class="btn only-local" data-act="receipt" data-id="${sale.id}">${icon('print')} Chek chiqarish</button>
          ${canReturn ? html`<button type="button" class="btn" data-act="sale-return" data-id="${sale.id}">${icon('back')} Qaytarish yoki bekor qilish</button>` : ''}
          ${left ? html`<button type="button" class="btn primary" data-act="debt-pay" data-id="${sale.customerId}" data-sale="${sale.id}">Qarz to'lovi</button>` : ''}
        </div>`;
    };
    UI.dialog({
      title: `Sotuv №${sale.no}`, size: 'wide', body: html`<div data-live="detail"></div>`, live: { detail },
    });
  }

  function openReturn(id) {
    const { state } = App;
    const sale = state.sales.get(id);
    const back = Core.returnedQty(state, sale);
    const open = sale.items.map((item, index) => ({ item, index, left: Core.round3(item.qty - back[index]) })).filter((row) => row.left > 0);
    const debt = sale.customerId ? Core.debtOf(state, sale.customerId) : 0;
    let touched = false;

    const picksOf = (values) => open.map(({ index }) => ({ index, qty: values[`q${index}`] || 0 }));
    const sync = (self) => {
      let total = 0;
      try { total = Core.planReturn(App.state, sale, picksOf(self.values())).total; self.error(''); } catch (err) { self.error(UI.errorText(err)); }
      const input = self.form.elements.debtPart;
      if (!touched) input.value = money(Math.min(total, debt));
      const rest = total - (Fmt.parseMoney(input.value) || 0);
      self.el.querySelector('.refund').innerHTML = html`<span>Qaytgan tovar summasi</span><strong>${som(total)}</strong>`;
      self.el.querySelector('.money-box').hidden = rest <= 0;
      self.el.querySelector('.money-part').textContent = `Mijozga qaytariladi: ${som(rest)}`;
    };
    const self = UI.dialog({
      title: `Tovarni qaytarib olish, sotuv №${sale.no}`,
      body: html`
        <ul class="return-list">${open.map(({ item, index, left }) => html`
          <li><label for="f-q${index}"><strong>${item.name}</strong><small>${Fmt.qty(left)} ${item.unit} olgan, ${money(item.price)} dan</small></label>
            ${UI.qtyInput(`q${index}`, open.length === 1 && left === 1 ? 1 : null, 'placeholder="0"')}</li>`)}
        </ul>
        <button type="button" class="link" data-act="return-all">Hammasini qaytarish</button>
        <div class="pay-result refund"></div>
        <div ${raw(debt ? '' : 'hidden')}>${field('Shundan qarzidan ayriladi', UI.moneyInput('debtPart', 0), `Mijozning hozirgi qarzi ${som(debt)}`)}</div>
        <div class="money-box" hidden>
          <p class="money-part"></p>
          ${UI.seg('Qaysi kassadan', 'method', UI.methodOptions, 'cash')}
        </div>
        ${field('Sababi', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary wide">Qaytarib olish</button>`,
      actions: {
        'return-all': (el, dlg) => { for (const { index, left } of open) dlg.form.elements[`q${index}`].value = String(left).replace('.', ','); sync(dlg); },
      },
      onInput: (el, dlg) => { if (el.name === 'debtPart') touched = true; sync(dlg); },
      onSubmit: async (values) => {
        const { ret } = await App.commit((s) => Core.returnSale(s, {
          saleId: sale.id, picks: picksOf(values), debtPart: values.debtPart || 0, method: values.method, note: values.note,
        }));
        toast(`Tovar omborga qaytdi, ${som(ret.total)} hisobdan chiqarildi`);
      },
    });
    sync(self);
  }

  // ---------- Sahifa ----------

  App.pages.sotuv = {
    title: 'Sotuv',
    view,
    live: { tiles, cartLines, cartTotal, cartBar, sales: salesList },
    render: () => html`
      <div class="page-head">
        <h1>Sotuv</h1>
        <div class="tabs" role="group">
          <button type="button" data-act="view-set" data-key="tab" data-value="new" aria-pressed="${String(view.tab === 'new')}">Yangi sotuv</button>
          <button type="button" data-act="view-set" data-key="tab" data-value="old" aria-pressed="${String(view.tab === 'old')}">Sotuvlar tarixi</button>
        </div>
      </div>
      ${view.tab === 'new' ? saleTab() : html`
        <div class="toolbar">${UI.rangeBar(view)}
          <div class="search">${icon('search')}<input type="search" id="sale-find" data-bind="find" value="${view.find}" placeholder="Chek raqami, mijoz yoki tovar" autocomplete="off" aria-label="Sotuv qidirish"></div>
        </div>
        <section class="card" data-live="sales"></section>`}`,
    onShow() {
      // Chek ekranga sig'sin: "To'lovga o'tish" tugmasi har doim ko'rinib turadi
      const pos = document.querySelector('.pos');
      if (pos) pos.style.setProperty('--above', `${pos.offsetTop}px`);
      focusSearch();
    },
    onInput(el) {
      const name = el.dataset.cart;
      if (!name) return;
      const value = name === 'qty' ? Fmt.parseQty(el.value) : Fmt.parseMoney(el.value);
      if (name === 'discount') App.cart.discount = value;
      else {
        const line = lines()[el.dataset.id];
        line[name] = value;
        const row = el.closest('li');
        row.querySelector('.line-sum').textContent = money(Core.lineSum(line.qty || 0, line.price || 0));
        row.querySelector('.line-warn').hidden = !isCheap(line);
      }
      App.saveCart();
      for (const part of ['tiles', 'cartTotal', 'cartBar']) App.refresh(part);
    },
    onKey(event) {
      const input = document.getElementById('pos-search');
      if (!input) return;
      const code = scannedIntoField(event);
      if (code) {
        event.preventDefault();
        view.q = code;
        input.value = code;
        enterSearch(input);
        input.focus();
        return;
      }
      if (event.target === input) {
        if (event.key === 'Enter') { event.preventDefault(); enterSearch(input); }
        return;
      }
      if (event.key === 'F4') { event.preventDefault(); openCheckout(); return; }
      if (UI.isLooseKey(event)) input.focus(); // skaner har qayerdan ishlasin
    },
  };

  Object.assign(App.actions, {
    'cart-add': (el) => addToCart(el.dataset.id),
    'cart-step': (el) => {
      const line = lines()[el.dataset.id];
      const next = Core.round3((line.qty || 0) + Number(el.dataset.step));
      if (next <= 0) lines().splice(Number(el.dataset.id), 1);
      else {
        const p = product(line.productId);
        const left = Core.available(App.state, p);
        if (Number(el.dataset.step) > 0 && inCart(p.id) + 1 > left) { toast(`Omborda ${Fmt.qty(left)} ${p.unit} bor`, true); return; }
        line.qty = next;
      }
      cartChanged();
    },
    'cart-remove': (el) => { lines().splice(Number(el.dataset.id), 1); cartChanged(); },
    'cart-clear': () => { App.cart = { lines: [], discount: null }; App.saveCart(); App.render(); },
    'cart-open': () => document.body.classList.add('cart-shown'),
    'cart-close': () => document.body.classList.remove('cart-shown'),
    checkout: openCheckout,
    'sale-open': (el) => openSale(el.dataset.id),
    'sale-return': (el) => openReturn(el.dataset.id),
    receipt: (el) => Print.receipt(App.state, App.state.sales.get(el.dataset.id)),
  });
})();
