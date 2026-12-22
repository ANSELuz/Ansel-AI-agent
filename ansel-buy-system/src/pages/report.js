// Hisobot: kun (yoki davr) savdosi, umumiy kassa, foyda; kun oxirida kunni yopish.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { som, money } = Fmt;
  const view = { range: 'today' };

  // Bo'lak ranglari to'lov turiga bog'langan, summaga qarab almashmaydi (style.css: --pay-…)
  const payParts = (r) => [...Core.METHODS.map((m) => [m, Core.METHOD_LABELS[m], r.paid[m]]), ['debt', 'Qarzga', r.credit]];

  function paySplit(r) {
    const parts = payParts(r);
    const share = (n) => (r.total ? Math.round((n / r.total) * 100) : 0);
    return html`
      <div class="split" aria-hidden="true">${parts.filter(([, , n]) => n > 0).map(([key, , n]) => html`<i class="pay-${key}" style="flex-grow:${n}"></i>`)}</div>
      <dl class="sums">${parts.map(([key, label, n]) => html`
        <div class="${n ? '' : 'zero'}"><dt><i class="dot pay-${key}"></i>${label}</dt><dd>${money(n)}${n ? html` <small>${share(n)}%</small>` : ''}</dd></div>`)}
        <div class="strong"><dt>Jami savdo</dt><dd>${som(r.total)}</dd></div>
        ${r.returned ? html`<div class="bad"><dt>Qaytgan tovar</dt><dd>−${money(r.returned)}</dd></div><div class="strong"><dt>Sof savdo</dt><dd>${som(r.net)}</dd></div>` : ''}
        ${r.discount ? html`<div class="mute"><dt>Berilgan chegirma (jamidan ayrilgan)</dt><dd>${money(r.discount)}</dd></div>` : ''}
      </dl>`;
  }

  function kassaTable(r) {
    const single = r.from === r.to;
    const cells = (row) => html`${Core.METHODS.map((m) => html`<td class="num ${row[m] ? '' : 'zero'}" data-l="${Core.METHOD_LABELS[m]}">${money(row[m])}</td>`)}<td class="num sum"><b>${money(row.total)}</b></td>`;
    return html`
      <table class="table kassa-table">
        <thead><tr><th></th>${Core.METHODS.map((m) => html`<th class="num">${Core.METHOD_LABELS[m]}</th>`)}<th class="num">Jami</th></tr></thead>
        <tbody>
          <tr class="edge"><td class="main">${single ? 'Kun boshida' : 'Davr boshida'}</td>${cells(r.kassa.opening)}</tr>
          ${r.kassa.rows.map((row) => html`<tr><td class="main">${row.label}</td>${cells(row)}</tr>`)}
          <tr class="edge total"><td class="main">${r.to === Fmt.dayKey() ? 'Hozir kassada' : single ? 'Kun oxirida' : 'Davr oxirida'}</td>${cells(r.kassa.closing)}</tr>
        </tbody>
      </table>`;
  }

  const profitList = (r) => html`
    <dl class="sums">
      <div><dt>Savdodan foyda</dt><dd>${money(r.profit)}</dd></div>
      ${r.expenses.map((row) => html`<div><dt>${row.label}</dt><dd>−${money(row.amount)}</dd></div>`)}
      ${r.expenses.length ? '' : html`<div class="zero"><dt>Xarajatlar</dt><dd>0</dd></div>`}
      ${r.losses ? html`<div class="${r.losses > 0 ? 'bad' : ''}"><dt>Yo'qotish: singan tovar, sanash farqi, kechilgan qarz</dt><dd>${r.losses > 0 ? '−' : '+'}${money(Math.abs(r.losses))}</dd></div>` : ''}
      <div class="strong"><dt>Sof foyda</dt><dd>${som(r.netProfit)}</dd></div>
    </dl>
    ${r.unknownCost ? html`<p class="mute">Ba'zi sotilgan tovarlarning kelish narxi yozilmagan, shuning uchun foyda haqiqiysidan ko'proq ko'rinishi mumkin.</p>` : ''}`;

  const debtSummary = (r) => html`
    <dl class="sums">
      <div><dt>Qarzga berildi</dt><dd>${money(r.credit)}</dd></div>
      <div><dt>Qarz qaytdi</dt><dd>${money(r.debtPaid)}</dd></div>
      <div class="strong debt"><dt>Mijozlar qarzi jami</dt><dd>${som(r.debtEnd)}</dd></div>
    </dl>`;

  // ---------- Davr grafigi ----------

  // Uzun davrda har kun emas, har oy bitta qator bo'ladi.
  // diff — kun yopilganda sanoq qancha farq qilgani (yopilmagan bo'lsa null)
  function chartRows(r) {
    const diffs = new Map();
    for (const c of App.state.closings) diffs.set(c.day, (diffs.get(c.day) || 0) + c.diff);
    const days = r.days.map((d) => ({ ...d, diff: diffs.has(d.day) ? diffs.get(d.day) : null, name: Fmt.dateLong(d.day), tick: String(Number(d.day.slice(8))) }));
    if (days.length <= 62) return days;
    const months = new Map();
    for (const d of days) {
      const key = d.day.slice(0, 7);
      const row = months.get(key) || { count: 0, total: 0, debt: 0, profit: 0, diff: null, name: `${Fmt.monthName(key)} ${key.slice(0, 4)}`, tick: Fmt.monthName(key).replace(/^(\w{3})\w{2,}$/, '$1') };
      for (const name of ['count', 'total', 'debt', 'profit']) row[name] += d[name];
      if (d.diff !== null) row.diff = (row.diff || 0) + d.diff;
      months.set(key, row);
    }
    return [...months.values()];
  }

  function niceTop(value) {
    const step = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
    return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * step).find((n) => n >= value);
  }

  function chart(rows) {
    const top = niceTop(Math.max(1, ...rows.map((d) => d.total)));
    const every = rows.length <= 14 ? 1 : rows.length <= 31 ? 5 : 10;
    return html`
      <figure class="chart">
        <div class="plot">
          ${[1, 0.5, 0].map((n) => html`<span class="grid" style="bottom:${n * 100}%"><em>${n ? Fmt.short(top * n) : '0'}</em></span>`)}
          <ol>${rows.map((d) => html`
            <li><button type="button" ${d.day ? UI.raw('data-act="report-day"') : ''} data-id="${d.day || ''}" aria-label="${d.name}: ${som(d.total)}">
              <i style="height:${d.total > 0 ? Math.max(1, (d.total / top) * 100) : 0}%"></i>
              <span class="tip"><b>${som(d.total)}</b>${d.name}, ${d.count} ta sotuv</span></button></li>`)}
          </ol>
        </div>
        <div class="ticks" aria-hidden="true">${rows.map((d, i) => html`<span>${i % every === 0 ? d.tick : ''}</span>`)}</div>
      </figure>`;
  }

  const dayTable = (rows) => html`
    <table class="table">
      <thead><tr><th>${rows[0].day ? 'Kun' : 'Oy'}</th><th class="num">Sotuvlar</th><th class="num">Qarzga</th><th class="num">Foyda</th><th class="num">Kassa farqi</th><th class="num">Savdo</th></tr></thead>
      <tbody>${[...rows].reverse().map((d) => html`
        <tr>
          <td class="main">${d.day ? html`<button type="button" class="link" data-act="report-day" data-id="${d.day}">${d.name}</button>` : d.name}</td>
          <td class="num" data-l="Sotuvlar">${d.count}</td><td class="num" data-l="Qarzga">${money(d.debt)}</td>
          <td class="num" data-l="Foyda">${money(d.profit)}</td>
          <td class="num" data-l="Kassa farqi">${d.diff === null ? html`<span class="mute">${d.day ? 'yopilmagan' : '—'}</span>` : diffText(d.diff)}</td>
          <td class="num sum"><b>${money(d.total)}</b></td>
        </tr>`)}
      </tbody>
    </table>`;
  const diffText = (diff) => (diff === 0 ? html`<span class="ok">to'g'ri</span>` : html`<b class="${diff < 0 ? 'bad' : 'ok'}">${diff > 0 ? '+' : ''}${money(diff)}</b>`);

  // ---------- Hisobot varag'i (ekranda ham, qog'ozda ham shu) ----------

  function sheet(r) {
    const single = r.from === r.to;
    const now = r.to === Fmt.dayKey();
    const { state } = App;
    const credits = r.sales.filter((s) => s.debt > 0);
    const spent = single ? state.cashMoves.filter((m) => m.day === r.from && Core.CATEGORIES[m.category].group === 'expense') : [];
    const rows = single ? [] : chartRows(r);
    return html`
      <div class="leads">
        <div class="lead sale"><span>${single ? 'Kunlik savdo' : 'Shu davrdagi savdo'}</span><strong>${money(r.net)} <small>so'm</small></strong><p>${r.count} ta sotuv</p></div>
        <div class="lead cash"><span>Umumiy kassa, ${now ? 'hozir' : single ? 'kun oxirida' : 'davr oxirida'}</span><strong>${money(r.kassa.closing.total)} <small>so'm</small></strong><p>${UI.byMethod(r.kassa.closing)}</p></div>
      </div>
      ${single ? '' : html`<section class="card"><h2>${rows[0].day ? 'Kunlar' : 'Oylar'} bo'yicha savdo</h2>${chart(rows)}</section>`}
      <div class="columns">
        <section class="card"><h2>Savdo qanday to'landi</h2>${paySplit(r)}</section>
        <div class="stack">
          <section class="card"><h2>Foyda</h2>${profitList(r)}</section>
          <section class="card"><h2>Qarz</h2>${debtSummary(r)}</section>
        </div>
      </div>
      <section class="card"><h2>Kassa hisobi</h2>${kassaTable(r)}</section>
      ${r.products.length ? html`
        <section class="card"><h2>Sotilgan tovarlar</h2>
          <table class="table">
            <thead><tr><th>Tovar</th><th class="num">Soni</th><th class="num">Foyda</th><th class="num">Summa</th></tr></thead>
            <tbody>${r.products.map((p) => html`
              <tr><td class="main">${p.name}</td><td class="num" data-l="Soni">${Fmt.qty(p.qty)} ${p.unit}</td><td class="num" data-l="Foyda">${money(p.profit)}</td><td class="num sum"><b>${money(p.sum)}</b></td></tr>`)}
            </tbody>
          </table>
        </section>` : ''}
      ${credits.length ? html`
        <section class="card"><h2>Qarzga berilganlar</h2>
          <table class="table">
            <thead><tr><th>Mijoz</th><th>Tovarlar</th><th>Qaytarishi kerak</th><th class="num">Qarz</th></tr></thead>
            <tbody>${credits.map((s) => html`
              <tr><td class="main">${state.customers.get(s.customerId).name}</td><td class="wide-cell">${UI.goodsText(s.items)}</td>
                <td data-l="Qaytarishi kerak">${s.dueDay ? Fmt.dateLong(s.dueDay) : 'muddatsiz'}</td><td class="num sum"><b class="debt">${money(s.debt)}</b></td></tr>`)}
            </tbody>
          </table>
        </section>` : ''}
      ${r.debtPayments.length ? html`
        <section class="card"><h2>Qaytgan qarzlar</h2>
          <table class="table">
            <thead><tr><th>Mijoz</th><th>Qanday</th><th class="num">Summa</th></tr></thead>
            <tbody>${r.debtPayments.map((m) => html`
              <tr><td class="main">${m.reversalOf ? 'Bekor qilindi: ' : ''}${state.customers.get(m.customerId).name}</td><td>${Core.METHOD_LABELS[m.method]}</td><td class="num sum"><b>${money(-m.amount)}</b></td></tr>`)}
            </tbody>
          </table>
        </section>` : ''}
      ${spent.length ? html`<section class="card"><h2>Xarajatlar</h2>${App.cashTable(spent, false, false)}</section>` : ''}
      ${single && r.sales.length ? html`<section class="card"><h2>Hamma sotuvlar</h2>${App.salesTable(r.sales)}</section>` : ''}
      ${single ? '' : html`<section class="card"><h2>${rows[0].day ? 'Har bir kun' : 'Har bir oy'}</h2>${dayTable(rows)}</section>`}`;
  }

  const diffWords = (diff) => (diff === 0 ? "naqd pul to'g'ri chiqdi" : diff < 0 ? `${som(-diff)} kam chiqdi` : `${som(diff)} ortiqcha chiqdi`);

  // ---------- Kunni yopish ----------

  function closeStrip(day) {
    const closing = Core.lastClosing(App.state, day);
    const today = day === Fmt.dayKey();
    if (!closing) {
      return today ? html`
        <div class="close-strip">${icon('lock', 24)}<p><strong>Kun hali yopilmagan.</strong> Kechqurun naqd pulni sanab, kunni yoping.</p>
          <button type="button" class="btn primary" data-act="day-close">Kunni yopish</button></div>` : '';
    }
    const changed = today && Core.changedAfterClosing(App.state, closing);
    return html`
      <div class="close-strip done">${icon('check', 24)}
        <p><strong>Kun soat ${Fmt.time(closing.ts)} da yopilgan.</strong> ${som(closing.counted)} sanaldi, ${diffWords(closing.diff)}.${closing.taken ? ` Kassadan ${som(closing.taken)} olindi.` : ''}${changed ? ' Shundan keyin yangi yozuv qo\'shilgan.' : ''}</p>
        ${changed ? html`<button type="button" class="btn" data-act="day-close">Qayta yopish</button>` : ''}
      </div>`;
  }

  function openClose() {
    const expected = App.state.kassa.cash;
    const sync = (self) => {
      const { counted, taken } = self.values();
      const out = self.el.querySelector('.pay-result');
      const diff = (counted || 0) - expected;
      out.className = `pay-result ${counted === null ? '' : diff < 0 ? 'bad' : 'ok'}`;
      out.innerHTML = counted === null ? html`<span>Sanab chiqilgan pulni yozing</span>`
        : html`<span>${diff === 0 ? "To'g'ri chiqdi" : diff < 0 ? 'Kam chiqdi' : 'Ortiqcha chiqdi'}</span><strong>${diff ? som(Math.abs(diff)) : ''}</strong>`;
      self.el.querySelector('.stay').textContent = `Ertaga kassada ${som(Math.max(0, (counted || 0) - (taken || 0)))} bilan boshlanadi.`;
    };
    const self = UI.dialog({
      title: 'Kunni yopish',
      body: html`
        <div class="pay-total"><span>Dastur bo'yicha naqd pul</span><strong>${som(expected)}</strong></div>
        ${field('Kassada sanalgan naqd pul', UI.moneyInput('counted', null, 'placeholder="0"'))}
        <div class="pay-result"></div>
        ${field('Shundan olib ketiladi', UI.moneyInput('taken', null, 'placeholder="0"'), "Egasi pulni olib ketsa, yozing. Olinmasa, bo'sh qoldiring")}
        <p class="mute stay"></p>
        ${field('Izoh', UI.textInput('note', '', 'maxlength="300" placeholder="Ixtiyoriy"'))}`,
      foot: html`<button type="submit" class="btn primary big wide">${icon('lock')} Kunni yopish</button>`,
      onInput: (el, dlg) => sync(dlg),
      onSubmit: async (values) => {
        const { closing } = await App.commit((s) => Core.closeDay(s, values));
        if (!App.preview && !Core.flagsOf(App.state).demo) await App.attempt(App.backup);
        setTimeout(() => closed(closing), 0);
      },
      focus: '#f-counted',
    });
    sync(self);
  }

  function closed(closing) {
    const r = Core.report(App.state, closing.day);
    UI.dialog({
      title: 'Kun yopildi', size: 'wide',
      body: html`
        <div class="leads small">
          <div class="lead sale"><span>Kunlik savdo</span><strong>${money(r.net)}</strong><p>${r.count} ta sotuv</p></div>
          <div class="lead cash"><span>Umumiy kassa</span><strong>${money(r.kassa.closing.total)}</strong><p>${UI.byMethod(r.kassa.closing)}</p></div>
        </div>
        <p>Sanaganda ${diffWords(closing.diff)}.${closing.taken ? ` Kassadan ${som(closing.taken)} olindi.` : ''}</p>
        ${App.preview || Core.flagsOf(App.state).demo ? '' : html`<p class="mute">Zaxira fayli "Yuklanmalar" (Downloads) papkasiga saqlandi. Uni fleshka yoki Telegramga ham ko'chirib qo'ying.</p>`}`,
      foot: html`
        <button type="button" class="btn" data-act="report-copy" data-id="${closing.day}">${icon('copy')} Telegramga nusxa</button>
        <button type="button" class="btn only-local" data-act="report-print" data-id="${closing.day}">${icon('print')} Chop etish</button>
        <button type="submit" class="btn primary">Tayyor</button>`,
    });
  }

  // ---------- Sahifa ----------

  const chosen = (el) => (el.dataset.id ? [el.dataset.id, el.dataset.id] : UI.rangeOf(view));

  App.pages.hisobot = {
    title: 'Hisobot',
    view,
    render() {
      const [from, to] = UI.rangeOf(view);
      return html`
        <div class="page-head">
          <div><h1>${from === to ? 'Kunlik hisobot' : 'Davr hisoboti'}</h1><p class="mute">${UI.rangeTitle(from, to)}</p></div>
          <div class="btn-row">
            <button type="button" class="btn" data-act="report-copy">${icon('copy')} Telegramga nusxa</button>
            <button type="button" class="btn only-local" data-act="report-print">${icon('print')} Chop etish</button>
          </div>
        </div>
        <div class="toolbar">${UI.rangeBar(view)}</div>
        ${from === to ? closeStrip(from) : ''}
        ${sheet(Core.report(App.state, from, to))}`;
    },
  };

  Object.assign(App.actions, {
    'day-close': openClose,
    'report-copy': (el) => UI.copyText(Core.reportText(App.state, Core.report(App.state, ...chosen(el)))),
    'report-print': (el) => {
      const [from, to] = chosen(el);
      Print.sheet(`${from === to ? 'Kunlik hisobot' : 'Davr hisoboti'}, ${UI.rangeTitle(from, to)}`, sheet(Core.report(App.state, from, to)));
    },
  });
})();
