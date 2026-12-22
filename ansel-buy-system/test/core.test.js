'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/core.js');
const Goods = require('../src/goods.js');
const Stats = require('../src/stats.js');
const Fmt = require('../src/format.js');
const { shop, furnished, fails } = require('./shop.js');

// ---------- Sotuv ----------

test('naqd sotuv: ombor kamayadi, kassa oshadi, qaytim hisoblanadi', () => {
  const s = furnished();
  const { sale } = s.run('sell', { items: [{ productId: s.chair.id, qty: 2, price: 450000 }], pay: { cash: 1000000 } });
  assert.equal(sale.no, 1);
  assert.equal(sale.total, 900000);
  assert.equal(sale.change, 100000);
  assert.equal(sale.paid.cash, 900000);
  assert.equal(sale.debt, 0);
  assert.equal(Core.stockOf(s.state, s.chair.id), 8);
  assert.equal(s.state.kassa.cash, 900000);
});

test("aralash to'lov va qisman qarz", () => {
  const s = furnished();
  const { sale } = s.run('sell', {
    items: [{ productId: s.table.id, qty: 1, price: 1500000 }, { productId: s.chair.id, qty: 4, price: 425000 }],
    discount: 200000,
    pay: { cash: 500000, card: 700000, transfer: 300000 },
    customerId: s.aziz.id, dueDay: '2027-01-10',
  });
  assert.equal(sale.total, 3000000);
  assert.equal(sale.debt, 1500000);
  assert.deepEqual(s.state.kassa, { cash: 500000, card: 700000, transfer: 300000 });
  assert.equal(Core.debtOf(s.state, s.aziz.id), 1500000);
  const [row] = Core.openDebts(s.state);
  assert.equal(row.left, 1500000);
  assert.equal(row.dueDay, '2027-01-10');
  assert.deepEqual(row.goods.map((g) => [g.name, g.qty]), [['Stol', 1], ['Stul', 4]]);
});

test('sotuvdagi xatolar tushunarli xabar beradi va hech narsani o\'zgartirmaydi', () => {
  const s = furnished();
  const line = { productId: s.chair.id, qty: 1, price: 450000 };
  fails(() => s.run('sell', { items: [] }), /bo'sh/);
  fails(() => s.run('sell', { items: [{ ...line, qty: 11 }], pay: { cash: 9e6 } }), /10 dona bor/);
  fails(() => s.run('sell', { items: [{ ...line, qty: 6 }, { ...line, qty: 5 }], pay: { cash: 9e6 } }), /10 dona bor/);
  fails(() => s.run('sell', { items: [{ ...line, qty: 1.5 }], pay: { cash: 9e6 } }), /butun son/);
  fails(() => s.run('sell', { items: [line], pay: { cash: 100000 } }), /mijozni tanlang/);
  fails(() => s.run('sell', { items: [line], pay: { card: 500000 } }), /oshib ketdi/);
  fails(() => s.run('sell', { items: [line], discount: 500000, pay: {} }), /Chegirma/);
  fails(() => s.run('sell', { items: [{ ...line, price: null }], pay: {} }), /narxni kiriting/);
  fails(() => s.run('sell', { items: [line], pay: {}, customerId: s.aziz.id, dueDay: '2026-12-01' }), /o'tib ketgan/);
  assert.equal(s.state.sales.size, 0);
  assert.equal(Core.stockOf(s.state, s.chair.id), 10);
  assert.equal(Core.kassaTotal(s.state), 0);
});

test('kasr miqdor (metr) va yaxlitlash', () => {
  const s = furnished();
  const { sale } = s.run('sell', { items: [{ productId: s.cloth.id, qty: 2.35, price: 65000 }], pay: { cash: 152750 } });
  assert.equal(sale.total, 152750);
  assert.equal(Core.stockOf(s.state, s.cloth.id), 17.65);
  for (let i = 0; i < 3; i++) s.run('sell', { items: [{ productId: s.cloth.id, qty: 0.1, price: 65000 }], pay: { cash: 6500 } });
  assert.equal(Core.stockOf(s.state, s.cloth.id), 17.35);
});

// ---------- Qarz ----------

test("qarz to'lovi eng eski qarzdan yopiladi, aniq qarzga atalgani o'shanga", () => {
  const s = furnished();
  const buy = (qty) => s.run('sell', { items: [{ productId: s.chair.id, qty, price: 100000 }], customerId: s.aziz.id }).sale;
  const first = buy(1);
  s.nextDay();
  const second = buy(2);
  const left = () => [first, second].map((sale) => Core.saleDebtLeft(s.state, sale));

  s.run('payDebt', { customerId: s.aziz.id, amount: 60000, method: 'cash' });
  assert.deepEqual(left(), [40000, 200000]);

  const target = Core.customerDebts(s.state, s.aziz.id).find((r) => r.saleId === second.id).id;
  fails(() => s.run('payDebt', { customerId: s.aziz.id, amount: 200001, method: 'cash', targetId: target }), /200.000/);
  s.run('payDebt', { customerId: s.aziz.id, amount: 200000, method: 'card', targetId: target });
  assert.deepEqual(left(), [40000, 0]);

  fails(() => s.run('payDebt', { customerId: s.aziz.id, amount: 50000, method: 'cash' }), /ko'p qabul/);
  s.run('payDebt', { customerId: s.aziz.id, amount: 40000, method: 'forgive' });
  assert.deepEqual(left(), [0, 0]);
  assert.equal(Core.debtOf(s.state, s.aziz.id), 0);
  assert.deepEqual(s.state.kassa, { cash: 60000, card: 200000, transfer: 0 });
  assert.equal(Core.openDebts(s.state).length, 0);
});

test("daftardagi eski qarz: kassaga ta'sir qilmaydi, sanasi bo'yicha birinchi yopiladi", () => {
  const s = furnished();
  s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], customerId: s.aziz.id });
  s.run('addOldDebt', { customerId: s.aziz.id, amount: 700000, sinceDay: '2026-10-01', dueDay: '2026-11-01', note: 'Divan' });
  assert.equal(Core.kassaTotal(s.state), 0);
  assert.equal(Core.debtOf(s.state, s.aziz.id), 1150000);
  const [debtor] = Core.debtors(s.state, s.today());
  assert.equal(debtor.overdue, 700000);
  assert.equal(debtor.dueDay, '2026-11-01');
  s.run('payDebt', { customerId: s.aziz.id, amount: 700000, method: 'cash' });
  assert.deepEqual(Core.openDebts(s.state).map((r) => r.type), ['sale']);
});

