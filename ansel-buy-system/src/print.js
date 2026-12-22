// Ansel BUY SYSTEM — qog'ozga chiqarish: sotuv cheki (58/80 mm) va hisobot (A4).

const Print = (() => {
  'use strict';

  const { html } = UI;
  const { money, som } = Fmt;
  const box = document.getElementById('print');

  async function run(kind, content) {
    if (App.preview) { UI.toast('Chop etish kompyuterdagi faylda ishlaydi', true); return; }
    box.className = kind;
    box.innerHTML = content;
    await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    window.print();
  }

  const logo = () => document.querySelector('.brand img').src;

  function receiptView(state, sale) {
    const shop = Core.settingsOf(state);
    const customer = sale.customerId ? state.customers.get(sale.customerId) : null;
    const returned = Core.sum(state.returnsBySale.get(sale.id) || [], (r) => r.total);
    const row = (label, value, strong) => html`<div class="${strong ? 'r-strong' : ''}"><span>${label}</span><span>${value}</span></div>`;
    return html`
      <header><img src="${logo()}" alt=""><h1>${shop.shopName}</h1>
        ${shop.address ? html`<p>${shop.address}</p>` : ''}${shop.phone ? html`<p>${shop.phone}</p>` : ''}</header>
      <section>${row(`Chek №${sale.no}`, `${Fmt.dateShort(sale.day)} ${Fmt.time(sale.ts)}`)}${customer ? row('Mijoz', customer.name) : ''}</section>
      <section>${sale.items.map((item) => html`<p>${item.name}</p>${row(`${Fmt.qty(item.qty)} ${item.unit} × ${money(item.price)}`, money(item.sum))}`)}</section>
      <section>
        ${sale.discount ? html`${row('Summa', money(sale.subtotal))}${row('Chegirma', `−${money(sale.discount)}`)}` : ''}
        ${row('JAMI', som(sale.total), true)}
        ${sale.change ? html`${row('Naqd berildi', money(sale.given))}${row('Qaytim', money(sale.change))}` : sale.paid.cash ? row('Naqd', money(sale.paid.cash)) : ''}
        ${sale.paid.card ? row('Karta', money(sale.paid.card)) : ''}
        ${sale.paid.transfer ? row("O'tkazma", money(sale.paid.transfer)) : ''}
        ${sale.debt ? row('Qarzga', money(sale.debt), true) : ''}
        ${sale.dueDay ? row('Qaytarish sanasi', Fmt.dateShort(sale.dueDay)) : ''}
        ${returned ? row('Qaytgan tovar', `−${money(returned)}`) : ''}
      </section>
      ${shop.receiptNote ? html`<footer>${shop.receiptNote}</footer>` : ''}`;
  }

  return {
    receipt: (state, sale) => run(`receipt w${Core.settingsOf(state).receiptWidth}`, receiptView(state, sale)),
    sheet: (title, content) => run('a4', html`
      <header><img src="${logo()}" alt=""><div><h1>${Core.settingsOf(App.state).shopName}</h1><p>${title}</p></div></header>${content}
      <footer>Ansel BUY SYSTEM · ${Fmt.dateShort(Fmt.dayKey())} ${Fmt.time(Date.now())}</footer>`),
  };
})();
