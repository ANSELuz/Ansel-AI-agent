// Tovarlar: do'konda nima, qancha bor; tovar kirimi, chiqimi, sanash va ularning tarixi.

(() => {
  'use strict';

  const { html, raw, icon, toast, field } = UI;
  const { som, money } = Fmt;

  const view = { tab: 'stock', q: '', cat: '', show: 'all', range: 'week', find: '', limit: 200 };
  const MOVE_LABELS = {
    opening: "Boshlang'ich qoldiq", in: 'Kirim', out: 'Chiqim', count: 'Sanash farqi', sale: 'Sotuv', return: 'Tovar qaytdi',
  };

  // ---------- Qoldiq ----------

  function filtered() {
    const { state } = App;
    const words = Fmt.key(view.q).split(' ').filter(Boolean);
    return Core.activeProducts(state).filter((p) => {
      const left = Core.stockOf(state, p.id);
      if (view.cat && p.category !== view.cat) return false;
      if (view.show === 'low' && left > p.minQty) return false;
      if (view.show === 'none' && left > 0) return false;
      const text = Fmt.key(`${p.name} ${p.category} ${p.barcode}`);
      return words.every((word) => text.includes(word));
    });
  }

  function stockList() {
    const { state } = App;
    const list = filtered();
    if (state.products.size === 0) {
      return UI.empty("Hali tovar yo'q. Birinchi tovarni qo'shing: nomi, narxi va nechta borligi.", html`<button type="button" class="btn primary" data-act="product-edit">${icon('plus')} Tovar qo'shish</button>`);
    }
    if (list.length === 0) return UI.empty('Bunday tovar topilmadi.');
    return html`
      <table class="table">
        <thead><tr><th>Tovar</th><th class="num">Qoldiq</th><th class="num">Kelish narxi</th><th class="num">Sotuv narxi</th><th class="num opt">Jami, sotuv narxida</th><th></th></tr></thead>
        <tbody>${list.slice(0, view.limit).map((p) => {
          const left = Core.stockOf(state, p.id);
          const tone = left <= 0 ? 'bad' : left <= p.minQty ? 'debt' : '';
          return html`
            <tr>
              <td class="main"><button type="button" class="link" data-act="product-open" data-id="${p.id}">${p.name}</button>${p.category ? html`<small>${p.category}</small>` : ''}</td>
              <td class="num sum"><b class="${tone}">${left > 0 ? `${Fmt.qty(left)} ${p.unit}` : 'tugagan'}</b></td>
              <td class="num" data-l="Kelish narxi">${p.cost ? money(p.cost) : UI.nil}</td>
              <td class="num" data-l="Sotuv narxi">${money(p.price)}</td>
              <td class="num opt" data-l="Jami">${money(Core.lineSum(left, p.price))}</td>
              <td class="acts">
                <button type="button" class="btn small" data-act="stock" data-id="${p.id}" data-mode="in">${icon('plus', 18)} Kirim</button>
                <button type="button" class="btn small" data-act="stock" data-id="${p.id}" data-mode="out">${icon('minus', 18)} Chiqim</button>
              </td>
            </tr>`;
        })}</tbody>
      </table>
      ${list.length > view.limit ? html`<button type="button" class="btn" data-act="view-set" data-key="limit" data-value="${view.limit + 200}">Yana ${list.length - view.limit} ta tovar</button>` : ''}`;
  }

  function stockTab() {
    const { state } = App;
    const s = Core.stockSummary(state);
    const cats = [...new Set(Core.activeProducts(state).map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (view.cat && !cats.includes(view.cat)) view.cat = '';
    return html`
      <div class="tiles-row">
        <div class="stat"><span>Necha xil tovar</span><strong>${s.kinds}</strong><small>${[...s.units].filter(([, n]) => n > 0).map(([unit, n]) => `${Fmt.qty(n)} ${unit}`).join(', ') || 'omborda tovar yo\'q'}</small></div>
        <div class="stat"><span>Sotuv narxida</span><strong>${money(s.price)}</strong><small>hammasi sotilsa tushadigan pul</small></div>
        <div class="stat"><span>Kelish narxida</span><strong>${money(s.cost)}</strong><small>tovarga tikilgan pul</small></div>
      </div>
      <div class="toolbar">
        <div class="search">${icon('search')}<input type="search" id="product-find" data-bind="q" value="${view.q}" placeholder="Tovar nomi yoki shtrix-kod" autocomplete="off" aria-label="Tovar qidirish"></div>
        <select data-bind="show" aria-label="Qoldiq bo'yicha">${[['all', 'Hamma tovar'], ['low', `Kam qolgan (${s.low.length})`], ['none', 'Tugagan']].map(([k, l]) => html`<option value="${k}" ${raw(view.show === k ? 'selected' : '')}>${l}</option>`)}</select>
        ${cats.length > 1 ? html`<select data-bind="cat" aria-label="Turi bo'yicha">${[['', 'Hamma turi'], ...cats.map((c) => [c, c])].map(([k, l]) => html`<option value="${k}" ${raw(view.cat === k ? 'selected' : '')}>${l}</option>`)}</select>` : ''}
      </div>
      <section class="card" data-live="stock"></section>`;
  }

  // ---------- Kirim-chiqim tarixi ----------

  function moveText(move) {
    if (move.saleId) return html`<button type="button" class="link" data-act="sale-open" data-id="${move.saleId}">Sotuv №${App.state.sales.get(move.saleId).no}</button>`;
    return [move.reason, move.supplier && `kimdan: ${move.supplier}`, move.note].filter(Boolean).join(', ');
  }

  const movesTable = (moves, { showProduct = true } = {}) => html`
    <table class="table">
      <thead><tr><th>Vaqti</th>${showProduct ? html`<th>Tovar</th>` : ''}<th>Amal</th><th class="num">Miqdor</th><th>Izoh</th><th></th></tr></thead>
      <tbody>${moves.map((move) => {
        const p = App.state.products.get(move.productId);
        const gone = App.state.reversed.has(move.id);
        return html`
          <tr class="${gone || move.reversalOf ? 'gone' : ''}">
            <td class="nowrap">${Fmt.dateLong(move.day)}, ${Fmt.time(move.ts)}</td>
            ${showProduct ? html`<td class="main"><button type="button" class="link" data-act="product-open" data-id="${p.id}">${p.name}</button></td>` : ''}
            <td class="${showProduct ? '' : 'main'}">${move.reversalOf ? 'Bekor qilindi: ' : ''}${MOVE_LABELS[move.type]}${gone ? html` <span class="badge">bekor qilingan</span>` : ''}</td>
            <td class="num sum"><b class="${move.qty > 0 ? 'ok' : 'bad'}">${move.qty > 0 ? '+' : ''}${Fmt.qty(move.qty)} ${p.unit}</b></td>
            <td class="wide-cell">${moveText(move)}</td>
            <td class="acts">${Core.STOCK_CANCELABLE.has(move.type) && !gone && !move.reversalOf && !p.archived ? html`<button type="button" class="link mute" data-act="stock-cancel" data-id="${move.id}">Bekor qilish</button>` : ''}</td>
          </tr>`;
      })}</tbody>
    </table>`;

  function history() {
    const [from, to] = UI.rangeOf(view);
    const text = Fmt.key(view.find);
    const list = App.state.stockMoves.filter((m) => m.day >= from && m.day <= to && (!text || Fmt.key(App.state.products.get(m.productId).name).includes(text))).reverse();
    if (list.length === 0) return UI.empty("Bu davrda tovar harakati bo'lmagan.");
    return html`${movesTable(list.slice(0, view.limit))}
      ${list.length > view.limit ? html`<button type="button" class="btn" data-act="view-set" data-key="limit" data-value="${view.limit + 200}">Yana ko'rsatish</button>` : ''}`;
  }

  // ---------- Oynalar ----------

  App.forms.product = ({ id, category = '' } = {}) => {
    const { state } = App;
    let more = false; // saqlagach, keyingi tovar uchun oyna qayta ochilsin
    const old = id ? state.products.get(id) : null;
    const cats = [...new Set(Core.activeProducts(state).map((p) => p.category).filter(Boolean))];
    UI.dialog({
      title: old ? 'Tovarni tahrirlash' : 'Yangi tovar', size: 'wide',
      body: html`
        ${field('Nomi', UI.textInput('name', old ? old.name : '', 'maxlength="120" placeholder="Masalan: Stul Milano"'))}
        <div class="two">
          ${field('Kelish narxi', UI.moneyInput('cost', old ? old.cost : null, 'placeholder="0"'), old ? "O'rtacha tan narx. Foyda shundan hisoblanadi" : 'Foyda shundan hisoblanadi. Bilmasangiz 0 yozing')}
          ${field('Sotuv narxi', UI.moneyInput('price', old ? old.price : null, 'placeholder="0"'), 'Sotayotganda o\'zgartirsa bo\'ladi')}
        </div>
        <div class="two">
          ${old ? '' : field('Hozir nechta bor', UI.qtyInput('qty', null, 'placeholder="0"'))}
          ${field("O'lchovi", UI.select('unit', Core.UNITS.map((u) => [u, u]), old ? old.unit : 'dona'))}
          ${old ? field('Kam qoldi deb ogohlantirish', UI.qtyInput('minQty', old.minQty || null, 'placeholder="0"'), 'Shuncha yoki kam qolsa') : ''}
        </div>
        <div class="two">
          ${field('Turi', UI.textInput('category', old ? old.category : category, 'maxlength="60" list="cats" placeholder="Masalan: Stullar"'))}
          ${old ? '' : field('Kam qoldi deb ogohlantirish', UI.qtyInput('minQty', null, 'placeholder="0"'), 'Shuncha yoki kam qolsa')}
          ${old ? field('Shtrix-kod', UI.textInput('barcode', old.barcode, 'maxlength="64" inputmode="numeric" placeholder="Skaner bilan o\'qiting"')) : ''}
        </div>
        ${old ? '' : field('Shtrix-kod', UI.textInput('barcode', '', 'maxlength="64" inputmode="numeric" placeholder="Bo\'lsa, skaner bilan o\'qiting"'))}
        <datalist id="cats">${cats.map((c) => html`<option value="${c}">`)}</datalist>`,
      foot: html`
        ${old ? html`<button type="button" class="btn ghost-bad" data-act="product-delete">${icon('trash', 18)} O'chirish</button>`
          : html`<button type="button" class="btn" data-act="save-more">Saqlab, yana qo'shish</button>`}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'save-more': (el, self) => { more = true; self.submit(); },
        'product-delete': (el, self) => App.attempt(async () => {
          const ok = await UI.ask({ title: "Tovarni o'chirish", text: `"${old.name}" ro'yxatdan olib tashlanadi. Eski sotuvlar va hisobotlarda qoladi.`, ok: "O'chirish", danger: true });
          if (!ok) return;
          await App.commit((s) => Core.archiveProduct(s, old.id));
          self.close();
          toast("Tovar o'chirildi");
        }),
      },
      onSubmit: async (values) => {
        const again = more;
        more = false;
        const { product } = await App.commit((s) => Core.saveProduct(s, { ...values, id }));
        if (again) setTimeout(() => App.forms.product({ category: product.category }), 0);
        toast(old ? 'Saqlandi' : `${product.name} qo'shildi`);
      },
      focus: '#f-name',
    });
  };

  const MODES = [['in', 'Kirim'], ['out', 'Chiqim'], ['count', 'Sanash']];

  App.forms.stock = (id, mode = 'in') => {
    const product = App.state.products.get(id);
    const left = Core.stockOf(App.state, id);
    const { unit } = product;
    const bodies = {
      in: () => html`
        ${field(`Nechta keldi, ${unit}`, UI.qtyInput('qty', null, 'placeholder="0"'))}
        <div class="two">
          ${field('Kelish narxi, bittasi', UI.moneyInput('cost', product.cost || null, 'placeholder="0"'))}
          ${field('Sotuv narxi', UI.moneyInput('price', product.price))}
        </div>
        ${field('Kimdan', UI.textInput('supplier', '', 'maxlength="120" list="suppliers" placeholder="Ixtiyoriy"'))}
        <datalist id="suppliers">${[...new Set(App.state.stockMoves.map((m) => m.supplier).filter(Boolean))].map((s) => html`<option value="${s}">`)}</datalist>
        ${field("Puli qayerdan to'landi", UI.select('method', [['', "Kassadan to'lanmadi"], ...Core.METHODS.map((m) => [m, `Kassadan: ${Core.METHOD_LABELS[m]} (${som(App.state.kassa[m])} bor)`])], ''))}
        <div class="pay-result" data-total></div>`,
      out: () => html`
        ${field(`Nechta chiqdi, ${unit}`, UI.qtyInput('qty', null, 'placeholder="0"'), "Sotuvdan tashqari chiqim. Sotilgan tovar o'zi kamayadi")}
        ${field('Sababi', UI.select('reason', Core.OUT_REASONS.map((r) => [r, r]), Core.OUT_REASONS[0]))}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      count: () => html`
        ${field(`Aslida nechta bor, ${unit}`, UI.qtyInput('qty', null, 'placeholder="0"'), `Sanab chiqing. Dasturda ${Fmt.qty(left)} ${unit}, farqi yozib qo'yiladi`)}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
    };
    const showTotal = (self) => {
      const box = self.el.querySelector('[data-total]');
      if (!box) return;
      const v = self.values();
      box.innerHTML = html`<span>Jami</span><strong>${som(Core.lineSum(v.qty || 0, v.cost || 0))}</strong>`;
    };
    const self = UI.dialog({
      title: product.name,
      body: html`
        <p class="mute">Hozir omborda <strong>${Fmt.qty(left)} ${unit}</strong></p>
        <div class="tabs" role="group">${MODES.map(([key, label]) => html`<button type="button" data-act="mode" data-id="${key}" aria-pressed="${String(key === mode)}">${label}</button>`)}</div>
        ${bodies[mode]()}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: { mode: (el, dlg) => { dlg.close(); App.forms.stock(id, el.dataset.id); } },
      onInput: (el, dlg) => showTotal(dlg),
      onSubmit: async (values) => {
        const op = { in: Core.stockIn, out: Core.stockOut, count: Core.stockCount }[mode];
        await App.commit((s) => op(s, { ...values, productId: id }));
        const now = `${Fmt.qty(Core.stockOf(App.state, id))} ${unit}`;
        toast(`${product.name}: endi ${now} bor`);
      },
      focus: '#f-qty',
    });
    showTotal(self);
  };

  function openProduct(id) {
    const detail = () => {
      const p = App.state.products.get(id);
      const left = Core.stockOf(App.state, id);
      const moves = App.state.stockMoves.filter((m) => m.productId === id).reverse();
      const owing = Core.openDebts(App.state).flatMap((row) => row.goods.filter((g) => g.productId === id).map((g) => ({ row, qty: g.qty })));
      return html`
        <div class="tiles-row small">
          <div class="stat"><span>Omborda</span><strong>${Fmt.qty(left)} ${p.unit}</strong></div>
          <div class="stat"><span>Sotuv narxi</span><strong>${money(p.price)}</strong></div>
          <div class="stat"><span>Kelish narxi</span><strong>${p.cost ? money(p.cost) : '—'}</strong></div>
        </div>
        ${p.archived ? html`<p class="mute">Bu tovar ro'yxatdan o'chirilgan.</p>` : html`
          <div class="btn-row">
            <button type="button" class="btn primary" data-act="stock" data-id="${id}">Kirim yoki chiqim</button>
            <button type="button" class="btn" data-act="product-edit" data-id="${id}">${icon('edit', 18)} Tahrirlash</button>
          </div>`}
        ${owing.length ? html`<h3>Qarzga berilgani</h3><ul class="rows">${owing.map(({ row, qty }) => html`
          <li><div><strong>${row.customer.name}</strong><small>${Fmt.dateLong(row.day)}</small></div><b>${Fmt.qty(qty)} ${p.unit}</b></li>`)}</ul>` : ''}
        <h3>Kirim-chiqim tarixi</h3>
        ${moves.length ? movesTable(moves.slice(0, 100), { showProduct: false }) : html`<p class="mute">Hali harakat bo'lmagan.</p>`}`;
    };
    UI.dialog({ title: App.state.products.get(id).name, size: 'wide', body: html`<div data-live="detail"></div>`, live: { detail } });
  }

  // ---------- Sahifa ----------

  App.pages.tovarlar = {
    title: 'Tovarlar',
    view,
    live: { stock: stockList, history },
    render: () => html`
      <div class="page-head">
        <h1>Tovarlar</h1>
        <button type="button" class="btn primary" data-act="product-edit">${icon('plus')} Yangi tovar</button>
      </div>
      <div class="tabs page-tabs" role="group">
        <button type="button" data-act="view-set" data-key="tab" data-value="stock" aria-pressed="${String(view.tab === 'stock')}">Do'konda bor</button>
        <button type="button" data-act="view-set" data-key="tab" data-value="history" aria-pressed="${String(view.tab === 'history')}">Kirim-chiqim tarixi</button>
      </div>
      ${view.tab === 'stock' ? stockTab() : html`
        <div class="toolbar">${UI.rangeBar(view)}
          <div class="search">${icon('search')}<input type="search" id="move-find" data-bind="find" value="${view.find}" placeholder="Tovar nomi" autocomplete="off" aria-label="Tovar qidirish"></div>
        </div>
        <section class="card" data-live="history"></section>`}`,
  };

  Object.assign(App.actions, {
    'product-edit': (el) => App.forms.product({ id: el.dataset.id }),
    'product-open': (el) => openProduct(el.dataset.id),
    stock: (el) => App.forms.stock(el.dataset.id, el.dataset.mode),
    'stock-cancel': (el) => App.attempt(async () => {
      const move = App.state.stockMoves.find((m) => m.id === el.dataset.id);
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${App.state.products.get(move.productId).name}, ${MOVE_LABELS[move.type].toLowerCase()} ${Fmt.qty(move.qty)}: ombor avvalgi holatga qaytadi${move.cashMoveId ? ", kassadan to'langan pul ham kassaga qaytadi" : ''}.`,
      });
      if (!ok) return;
      await App.commit((s) => Core.cancelStockMove(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
  });
})();
