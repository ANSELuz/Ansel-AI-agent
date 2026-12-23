'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/core.js');
const Stats = require('../src/stats.js');
const { furnished } = require('./shop.js');

// Ikki kunlik savdo: Olim va Zafar, chegirma, qaytarish, yangi va eski mijoz
function trading() {
  const s = furnished();
  s.olim = s.run('saveSeller', { name: 'Olim', percent: 2 }).record;
  s.zafar = s.run('saveSeller', { name: 'Zafar' }).record;
  s.nodira = s.run('saveCustomer', { name: 'Nodira' }).customer;
  const sell = (items, extra) => {
    const lines = items.map(([p, qty]) => ({ productId: p.id, qty, price: p.price }));
    const total = Core.sum(lines, (l) => Core.lineSum(l.qty, l.price)) - (extra.discount || 0);
    return s.run('sell', { items: lines, pay: { cash: total }, ...extra }).sale;
  };
  s.run('saveMeta', 'flags', { seller: s.olim.id });
  s.setHour(10);
  sell([[s.chair, 2]], { customerId: s.aziz.id }); // 900 000
  s.nextDay();
  s.setHour(11);
  s.second = sell([[s.table, 1], [s.cloth, 2.5]], { customerId: s.aziz.id, discount: 62500 }); // 1 600 000
  s.run('saveMeta', 'flags', { seller: s.zafar.id });
  s.setHour(15);
  sell([[s.chair, 1]], { customerId: s.nodira.id }); // 450 000
  sell([[s.chair, 1]], {}); // 450 000
  s.setHour(16);
  s.run('returnSale', { saleId: s.second.id, picks: [{ index: 1, qty: 1 }], method: 'cash' }); // Zafar qaytarib oldi, savdo Olimniki
  return s;
}

test('davr ko\'rsatkichlari: o\'rtacha chek, chekdagi tovar, chegirma', () => {
  const s = trading();
  const day = Stats.overview(s.state, '2026-12-23', '2026-12-23');
  assert.deepEqual([day.count, day.total, day.discount, day.units, day.backUnits], [3, 2500000, 62500, 4, 1]);
  assert.equal(day.average, Math.round(2500000 / 3));
  assert.equal(day.perSale, 4 / 3);
  assert.equal(day.net, day.total - day.returned);
  assert.equal(day.profit, Core.report(s.state, '2026-12-23').profit);
});

