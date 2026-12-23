'use strict';

const assert = require('node:assert/strict');
const Core = require('../src/core.js');
const Goods = require('../src/goods.js');
const Fmt = require('../src/format.js');

const ops = { ...Core, ...Goods };

// Test uchun kichik do'kon: amalni bajaradi va darhol holatga qo'llaydi.
function shop(start = new Date(2026, 11, 22, 9, 0).getTime()) {
  const state = Core.createState();
  let now = start;
  const run = (op, input, ...rest) => {
    now += 1000;
    const seller = Core.sellerNow(state);
    const result = ops[op](state, input, ...rest, Core.context(now, seller && seller.id));
    Core.apply(state, result.changes);
    return result;
  };
  const nextDay = (days = 1) => { now += 86400000 * days; };
  const setHour = (hour) => { now = new Date(now).setHours(hour, 0, 0, 0); };
  return { state, run, nextDay, setHour, today: () => Fmt.dayKey(now) };
}

function furnished() {
  const s = shop();
  s.chair = s.run('saveProduct', { name: 'Stul', category: 'Stullar', cost: 300000, price: 450000, qty: 10, minQty: 2 }).product;
  s.table = s.run('saveProduct', { name: 'Stol', category: 'Stollar', cost: 1000000, price: 1500000, qty: 3 }).product;
  s.cloth = s.run('saveProduct', { name: 'Mato', unit: 'metr', cost: 40000, price: 65000, qty: 20 }).product;
  s.aziz = s.run('saveCustomer', { name: 'Aziz', phone: '+998 90 555 01 01' }).customer;
  return s;
}

// Xato foydalanuvchiga tushunarli matn bilan chiqishi kerak
const fails = (fn, pattern) => assert.throws(fn, (err) => err instanceof Core.UserError && pattern.test(err.message));

module.exports = { shop, furnished, fails };
