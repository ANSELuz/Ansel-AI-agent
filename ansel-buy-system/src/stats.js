// Ansel Buy System — tahlil: davr ko'rsatkichlari, tovar, sotuvchi, mijoz va pul bo'yicha hisobotlar, smenalar.
// Hech narsa yozmaydi, faqat hisoblaydi. Kunlik hisobotning o'zi core.js dagi report().

const Stats = ((Core, Fmt) => {
  'use strict';

  const { WHOLE_UNITS, round3, sum, lineSum, stockOf, isService } = Core;
  const { memo, saleCost, lineShares, cashType } = Core.kit;

  // Donalab sotiladigan tovarning soni olinadi, metrlab yoki kilolab sotiladigani bitta deb sanaladi
  const pieces = (item) => (WHOLE_UNITS.has(item.unit) ? item.qty : 1);

  // ---------- Davrdagi savdo ----------

  const empty = () => ({ count: 0, subtotal: 0, total: 0, discount: 0, returned: 0, returns: 0, net: 0, cost: 0, profit: 0, units: 0, backUnits: 0, credit: 0 });
  const rowIn = (map, key, make = empty) => { if (!map.has(key)) map.set(key, make()); return map.get(key); };

  // Hamma savdo va qaytarishlar bir marta aylanib chiqiladi: jami, kun, soat, tovar, sotuvchi va mijoz bo'yicha
  const scan = (state, from, to) => memo(state, `scan:${from}:${to}`, () => {
    const result = { all: empty(), days: new Map(), hours: new Map(), products: new Map(), sellers: new Map(), customers: new Map() };
    const rowsOf = (day, ts, by, customerId) => [
      result.all, rowIn(result.days, day), rowIn(result.hours, new Date(ts).getHours()), rowIn(result.sellers, by || null), rowIn(result.customers, customerId || null),
    ];
    const productRow = (item) => rowIn(result.products, item.productId, () => ({ sold: 0, back: 0, net: 0, cost: 0 }));
    for (const sale of state.sales.values()) {
      if (sale.day < from || sale.day > to) continue;
      const cost = saleCost(sale.items);
      const units = sum(sale.items, pieces);
      for (const row of rowsOf(sale.day, sale.ts, sale.by, sale.customerId)) {
        row.count += 1;
        row.subtotal += sale.subtotal;
        row.total += sale.total;
        row.discount += sale.discount;
        row.credit += sale.debt;
        row.net += sale.total;
        row.cost += cost;
        row.units += units;
      }
      const shares = lineShares(sale);
      sale.items.forEach((item, i) => {
        const row = productRow(item);
        row.sold = round3(row.sold + item.qty);
        row.net += shares[i];
        row.cost += lineSum(item.qty, item.cost);
      });
    }
    for (const ret of state.returns.values()) {
      if (ret.day < from || ret.day > to) continue;
      const cost = saleCost(ret.items);
      const units = sum(ret.items, pieces);
      for (const row of rowsOf(ret.day, ret.ts, state.sales.get(ret.saleId).by, ret.customerId)) {
        row.returns += 1;
        row.returned += ret.total;
        row.net -= ret.total;
        row.cost -= cost;
        row.backUnits += units;
      }
      for (const item of ret.items) {
        const row = productRow(item);
        row.back = round3(row.back + item.qty);
        row.net -= item.sum;
        row.cost -= lineSum(item.qty, item.cost);
      }
    }
    for (const map of [new Map([[0, result.all]]), result.days, result.hours, result.products, result.sellers, result.customers]) {
      for (const row of map.values()) row.profit = row.net - row.cost;
    }
    return result;
  });

  const share = (part, whole) => (whole ? (part / whole) * 100 : 0);
  // Umumiy ko'rsatkichlar: o'rtacha chek, chekdagi tovar, chegirma va ustama foizi
  function measures(row) {
    return {
      ...row,
      average: row.count ? Math.round(row.total / row.count) : 0,
      perSale: row.count ? row.units / row.count : 0,
      discountPercent: share(row.discount, row.subtotal),
      markup: share(row.profit, row.cost),
      margin: share(row.profit, row.net),
    };
  }
  const overview = (state, from, to) => measures(scan(state, from, to).all);

  // Solishtirish uchun oldingi davr. Oy boshidan boshlangan davr o'tgan oyning shu kunlari bilan solishtiriladi.
  function previousRange(from, to) {
    const before = Fmt.addDays(from, -1);
    if (from !== to && from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7)) {
      const month = before.slice(0, 7);
      const same = `${month}-${to.slice(8)}`;
      const whole = Fmt.addDays(to, 1).endsWith('-01');
      return { from: `${month}-01`, to: whole || same > before ? before : same };
    }
    return { from: Fmt.addDays(from, -Fmt.daysBetween(from, to) - 1), to: before };
  }

  // Grafik ustunlari: bir kun — soatlar, ikki oygacha — kunlar, undan uzuni — oylar.
  // before — oldingi davrning shu o'rindagi soati yoki kuni (oylarda yo'q).
  function series(state, from, to) {
    const now = scan(state, from, to);
    const previous = previousRange(from, to);
    const old = scan(state, previous.from, previous.to);
    if (from === to) {
      const used = [...now.hours.keys(), ...old.hours.keys()];
      const first = Math.min(9, ...used);
      const last = Math.max(19, ...used);
      return {
        unit: 'hour',
        rows: Array.from({ length: last - first + 1 }, (_, i) => ({
          key: `${first + i}:00`, hour: first + i, now: now.hours.get(first + i) || empty(), before: old.hours.get(first + i) || empty(),
        })),
      };
    }
    const count = Fmt.daysBetween(from, to) + 1;
    const days = Array.from({ length: count }, (_, i) => Fmt.addDays(from, i));
    if (count <= 62) {
      return {
        unit: 'day',
        rows: days.map((day, i) => ({ key: day, day, now: now.days.get(day) || empty(), before: old.days.get(Fmt.addDays(previous.from, i)) || empty() })),
      };
    }
    const months = new Map();
    for (const day of days) {
      const row = rowIn(months, day.slice(0, 7));
      const one = now.days.get(day);
      if (one) for (const name of Object.keys(row)) row[name] += one[name];
    }
    return { unit: 'month', rows: [...months].map(([month, row]) => ({ key: month, month, now: row, before: null })) };
  }

  // ---------- Tovarlar ----------

  // Tovar qaysi kundan beri sotilmay turibdi: oxirgi savdosi yoki omborga (nol qoldiqdan keyin) kelgan kuni
  const idleSince = (state) => memo(state, 'idleSince', () => {
    const left = new Map();
    const since = new Map();
    for (const move of state.stockMoves) {
      const before = left.get(move.productId) || 0;
      const after = round3(before + move.qty);
      left.set(move.productId, after);
      if (move.type === 'sale' || (before <= 0 && after > 0)) since.set(move.productId, move.day);
    }
    return since;
  });

  const firstDay = (state) => memo(state, 'firstDay', () => { for (const sale of state.sales.values()) return sale.day; return null; });

  // enough — shu davrdagi tezlikda sotilsa, qoldiq necha kunga yetadi
  function productRows(state, from, to, today = Fmt.dayKey()) {
    const { products, all } = scan(state, from, to);
    const start = [from, firstDay(state) || from].sort()[1];
    const days = Math.max(1, Fmt.daysBetween(start, to < today ? to : today) + 1);
    return [...products].map(([id, row]) => {
      const product = state.products.get(id);
      const qty = round3(row.sold - row.back);
      const left = isService(product) ? null : stockOf(state, id);
      return {
        product, ...row, qty, left, margin: share(row.profit, row.net), share: share(row.net, all.net),
        enough: left !== null && qty > 0 ? Math.floor(left / (qty / days)) : null,
      };
    }).sort((a, b) => b.net - a.net);
  }

  function categoryRows(rows) {
    const map = new Map();
    for (const row of rows) {
      const entry = rowIn(map, row.product.category || 'Turi yozilmagan', () => ({ qty: 0, net: 0, profit: 0, share: 0, kinds: 0 }));
      entry.kinds += 1;
      for (const name of ['net', 'profit', 'share']) entry[name] += row[name];
      entry.qty = round3(entry.qty + row.qty);
    }
    return [...map].map(([category, row]) => ({ category, ...row })).sort((a, b) => b.net - a.net);
  }

  // Kamida shuncha kundan beri sotilmagan, omborda bor tovarlar; ko'p pul bog'lab turgani birinchi
  function slowStock(state, days, today = Fmt.dayKey()) {
    const since = idleSince(state);
    return Core.activeProducts(state).filter((p) => stockOf(state, p.id) > 0).map((product) => {
      const left = stockOf(state, product.id);
      return { product, left, value: lineSum(left, product.cost), since: since.get(product.id), idle: Fmt.daysBetween(since.get(product.id), today) };
    }).filter((row) => row.idle >= days).sort((a, b) => b.value - a.value || b.idle - a.idle);
  }

  // Tovar harakati: davr boshidagi qoldiq + keldi − sotildi + qaytdi − chiqarildi ± sanash = davr oxiridagi qoldiq
  const FLOW = { opening: 'in', in: 'in', sale: 'sold', return: 'back', out: 'out', back: 'out', count: 'count' };
  function stockFlow(state, from, to) {
    const rows = new Map();
    for (const move of state.stockMoves) {
      if (move.day > to) continue;
      const row = rowIn(rows, move.productId, () => ({ start: 0, in: 0, sold: 0, back: 0, out: 0, count: 0, end: 0 }));
      const name = move.day < from ? 'start' : FLOW[move.type];
      row[name] = round3(row[name] + move.qty);
      row.end = round3(row.end + move.qty);
    }
    return [...rows].map(([id, row]) => ({ product: state.products.get(id), ...row }))
      .filter((row) => ['start', 'in', 'sold', 'back', 'out', 'count', 'end'].some((name) => row[name] !== 0))
      .sort((a, b) => a.product.name.localeCompare(b.product.name));
  }

  // ---------- Sotuvchilar va mijozlar ----------

  function sellerRows(state, from, to) {
    const { sellers, all } = scan(state, from, to);
    for (const seller of Core.active(state, 'sellers')) rowIn(sellers, seller.id);
    return [...sellers].map(([id, row]) => {
      const seller = id ? state.sellers.get(id) : null;
      return { seller, ...measures(row), share: share(row.net, all.net), bonus: seller ? Math.round((row.net * seller.percent) / 100) : 0 };
    }).filter((row) => row.seller || row.count || row.returns).sort((a, b) => b.net - a.net);
  }

  const firstVisit = (state) => memo(state, 'firstVisit', () => {
    const first = new Map();
    for (const sale of state.sales.values()) if (sale.customerId && !first.has(sale.customerId)) first.set(sale.customerId, sale.day);
    return first;
  });

  // Yangi mijoz — birinchi xaridi shu davrga to'g'ri kelgani
  function customerRows(state, from, to) {
    const { customers, all } = scan(state, from, to);
    const first = firstVisit(state);
    const rows = [...customers].filter(([id]) => id).map(([id, row]) => ({
      customer: state.customers.get(id), ...measures(row), share: share(row.net, all.net), isNew: first.get(id) >= from, debt: Core.debtOf(state, id),
    })).sort((a, b) => b.net - a.net);
    const group = (list) => ({ people: list.length, count: sum(list, (r) => r.count), net: sum(list, (r) => r.net) });
    const unknown = customers.get(null) || empty();
    return {
      rows, fresh: group(rows.filter((r) => r.isNew && r.count)), regular: group(rows.filter((r) => !r.isNew)),
      unknown: { count: unknown.count, net: unknown.net },
    };
  }

  // Bitta mijozning xaridlari: umumiy raqamlar va eng ko'p olgan tovarlari
  const customerCard = (state, id) => memo(state, `card:${id}`, () => {
    const card = { ...empty(), biggest: 0, visits: new Set(), first: null, last: null, goods: new Map() };
    for (const sale of state.sales.values()) {
      if (sale.customerId !== id) continue;
      card.count += 1;
      card.subtotal += sale.subtotal;
      card.discount += sale.discount;
      card.total += sale.total;
      card.net += sale.total;
      card.units += sum(sale.items, pieces);
      card.biggest = Math.max(card.biggest, sale.total);
      card.visits.add(sale.day);
      card.first = card.first || sale.day;
      card.last = sale.day;
      for (const item of sale.items) {
        const row = rowIn(card.goods, item.productId, () => ({ name: item.name, unit: item.unit, qty: 0, sum: 0 }));
        row.qty = round3(row.qty + item.qty);
        row.sum += item.sum;
      }
    }
    for (const ret of state.returns.values()) if (ret.customerId === id) { card.returned += ret.total; card.net -= ret.total; }
    return { ...measures(card), visits: card.visits.size, goods: [...card.goods.values()].sort((a, b) => b.sum - a.sum) };
  });

  // ---------- Pul ----------

  // Pul oqimi turlar bo'yicha. O'z kassalari orasidagi o'tkazma hisobga olinmaydi.
  function cashFlow(state, from, to) {
    const totals = new Map();
    for (const move of state.cashMoves) {
      if (move.day < from || move.day > to || cashType(state, move.category).group === 'move') continue;
      const row = rowIn(totals, move.category, () => ({ category: move.category, kind: move.kind, label: cashType(state, move.category).label, amount: 0 }));
      row.amount += move.amount;
    }
    const pick = (kind) => [...totals.values()].filter((row) => row.kind === kind && row.amount !== 0).sort((a, b) => b.amount - a.amount);
    const [income, spent] = [pick('in'), pick('out')];
    return { in: income, out: spent, inTotal: sum(income, (r) => r.amount), outTotal: sum(spent, (r) => r.amount) };
  }

  // Oxirgi oylar: savdo, foyda, xarajat. Savdo boshlanmagan oylar ko'rsatilmaydi.
  const months = (state, count, today = Fmt.dayKey()) => memo(state, `months:${count}:${today}`, () => {
    const rows = [];
    let to = today;
    for (let i = 0; i < count; i++) {
      const from = `${to.slice(0, 7)}-01`;
      const { net, profit, expenseTotal, losses, netProfit } = Core.report(state, from, to);
      rows.unshift({ month: from.slice(0, 7), from, to, net, profit, expenses: expenseTotal, losses, netProfit });
      to = Fmt.addDays(from, -1);
    }
    const first = rows.findIndex((row) => row.net || row.expenses || row.losses);
    return first < 0 ? rows.slice(-1) : rows.slice(first);
  });

  // Do'konning hozirgi puli: kassa + ombordagi tovar (kelish narxida) + mijozlar qarzi − yetkazib beruvchilarga qarz
  function worth(state) {
    const kassa = Core.kassaTotal(state);
    const stock = Core.stockSummary(state).cost;
    const debts = Core.totalDebt(state);
    const owed = sum([...state.supplierDebt.values()], (n) => n);
    return { kassa, stock, debts, owed, total: kassa + stock + debts - owed };
  }

  // ---------- Smenalar ----------

  // Har bir smena — kassa ikki marta yopilgan oraliq. Oxirgisi (closing: null) hali ochiq.
  const shifts = (state) => memo(state, 'shifts', () => {
    const start = (opening, since) => ({ closing: null, since, first: null, opening, count: 0, net: 0, in: { cash: 0, card: 0, transfer: 0 }, out: { cash: 0, card: 0, transfer: 0 } });
    const rows = [start(0, null)];
    // Hodisalar vaqt tartibida; bir paytdagi kassa yopilishi o'zining farq va olingan pulidan oldin turadi
    const events = [
      ...[...state.sales.values()].map((sale) => ({ ts: sale.ts, order: 0, sale })),
      ...[...state.returns.values()].map((ret) => ({ ts: ret.ts, order: 0, ret })),
      ...state.cashMoves.filter((move) => !move.closingId).map((move) => ({ ts: move.ts, order: 0, move })),
      ...state.closings.map((closing) => ({ ts: closing.ts, order: 1, closing })),
    ].sort((a, b) => a.ts - b.ts || a.order - b.order);
    for (const { ts, sale, ret, move, closing } of events) {
      const row = rows.at(-1);
      if (closing) {
        row.closing = closing;
        rows.push(start(closing.counted - closing.taken, closing.ts));
        continue;
      }
      row.first = row.first || ts;
      if (sale) { row.count += 1; row.net += sale.total; }
      if (ret) row.net -= ret.total;
      if (move) row[move.kind][move.method] += move.amount;
    }
    return rows;
  });

  return {
    overview, previousRange, series, productRows, categoryRows, slowStock, stockFlow, sellerRows, customerRows, customerCard,
    cashFlow, months, worth, shifts,
  };
})(
  typeof Core === 'object' ? Core : require('./core.js'),
  typeof Fmt === 'object' ? Fmt : require('./format.js'),
);

if (typeof module === 'object') module.exports = Stats;
