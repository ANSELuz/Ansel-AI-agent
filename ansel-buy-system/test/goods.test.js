'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../src/core.js');
const Goods = require('../src/goods.js');
const Fmt = require('../src/format.js');
const { shop, furnished, fails } = require('./shop.js');

const product = (s, p) => s.state.products.get(p.id);
const left = (s, p) => Core.stockOf(s.state, p.id);

// ---------- Kirim ----------

test("kirim hujjati: bir nechta tovar, bir qismi kassadan to'landi, qolgani yetkazib beruvchiga qarz", () => {
  const s = furnished();
  const lines = [
    { productId: s.chair.id, qty: 10, cost: 400000, price: 520000 },
    { productId: s.cloth.id, qty: 12.5, cost: 40000 },
  ];
  fails(() => s.run('receive', { lines, pay: { cash: 1000000 } }), /pul yetmaydi/);
  s.run('addCash', { category: 'opening', method: 'cash', amount: 2000000 });
  fails(() => s.run('receive', { lines, pay: { cash: 5000000 } }), /oshib ketdi/);

  const { doc } = s.run('receive', { lines, supplier: 'Mebel Zavod', pay: { cash: 1500000 }, note: 'Nakladnoy 15' });
  assert.deepEqual([doc.no, doc.total, doc.paid], [1, 4500000, 1500000]);
  assert.deepEqual([left(s, s.chair), left(s, s.cloth)], [20, 32.5]);
  assert.deepEqual([product(s, s.chair).cost, product(s, s.chair).price], [350000, 520000]); // o'rtacha tan narx
  assert.equal(product(s, s.cloth).price, 65000);
  assert.equal(s.state.kassa.cash, 500000);
  const [supplier] = Goods.activeSuppliers(s.state);
  assert.equal(supplier.name, 'Mebel Zavod');
  assert.equal(Goods.supplierDebtOf(s.state, supplier.id), 3000000);
  assert.equal(product(s, s.chair).supplierId, supplier.id);

  // Shu nom boshqacha yozilsa ham yangi yozuv ochilmaydi
  s.run('receive', { lines: [{ productId: s.table.id, qty: 1, cost: 1000000 }], supplier: ' mebel  zavod ' });
  assert.equal(Goods.activeSuppliers(s.state).length, 1);
  assert.equal(Goods.supplierDebtOf(s.state, supplier.id), 4000000);

  s.run('cancelDoc', doc.id);
  assert.deepEqual([left(s, s.chair), left(s, s.cloth)], [10, 20]);
  assert.deepEqual([product(s, s.chair).cost, product(s, s.chair).price], [300000, 450000]);
  assert.equal(s.state.kassa.cash, 2000000);
  assert.equal(Goods.supplierDebtOf(s.state, supplier.id), 1000000);
  fails(() => s.run('cancelDoc', doc.id), /bekor qilib bo'lmaydi/);
});

test('sotilib ketgan kirim bekor qilinmaydi; hujjatdagi xatolar tushunarli', () => {
  const s = furnished();
  const { doc } = s.run('receive', { lines: [{ productId: s.chair.id, qty: 5, cost: 300000 }] });
  s.run('sell', { items: [{ productId: s.chair.id, qty: 12, price: 450000 }], pay: { cash: 5400000 } });
  fails(() => s.run('cancelDoc', doc.id), /Stul: kelganining bir qismi sotilgan/);

  fails(() => s.run('receive', { lines: [] }), /bo'sh/);
  fails(() => s.run('receive', { lines: [{ productId: s.chair.id, qty: 1, cost: null }] }), /Stul — kelish narxini kiriting/);
  fails(() => s.run('receive', { lines: [{ productId: s.chair.id, qty: null, cost: 1 }] }), /miqdorni kiriting/);
  fails(() => s.run('receive', { lines: [{ productId: s.chair.id, qty: 1, cost: 1 }, { productId: s.chair.id, qty: 2, cost: 1 }] }), /ikki marta/);
});

test("noma'lum (0) kelish narxi o'rtachani buzmaydi", () => {
  const s = shop();
  const { product: chair } = s.run('saveProduct', { name: 'Kreslo', cost: 0, price: 900000, qty: 5 });
  const receive = (cost) => s.run('receive', { lines: [{ productId: chair.id, qty: 5, cost }] });
  receive(600000);
  assert.equal(product(s, chair).cost, 600000);
  receive(0);
  assert.equal(product(s, chair).cost, 600000);
});

test('qoralama omborga ta\'sir qilmaydi, davom ettirilib yakunlanadi', () => {
  const s = furnished();
  const doc = { ...Goods.newDoc(s.state, 'in'), lines: [{ productId: s.chair.id, qty: 3, cost: 310000 }] };
  s.run('saveDraft', doc);
  assert.deepEqual([left(s, s.chair), Goods.docsOf(s.state, 'in')[0].status], [10, 'draft']);
  s.run('saveDraft', { ...doc, lines: [...doc.lines, { productId: s.table.id, qty: 1, cost: 900000 }] });
  s.nextDay();
  const { doc: done } = s.run('receive', { id: doc.id, lines: s.state.docs.get(doc.id).lines });
  assert.deepEqual([done.id, done.no, done.status, done.doneDay], [doc.id, 1, 'done', '2026-12-23']);
  assert.equal(left(s, s.chair), 13);
  fails(() => s.run('saveDraft', doc), /yakunlangan/);
  assert.equal(Core.report(s.state, '2026-12-23').received.total, 1830000);

  const other = Goods.newDoc(s.state, 'in');
  assert.equal(other.no, 2);
  s.run('saveDraft', other);
  s.run('dropDraft', other.id);
  assert.equal(Goods.docsOf(s.state, 'in').length, 1);
});

// ---------- Hisobdan chiqarish ----------

test('hisobdan chiqarish: yo\'qotish hisobotda, yetkazib beruvchiga qaytarilgani qarzni kamaytiradi', () => {
  const s = furnished();
  s.run('receive', { lines: [{ productId: s.chair.id, qty: 10, cost: 300000 }], supplier: 'Zavod' });
  const zavod = Goods.activeSuppliers(s.state)[0];
  const { doc } = s.run('writeOff', { lines: [{ productId: s.chair.id, qty: 2 }, { productId: s.cloth.id, qty: 1.5 }], reason: 'Yaroqsiz, singan' });
  assert.deepEqual([left(s, s.chair), left(s, s.cloth), doc.total], [18, 18.5, 660000]);
  assert.equal(Core.report(s.state, s.today()).losses, 660000);
  fails(() => s.run('writeOff', { lines: [{ productId: s.chair.id, qty: 19 }], reason: 'Boshqa' }), /18 dona bor/);

  fails(() => s.run('writeOff', { lines: [{ productId: s.chair.id, qty: 3 }], reason: Goods.BACK }), /Qaysi yetkazib beruvchiga/);
  s.run('writeOff', { lines: [{ productId: s.chair.id, qty: 3 }], reason: Goods.BACK, supplierId: zavod.id });
  assert.equal(Goods.supplierDebtOf(s.state, zavod.id), 3000000 - 900000);
  assert.equal(Core.report(s.state, s.today()).losses, 660000); // bu yo'qotish emas

  s.run('cancelDoc', doc.id);
  assert.deepEqual([left(s, s.chair), left(s, s.cloth)], [17, 20]);
  assert.equal(Core.report(s.state, s.today()).losses, 0);
});

// ---------- Inventarizatsiya ----------

test("inventarizatsiya: sanash davomida sotilgan tovar farq bo'lib chiqmaydi", () => {
  const s = furnished();
  const count = (p, counted) => ({ productId: p.id, expected: left(s, p), counted });
  const lines = [count(s.chair, 9), count(s.table, 4)]; // stul 1 ta kam, stol 1 ta ortiqcha
  s.run('sell', { items: [{ productId: s.chair.id, qty: 2, price: 450000 }], pay: { cash: 900000 } });
  const { doc } = s.run('finishCount', { lines, rest: 'keep' });
  assert.deepEqual([left(s, s.chair), left(s, s.table), left(s, s.cloth)], [7, 4, 20]);
  assert.deepEqual([doc.short, doc.extra], [300000, 1000000]);

  s.run('cancelDoc', doc.id);
  assert.deepEqual([left(s, s.chair), left(s, s.table)], [8, 3]);

  // Sanalmaganlari yo'q deb olinadi, faqat shu turdagi tovarlar orasida
  const { doc: second } = s.run('finishCount', { category: 'Stullar', lines: [count(s.table, 3)], rest: 'zero' });
  assert.deepEqual([left(s, s.chair), left(s, s.table), left(s, s.cloth)], [0, 3, 20]);
  assert.equal(second.lines.filter((l) => l.missed).length, 1);
});

// ---------- Narxlar ----------

test('qayta baholash: ustama, foiz, yaxlitlash, tarix va bekor qilish', () => {
  const s = furnished();
  assert.equal(Goods.suggestPrice(s.chair, 'markup', 55, 1000), 465000);
  assert.equal(Goods.suggestPrice(s.chair, 'percent', -7, 5000), 420000); // 418 500 → 420 000
  assert.equal(Goods.suggestPrice(s.chair, 'sum', 15000), 465000);
  assert.equal(Goods.suggestPrice(s.chair, 'fixed', 499000), 499000);
  assert.equal(Goods.suggestPrice({ ...s.chair, cost: 0 }, 'markup', 50), null);
  assert.equal(Goods.suggestPrice(s.chair, 'sum', -450000), null);

  fails(() => s.run('reprice', { lines: [{ productId: s.chair.id, price: 450000 }] }), /o'zgarmagan/);
  const { doc } = s.run('reprice', { lines: [{ productId: s.chair.id, price: 480000 }, { productId: s.table.id, price: 1500000 }] });
  assert.equal(doc.lines.length, 1); // narxi o'zgarmagani hujjatga tushmaydi
  assert.equal(product(s, s.chair).price, 480000);

  // Tovar oynasida o'zgartirilgan narx ham tarixda turadi
  s.run('saveProduct', { ...product(s, s.chair), price: 500000 });
  assert.deepEqual(Goods.priceHistory(s.state, s.chair.id).map((r) => [r.old, r.price]), [[480000, 500000], [450000, 480000]]);

  s.run('cancelDoc', doc.id); // narx keyin yana o'zgargan, unga tegilmaydi
  assert.equal(product(s, s.chair).price, 500000);
  s.run('cancelDoc', Goods.docsOf(s.state, 'price').find((d) => d.auto).id);
  assert.equal(product(s, s.chair).price, 480000);
});

// ---------- Yetkazib beruvchilar ----------

test("yetkazib beruvchi: eski qarz, to'lov, bekor qilish, hisob varaqasi", () => {
  const s = furnished();
  const { record: zavod } = s.run('saveSupplier', { name: 'Zavod', phone: '90 555 00 11', debt: 2000000 });
  fails(() => s.run('saveSupplier', { name: 'ZAVOD' }), /allaqachon bor/);
  fails(() => s.run('paySupplier', { supplierId: zavod.id, method: 'cash', amount: 500000 }), /pul yetmaydi/);
  s.run('addCash', { category: 'opening', method: 'cash', amount: 5000000 });
  s.run('paySupplier', { supplierId: zavod.id, method: 'cash', amount: 2500000 });
  assert.equal(Goods.supplierDebtOf(s.state, zavod.id), -500000); // oldindan to'lov
  s.run('receive', { lines: [{ productId: s.chair.id, qty: 5, cost: 300000 }], supplierId: zavod.id });
  assert.equal(Goods.supplierDebtOf(s.state, zavod.id), 1000000);
  assert.deepEqual(Goods.supplierLedger(s.state, zavod.id).map((r) => [r.move.type, r.balance]), [['opening', 2000000], ['payment', -500000], ['purchase', 1000000]]);
  const stats = Goods.supplierStats(s.state).get(zavod.id);
  assert.deepEqual([stats.bought, stats.paid, stats.docs, stats.products.size], [1500000, 2500000, 1, 1]);
  fails(() => s.run('archiveSupplier', zavod.id), /hisob yopilmagan/);

  // Kassadagi yozuvdan ham bekor qilinadi
  const cash = s.state.cashMoves.find((m) => m.category === 'purchase');
  assert.equal(Goods.canCancelCash(s.state, cash), true);
  s.run('cancelCash', cash.id);
  assert.deepEqual([s.state.kassa.cash, Goods.supplierDebtOf(s.state, zavod.id)], [5000000, 3500000]);
  assert.equal(Goods.canCancelCash(s.state, cash), false);
});

// ---------- Artikul va shtrix-kod ----------

test('artikul va shtrix-kod ketma-ket yasaladi', () => {
  const s = furnished();
  assert.equal(Goods.nextSku(s.state, 'Stullar'), 'STU-0001');
  s.run('saveProduct', { ...s.chair, sku: 'STU-0007', barcode: Goods.nextBarcode(s.state) });
  assert.equal(product(s, s.chair).barcode, '2000000000015');
  assert.equal(Goods.nextSku(s.state, 'Stullar'), 'STU-0008');
  assert.equal(Goods.nextSku(s.state, "O'rindiq"), 'ORI-0001');
  assert.equal(Goods.nextSku(s.state, ''), 'TOV-0001');
  assert.equal(s.run('fillBarcodes', [s.chair.id, s.table.id, s.cloth.id]).count, 2);
  assert.deepEqual([s.table, s.cloth].map((p) => product(s, p).barcode), ['2000000000022', '2000000000039']);
});

// ---------- Jadvaldan yuklash ----------

test('jadvaldagi sonlar turlicha yozilgan bo\'lsa ham to\'g\'ri o\'qiladi', () => {
  const money = [['1 250 000', 1250000], ['1.250.000', 1250000], ['1,250,000.00', 1250000], ['420 000 so\'m', 420000], ['4.300', 4300], ['12,50', 13], [1500000.4, 1500000], ['', null], ['-', null]];
  for (const [text, value] of money) assert.equal(Goods.toNumber(text, true), value, text);
  const qty = [['2,5', 2.5], ['1.250', 1.25], ['1 200', 1200], ['1,250.5', 1250.5], [7, 7]];
  for (const [text, value] of qty) assert.equal(Goods.toNumber(text, false), value, text);
});

test('Excel jadvalidan yuklash: ustunlar nomidan taniladi, xato qatorlar ajratiladi', () => {
  const s = furnished();
  fails(() => Goods.readTable(s.state, [['a', 'b'], [1, 2]]), /Ustunlar tanilmadi/);
  const rows = Goods.readTable(s.state, [
    ["Do'kon ro'yxati"],
    ['№', 'Nomi', 'Kategoriya', 'Soni', "O'lchov", 'Kelish narxi', 'Sotuv narxi', 'Shtrix-kod'],
    [1, 'Kreslo', 'Yumshoq', 4, 'шт', '1 350 000', '1 950 000', 4006381333931],
    [2, 'STUL', '', 6, '', '', '470 000', ''],
    [],
    [3, 'Narxsiz', '', 1, '', 5, '', ''],
    [4, 'kreslo', '', 1, '', 5, 6, ''],
    [5, 'Shisha', '', 2.5, 'dona', 5, 6, ''],
  ]);
  assert.deepEqual(rows.map((r) => [r.line, Boolean(r.product), r.error]), [
    [3, false, ''], [4, true, ''], [6, false, 'Sotuv narxi yozilmagan'], [7, false, 'Bu nom jadvalda ikki marta bor'], [8, false, 'Soni: "dona" butun son bo\'lsin'],
  ]);

  s.run('importRows', rows, {});
  const kreslo = Core.activeProducts(s.state).find((p) => p.name === 'Kreslo');
  assert.deepEqual([kreslo.cost, kreslo.price, kreslo.barcode, left(s, kreslo)], [1350000, 1950000, '4006381333931', 4]);
  assert.deepEqual([product(s, s.chair).price, left(s, s.chair)], [450000, 10]); // borlariga tegilmadi

  s.run('importRows', Goods.readTable(s.state, [['Nomi', 'Narxi'], ['stul', 470000]]), { update: true });
  assert.deepEqual([product(s, s.chair).name, product(s, s.chair).price, product(s, s.chair).cost, product(s, s.chair).category, left(s, s.chair)], ['Stul', 470000, 300000, 'Stullar', 10]);
});

// ---------- Tovar kartochkasi ----------

test('xizmat: ombori yo\'q, sotilganda foydaga qo\'shiladi', () => {
  const s = furnished();
  const { product: delivery } = s.run('saveProduct', { kind: 'service', name: 'Yetkazib berish', price: 100000 });
  const { sale } = s.run('sell', { items: [{ productId: delivery.id, qty: 1, price: 100000 }, { productId: s.chair.id, qty: 1, price: 450000 }], pay: { cash: 550000 } });
  assert.equal(left(s, delivery), 0);
  assert.equal(s.state.stockMoves.filter((m) => m.saleId === sale.id).length, 1);
  const day = Core.report(s.state, s.today());
  assert.deepEqual([day.profit, day.unknownCost], [250000, false]);
  s.run('returnSale', { saleId: sale.id, picks: [{ index: 0, qty: 1 }], method: 'cash' });
  assert.equal(left(s, delivery), 0);
  fails(() => s.run('receive', { lines: [{ productId: delivery.id, qty: 1, cost: 1 }] }), /xizmat/);
  assert.equal(Core.stockSummary(s.state).kinds, 3);
});

test('tovar rasmlari: qo\'shiladi, tartibi o\'zgaradi, olib tashlansa joyi bo\'shaydi', () => {
  const s = furnished();
  const [a, b] = ['AAAA', 'BBBB'].map((code) => ({ data: `data:image/jpeg;base64,${code}`, thumb: 'data:image/jpeg;base64,CC' }));
  const shown = () => Core.photosOf(s.state, product(s, s.chair)).map((photo) => photo.data);
  s.run('saveProduct', { ...s.chair, photos: [a, b] });
  const [first, second] = product(s, s.chair).photos;
  assert.deepEqual(shown(), [a.data, b.data]);
  s.run('saveProduct', { ...product(s, s.chair), photos: [second] });
  assert.deepEqual(shown(), [b.data]);
  assert.equal(s.state.photos.get(first).data, '');
  s.run('saveProduct', { id: s.chair.id, name: 'Stul', cost: 1, price: 2 }); // rasm maydoni berilmasa, eskisi turadi
  assert.deepEqual(product(s, s.chair).photos, [second]);
  fails(() => s.run('saveProduct', { ...s.chair, photos: [{ data: 'javascript:alert(1)', thumb: '' }] }), /Rasm/);
  assert.doesNotThrow(() => Core.importData(JSON.stringify(Core.exportData(s.state))));
});

test('nofaol tovar qaytarilishi mumkin; tur nomi hammasida almashadi', () => {
  const s = furnished();
  s.run('writeOff', { lines: [{ productId: s.table.id, qty: 3 }], reason: 'Boshqa' });
  s.run('archiveProduct', s.table.id);
  assert.equal(Core.activeProducts(s.state).length, 2);
  const { product: twin } = s.run('saveProduct', { name: 'Stol', cost: 1, price: 2 });
  fails(() => s.run('restoreProduct', s.table.id), /nomli tovar bor/);
  s.run('archiveProduct', twin.id);
  s.run('restoreProduct', s.table.id);
  s.run('setCategory', [s.chair.id, s.table.id], 'Oshxona');
  assert.deepEqual(Core.categories(s.state), ['Oshxona']);
});

// ---------- Mijoz guruhlari, eslatmalar, xodimlar, kassa turlari ----------

test('mijoz guruhi chegirmasi, tug\'ilgan kun va eslatmalar', () => {
  const s = furnished();
  const { record: vip } = s.run('saveGroup', { name: 'Doimiy', discount: 5 });
  const { record: master } = s.run('saveGroup', { name: 'Usta', discount: 7.5 });
  fails(() => s.run('saveGroup', { name: 'doimiy' }), /allaqachon bor/);
  fails(() => s.run('saveGroup', { name: 'Zo\'r', discount: 120 }), /0 dan 100 gacha/);
  s.run('saveCustomer', { ...s.aziz, birthday: '1990-12-24', groupIds: [vip.id, master.id, 'yoq'] });
  const aziz = () => s.state.customers.get(s.aziz.id);
  assert.equal(Core.discountOf(s.state, aziz()).name, 'Usta');
  s.run('archiveRecord', 'groups', master.id);
  assert.equal(Core.discountOf(s.state, aziz()).name, 'Doimiy');
  s.run('saveCustomer', { id: s.aziz.id, name: 'Aziz', phone: aziz().phone }); // guruh va sana yo'qolmaydi
  assert.deepEqual([aziz().birthday, aziz().groupIds.length], ['1990-12-24', 2]);
  assert.deepEqual(Core.birthdays(s.state, '2026-12-22').map((r) => r.day), ['2026-12-24']);
  assert.deepEqual(Core.birthdays(s.state, '2026-12-25'), []);

  // Guruhga ro'yxat bilan qo'shish: tanlangani kiradi, qolgani chiqadi, boshqa guruhlariga tegilmaydi
  const { customer: malika } = s.run('saveCustomer', { name: 'Malika' });
  const members = () => Core.activeCustomers(s.state).filter((c) => c.groupIds.includes(vip.id)).map((c) => c.name);
  assert.equal(s.run('setMembers', vip.id, [malika.id]).changes.customers.length, 2);
  assert.deepEqual([members(), aziz().groupIds], [['Malika'], [master.id]]);
  assert.equal(s.run('setMembers', vip.id, [malika.id]).changes.customers.length, 0);
  fails(() => s.run('setMembers', master.id, []), /topilmadi/);

  const { record: note } = s.run('saveNote', { text: 'Rangini aytib yuborish', customerId: s.aziz.id, dueDay: '2026-12-25' });
  s.run('saveNote', { text: 'Shunchaki qayd', customerId: s.aziz.id });
  assert.deepEqual(Core.openNotes(s.state).map((n) => n.text), ['Rangini aytib yuborish']);
  s.run('markNote', note.id, true);
  assert.equal(Core.openNotes(s.state).length, 0);
});

test('xodim: sotuv, kassa va hujjatlarga kim qilgani yoziladi', () => {
  const s = furnished();
  const { record: olim } = s.run('saveSeller', { name: 'Olim', percent: 2 });
  s.run('saveMeta', 'flags', { seller: olim.id });
  const { sale } = s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], pay: { cash: 450000 } });
  const { doc } = s.run('receive', { lines: [{ productId: s.chair.id, qty: 1, cost: 300000 }] });
  assert.deepEqual([sale.by, doc.by, s.state.cashMoves[0].by], [olim.id, olim.id, olim.id]);
  s.run('archiveRecord', 'sellers', olim.id); // ishdan ketgan xodim nomiga yozilmaydi
  assert.equal(s.run('sell', { items: [{ productId: s.chair.id, qty: 1, price: 450000 }], pay: { cash: 450000 } }).sale.by, null);
});

