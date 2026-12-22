// Ansel Buy System — tovar hujjatlari (kirim, hisobdan chiqarish, inventarizatsiya, qayta baholash),
// yetkazib beruvchilar bilan hisob-kitob va tovarlarni jadvaldan yuklash.
//
// Hujjat avval "qoralama" bo'lib turadi: qatorlari o'zgaradi, omborga ta'sir qilmaydi. Yakunlanganda
// hamma yozuvi birga qo'shiladi. Shundan keyin hujjat o'zgarmaydi, faqat butunlay bekor qilinadi.

const Goods = ((Core, Fmt, Code) => {
  'use strict';

  const { UserError, METHODS, METHOD_LABELS, round3, lineSum, stockOf, kit } = Core;
  const {
    sum, push, memo, draft, active, stamp, contextOf, cleanText, cleanMoney, cleanQty, cleanMethod, mustHave, mustProduct,
    buildProduct, stockMove, cashMove, ensureFunds, reverseCash, ensureOpen, averageCost, saveRecord,
  } = kit;
  const { som } = Fmt;

  const TYPES = { in: 'Kirim', out: 'Hisobdan chiqarish', count: 'Inventarizatsiya', price: 'Qayta baholash' };
  const BACK = 'Yetkazib beruvchiga qaytarildi';
  const OUT_REASONS = ['Yaroqsiz, singan', "Yo'qolgan", "Do'kon ehtiyojiga ishlatildi", BACK, 'Boshqa'];

  const titleOf = (doc) => doc.name || `${TYPES[doc.type]} №${doc.no}`;
  const dayOf = (doc) => doc.doneDay || doc.day;

  // Shu turdagi hujjatlar, yangisi birinchi
  const docsOf = (state, type) => memo(state, `docs:${type}`, () => [...state.docs.values()]
    .filter((d) => d.type === type && d.status !== 'dropped')
    .sort((a, b) => (b.doneAt || b.ts) - (a.doneAt || a.ts) || (a.id < b.id ? 1 : -1)));

  // ---------- Qoralama ----------

  const newDoc = (state, type, fields = {}, ctx = contextOf(state)) => ({
    ...stamp(ctx), type, no: state.lastNo[type] + 1, name: '', status: 'draft', supplierId: null, reason: '', note: '', lines: [], ...fields,
  });

  function openDraft(state, id) {
    const doc = state.docs.get(id);
    if (doc && doc.status !== 'draft') throw new UserError("Bu hujjat yakunlangan, endi o'zgarmaydi");
    return doc;
  }

  function saveDraft(state, doc) {
    const old = openDraft(state, doc.id);
    const changes = draft();
    changes.docs.push({ ...doc, status: 'draft', no: old ? old.no : state.lastNo[doc.type] + 1, lines: doc.lines.map((line) => ({ ...line })) });
    return { changes };
  }

  function dropDraft(state, id) {
    const doc = openDraft(state, id);
    const changes = draft();
    if (doc) changes.docs.push({ ...doc, status: 'dropped', lines: [] });
    return { changes };
  }

  // Yakunlangan hujjat: qoralamadan yoki birdaniga
  function finish(state, type, input, fields, ctx) {
    const old = input.id ? openDraft(state, input.id) : null;
    const { supplier, ...saved } = old || newDoc(state, type, input.id ? { id: input.id } : {}, ctx); // yozilgan nom endi supplierId da
    return {
      ...saved,
      name: cleanText(input.name ?? (old ? old.name : ''), 'Hujjat nomi', 80, false),
      note: cleanText(input.note, 'Izoh', 300, false),
      ...fields, status: 'done', doneAt: ctx.now, doneDay: ctx.day, by: ctx.by || null,
    };
  }

  function readLines(state, lines, read, { services = false } = {}) {
    if (!lines || lines.length === 0) throw new UserError("Hujjat bo'sh, avval tovar qo'shing");
    const seen = new Set();
    return lines.map((line) => {
      const product = state.products.get(line.productId);
      if (!product) throw new UserError('Tovar topilmadi');
      if (product.archived) throw new UserError(`${product.name} nofaol qilingan, uni hujjatdan olib tashlang`);
      if (Core.isService(product) && !services) throw new UserError(`${product.name} — xizmat, uning ombori yo'q`);
      if (seen.has(product.id)) throw new UserError(`${product.name} ikki marta yozilgan`);
      seen.add(product.id);
      return { productId: product.id, ...read(product, line) };
    });
  }

  // ---------- Kirim ----------

  // Tovar keldi. pay — hozir kassadan to'langani; qolgani yetkazib beruvchiga qarzimiz bo'lib yoziladi.
  function receive(state, input, ctx = contextOf(state)) {
    const changes = draft();
    const lines = readLines(state, input.lines, (p, line) => ({
      qty: cleanQty(line.qty, p.unit, `${p.name} — miqdor`),
      cost: cleanMoney(line.cost, `${p.name} — kelish narxi`),
      price: cleanMoney(line.price ?? p.price, `${p.name} — sotuv narxi`, 1),
      oldPrice: p.price,
    }));
    const total = sum(lines, (line) => lineSum(line.qty, line.cost));
    const pay = {};
    for (const m of METHODS) pay[m] = cleanMoney((input.pay && input.pay[m]) || 0, METHOD_LABELS[m]);
    const paid = sum(METHODS, (m) => pay[m]);
    if (paid > total) throw new UserError(`To'lov kirim summasidan (${som(total)}) oshib ketdi`);

    const supplier = findSupplier(state, input, changes, ctx);
    const supplierId = supplier ? supplier.id : null;
    const doc = finish(state, 'in', input, { supplierId, lines, total, pay, paid }, ctx);
    changes.docs.push(doc);
    for (const line of lines) {
      const p = state.products.get(line.productId);
      changes.stockMoves.push(stockMove(ctx, p.id, 'in', line.qty, line.cost, { docId: doc.id }));
      changes.products.push({
        ...p, price: line.price, cost: averageCost(stockOf(state, p.id), p.cost, line.qty, line.cost),
        supplierId: supplierId || p.supplierId, updatedAt: ctx.now,
      });
    }
    if (supplier && total > 0) changes.supplierMoves.push(supplierMove(ctx, supplierId, 'purchase', total, { docId: doc.id }));
    for (const m of METHODS) if (pay[m]) payOut(state, changes, { supplierId, method: m, amount: pay[m], docId: doc.id, note: supplier ? supplier.name : '' }, ctx);
    return { changes, doc };
  }

  // ---------- Hisobdan chiqarish ----------

  function writeOff(state, input, ctx = contextOf(state)) {
    const changes = draft();
    const reason = cleanText(input.reason, 'Sabab', 60);
    const lines = readLines(state, input.lines, (p, line) => {
      const qty = cleanQty(line.qty, p.unit, `${p.name} — miqdor`);
      const left = stockOf(state, p.id);
      if (qty > left) throw new UserError(`${p.name}: omborda ${Fmt.qty(left)} ${p.unit} bor, ko'proq chiqarib bo'lmaydi`);
      return { qty, cost: p.cost, price: p.price };
    });
    const total = sum(lines, (line) => lineSum(line.qty, line.cost));
    const supplier = reason === BACK ? findSupplier(state, input, changes, ctx) : null;
    if (reason === BACK && !supplier) throw new UserError('Qaysi yetkazib beruvchiga qaytarilganini yozing');
    const doc = finish(state, 'out', input, { supplierId: supplier ? supplier.id : null, reason, lines, total }, ctx);
    changes.docs.push(doc);
    for (const line of lines) {
      changes.stockMoves.push(stockMove(ctx, line.productId, supplier ? 'back' : 'out', -line.qty, line.cost, { docId: doc.id, reason }));
    }
    if (supplier && total > 0) changes.supplierMoves.push(supplierMove(ctx, supplier.id, 'return', -total, { docId: doc.id }));
    return { changes, doc };
  }

  // ---------- Inventarizatsiya ----------

  const countScope = (state, category) => Core.activeProducts(state).filter((p) => !Core.isService(p) && (!category || p.category === category));

  // Har bir tovar sanalgan paytdagi qoldiq (expected) bilan solishtiriladi, shuning uchun sanash
  // davomida savdoni to'xtatish shart emas. rest: 'zero' — sanalmaganlari yo'q deb olinadi.
  function finishCount(state, input, ctx = contextOf(state)) {
    const lines = readLines(state, input.lines.filter((line) => Number.isFinite(line.counted)), (p, line) => ({
      expected: line.expected, counted: cleanQty(line.counted, p.unit, `${p.name} — sanalgani`, true), cost: p.cost,
    }));
    if (input.rest === 'zero') {
      const counted = new Set(lines.map((line) => line.productId));
      for (const p of countScope(state, input.category)) {
        const left = stockOf(state, p.id);
        if (!counted.has(p.id) && left > 0) lines.push({ productId: p.id, expected: left, counted: 0, cost: p.cost, missed: true });
      }
    }
    let short = 0;
    let extra = 0;
    for (const line of lines) {
      line.diff = Math.max(round3(line.counted - line.expected), -stockOf(state, line.productId));
      const value = lineSum(Math.abs(line.diff), line.cost);
      if (line.diff < 0) short += value; else extra += value;
    }
    const changes = draft();
    const doc = finish(state, 'count', input, { category: input.category || '', lines, short, extra }, ctx);
    changes.docs.push(doc);
    for (const line of lines) if (line.diff !== 0) changes.stockMoves.push(stockMove(ctx, line.productId, 'count', line.diff, line.cost, { docId: doc.id }));
    return { changes, doc };
  }

  // ---------- Qayta baholash ----------

  // way: markup — kelish narxiga foiz qo'shiladi, percent — hozirgi narx foizga o'zgaradi,
  // sum — summaga o'zgaradi, fixed — hammasiga bitta narx. Hisoblab bo'lmasa null.
  function suggestPrice(product, way, value, step = 1) {
    if (!Number.isFinite(value) || (way === 'markup' && !product.cost)) return null;
    const next = {
      markup: () => product.cost * (1 + value / 100),
      percent: () => product.price * (1 + value / 100),
      sum: () => product.price + value,
      fixed: () => value,
    }[way]();
    const price = Math.round(next / step) * step;
    return price > 0 ? price : null;
  }

  function reprice(state, input, ctx = contextOf(state)) {
    const lines = readLines(state, input.lines, (p, line) => ({
      old: p.price, price: cleanMoney(line.price, `${p.name} — yangi narx`, 1), cost: p.cost,
    }), { services: true }).filter((line) => line.price !== line.old);
    if (lines.length === 0) throw new UserError("Hech bir narx o'zgarmagan");
    const changes = draft();
    const doc = finish(state, 'price', input, { lines }, ctx);
    changes.docs.push(doc);
    for (const line of lines) changes.products.push({ ...state.products.get(line.productId), price: line.price, updatedAt: ctx.now });
    return { changes, doc };
  }

  // ---------- Hujjatni bekor qilish ----------

  function cancelDoc(state, id, ctx = contextOf(state)) {
    const doc = state.docs.get(id);
    if (!doc || doc.status !== 'done') throw new UserError("Bu hujjatni bekor qilib bo'lmaydi");
    const mine = (move) => move.docId === id && !move.reversalOf && !state.reversed.has(move.id);
    const changes = draft();
    if (doc.type === 'price') {
      for (const line of doc.lines) {
        const p = state.products.get(line.productId);
        if (p.price === line.price) changes.products.push({ ...p, price: line.old, updatedAt: ctx.now }); // keyin yana o'zgargan narxga tegilmaydi
      }
    }
    for (const move of state.stockMoves.filter(mine)) {
      const p = state.products.get(move.productId);
      const now = stockOf(state, p.id);
      const left = round3(now - move.qty);
      if (left < 0) throw new UserError(`${p.name}: kelganining bir qismi sotilgan, hujjatni bekor qilib bo'lmaydi`);
      changes.stockMoves.push({ ...move, ...stamp(ctx), qty: -move.qty, reversalOf: move.id });
      const next = { ...p, archived: p.archived && left === 0, updatedAt: ctx.now };
      if (move.type === 'in') {
        const cost = move.cost > 0 && left > 0 ? Math.round((now * p.cost - move.qty * move.cost) / left) : 0;
        if (cost > 0) next.cost = cost;
        const line = doc.lines.find((l) => l.productId === p.id);
        if (p.price === line.price) next.price = line.oldPrice;
      }
      changes.products.push(next);
    }
    changes.cashMoves.push(...state.cashMoves.filter(mine).map((move) => reverseCash(state, move, ctx)));
    changes.supplierMoves.push(...state.supplierMoves.filter(mine).map((move) => reverseSupplier(move, ctx)));
    changes.docs.push({ ...doc, status: 'canceled', canceledAt: ctx.now });
    return { changes };
  }

  // ---------- Yetkazib beruvchilar ----------
  // Harakat summasi musbat bo'lsa, qarzimiz oshadi: tovar keldi. To'lov va qaytarilgan tovar kamaytiradi.

  const mustSupplier = mustHave('suppliers', 'Yetkazib beruvchi');
  const supplierDebtOf = (state, id) => state.supplierDebt.get(id) || 0;
  const totalSupplierDebt = (state) => sum([...state.supplierDebt.values()], (n) => n);
  const activeSuppliers = (state) => active(state, 'suppliers');

  const supplierMove = (ctx, supplierId, type, amount, extra) => ({ ...stamp(ctx), supplierId, type, amount, note: '', ...extra });
  const reverseSupplier = (move, ctx) => ({ ...move, ...stamp(ctx), amount: -move.amount, reversalOf: move.id });

  // Id bo'yicha yoki yozilgan nomi bo'yicha; yangi nom bo'lsa, ro'yxatga qo'shiladi.
  function findSupplier(state, input, changes, ctx) {
    if (input.supplierId) return mustSupplier(state, input.supplierId);
    const name = cleanText(input.supplier, 'Yetkazib beruvchi', 120, false);
    if (!name) return null;
    const known = activeSuppliers(state).find((s) => Fmt.key(s.name) === Fmt.key(name));
    if (known) return known;
    const { record, changes: added } = saveSupplier(state, { name }, ctx);
    changes.suppliers.push(...added.suppliers);
    return record;
  }

  function saveSupplier(state, input, ctx = contextOf(state)) {
    const result = saveRecord(state, 'suppliers', input, {
      name: cleanText(input.name, 'Nomi', 120), phone: cleanText(input.phone, 'Telefon', 40, false),
      address: cleanText(input.address, 'Manzil', 200, false), note: cleanText(input.note, 'Izoh', 300, false),
    }, 'Yetkazib beruvchi')(ctx);
    if (!input.id && input.debt) {
      result.changes.supplierMoves.push(supplierMove(ctx, result.record.id, 'opening', cleanMoney(input.debt, 'Qarz summasi', 1), { note: 'Dasturdan oldingi qarz' }));
    }
    return result;
  }

  function archiveSupplier(state, id) {
    const supplier = mustSupplier(state, id);
    const debt = supplierDebtOf(state, id);
    if (debt !== 0) throw new UserError(`${supplier.name} bilan hisob yopilmagan: ${som(debt)}. Avval hisobni yoping`);
    return kit.archiveRecord(state, 'suppliers', id);
  }

  function addSupplierDebt(state, input, ctx = contextOf(state)) {
    const supplier = mustSupplier(state, input.supplierId);
    const changes = draft();
    changes.supplierMoves.push(supplierMove(ctx, supplier.id, 'opening', cleanMoney(input.amount, 'Qarz summasi', 1), { note: cleanText(input.note, 'Izoh', 300, false) }));
    return { changes };
  }

  // Kassadan yetkazib beruvchiga pul chiqadi va qarzimiz kamayadi
  function payOut(state, changes, { supplierId, method, amount, docId = null, note = '' }, ctx) {
    ensureFunds(state, method, amount);
    const cash = cashMove(ctx, 'purchase', method, amount, { docId, supplierId, note });
    changes.cashMoves.push(cash);
    if (!supplierId) return;
    const move = supplierMove(ctx, supplierId, 'payment', -amount, { docId, cashMoveId: cash.id, method, note });
    if (!docId) cash.supplierMoveId = move.id;
    changes.supplierMoves.push(move);
  }

  // Qarzdan ko'p to'lansa, ortig'i oldindan to'lov bo'lib turadi.
  function paySupplier(state, input, ctx = contextOf(state)) {
    const supplier = mustSupplier(state, input.supplierId);
    const changes = draft();
    payOut(state, changes, {
      supplierId: supplier.id, method: cleanMethod(input.method), amount: cleanMoney(input.amount, 'Summa', 1), note: cleanText(input.note, 'Izoh', 300, false),
    }, ctx);
    return { changes };
  }

  const canCancelSupplierMove = (state, move) => !move.docId && !move.reversalOf && !state.reversed.has(move.id);

  function cancelSupplierMove(state, id, ctx = contextOf(state)) {
    const move = ensureOpen(state, state.supplierMoves.find((m) => m.id === id));
    if (move.docId) return cancelDoc(state, move.docId, ctx);
    const changes = draft();
    changes.supplierMoves.push(reverseSupplier(move, ctx));
    if (move.cashMoveId) changes.cashMoves.push(reverseCash(state, state.cashMoves.find((m) => m.id === move.cashMoveId), ctx));
    return { changes };
  }

  const canCancelCash = (state, move) => Core.canCancelCash(state, move)
    || Boolean(move.supplierMoveId && !move.reversalOf && !state.reversed.has(move.id));
  function cancelCash(state, id, ctx = contextOf(state)) {
    const move = ensureOpen(state, state.cashMoves.find((m) => m.id === id));
    return move.supplierMoveId ? cancelSupplierMove(state, move.supplierMoveId, ctx) : Core.cancelCash(state, id, ctx);
  }

  // Har bir yetkazib beruvchi bo'yicha: qancha tovar keldi, qancha to'landi, necha xil tovar
  const supplierStats = (state) => memo(state, 'supplierStats', () => {
    const stats = new Map();
    const row = (id) => {
      if (!stats.has(id)) stats.set(id, { bought: 0, paid: 0, returned: 0, docs: 0, last: null, products: new Set() });
      return stats.get(id);
    };
    for (const move of state.supplierMoves) {
      const name = { purchase: 'bought', payment: 'paid', return: 'returned' }[move.type];
      if (name) row(move.supplierId)[name] += Math.abs(move.amount) * (move.reversalOf ? -1 : 1);
    }
    for (const doc of state.docs.values()) {
      if (doc.type !== 'in' || doc.status !== 'done' || !doc.supplierId) continue;
      const r = row(doc.supplierId);
      r.docs += 1;
      if (!r.last || r.last < doc.doneDay) r.last = doc.doneDay;
      for (const line of doc.lines) r.products.add(line.productId);
    }
    return stats;
  });

  function supplierLedger(state, id) {
    let balance = 0;
    return state.supplierMoves.filter((m) => m.supplierId === id).map((move) => { balance += move.amount; return { move, balance }; });
  }

  // ---------- Artikul va shtrix-kod yasash ----------

  // Turining birinchi harflari va tartib raqami, masalan STU-0012
  function nextSku(state, category) {
    const prefix = (Fmt.key(category).normalize('NFD').replace(/[^a-z]/g, '').slice(0, 3) || 'tov').toUpperCase();
    let max = 0;
    for (const p of state.products.values()) {
      const m = /^([A-Z]+)-(\d{1,8})$/.exec(p.sku);
      if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
    }
    return `${prefix}-${String(max + 1).padStart(4, '0')}`;
  }

  // 20… bilan boshlanadigan EAN-13 do'konlarning ichki kodi uchun ajratilgan, zavod kodi bilan to'qnashmaydi
  function nextBarcode(state) {
    let max = 0;
    for (const p of state.products.values()) if (/^20\d{11}$/.test(p.barcode)) max = Math.max(max, Number(p.barcode.slice(2, 12)));
    return Code.ean13(`20${String(max + 1).padStart(10, '0')}`);
  }

  // Shtrix-kodi yo'q tovarlarga birdaniga kod beradi
  function fillBarcodes(state, ids, ctx = contextOf(state)) {
    const changes = draft();
    let next = Number(nextBarcode(state).slice(2, 12));
    for (const id of ids) {
      const p = state.products.get(id);
      if (!p.barcode) changes.products.push({ ...p, barcode: Code.ean13(`20${String(next++).padStart(10, '0')}`), updatedAt: ctx.now });
    }
    return { changes, count: changes.products.length };
  }

  // ---------- Tovar tarixi ----------

  // Narx qachon, qancha edi va qancha bo'ldi (yangisi birinchi)
  function priceHistory(state, productId) {
    const rows = [];
    for (const doc of state.docs.values()) {
      if (doc.status !== 'done' || (doc.type !== 'price' && doc.type !== 'in')) continue;
      const line = doc.lines.find((l) => l.productId === productId);
      const old = line && (doc.type === 'price' ? line.old : line.oldPrice);
      if (line && old !== line.price) rows.push({ doc, ts: doc.doneAt, day: dayOf(doc), old, price: line.price });
    }
    return rows.sort((a, b) => b.ts - a.ts);
  }

  // ---------- Jadvaldan (Excel) yuklash ----------

  const COLUMNS = {
    name: ['nomi', 'nom', 'tovar', 'tovar nomi', 'mahsulot', 'mahsulot nomi', 'наименование', 'название', 'товар', 'name', 'product'],
    category: ['turi', 'tur', 'kategoriya', 'kategoriyasi', 'категория', 'группа', 'category'],
    sku: ['artikul', 'артикул', 'sku', 'kod', 'код'],
    barcode: ['shtrix-kod', 'shtrix kod', 'shtrixkod', 'barkod', 'баркод', 'штрихкод', 'штрих-код', 'barcode', 'ean'],
    qty: ['soni', 'qoldiq', 'miqdor', 'miqdori', 'nechta', 'количество', 'кол-во', 'остаток', 'qty', 'quantity', 'stock'],
    cost: ['kelish narxi', 'tannarx', 'tan narx', 'tannarxi', 'xarid narxi', 'цена поставки', 'цена прихода', 'закупочная цена', 'себестоимость', 'cost'],
    price: ['sotuv narxi', 'sotish narxi', 'narxi', 'narx', 'цена', 'цена продажи', 'розничная цена', 'price'],
    unit: ['olchov', 'olchovi', 'olchov birligi', 'birlik', 'birligi', 'ед', 'ед.', 'ед. изм.', 'единица измерения', 'unit'],
    minQty: ['kam qoldiq', 'kam qoldi', 'минимальный остаток', 'min'],
    color: ['rangi', 'rang', 'цвет', 'color'],
    size: ['olchami', 'razmer', 'размер', 'size'],
    brand: ['ishlab chiqaruvchi', 'brend', 'бренд', 'производитель', 'brand'],
  };
  const UNIT_NAMES = { шт: 'dona', штук: 'dona', 'шт.': 'dona', ta: 'dona', pcs: 'dona', комплект: 'komplekt', м: 'metr', metr: 'metr', m: 'metr', 'м2': 'm²', m2: 'm²', кг: 'kg', л: 'litr', пара: 'juft', коробка: 'quti' };

  // "1 250 000", "1,250,000.00", 1250000 → 1250000. Yolg'iz nuqta/vergul: pulda minglik, miqdorda kasr.
  function toNumber(cell, isMoney) {
    if (typeof cell === 'number') return isMoney ? Math.round(cell) : round3(cell);
    let text = String(cell ?? '').replace(/[^\d.,-]/g, '');
    if (!/\d/.test(text)) return null;
    const marks = text.match(/[.,]/g) || [];
    const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
    const mixed = new Set(marks).size > 1;
    const decimal = mixed || (marks.length === 1 && (!isMoney || text.length - last - 1 !== 3));
    text = decimal ? `${text.slice(0, last).replace(/[.,]/g, '')}.${text.slice(last + 1)}` : text.replace(/[.,]/g, '');
    const n = Number(text);
    return Number.isFinite(n) ? (isMoney ? Math.round(n) : round3(n)) : null;
  }

  // Jadval qatorlarini tovar maydonlariga aylantiradi. Ustunlar sarlavhasidagi nomidan taniladi.
  function readTable(state, table) {
    let head = -1;
    let columns = [];
    for (let i = 0; i < Math.min(table.length, 15) && head < 0; i++) {
      columns = table[i].map((cell) => Object.keys(COLUMNS).find((name) => COLUMNS[name].includes(Fmt.key(cell))) || null);
      if (columns.includes('name') && columns.filter(Boolean).length >= 2) head = i;
    }
    if (head < 0) throw new UserError("Ustunlar tanilmadi. Birinchi qatorda \"Nomi\", \"Soni\", \"Kelish narxi\", \"Sotuv narxi\" kabi sarlavhalar bo'lsin");

    const products = Core.activeProducts(state);
    const byName = new Map(products.map((p) => [Fmt.key(p.name), p]));
    const byCode = new Map(products.filter((p) => p.barcode).map((p) => [p.barcode, p]));
    const names = new Set();
    const codes = new Set();
    const rows = [];
    table.slice(head + 1).forEach((cells, i) => {
      if (cells.every((cell) => String(cell ?? '').trim() === '')) return;
      const input = {};
      columns.forEach((name, k) => {
        if (!name || (input[name] !== undefined && input[name] !== '')) return;
        const cell = cells[k];
        if (['cost', 'price'].includes(name)) input[name] = toNumber(cell, true);
        else if (['qty', 'minQty'].includes(name)) input[name] = toNumber(cell, false);
        else input[name] = String(cell ?? '').trim();
      });
      const unit = Fmt.key(input.unit);
      input.unit = Core.UNITS.find((u) => u === unit) || UNIT_NAMES[unit] || 'dona';
      const row = { line: head + 2 + i, input, product: byCode.get(input.barcode) || byName.get(Fmt.key(input.name)) || null, error: '' };
      const key = Fmt.key(input.name);
      try {
        if (!key) throw new UserError('Nomi yozilmagan');
        if (names.has(key)) throw new UserError('Bu nom jadvalda ikki marta bor');
        if (input.barcode && codes.has(input.barcode)) throw new UserError('Bu shtrix-kod jadvalda ikki marta bor');
        if (input.price === null || input.price === undefined) {
          if (!row.product) throw new UserError('Sotuv narxi yozilmagan');
          input.price = row.product.price;
        }
        if (input.cost === null || input.cost === undefined) input.cost = row.product ? row.product.cost : 0;
        buildProduct({ ...input, name: row.product ? row.product.name : input.name }, row.product, draft(), { id: () => '', now: 0 });
        if (input.qty) cleanQty(input.qty, row.product ? row.product.unit : input.unit, 'Soni');
      } catch (err) {
        if (!(err instanceof UserError)) throw err;
        row.error = err.message;
      }
      names.add(key);
      if (input.barcode) codes.add(input.barcode);
      rows.push(row);
    });
    if (rows.length === 0) throw new UserError("Jadvalda tovar yo'q");
    return rows;
  }

  // Yangi tovarlar qo'shiladi. Boriga tegilmaydi, update bo'lsa narxlari va xususiyatlari yangilanadi.
  // stock: false — qoldiq yozilmaydi (Kirim hujjatida soni hujjat qatoriga tushadi).
  function importRows(state, rows, { update = false, stock = true } = {}, ctx = contextOf(state)) {
    const changes = draft();
    const done = [];
    for (const { input, product, error } of rows) {
      if (error) continue;
      let next = product;
      if (!product || update) {
        const given = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== '' && value !== null));
        next = buildProduct(product ? { ...product, ...given, name: product.name, unit: product.unit, photos: undefined } : given, product, changes, ctx);
        changes.products.push(next);
      }
      if (!product && stock && input.qty) changes.stockMoves.push(stockMove(ctx, next.id, 'opening', cleanQty(input.qty, next.unit, 'Soni'), next.cost));
      done.push({ product: next, input, isNew: !product });
    }
    return { changes, done };
  }

  return {
    TYPES, OUT_REASONS, BACK, titleOf, dayOf, docsOf, newDoc, saveDraft, dropDraft,
    receive, writeOff, countScope, finishCount, suggestPrice, reprice, cancelDoc,
    mustSupplier, supplierDebtOf, totalSupplierDebt, activeSuppliers, saveSupplier, archiveSupplier, addSupplierDebt, paySupplier,
    canCancelSupplierMove, cancelSupplierMove, canCancelCash, cancelCash, supplierStats, supplierLedger,
    nextSku, nextBarcode, fillBarcodes, priceHistory, toNumber, readTable, importRows,
  };
})(
  typeof Core === 'object' ? Core : require('./core.js'),
  typeof Fmt === 'object' ? Fmt : require('./format.js'),
  typeof Code === 'object' ? Code : require('./code.js'),
);

if (typeof module === 'object') module.exports = Goods;
