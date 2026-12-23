// Ansel Buy System — namuna ma'lumotlar. Dasturni haqiqiy ma'lumot kiritmasdan ko'rib chiqish uchun.
// Tovar, mijoz, xodim va summalar o'ylab topilgan. Hammasi haqiqiy amallar orqali yasaladi, shuning
// uchun kassa, qarz va ombor bir-biriga mos chiqadi.

const Demo = ((Core, Goods, Fmt) => {
  'use strict';

  // Sodda chizma: [fon, chizgilar]. Chizgi: rang va yo'l.
  const DRAW = {
    chair: ['#eef3fb', '#8a5a33 M34 18h30v6H34zM34 28h30v6H34zM34 38h30v6H34z', '#6f4526 M32 14h5v78h-5zM61 14h5v78h-5zM38 62h24v4H38z', '#c08552 M28 50h42v8H28z'],
    softChair: ['#f6f0ea', '#4f6b8f M33 14h34a5 5 0 0 1 5 5v31H28V19a5 5 0 0 1 5-5z', '#3b526f M26 50h48v12H26z', '#7a5230 M30 62h5v28h-5zM65 62h5v28h-5z'],
    stool: ['#eef6ef', '#c08552 M27 32h46v9H27z', '#8a5a33 M31 41h6l-4 48h-6zM63 41h6l4 48h-6zM33 64h34v5H33z'],
    table: ['#f6f0ea', '#b67a45 M12 34h76v8H12z', '#8a5a33 M18 42h7v44h-7zM75 42h7v44h-7zM25 42h50v5H25z'],
    desk: ['#eef3fb', '#d9b48a M10 36h80v7H10z', '#a87545 M14 43h24v44H14z', '#8a5a33 M80 43h6v44h-6zM22 51h8v3h-8zM22 66h8v3h-8z', '#39465a M48 14h28v18H48zM59 32h6v4h-6z'],
    coffee: ['#eef6ef', '#c08552 M14 48h72a4 4 0 0 1 0 8H14a4 4 0 0 1 0-8z', '#8a5a33 M24 56h6l-5 24h-6zM70 56h6l5 24h-6z', '#a87545 M28 66h44v4H28z'],
    sofa: ['#f1eef8', '#6b5b95 M12 34h76v26H12z', '#8776b3 M18 50h34v16H18zM52 50h34v30H52z', '#574a7c M8 44h12v30H8zM52 66h34v18H52z', '#3a3152 M12 74h5v8h-5zM80 84h5v5h-5z'],
    armchair: ['#fbf1ea', '#c4693d M30 22h40a6 6 0 0 1 6 6v34H24V28a6 6 0 0 1 6-6z', '#d98457 M30 50h40v16H30z', '#a9552d M18 44h13v34H18zM69 44h13v34H69zM31 66h38v12H31z', '#5b3a24 M22 78h5v9h-5zM73 78h5v9h-5z'],
    bed: ['#eef3fb', '#8a5a33 M14 24h72v26H14z', '#ffffff M20 40h27v13H20zM53 40h27v13H53z', '#8fb0d9 M12 52h76v22H12z', '#6f4526 M12 74h76v6H12zM14 80h5v8h-5zM81 80h5v8h-5z'],
    mattress: ['#eef6ef', '#ffffff M10 40h80v26H10z', '#b9c8dc M10 40h80v4H10zM10 62h80v4H10z', '#d7e0ec M22 50h3v6h-3zM40 50h3v6h-3zM58 50h3v6h-3zM76 50h3v6h-3z'],
    wardrobe: ['#f6f0ea', '#c39a6b M20 10h60v76H20z', '#a87d50 M39 12h2v72h-2zM59 12h2v72h-2z', '#5b3a24 M35 46h2v9h-2zM55 46h2v9h-2zM63 46h2v9h-2zM24 86h6v5h-6zM70 86h6v5h-6z'],
    nightstand: ['#eef3fb', '#b67a45 M24 34h52v46H24z', '#8a5a33 M20 28h60v7H20zM28 41h44v2H28zM28 58h44v2H28zM28 80h5v9h-5zM67 80h5v9h-5z', '#f0dcc3 M46 48h8v3h-8zM46 65h8v3h-8z'],
    tv: ['#eef6ef', '#2c3645 M20 14h60v36H20zM46 50h8v5h-8z', '#b67a45 M10 58h80v22H10z', '#8a5a33 M10 55h80v4H10zM36 62h2v16h-2zM62 62h2v16h-2zM16 80h5v7h-5zM79 80h5v7h-5z'],
    shelf: ['#fbf1ea', '#b67a45 M14 58h72v7H14z', '#5b3a24 M22 65h4v12h-4zM74 65h4v12h-4z', '#4f6b8f M24 34h7v24h-7zM33 30h6v28h-6z', '#c4693d M41 38h8v20h-8z', '#4c8a63 M62 48h14v10H62zM67 34h4v14h-4z'],
    mirror: ['#f1eef8', '#8a5a33 M32 8h36a4 4 0 0 1 4 4v76a4 4 0 0 1-4 4H32a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z', '#cfe0f1 M34 14h32v72H34z', '#eef5fc M38 60l22-30v8L38 68z'],
    fabric: ['#fbf1ea', '#c98a9b M18 26h52v50H18z', '#b0707f M18 34h52v3H18zM18 46h52v3H18zM18 58h52v3H18z', '#e5bcc6 M70 26a8 25 0 0 1 0 50a8 25 0 0 1 0-50z', '#8a5a33 M70 44a3 7 0 0 1 0 14a3 7 0 0 1 0-14z'],
  };
  function picture(name) {
    const [ground, ...shapes] = DRAW[name];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="480" height="480"><path fill="${ground}" d="M0 0h100v100H0z"/>${shapes.map((shape) => `<path fill="${shape.slice(0, 7)}" d="${shape.slice(8)}"/>`).join('')}</svg>`;
    const data = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    return { data, thumb: data };
  }

  // nomi, turi, o'lchov, kelish narxi, sotuv narxi, qoldiq, kam qoldiq chegarasi, chizma, rangi, o'lchami
  const PRODUCTS = [
    ['Stul Milano', 'Stullar', 'dona', 290000, 420000, 64, 10, 'chair', "Yong'oq", ''],
    ['Stul Venge, yumshoq', 'Stullar', 'dona', 360000, 520000, 40, 8, 'softChair', "Ko'k mato", ''],
    ['Taburetka', 'Stullar', 'dona', 90000, 140000, 38, 10, 'stool', "Yong'oq", ''],
    ['Oshxona stoli 120×80', 'Stollar', 'dona', 980000, 1450000, 14, 3, 'table', 'Eman', '120×80 sm'],
    ['Kompyuter stoli', 'Stollar', 'dona', 720000, 1050000, 10, 3, 'desk', 'Sonoma', '110×60 sm'],
    ['Jurnal stoli', 'Stollar', 'dona', 410000, 620000, 11, 3, 'coffee', 'Eman', '90×50 sm'],
    ['Burchak divan Comfort', 'Divan va kreslo', 'dona', 4300000, 5900000, 7, 2, 'sofa', 'Binafsha', '280×170 sm'],
    ['Kreslo Relax', 'Divan va kreslo', 'dona', 1350000, 1950000, 8, 2, 'armchair', "To'q sariq", ''],
    ['Karavot 160×200', 'Yotoqxona', 'dona', 2700000, 3800000, 8, 2, 'bed', 'Venge', '160×200 sm'],
    ['Matras ortopedik 160×200', 'Yotoqxona', 'dona', 1600000, 2300000, 9, 3, 'mattress', 'Oq', '160×200 sm'],
    ['Shkaf, 3 eshikli', 'Yotoqxona', 'dona', 3100000, 4300000, 5, 2, 'wardrobe', 'Sonoma', '150×210 sm'],
    ['Tumba', 'Yotoqxona', 'dona', 380000, 560000, 16, 4, 'nightstand', 'Eman', '45×55 sm'],
    ['TV tumba', 'Mehmonxona', 'dona', 850000, 1250000, 8, 2, 'tv', 'Eman', '160×45 sm'],
    ['Osma javon', 'Mehmonxona', 'dona', 180000, 280000, 22, 5, 'shelf', 'Eman', '90 sm'],
    ['Oyna 60×120', 'Mehmonxona', 'dona', 260000, 390000, 7, 4, 'mirror', "Yong'oq", '60×120 sm'],
    ['Mebel mato', 'Mato', 'metr', 65000, 98000, 85, 20, 'fabric', 'Pushti', ''],
  ];
  const DELIVERY = PRODUCTS.length; // xizmatning tartib raqami
  // ismi, telefoni, manzili, tug'ilgan kuni necha kundan keyin, guruhi
  const CUSTOMERS = [
    ['Aziz Karimov', '+998 90 555 01 14', 'Chilonzor, 9-kvartal', 2, 0],
    ['Dilnoza Rahimova', '+998 93 555 27 08', 'Yunusobod, 4-mavze', 95, 0],
    ["Jasur To'xtayev", '+998 97 555 60 31', 'Sergeli', null, null],
    ['Malika Yusupova', '+998 99 555 18 45', "Mirzo Ulug'bek", 40, 1],
    ['Sardor Aliyev', '+998 91 555 73 20', 'Olmazor', null, null],
    ['Nodira Ismoilova', '+998 94 555 39 62', 'Yakkasaroy', 200, null],
    ['Bekzod Qodirov', '+998 88 555 84 17', 'Bektemir', null, null],
  ];
  const SELLERS = [['Otabek', '+998 90 555 11 22', 2], ['Kamola', '+998 93 555 44 07', 2]];
  const SUPPLIERS = [['Mebel sexi', '+998 90 555 70 01', 'Sergeli, sanoat hududi'], ['Yumshoq mebel sexi', '+998 97 555 32 90', "Qo'yliq"], ["To'qimachi mato", '+998 91 555 08 63', "Ippodrom bozori"]];
  const DAYS = 21;

  function build(now = Date.now()) {
    const state = Core.createState();
    const ops = { ...Core, ...Goods };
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
    let seller = null; // shu paytda kim ishlayapti
    const run = (ts, op, input) => {
      const result = ops[op](state, input, Core.context(ts, seller));
      Core.apply(state, result.changes);
      return result;
    };

    const first = Fmt.addDays(today, -DAYS);
    const sellers = SELLERS.map(([name, phone, percent]) => run(at(first, 8.1), 'saveSeller', { name, phone, percent }).record);
    seller = sellers[0].id;
    const suppliers = SUPPLIERS.map(([name, phone, address]) => run(at(first, 8.2), 'saveSupplier', { name, phone, address }).record);
    const groups = [['Doimiy mijoz', 3], ['Dizaynerlar', 5]].map(([name, discount]) => run(at(first, 8.3), 'saveGroup', { name, discount }).record);
    const products = PRODUCTS.map(([name, category, unit, cost, price, qty, minQty, drawing, color, size]) => run(at(first, 8.5), 'saveProduct', {
      name, category, unit, cost, price, qty, minQty, color, size, photos: [picture(drawing)], sku: Goods.nextSku(state, category), barcode: Goods.nextBarcode(state),
    }).product);
    products.push(run(at(first, 8.5), 'saveProduct', { kind: 'service', name: "Yetkazib berish va yig'ish", category: 'Xizmatlar', unit: 'dona', cost: 0, price: 150000 }).product);
    const customers = CUSTOMERS.map(([name, phone, address, birthday, group]) => run(at(first, 8.6), 'saveCustomer', {
      name, phone, address, birthday: birthday === null ? null : bornIn(Fmt.addDays(today, birthday)), groupIds: group === null ? [] : [groups[group].id],
    }).customer);
    run(at(first, 8.7), 'addCash', { category: 'opening', method: 'cash', amount: 4000000 });
    run(at(first, 8.8), 'addOldDebt', {
      customerId: customers[6].id, amount: 1800000, sinceDay: Fmt.addDays(first, -25), dueDay: Fmt.addDays(today, -4), goods: 'Karavot va 2 ta tumba',
    });
    run(at(first, 8.9), 'addSupplierDebt', { supplierId: suppliers[1].id, amount: 3500000, note: 'Dasturdan oldingi qarz' });

    const sale = (day, hour, lines, options = {}) => {
      const items = lines.map(([index, qty]) => ({ productId: products[index].id, qty, price: state.products.get(products[index].id).price }));
      const total = Core.sum(items, (item) => Core.lineSum(item.qty, item.price)) - (options.discount || 0);
      const { pay = 'cash', part = 0, customer, due } = options;
      const paid = pay === 'debt' ? { cash: part } : { [pay]: total };
      return run(at(day, hour), 'sell', {
        items, discount: options.discount, pay: paid, customerId: customer === undefined ? null : customers[customer].id, dueDay: due,
      }).sale;
    };
    const lines = (list, fields = () => ({})) => list.map(([index, qty]) => {
      const p = state.products.get(products[index].id);
      return { productId: p.id, qty, cost: p.cost, price: p.price, ...fields(p) };
    });

    // Kun voqealari avval ro'yxatga yig'iladi, keyin vaqt tartibida bajariladi
    let events = [];
    const on = (hour, action) => events.push([hour, action]);
    const runDay = () => {
      for (const [hour, action] of events.sort((a, b) => a[0] - b[0])) {
        seller = sellers[hour < 15 ? 0 : 1].id;
        action(hour);
      }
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
      if (back === 19) on(11.2, (hour) => sale(day, hour, [[8, 1], [9, 1], [DELIVERY, 1]], { pay: 'card' }));
      if (back === 17) on(15.4, (hour) => sale(day, hour, [[6, 1]], { pay: 'debt', part: 2000000, customer: 0, due: Fmt.addDays(today, -2) }));
      if (back === 16) on(10.2, (hour) => run(at(day, hour), 'receive', { supplierId: suppliers[2].id, lines: lines([[15, 40]]), pay: { cash: 1000000 } }));
      if (back === 14) on(12, (hour) => run(at(day, hour), 'addCash', { category: 'rent', method: 'cash', amount: 1500000, note: "Do'kon ijarasi" }));
      if (back === 13) on(14.1, (hour) => sale(day, hour, [[3, 1], [1, 6]], { pay: 'debt', part: 1500000, customer: 1, due: Fmt.addDays(today, 3) }));
      if (back === 12) {
        on(9.4, (hour) => run(at(day, hour), 'reprice', {
          note: "Mato narxi oshdi", lines: [6, 7].map((i) => { const p = state.products.get(products[i].id); return { productId: p.id, price: Goods.suggestPrice(p, 'percent', 5, 10000) }; }),
        }));
      }
      if (back === 11) on(10.4, (hour) => run(at(day, hour), 'receive', { supplierId: suppliers[0].id, lines: lines([[0, 20], [11, 6], [13, 10]], (p) => ({ cost: Math.round((p.cost * 1.03) / 5000) * 5000 })), pay: { cash: 2000000 } }));
      if (back === 10) on(17, (hour) => run(at(day, hour), 'payDebt', { customerId: customers[0].id, amount: 1500000, method: 'cash' }));
      if (back === 9) on(12.8, (hour) => sale(day, hour, [[10, 1]], { pay: 'transfer', customer: 3 }));
      if (back === 8) {
        on(19, (hour) => run(at(day, hour), 'finishCount', {
          category: 'Stullar', rest: 'keep', lines: [0, 1, 2].map((i) => { const left = Core.stockOf(state, products[i].id); return { productId: products[i].id, expected: left, counted: i === 2 ? left - 1 : left }; }),
        }));
      }
      if (back === 7) {
        let chairs = null;
        on(11.5, (hour) => { chairs = sale(day, hour, [[1, 4]], { pay: 'cash', customer: 4 }); });
        on(18.9, (hour) => run(at(day, hour), 'returnSale', { saleId: chairs.id, picks: [{ index: 0, qty: 1 }], method: 'cash', note: "Oyog'i qiyshiq" }));
      }
      if (back === 6) on(16.2, (hour) => sale(day, hour, [[7, 1], [5, 1]], { pay: 'debt', part: 500000, customer: 2, due: Fmt.addDays(today, 14) }));
      if (back === 5) on(10.1, (hour) => run(at(day, hour), 'receive', { supplierId: suppliers[1].id, lines: lines([[6, 2], [7, 3]]), pay: { transfer: Math.min(2000000, state.kassa.transfer) } }));
      if (back === 4) on(15, (hour) => run(at(day, hour), 'payDebt', { customerId: customers[1].id, amount: 1000000, method: 'card' }));
      if (back === 3) on(11, (hour) => run(at(day, hour), 'writeOff', { reason: 'Yaroqsiz, singan', lines: lines([[14, 1]]), note: 'Tushirayotganda sindi' }));
      if (back === 2) on(13.5, (hour) => sale(day, hour, [[12, 1], [13, 2]], { pay: 'debt', customer: 5, due: today }));
      if (back === 1) {
        on(16, (hour) => run(at(day, hour), 'saveNote', { customerId: customers[3].id, text: "Shkafga mos tumba so'ragan edi, kelsa xabar berish", dueDay: Fmt.addDays(today, 1) }));
        on(19.5, (hour) => run(at(day, hour), 'saveNote', { text: 'Mebel sexiga stul buyurtma berish', dueDay: today }));
      }

      on(20.1, (hour) => {
        const counted = state.kassa.cash - (back === 8 ? 20000 : 0);
        const left = 3000000;
        run(at(day, hour), 'closeDay', { counted, taken: counted > left + 2000000 ? Math.floor((counted - left) / 100000) * 100000 : 0 });
      });
      runDay();
    }

    // Bugun
    on(9.8, (hour) => sale(today, hour, [[0, 4]], { pay: 'cash' }));
    on(10.4, (hour) => {
      const ctx = Core.context(at(today, hour), seller);
      run(at(today, hour), 'saveDraft', Goods.newDoc(state, 'in', { supplierId: suppliers[0].id, lines: lines([[4, 3], [12, 4]]) }, ctx));
    });
    on(11, (hour) => run(at(today, hour), 'addCash', { category: 'food', method: 'cash', amount: 45000 }));
    on(12.4, (hour) => sale(today, hour, [[4, 1], [2, 2]], { pay: 'card', discount: 30000 }));
    on(14.6, (hour) => run(at(today, hour), 'payDebt', { customerId: customers[2].id, amount: 700000, method: 'cash' }));
    on(16, (hour) => sale(today, hour, [[14, 1], [11, 2]], { pay: 'transfer', customer: 3 }));
    on(17.2, (hour) => run(at(today, hour), 'addCash', { category: 'delivery', method: 'cash', amount: 120000, note: 'Yetkazib berish' }));
    on(18.5, (hour) => sale(today, hour, [[9, 1]], { pay: 'debt', part: 1000000, customer: 4, due: Fmt.addDays(today, 30) }));
    on(20, (hour) => sale(today, hour, [[1, 2]], { pay: 'cash' }));
    runDay();

    const { data } = Core.exportData(state);
    data.meta = [
      { id: 'flags', value: { started: true, demo: true, seller: sellers[0].id } },
      { id: 'settings', value: { plan: 90000000 } },
    ];
    return data;
  }

  // Tug'ilgan kun: oyi va kuni berilganidek, yili 1988 (29-fevral ham bor yil)
  const bornIn = (day) => `1988${day.slice(4)}`;

  return { build };
})(
  typeof Core === 'object' ? Core : require('./core.js'),
  typeof Goods === 'object' ? Goods : require('./goods.js'),
  typeof Fmt === 'object' ? Fmt : require('./format.js'),
);

if (typeof module === 'object') module.exports = Demo;
