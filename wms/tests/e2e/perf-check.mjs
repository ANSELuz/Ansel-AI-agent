// TEST ONLY. UI timing check. It seeds a database with a shop's volume (products, photos, places, stock and a working
// history), opens the real app in Chromium on a computer and on a phone with a 4G-like connection, and measures how long
// each main screen takes to be ready: its route is shown, its text has loaded and no request is still running. It also
// counts the Supabase calls and the bytes each screen downloads.
//   node perf-check.mjs                                  (1500 products, 300 with photos, 12 places, 300 documents)
//   PRODUCTS=5000 PHOTOS=800 DOCS=1000 node perf-check.mjs
//   LABEL=after node perf-check.mjs                      (writes .perf/perf-after.json, for comparison)
//   KEEP_DB=1 node perf-check.mjs                        keep the database for inspection
// Bytes are the sizes on the wire before any compression; GitHub Pages compresses the JavaScript and CSS files.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { startGateway } from './gateway.mjs';
import { createTestDb, dropTestDb, TEST_USERS } from './setup-db.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const wmsRoot = path.resolve(here, '..', '..');
const appDir = process.env.APP_DIR ? path.resolve(process.env.APP_DIR) : path.join(wmsRoot, 'app');
const headersFile = process.env.HEADERS_FILE ? path.resolve(process.env.HEADERS_FILE) : path.join(wmsRoot, 'app', '_headers');
const OUT = process.env.OUT || path.join(here, '.perf');
const LABEL = process.env.LABEL || 'run';
const PRODUCTS = Number(process.env.PRODUCTS || 1500);
const PHOTOS = Math.min(Number(process.env.PHOTOS || 300), PRODUCTS);
const PLACES = Number(process.env.PLACES || 12);
const DOCS = Number(process.env.DOCS || 300);
const ADMIN = TEST_USERS[0];
const MANAGER = TEST_USERS.find((u) => u.role === 'manager');

const PROFILES = [
  { name: 'kompyuter', viewport: { width: 1280, height: 860 }, dsf: 1 },
  // About 8 Mbit/s down and 100 ms of latency: a good mobile connection.
  { name: 'telefon 4G', viewport: { width: 390, height: 844 }, mobile: true, dsf: 2,
    throttle: { latency: 100, download: 1000 * 1024, upload: 500 * 1024 } },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The seeding calls the same functions as the app, as the administrator.
async function asAdmin(dbConfig, fn) {
  const db = new pg.Client(dbConfig);
  await db.connect();
  try {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: ADMIN.id, role: 'authenticated' })]);
    return await fn(db);
  } finally {
    await db.end();
  }
}

