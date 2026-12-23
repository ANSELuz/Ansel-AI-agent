// Bosh sahifa: savdo, kassa, qarz va ombor bir qarashda; bugun esda tutish kerak bo'lgan ishlar.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const view = { range: 'today' };
  const RANGES = [['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', '7 kun'], ['month', 'Shu oy']];
  const BEFORE = { today: 'Kecha', yesterday: 'Undan oldingi kun', week: 'Oldingi 7 kun', month: "O'tgan oy" };

  // Bugungi savdo kechagi butun kun bilan emas, kechagi shu paytgacha bo'lgan savdo bilan solishtiriladi
  function yesterdayByNow(state, today) {
    const day = Fmt.addDays(today, -1);
    const until = Date.now() - 86400000;
    const before = (list) => Core.sum([...list.values()].filter((r) => r.day === day && r.ts <= until), (r) => r.total);
    return before(state.sales) - before(state.returns);
  }

  function salesCard(state, today) {
    const [from, to] = UI.rangeOf(view);
    const now = Stats.overview(state, from, to);
    const last = Stats.previousRange(from, to);
    const before = view.range === 'today' ? yesterdayByNow(state, today) : Stats.overview(state, last.from, last.to).net;
    return html`
      <section class="card today">
        <header><h2>Savdo</h2>${UI.tabs('range', RANGES, view.range)}</header>
        <p class="figure">${money(now.net)} <small>so'm</small></p>
        <p class="facts">
          ${before ? html`<span>${UI.delta(now.net, before)} ${view.range === 'today' ? 'kecha shu paytgacha' : BEFORE[view.range].toLowerCase()}: ${money(before)}</span>` : ''}
          <span><b>${now.count}</b> ta sotuv</span>
          ${now.count ? html`<span>o'rtacha chek <b>${money(now.average)}</b></span>` : ''}
          ${now.profit ? html`<span>foyda <b>${money(now.profit)}</b></span>` : ''}
          ${now.credit ? html`<span>qarzga <b class="debt">${money(now.credit)}</b></span>` : ''}
        </p>
        ${UI.chart(UI.points(Stats.series(state, from, to)), { now: RANGES.find(([key]) => key === view.range)[1], before: BEFORE[view.range] })}
      </section>`;
  }

  function strips(state, today) {
    const debtors = Core.debtors(state, today);
    const late = debtors.filter((d) => d.overdue > 0).length;
    const stock = Core.stockSummary(state);
    const owed = Goods.totalSupplierDebt(state);
    return [
      html`<a class="strip whole" href="#kassa"><span>Umumiy kassa</span><strong>${money(Core.kassaTotal(state))}</strong><small>${UI.byMethod(state.kassa)}</small></a>`,
      html`<a class="strip ${debtors.length ? 'debt' : ''}" href="#qarzlar"><span>Mijozlar qarzi</span><strong>${money(Core.totalDebt(state))}</strong>
        <small>${debtors.length} ta mijoz${late ? `, ${late} tasining muddati o'tgan` : ''}</small></a>`,
      html`<a class="strip" href="#katalog"><span>Do'kondagi tovar, sotuv narxida</span><strong>${money(stock.price)}</strong><small>${stock.kinds} xil tovar, kelish narxida ${money(stock.cost)}</small></a>`,
      owed ? html`<a class="strip" href="#yetkazuvchilar"><span>Yetkazib beruvchilarga qarzimiz</span><strong>${money(owed)}</strong></a>` : '',
    ].filter(Boolean);
  }

  // Shu oylik reja: qancha qoldi va kuniga qancha sotish kerak
  function planCard(state, today) {
    const { plan } = Core.settingsOf(state);
    if (!plan) return '';
    const month = today.slice(0, 7);
    const { net } = Stats.overview(state, `${month}-01`, today);
    const share = Math.max(0, Math.round((net / plan) * 100));
    const lastDay = Fmt.addDays(`${Fmt.addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1);
    const days = Fmt.daysBetween(today, lastDay) + 1;
    return html`
      <section class="card plan">
        <div class="card-head"><h2>${Fmt.monthName(month).replace(/^./, (ch) => ch.toUpperCase())} oyi rejasi</h2><a class="link" href="#sozlamalar">O'zgartirish</a></div>
        <p><b>${money(net)}</b> <span class="mute">/ ${money(plan)}</span> · ${share}%</p>
        <div class="meter"><i style="width:${Math.min(100, share)}%"></i></div>
        <p class="mute">${net >= plan ? 'Reja bajarildi.' : `Yana ${money(plan - net)} kerak, bu kuniga o'rtacha ${money((plan - net) / days)}.`}</p>
      </section>`;
  }

  // Yangi do'kon uchun: nimadan boshlash kerak
  function guide(state) {
    if (Core.flagsOf(state).guideHidden || Core.flagsOf(state).demo) return '';
    const steps = [
      [state.meta.has('settings'), "Do'kon nomi va telefonini yozing", 'Chekda chiqadi', html`<a class="btn small" href="#sozlamalar">Yozish</a>`],
      [state.cashMoves.length > 0, 'Kassadagi pulni kiriting', 'Hozir kassada turgan naqd pul', html`<button type="button" class="btn small" data-act="cash-add" data-kind="in">Kiritish</button>`],
      [state.products.size > 0, "Tovarlarni qo'shing", "Nomi, narxi va qoldig'i. Excel'dagi ro'yxatni ham yuklasa bo'ladi", html`
        <span class="btn-row"><button type="button" class="btn small" data-act="product-edit">Qo'shish</button><button type="button" class="btn small" data-act="import">Excel</button></span>`],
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
        <div class="card-head"><h2>Kam qolgan tovarlar</h2>${low.length ? html`<button type="button" class="link" data-act="catalog-low">Hammasi, ${low.length} ta</button>` : ''}</div>
        ${low.length ? html`<ul class="rows">${low.slice(0, 5).map((p) => html`
          <li>
            ${UI.thumb(state, p)}
            <div><a class="link" href="#tovar-${p.id}">${p.name}</a></div>
            <b class="${Core.stockOf(state, p.id) > 0 ? 'debt' : 'bad'}">${Core.stockOf(state, p.id) > 0 ? `${Fmt.qty(Core.stockOf(state, p.id))} ${p.unit}` : 'tugagan'}</b>
          </li>`)}</ul>
          <button type="button" class="btn small" data-act="low-in">${icon('truck', 18)} Hammasiga kirim ochish</button>` : html`<p class="mute">${state.products.size ? 'Hamma tovar yetarli.' : "Hali tovar qo'shilmagan."}</p>`}
      </section>`;
  }

  function topList(state) {
    const [from, to] = UI.rangeOf(view);
    const rows = Stats.productRows(state, from, to).filter((r) => r.net > 0).slice(0, 5);
    return html`
      <section class="card">
        <div class="card-head"><h2>Ko'p sotilgan tovarlar</h2><a class="link" href="#tovar-hisoboti">Tovarlar hisoboti</a></div>
        ${rows.length ? UI.rank(rows.map((r) => ({
          name: r.product.name, value: r.net, note: `${Fmt.qty(r.qty)} ${r.product.unit}`, image: UI.thumb(state, r.product), href: `tovar-${r.product.id}`,
        }))) : html`<p class="mute">Bu davrda savdo bo'lmagan.</p>`}
      </section>`;
  }

  // ---------- Eslatmalar ----------

  function noteList(state, today) {
    const notes = Core.openNotes(state).filter((n) => n.dueDay <= Fmt.addDays(today, 7));
    const born = Core.birthdays(state, today);
    return html`
      <section class="card">
        <div class="card-head"><h2>Eslatmalar</h2><button type="button" class="link" data-act="note-edit">Qo'shish</button></div>
        ${notes.length + born.length ? html`<ul class="rows">
          ${born.map(({ customer, day }) => html`
            <li>${icon('gift', 22)}<div><a class="link" href="#mijoz-${customer.id}">${customer.name}</a><small>tug'ilgan kuni, ${Fmt.dateNear(day, today)}</small></div>${customer.phone ? html`<span class="nowrap">${customer.phone}</span>` : ''}</li>`)}
          ${notes.map((note) => App.noteRow(note, today))}</ul>` : html`<p class="mute">Yaqin kunlarga eslatma yo'q.</p>`}
      </section>`;
  }

  App.noteRow = (note, today = Fmt.dayKey()) => {
    const customer = note.customerId && App.state.customers.get(note.customerId);
    return html`
      <li class="${note.doneAt ? 'mute' : ''}">
        ${note.dueDay ? html`<button type="button" class="tick" data-act="note-done" data-id="${note.id}" aria-pressed="${String(Boolean(note.doneAt))}" aria-label="Bajarildi">${note.doneAt ? icon('check', 17) : ''}</button>` : ''}
        <div><button type="button" class="link plain" data-act="note-edit" data-id="${note.id}">${note.text}</button>
          <small>${note.dueDay && !note.doneAt ? UI.dueBadge(note.dueDay, today) : html`${Fmt.dateLong(note.day)}`}${customer ? html` <a class="link" href="#mijoz-${customer.id}">${customer.name}</a>` : ''}</small></div>
      </li>`;
  };

  App.forms.note = ({ id, customerId = null } = {}) => {
    const old = id ? App.state.notes.get(id) : null;
    const customer = App.state.customers.get(old ? old.customerId : customerId);
    UI.dialog({
      title: old ? 'Eslatma' : customer ? 'Qayd yoki eslatma' : 'Yangi eslatma', size: 'narrow',
      body: html`
        ${customer ? html`<p class="mute">Mijoz: ${customer.name}</p>` : ''}
        ${field('Matni', UI.textArea('text', old ? old.text : '', 'maxlength="500" placeholder="Masalan: divan kelsa, qo\'ng\'iroq qilish"'))}
        ${field('Qaysi kuni eslatilsin', html`<input type="date" name="dueDay" value="${old ? old.dueDay || '' : customer ? '' : Fmt.dayKey()}">`, customer ? "Yozilmasa, oddiy qayd bo'lib turadi" : 'Shu kuni bosh sahifada chiqadi')}`,
      foot: html`${old ? html`<button type="button" class="btn ghost-bad" data-act="note-delete">${icon('trash', 18)} O'chirish</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'note-delete': (el, self) => App.attempt(async () => { await App.commit((s) => Core.archiveRecord(s, 'notes', id)); self.close(); toast("Eslatma o'chirildi"); }),
      },
      onSubmit: async (values) => {
        if (!customer && !values.dueDay) throw new Core.UserError('Sanani tanlang');
        await App.commit((s) => Core.saveNote(s, { ...values, id, customerId: customer ? customer.id : null }));
        toast('Saqlandi');
      },
      focus: '#f-text',
    });
  };

  // ---------- Sahifa ----------

  App.pages.bosh = {
    title: 'Bosh sahifa',
    view,
    render() {
      const { state } = App;
      const today = Fmt.dayKey();
      const age = App.backupAge();
      const side = strips(state, today);
      const plan = planCard(state, today);
      return html`
        <div class="page-head"><div><h1>Bosh sahifa</h1><p class="mute">${Fmt.dateFull(today)}</p></div><a class="btn primary" href="#sotuv">${icon('plus')} Yangi sotuv <kbd>F2</kbd></a></div>
        ${age >= 3 ? html`<div class="notice">${icon('save')}<p><strong>${age} kundan beri zaxira olinmagan.</strong> ${Phone.here ? "Telefon yo'qolsa yoki dastur o'chirilsa" : 'Kompyuter buzilsa yoki brauzer tozalansa'}, ma'lumot yo'qoladi.</p><button type="button" class="btn small" data-act="backup">Zaxira olish</button></div>` : ''}
        ${guide(state)}
        <div class="board" style="--rows:${side.length}">${salesCard(state, today)}${side}</div>
        ${plan}
        <div class="columns"><div class="stack">${dueList(state, today)}${topList(state)}</div><div class="stack">${noteList(state, today)}${lowList(state)}</div></div>`;
    },
  };

  Object.assign(App.actions, {
    'guide-hide': () => App.attempt(() => App.commit((state) => Core.saveMeta(state, 'flags', { guideHidden: true }))),
    'report-day': (el) => {
      Object.assign(App.pages.hisobot.view, { range: 'custom', from: el.dataset.id, to: el.dataset.id });
      App.go('hisobot');
    },
    'note-edit': (el) => App.forms.note({ id: el.dataset.id, customerId: el.dataset.customer }),
    'note-done': (el) => App.attempt(() => App.commit((s) => Core.markNote(s, el.dataset.id, !s.notes.get(el.dataset.id).doneAt))),
    'low-in': () => App.newDoc('in', Core.stockSummary(App.state).low.map((p) => p.id)),
  });
})();