test('yangi mijoz eski qarzi bilan birga qo\'shiladi; telefon takrorlanmaydi', () => {
  const s = furnished();
  const { customer } = s.run('saveCustomer', { name: 'Nodira', phone: '901112233', debt: 250000, dueDay: '2027-01-01', goods: 'Parda' });
  assert.equal(Core.debtOf(s.state, customer.id), 250000);
  assert.equal(Core.openDebts(s.state)[0].note, 'Parda');
  fails(() => s.run('saveCustomer', { name: 'Boshqa', phone: '+998 (90) 111-22-33' }), /Nodira/);
  fails(() => s.run('archiveCustomer', customer.id), /qarzi bor/);
});

// ---------- Qaytarish ----------

test("qaytgan tovar: avval qarzdan ayriladi, qolgani kassadan", () => {
  const s = furnished();
  const { sale } = s.run('sell', {
    items: [{ productId: s.chair.id, qty: 4, price: 450000 }], pay: { cash: 1400000 }, customerId: s.aziz.id,
  });
  assert.equal(sale.debt, 400000);
  s.run('returnSale', { saleId: sale.id, picks: [{ index: 0, qty: 2 }], method: 'cash' });
  assert.equal(Core.debtOf(s.state, s.aziz.id), 0);
  assert.equal(s.state.kassa.cash, 1400000 - 500000);
  assert.equal(Core.stockOf(s.state, s.chair.id), 8);
  assert.deepEqual(Core.returnedQty(s.state, sale), [2]);
  fails(() => s.run('returnSale', { saleId: sale.id, picks: [{ index: 0, qty: 3 }], method: 'cash' }), /2 dona/);
});

