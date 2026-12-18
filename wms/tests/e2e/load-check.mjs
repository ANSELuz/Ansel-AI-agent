// TEST ONLY. Load check for one shop: about 400 products, 20 places (rows), a steady flow of receipts and dispatches.
// It creates a fresh database, loads the master data through the same functions the app uses, then posts documents
// one at a time through public.post_stock_document, and times the reads the screens make.
//   node load-check.mjs                          (2000 documents of 10 lines)
//   LOAD_DOCS=20000 LOAD_LINES=10 node load-check.mjs
//   KEEP_DB=1 node load-check.mjs                keep the database for inspection
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createTestDb, dropTestDb, TEST_USERS } from './setup-db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const wmsRoot = path.resolve(here, '..', '..');
const DOCS = Number(process.env.LOAD_DOCS || 2000);
const LINES = Number(process.env.LOAD_LINES || 10);
const PRODUCTS = 400;
const PLACES = 20;

const ms = (t0) => performance.now() - t0;
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const rnd = (n) => Math.floor(Math.random() * n);

const { name, dbConfig } = await createTestDb(wmsRoot);
const db = new pg.Client(dbConfig);
await db.connect();
const admin = TEST_USERS[0];
let failed = false;

try {
  // The posting functions read the caller from the JWT, as they do behind Supabase.
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: admin.id, role: 'authenticated' })]);

  await db.query(`select public.save_warehouse(null, null, $1::jsonb)`, [JSON.stringify({ code: 'M1', name: 'Asosiy sklad', active: true })]);
  const wh = (await db.query(`select id from public.warehouses where code = 'M1'`)).rows[0].id;
  for (let i = 1; i <= PLACES; i++) {
    await db.query(`select public.save_location(null, null, $1::jsonb)`,
      [JSON.stringify({ warehouse_id: wh, code: `R-${String(i).padStart(2, '0')}`, name: '', active: true })]);
  }
  for (let i = 1; i <= PRODUCTS; i++) {
    await db.query(`select public.save_product(null, null, $1::jsonb)`, [JSON.stringify({
      sku: `P${String(i).padStart(4, '0')}`, name: `Tovar ${i}`, unit_code: 'dona', min_stock: 5,
      cost_price: 0, sale_price: 0, description: '', active: true })]);
  }
  const prods = (await db.query(`select id from public.products order by sku`)).rows.map((r) => r.id);
  const places = (await db.query(`select id from public.locations order by code`)).rows.map((r) => r.id);

  const post = (type, lines) => db.query(
    `select public.post_stock_document($1, $2, $3::jsonb, null, '', '')`, [type, randomUUID(), JSON.stringify(lines)]);

  // Opening stock: one receipt per place, with every product.
  let t0 = performance.now();
  // A document takes at most 200 lines, so the products of each place are split into parts of 200.
  let openingDocs = 0;
  for (const pl of places) {
    for (let from = 0; from < prods.length; from += 200) {
      await post('receipt', prods.slice(from, from + 200).map((p) => ({ product_id: p, location_id: pl, qty: 500 })));
      openingDocs++;
    }
  }
  console.log(`opening stock: ${openingDocs} receipts (up to 200 lines each), ${(ms(t0) / 1000).toFixed(1)} s`);

  // The working day: receipts and dispatches of LINES lines each, one document at a time.
  const lat = [];
  const t1 = performance.now();
  let lineCount = 0;
  for (let d = 0; d < DOCS; d++) {
    const type = Math.random() < 0.4 ? 'dispatch' : 'receipt';
    const seen = new Set();
    const lines = [];
    while (lines.length < LINES) {
      const p = prods[rnd(prods.length)];
      const l = places[rnd(places.length)];
      if (seen.has(p + l)) continue;
      seen.add(p + l);
      lines.push({ product_id: p, location_id: l, qty: 1 + rnd(5) });
    }
    const t = performance.now();
    await post(type, lines);
    lat.push(ms(t));
    lineCount += lines.length;
  }
  const total = ms(t1);
  console.log(`documents: ${DOCS} x ${LINES} lines = ${lineCount} lines, ${(total / 1000).toFixed(1)} s in total`);
  console.log(`posting one document: avg ${(lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(1)} ms, ` +
    `p50 ${pct(lat, 0.5).toFixed(1)} ms, p95 ${pct(lat, 0.95).toFixed(1)} ms, max ${Math.max(...lat).toFixed(1)} ms`);

  // The reads the screens make. Stock is read in pages of 1000, as the app does.
  t0 = performance.now();
  let stockRows = 0;
  for (let off = 0; ; off += 1000) {
    const r = await db.query(`select * from public.v_stock order by product_id, location_id limit 1000 offset $1`, [off]);
    stockRows += r.rowCount;
    if (r.rowCount < 1000) break;
  }
  console.log(`stock list (${stockRows} rows, pages of 1000): ${ms(t0).toFixed(0)} ms`);

  t0 = performance.now();
  const docs = await db.query(`select * from public.v_documents order by created_at desc limit 200`);
  console.log(`latest 200 documents: ${ms(t0).toFixed(0)} ms (${docs.rowCount} rows)`);

  t0 = performance.now();
  await db.query(`select * from public.v_transactions where document_id = (select id from public.stock_documents order by created_at desc limit 1)`);
  console.log(`one document's lines: ${ms(t0).toFixed(0)} ms`);

  t0 = performance.now();
  const integrity = await db.query(`select * from public.check_stock_integrity()`);
  console.log(`balance check over the whole ledger (Settings > Tekshirish): ${ms(t0).toFixed(0)} ms, mismatches ${integrity.rowCount}`);
  failed = integrity.rowCount !== 0;

  // Analytics (migration 0006) reads the same ledger. Every document here is from today, so the window holds all of it.
  t0 = performance.now();
  const an30 = await db.query(`select * from public.stock_analytics(30, 30, null)`);
  console.log(`analytics, 30-day window (${an30.rowCount} products): ${ms(t0).toFixed(0)} ms`);
  t0 = performance.now();
  await db.query(`select * from public.stock_analytics(90, 30, null)`);
  console.log(`analytics, 90-day window: ${ms(t0).toFixed(0)} ms`);

  const size = await db.query(`select pg_size_pretty(pg_total_relation_size('public.stock_transactions')) as size,
    (select count(*) from public.stock_transactions)::int as n`);
  console.log(`ledger: ${size.rows[0].n} lines, ${size.rows[0].size} on disk`);
} finally {
  await db.end();
  if (!process.env.KEEP_DB) await dropTestDb(name);
}
if (failed) { console.log('FAILED: balances do not match the ledger'); process.exit(1); }
console.log('load check finished');