test('kassaga o\'z xarajat turini qo\'shish', () => {
  const s = shop();
  fails(() => s.run('saveCashType', { label: 'ijara', kind: 'out' }), /allaqachon bor/);
  const { record: guard } = s.run('saveCashType', { label: 'Qorovul', kind: 'out' });
  s.run('addCash', { category: 'opening', method: 'cash', amount: 1000000 });
  s.run('addCash', { category: guard.id, method: 'cash', amount: 300000 });
  assert.equal(s.state.kassa.cash, 700000);
  const day = Core.report(s.state, s.today());
  assert.deepEqual(day.expenses.map((r) => [r.label, r.amount]), [['Qorovul', 300000]]);
  s.run('saveCashType', { id: guard.id, label: 'Qorovulga', kind: 'in' }); // nomi o'zgaradi, chiqimligi qoladi
  assert.deepEqual([Core.cashType(s.state, guard.id).label, Core.cashType(s.state, guard.id).kind, s.state.kassa.cash], ['Qorovulga', 'out', 700000]);
  s.run('archiveRecord', 'cashTypes', guard.id);
  assert.equal(Core.manualCashTypes(s.state, 'out').some((t) => t.key === guard.id), false);
  assert.equal(Core.report(s.state, s.today()).expenses[0].label, 'Qorovulga'); // eski hisobotda nomi turadi
  assert.doesNotThrow(() => Core.importData(JSON.stringify(Core.exportData(s.state))));
});

// ---------- Zaxira ----------

test('birinchi versiyada olingan zaxira ham o\'qiladi', () => {
  const s = furnished();
  const file = Core.exportData(s.state);
  file.version = 1;
  for (const name of ['photos', 'suppliers', 'docs', 'groups', 'notes', 'sellers', 'cashTypes', 'supplierMoves']) delete file.data[name];
  file.data.products = file.data.products.map(({ id, name, category, unit, barcode, cost, price, minQty, archived }) => ({ id, name, category, unit, barcode, cost, price, minQty, archived }));
  file.data.customers = file.data.customers.map(({ id, name, phone, archived }) => ({ id, name, phone, archived }));
  const state = Core.createState(Core.importData(JSON.stringify(file)).data);
  const chair = state.products.get(s.chair.id);
  assert.deepEqual([chair.kind, chair.photos, state.customers.get(s.aziz.id).groupIds], ['goods', [], []]);
  assert.equal(Core.stockSummary(state).kinds, 3);
  assert.equal(Fmt.isDay(file.data.stockMoves[0].day), true);
});
