// Ansel BUY SYSTEM — namuna ma'lumotlar. Dasturni haqiqiy ma'lumot kiritmasdan ko'rib chiqish uchun.
// Tovar, mijoz va summalar o'ylab topilgan. Hammasi haqiqiy amallar orqali yasaladi, shuning
// uchun kassa, qarz va ombor bir-biriga mos chiqadi.

const Demo = ((Core, Fmt) => {
  'use strict';

  // nomi, turi, o'lchov, kelish narxi, sotuv narxi, qoldiq, kam qoldiq chegarasi
  const PRODUCTS = [
    ['Stul Milano', 'Stullar', 'dona', 290000, 420000, 64, 10],
    ['Stul Venge, yumshoq', 'Stullar', 'dona', 360000, 520000, 40, 8],
    ['Taburetka', 'Stullar', 'dona', 90000, 140000, 38, 10],
    ['Oshxona stoli 120×80', 'Stollar', 'dona', 980000, 1450000, 14, 3],
    ['Kompyuter stoli', 'Stollar', 'dona', 720000, 1050000, 10, 3],
    ['Jurnal stoli', 'Stollar', 'dona', 410000, 620000, 11, 3],
    ['Burchak divan Comfort', 'Divan va kreslo', 'dona', 4300000, 5900000, 7, 2],
    ['Kreslo Relax', 'Divan va kreslo', 'dona', 1350000, 1950000, 8, 2],
    ['Karavot 160×200', 'Yotoqxona', 'dona', 2700000, 3800000, 8, 2],
    ['Matras ortopedik 160×200', 'Yotoqxona', 'dona', 1600000, 2300000, 9, 3],
    ['Shkaf, 3 eshikli', 'Yotoqxona', 'dona', 3100000, 4300000, 5, 2],
    ['Tumba', 'Yotoqxona', 'dona', 380000, 560000, 16, 4],
    ['TV tumba', 'Mehmonxona', 'dona', 850000, 1250000, 8, 2],
    ['Osma javon', 'Mehmonxona', 'dona', 180000, 280000, 22, 5],
    ['Oyna 60×120', 'Mehmonxona', 'dona', 260000, 390000, 7, 4],
    ['Mebel mato', 'Mato', 'metr', 65000, 98000, 85, 20],
  ];
  const CUSTOMERS = [
    ['Aziz Karimov', '+998 90 555 01 14', 'Chilonzor, 9-kvartal'],
    ['Dilnoza Rahimova', '+998 93 555 27 08', 'Yunusobod, 4-mavze'],
    ["Jasur To'xtayev", '+998 97 555 60 31', 'Sergeli'],
    ['Malika Yusupova', '+998 99 555 18 45', "Mirzo Ulug'bek"],
    ['Sardor Aliyev', '+998 91 555 73 20', 'Olmazor'],
    ['Nodira Ismoilova', '+998 94 555 39 62', 'Yakkasaroy'],
    ['Bekzod Qodirov', '+998 88 555 84 17', 'Bektemir'],
  ];
  const DAYS = 21;

  function build(now = Date.now()) {
    const state = Core.createState();
    let seed = 41;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
    const pick = (list) => list[rnd(list.length)];

    const today = Fmt.dayKey(now);
    const startOf = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
    // Bugungi yozuvlar do'kon ochilgandan (9:00) hozirgacha bo'lgan vaqtga sig'dirilsin
    const HOUR = 3600000;
    const open = startOf(today) + (now - startOf(today) > 9.5 * HOUR ? 9 * HOUR : 0);
    const at = (day, hour) => (day === today
      ? open + Math.floor(((now - open) * (hour - 9)) / 12)
      : startOf(day) + Math.floor(hour * HOUR));
    const run = (ts, op, input) => {
      const result = Core[op](state, input, Core.context(ts));
      Core.apply(state, result.changes);
      return result;
    };

    const first = Fmt.addDays(today, -DAYS);
    const products = PRODUCTS.map(([name, category, unit, cost, price, qty, minQty]) => run(at(first, 8.5), 'saveProduct', { name, category, unit, cost, price, qty, minQty }).product);
    const customers = CUSTOMERS.map(([name, phone, address]) => run(at(first, 8.6), 'saveCustomer', { name, phone, address }).customer);
    run(at(first, 8.7), 'addCash', { category: 'opening', method: 'cash', amount: 4000000 });
    run(at(first, 8.8), 'addOldDebt', {
      customerId: customers[6].id, amount: 1800000, sinceDay: Fmt.addDays(first, -25), dueDay: Fmt.addDays(today, -4), goods: 'Karavot va 2 ta tumba',
    });

    const sale = (day, hour, lines, options = {}) => {
      const items = lines.map(([index, qty]) => ({ productId: products[index].id, qty, price: products[index].price }));
      const total = Core.sum(items, (item) => Core.lineSum(item.qty, item.price)) - (options.discount || 0);
      const { pay = 'cash', part = 0, customer, due } = options;
      const paid = pay === 'debt' ? { cash: part } : { [pay]: total };
      return run(at(day, hour), 'sell', {
        items, discount: options.discount, pay: paid, customerId: customer === undefined ? null : customers[customer].id, dueDay: due,
      }).sale;
    };

    // Kun voqealari avval ro'yxatga yig'iladi, keyin vaqt tartibida bajariladi
    let events = [];
    const on = (hour, action) => events.push([hour, action]);
    const runDay = () => {
      for (const [hour, action] of events.sort((a, b) => a[0] - b[0])) action(hour);
      events = [];
    };

    for (let back = DAYS; back >= 1; back--) {
      const day = Fmt.addDays(today, -back);
      const sunday = new Date(startOf(day)).getDay() === 0;
      const count = sunday ? 4 + rnd(2) : 1 + rnd(4);
      for (let i = 0; i < count; i++) {
        const index = pick([0, 0, 1, 2, 3, 4, 5, 7, 11, 12, 13, 15]);
        const qty = index <= 2 ? 1 + rnd(4) : index === 15 ? 2 + rnd(8) / 2 : 1;
        const pay = pick(['cash', 'cash', 'card', 'transfer']);
        on(10 + (i * 8) / count + rnd(50) / 60, (hour) => {
          if (Core.stockOf(state, products[index].id) - qty > products[index].minQty) sale(day, hour, [[index, qty]], { pay });
        });
      }
      const food = 40000 + rnd(4) * 5000;
      const delivery = 100000 + rnd(3) * 25000;
      on(13, (hour) => run(at(day, hour), 'addCash', { category: 'food', method: 'cash', amount: food }));
      if (back % 5 === 0) on(16.5, (hour) => run(at(day, hour), 'addCash', { category: 'delivery', method: 'cash', amount: delivery, note: 'Yetkazib berish' }));

      // Belgilangan voqealar
      if (back === 19) on(11.2, (hour) => sale(day, hour, [[8, 1], [9, 1]], { pay: 'card' }));
      if (back === 17) on(15.4, (hour) => sale(day, hour, [[6, 1]], { pay: 'debt', part: 2000000, customer: 0, due: Fmt.addDays(today, -2) }));
      if (back === 14) on(12, (hour) => run(at(day, hour), 'addCash', { category: 'rent', method: 'cash', amount: 1500000, note: "Do'kon ijarasi" }));
      if (back === 13) on(14.1, (hour) => sale(day, hour, [[3, 1], [1, 6]], { pay: 'debt', part: 1500000, customer: 1, due: Fmt.addDays(today, 3) }));
      if (back === 11) on(10.4, (hour) => run(at(day, hour), 'stockIn', { productId: products[0].id, qty: 20, cost: 300000, supplier: 'Mebel sexi' }));
      if (back === 10) on(17, (hour) => run(at(day, hour), 'payDebt', { customerId: customers[0].id, amount: 1500000, method: 'cash' }));
      if (back === 9) on(12.8, (hour) => sale(day, hour, [[10, 1]], { pay: 'transfer', customer: 3 }));
      if (back === 7) {
        let chairs = null;
        on(11.5, (hour) => { chairs = sale(day, hour, [[1, 4]], { pay: 'cash', customer: 4 }); });
        on(18.9, (hour) => run(at(day, hour), 'returnSale', { saleId: chairs.id, picks: [{ index: 0, qty: 1 }], method: 'cash', note: "Oyog'i qiyshiq" }));
      }
      if (back === 6) on(16.2, (hour) => sale(day, hour, [[7, 1], [5, 1]], { pay: 'debt', part: 500000, customer: 2, due: Fmt.addDays(today, 14) }));
      if (back === 4) on(15, (hour) => run(at(day, hour), 'payDebt', { customerId: customers[1].id, amount: 1000000, method: 'card' }));
      if (back === 3) on(11, (hour) => run(at(day, hour), 'stockOut', { productId: products[14].id, qty: 1, reason: 'Yaroqsiz, singan' }));
      if (back === 2) on(13.5, (hour) => sale(day, hour, [[12, 1], [13, 2]], { pay: 'debt', customer: 5, due: today }));

      on(20.1, (hour) => {
        const counted = state.kassa.cash - (back === 8 ? 20000 : 0);
        const left = 3000000;
        run(at(day, hour), 'closeDay', { counted, taken: counted > left + 2000000 ? Math.floor((counted - left) / 100000) * 100000 : 0 });
      });
      runDay();
    }

    // Bugun
    on(9.8, (hour) => sale(today, hour, [[0, 4]], { pay: 'cash' }));
    on(11, (hour) => run(at(today, hour), 'addCash', { category: 'food', method: 'cash', amount: 45000 }));
    on(12.4, (hour) => sale(today, hour, [[4, 1], [2, 2]], { pay: 'card', discount: 30000 }));
    on(14.6, (hour) => run(at(today, hour), 'payDebt', { customerId: customers[2].id, amount: 700000, method: 'cash' }));
    on(16, (hour) => sale(today, hour, [[14, 1], [11, 2]], { pay: 'transfer', customer: 3 }));
    on(17.2, (hour) => run(at(today, hour), 'addCash', { category: 'delivery', method: 'cash', amount: 120000, note: 'Yetkazib berish' }));
    on(18.5, (hour) => sale(today, hour, [[9, 1]], { pay: 'debt', part: 1000000, customer: 4, due: Fmt.addDays(today, 30) }));
    on(20, (hour) => sale(today, hour, [[1, 2]], { pay: 'cash' }));
    runDay();

    const data = Core.exportData(state).data;
    data.meta = [{ id: 'flags', value: { started: true, demo: true } }];
    return data;
  }

  return { build };
})(
  typeof Core === 'object' ? Core : require('./core.js'),
  typeof Fmt === 'object' ? Fmt : require('./format.js'),
);

if (typeof module === 'object') module.exports = Demo;
