// Namuna ma'lumotlar istalgan kuni va istalgan soatda xatosiz yasalishi kerak.

const test = require('node:test');
const assert = require('node:assert/strict');
const Fmt = require('../src/format.js');
const Core = require('../src/core.js');
const Demo = require('../src/demo.js');

test("yilning istalgan kuni va soatida namuna to'g'ri yasaladi", () => {
  for (let i = 0; i < 400; i++) {
    const now = new Date(2026, 0, 1 + i, (i * 7) % 24, (i * 13) % 60).getTime();
    const data = Demo.build(now);
    const state = Core.createState(data);
    const when = new Date(now).toString();

    for (const name of ['sales', 'returns', 'stockMoves', 'cashMoves', 'debtMoves', 'closings']) {
      const list = data[name];
      assert.ok(list.every((r) => r.ts <= now), `${when}: ${name} ichida kelajakdagi yozuv bor`);
      assert.ok(list.every((r, k) => k === 0 || list[k - 1].id < r.id), `${when}: ${name} vaqt tartibida emas`);
    }
    assert.ok([...state.products.keys()].every((id) => Core.stockOf(state, id) >= 0), `${when}: qoldiq manfiy`);
    assert.ok(Core.METHODS.every((m) => state.kassa[m] >= 0), `${when}: kassa manfiy`);

    const today = Fmt.dayKey(now);
    const day = Core.report(state, today, today);
    assert.equal(day.count, 5, when);
    assert.equal(day.kassa.closing.total, Core.kassaTotal(state), when);
    assert.equal(day.debtEnd, Core.totalDebt(state), when);
  }
});
