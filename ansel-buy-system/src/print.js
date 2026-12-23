// Ansel Buy System — qog'ozga chiqarish: sotuv cheki (58/80 mm), narx yorlig'i va A4 varaq (hisobot, hujjat).

const Print = (() => {
  'use strict';

  const { html, raw } = UI;
  const { money, som } = Fmt;
  const box = document.getElementById('print');
  const labelPage = document.head.appendChild(document.createElement('style'));

  // title — chop etish ro'yxatida va PDF fayl nomida ko'rinadi, paper — qog'oz o'lchami mm da (A4 bo'lmasa)
  async function run(kind, content, { title, paper, style = '' }) {
    if (App.preview) { UI.toast('Chop etish kompyuterdagi faylda ishlaydi', true); return; }
    box.className = kind;
    box.style.cssText = style;
    box.innerHTML = content;
    await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    Phone.print(title, paper);
  }

  const logo = () => document.querySelector('.brand img').src;

  // ---------- Chek ----------

  // Chekdagi kod: skaner bilan o'qilsa, dastur shu sotuvni ochadi. Harf — tovar kodi bilan adashmasligi uchun.
  const saleCode = (sale) => `S${sale.no}`;

  function receiptView(state, sale, shop = Core.settingsOf(state)) {
    const customer = sale.customerId ? state.customers.get(sale.customerId) : null;
    const returned = Core.sum(state.returnsBySale.get(sale.id) || [], (r) => r.total);
    const seller = App.sellerName(sale.by);
    const row = (label, value, strong) => html`<div class="${strong ? 'r-strong' : ''}"><span>${label}</span><span>${value}</span></div>`;
    return html`
      <header>${shop.receiptLogo ? html`<img src="${logo()}" alt="">` : ''}<h1>${shop.shopName}</h1>
        ${shop.address ? html`<p>${shop.address}</p>` : ''}${shop.phone ? html`<p>${shop.phone}</p>` : ''}</header>
      <section>${row(`Chek №${sale.no}`, `${Fmt.dateShort(sale.day)} ${Fmt.time(sale.ts)}`)}${seller ? row('Sotuvchi', seller) : ''}${customer ? row('Mijoz', customer.name) : ''}</section>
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
      ${sale.debt ? html`<section class="r-sign"><p>Xaridor imzosi</p></section>` : ''}
      ${shop.receiptNote || shop.receiptCode ? html`<footer>${shop.receiptNote ? html`<p>${shop.receiptNote}</p>` : ''}${shop.receiptCode ? raw(Code.svg(saleCode(sale))) : ''}</footer>` : ''}`;
  }

  // ---------- Narx yorlig'i ----------

  // Yorliq printeri uchun rulon o'lchamlari va oddiy A4 qog'ozga (kesib olinadigan) variantlar, mm.
  // small, name, price — harf balandligi, bars — shtrix-kod balandligi, pad — chetdagi bo'sh joy
  const SIZES = {
    '58x40': { label: 'Rulon 58 × 40 mm', w: 58, h: 40, small: 2.6, name: 3.9, price: 6.4, bars: 9, pad: 1.6 },
    '58x30': { label: 'Rulon 58 × 30 mm', w: 58, h: 30, small: 2.3, name: 3.3, price: 5.2, bars: 6.5, pad: 1.4 },
    '43x25': { label: 'Rulon 43 × 25 mm', w: 43, h: 25, small: 2, name: 2.7, price: 4.4, bars: 5.4, pad: 1.4 },
    '30x20': { label: 'Rulon 30 × 20 mm', w: 30, h: 20, small: 1.7, name: 2.1, price: 3.5, bars: 4.2, pad: 1 },
    a4: { label: "Oddiy A4 qog'oz, varaqda 21 ta", w: 62, h: 38, small: 2.5, name: 3.8, price: 6.2, bars: 8.5, pad: 2, sheet: true },
    big: { label: "Oddiy A4 qog'oz, katta, varaqda 8 ta", w: 93, h: 66, small: 3.4, name: 6, price: 10.5, bars: 12, pad: 4, sheet: true },
  };
  const LABELS = Object.entries(SIZES).map(([key, { label }]) => [key, label]);

  // Yorliq printeri mm ga 8 nuqta bosadi. Chiziq eni butun nuqta bo'lmasa, skaner kodni o'qiy olmaydi.
  function barsWidth(svg, room) {
    const modules = Number(/viewBox="0 0 (\d+)/.exec(svg)[1]);
    const dots = Math.max(1, Math.floor((room * 8) / modules));
    return (modules * dots) / 8;
  }

  function labels(state, list, { size, shop, price, code }) {
    const s = SIZES[size] || SIZES['58x40'];
    const name = Core.settingsOf(state).shopName;
    const view = ({ product: p }) => {
      const bars = code && p.barcode ? Code.svg(p.barcode) : '';
      const details = size === 'big' ? [p.size, p.color, p.brand].filter(Boolean).join(' · ') : '';
      return html`
        <div class="label">
          ${shop ? html`<p class="l-shop">${name}</p>` : ''}<p class="l-name">${p.name}</p>${details ? html`<p class="l-shop">${details}</p>` : ''}
          ${price ? html`<p class="l-price">${som(p.price)}</p>` : ''}
          ${bars ? html`<div class="l-bars" style="width:${barsWidth(bars, s.w - 1)}mm">${raw(bars)}</div><p class="l-code">${p.barcode}</p>` : ''}
        </div>`;
    };
    const vars = ['w', 'h', 'small', 'name', 'price', 'bars', 'pad'].map((key) => `--${key}:${s[key]}mm`).join(';');
    if (!s.sheet) labelPage.textContent = `@page label { size: ${s.w}mm ${s.h}mm; margin: 0; }`;
    return run(`labels ${s.sheet ? 'sheets' : 'roll'}`, html`${list.map((row) => Array(row.qty).fill(view(row)))}`, { title: 'Narx yorliqlari', style: vars, paper: s.sheet ? undefined : [s.w, s.h] });
  }

  return {
    LABELS, saleCode, receiptView, labels,
    receipt: (state, sale) => {
      const width = Core.settingsOf(state).receiptWidth;
      return run(`receipt w${width}`, receiptView(state, sale), { title: `Chek ${sale.no}`, paper: [width, 200] });
    },
    sheet: (title, content) => run('a4', html`
      <header><img src="${logo()}" alt=""><div><h1>${Core.settingsOf(App.state).shopName}</h1><p>${title}</p></div></header>${content}
      <footer>Ansel Buy System · ${Fmt.dateShort(Fmt.dayKey())} ${Fmt.time(Date.now())}</footer>`, { title }),
  };
})();