// Photos are real JPEG pictures, made in the browser and compressed to fit the database limit (260 000 characters).
async function makePhotos(browser, count) {
  const page = await browser.newPage();
  const urls = await page.evaluate((n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 600;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 800, 600);
      grad.addColorStop(0, `hsl(${(i * 37) % 360} 60% 65%)`);
      grad.addColorStop(1, `hsl(${(i * 73 + 120) % 360} 55% 35%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 800, 600);
      let s = i + 1;
      const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      for (let k = 0; k < 160; k++) {
        g.fillStyle = `hsla(${Math.floor(rnd() * 360)} 50% 50% / 0.45)`;
        g.fillRect(rnd() * 800, rnd() * 600, 20 + rnd() * 160, 20 + rnd() * 120);
      }
      let url = '';
      for (const quality of [0.8, 0.6, 0.4, 0.25]) {
        url = c.toDataURL('image/jpeg', quality);
        if (url.length <= 260000) break;
      }
      out.push(url);
    }
    return out;
  }, count);
  await page.close();
  return urls;
}

// Fills the database: a warehouse with places, the products, their photos, the opening stock and a working history.
async function seed(dbConfig, photos) {
  return asAdmin(dbConfig, async (db) => {
    await db.query(`select public.save_warehouse(null, null, $1::jsonb)`, [JSON.stringify({ code: 'M1', name: 'Asosiy sklad', active: true })]);
    const wh = (await db.query(`select id from public.warehouses where code = 'M1'`)).rows[0].id;
    for (let i = 1; i <= PLACES; i++) {
      await db.query(`select public.save_location(null, null, $1::jsonb)`,
        [JSON.stringify({ warehouse_id: wh, code: `R-${String(i).padStart(2, '0')}`, name: '', active: true })]);
    }
    for (let i = 1; i <= PRODUCTS; i++) {
      await db.query(`select public.save_product(null, null, $1::jsonb)`, [JSON.stringify({
        sku: `P${String(i).padStart(5, '0')}`, name: `Tovar ${i}`, unit_code: 'dona', min_stock: 5,
        cost_price: 1000 * (1 + (i % 50)), sale_price: 1500 * (1 + (i % 50)), description: `Tavsif ${i}`, active: true })]);
    }
    const prods = (await db.query(`select id from public.products order by sku`)).rows.map((r) => r.id);
    const places = (await db.query(`select id from public.locations order by code`)).rows.map((r) => r.id);
    for (let i = 0; i < photos.length; i++) {
      await db.query(`select public.set_product_photo($1, $2)`, [prods[i], photos[i]]);
    }
    const post = (type, lines) => db.query(`select public.post_stock_document($1, $2, $3::jsonb, null, '', '')`,
      [type, randomUUID(), JSON.stringify(lines)]);
    // Opening stock: every product in every place; a document takes at most 200 lines.
    for (const pl of places) {
      for (let from = 0; from < prods.length; from += 200) {
        await post('receipt', prods.slice(from, from + 200).map((p) => ({ product_id: p, location_id: pl, qty: 500 })));
      }
    }
    // The working days: receipts and dispatches of 10 lines each.
    for (let d = 0; d < DOCS; d++) {
      const lines = Array.from({ length: 10 }, (_, k) => ({
        product_id: prods[(d * 10 + k * 37) % prods.length], location_id: places[(d + k) % places.length], qty: 1 + ((d + k) % 3) }));
      await post(d % 2 ? 'receipt' : 'dispatch', lines);
    }
    return prods;
  });
}

// One phone or computer: opens the app, logs in and measures each screen.
async function openProfile(browser, gw, profile, productId) {
  const ctx = await browser.newContext({
    viewport: profile.viewport, isMobile: !!profile.mobile, hasTouch: !!profile.mobile,
    deviceScaleFactor: profile.dsf, locale: 'uz-UZ',
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  if (profile.throttle) {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: profile.throttle.latency,
      downloadThroughput: profile.throttle.download, uploadThroughput: profile.throttle.upload });
  }
  const reqs = new Map();
  const net = { bytes: 0, rest: 0, restBytes: 0, inflight: 0, assetBytes: 0 };
  cdp.on('Network.requestWillBeSent', (e) => {
    const rest = e.request.url.includes('/rest/v1/');
    reqs.set(e.requestId, { rest, type: e.type, open: true });
    if (rest) { net.inflight += 1; net.rest += 1; }
  });
  const finish = (e, failed) => {
    const r = reqs.get(e.requestId);
    if (!r || !r.open) return;
    r.open = false;
    if (r.rest) net.inflight -= 1;
    if (failed) return;
    const n = e.encodedDataLength || 0;
    net.bytes += n;
    if (r.rest) net.restBytes += n;
    if (r.type === 'Script' || r.type === 'Stylesheet') net.assetBytes += n;
  };
  cdp.on('Network.loadingFinished', (e) => finish(e, false));
  cdp.on('Network.loadingFailed', (e) => finish(e, true));

  const snap = () => ({ bytes: net.bytes, rest: net.rest, restBytes: net.restBytes, assetBytes: net.assetBytes });
  // Returns when no Supabase call has been running for 300 ms.
  const quiet = async () => {
    const t0 = Date.now();
    let calm = null;
    while (Date.now() - t0 < 120000) {
      if (net.inflight === 0) {
        calm ??= Date.now();
        if (Date.now() - calm >= 300) return;
      } else {
        calm = null;
      }
      await sleep(20);
    }
    throw new Error('requests did not finish within two minutes');
  };

  const results = [];
  // Runs act(), then waits until the route is on show, its text has loaded and the requests have finished.
  const screen = async (name, route, act) => {
    const s0 = snap();
    const t0 = Date.now();
    await act();
    await page.waitForFunction((r) => {
      const v = document.getElementById('view');
      return !!v && v.dataset.route === r && !(v.textContent || '').includes('Yuklanmoqda');
    }, route, { timeout: 120000 });
    await quiet();
    const ms = Date.now() - t0;
    const s1 = snap();
    results.push({ screen: name, ms, rest: s1.rest - s0.rest,
      restKb: Math.round((s1.restBytes - s0.restBytes) / 1024), kb: Math.round((s1.bytes - s0.bytes) / 1024) });
  };
  const hash = (h) => () => page.evaluate((x) => { location.hash = x; }, h);

  // The first screen: the login form, and the files the browser loads for it.
  const t0 = Date.now();
  await page.goto(gw.url + '/');
  await page.waitForSelector('[data-test=email]', { timeout: 120000 });
  const loginFormMs = Date.now() - t0;
  await quiet();
  const coldAssetKb = Math.round(net.assetBytes / 1024);
  const coldAllKb = Math.round(net.bytes / 1024);

  await page.fill('[data-test=email]', MANAGER.email);
  await page.fill('[data-test=password]', MANAGER.password);
  await screen('Kirish → Qatorlar', 'rows', () => page.click('[data-test=login]'));
  await screen('Ostatka', 'stock', hash('#/stock'));
  await screen('Katalog', 'products', hash('#/products'));
  await screen('Tovar kartochkasi', 'product', hash(`#/product/${encodeURIComponent(productId)}`));
  await screen('Tarix', 'history', hash('#/history'));
  await screen('Haftalik hisobot', 'weekly', hash('#/weekly'));
  await screen('Server hajmi', 'server', hash('#/server'));
  await screen('Katalog (qayta)', 'products', hash('#/products'));
  await screen('Qatorlar (qayta)', 'rows', hash('#/rows'));

  await ctx.close();
  return { loginFormMs, coldAssetKb, coldAllKb, screens: results, errors };
}

const { name, dbConfig } = await createTestDb(wmsRoot);
let browser;
let gw;
try {
  browser = await chromium.launch();
  const photos = await makePhotos(browser, PHOTOS);
  const prods = await seed(dbConfig, photos);
  gw = await startGateway({ dbConfig, appDir, headersFile, users: TEST_USERS });

  const report = { label: LABEL, when: new Date().toISOString(), params: { PRODUCTS, PHOTOS, PLACES, DOCS }, profiles: [] };
  for (const profile of PROFILES) {
    const r = await openProfile(browser, gw, profile, prods[0]);
    report.profiles.push({ profile: profile.name, ...r });
    console.log(`\n${profile.name}: login form ${r.loginFormMs} ms; JS and CSS ${r.coldAssetKb} KB; all files ${r.coldAllKb} KB`);
    console.log(`  ${'screen'.padEnd(20)} ${'time'.padStart(8)} ${'calls'.padStart(6)} ${'data KB'.padStart(9)} ${'all KB'.padStart(9)}`);
    for (const s of r.screens) {
      console.log(`  ${s.screen.padEnd(20)} ${`${s.ms} ms`.padStart(8)} ${String(s.rest).padStart(6)} ${String(s.restKb).padStart(9)} ${String(s.kb).padStart(9)}`);
    }
    if (r.errors.length) console.log(`  errors (${r.errors.length}):\n    ${r.errors.slice(0, 5).join('\n    ')}`);
  }
  mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `perf-${LABEL}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(`\nwritten: ${file}`);
} finally {
  if (browser) await browser.close();
  if (gw) await gw.close();
  if (!process.env.KEEP_DB) await dropTestDb(name);
}
