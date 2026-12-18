// TEST ONLY. End-to-end run: a fresh database, the test gateway, the real app in Chromium, and API-level security checks.
//   node run.mjs                 (from wms/tests/e2e, after npm install)
//   KEEP_DB=1 node run.mjs       keep the database for inspection
// Requires a local PostgreSQL (PGHOST, PGPORT, PGUSER; defaults in setup-db.mjs) and Playwright with Chromium.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { startGateway, sign } from './gateway.mjs';
import { createTestDb, dropTestDb, TEST_USERS } from './setup-db.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const wmsRoot = path.resolve(here, '..', '..');
// APP_DIR tests another copy of the app, e.g. the files extracted from the APK's assets/app folder.
const appDir = process.env.APP_DIR ? path.resolve(process.env.APP_DIR) : path.join(wmsRoot, 'app');
// HEADERS_FILE lets a run use no server headers, so only the CSP inside index.html applies (as in the APK).
const headersFile = process.env.HEADERS_FILE ? path.resolve(process.env.HEADERS_FILE) : path.join(wmsRoot, 'app', '_headers');
const shots = process.env.SHOTS || path.join(here, '.shots');
mkdirSync(shots, { recursive: true });

const results = [];
const failures = [];
const userByEmail = (email) => TEST_USERS.find((u) => u.email === email);

async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push(false);
    failures.push(name);
    console.log(`FAIL  ${name}\n      ${String(e.message).split('\n').slice(0, 5).join('\n      ')}`);
  }
}

function expect(cond, message) {
  if (!cond) throw new Error(message);
}

const sessions = [];
let gw;
let gwSetup;
let db;

async function watch(page, errors, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`[${label}] console: ${m.text()}`);
  });
  // Expected 4xx answers from the API are fine; a missing app file (404) or a server error is not.
  page.on('response', (r) => {
    const u = r.url();
    const isApi = u.includes('/rest/v1/') || u.includes('/auth/v1/') || u.endsWith('/favicon.ico');
    if (r.status() >= 404 && !isApi) errors.push(`[${label}] HTTP ${r.status()} ${u}`);
    if (r.status() >= 500) errors.push(`[${label}] HTTP ${r.status()} ${u}`);
  });
}

async function openAs(browser, email, password, opts = {}) {
  const ctx = await browser.newContext({
    viewport: opts.viewport || { width: 1280, height: 860 },
    isMobile: !!opts.isMobile,
    hasTouch: !!opts.isMobile,
    deviceScaleFactor: opts.dsf || 1,
    locale: 'uz-UZ',
  });
  // initScript runs before the app loads (used to imitate the native shell's plugins).
  if (opts.initScript) await ctx.addInitScript(opts.initScript);
  const page = await ctx.newPage();
  const errors = [];
  sessions.push({ email, errors });
  await watch(page, errors, email);
  await page.goto(gw.url + '/');
  await page.waitForSelector('[data-test=email]');
  await page.fill('[data-test=email]', email);
  await page.fill('[data-test=password]', password ?? userByEmail(email).password);
  await page.click('[data-test=login]');
  await page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  return { ctx, page, errors };
}

// Opens a page by its route and waits until the app has drawn it (the view carries the route it shows).
async function go(page, route, heading) {
  await page.evaluate((r) => { location.hash = '#/' + r; }, route);
  await page.waitForFunction(([id, h]) => {
    const v = document.getElementById('view');
    return v?.dataset.route === id && (v.textContent || '').includes(h);
  }, [route, heading], { timeout: 15000 });
}

// The side menu: opened by the ☰ button; closed it is hidden (not just moved off the screen).
async function openMenu(page) {
  if (!(await page.isVisible('#nav'))) await page.click('#menuBtn');
  await page.waitForSelector('#nav.open');
}

// Submits the open dialog and waits for it to close; if it stays open, the message the app shows is the reason.
async function finishDialog(page) {
  await page.click('#dlg button[type=submit]');
  try {
    await page.waitForSelector('#dlg:not([open])', { state: 'attached', timeout: 8000 });
  } catch (e) {
    const msg = (await page.textContent('#dlg [role=alert]').catch(() => '')) || '';
    throw new Error(`the dialog stayed open${msg ? `: ${msg}` : ''}`);
  }
}

async function navHidden(page) {
  await page.waitForFunction(() => getComputedStyle(document.getElementById('nav')).visibility === 'hidden', null, { timeout: 5000 });
}

async function waitText(page, selector, re, timeout = 10000) {
  await page.waitForFunction(([s, src]) => {
    const e = document.querySelector(s);
    return !!e && new RegExp(src).test(e.textContent || '');
  }, [selector, re.source], { timeout });
}

async function clearToast(page) {
  await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
}

async function scan(page, code) {
  await page.fill('[data-test=barcode]', code);
  await page.press('[data-test=barcode]', 'Enter');
  await page.waitForFunction(() => {
    const s = document.querySelector('select[data-test=line-product]');
    return !!s && !!s.value;
  }, null, { timeout: 5000 });
}

async function submitDoc(page, expectToast) {
  await clearToast(page);
  await page.click('[data-test=submit-doc]');
  await waitText(page, '#toast', expectToast);
}

async function dbStock(loc, sku = 'TEST-1') {
  const r = await db.query(
    `select coalesce(sum(b.qty), 0) as q from stock_balances b
       join products p on p.id = b.product_id join locations l on l.id = b.location_id
      where p.sku = $1 and l.code = $2`, [sku, loc]);
  return Number(r.rows[0].q);
}