test("chegirmali chek bo'lib-bo'lib to'liq qaytsa, so'mma-so'm teng chiqadi", () => {
  const s = furnished();
  const { sale } = s.run('sell', {
    items: [{ productId: s.chair.id, qty: 3, price: 333333 }, { productId: s.cloth.id, qty: 1.7, price: 65001 }],
    discount: 77777, pay: { cash: 5000000 },
  });
  let back = 0;
  for (const picks of [[{ index: 0, qty: 1 }], [{ index: 1, qty: 0.7 }, { index: 0, qty: 1 }], [{ index: 0, qty: 1 }, { index: 1, qty: 1 }]]) {
    const { ret } = s.run('returnSale', { saleId: sale.id, picks, method: 'cash' });
    assert.equal(Core.sum(ret.items, (i) => i.sum), ret.total);
    back += ret.total;
  }
  assert.equal(back, sale.total);
  assert.equal(s.state.kassa.cash, 0);
  assert.equal(Core.stockOf(s.state, s.chair.id), 10);
  assert.equal(Core.stockOf(s.state, s.cloth.id), 20);
  const day = Core.report(s.state, sale.day);
  assert.deepEqual([day.net, day.profit, day.products.length], [0, 0, 0]);
});

test("qaytarishda kassada pul yetmasa ruxsat berilmaydi", () => {
  const s = furnished();
  const { sale } = s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], pay: { card: 450000 } });
  fails(() => s.run('returnSale', { saleId: sale.id, picks: [{ index: 0, qty: 1 }], method: 'cash' }), /pul yetmaydi/);
  s.run('returnSale', { saleId: sale.id, picks: [{ index: 0, qty: 1 }], method: 'card' });
  assert.equal(s.state.kassa.card, 0);
});

// ---------- Ombor ----------

test("bitta tovarni sanash va noto'g'ri yozilgan boshlang'ich qoldiqni bekor qilish", () => {
  const s = furnished();
  s.run('stockCount', { productId: s.chair.id, qty: 7 });
  assert.equal(Core.stockOf(s.state, s.chair.id), 7);
  fails(() => s.run('stockCount', { productId: s.chair.id, qty: 7 }), /farq yo'q/);
  assert.equal(Core.report(s.state, s.today()).losses, 3 * 300000);

  const opening = s.state.stockMoves.find((m) => m.productId === s.chair.id && m.type === 'opening');
  fails(() => s.run('cancelStockMove', opening.id), /sotilgan/); // 10 ta kelgan, 7 ta qolgan
  s.run('cancelStockMove', s.state.stockMoves.find((m) => m.type === 'count').id);
  s.run('cancelStockMove', opening.id);
  assert.equal(Core.stockOf(s.state, s.chair.id), 0);
  fails(() => s.run('cancelStockMove', opening.id), /allaqachon/);
});

test('tovar nomi va shtrix-kodi takrorlanmaydi; qoldig\'i bor tovar nofaol bo\'lmaydi', () => {
  const s = furnished();
  fails(() => s.run('saveProduct', { name: ' stul ', cost: 1, price: 2 }), /nomli tovar bor/);
  s.run('saveProduct', { ...s.chair, barcode: '478 001' });
  fails(() => s.run('saveProduct', { name: 'Yangi', cost: 1, price: 2, barcode: '478001' }), /shtrix-kod/);
  fails(() => s.run('archiveProduct', s.chair.id), /10 dona Stul bor/);
  fails(() => s.run('saveProduct', { name: 'Narxsiz', cost: 1, price: null }), /Sotuv narxini kiriting/);
});

test("qarz muddati keyinga suriladi, summasi o'zgarmaydi", () => {
  const s = furnished();
  const due = Fmt.addDays(s.today(), 7);
  s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], customerId: s.aziz.id, dueDay: due });
  const row = () => Core.openDebts(s.state)[0];
  for (let i = 0; i < 8; i++) s.nextDay();
  assert.equal(Core.debtors(s.state, s.today())[0].overdue, 450000);

  const later = Fmt.addDays(s.today(), 10);
  fails(() => s.run('moveDueDay', { customerId: s.aziz.id, targetId: row().id, dueDay: due }), /o'tib ketgan/);
  fails(() => s.run('moveDueDay', { customerId: s.aziz.id, targetId: 'yoq', dueDay: later }), /topilmadi/);
  s.run('moveDueDay', { customerId: s.aziz.id, targetId: row().id, dueDay: later });
  assert.equal(row().dueDay, later);
  assert.equal(row().left, 450000);
  assert.equal(Core.debtors(s.state, s.today())[0].overdue, 0);
  assert.equal(Core.ledger(s.state, s.aziz.id).length, 1);

  // Zaxiradan tiklangandan keyin ham oxirgi muddat turadi
  const { data } = Core.importData(JSON.stringify(Core.exportData(s.state)));
  assert.equal(Core.openDebts(Core.createState(data))[0].dueDay, later);

  s.run('moveDueDay', { customerId: s.aziz.id, targetId: row().id, dueDay: '' });
  assert.equal(row().dueDay, null);
});