test('oldingi davr: oy boshidan bugungacha — o\'tgan oyning shu kunlari', () => {
  const prev = (from, to) => Object.values(Stats.previousRange(from, to));
  assert.deepEqual(prev('2026-12-22', '2026-12-22'), ['2026-12-21', '2026-12-21']);
  assert.deepEqual(prev('2026-12-01', '2026-12-22'), ['2026-11-01', '2026-11-22']);
  assert.deepEqual(prev('2026-11-01', '2026-11-30'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(prev('2027-03-01', '2027-03-30'), ['2027-02-01', '2027-02-28']);
  assert.deepEqual(prev('2026-12-16', '2026-12-22'), ['2026-12-09', '2026-12-15']);
  assert.deepEqual(prev('2026-12-01', '2026-12-01'), ['2026-11-30', '2026-11-30']);
});

test('grafik ustunlari: kun — soatlar, oy — kunlar, uzun davr — oylar', () => {
  const s = trading();
  const hours = Stats.series(s.state, '2026-12-23', '2026-12-23');
  assert.deepEqual([hours.unit, hours.rows[0].hour, hours.rows.length], ['hour', 9, 11]);
  assert.deepEqual(hours.rows.filter((r) => r.now.count).map((r) => [r.hour, r.now.net]), [[11, 1600000], [15, 900000]]);
  assert.equal(hours.rows.find((r) => r.hour === 10).before.net, 900000);
  const days = Stats.series(s.state, '2026-12-22', '2026-12-28');
  assert.deepEqual([days.unit, days.rows.length, days.rows[0].now.count, days.rows[1].now.count], ['day', 7, 1, 3]);
  const months = Stats.series(s.state, '2026-10-01', '2026-12-31');
  assert.deepEqual(months.rows.map((r) => [r.month, r.now.count]), [['2026-10', 0], ['2026-11', 0], ['2026-12', 4]]);
});

test('tovarlar hisoboti: sotilgani, foydasi, qoldiq necha kunga yetishi', () => {
  const s = trading();
  const rows = Stats.productRows(s.state, '2026-12-22', '2026-12-23', '2026-12-23');
  assert.deepEqual(rows.map((r) => [r.product.name, r.qty, r.left]), [['Stul', 4, 6], ['Stol', 1, 2], ['Mato', 1.5, 18.5]]);
  assert.equal(rows[0].net, 1800000);
  assert.equal(rows[0].profit, 600000);
  assert.equal(rows[0].enough, 3); // kuniga 2 tadan, 6 ta qolgan
  assert.equal(Math.round(Core.sum(rows, (r) => r.share)), 100);
  assert.deepEqual(Stats.categoryRows(rows).map((r) => r.category), ['Stullar', 'Stollar', 'Turi yozilmagan']);
});

test('sotilmay turgan tovarlar: oxirgi savdo yoki kelgan kundan hisoblanadi', () => {
  const s = trading();
  s.nextDay(40);
  s.run('writeOff', { lines: [{ productId: s.cloth.id, qty: 18.5 }], reason: 'Boshqa' });
  s.run('receive', { lines: [{ productId: s.cloth.id, qty: 10, cost: 40000 }] }); // tugagan edi, bugun yangisi keldi
  assert.deepEqual(Stats.slowStock(s.state, 30, s.today()).map((r) => [r.product.name, r.idle, r.value]), [['Stol', 40, 2000000], ['Stul', 40, 1800000]]);
  assert.equal(Stats.slowStock(s.state, 41, s.today()).length, 0);
});

test('tovar harakati: boshidagi qoldiq, kirim, chiqim va oxiridagi qoldiq', () => {
  const s = trading();
  s.nextDay();
  s.run('receive', { lines: [{ productId: s.chair.id, qty: 5, cost: 300000 }] });
  s.run('writeOff', { lines: [{ productId: s.chair.id, qty: 1 }], reason: 'Boshqa' });
  s.run('stockCount', { productId: s.chair.id, qty: 11 });
  const chair = Stats.stockFlow(s.state, '2026-12-23', '2026-12-24').find((r) => r.product.id === s.chair.id);
  delete chair.product;
  assert.deepEqual(chair, { start: 8, in: 5, sold: -2, back: 0, out: -1, count: 1, end: 11 });
});

test('sotuvchilar: qaytgan tovar sotgan odamdan ayriladi, foiz sof savdodan', () => {
  const s = trading();
  const rows = Stats.sellerRows(s.state, '2026-12-22', '2026-12-23');
  assert.deepEqual(rows.map((r) => r.seller.name), ['Olim', 'Zafar']);
  const [olim, zafar] = rows;
  assert.equal(zafar.net, 900000);
  assert.equal(olim.net, 2500000 - olim.returned);
  assert.equal(olim.returns, 1);
  assert.equal(olim.bonus, Math.round(olim.net * 0.02));
  assert.equal(zafar.bonus, 0);
});

test('mijozlar: yangi, qaytib kelgan va nomi yozilmagan xaridorlar', () => {
  const s = trading();
  const { rows, fresh, regular, unknown } = Stats.customerRows(s.state, '2026-12-23', '2026-12-23');
  assert.deepEqual(rows.map((r) => [r.customer.name, r.isNew]), [['Aziz', false], ['Nodira', true]]);
  assert.deepEqual([fresh.people, regular.people, unknown.count], [1, 1, 1]);
  const card = Stats.customerCard(s.state, s.aziz.id);
  assert.deepEqual([card.count, card.visits, card.biggest, card.last], [2, 2, 1600000, '2026-12-23']);
  assert.equal(card.goods[0].name, 'Stol');
  assert.equal(card.net, 2500000 - card.returned);
});

test('pul: oylar, pul oqimi va do\'kon mulki', () => {
  const s = trading();
  s.run('addCash', { category: 'rent', method: 'cash', amount: 500000 });
  s.run('moveCash', { from: 'cash', to: 'card', amount: 100000 });
  s.run('saveSupplier', { name: 'Zavod', debt: 700000 });
  const flow = Stats.cashFlow(s.state, '2026-12-01', '2026-12-31');
  assert.deepEqual(flow.in.map((r) => r.label), ['Savdo']);
  assert.deepEqual(flow.out.map((r) => r.label), ['Ijara', 'Qaytgan tovar puli']);
  const months = Stats.months(s.state, 6, '2026-12-23');
  assert.equal(months.length, 1); // savdo boshlanmagan oylar chiqmaydi
  assert.equal(months[0].expenses, 500000);
  const worth = Stats.worth(s.state);
  assert.equal(worth.total, Core.kassaTotal(s.state) + Core.stockSummary(s.state).cost - 700000);
});

test('smenalar: har safar kassa yopilgunga qadar bo\'lgan harakatlar', () => {
  const s = trading();
  const expected = s.state.kassa.cash;
  s.run('closeDay', { counted: expected - 5000, taken: 1000000 });
  s.run('addCash', { category: 'otherIn', method: 'cash', amount: 20000 });
  const [closed, open] = Stats.shifts(s.state);
  assert.deepEqual([closed.opening, closed.count, closed.closing.diff], [0, 4, -5000]);
  assert.equal(closed.in.cash - closed.out.cash, expected);
  assert.deepEqual([open.closing, open.opening, open.in.cash], [null, expected - 5000 - 1000000, 20000]);
  assert.equal(open.opening + open.in.cash - open.out.cash, s.state.kassa.cash);
});