async function waitDb(fn, expected, label, timeout = 10000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    last = await fn();
    if (last === expected) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${label}: expected ${expected}, got ${last}`);
}

// Reads the entries of a zip written without compression (the app writes .xlsx this way) and returns them by name.
function readStoredZip(buf) {
  const out = {};
  let i = 0;
  while (i + 30 <= buf.length && buf.readUInt32LE(i) === 0x04034b50) {
    const method = buf.readUInt16LE(i + 8);
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const name = buf.toString('utf8', i + 30, i + 30 + nameLen);
    const start = i + 30 + nameLen + extraLen;
    if (method !== 0) throw new Error(`entry ${name} is compressed (method ${method})`);
    out[name] = buf.subarray(start, start + size);
    i = start + size;
  }
  return out;
}

async function main() {
  const { name, dbConfig } = await createTestDb(wmsRoot);
  db = new pg.Pool({ ...dbConfig, max: 2 });
  let browser;
  try {
    gw = await startGateway({ dbConfig, appDir, headersFile, users: TEST_USERS });
    // gwSetup is started in section 1b (served without the test config).
    console.log(`database ${name}, gateway ${gw.url}\n`);
    browser = await chromium.launch();

    // ---------- 1. authentication ----------
    await check('pending (inactive) account sees the blocked screen, not the app', async () => {
      const ctx = await browser.newContext({ locale: 'uz-UZ' });
      const page = await ctx.newPage();
      await page.goto(gw.url + '/');
      await page.waitForSelector('[data-test=email]');
      await page.fill('[data-test=email]', 'pending@test.local');
      await page.fill('[data-test=password]', userByEmail('pending@test.local').password);
      await page.click('[data-test=login]');
      await waitText(page, '#boot', /Hisob faollashtirilmagan/);
      expect(await page.isHidden('#app'), 'app must stay hidden for an inactive account');
      await ctx.close();
    });

    await check('wrong password is refused with a clear message', async () => {
      const ctx = await browser.newContext({ locale: 'uz-UZ' });
      const page = await ctx.newPage();
      await page.goto(gw.url + '/');
      await page.waitForSelector('[data-test=email]');
      await page.fill('[data-test=email]', 'admin@test.local');
      await page.fill('[data-test=password]', 'wrong-password');
      await page.click('[data-test=login]');
      await waitText(page, '#boot [role=alert]', /noto/);
      await ctx.close();
    });

    // ---------- 1b. first launch: the app asks for the project URL and anon key (no test config here) ----------
    gwSetup = await startGateway({ dbConfig, appDir, headersFile, users: TEST_USERS, overrideConfig: false });
    const setupErrors = [];
    sessions.push({ email: 'setup-screen', errors: setupErrors });
    const nowSec = Math.floor(Date.now() / 1000);
    const serviceKey = sign({ role: 'service_role', iss: 'wms-e2e', iat: nowSec, exp: nowSec + 3600 });
    const setupUrl = (page) => page.fill('[data-test=setup-url]', gwSetup.url);
    const stored = (page) => page.evaluate(() => localStorage.getItem('wms.connection'));

    const setupCtx = await browser.newContext({ locale: 'uz-UZ' });
    const setupPage = await setupCtx.newPage();
    await watch(setupPage, setupErrors, 'setup-screen');

    await check('first launch shows the setup form, not the sign-in form', async () => {
      await setupPage.goto(gwSetup.url + '/');
      await setupPage.waitForSelector('[data-test=setup-url]');
      expect(await setupPage.locator('[data-test=email]').count() === 0, 'sign-in must not be shown before the settings are saved');
    });

    await check('a plain http address on a public host is refused, nothing is stored', async () => {
      await setupPage.fill('[data-test=setup-url]', 'http://example.com');
      await setupPage.fill('[data-test=setup-key]', gwSetup.anonKey);
      await setupPage.click('[data-test=setup-save]');
      await waitText(setupPage, 'form.dlgform', /https:\/\/ bilan/);
      expect(await stored(setupPage) === null, 'a refused address must not be stored');
    });

    await check('a server-only (service_role) key is refused, the message says so, nothing is stored', async () => {
      await setupUrl(setupPage);
      await setupPage.fill('[data-test=setup-key]', serviceKey);
      await setupPage.click('[data-test=setup-save]');
      await waitText(setupPage, 'form.dlgform', /maxfiy/);
      expect(await stored(setupPage) === null, 'a secret key must never be stored on the device');
    });

    await check('valid project URL and anon key are saved; the app restarts at sign-in; Realtime off as chosen', async () => {
      await setupUrl(setupPage);
      await setupPage.fill('[data-test=setup-key]', gwSetup.anonKey);
      await setupPage.uncheck('[data-test=setup-realtime]');
      await setupPage.click('[data-test=setup-save]');
      await setupPage.waitForSelector('[data-test=email]', { timeout: 15000 });
      const saved = JSON.parse(await stored(setupPage));
      expect(saved.supabaseUrl === gwSetup.url && saved.supabaseAnonKey === gwSetup.anonKey && saved.realtime === false,
        `unexpected stored settings: ${JSON.stringify(saved)}`);
    });

    await check('server settings reopen with the saved values and can be cancelled', async () => {
      await setupPage.click('[data-test=server-settings]');
      await setupPage.waitForSelector('[data-test=setup-url]');
      expect(await setupPage.inputValue('[data-test=setup-url]') === gwSetup.url, 'the saved address must be shown');
      expect(await setupPage.isChecked('[data-test=setup-realtime]') === false, 'the Realtime choice must be shown');
      await setupPage.click('text=Bekor qilish');
      await setupPage.waitForSelector('[data-test=email]');
    });

    await check('admin signs in through the saved connection', async () => {
      await setupPage.fill('[data-test=email]', 'admin@test.local');
      await setupPage.fill('[data-test=password]', userByEmail('admin@test.local').password);
      await setupPage.click('[data-test=login]');
      await setupPage.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await waitText(setupPage, '#whoRole', /Administrator/);
    });
    await setupCtx.close();

    await check('a service_role key planted in storage is ignored: the setup form is shown and does not reveal it', async () => {
      const ctx = await browser.newContext({ locale: 'uz-UZ' });
      const page = await ctx.newPage();
      await watch(page, setupErrors, 'setup-tampered');
      await page.goto(gwSetup.url + '/');
      await page.evaluate(([k, v]) => localStorage.setItem(k, v),
        ['wms.connection', JSON.stringify({ supabaseUrl: gwSetup.url, supabaseAnonKey: serviceKey, realtime: true })]);
      await page.reload();
      await page.waitForSelector('[data-test=setup-url]');
      expect(await page.locator('[data-test=email]').count() === 0, 'sign-in must not be shown for a refused stored key');
      expect(await page.inputValue('[data-test=setup-key]') === '', 'the stored secret key must not be shown in the form');
      await ctx.close();
    });

    const admin = await openAs(browser, 'admin@test.local');
    await check('admin signs in, sees the role and all admin menu items', async () => {
      await waitText(admin.page, '#whoRole', /Administrator/);
      const nav = await admin.page.textContent('#nav');
      expect(/Foydalanuvchilar/.test(nav) && /Faollik jurnali/.test(nav), `admin nav incomplete: ${nav}`);
    });

    await check('session survives a page reload (persisted sign-in)', async () => {
      await admin.page.reload();
      await admin.page.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    });

    await check('the server is unreachable when the app opens: the server line is shown; the app enters by itself when the server answers, or at once when the phone is back online', async () => {
      let down = false;
      let dropped = 0;
      await admin.page.route('**/rest/v1/profiles**', (route) => {
        if (!down) return route.continue();
        dropped += 1;
        return route.abort('failed');
      });
      try {
        // Phase 1: the server answers again; the app retries by itself (2, 4, 8 s ... 30 s).
        down = true;
        await admin.page.reload();
        await admin.page.waitForSelector('[data-test=server-line]', { timeout: 15000 });
        down = false;
        await admin.page.waitForSelector('#app:not([hidden])', { timeout: 45000 });
        // Phase 2: the phone reports that it is back online; the app enters at once.
        down = true;
        await admin.page.reload();
        await admin.page.waitForSelector('[data-test=server-line]', { timeout: 15000 });
        down = false;
        await admin.page.evaluate(() => window.dispatchEvent(new Event('online')));
        await admin.page.waitForSelector('#app:not([hidden])', { timeout: 10000 });
      } finally {
        down = false;
        await admin.page.unroute('**/rest/v1/profiles**');
      }
      expect(dropped > 0, 'no profile request was dropped, so the check proved nothing');
    });

    // ---------- 2. master data by admin ----------
    const A = admin.page;
    await check('admin creates warehouse M1', async () => {
      await go(A, 'locations', 'Skladlar');
      await A.click('button:has-text("+ Yangi sklad")');
      await A.waitForSelector('#dlg[open] input[name=code]');
      await A.fill('#dlg input[name=code]', 'M1');
      await A.fill('#dlg input[name=name]', 'Asosiy sklad');
      await A.click('#dlg button[type=submit]');
      await A.waitForSelector('#view td:has-text("M1")');
    });

    await check('admin creates storage locations A-01 and A-02', async () => {
      for (const [code, nm] of [['A-01', 'Qator A, 1-rafa'], ['A-02', 'Qator A, 2-rafa']]) {
        await A.click('button:has-text("+ Yangi joy")');
        await A.waitForSelector('#dlg[open] input[name=code]');
        await A.fill('#dlg input[name=code]', code);
        await A.fill('#dlg input[name=name]', nm);
        await A.click('#dlg button[type=submit]');
        await A.waitForSelector(`#view td:has-text("${code}")`);
      }
    });

    await check('admin creates a product: SKU is stored in upper case, barcode kept', async () => {
      await go(A, 'products', 'Katalog');
      await A.click('button:has-text("+ Yangi tovar")');
      await A.waitForSelector('#dlg[open] input[name=sku]');
      await A.fill('#dlg input[name=sku]', 'test-1');
      await A.fill('#dlg input[name=barcode]', '4600000000011');
      await A.fill('#dlg input[name=name]', 'Test tovar');
      await A.fill('#dlg input[name=min_stock]', '5');
      await A.fill('#dlg input[name=cost_price]', '1000');
      await A.fill('#dlg input[name=sale_price]', '1500');
      await A.click('#dlg button[type=submit]');
      await A.waitForSelector('#view [data-test=product-card]:has-text("TEST-1")');
      expect(/4600000000011/.test(await A.textContent('#view')), 'barcode not shown in list');
    });

    await check('duplicate SKU is refused with a clear message', async () => {
      await A.click('button:has-text("+ Yangi tovar")');
      await A.waitForSelector('#dlg[open] input[name=sku]');
      await A.fill('#dlg input[name=sku]', 'TEST-1');
      await A.fill('#dlg input[name=name]', 'Dublikat');
      await A.click('#dlg button[type=submit]');
      await waitText(A, '#dlg [role=alert]', /allaqachon mavjud/);
      await A.click('#dlg button:has-text("Bekor qilish")');
    });

    await check('admin adds a supplier', async () => {
      await go(A, 'partners', 'Hamkorlar');
      await A.click('button:text-is("+ Yangi")');
      await A.waitForSelector('#dlg[open] input[name=code]');
      await A.fill('#dlg input[name=code]', 'SUP-1');
      await A.fill('#dlg input[name=name]', "Test ta'minotchi");
      await A.click('#dlg button[type=submit]');
      await A.waitForSelector('#view td:has-text("SUP-1")');
    });

    // ---------- 3. operator: receiving, dispatch, transfer ----------
    const op = await openAs(browser, 'operator@test.local');
    const O = op.page;
    await check('operator cannot create or edit products (no write controls)', async () => {
      await go(O, 'products', 'Katalog');
      expect(await O.locator('button:has-text("+ Yangi tovar")').count() === 0, 'new-product button visible to operator');
      expect(await O.locator('button:has-text("Tahrirlash")').count() === 0, 'edit buttons visible to operator');
    });

    await check('receipt of 10 from a supplier, scanned by barcode, is stored and ledgered', async () => {
      await go(O, 'receive', 'Kirim — tovar');
      await scan(O, '4600000000011');
      await O.selectOption('select[aria-label="1-qator joy"]', { index: 1 });
      await O.fill('[data-test=line-qty]', '10');
      await O.selectOption('select[name=partner_id]', { index: 1 });
      await O.fill('[data-test=reference]', 'FAK-1');
      await submitDoc(O, /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-01'), 10, 'A-01 after receipt');
    });

    await check('row A-01: "Olish" takes 4 of TEST-1 out; the stock goes to 6 and the document is a dispatch', async () => {
      await go(O, 'locations', 'Skladlar');
      await O.locator('tr', { hasText: 'M1' }).locator('[data-test=open-warehouse]').click();
      await waitText(O, '#view h1', /Sklad: Asosiy sklad/);
      await O.locator('tr', { hasText: 'A-01' }).locator('[data-test=open-row]').click();
      await waitText(O, '[data-test=row-panel]', /A-01/);
      await O.locator('[data-test=row-panel] tr', { hasText: 'TEST-1' }).locator('[data-test=take-from-row]').click();
      await O.waitForSelector('#dlg[open] [data-test=take-qty]');
      await O.fill('#dlg [data-test=take-qty]', '4');
      await clearToast(O);
      await O.click('#dlg button[type=submit]');
      await waitText(O, '#toast', /Saqlandi: CHQ-/);
      await waitDb(() => dbStock('A-01'), 6, 'A-01 after taking 4 from the row');
    });

    await check('row A-01: taking more than the row holds is refused in the dialog, nothing changes', async () => {
      await waitText(O, '[data-test=row-panel]', /A-01/);
      await O.locator('[data-test=row-panel] tr', { hasText: 'TEST-1' }).locator('[data-test=take-from-row]').click();
      await O.waitForSelector('#dlg[open] [data-test=take-qty]');
      await waitText(O, '#dlg [data-test=take-available]', /6 dona/);
      await O.fill('#dlg [data-test=take-qty]', '100');
      await O.click('#dlg button[type=submit]');
      await waitText(O, '#dlg [role=alert]', /Joyda faqat 6 dona bor/);
      await O.click('#dlg button:has-text("Bekor qilish")');
      await waitDb(() => dbStock('A-01'), 6, 'A-01 after refused take');
    });

    await check('double click on save creates one document (no duplicate posting)', async () => {
      await go(O, 'receive', 'Kirim — tovar');
      await scan(O, '4600000000011');
      await O.selectOption('select[aria-label="1-qator joy"]', { index: 1 });
      await O.fill('[data-test=line-qty]', '3');
      await O.fill('[data-test=reference]', 'DBL-1');
      await clearToast(O);
      await O.$eval('[data-test=submit-doc]', (b) => { b.click(); b.click(); });
      await waitText(O, '#toast', /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-01'), 9, 'A-01 after double-click receipt');
      const n = await db.query("select count(*)::int as n from stock_documents where reference = 'DBL-1'");
      expect(n.rows[0].n === 1, `documents with reference DBL-1: ${n.rows[0].n}`);
    });

    await check("transfer moves 2 units from A-01 to A-02 (two ledger moves, one document)", async () => {
      await go(O, 'transfer', "Ko'chirish — skladlar");
      await scan(O, '4600000000011');
      await O.selectOption('select[aria-label="1-qator qayerdan"]', { index: 1 });
      await O.selectOption('select[aria-label="1-qator qayerga"]', { index: 2 });
      await O.fill('[data-test=line-qty]', '2');
      await submitDoc(O, /Saqlandi: KCH-/);
      await waitDb(() => dbStock('A-01'), 7, 'A-01 after transfer');
      await waitDb(() => dbStock('A-02'), 2, 'A-02 after transfer');
    });

    await check('operator sees live quantities by location after the moves', async () => {
      await go(O, 'stock', 'Ostatka');
      await O.fill('[data-test=stock-search]', 'TEST');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=stock-row]').length >= 2, null, { timeout: 8000 });
      const qty = async (place) => (await O.locator('[data-test=stock-row]', { hasText: place })
        .locator('[data-test=stock-qty]').innerText()).trim();
      expect(await qty('Qator A, 1-rafa') === '7', `A-01 quantity: ${await qty('Qator A, 1-rafa')}`);
      expect(await qty('Qator A, 2-rafa') === '2', `A-02 quantity: ${await qty('Qator A, 2-rafa')}`);
    });

    await check('rows tab: the warehouse is chosen, operator sees its rows and takes 1 out of TEST-1 in row A-01', async () => {
      await go(O, 'rows', 'Qatorlar');
      await O.waitForSelector('[data-test=row-card]');
      expect(await O.locator('[data-test=wh-chip].on').count() === 1, 'the warehouse chip is not shown as chosen');
      expect(await O.locator('[data-test=tab-ai], [data-test=tab-backup]').count() === 0, 'operator sees manager-only tabs');
      expect(await O.locator('[data-test=viewer-banner]').count() === 0, 'operator must not see the viewer banner');
      await O.waitForSelector('[data-test=row-card]', { timeout: 8000 }).catch(async (e) => {
        const view = ((await O.textContent('#view')) || '').replace(/\s+/g, ' ').slice(0, 300);
        throw new Error(`no row cards; #view: ${view} (${e.message.split('\n')[0]})`);
      });
      await O.locator('[data-test=row-card]', { hasText: 'Qator A, 1-rafa' }).locator('[data-test=open-row]').click();
      const item = O.locator('[data-test=item-row]', { hasText: 'Test tovar' });
      await item.waitFor({ timeout: 8000 });
      expect((await item.locator('[data-test=row-qty]').innerText()).trim() === '7', 'row A-01 should hold 7');
      await item.locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=take-qty]');
      await O.fill('#dlg [data-test=take-qty]', '1');
      await clearToast(O);
      await O.click('#dlg button[type=submit]');
      await waitText(O, '#toast', /Saqlandi: CHQ-/);
      await waitDb(() => dbStock('A-01'), 6, 'A-01 after the take-out from the rows tab');
    });

    await check('history shows who took what and from where: two dispatches by the operator, both from row A-01', async () => {
      await go(O, 'history', 'Tarix');
      await O.selectOption('[data-test=log-act]', 'dispatch');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=hist-row]').length === 2, null, { timeout: 8000 });
      const rows = await O.locator('[data-test=hist-row]').allInnerTexts();
      expect(rows.every((x) => x.includes('Operator Test') && x.includes('Chiqim') && x.includes('A-01')), `history rows: ${rows.join(' | ')}`);
      // The app writes the minus sign as U+2212, so both forms are accepted.
      expect(rows.some((x) => /[-\u2212]4 dona/.test(x)) && rows.some((x) => /[-\u2212]1 dona/.test(x)), `history quantities: ${rows.join(' | ')}`);
    });

    await check('operator cannot open adjustments or the activity log; the menu lists only the admin screens', async () => {
      await O.evaluate(() => { location.hash = '#/adjust'; });
      await waitText(O, '#toast', /ochiq emas/);
      await O.waitForFunction(() => location.hash === '#/rows', null, { timeout: 8000 });
      await openMenu(O);
      const nav = await O.textContent('#nav');
      expect(!/Faollik jurnali|Foydalanuvchilar|Tuzatish|Analitika|Chiqim/.test(nav), `operator sees manager-only menu items: ${nav}`);
      expect(!/Tarix|Ostatka|Zaxira/.test(nav), `workspace tabs must not be in the menu: ${nav}`);
      await O.click('.nav-scrim'); // the menu is open: its backdrop closes it
      await navHidden(O);
    });

    // ---------- 4. manager: adjustment with a reason, edit conflict ----------
    const mg = await openAs(browser, 'manager@test.local');
    const M = mg.page;
    await check('manager adjusts a count: reason is required, then the adjustment is ledgered', async () => {
      await go(M, 'adjust', 'Tuzatish — inventarizatsiya');
      await scan(M, '4600000000011');
      await M.selectOption('select[aria-label="1-qator joy"]', { index: 2 });
      await M.selectOption('select[name=dir]', '-');
      await M.fill('[data-test=line-qty]', '1');
      await clearToast(M);
      await M.click('[data-test=submit-doc]');
      await waitText(M, '.docform [role=alert]', /sabab/);
      await M.fill('[data-test=note]', 'Sanoqda 1 dona kam chiqdi');
      await submitDoc(M, /Saqlandi: TZT-/);
      await waitDb(() => dbStock('A-02'), 1, 'A-02 after adjustment');
    });

    await check('manager sees the activity log but not user management', async () => {
      await go(M, 'activity', 'Faollik jurnali');
      await waitText(M, '#view', /post_receipt/);
      expect(!/Foydalanuvchilar/.test(await M.textContent('#nav')), 'manager sees user management');
    });

    await check('sign-in screen offers Uzbek and Russian; the choice is kept after a reload', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'uz-UZ' });
      const page = await ctx.newPage();
      await page.goto(gw.url + '/');
      await page.waitForSelector('[data-test=login]');
      await page.click('.lang-switch button[data-lang=ru]');
      await page.waitForFunction(() => document.querySelector('[data-test=login]')?.textContent === 'Войти');
      await page.reload();
      await page.waitForSelector('[data-test=login]');
      expect((await page.textContent('[data-test=login]')) === 'Войти', 'the Russian choice was not kept after a reload');
      await page.click('.lang-switch button[data-lang=uz]');
      await page.waitForFunction(() => document.querySelector('[data-test=login]')?.textContent === 'Kirish');
      await ctx.close();
    });

    await check('signed-in manager switches to Russian: menu, titles and role names change; the choice survives a reload', async () => {
      const ru = await openAs(browser, 'manager@test.local');
      const P = ru.page;
      await openMenu(P);
      await P.click('.nav-lang button[data-lang=ru]');
      await P.waitForFunction(() => document.querySelector('#nav a[data-route=dashboard]')?.textContent === 'Главная');
      expect((await P.textContent('#whoRole')) === 'Менеджер', 'role name not translated');
      expect((await P.textContent('#logoutBtn')) === 'Выйти', 'top bar not translated');
      await P.reload();
      await P.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await go(P, 'locations', 'Склады');
      expect(await P.locator('button:has-text("Открыть")').count() > 0, 'warehouse buttons are not in Russian');
      await openMenu(P);
      await P.click('.nav-lang button[data-lang=uz]');
      await waitText(P, '#view h1', /Skladlar/);
      await ru.ctx.close();
    });

    await check('warehouse M1: a manager adds row A-03, puts 7 of TEST-1 into it as a receipt, and the row shows it', async () => {
      const P = mg.page;
      await go(P, 'locations', 'Skladlar');
      await P.locator('tr', { hasText: 'M1' }).locator('[data-test=open-warehouse]').click();
      await waitText(P, '#view h1', /Sklad: Asosiy sklad/);
      await P.click('[data-test=new-row]');
      await P.waitForSelector('#dlg[open] input[name=code]');
      await P.fill('#dlg input[name=code]', 'A-03');
      await P.fill('#dlg input[name=name]', 'Qator A, 3-rafa');
      await P.click('#dlg button[type=submit]');
      await P.waitForSelector('#view td:has-text("A-03")');
      await P.locator('tr', { hasText: 'A-03' }).locator('[data-test=add-to-row]').click();
      await P.waitForSelector('#dlg[open] [data-test=add-product-search]');
      await P.fill('#dlg [data-test=add-product-search]', 'TEST-1');
      await P.waitForFunction(() => !!document.querySelector('#dlg select[data-test=add-product-select]')?.value);
      await P.fill('#dlg [data-test=add-qty]', '7');
      await clearToast(P);
      await P.click('#dlg button[type=submit]');
      await waitText(P, '#toast', /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-03'), 7, 'A-03 after the row receipt');
      await P.locator('tr', { hasText: 'A-03' }).locator('[data-test=open-row]').click();
      await waitText(P, '[data-test=row-panel]', /TEST-1/);
      await waitText(P, '[data-test=row-qty]', /^7 /);
    });

    await check('manager: the rows tab stores a photo for TEST-1; a stock change needs a reason and then is ledgered', async () => {
      await go(M, 'rows', 'Qatorlar');
      await M.locator('[data-test=row-card]', { hasText: 'Qator A, 3-rafa' }).locator('[data-test=open-row]').click();
      const item = M.locator('[data-test=item-row]', { hasText: 'Test tovar' });
      await item.waitFor({ timeout: 8000 });
      await item.locator('[data-test=act-edit]').click();
      await M.waitForSelector('#dlg[open] [data-test=item-photo]');
      const b64 = await M.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 80; c.height = 60;
        const x = c.getContext('2d');
        x.fillStyle = '#17448a';
        x.fillRect(0, 0, 80, 60);
        return c.toDataURL('image/jpeg', 0.8).split(',')[1];
      });
      await M.setInputFiles('#dlg [data-test=item-photo]', { name: 'tovar.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });
      await finishDialog(M);
      const photos = await db.query("select count(*)::int as n from product_photos pp join products p on p.id = pp.product_id where p.sku = 'TEST-1'");
      expect(photos.rows[0].n === 1, `photos stored for TEST-1: ${photos.rows[0].n}`);
      await M.waitForSelector('[data-test=item-row] img.th');
      // A change of stock without a reason is refused; with a reason, +2 is posted as an adjustment.
      await M.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-edit]').click();
      await M.waitForSelector('#dlg[open] [data-test=item-delta]');
      await M.fill('#dlg [data-test=item-delta]', '2');
      await M.click('#dlg button[type=submit]');
      await waitText(M, '#dlg [role=alert]', /sabab/);
      await M.fill('#dlg [data-test=item-reason]', 'Inventarizatsiya');
      await finishDialog(M);
      await waitDb(() => dbStock('A-03'), 9, 'A-03 after the stock change');
    });

    await check('manager: the item card shows the photo, the figures and who did what', async () => {
      await M.locator('[data-test=item-row]', { hasText: 'Test tovar' }).first().locator('[data-test=item-name]').click();
      await waitText(M, '#dlg', /Harakatlar tarixi/);
      expect(await M.locator('#dlg[open] img.photo-lg').count() === 1, 'the product photo is not on the item card');
      await M.click('#dlg button[data-close]');
      await M.waitForSelector('#dlg:not([open])', { state: 'attached', timeout: 8000 });
    });

    await check('AI tab: TEST-1 shows its value at cost, how much was taken out and how long it lasts', async () => {
      await go(M, 'ai', 'AI yordamchi');
      await M.waitForSelector('[data-test=ai-panel]');
      const led = await db.query(
        `select coalesce(sum(b.qty), 0) as q from stock_balances b join products p on p.id = b.product_id where p.sku = 'TEST-1'`);
      const onHand = Number(led.rows[0].q);
      const candidates = M.locator('[data-test=ai-panel] tr', { hasText: 'TEST-1' });
      await candidates.first().waitFor({ timeout: 8000 });
      const found = [];
      for (let i = 0; i < await candidates.count(); i++) {
        found.push((await candidates.nth(i).locator('td').allInnerTexts()).map((x) => x.replace(/\s/g, '')));
      }
      // The product table has seven columns; the risk and order tables have fewer.
      const cells = found.find((c) => c.length === 7);
      expect(cells, `no seven-column row for TEST-1: ${JSON.stringify(found)}`);
      expect(cells[1].startsWith(String(onHand)), `on hand "${cells[1]}" vs ledger ${onHand}`);
      expect(Number(cells[2]) >= 4, `taken out in the period "${cells[2]}", expected at least the 4 taken at the row`);
      expect(cells[5] === String(onHand * 1000), `value "${cells[5]}", expected ${onHand * 1000} (cost 1000)`);
      expect(/Test tovar/.test(await M.textContent('[data-test=ai-panel]')), 'the AI panel does not name the product');
    });

    await check('weekly report: the manager saves the week stock; the file is downloaded and the copy matches the balances', async () => {
      await go(M, 'weekly', 'Haftalik hisobot');
      const waitDownload = M.waitForEvent('download', { timeout: 15000 });
      waitDownload.catch(() => {});
      await M.click('[data-test=snap-save]');
      const file = await waitDownload.catch(async (e) => {
        const toast = (await M.textContent('#toast').catch(() => '')) || '';
        throw new Error(`no file was offered; the page says "${toast}" (${e.message.split('\n')[0]})`);
      });
      expect(/^ANSEL-UZ_ostatka_\d{4}-\d{2}-\d{2}\.xlsx$/.test(file.suggestedFilename()), `file name ${file.suggestedFilename()}`);
      const lines = await db.query('select count(*)::int as n from stock_balances');
      const snap = await db.query('select line_count from stock_snapshots order by taken_at desc limit 1');
      expect(snap.rows[0].line_count === lines.rows[0].n, `snapshot lines ${snap.rows[0].line_count} vs balance lines ${lines.rows[0].n}`);
      // The file is a real .xlsx: a package with the workbook, and the stock sheet has one row per balance line
      // after the five title rows and the header row.
      const xlsx = readStoredZip(await readFile(await file.path()));
      expect(xlsx['[Content_Types].xml'] && xlsx['xl/workbook.xml'], `not an xlsx package: ${Object.keys(xlsx).join(', ')}`);
      const stockSheet = xlsx['xl/worksheets/sheet1.xml'].toString('utf8');
      const rowCount = (stockSheet.match(/<row r="/g) || []).length;
      expect(rowCount - 6 === lines.rows[0].n, `xlsx stock rows ${rowCount - 6} vs balance lines ${lines.rows[0].n}`);
      expect(stockSheet.includes('TEST-1'), 'the stock sheet does not list TEST-1');
    });

    await check('restore: a count change after the weekly save is put back to the saved stock, with a history document; a second try has nothing to restore', async () => {
      const saved = await dbStock('A-02');
      await go(M, 'adjust', 'Tuzatish — inventarizatsiya');
      await scan(M, '4600000000011');
      await M.selectOption('select[aria-label="1-qator joy"]', { index: 2 });
      await M.selectOption('select[name=dir]', '-');
      await M.fill('[data-test=line-qty]', '1');
      await clearToast(M);
      await M.click('[data-test=submit-doc]');
      await waitText(M, '.docform [role=alert]', /sabab/);
      await M.fill('[data-test=note]', 'Restore testi uchun 1 dona chiqarildi');
      await submitDoc(M, /Saqlandi: TZT-/);
      await waitDb(() => dbStock('A-02'), saved - 1, 'A-02 after the count change');

      await go(M, 'weekly', 'Haftalik hisobot');
      await M.locator('[data-test=snap-restore]').first().click();
      await M.waitForSelector('#dlg[open] [data-test=restore-summary]');
      await M.selectOption('[data-test=restore-wh]', { label: 'Asosiy sklad' });
      await waitText(M, '[data-test=restore-summary]', /Tiklanadi: 1 ta qator/);
      await M.fill('[data-test=restore-reason]', 'E2E: sanoq tuzatildi');
      await clearToast(M);
      await M.click('#dlg button[type=submit]');
      await waitText(M, '#toast', /Tiklandi: 1 ta qator/);
      await waitDb(() => dbStock('A-02'), saved, 'A-02 back to the saved count');
      const doc = await db.query("select count(*)::int as n from stock_documents where reference like 'ZAXIRA-%'");
      expect(doc.rows[0].n >= 1, 'no restore document (reference ZAXIRA-...) was written');

      await M.locator('[data-test=snap-restore]').first().click();
      await M.waitForSelector('#dlg[open] [data-test=restore-summary]');
      await waitText(M, '[data-test=restore-summary]', /Tiklanadi: 0 ta qator/);
      await M.fill('[data-test=restore-reason]', 'E2E: qayta urinish');
      await M.click('#dlg button[type=submit]');
      await waitText(M, '#dlg [role=alert]', /tiklanadigan o'zgarish yo'q/);
      await M.click('#dlg .btn.ghost');
      expect(await dbStock('A-02') === saved, 'the second try changed the stock');
    });

    await check('backup: the manager downloads one JSON file with every table and the product photo table', async () => {
      await go(M, 'backup', 'Zaxira');
      const [file] = await Promise.all([M.waitForEvent('download', { timeout: 30000 }), M.click('[data-test=backup]')]);
      const json = JSON.parse(await readFile(await file.path(), 'utf8'));
      expect(json.app === 'ANSEL UZ' && json.collections, 'not an ANSEL UZ backup');
      for (const tbl of ['warehouses', 'locations', 'products', 'stock_balances', 'stock_transactions', 'stock_snapshots', 'product_photos']) {
        expect(Array.isArray(json.collections[tbl]), `table missing from the backup: ${tbl}`);
      }
      expect(json.collections.products.some((x) => x.sku === 'TEST-1'), 'TEST-1 is missing from the backup');
    });

    await check('dark mode: the choice is kept after a reload, and it can be switched back', async () => {
      await M.click('#themeBtn');
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'the theme did not change');
      await M.reload();
      await M.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark theme was not kept after a reload');
      await M.screenshot({ path: path.join(shots, 'manager-rows-dark.png') });
      await M.click('#themeBtn');
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'light', 'the theme did not go back to light');
    });

    await check('stale edit is refused: second save of the same product shows the conflict message', async () => {
      const p2 = await mg.ctx.newPage();
      await watch(p2, mg.errors, 'manager-tab2');
      await p2.goto(gw.url + '/');
      await p2.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await go(p2, 'products', 'Katalog');
      await p2.click('a[data-test=product-card]:has-text("TEST-1")');
      await p2.click('[data-test=edit-product]');
      await p2.waitForSelector('#dlg[open] input[name=name]');
      await go(M, 'products', 'Katalog');
      await M.click('a[data-test=product-card]:has-text("TEST-1")');
      await M.click('[data-test=edit-product]');
      await M.waitForSelector('#dlg[open] input[name=name]');
      await M.fill('#dlg input[name=name]', 'Test tovar A');
      await M.click('#dlg button[type=submit]');
      await M.waitForSelector('#dlg:not([open])', { state: 'attached', timeout: 8000 });
      await p2.fill('#dlg input[name=name]', 'Test tovar B');
      await p2.click('#dlg button[type=submit]');
      await waitText(p2, '#dlg [role=alert]', /boshqa xodim/);
      await p2.close();
    });

    // ---------- 5. viewer: read only ----------
    const vw = await openAs(browser, 'viewer@test.local');
    const V = vw.page;
    await check('viewer sees history and products, has no write controls', async () => {
      const nav = await V.textContent('#nav');
      expect(!/Kirish|Chiqim|Tuzatish|Analitika/.test(nav), `viewer sees write or manager menu items: ${nav}`);
      await go(V, 'products', 'Katalog');
      expect(await V.locator('button:has-text("+ Yangi tovar")').count() === 0, 'viewer sees new-product button');
      expect(await V.locator('button:has-text("Tahrirlash")').count() === 0, 'viewer sees edit buttons');
      await go(V, 'documents', 'Tranzaksiyalar');
      await V.waitForSelector('[data-test=doc-row]');
      expect(await V.locator('[data-test=doc-row]').count() >= 3, 'viewer should see the documents');
      await V.locator('[data-test=doc-row]').first().click();
      await V.waitForSelector('#dlg[open]');
      await waitText(V, '#dlg', /TEST-1/);
      await V.click('#dlg button[type=submit]');
    });

    await check('viewer: the weekly report downloads as Excel; there is no restore button', async () => {
      await go(V, 'weekly', 'Haftalik hisobot');
      await V.waitForSelector('[data-test=snap-row]');
      expect(await V.locator('[data-test=snap-restore]').count() === 0, 'viewer sees the restore button');
      const [file] = await Promise.all([V.waitForEvent('download', { timeout: 15000 }), V.click('[data-test=snap-dl]')]);
      expect(/\.xlsx$/.test(file.suggestedFilename()), `viewer file name ${file.suggestedFilename()}`);
    });

    await check('viewer opens a warehouse and sees its rows, without add or take-out buttons', async () => {
      await go(V, 'locations', 'Skladlar');
      await V.locator('tr', { hasText: 'M1' }).locator('[data-test=open-warehouse]').click();
      await waitText(V, '#view h1', /Sklad: Asosiy sklad/);
      await waitText(V, '#view', /A-03/);
      expect(await V.locator('[data-test=new-row], [data-test=add-to-row], [data-test=add-product-row]').count() === 0,
        'viewer sees add buttons inside a warehouse');
      await V.locator('tr', { hasText: 'A-01' }).locator('[data-test=open-row]').click();
      await waitText(V, '[data-test=row-panel]', /TEST-1/);
      expect(await V.locator('[data-test=take-from-row]').count() === 0, 'viewer sees take-out buttons');
    });

    await check('viewer: the workspace shows the read-only banner, no write buttons and no manager tabs', async () => {
      await go(V, 'rows', 'Qatorlar');
      await V.waitForSelector('[data-test=viewer-banner]');
      await V.locator('[data-test=row-card]', { hasText: 'Qator A, 1-rafa' }).locator('[data-test=open-row]').click();
      await V.waitForSelector('[data-test=item-row]');
      expect(await V.locator('[data-test=act-in], [data-test=act-out], [data-test=act-edit], [data-test=act-move], [data-test=add-item], [data-test=row-delete], [data-test=new-row], [data-test=wh-add]').count() === 0,
        'viewer sees write buttons in the workspace');
      expect(await V.locator('[data-test=tab-ai], [data-test=tab-backup]').count() === 0, 'viewer sees manager tabs');
    });

    await check("viewer sees the movement history: the manager's row receipt of 7 with the person and the time", async () => {
      await go(V, 'history', 'Tarix');
      await V.selectOption('[data-test=log-act]', 'receipt');
      await V.waitForFunction(() => [...document.querySelectorAll('[data-test=hist-row]')]
        .some((r) => r.innerText.includes('Menejer Test')), null, { timeout: 8000 });
      const rows = await V.locator('[data-test=hist-row]').allInnerTexts();
      expect(rows.some((x) => x.includes('Menejer Test') && x.includes('+7 dona') && x.includes('A-03')),
        `history rows: ${rows.join(' | ')}`);
    });

    // ---------- 6. admin: users, last-admin guard, integrity, history ----------
    await check('admin activates the pending account with a role, which can then sign in', async () => {
      await go(A, 'users', 'Foydalanuvchilar');
      const row = A.locator('tr:has(input[value="Pending Test"])');
      await row.locator('select[name=role]').selectOption('operator');
      await row.locator('input[type=checkbox]').check();
      await row.locator('button:has-text("Saqlash")').click();
      await waitText(A, '#toast', /Foydalanuvchi saqlandi/);
      const pend = await openAs(browser, 'pending@test.local');
      await waitText(pend.page, '#whoRole', /Operator/);
      await pend.ctx.close();
    });

    await check('the last active administrator cannot deactivate themselves', async () => {
      await go(A, 'users', 'Foydalanuvchilar');
      const row = A.locator('tr:has(input[value="Admin Test"])');
      await row.locator('input[type=checkbox]').uncheck();
      await row.locator('button:has-text("Saqlash")').click();
      await waitText(A, '#toast', /kamida bitta faol administrator/);
    });

    await check('integrity check passes: balances match the transaction history', async () => {
      await go(A, 'settings', 'Sozlamalar');
      await A.click('button:has-text("Tekshirish")');
      await waitText(A, '#view', /Xatolik topilmadi/);
    });

    await check('document history opens with its lines and balances after each line', async () => {
      await go(A, 'documents', 'Tranzaksiyalar');
      await A.waitForSelector('[data-test=doc-row]');
      await A.locator('[data-test=doc-row]').first().click();
      await A.waitForSelector('#dlg[open]');
      await waitText(A, '#dlg', /TEST-1/);
      await A.click('#dlg button[type=submit]');
    });

    // ---------- 7. layout on phone, tablet and desktop ----------
    await check('phone: no sideways scrolling; the menu is a drawer that opens and closes', async () => {
      const ph = await openAs(browser, 'operator@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const P = ph.page;
      const sideways = () => P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await go(P, 'rows', 'Qatorlar');
      await P.waitForSelector('[data-test=row-card]');
      const o1 = await sideways();
      expect(o1 <= 1, `rows page is ${o1}px wider than the phone screen`);
      await navHidden(P);
      await P.screenshot({ path: path.join(shots, 'phone-rows.png') });
      await openMenu(P);
      await P.click('#nav a[data-route="documents"]');
      await go(P, 'documents', 'Tranzaksiyalar');
      await navHidden(P);
      await go(P, 'stock', 'Ostatka');
      await P.waitForSelector('[data-test=stock-row]');
      const o2 = await sideways();
      expect(o2 <= 1, `stock page is ${o2}px wider than the phone screen`);
      await P.screenshot({ path: path.join(shots, 'phone-stock.png') });
      await go(P, 'history', 'Tarix');
      await P.waitForSelector('[data-test=hist-row]');
      const o3 = await sideways();
      expect(o3 <= 1, `history page is ${o3}px wider than the phone screen`);
      // An admin screen with a warehouse and its row panel, which are wider than a form.
      await go(P, 'locations', 'Skladlar');
      await P.locator('tr', { hasText: 'M1' }).locator('[data-test=open-warehouse]').click();
      await waitText(P, '#view h1', /Sklad: Asosiy sklad/);
      await P.locator('tr', { hasText: 'A-01' }).locator('[data-test=open-row]').click();
      await waitText(P, '[data-test=row-panel]', /TEST-1/);
      const o4 = await sideways();
      expect(o4 <= 1, `warehouse row panel is ${o4}px wider than the phone screen`);
      await P.screenshot({ path: path.join(shots, 'phone-row.png') });
      await ph.ctx.close();
    });

    await check('phone: the AI page (wide tables) does not scroll sideways', async () => {
      const mph = await openAs(browser, 'manager@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const MP = mph.page;
      await go(MP, 'ai', 'AI yordamchi');
      await MP.waitForSelector('[data-test=ai-panel]');
      const over = await MP.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over <= 1, `AI page is ${over}px wider than the phone screen`);
      await MP.screenshot({ path: path.join(shots, 'phone-ai.png') });
      await mph.ctx.close();
    });

    await check('native shell: the back button closes the menu, goes to the rows tab, then leaves the app', async () => {
      // Imitates the Capacitor App plugin that the Android shell provides (window.Capacitor.Plugins.App).
      const nativeMock = () => {
        window.__backHandler = null;
        window.__exited = false;
        window.Capacitor = { Plugins: { App: {
          addListener(event, fn) { if (event === 'backButton') window.__backHandler = fn; return Promise.resolve({ remove() {} }); },
          exitApp() { window.__exited = true; },
        } } };
      };
      const nat = await openAs(browser, 'operator@test.local', null, {
        viewport: { width: 390, height: 844 }, isMobile: true, dsf: 1, initScript: nativeMock,
      });
      const N = nat.page;
      await go(N, 'stock', 'Ostatka');
      await openMenu(N);
      await N.evaluate(() => window.__backHandler());
      await navHidden(N);
      expect(await N.evaluate(() => window.__exited) === false, 'the app must not close yet');
      await N.evaluate(() => window.__backHandler());
      await N.waitForFunction(() => location.hash === '#/rows', null, { timeout: 10000 });
      expect(await N.evaluate(() => window.__exited) === false, 'back from a page goes to the rows tab, not out of the app');
      await N.evaluate(() => window.__backHandler());
      expect(await N.evaluate(() => window.__exited) === true, 'back on the rows tab leaves the app');
      await nat.ctx.close();
    });

    await check('tablet and desktop: no sideways scrolling; the menu button opens the drawer on desktop too', async () => {
      const tb = await openAs(browser, 'operator@test.local', null, { viewport: { width: 820, height: 1180 } });
      await go(tb.page, 'stock', 'Ostatka');
      const ov = await tb.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(ov <= 1, `tablet: ${ov}px sideways scroll`);
      await tb.ctx.close();
      const dk = await openAs(browser, 'operator@test.local', null, { viewport: { width: 1366, height: 800 } });
      await go(dk.page, 'stock', 'Ostatka');
      expect(await dk.page.isVisible('#menuBtn'), 'the menu button should be on desktop too');
      await navHidden(dk.page);
      await openMenu(dk.page);
      await dk.page.screenshot({ path: path.join(shots, 'desktop-stock.png') });
      await dk.ctx.close();
    });

    // ---------- 8. API-level security and idempotency (no browser) ----------
    const JSONH = { 'Content-Type': 'application/json' };
    const tokenFor = async (email) => {
      const r = await fetch(`${gw.url}/auth/v1/token?grant_type=password`, {
        method: 'POST', headers: JSONH, body: JSON.stringify({ email, password: userByEmail(email).password }) });
      return (await r.json()).access_token;
    };
    const rpc = async (fn, body, bearer) => {
      const r = await fetch(`${gw.url}/rest/v1/rpc/${fn}`, {
        method: 'POST', headers: { ...JSONH, apikey: gw.anonKey, Authorization: `Bearer ${bearer || gw.anonKey}` },
        body: JSON.stringify(body) });
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch { json = text; }
      return { status: r.status, json };
    };
    const read = async (rel, qs, bearer) => {
      const r = await fetch(`${gw.url}/rest/v1/${rel}?${qs}`, {
        headers: { apikey: gw.anonKey, Authorization: `Bearer ${bearer || gw.anonKey}` } });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const opT = await tokenFor('operator@test.local');
    const vwT = await tokenFor('viewer@test.local');
    const mgT = await tokenFor('manager@test.local');
    const adT = await tokenFor('admin@test.local');
    let productId = null;
    let a01 = null;
    await check('test data exists for the API checks (product TEST-1, location A-01)', async () => {
      productId = (await read('products', 'select=*&sku=eq.TEST-1', adT)).json?.[0]?.id ?? null;
      a01 = (await read('locations', 'select=*&code=eq.A-01', adT)).json?.[0]?.id ?? null;
      expect(productId && a01, `missing: product=${productId} location=${a01}`);
    });
    const receipt = (key, qty, ref) => ({
      p_doc_type: 'receipt', p_idempotency_key: key, p_lines: [{ product_id: productId, location_id: a01, qty }],
      p_partner_id: null, p_reference: ref, p_note: '' });

    await check('anonymous visitors cannot read the tables', async () => {
      const r = await read('products', 'select=*');
      expect(r.status === 403, `anon read got ${r.status}`);
    });

    await check('anonymous visitors cannot call the posting functions', async () => {
      const r = await rpc('post_stock_document', receipt(randomUUID(), 1, 'ANON'));
      expect(r.status === 403, `anon post got ${r.status}`);
    });

    await check('a forged token is rejected (401)', async () => {
      const forged = sign({ sub: userByEmail('admin@test.local').id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 }, 'not-the-secret');
      const r = await read('products', 'select=*', forged);
      expect(r.status === 401, `forged token got ${r.status}`);
    });

    await check('an expired token is rejected (401)', async () => {
      const old = sign({ sub: userByEmail('admin@test.local').id, role: 'authenticated', exp: Math.floor(Date.now() / 1000) - 60 });
      const r = await read('products', 'select=*', old);
      expect(r.status === 401, `expired token got ${r.status}`);
    });

    await check('viewers cannot post stock and cannot read the activity log', async () => {
      const r = await rpc('post_stock_document', receipt(randomUUID(), 1, 'VIEWER'), vwT);
      expect(r.status === 403 && r.json.message === 'forbidden', `viewer post: ${r.status} ${JSON.stringify(r.json)}`);
      const log = await read('activity_log', 'select=*', vwT);
      expect(Array.isArray(log.json) && log.json.length === 0, 'viewer can see activity rows');
    });

    await check('analytics API: viewer and operator are refused; manager gets the ledger numbers; bad input is refused', async () => {
      const args = { p_days: 30, p_target_days: 30, p_warehouse: null };
      for (const [who, tok] of [['viewer', vwT], ['operator', opT]]) {
        const r = await rpc('stock_analytics', args, tok);
        expect(r.status === 403 && r.json.message === 'forbidden', `${who}: ${r.status} ${JSON.stringify(r.json)}`);
      }
      const ok = await rpc('stock_analytics', args, mgT);
      expect(ok.status === 200 && Array.isArray(ok.json), `manager: ${ok.status} ${JSON.stringify(ok.json).slice(0, 200)}`);
      const led = await db.query(
        `select coalesce(sum(b.qty), 0) as q from stock_balances b join products p on p.id = b.product_id where p.sku = 'TEST-1'`);
      const row = ok.json.find((x) => x.sku === 'TEST-1');
      expect(row && Number(row.on_hand) === Number(led.rows[0].q), `on hand ${row && row.on_hand} vs ledger ${led.rows[0].q}`);
      const bad = await rpc('stock_analytics', { p_days: 0, p_target_days: 30, p_warehouse: null }, mgT);
      expect(bad.status === 400 && bad.json.message === 'invalid_input', `bad period: ${bad.status} ${JSON.stringify(bad.json)}`);
    });

    await check('operators cannot change master data through the API', async () => {
      const r = await rpc('save_product', { p_id: null, p_expected_version: null,
        p_data: { sku: 'HACK-1', name: 'x', unit_code: 'dona' } }, opT);
      expect(r.status === 403 && r.json.message === 'forbidden', `operator save_product: ${r.status} ${JSON.stringify(r.json)}`);
    });

    await check('the same idempotency key posts once; a repeat returns the original document', async () => {
      const key = randomUUID();
      const first = await rpc('post_stock_document', receipt(key, 1, 'API-1'), opT);
      expect(first.status === 200 && first.json.status === 'posted', `first: ${JSON.stringify(first.json)}`);
      const again = await rpc('post_stock_document', receipt(key, 1, 'API-1'), opT);
      expect(again.json.status === 'duplicate' && again.json.doc_no === first.json.doc_no, `repeat: ${JSON.stringify(again.json)}`);
      const changed = await rpc('post_stock_document', receipt(key, 2, 'API-1'), opT);
      // 409: the key is already used for a different document (unique violation mapped to Conflict by the gateway)
      expect(changed.status === 409 && changed.json.message === 'idempotency_conflict', `changed content: ${changed.status} ${JSON.stringify(changed.json)}`);
    });

    await check('overdraw error carries the available and requested quantities as JSON', async () => {
      const r = await rpc('post_stock_document', {
        p_doc_type: 'dispatch', p_idempotency_key: randomUUID(),
        p_lines: [{ product_id: productId, location_id: a01, qty: 100000 }], p_partner_id: null, p_reference: '', p_note: '' }, opT);
      expect(r.status >= 400 && r.status < 500 && r.json.message === 'insufficient_stock', `status ${r.status}: ${JSON.stringify(r.json)}`);
      const d = JSON.parse(r.json.details);
      expect(d.sku === 'TEST-1' && Number(d.available) >= 0 && Number(d.requested) === 100000, `details: ${r.json.details}`);
    });

    // ---------- 9. database-level checks after everything ----------
    await check('after all flows: balances equal the ledger and the total is what the flows predict', async () => {
      const total = Number((await db.query(
        `select coalesce(sum(b.qty), 0) as q from stock_balances b join products p on p.id = b.product_id
          where p.sku = 'TEST-1'`)).rows[0].q);
      // Movements between places keep the total. Receipts +10 +3 +7 (row A-03) +1 (API); dispatches -4 (row)
      // -1 (rows tab); adjustments -1 (count) +2 (stock change in A-03 with a reason) = 17.
      expect(total === 17, `total ${total}, expected 17`);
      // The integrity check is admin-only, so it runs through the API as the admin, the way the app calls it.
      const integrity = await rpc('check_stock_integrity', {}, adT);
      expect(integrity.status === 200 && Array.isArray(integrity.json) && integrity.json.length === 0,
        `integrity: ${integrity.status} ${JSON.stringify(integrity.json)}`);
    });

    // ---------- 6. QR labels, the scanner, transfers between warehouses, the value in so'm and dollars ----------
    // Runs after the stock totals above are checked: it adds a second warehouse and moves, writes off and deletes a label.
    const wh2 = await db.query(`insert into warehouses (code, name) values ('M2', 'Ikkinchi sklad') returning id`);
    const loc2 = await db.query(`insert into locations (warehouse_id, code, name) values ($1, 'B-01', 'Ikkinchi qator') returning id`, [wh2.rows[0].id]);
    const placeIdOf = async (code) => (await db.query(`select id from locations where code = $1`, [code])).rows[0].id;
    const productIdOf = async (sku) => (await db.query(`select id from products where sku = $1`, [sku])).rows[0].id;
    const onTag = (page, code) => page.evaluate((c) => { location.hash = '#/tag/' + c; }, code);
    const followsInPage = (page, a, b) => page.evaluate(([x, y]) => {
      const e1 = document.querySelector(x);
      const e2 = document.querySelector(y);
      return !!e1 && !!e2 && (e1.compareDocumentPosition(e2) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    }, [a, b]);

    const ph2 = await openAs(browser, 'operator@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
    const PH = ph2.page;
    await check('phone: the bottom bar has five tabs; the scanner is the middle one; the menu tab opens the drawer', async () => {
      const tabs = await PH.$$eval('#tabbar > *', (els) => els.map((e) => e.dataset.route || e.dataset.tab));
      expect(tabs.join(',') === 'dashboard,products,scan,documents,menu', `tabs are ${tabs.join(',')}`);
      expect(await PH.isVisible('#tabbar a[data-route="scan"]'), 'the scanner tab is not visible');
      await PH.click('#tabbar [data-tab=menu]');
      await PH.waitForSelector('#nav.open');
      await PH.screenshot({ path: path.join(shots, 'phone-tabs.png') });
      await PH.evaluate(() => document.querySelector('.nav-scrim')?.click()); // the open drawer covers the backdrop's centre; its click closes the menu
      await navHidden(PH);
      await PH.click('#tabbar a[data-route="scan"]');
      await go(PH, 'scan', 'Skaner');
      expect(await PH.isVisible('[data-test=scan-camera]'), 'the camera button is not shown');
    });

    const q1 = await openAs(browser, 'operator@test.local');
    const Q = q1.page;
    let labelCode = '';
    let shelfA03 = 0;
    await check('scanner: the operator labels 2 units of TEST-1 on shelf A-03; the label page shows the warehouse and place first', async () => {
      await go(Q, 'scan', 'Skaner');
      await Q.click('[data-test=new-tag]');
      await Q.waitForSelector('#dlg[open] [data-test=tag-qty]');
      await Q.selectOption('#dlg [data-test=tag-product-select]', await productIdOf('TEST-1'));
      await Q.selectOption('#dlg [data-test=tag-location-select]', await placeIdOf('A-03'));
      await Q.fill('#dlg [data-test=tag-qty]', '2');
      await Q.fill('#dlg [data-test=tag-info-input]', 'Qora rang, 2-qator');
      shelfA03 = await dbStock('A-03');
      await finishDialog(Q);
      await Q.waitForSelector('[data-test=tag-where]');
      labelCode = (await Q.textContent('[data-test=tag-code]')).trim();
      expect(/^ANS-[0-9A-F]{10}$/.test(labelCode), `bad label code "${labelCode}"`);
      expect(await followsInPage(Q, '[data-test=tag-where]', '[data-test=tag-product]'), 'the product is shown before the warehouse and place');
      await waitText(Q, '[data-test=tag-warehouse]', /Asosiy sklad/);
      expect((await Q.textContent('[data-test=tag-location]')).includes('A-03'), 'place A-03 is not shown');
      expect((await dbStock('A-03')) === shelfA03, 'labelling changed the stock; a label must not move goods');
    });

    await check('scanner: a typed code opens its label; a wrong code is refused on the spot; an unknown code is not found', async () => {
      await go(Q, 'scan', 'Skaner');
      await Q.fill('[data-test=scan-code]', 'abc');
      await Q.click('[data-test=scan-open]');
      await waitText(Q, '[data-test=scan-status]', /Kod noto/);
      await Q.fill('[data-test=scan-code]', labelCode.toLowerCase());
      await Q.click('[data-test=scan-open]');
      await waitText(Q, '#view [data-test=tag-code]', new RegExp(labelCode));
      await onTag(Q, 'ANS-0000000000');
      await Q.waitForSelector('#view [role=alert]');
      expect((await Q.textContent('#view [role=alert]')).trim().length > 0, 'an unknown code shows no message');
    });

    await check('transfer between warehouses: the operator moves the label from A-03 (Asosiy sklad) to B-01 (Ikkinchi sklad); both places change; the history names the operator', async () => {
      await onTag(Q, labelCode);
      await Q.waitForSelector('[data-test=tag-code]');
      await Q.locator('[data-test=tag-act]', { hasText: /Ko.chirish/ }).click();
      await Q.waitForSelector('#dlg[open] [data-test=move-to]');
      await Q.selectOption('#dlg [data-test=move-to]', loc2.rows[0].id);
      await finishDialog(Q);
      await waitText(Q, '[data-test=tag-warehouse]', /Ikkinchi sklad/);
      await waitDb(() => dbStock('B-01'), 2, 'B-01 after the move');
      await waitDb(() => dbStock('A-03'), shelfA03 - 2, 'A-03 after the move');
      expect(/Ko.chirildi/.test(await Q.textContent('[data-test=tag-history]')), 'the history has no move line');
      expect((await Q.textContent('[data-test=tag-history]')).includes('Operator Test'), 'the history does not name the operator');
    });

    await check('viewer sees the label page (where the goods are, the history) and no label actions', async () => {
      const vq = await openAs(browser, 'viewer@test.local');
      await onTag(vq.page, labelCode);
      await vq.page.waitForSelector('[data-test=tag-code]');
      expect(await vq.page.isVisible('[data-test=tag-where]'), 'where is not shown to the viewer');
      expect((await vq.page.locator('[data-test=tag-act]').count()) === 0, 'the viewer sees label actions');
      await vq.ctx.close();
    });

    const mq = await openAs(browser, 'manager@test.local');
    const MQ = mq.page;
    await check('write-off: the manager writes the label off; its 2 units leave the stock; the label stays in the history with who wrote it off', async () => {
      await onTag(MQ, labelCode);
      await MQ.waitForSelector('[data-test=tag-code]');
      const before = await dbStock('B-01');
      await MQ.locator('[data-test=tag-act]', { hasText: 'Spisanie' }).click();
      await MQ.waitForSelector('#dlg[open] [data-test=writeoff-reason]');
      await MQ.fill('#dlg [data-test=writeoff-reason]', 'Sinov: singan');
      await finishDialog(MQ);
      await waitText(MQ, '[data-test=tag-where]', /Spisanie qilingan/);
      await waitDb(() => dbStock('B-01'), before - 2, 'B-01 after the write-off');
      expect((await MQ.textContent('[data-test=tag-history]')).includes('Menejer Test'), 'the history does not name the manager');
      expect(/Spisat qilindi/.test(await MQ.textContent('[data-test=tag-history]')), 'the history has no write-off line');
    });

    await check('transactions: the write-off is a document with the label code, under the Spisanie filter', async () => {
      await go(MQ, 'documents', 'Tranzaksiyalar');
      await MQ.locator('[data-kind=writeoff]').click();
      await waitText(MQ, '[data-test=doc-days]', new RegExp(labelCode));
    });

    await check('delete: the manager deletes the label; it stays in the label log with who deleted it', async () => {
      await onTag(MQ, labelCode);
      await MQ.locator('[data-test=tag-act]', { hasText: /O.chirish/ }).click();
      await MQ.waitForSelector('#dlg[open]');
      await finishDialog(MQ);
      await waitText(MQ, '[data-test=tag-where]', /O.chirilgan/);
      expect((await MQ.textContent('[data-test=tag-where]')).includes('Menejer Test'), 'the deleting manager is not shown');
      await go(MQ, 'documents', 'Tranzaksiyalar');
      await MQ.locator('[data-kind=labels]').click();
      await waitText(MQ, '[data-test=label-days]', new RegExp(labelCode));
      expect((await MQ.textContent('[data-test=label-days]')).includes('Menejer Test'), 'the label log does not name who deleted the label');
    });

    await check('stock value: the manager sees the stock in so\'m and in dollars; the dollar rate is typed in and the dollar amount follows it', async () => {
      await go(MQ, 'dashboard', 'Bosh sahifa');
      await MQ.waitForSelector('[data-test=value-uzs]');
      expect(/so.m/.test(await MQ.textContent('[data-test=value-uzs]')), 'the value is not shown in so\'m');
      await MQ.click('[data-test=rate-btn]');
      await MQ.fill('#dlg [data-test=rate-input]', '12000');
      await finishDialog(MQ);
      await waitText(MQ, '[data-test=value-usd]', /\$/);
      const uzs = Number((await MQ.textContent('[data-test=value-uzs]')).replace(/[^0-9]/g, ''));
      const usd = Number((await MQ.textContent('[data-test=value-usd]')).replace(/[^0-9.]/g, ''));
      expect(Math.abs(usd - uzs / 12000) < 0.01, `dollars ${usd} do not match ${uzs} so'm at 12000`);
      expect(/12\s?000/.test(await MQ.textContent('[data-test=rate-now]')) || /12 000/.test(await MQ.textContent('[data-test=rate-now]')), 'the rate is not shown');
    });

    await check('stock value is for managers and administrators: the operator and the viewer see no value card', async () => {
      for (const page of [O, V]) {
        await go(page, 'dashboard', 'Bosh sahifa');
        expect((await page.locator('[data-test=value-card]').count()) === 0, 'a non-manager sees the stock value');
      }
    });

    await check('catalog: the filter chips count the products; a product page shows the warehouse and place before the labels and details', async () => {
      await go(MQ, 'products', 'Katalog');
      await MQ.waitForSelector('[data-test=product-card]');
      expect((await MQ.locator('.chip').count()) === 4, 'the catalog does not show four filters');
      await MQ.locator('.chip[data-filter=zero]').click();
      await MQ.locator('.chip[data-filter=all]').click();
      await MQ.locator('[data-test=product-card]', { hasText: 'TEST-1' }).click();
      await MQ.waitForSelector('[data-test=product-where]');
      expect(await followsInPage(MQ, '[data-test=product-where]', '[data-test=product-labels]'), 'the labels come before the place');
      expect(await followsInPage(MQ, '[data-test=product-labels]', '[data-test=product-details]'), 'the details come before the labels');
      expect((await MQ.textContent('[data-test=product-where]')).includes('A-03'), 'the place A-03 is not shown on the product page');
    });

    await q1.ctx.close();
    await mq.ctx.close();
    await ph2.ctx.close();

    await check('no uncaught errors, no failed app files and no console errors in any session', async () => {
      const all = sessions.flatMap((s) => s.errors);
      expect(all.length === 0, `${all.length} problems:\n${all.slice(0, 10).join('\n')}`);
    });
  } finally {
    if (browser) await browser.close();
    if (gw) await gw.close();
    if (gwSetup) await gwSetup.close();
    await db.end();
    if (!process.env.KEEP_DB) await dropTestDb(name);
    else console.log(`\nkept database ${name}`);
  }
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (failures.length) {
    console.log('failed:\n  ' + failures.join('\n  '));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
