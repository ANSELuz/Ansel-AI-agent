// Bosh sahifa: bugungi savdo, kassa, qarz va ombor bir qarashda.

(() => {
  'use strict';

  const { html, icon } = UI;
  const { som, money } = Fmt;

  // Oxirgi 14 kun: bugungi ustun ajralib turadi, ustun bosilsa o'sha kunning hisoboti ochiladi.
  function trend(days) {
    const top = Math.max(1, ...days.map((d) => d.total));
    return html`
      <ol class="trend" aria-label="Oxirgi 14 kun savdosi">${days.map((d) => html`
        <li><button type="button" data-act="report-day" data-id="${d.day}" aria-label="${Fmt.dateLong(d.day)}: ${som(d.total)}">
          <i style="height:${d.total > 0 ? Math.max(3, Math.round((d.total / top) * 100)) : 0}%"></i>
          <span class="tip"><b>${som(d.total)}</b>${Fmt.dateLong(d.day)}, ${d.count} ta sotuv</span>
        </button><span class="day">${Number(d.day.slice(8))}</span></li>`)}
      </ol>`;
  }

  // Yangi do'kon uchun: nimadan boshlash kerak
  function guide(state) {
    if (Core.flagsOf(state).guideHidden || Core.flagsOf(state).demo) return '';
    const steps = [
      [state.meta.has('settings'), "Do'kon nomi va telefonini yozing", 'Chekda chiqadi', html`<a class="btn small" href="#sozlamalar">Yozish</a>`],
      [state.cashMoves.length > 0, 'Kassadagi pulni kiriting', 'Hozir kassada turgan naqd pul', html`<button type="button" class="btn small" data-act="cash-add" data-kind="in">Kiritish</button>`],
      [state.products.size > 0, "Tovarlarni qo'shing", 'Nomi, narxi va qoldig\'i', html`<button type="button" class="btn small" data-act="product-edit">Qo'shish</button>`],
      [state.debtMoves.length > 0, "Daftardagi qarzlarni ko'chiring", "Kim, qancha qarzdor. Yo'q bo'lsa, o'tkazib yuboring", html`<button type="button" class="btn small" data-act="customer-edit" data-debt="1">Qo'shish</button>`],
      [state.sales.size > 0, 'Birinchi sotuvni qiling', '', html`<a class="btn small" href="#sotuv">Sotish</a>`],
    ];
    return html`
      <section class="card guide">
        <div class="card-head"><h2>Ishni boshlash</h2><button type="button" class="link" data-act="guide-hide">Yashirish</button></div>
        <ol>${steps.map(([done, title, text, action]) => html`
          <li class="${done ? 'done' : ''}">
            <span class="tick">${done ? icon('check', 18) : ''}</span>
            <div><strong>${title}</strong>${text ? html`<small>${text}</small>` : ''}</div>
            ${done ? '' : action}
          </li>`)}
        </ol>
      </section>`;
  }

  function dueList(state, today) {
    const soon = Core.openDebts(state).filter((row) => row.dueDay && row.dueDay <= Fmt.addDays(today, 3)).slice(0, 5);
    return html`
      <section class="card">
        <div class="card-head"><h2>Qaytish vaqti kelgan qarzlar</h2><a class="link" href="#qarzlar">Hamma qarzlar</a></div>
        ${soon.length ? html`<ul class="rows">${soon.map((row) => html`
          <li>
            <div><a class="link" href="#mijoz-${row.customer.id}">${row.customer.name}</a><small>${UI.dueBadge(row.dueDay, today)}</small></div>
            <b>${money(row.left)}</b>
            <button type="button" class="btn small" data-act="debt-pay" data-id="${row.customer.id}" data-target="${row.id}">To'lov</button>
          </li>`)}</ul>` : html`<p class="mute">Yaqin 3 kunda qaytishi kerak bo'lgan qarz yo'q.</p>`}
      </section>`;
  }

  function lowList(state) {
    const { low } = Core.stockSummary(state);
    return html`
      <section class="card">
        <div class="card-head"><h2>Kam qolgan tovarlar</h2><a class="link" href="#tovarlar">Hamma tovarlar</a></div>
        ${low.length ? html`<ul class="rows">${low.slice(0, 5).map((p) => html`
          <li>
            <div><strong>${p.name}</strong></div>
            <b class="${Core.stockOf(state, p.id) > 0 ? 'debt' : 'bad'}">${Core.stockOf(state, p.id) > 0 ? `${Fmt.qty(Core.stockOf(state, p.id))} ${p.unit}` : 'tugagan'}</b>
            <button type="button" class="btn small" data-act="stock" data-id="${p.id}">Kirim</button>
          </li>`)}</ul>${low.length > 5 ? html`<p class="mute">va yana ${low.length - 5} ta tovar</p>` : ''}` : html`<p class="mute">Hamma tovar yetarli.</p>`}
      </section>`;
  }

  App.pages.bosh = {
    title: 'Bosh sahifa',
    render() {
      const { state } = App;
      const today = Fmt.dayKey();
      const { days } = Core.report(state, Fmt.addDays(today, -13), today);
      const now = days.at(-1);
      const debtors = Core.debtors(state, today);
      const late = debtors.filter((d) => d.overdue > 0);
      const stock = Core.stockSummary(state);
      const age = App.backupAge();
      return html`
        <div class="page-head"><h1>${Fmt.dateFull(today)}</h1><a class="btn primary" href="#sotuv">${icon('plus')} Yangi sotuv <kbd>F2</kbd></a></div>
        ${age >= 3 ? html`<div class="notice">${icon('save')}<p><strong>${age} kundan beri zaxira olinmagan.</strong> Kompyuter buzilsa yoki brauzer tozalansa, ma'lumot yo'qoladi.</p><button type="button" class="btn small" data-act="backup">Zaxira olish</button></div>` : ''}
        ${guide(state)}
        <div class="board">
          <section class="today">
            <h2>Bugungi savdo</h2>
            <p class="figure">${money(now.total)} <small>so'm</small></p>
            <p>${now.count} ta sotuv${now.debt ? html`, shundan ${som(now.debt)} qarzga` : ''}${now.profit ? html`. Foyda ${som(now.profit)}` : ''}</p>
            ${trend(days)}
          </section>
          <a class="strip" href="#kassa">
            <span>Kassada jami</span><strong>${money(Core.kassaTotal(state))}</strong>
            <small>${UI.byMethod(state.kassa)}</small>
          </a>
          <a class="strip ${debtors.length ? 'debt' : ''}" href="#qarzlar">
            <span>Mijozlar qarzi</span><strong>${money(Core.totalDebt(state))}</strong>
            <small>${debtors.length} ta mijoz${late.length ? `, ${late.length} tasining muddati o'tgan` : ''}</small>
          </a>
          <a class="strip" href="#tovarlar">
            <span>Do'kondagi tovar, sotuv narxida</span><strong>${money(stock.price)}</strong>
            <small>${stock.kinds} xil tovar, kelish narxida ${money(stock.cost)}</small>
          </a>
        </div>
        <div class="columns">${dueList(state, today)}${lowList(state)}</div>`;
    },
  };

  Object.assign(App.actions, {
    'guide-hide': () => App.attempt(() => App.commit((state) => Core.saveMeta(state, 'flags', { guideHidden: true }))),
    'report-day': (el) => {
      Object.assign(App.pages.hisobot.view, { range: 'custom', from: el.dataset.id, to: el.dataset.id });
      App.go('hisobot');
    },
  });
})();