// ---------- Kassa ----------

test("kassa: kirim, chiqim, o'tkazma va bekor qilish", () => {
  const s = shop();
  fails(() => s.run('addCash', { category: 'rent', method: 'cash', amount: 1 }), /pul yetmaydi/);
  fails(() => s.run('addCash', { category: 'sale', method: 'cash', amount: 1 }), /Nima uchunligini/);
  s.run('addCash', { category: 'opening', method: 'cash', amount: 2000000 });
  s.run('addCash', { category: 'rent', method: 'cash', amount: 500000, note: 'Dekabr' });
  s.run('moveCash', { from: 'cash', to: 'card', amount: 300000 });
  assert.deepEqual(s.state.kassa, { cash: 1200000, card: 300000, transfer: 0 });

  const rent = s.state.cashMoves.find((m) => m.category === 'rent');
  s.run('cancelCash', rent.id);
  const pair = s.state.cashMoves.find((m) => m.category === 'moveIn');
  s.run('cancelCash', pair.id);
  assert.deepEqual(s.state.kassa, { cash: 2000000, card: 0, transfer: 0 });
  const day = Core.report(s.state, s.today());
  assert.equal(day.expenseTotal, 0);
  assert.deepEqual(day.kassa.rows.map((r) => [r.key, r.total]), [['sale', 0], ['debt', 0], ['income', 2000000], ['expense', 0]]);
});

test("qarz to'lovini kassadan bekor qilsa, qarz qaytib tiklanadi", () => {
  const s = furnished();
  s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], customerId: s.aziz.id });
  s.run('payDebt', { customerId: s.aziz.id, amount: 450000, method: 'cash' });
  s.run('cancelCash', s.state.cashMoves.find((m) => m.category === 'debt').id);
  assert.equal(Core.debtOf(s.state, s.aziz.id), 450000);
  assert.equal(s.state.kassa.cash, 0);
  assert.equal(Core.openDebts(s.state)[0].left, 450000);
  assert.equal(Core.report(s.state, s.today()).debtPaid, 0);
});

test("kunni yopish: kam chiqqan pul yoziladi, ertasi kun haqiqiy puldan boshlanadi", () => {
  const s = furnished();
  s.run('addCash', { category: 'opening', method: 'cash', amount: 1000000 });
  s.run('sell', { items: [{ productId: s.chair.id, qty: 2, price: 450000 }], pay: { cash: 900000 } });
  const day = s.today();
  const { closing } = s.run('closeDay', { counted: 1880000, taken: 1500000 });
  assert.deepEqual([closing.expected, closing.diff], [1900000, -20000]);
  assert.equal(s.state.kassa.cash, 380000);
  assert.equal(Core.changedAfterClosing(s.state, Core.lastClosing(s.state, day)), false);
  s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], pay: { card: 450000 } });
  assert.equal(Core.changedAfterClosing(s.state, Core.lastClosing(s.state, day)), true);
  s.nextDay();
  s.run('addCash', { category: 'otherIn', method: 'cash', amount: 1 });
  assert.equal(Core.report(s.state, s.today()).kassa.opening.cash, 380000);
  fails(() => s.run('closeDay', { counted: 100, taken: 200 }), /ko'p bo'lmaydi/);
});

// ---------- Hisobot ----------

