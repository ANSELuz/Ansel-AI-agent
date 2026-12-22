// Kassa: qancha pul bor, qayerdan kirdi, nimaga chiqdi.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const view = { range: 'today', method: '', kind: '', limit: 200 };
  const manual = (kind) => Object.entries(Core.CATEGORIES).filter(([, c]) => c.manual && c.kind === kind).map(([key, c]) => [key, c.label]);

  function describe(move) {
    const { state } = App;
    if (move.saleId) return html`<button type="button" class="link" data-act="sale-open" data-id="${move.saleId}">Sotuv №${state.sales.get(move.saleId).no}</button>${move.customerId ? ` ${state.customers.get(move.customerId).name}` : ''}`;
    if (move.customerId) return html`<a class="link" href="#mijoz-${move.customerId}">${state.customers.get(move.customerId).name}</a> ${move.note}`;
    return move.note;
  }

  App.cashTable = (moves, showDay = false, withActions = true) => html`
    <table class="table">
      <thead><tr><th>Vaqti</th><th>Nima uchun</th><th>Izoh</th><th>Kassa</th><th class="num">Summa</th>${withActions ? html`<th></th>` : ''}</tr></thead>
      <tbody>${moves.map((move) => {
        const amount = Core.signed(move);
        const gone = App.state.reversed.has(move.id);
        return html`
          <tr class="${gone || move.reversalOf ? 'gone' : ''}">
            <td class="nowrap">${showDay ? `${Fmt.dateLong(move.day)}, ` : ''}${Fmt.time(move.ts)}</td>
            <td class="main">${move.reversalOf ? 'Bekor qilindi: ' : ''}${Core.CATEGORIES[move.category].label}${gone ? html` <span class="badge">bekor qilingan</span>` : ''}</td>
            <td class="wide-cell">${describe(move)}</td>
            <td>${Core.METHOD_LABELS[move.method]}</td>
            <td class="num sum"><b class="${amount > 0 ? 'ok' : 'bad'}">${amount > 0 ? '+' : ''}${money(amount)}</b></td>
            ${withActions ? html`<td class="acts">${Core.canCancelCash(App.state, move) ? html`<button type="button" class="link mute" data-act="cash-cancel" data-id="${move.id}">Bekor qilish</button>` : ''}</td>` : ''}
          </tr>`;
      })}</tbody>
    </table>`;

  function list() {
    const [from, to] = UI.rangeOf(view);
    const moves = App.state.cashMoves.filter((m) => m.day >= from && m.day <= to
      && (!view.method || m.method === view.method)
      && (!view.kind || m.kind === view.kind)).reverse();
    if (moves.length === 0) return UI.empty("Bu davrda kassada harakat bo'lmagan.");
    // Kassalar orasidagi o'tkazma umumiy kassa uchun kirim ham, chiqim ham emas
    const total = (kind) => Core.sum(moves.filter((m) => m.kind === kind && (view.method || !m.pairId)), (m) => m.amount);
    return html`
      <p class="flow"><span>Kirim <b class="ok">+${money(total('in'))}</b></span><span>Chiqim <b class="bad">−${money(total('out'))}</b></span></p>
      ${App.cashTable(moves.slice(0, view.limit), from !== to)}
      ${moves.length > view.limit ? html`<button type="button" class="btn" data-act="view-set" data-key="limit" data-value="${view.limit + 200}">Yana ko'rsatish</button>` : ''}`;
  }

  App.pages.kassa = {
    title: 'Kassa',
    view,
    live: { cash: list },
    render() {
      const { kassa } = App.state;
      return html`
        <div class="page-head">
          <h1>Kassa</h1>
          <div class="btn-row">
            <button type="button" class="btn primary" data-act="cash-add" data-kind="in">${icon('plus')} Kirim</button>
            <button type="button" class="btn primary" data-act="cash-add" data-kind="out">${icon('minus')} Chiqim</button>
            <button type="button" class="btn" data-act="cash-move">${icon('swap')} O'tkazish</button>
          </div>
        </div>
        <div class="tiles-row">
          <div class="stat whole"><span>Umumiy kassa</span><strong>${money(Core.kassaTotal(App.state))}</strong></div>
          ${Core.METHODS.map((m) => html`<div class="stat"><span>${Core.METHOD_LABELS[m]}</span><strong>${money(kassa[m])}</strong></div>`)}
        </div>
        <div class="toolbar">
          ${UI.rangeBar(view)}
          <select data-bind="kind" aria-label="Kirim yoki chiqim">${[['', 'Kirim va chiqim'], ['in', 'Faqat kirim'], ['out', 'Faqat chiqim']].map(([k, l]) => html`<option value="${k}" ${UI.raw(view.kind === k ? 'selected' : '')}>${l}</option>`)}</select>
          <select data-bind="method" aria-label="Qaysi kassa">${[['', 'Hamma kassa'], ...UI.methodOptions].map(([k, l]) => html`<option value="${k}" ${UI.raw(view.method === k ? 'selected' : '')}>${l}</option>`)}</select>
        </div>
        <section class="card" data-live="cash"></section>`;
    },
  };

  function openCash(kind) {
    const empty = App.state.cashMoves.length === 0;
    UI.dialog({
      title: kind === 'in' ? 'Kassaga kirim' : 'Kassadan chiqim',
      body: html`
        <p class="mute">${kind === 'in' ? "Savdo va qarz to'lovlari kassaga o'zi tushadi, ularni bu yerda yozmang." : "Tovar uchun to'langan pulni Tovarlar bo'limida, kirim qilayotganda yozing."}</p>
        ${field('Summa', UI.moneyInput('amount', null, 'placeholder="0"'))}
        ${field('Nima uchun', UI.select('category', kind === 'in' ? manual(kind) : [['', 'Tanlang'], ...manual(kind)], kind === 'in' ? (empty ? 'opening' : 'otherIn') : ''))}
        ${UI.seg(kind === 'in' ? 'Qaysi kassaga' : 'Qaysi kassadan', 'method', UI.methodOptions, 'cash')}
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary wide">Saqlash</button>`,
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

  Object.assign(App.actions, {
    'cash-add': (el) => openCash(el.dataset.kind),
    'cash-move': openMove,
    'cash-cancel': (el) => App.attempt(async () => {
      const move = App.state.cashMoves.find((m) => m.id === el.dataset.id);
      const also = move.debtMoveId ? ' Mijozning qarzi ham qaytib tiklanadi.' : move.stockMoveId ? ' Shu tovar kirimi ham ombordan chiqariladi.' : '';
      const ok = await UI.ask({
        title: 'Yozuvni bekor qilish', ok: 'Bekor qilish', danger: true,
        text: `${Core.CATEGORIES[move.category].label}, ${som(move.amount)}: kassa avvalgi holatga qaytadi.${also}`,
      });
      if (!ok) return;
      await App.commit((s) => Core.cancelCash(s, move.id));
      toast('Yozuv bekor qilindi');
    }),
  });
})();