test("kunlik hisobot: savdo, foyda, xarajat va kassa", () => {
  const s = furnished();
  s.run('addCash', { category: 'opening', method: 'cash', amount: 1000000 });
  s.nextDay();
  s.run('sell', { items: [{ productId: s.chair.id, qty: 2, price: 450000 }], pay: { cash: 900000 } });
  s.run('sell', { items: [{ productId: s.table.id, qty: 1, price: 1500000 }], discount: 100000, pay: { card: 400000 }, customerId: s.aziz.id });
  s.run('payDebt', { customerId: s.aziz.id, amount: 300000, method: 'cash' });
  s.run('addCash', { category: 'salary', method: 'cash', amount: 200000 });
  const r = Core.report(s.state, s.today());
  assert.equal(r.count, 2);
  assert.equal(r.total, 2300000);
  assert.deepEqual(r.paid, { cash: 900000, card: 400000, transfer: 0 });
  assert.equal(r.credit, 1000000);
  assert.equal(r.profit, 300000 + 400000);
  assert.equal(r.netProfit, 500000);
  assert.equal(r.debtPaid, 300000);
  assert.equal(r.debtEnd, 700000);
  assert.equal(r.kassa.opening.total, 1000000);
  assert.deepEqual([r.kassa.closing.cash, r.kassa.closing.card, r.kassa.closing.total], [2000000, 400000, 2400000]);
  assert.deepEqual(r.products.map((p) => [p.name, p.qty, p.sum]), [['Stol', 1, 1400000], ['Stul', 2, 900000]]);

  const text = Core.reportText(s.state, r);
  assert.match(text, /Sotuvlar soni: 2 ta/);
  assert.match(text, /Jami savdo: 2 300 000 so'm/);
  assert.match(text, /Kun oxirida jami: 2 400 000 so'm/);
});

// ---------- Zaxira ----------

test('zaxira: saqlab, qayta tiklasa hammasi bir xil', () => {
  const s = furnished();
  s.run('sell', { items: [{ productId: s.chair.id, qty: 2, price: 450000 }], pay: { cash: 100000 }, customerId: s.aziz.id });
  const json = JSON.stringify(Core.exportData(s.state));
  const back = Core.createState(Core.importData(json).data);
  assert.deepEqual(back.kassa, s.state.kassa);
  assert.deepEqual([...back.qty], [...s.state.qty]);
  assert.deepEqual([...back.debt], [...s.state.debt]);
  assert.deepEqual(back.lastNo, s.state.lastNo);
  assert.equal(JSON.stringify(Core.exportData(back).data), JSON.stringify(Core.exportData(s.state).data));
});

test('buzilgan yoki begona fayl qabul qilinmaydi', () => {
  const s = furnished();
  const good = Core.exportData(s.state);
  const broken = (edit) => { const copy = structuredClone(good); edit(copy); return () => Core.importData(JSON.stringify(copy)); };
  fails(() => Core.importData('salom'), /buzilgan/);
  fails(() => Core.importData('{"app":"boshqa"}'), /zaxirasi emas/);
  fails(broken((f) => { f.version = 99; }), /yangiroq/);
  fails(broken((f) => { f.data.stockMoves[0].qty = 'ko\'p'; }), /stockMoves/);
  fails(broken((f) => { f.data.stockMoves[0].productId = 'yoq'; }), /stockMoves/);
  fails(broken((f) => { f.data.products = {}; }), /products/);
  assert.doesNotThrow(() => Core.importData(JSON.stringify(good)));
});

// ---------- Sana ----------

test('sana va sonlarni yozish-o\'qish', () => {
  assert.equal(Fmt.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(Fmt.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(Fmt.daysBetween('2026-12-22', '2027-01-01'), 10);
  assert.equal(Fmt.isDay('2026-02-30'), false);
  assert.equal(Fmt.dateFull('2026-12-22'), '22-dekabr 2026, seshanba');
  assert.equal(Fmt.dayKey(new Date(2026, 11, 22, 0, 5).getTime()), '2026-12-22');
  assert.equal(Fmt.money(1250000).replaceAll(Fmt.NBSP, ' '), '1 250 000');
  assert.equal(Fmt.money(-500), '−500');
  assert.equal(Fmt.parseMoney('1 250 000 so\'m'), 1250000);
  assert.equal(Fmt.parseMoney(''), null);
  assert.equal(Fmt.parseQty('2,5'), 2.5);
  assert.equal(Fmt.parseQty('abc'), null);
  assert.equal(Fmt.parseQty('.'), null);
  assert.equal(Fmt.key("Oʻrta  STOL"), Fmt.key("o'rta stol"));
});

// ---------- Tasodifiy amallar ----------

test("3000 ta tasodifiy amaldan keyin ham kassa, qarz va ombor bir-biriga mos", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
  const pick = (list) => list[rnd(list.length)];
  const s = shop(new Date(2026, 9, 1, 9, 0).getTime());
  const { state } = s;
  s.run('addCash', { category: 'opening', method: 'cash', amount: 50000000 });
  for (let i = 0; i < 8; i++) {
    s.run('saveProduct', { name: `Tovar ${i}`, unit: i % 3 ? 'dona' : 'metr', cost: 10007 * (i + 1), price: 15013 * (i + 1), qty: 40 });
  }
  for (let i = 0; i < 6; i++) s.run('saveCustomer', { name: `Mijoz ${i}`, debt: i % 2 ? 100000 * i : null, goods: '' });
  const products = () => [...state.products.values()];
  const customers = () => [...state.customers.values()];
  const amount = (p) => (p.unit === 'metr' ? (rnd(40) + 1) / 8 : rnd(4) + 1);
  const someProducts = () => products().filter(() => rnd(3) === 0);

  const actions = [
    () => {
      const items = Array.from({ length: rnd(3) + 1 }, () => { const p = pick(products()); return { productId: p.id, qty: amount(p), price: p.price - rnd(900) }; });
      const total = Core.sum(items, (i) => Core.lineSum(i.qty, i.price));
      const card = rnd(3) ? 0 : rnd(Math.floor(total / 2));
      return ['sell', { items, discount: rnd(2) ? rnd(5000) : 0, customerId: pick(customers()).id, pay: { cash: rnd(total + 20000), card } }];
    },
    () => ['payDebt', { customerId: pick(customers()).id, amount: rnd(80000) + 1, method: pick(['cash', 'card', 'transfer', 'forgive']) }],
    () => {
      const open = pick(Core.openDebts(state));
      return ['payDebt', { customerId: open.customer.id, amount: rnd(open.left) + 1, method: 'cash', targetId: open.id }];
    },
    () => {
      const sale = pick([...state.sales.values()]);
      return ['returnSale', { saleId: sale.id, method: 'cash', picks: sale.items.map((item, index) => ({ index, qty: rnd(2) ? Math.min(item.qty, 1) : 0 })) }];
    },
    () => {
      const lines = someProducts().map((p) => ({ productId: p.id, qty: amount(p) * 3, cost: p.cost + rnd(2000), price: p.price + rnd(3) * 100 }));
      const total = Core.sum(lines, (l) => Core.lineSum(l.qty, l.cost));
      return ['receive', { lines, supplier: pick(['', 'Mebel sexi', 'Import savdo']), pay: { cash: rnd(3) ? 0 : rnd(total + 1), card: rnd(3) ? 0 : total } }];
    },
    () => ['writeOff', { lines: someProducts().map((p) => ({ productId: p.id, qty: 1 })), reason: pick(Goods.OUT_REASONS), supplier: 'Mebel sexi' }],
    () => {
      const lines = someProducts().map((p) => ({ productId: p.id, expected: Core.stockOf(state, p.id) + rnd(2), counted: rnd(40) }));
      return ['finishCount', { lines, rest: rnd(9) ? 'keep' : 'zero' }];
    },
    () => ['reprice', { lines: someProducts().map((p) => ({ productId: p.id, price: p.price + rnd(500) })) }],
    () => ['cancelDoc', pick([...state.docs.values()]).id],
    () => ['paySupplier', { supplierId: pick(Goods.activeSuppliers(state)).id, method: pick(Core.METHODS), amount: rnd(200000) + 1 }],
    () => ['cancelSupplierMove', pick(state.supplierMoves).id],
    () => { const p = pick(products()); return ['stockCount', { productId: p.id, qty: rnd(40) }]; },
    () => ['addCash', { category: pick(['rent', 'salary', 'otherIn', 'owner', 'otherOut']), method: pick(Core.METHODS), amount: rnd(300000) + 1 }],
    () => ['moveCash', { from: pick(Core.METHODS), to: pick(Core.METHODS), amount: rnd(200000) + 1 }],
    () => ['cancelCash', pick(state.cashMoves).id],
    () => ['cancelStockMove', pick(state.stockMoves).id],
    () => ['cancelDebtMove', pick(state.debtMoves).id],
    () => ['closeDay', { counted: Math.max(0, state.kassa.cash + rnd(3000) - 1500) }],
  ];

  let done = 0;
  for (let i = 0; i < 3000; i++) {
    if (i % 60 === 59) s.nextDay();
    let step;
    try { step = pick(actions)(); s.run(...step); done += 1; } catch (err) {
      if (!(err instanceof Core.UserError) && step) throw err; // faqat tushunarli xatoga ruxsat
      if (!step && !(err instanceof TypeError)) throw err; // bo'sh ro'yxatdan tanlash
    }
    for (const method of Core.METHODS) assert.ok(state.kassa[method] >= 0, `kassa manfiy: ${method}`);
    for (const p of state.products.values()) assert.ok(Core.stockOf(state, p.id) >= 0, 'ombor manfiy');
    for (const c of state.customers.values()) {
      const debt = Core.debtOf(state, c.id);
      assert.ok(debt >= 0, 'qarz manfiy');
      assert.equal(Core.sum(Core.customerDebts(state, c.id), (r) => r.left), debt, 'qarzlar yig\'indisi mos emas');
    }
  }
  assert.ok(done > 1500, `juda kam amal bajarildi: ${done}`);

  // Boshidan qayta hisoblansa ham o'sha natija
  const again = Core.createState(JSON.parse(JSON.stringify(Core.exportData(state).data)));
  assert.deepEqual(again.kassa, state.kassa);
  assert.deepEqual([...again.debt].sort(), [...state.debt].sort());
  assert.deepEqual([...again.supplierDebt].sort(), [...state.supplierDebt].sort());
  assert.doesNotThrow(() => Core.importData(JSON.stringify(Core.exportData(state))));

  // Kunlik hisobotlar zanjiri: kechagi oxiri = bugungi boshi, yig'indisi = davr hisoboti
  const to = s.today();
  const all = Core.report(state, '2026-10-01', to);
  assert.equal(all.kassa.opening.total, 0);
  assert.equal(all.kassa.closing.total, Core.kassaTotal(state));
  assert.equal(all.debtEnd, Core.totalDebt(state));
  assert.equal(Core.sum(all.products, (p) => p.sum), all.net);
  assert.equal(Core.sum(all.products, (p) => p.profit), all.profit);
  assert.equal(Core.sum(all.days, (d) => d.total), all.net);
  assert.equal(all.paid.cash + all.paid.card + all.paid.transfer + all.credit, all.total);
  assert.equal(all.supplierDebtEnd, Goods.totalSupplierDebt(state));

  // Tahlil hisobotlari ham shu raqamlarga so'mma-so'm teng
  const [first, last] = ['2026-10-01', to];
  const total = Stats.overview(state, first, last);
  assert.deepEqual([total.count, total.net, total.profit, total.discount], [all.count, all.net, all.profit, all.discount]);
  for (const rows of [Stats.productRows(state, first, last), Stats.sellerRows(state, first, last), Stats.series(state, first, last).rows.map((r) => r.now)]) {
    assert.equal(Core.sum(rows, (r) => r.net), all.net);
    assert.equal(Core.sum(rows, (r) => r.profit), all.profit);
  }
  const buyers = Stats.customerRows(state, first, last);
  assert.equal(buyers.fresh.net + buyers.regular.net + buyers.unknown.net, all.net);
  assert.deepEqual(Stats.stockFlow(state, first, last).map((r) => [r.product.id, r.end]).sort(), [...state.qty].filter(([, n]) => n).sort());
  for (const r of Stats.stockFlow(state, '2026-10-20', last)) {
    assert.equal(Core.round3(r.start + r.in + r.sold + r.back + r.out + r.count), r.end);
  }
  const flow = Stats.cashFlow(state, first, last);
  assert.equal(flow.inTotal - flow.outTotal, Core.kassaTotal(state));
  const months = Stats.months(state, 12, last);
  assert.equal(Core.sum(months, (m) => m.netProfit), all.netProfit);
  const shifts = Stats.shifts(state);
  assert.equal(shifts.length, state.closings.length + 1);
  assert.equal(Core.sum(shifts, (r) => r.net), all.net);
  for (const r of shifts) assert.equal(r.opening + r.in.cash - r.out.cash, r.closing ? r.closing.expected : state.kassa.cash);
  for (const id of state.suppliers.keys()) {
    const rows = Goods.supplierLedger(state, id);
    if (rows.length) assert.equal(rows.at(-1).balance, Goods.supplierDebtOf(state, id));
  }
  let previous = 0;
  let net = 0;
  for (let day = '2026-10-01'; day <= to; day = Fmt.addDays(day, 1)) {
    const one = Core.report(state, day);
    assert.equal(one.kassa.opening.total, previous);
    assert.equal(one.kassa.opening.total + Core.sum(one.kassa.rows, (r) => r.total), one.kassa.closing.total);
    previous = one.kassa.closing.total;
    net += one.netProfit;
  }
  assert.equal(net, all.netProfit);
  for (const c of state.customers.values()) {
    const rows = Core.ledger(state, c.id);
    if (rows.length) assert.equal(rows.at(-1).balance, Core.debtOf(state, c.id));
  }
});
