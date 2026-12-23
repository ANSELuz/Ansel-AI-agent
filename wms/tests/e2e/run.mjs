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
const playwright = require('playwright');
// BROWSER=webkit runs the same checks in WebKit, the engine iOS uses for web views. The default is Chromium.
const browserType = process.env.BROWSER === 'webkit' ? playwright.webkit : playwright.chromium;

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
    await printScreens();
  }
}

// What the open pages show after a failed check, so a failure on a CI machine can be understood from its log.
async function printScreens() {
  for (const { email, page } of sessions) {
    if (!page || page.isClosed()) continue;
    const seen = page.evaluate(() => `${location.hash} | ${(document.querySelector('dialog[open]') || document.getElementById('view'))
      ?.textContent.replace(/\s+/g, ' ').trim().slice(0, 110)}`);
    const text = await Promise.race([seen, new Promise((resolve) => setTimeout(resolve, 2000, 'no answer in 2 s'))]).catch(() => 'not readable');
    console.log(`      on screen, ${email}: ${text}`);
  }
}

function expect(cond, message) {
  if (!cond) throw new Error(message);
}

const sessions = [];
let gw;
let gwSetup;
let db;

// Before a screenshot in WebKit, Playwright puts a <style> of its own into the page. The app's CSP blocks it, and WebKit
// says so in the console. Only that message, and only while a picture is taken, is not counted as an error of the app.
const posing = new Set();
async function shot(page, file) {
  posing.add(page);
  try {
    await page.screenshot({ path: path.join(shots, file) });
  } finally {
    posing.delete(page);
  }
}

async function watch(page, errors, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' || /Failed to load resource/.test(m.text())) return;
    if (posing.has(page) && /^Refused to apply a stylesheet/.test(m.text())) return;
    errors.push(`[${label}] console: ${m.text()}`);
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
  sessions.push({ email, errors, page });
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

// Opens the rows tab at the list of rows (the warehouse chip also leaves an open row), then the row with this name.
async function openRow(page, name) {
  await go(page, 'rows', 'Qatorlar');
  await page.locator('[data-test=wh-chip]', { hasText: 'Asosiy sklad' }).click();
  await page.locator('[data-test=row-card]', { hasText: name }).locator('[data-test=open-row]').click();
  await page.waitForSelector('[data-test=row-back]');
}

// Opens a product from the catalogue (its card, found by the SKU) and waits for the product page.
async function openProduct(page, sku) {
  await go(page, 'products', 'Katalog');
  await page.locator('[data-test=product-card]', { hasText: sku }).click();
  await page.waitForSelector('[data-test=product-where]');
}

// The id of a row of a table: the dialogs choose warehouses, places and products by id.
async function idOf(table, column, value) {
  const r = await db.query(`select id from ${table} where ${column} = $1 limit 1`, [value]);
  if (!r.rows[0]) throw new Error(`no row in ${table} with ${column} ${value}`);
  return r.rows[0].id;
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
    browser = await browserType.launch();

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
    await check('admin signs in, sees the role and the admin menu items; the screens moved into the history are not in the menu', async () => {
      await waitText(admin.page, '#whoRole', /Administrator/);
      const nav = await admin.page.textContent('#nav');
      expect(/Foydalanuvchilar/.test(nav) && /Sozlamalar/.test(nav) && /Ta'minotchilar/.test(nav), `admin nav incomplete: ${nav}`);
      expect(!/Faollik jurnali|Hujjatlar|Skladlar|Tuzatish|Kirim/.test(nav), `admin nav still has the moved screens: ${nav}`);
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
    await check('admin creates warehouse M1 on the rows tab and chooses it', async () => {
      await go(A, 'rows', 'Qatorlar');
      await A.click('[data-test=wh-add]');
      await A.waitForSelector('#dlg[open] input[name=code]');
      await A.fill('#dlg input[name=code]', 'M1');
      await A.fill('#dlg input[name=name]', 'Asosiy sklad');
      await finishDialog(A);
      await A.locator('[data-test=wh-chip]', { hasText: 'Asosiy sklad' }).click();
      await A.waitForSelector('[data-test=new-row]');
    });

    await check('admin creates storage rows A-01 and A-02 in the warehouse', async () => {
      const newRows = [['A-01', 'Qator A, 1-rafa'], ['A-02', 'Qator A, 2-rafa']];
      for (const [i, [code, nm]] of newRows.entries()) {
        await A.click('[data-test=new-row]');
        await A.waitForSelector('#dlg[open] input[name=code]');
        await A.fill('#dlg input[name=code]', code);
        await A.fill('#dlg input[name=name]', nm);
        await finishDialog(A);
        await A.waitForFunction((n) => document.querySelectorAll('[data-test=row-card]').length === n, i + 1, { timeout: 8000 });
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
      await go(A, 'partners', "Ta'minotchilar");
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

    await check('receipt of 10 from a supplier: from the product page into row A-01, with the supplier and the invoice number', async () => {
      await openProduct(O, 'TEST-1');
      await O.click('[data-test=product-actions] [data-test=act-in]');
      await O.waitForSelector('#dlg[open] [data-test=mv-loc]');
      await O.selectOption('#dlg [data-test=mv-wh]', await idOf('warehouses', 'code', 'M1'));
      await O.selectOption('#dlg [data-test=mv-loc]', await idOf('locations', 'code', 'A-01'));
      await O.fill('#dlg [data-test=mv-qty]', '10');
      await O.selectOption('#dlg [data-test=mv-partner]', { index: 1 });
      await O.fill('#dlg [data-test=mv-reference]', 'FAK-1');
      await clearToast(O);
      await finishDialog(O);
      await waitText(O, '#toast', /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-01'), 10, 'A-01 after receipt');
    });

    await check('row A-01: "− Chiqim" asks only for the place, the quantity and a note; nobody is chosen, as nothing is sold', async () => {
      await openRow(O, 'Qator A, 1-rafa');
      await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      const asked = await O.evaluate(() => [...document.querySelectorAll('#dlg input, #dlg select, #dlg textarea')].map((e) => e.dataset.test || e.name));
      expect(asked.join(' ') === 'mv-wh mv-loc mv-qty note', `Chiqim asks for: ${asked.join(' ')}`);
      await O.click('#dlg button:has-text("Bekor qilish")');
    });

    await check('row A-01: "− Chiqim" takes 4 of TEST-1 out; the stock goes to 6 and the document is a dispatch', async () => {
      await openRow(O, 'Qator A, 1-rafa');
      await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await O.fill('#dlg [data-test=mv-qty]', '4');
      await clearToast(O);
      await finishDialog(O);
      await waitText(O, '#toast', /Saqlandi: CHQ-/);
      await waitDb(() => dbStock('A-01'), 6, 'A-01 after taking 4 from the row');
    });

    await check('row A-01: taking more than the place holds is refused in the dialog, nothing changes', async () => {
      await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await waitText(O, '#dlg [data-test=mv-hint]', /6 dona/);
      await O.fill('#dlg [data-test=mv-qty]', '100');
      await O.click('#dlg button[type=submit]');
      await waitText(O, '#dlg [role=alert]', /Joyda faqat 6 dona bor/);
      await O.click('#dlg button:has-text("Bekor qilish")');
      await waitDb(() => dbStock('A-01'), 6, 'A-01 after refused take');
    });

    await check('double click on save creates one document (no duplicate posting)', async () => {
      await openProduct(O, 'TEST-1');
      await O.click('[data-test=product-actions] [data-test=act-in]');
      await O.waitForSelector('#dlg[open] [data-test=mv-loc]');
      await O.selectOption('#dlg [data-test=mv-wh]', await idOf('warehouses', 'code', 'M1'));
      await O.selectOption('#dlg [data-test=mv-loc]', await idOf('locations', 'code', 'A-01'));
      await O.fill('#dlg [data-test=mv-qty]', '3');
      await O.fill('#dlg [data-test=mv-reference]', 'DBL-1');
      await clearToast(O);
      await O.$eval('#dlg button[type=submit]', (b) => { b.click(); b.click(); });
      await waitText(O, '#toast', /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-01'), 9, 'A-01 after double-click receipt');
      const n = await db.query("select count(*)::int as n from stock_documents where reference = 'DBL-1'");
      expect(n.rows[0].n === 1, `documents with reference DBL-1: ${n.rows[0].n}`);
    });

    await check("transfer moves 2 units from A-01 to A-02 in one document", async () => {
      await openProduct(O, 'TEST-1');
      await O.click('[data-test=product-actions] [data-test=act-move]');
      await O.waitForSelector('#dlg[open] [data-test=move-move]');
      await O.locator('#dlg [data-test=mv-loc]').nth(0).selectOption(await idOf('locations', 'code', 'A-01'));
      await O.locator('#dlg [data-test=mv-loc]').nth(1).selectOption(await idOf('locations', 'code', 'A-02'));
      await O.fill('#dlg [data-test=mv-qty]', '2');
      await clearToast(O);
      await finishDialog(O);
      await waitText(O, '#toast', /Saqlandi: KCH-/);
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

    await check('rows tab: the operator sees the warehouse chosen, no manager tabs, and takes 1 out of TEST-1 in row A-01', async () => {
      await go(O, 'rows', 'Qatorlar');
      expect(await O.locator('[data-test=wh-chip].on').count() === 1, 'the warehouse chip is not shown as chosen');
      expect(await O.locator('[data-test=tab-ai], [data-test=tab-backup]').count() === 0, 'operator sees manager-only tabs');
      expect(await O.locator('[data-test=viewer-banner]').count() === 0, 'operator must not see the viewer banner');
      await openRow(O, 'Qator A, 1-rafa');
      await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await O.fill('#dlg [data-test=mv-qty]', '1');
      await clearToast(O);
      await finishDialog(O);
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

    await check('operator cannot adjust counts or open the journal; the menu lists only the screens of an operator', async () => {
      await O.evaluate(() => { location.hash = '#/adjust'; });
      await O.waitForFunction(() => location.hash === '#/rows', null, { timeout: 8000 });
      await go(O, 'history', 'Tarix');
      expect(await O.locator('[data-test=log-mode][data-mode=journal]').count() === 0, 'operator sees the journal');
      await openProduct(O, 'TEST-1');
      expect(await O.locator('[data-test=product-actions] [data-test=act-fix]').count() === 0, 'operator sees the adjustment button');
      await openMenu(O);
      const nav = await O.textContent('#nav');
      expect(!/Faollik jurnali|Foydalanuvchilar|Sozlamalar|Tuzatish|Analitika|Chiqim|Kirim|Hujjatlar|Skladlar/.test(nav), `operator sees manager-only menu items: ${nav}`);
      expect(/Ta'minotchilar/.test(nav), `the operator's menu lacks the suppliers: ${nav}`);
      expect(!/Tarix|Ostatka|Zaxira/.test(nav), `workspace tabs must not be in the menu: ${nav}`);
      await O.click('.nav-scrim'); // the menu is open: its backdrop closes it
      await navHidden(O);
    });

    // ---------- 4. manager: adjustment with a reason, edit conflict ----------
    const mg = await openAs(browser, 'manager@test.local');
    const M = mg.page;
    await check('manager adjusts a count on the product page: the reason is required, then the adjustment is ledgered', async () => {
      await openProduct(M, 'TEST-1');
      await M.click('[data-test=product-actions] [data-test=act-fix]');
      await M.waitForSelector('#dlg[open] [data-test=mv-delta]');
      await M.selectOption('#dlg [data-test=mv-loc]', await idOf('locations', 'code', 'A-02'));
      await M.fill('#dlg [data-test=mv-delta]', '-1');
      await clearToast(M);
      await M.click('#dlg button[type=submit]');
      await waitText(M, '#dlg [role=alert]', /sabab/);
      await M.fill('#dlg [data-test=mv-reason]', 'Sanoqda 1 dona kam chiqdi');
      await finishDialog(M);
      await waitText(M, '#toast', /Saqlandi: TZT-/);
      await waitDb(() => dbStock('A-02'), 1, 'A-02 after adjustment');
    });

    await check('manager sees the activity journal inside the history tab, but not user management', async () => {
      await go(M, 'history', 'Tarix');
      await M.click('[data-test=log-mode][data-mode=journal]');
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

    await check('signed-in manager switches to Russian: menu, tabs, titles and role names change; the choice survives a reload', async () => {
      const ru = await openAs(browser, 'manager@test.local');
      const P = ru.page;
      await openMenu(P);
      await P.click('.nav-lang button[data-lang=ru]');
      await P.waitForFunction(() => document.querySelector('#tabbar a[data-route=rows] .tl')?.textContent === 'Главная');
      expect((await P.textContent('#whoRole')) === 'Менеджер', 'role name not translated');
      expect((await P.textContent('#logoutBtn')) === 'Выйти', 'top bar not translated');
      await P.reload();
      await P.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await go(P, 'rows', 'Строки');
      await P.waitForSelector('[data-test=new-row]');
      expect((await P.textContent('[data-test=new-row]')).includes('Добавить ряд'), 'the row button is not in Russian');
      await openMenu(P);
      await P.click('.nav-lang button[data-lang=uz]');
      await waitText(P, '#tabbar', /Bosh sahifa/);
      await ru.ctx.close();
    });

    await check('warehouse M1: a manager adds row A-03, then puts 7 of TEST-1 into it with "+ Tovar qo\'shish"; the row shows 7', async () => {
      const P = mg.page;
      await go(P, 'rows', 'Qatorlar');
      await P.locator('[data-test=wh-chip]', { hasText: 'Asosiy sklad' }).click();
      await P.click('[data-test=new-row]');
      await P.waitForSelector('#dlg[open] input[name=code]');
      await P.fill('#dlg input[name=code]', 'A-03');
      await P.fill('#dlg input[name=name]', 'Qator A, 3-rafa');
      await finishDialog(P);
      await openRow(P, 'Qator A, 3-rafa');
      await P.click('[data-test=add-item]');
      await P.waitForSelector('#dlg[open] [data-test=item-existing]');
      await P.selectOption('#dlg [data-test=item-existing]', await idOf('products', 'sku', 'TEST-1'));
      await P.fill('#dlg [data-test=item-qty]', '7');
      await clearToast(P);
      await finishDialog(P);
      await waitText(P, '#toast', /Tovar saqlandi/);
      await waitDb(() => dbStock('A-03'), 7, 'A-03 after the row receipt');
      await P.waitForFunction(() => [...document.querySelectorAll('[data-test=item-row]')]
        .some((r) => r.textContent.includes('Test tovar') && r.querySelector('[data-test=row-qty]')?.textContent.trim() === '7'), null, { timeout: 8000 });
    });

    await check('manager: the rows tab stores a photo for TEST-1; a stock change needs a reason and then is ledgered', async () => {
      await openRow(M, 'Qator A, 3-rafa');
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

    await check('manager: the product name opens the product page, with the photo, the place and who did what', async () => {
      await openRow(M, 'Qator A, 3-rafa');
      await M.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=item-name]').click();
      await M.waitForSelector('[data-test=product-history]');
      expect(await M.locator('[data-test=product-details] img.photo-lg').count() === 1, 'the product photo is not on the product page');
      expect(await M.locator('[data-test=product-where]').count() === 1, 'the place is not shown on the product page');
      const txt = await M.textContent('[data-test=product-history]');
      expect(txt.includes("Kim qancha qo'shdi va oldi") && txt.includes('Menejer Test'), 'the product history does not show who did what');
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

    await check('AI tab: the written summary states the same stock value as the figures, has tips, and copies and saves as a text file', async () => {
      await go(M, 'ai', 'AI yordamchi');
      await M.waitForSelector('[data-test=ai-summary]');
      const value = (await M.locator('[data-test=ai-panel] .stats .stat b').first().textContent()).trim();
      const summary = await M.textContent('[data-test=ai-summary]');
      expect(summary.includes(`Ombor qiymati ${value} so'm`), `the summary does not state the stock value ${value}: ${summary.slice(0, 160)}`);
      const facts = await M.locator('[data-test=ai-summary] ul.ai-facts:not([data-test=ai-tips]) li').count();
      expect(facts >= 4, `the summary has ${facts} sentences, expected at least 4`);
      expect(await M.locator('[data-test=ai-tips] li').count() >= 1, 'the summary has no tip');
      await M.click('[data-test=ai-copy]');
      await M.waitForFunction(() => document.getElementById('toast')?.textContent === 'Nusxalandi', null, { timeout: 5000 });
      const waitSave = M.waitForEvent('download', { timeout: 15000 });
      await M.click('[data-test=ai-save]');
      const file = await waitSave;
      expect(/^ANSEL-UZ_xulosa_30kun_\d{4}-\d{2}-\d{2}\.txt$/.test(file.suggestedFilename()), `file name ${file.suggestedFilename()}`);
      const saved = await readFile(await file.path(), 'utf8');
      expect(saved.includes('Tavsiyalar') && saved.includes(`Ombor qiymati ${value} so'm`), 'the saved text lacks the tips or the stock value');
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
      // The list of saved weeks says how many kinds of goods there were, not how many lines.
      const kinds = await db.query('select count(distinct product_id)::int as n from stock_balances where qty > 0');
      await M.waitForSelector('[data-test=snap-row] td.r');
      const listed = (await M.locator('[data-test=snap-row] td.r').first().textContent()).trim();
      expect(Number(listed) === kinds.rows[0].n, `the saved week shows ${listed} kinds, the stock has ${kinds.rows[0].n}`);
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
      await openProduct(M, 'TEST-1');
      await M.click('[data-test=product-actions] [data-test=act-fix]');
      await M.waitForSelector('#dlg[open] [data-test=mv-delta]');
      await M.selectOption('#dlg [data-test=mv-loc]', await idOf('locations', 'code', 'A-02'));
      await M.fill('#dlg [data-test=mv-delta]', '-1');
      await M.fill('#dlg [data-test=mv-reason]', 'Restore testi uchun 1 dona chiqarildi');
      await clearToast(M);
      await finishDialog(M);
      await waitText(M, '#toast', /Saqlandi: TZT-/);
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

    await check('theme: a new visitor gets the premium dark theme, before signing in', async () => {
      const fresh = await browser.newContext({ locale: 'uz-UZ' });
      try {
        const page = await fresh.newPage();
        await page.goto(gw.url + '/');
        await page.waitForSelector('[data-test=email]', { timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'a new visitor does not get the dark theme');
        expect(await page.evaluate(() => document.querySelector('meta[name="theme-color"]').content) === '#0a0d0f',
          'the browser bar colour does not follow the dark theme');
      } finally {
        await fresh.close();
      }
    });

    await check('theme: the choice is kept after a reload, and it can be switched both ways', async () => {
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'the default theme is not dark');
      await M.click('#themeBtn');
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'light', 'the theme did not change to light');
      await M.reload();
      await M.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'light', 'light theme was not kept after a reload');
      await M.click('#themeBtn');
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'the theme did not go back to dark');
      await M.reload();
      await M.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      expect(await M.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark theme was not kept after a reload');
      await shot(M, 'manager-rows-dark.png');
    });

    await check('layout: no sideways scrolling on a phone, a tablet or a computer, in both themes', async () => {
      const sizes = [['phone', 390, 844], ['tablet', 820, 1180], ['computer', 1280, 860]];
      const screens = [['rows', 'Qatorlar'], ['stock', 'Ostatka'], ['products', 'Katalog'], ['history', 'Tarix'], ['server', 'Server hajmi']];
      const startTheme = await M.evaluate(() => document.documentElement.dataset.theme);
      const problems = [];
      for (const theme of ['dark', 'light']) {
        if ((await M.evaluate(() => document.documentElement.dataset.theme)) !== theme) await M.click('#themeBtn');
        for (const [name, width, height] of sizes) {
          await M.setViewportSize({ width, height });
          for (const [route, heading] of screens) {
            await go(M, route, heading);
            // wait until the screen has its data (the "Yuklanmoqda…" line is gone), so the width is measured on the real content
            await M.waitForFunction(() => !/Yuklanmoqda/.test(document.getElementById('view')?.textContent || ''), null, { timeout: 15000 });
            const over = await M.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (over > 1) problems.push(`${theme} ${name} ${route} is ${over} px wider than the screen`);
            if (name === 'phone' && route === 'rows') await shot(M, `phone-rows-${theme}.png`);
          }
        }
      }
      await M.setViewportSize({ width: 1280, height: 860 });
      if ((await M.evaluate(() => document.documentElement.dataset.theme)) !== startTheme) await M.click('#themeBtn');
      expect(problems.length === 0, problems.join('; '));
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
    await check('viewer sees the products and the history, with no write controls', async () => {
      const nav = await V.textContent('#nav');
      expect(!/Kirish|Chiqim|Tuzatish|Analitika|Sozlamalar|Foydalanuvchilar/.test(nav), `viewer sees write or manager menu items: ${nav}`);
      await go(V, 'products', 'Katalog');
      expect(await V.locator('button:has-text("+ Yangi tovar")').count() === 0, 'viewer sees new-product button');
      await openProduct(V, 'TEST-1');
      expect(await V.locator('[data-test=product-actions], [data-test=edit-product]').count() === 0, 'viewer sees product actions or the edit button');
      await go(V, 'history', 'Tarix');
      await V.waitForSelector('[data-test=hist-row]');
      expect(await V.locator('[data-test=hist-row]').count() >= 3, 'viewer should see the movements');
      expect(await V.locator('[data-test=log-mode][data-mode=journal]').count() === 0, 'viewer sees the journal');
      await V.locator('[data-test=hist-item]').first().click();
      await V.waitForSelector('[data-test=product-where]');
    });

    await check('viewer: the weekly report downloads as Excel; there is no restore button', async () => {
      await go(V, 'weekly', 'Haftalik hisobot');
      await V.waitForSelector('[data-test=snap-row]');
      expect(await V.locator('[data-test=snap-restore]').count() === 0, 'viewer sees the restore button');
      const [file] = await Promise.all([V.waitForEvent('download', { timeout: 15000 }), V.click('[data-test=snap-dl]')]);
      expect(/\.xlsx$/.test(file.suggestedFilename()), `viewer file name ${file.suggestedFilename()}`);
    });

    await check('viewer opens a warehouse row and sees its items, without add, take-out or edit buttons', async () => {
      await openRow(V, 'Qator A, 1-rafa');
      await waitText(V, '#view', /Test tovar/);
      expect(await V.locator('[data-test=new-row], [data-test=add-item], [data-test=wh-add], [data-test=wh-rename], [data-test=row-delete], [data-test=row-rename]').count() === 0,
        'viewer sees add or edit buttons inside a warehouse');
      expect(await V.locator('[data-test=act-in], [data-test=act-out], [data-test=act-edit], [data-test=act-move]').count() === 0,
        'viewer sees stock buttons');
    });

    await check('viewer: the rows tab shows the read-only banner, no manager tabs and no stock value', async () => {
      await go(V, 'rows', 'Qatorlar');
      await V.waitForSelector('[data-test=viewer-banner]');
      expect(await V.locator('[data-test=tab-ai], [data-test=tab-backup]').count() === 0, 'viewer sees manager tabs');
      expect(await V.locator('[data-test=value-card]').count() === 0, 'viewer sees the stock value');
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

    await check('product history: the admin opens TEST-1 and sees its movements with the balance after each one', async () => {
      await openProduct(A, 'TEST-1');
      await waitText(A, '[data-test=product-history]', /Harakatlar tarixi \(\d+\)/);
      const txt = await A.textContent('[data-test=product-history]');
      const n = Number(/Harakatlar tarixi \((\d+)\)/.exec(txt)?.[1] || 0);
      expect(n >= 5, `product history has ${n} movements, expected at least 5`);
      expect(txt.includes('Qoldiq (keyin)'), 'the balance after each movement is not shown');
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
      await shot(P, 'phone-rows.png');
      await openMenu(P);
      await P.click('#nav a[data-route="partners"]');
      await go(P, 'partners', "Ta'minotchilar");
      await navHidden(P);
      await go(P, 'stock', 'Ostatka');
      await P.waitForSelector('[data-test=stock-row]');
      const o2 = await sideways();
      expect(o2 <= 1, `stock page is ${o2}px wider than the phone screen`);
      await shot(P, 'phone-stock.png');
      await go(P, 'history', 'Tarix');
      await P.waitForSelector('[data-test=hist-row]');
      const o3 = await sideways();
      expect(o3 <= 1, `history page is ${o3}px wider than the phone screen`);
      // A warehouse row with its items: wider than a form.
      await openRow(P, 'Qator A, 1-rafa');
      await P.waitForSelector('[data-test=item-row]');
      const o4 = await sideways();
      expect(o4 <= 1, `warehouse row is ${o4}px wider than the phone screen`);
      await shot(P, 'phone-row.png');
      await ph.ctx.close();
    });

    await check('no frame is drawn around the page after a dialog closes', async () => {
      // On an iPhone or a Mac a tap does not focus the button, so the page has the focus before the dialog and after it.
      // A click made by a script leaves the focus alone in every browser, so these taps repeat that everywhere.
      const tap = (selector) => O.evaluate((s) => document.querySelector(s).click(), selector);
      await openProduct(O, 'TEST-1');
      await O.evaluate(() => document.getElementById('view').focus());
      await tap('[data-test=product-actions] [data-test=act-in]');
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await O.locator('#dlg [data-test=mv-qty]').pressSequentially('1'); // real keys: a browser marks the focus after the keyboard was used
      await tap('#dlg .actions button[type=button]');
      await O.waitForSelector('#dlg:not([open])', { state: 'attached' });
      const after = await O.evaluate(() => `${document.activeElement.id}, outline ${getComputedStyle(document.activeElement).outlineStyle}`);
      expect(after === 'view, outline none', `the focus is on: ${after}`);
    });

    await check('phone: the AI page (wide tables) does not scroll sideways', async () => {
      const mph = await openAs(browser, 'manager@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const MP = mph.page;
      await go(MP, 'ai', 'AI yordamchi');
      await MP.waitForSelector('[data-test=ai-panel]');
      const over = await MP.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over <= 1, `AI page is ${over}px wider than the phone screen`);
      await shot(MP, 'phone-ai.png');
      await mph.ctx.close();
    });

    await check('phone: the dialogs with a photo field fit the screen (nothing runs off the right edge)', async () => {
      const dph = await openAs(browser, 'manager@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const D = dph.page;
      const over = () => D.evaluate(() => { const d = document.getElementById('dlg'); return d.scrollWidth - d.clientWidth; });
      await openRow(D, 'Qator A, 3-rafa');
      await D.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-edit]').click();
      await D.waitForSelector('#dlg[open] [data-test=item-photo]');
      const product = await over();
      await D.click('#dlg button:has-text("Bekor qilish")');
      await go(D, 'scan', 'Skaner');
      await D.click('[data-test=new-tag]');
      await D.waitForSelector('#dlg[open] [data-test=tag-photo]');
      const label = await over();
      await dph.ctx.close();
      expect(product <= 0 && label <= 0, `wider than the dialog: product ${product}px, label ${label}px`);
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
      await shot(dk.page, 'desktop-stock.png');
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
      expect(tabs.join(',') === 'rows,products,scan,history,menu', `tabs are ${tabs.join(',')}`);
      expect(await PH.isVisible('#tabbar a[data-route="scan"]'), 'the scanner tab is not visible');
      await PH.click('#tabbar [data-tab=menu]');
      await PH.waitForSelector('#nav.open');
      await shot(PH, 'phone-tabs.png');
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

    await check('a label lookup lost on the way is sent again by itself: the label opens, no error is shown', async () => {
      const lookup = '**/rest/v1/rpc/qr_tag_lookup';
      let sent = 0;
      await Q.route(lookup, (route) => {
        sent += 1;
        return sent === 1 ? route.abort('connectionreset') : route.continue();
      });
      try {
        await onTag(Q, labelCode);
        await waitText(Q, '#view [data-test=tag-code]', new RegExp(labelCode));
        expect(sent === 2, `the lookup was sent ${sent} times`);
      } finally {
        await Q.unroute(lookup);
      }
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
      await openProduct(MQ, 'TEST-1');
      expect(!(await MQ.textContent('[data-test=product-labels]')).includes(labelCode), 'a written-off label is still listed with the product');
    });

    await check('transactions: the write-off is a movement in the history with the label code, under the write-off filter', async () => {
      await go(MQ, 'history', 'Tarix');
      await MQ.selectOption('[data-test=log-act]', 'writeoff');
      await waitText(MQ, '#view', new RegExp(labelCode));
    });

    await check('delete: the manager deletes the label; it stays in the label log with who deleted it', async () => {
      await onTag(MQ, labelCode);
      await MQ.locator('[data-test=tag-act]', { hasText: /O.chirish/ }).click();
      await MQ.waitForSelector('#dlg[open]');
      await finishDialog(MQ);
      await waitText(MQ, '[data-test=tag-where]', /O.chirilgan/);
      expect((await MQ.textContent('[data-test=tag-where]')).includes('Menejer Test'), 'the deleting manager is not shown');
      await go(MQ, 'history', 'Tarix');
      await MQ.locator('[data-test=log-mode][data-mode=labels]').click();
      await waitText(MQ, '#view', new RegExp(labelCode));
      const line = await MQ.locator('[data-test=label-row]', { hasText: labelCode }).innerText();
      expect(line.includes('Menejer Test'), 'the label log does not name who deleted the label');
      await openProduct(MQ, 'TEST-1');
      expect(!(await MQ.textContent('[data-test=product-labels]')).includes(labelCode), 'a deleted label is still listed with the product');
    });

    await check('stock value: the manager sees the stock in so\'m and in dollars; the dollar rate is typed in and the dollar amount follows it', async () => {
      await go(MQ, 'rows', 'Qatorlar');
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
        await go(page, 'rows', 'Qatorlar');
        expect((await page.locator('[data-test=value-card]').count()) === 0, 'a non-manager sees the stock value');
      }
    });

    await check('catalog: the filter chips count the products; a product page shows the warehouse and place, then the labels, the details and the history', async () => {
      await go(MQ, 'products', 'Katalog');
      await MQ.waitForSelector('[data-test=product-card]');
      expect((await MQ.locator('.chip').count()) === 4, 'the catalog does not show four filters');
      await MQ.locator('.chip[data-filter=zero]').click();
      await MQ.locator('.chip[data-filter=all]').click();
      await MQ.locator('[data-test=product-card]', { hasText: 'TEST-1' }).click();
      await MQ.waitForSelector('[data-test=product-where]');
      expect(await followsInPage(MQ, '[data-test=product-where]', '[data-test=product-labels]'), 'the labels are not after the place');
      expect(await followsInPage(MQ, '[data-test=product-labels]', '[data-test=product-details]'), 'the details are not after the labels');
      expect(await followsInPage(MQ, '[data-test=product-details]', '[data-test=product-history]'), 'the history is not after the details');
      expect((await MQ.textContent('[data-test=product-where]')).includes('A-03'), 'the place A-03 is not shown on the product page');
    });

    // ---------- 9. server storage: the size, the plan, the limits and the warning ----------
    await check('storage: the manager finds "Server hajmi" in the menu and sees the size, the plan and what still fits, but cannot change the plan', async () => {
      await go(MQ, 'rows', 'Qatorlar');
      await openMenu(MQ);
      expect((await MQ.locator('#nav a[data-route=server]').count()) === 1, 'the manager menu has no "Server hajmi" item');
      await MQ.waitForTimeout(500); // the drawer finishes sliding in before the picture is taken
      await shot(MQ, 'menu-manager.png');
      await MQ.click('#nav a[data-route=server]');
      await MQ.waitForSelector('[data-test=server-view] [data-test=storage-card]');
      await navHidden(MQ);
      await MQ.waitForTimeout(300);
      await shot(MQ, 'server-page.png');
      expect((await MQ.locator('#nav a[data-route=server]').count()) === 1, 'the menu item disappeared');
      expect((await O.locator('#nav a[data-route=server]').count()) === 0, 'the operator sees "Server hajmi" in the menu');
      expect((await O.locator('#nav a[data-route=settings]').count()) === 0, 'the operator sees the settings in the menu');
      const txt = await MQ.textContent('[data-test=storage-card]');
      expect(/\d+% band/.test(txt), `the storage card shows no percentage: ${txt.slice(0, 200)}`);
      expect(/Tarif: Tekin/.test(txt), `the plan is not shown as free: ${txt.slice(0, 200)}`);
      expect(/sig.adi/.test(txt), 'the card does not say what still fits');
      expect(/Yozuvlar soni/.test(txt), 'the table list has no exact row count column');
      // The exact size: the bytes as they are, and the big figure in MB with two decimals (the test database is far below 1 GB).
      const exact = txt.match(/Aniq: ([\d\s\u00a0\u202f]+) \/ ([\d\s\u00a0\u202f]+) bayt/);
      expect(exact !== null, `the card shows no exact byte count: ${txt.slice(0, 300)}`);
      if (exact) {
        const used = Number(exact[1].replace(/\D/g, ''));
        const big = await MQ.textContent('[data-test=storage-used]');
        const mbText = (used / 1048576).toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
        expect(big.startsWith(`${mbText} MB`), `the size in MB is not exact: "${big}" for ${used} bytes`);
      }
      // The line about products with a photo comes from migration 0012; it is shown when the server sends the figure.
      const photoLine = await MQ.textContent('[data-test=storage-capacity-photo]');
      // The figure is written with spaces between the thousands (a normal or a no-break space).
      expect(/surat qo.yilsa: taxminan \d[\d\s\u00a0\u202f]* ta tovar/.test(photoLine), `the photo line is missing or has no figure: ${photoLine}`);
      expect((await MQ.locator('[data-test=plan-btn]').count()) === 0, 'a manager can change the plan');
    });

    await check('storage: the administrator changes the plan on the "Server hajmi" page (pro, then back to free)', async () => {
      await go(A, 'server', 'Server hajmi');
      await A.waitForSelector('[data-test=plan-btn]');
      await A.click('[data-test=plan-btn]');
      await A.selectOption('#dlg [data-test=plan-select]', 'pro');
      await finishDialog(A);
      await waitText(A, '[data-test=storage-plan]', /Pulik/);
      await A.click('[data-test=plan-btn]');
      await A.selectOption('#dlg [data-test=plan-select]', 'free');
      await finishDialog(A);
      await waitText(A, '[data-test=storage-plan]', /Tekin/);
    });

    await check('storage through the API: only managers and administrators read the usage; only administrators change the plan; a plan below the database is refused', async () => {
      const opU = await rpc('server_usage', {}, opT);
      expect(opU.status === 403 && opU.json.message === 'forbidden', `operator server_usage: ${opU.status} ${JSON.stringify(opU.json)}`);
      const mgU = await rpc('server_usage', {}, mgT);
      expect(mgU.status === 200 && mgU.json.plan, `manager server_usage: ${mgU.status} ${JSON.stringify(mgU.json)}`);
      const mgP = await rpc('set_server_plan', { p_plan: 'pro', p_custom_limit_bytes: null }, mgT);
      expect(mgP.status === 403 && mgP.json.message === 'forbidden', `manager set_server_plan: ${mgP.status} ${JSON.stringify(mgP.json)}`);
      const small = await rpc('set_server_plan', { p_plan: 'custom', p_custom_limit_bytes: 1048576 }, adT);
      expect(small.status === 400 && small.json.message === 'invalid_input', `a plan below the database: ${small.status} ${JSON.stringify(small.json)}`);
      const plan = await db.query('select plan from server_settings where id = 1');
      expect(plan.rows[0].plan === 'free', `the refused change was saved: ${plan.rows[0].plan}`);
    });

    // The warning reads the usage when a page is opened, so each check opens a new page after the limit is changed.
    const storageBannerAt = async (limitSql, label) => {
      await db.query(`update server_settings set plan = 'custom', auto_changed_at = null, limit_bytes = ${limitSql} where id = 1`);
      try {
        const w = await openAs(browser, 'manager@test.local');
        try {
          await go(w.page, 'rows', 'Qatorlar');
          await w.page.waitForSelector('[data-test=storage-banner]', { timeout: 15000 });
          return { text: await w.page.textContent('[data-test=storage-banner]'),
            role: await w.page.getAttribute('[data-test=storage-banner]', 'role'),
            link: await w.page.locator('[data-test=storage-banner] a[href="#/server"]').count() };
        } catch (e) {
          throw new Error(`${label}: ${e.message}`);
        } finally {
          await w.ctx.close();
        }
      } finally {
        await db.query("update server_settings set plan = 'free', limit_bytes = 524288000, auto_changed_at = null where id = 1");
      }
    };

    await check('storage warning: at about 85 % of the limit the warehouse page shows a warning with a link to the "Server hajmi" page', async () => {
      const b = await storageBannerAt("ceil(pg_database_size(current_database()) / 0.85)", 'warn');
      expect(/Server to.lishiga yaqin/.test(b.text), `the warning says: ${b.text}`);
      expect(b.role === 'status' && b.link === 1, `warning role ${b.role}, link ${b.link}`);
    });

    await check('storage warning: when the limit is reached the warning is an alert and says the server is full', async () => {
      const b = await storageBannerAt('pg_database_size(current_database())', 'full');
      expect(/Server to.lib qoldi/.test(b.text), `the alert says: ${b.text}`);
      expect(b.role === 'alert', `full role: ${b.role}`);
    });

    await check('storage: with room to spare (a quarter of the limit used) the warehouse page has no warning', async () => {
      await db.query("update server_settings set plan = 'custom', auto_changed_at = null, limit_bytes = pg_database_size(current_database()) * 4 where id = 1");
      try {
        const w = await openAs(browser, 'manager@test.local');
        try {
          await go(w.page, 'rows', 'Qatorlar');
          await w.page.waitForSelector('[data-test=value-card]');
          expect((await w.page.locator('[data-test=storage-banner]').count()) === 0, 'a warning shows although there is room');
        } finally {
          await w.ctx.close();
        }
      } finally {
        await db.query("update server_settings set plan = 'free', limit_bytes = 524288000, auto_changed_at = null where id = 1");
      }
    });

    // ---------- 10. "Hammasi": both warehouses together, then one warehouse again ----------
    // The label's goods were written off from the second warehouse, which then holds nothing; a zero balance is not shown.
    // So the two checks below get three units of TEST-1 back into its place (a receipt through the API).
    const hammasiReceipt = await rpc('post_stock_document', { p_doc_type: 'receipt',
      p_lines: [{ product_id: await productIdOf('TEST-1'), location_id: await placeIdOf('B-01'), qty: 3 }],
      p_partner_id: null, p_reference: 'HAMMASI', p_note: '', p_idempotency_key: randomUUID() }, mgT);
    expect(hammasiReceipt.status === 200, `receipt into B-01: ${hammasiReceipt.status} ${JSON.stringify(hammasiReceipt.json)}`);

    await check('Hammasi: the rows tab shows each product once with the total of both warehouses; a warehouse chip brings back its rows', async () => {
      await go(MQ, 'rows', 'Qatorlar');
      await MQ.locator('[data-test=wh-chip-all]').click();
      await MQ.waitForSelector('[data-test=all-item]');
      expect((await MQ.locator('[data-test=wh-chip-all].on').count()) === 1, 'the Hammasi chip is not shown as chosen');
      const r = await db.query(`select coalesce(sum(b.qty), 0) as q from stock_balances b
        join products p on p.id = b.product_id join locations l on l.id = b.location_id join warehouses w on w.id = l.warehouse_id
        where p.sku = 'TEST-1' and w.active`);
      const total = Math.round(Number(r.rows[0].q));
      const row = MQ.locator('[data-test=all-item]', { has: MQ.locator('[data-test=all-item-name]', { hasText: 'Test tovar' }) });
      expect((await row.count()) === 1, 'TEST-1 is not listed once in Hammasi');
      const shown = Number((await row.locator('[data-test=all-qty]').textContent()).replace(/\D/g, ''));
      expect(shown === total, `Hammasi shows ${shown} for TEST-1, the database has ${total} in all warehouses`);
      await MQ.locator('[data-test=wh-chip]', { hasText: 'Asosiy sklad' }).click();
      await MQ.waitForSelector('[data-test=row-card]');
      expect((await MQ.locator('[data-test=all-item]').count()) === 0, 'the combined list is still shown after choosing one warehouse');
      expect((await MQ.locator('[data-test=wh-chip-all].on').count()) === 0, 'Hammasi is still chosen after choosing one warehouse');
    });

    await check('"Tovar turlari" counts each product once, though it lies in several rows: one warehouse and Hammasi', async () => {
      const counts = async (name) => (await db.query(
        `select count(distinct product_id)::int as products, count(*)::int as lines from v_stock s
           join warehouses w on w.id = s.warehouse_id
          where s.product_active = true and w.active and s.qty > 0 and ($1::text is null or s.warehouse_name = $1)`, [name])).rows[0];
      const figure = () => MQ.locator('.stats .stat', { hasText: 'Tovar turlari' }).locator('b').textContent();
      const one = await counts('Asosiy sklad');
      expect(one.lines > one.products, `the test needs a product in several rows: ${one.lines} lines, ${one.products} products`);
      expect(Number(await figure()) === one.products, `Asosiy sklad shows ${await figure()} kinds, it has ${one.products} (${one.lines} lines)`);
      await MQ.locator('[data-test=wh-chip-all]').click();
      await MQ.waitForSelector('[data-test=all-item]');
      const every = await counts(null);
      expect(Number(await figure()) === every.products, `Hammasi shows ${await figure()} kinds, there are ${every.products}`);
    });

    await check('Hammasi: the stock tab lists the lines of both warehouses, each with its warehouse name', async () => {
      await go(MQ, 'rows', 'Qatorlar');
      await MQ.locator('[data-test=wh-chip-all]').click();
      await MQ.waitForSelector('[data-test=all-item]');
      await MQ.click('[data-test=tab-stock]');
      await MQ.waitForSelector('[data-test=stock-row]');
      const lines = await MQ.locator('[data-test=stock-row]').allTextContents();
      expect(lines.some((x) => x.includes('Asosiy sklad')), 'no line of Asosiy sklad in the combined stock');
      expect(lines.some((x) => x.includes('Ikkinchi sklad')), 'no line of Ikkinchi sklad in the combined stock');
      // The stock lines with goods in the database: all active warehouses together, and the second warehouse alone.
      const all = Number((await db.query(
        'select count(*)::int as n from v_stock s join warehouses w on w.id = s.warehouse_id where s.product_active = true and w.active and s.qty > 0')).rows[0].n);
      const n2 = Number((await db.query(
        'select count(*)::int as n from v_stock where product_active = true and warehouse_name = $1 and qty > 0', ['Ikkinchi sklad'])).rows[0].n);
      expect(lines.length === all, `combined stock shows ${lines.length} lines, the database has ${all} in all active warehouses`);
      await MQ.locator('[data-test=wh-chip]', { hasText: 'Ikkinchi sklad' }).click();
      await MQ.waitForFunction((n) => document.querySelectorAll('[data-test=stock-row]').length === n, n2, { timeout: 10000 });
      expect((await MQ.locator('[data-test=wh-chip-all].on').count()) === 0, 'Hammasi is still chosen on the stock tab');
    });

    // ---------- 11. a product taken out of a row leaves that row; the other rows keep it ----------
    await check('a product taken out of one row leaves that row; its lines in the other rows stay on the Ostatka and the product page', async () => {
      // Row A-02 holds TEST-1 from the transfer; the operator takes all of it out of that row.
      const before = await dbStock('A-02');
      expect(before > 0, `row A-02 has no TEST-1 to take out: ${before}`);
      await openRow(O, 'Qator A, 2-rafa');
      await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).locator('[data-test=act-out]').click();
      await O.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await O.fill('#dlg [data-test=mv-qty]', String(before));
      await clearToast(O);
      await finishDialog(O);
      await waitText(O, '#toast', /Saqlandi: CHQ-/);
      await waitDb(() => dbStock('A-02'), 0, 'A-02 after taking all TEST-1 out');
      // The row no longer lists the product.
      await openRow(O, 'Qator A, 2-rafa');
      expect((await O.locator('[data-test=item-row]', { hasText: 'Test tovar' }).count()) === 0, 'row A-02 still lists TEST-1 at zero');
      // The row that still holds the goods lists it with the database quantity.
      await openRow(O, 'Qator A, 1-rafa');
      const line = O.locator('[data-test=item-row]', { hasText: 'Test tovar' });
      await line.first().waitFor({ timeout: 8000 });
      const shown = (await line.locator('[data-test=row-qty]').innerText()).trim();
      expect(shown === String(await dbStock('A-01')), `row A-01 shows ${shown}, the database has ${await dbStock('A-01')}`);
      // The Ostatka keeps the line of row A-01 and has no line for row A-02.
      await go(O, 'stock', 'Ostatka');
      await O.fill('[data-test=stock-search]', 'TEST');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=stock-row]').length >= 1, null, { timeout: 8000 });
      const lines = await O.locator('[data-test=stock-row]').allTextContents();
      expect(lines.some((x) => x.includes('Qator A, 1-rafa')), `the Ostatka has no line for row A-01: ${lines.join(' | ')}`);
      expect(!lines.some((x) => x.includes('Qator A, 2-rafa')), `the Ostatka still lists row A-02: ${lines.join(' | ')}`);
      // The product page lists only the places that still hold goods.
      await openProduct(O, 'TEST-1');
      const where = await O.textContent('[data-test=product-where]');
      expect(where.includes('Qator A, 1-rafa') && !where.includes('Qator A, 2-rafa'), `the product page lists: ${where.slice(0, 200)}`);
    });

    // ---------- 12. suppliers: what each one brought; and no trace of selling ----------
    // Posts one line through the API; the checks below look at what the app shows of it.
    const postLine = async (type, sku, place, qty, partner, token, note = '') => {
      const r = await rpc('post_stock_document', { p_doc_type: type, p_idempotency_key: randomUUID(),
        p_lines: [{ product_id: await productIdOf(sku), location_id: await placeIdOf(place), qty }],
        p_partner_id: partner ? await idOf('partners', 'code', partner) : null, p_reference: '', p_note: note }, token);
      expect(r.status === 200, `${type} of ${qty} ${sku}: ${r.status} ${JSON.stringify(r.json)}`);
    };
    const savePartner = async (data) => {
      const r = await rpc('save_partner', { p_id: null, p_expected_version: null, p_data: data }, mgT);
      expect(r.status === 200, `save_partner: ${r.status} ${JSON.stringify(r.json)}`);
      return r.json.id;
    };
    const openSupplier = async (page, supName) => {
      await go(page, 'partners', "Ta'minotchilar");
      await page.locator('[data-test=partner-link]', { hasText: supName }).click();
      await page.waitForSelector('[data-test=partner-details]');
    };

    await check('the administrator adds suppliers; a customer left in the database is not listed; a new supplier has no receipts yet', async () => {
      await savePartner({ kind: 'customer', code: 'MIJ-1', name: 'Eski xaridor' }); // the database still allows one
      await go(A, 'partners', "Ta'minotchilar");
      for (const [code, supName, phone, active] of [['SUP-2', "Ikkinchi ta'minotchi", '+998 90 000 00 01', true], ['SUP-3', "Nofaol ta'minotchi", '', false]]) {
        await A.click('button:text-is("+ Yangi")');
        await A.waitForSelector('#dlg[open] input[name=code]');
        await A.fill('#dlg input[name=code]', code);
        await A.fill('#dlg input[name=name]', supName);
        await A.fill('#dlg input[name=phone]', phone);
        if (!active) await A.uncheck('#dlg input[name=active]');
        await finishDialog(A);
        await A.waitForSelector(`#view td:has-text("${code}")`);
      }
      const codes = await A.evaluate(() => [...document.querySelectorAll('#view tbody tr')].map((r) => r.cells[0].innerText.trim()));
      expect(codes.join(' ') === 'SUP-2 SUP-3 SUP-1', `the list, by name: ${codes.join(' ')}`);
      await openSupplier(A, "Ikkinchi ta'minotchi");
      await waitText(A, '[data-test=partner-empty]', /Hali kirim yo'q/);
      await A.click('[data-test=partner-back]');
      await A.waitForSelector('#view [data-test=new-partner]');
    });

    await check('Kirim offers the active suppliers only; the chosen one is kept on the document', async () => {
      const before = await dbStock('A-01');
      await openProduct(O, 'TEST-1');
      await O.click('[data-test=product-actions] [data-test=act-in]');
      await O.waitForSelector('#dlg[open] [data-test=mv-partner]');
      const options = await O.locator('#dlg [data-test=mv-partner] option').allTextContents();
      expect(options.slice(1).join(' | ') === "Ikkinchi ta'minotchi (SUP-2) | Test ta'minotchi (SUP-1)", `the supplier list offers: ${options.join(' | ')}`);
      await O.selectOption('#dlg [data-test=mv-wh]', await idOf('warehouses', 'code', 'M1'));
      await O.selectOption('#dlg [data-test=mv-loc]', await idOf('locations', 'code', 'A-01'));
      await O.fill('#dlg [data-test=mv-qty]', '2');
      await O.selectOption('#dlg [data-test=mv-partner]', await idOf('partners', 'code', 'SUP-2'));
      await clearToast(O);
      await finishDialog(O);
      await waitText(O, '#toast', /Saqlandi: KIR-/);
      await waitDb(() => dbStock('A-01'), before + 2, 'A-01 after the receipt from a supplier');
      const docs = await db.query("select d.doc_type from stock_documents d join partners pa on pa.id = d.partner_id where pa.code = 'SUP-2'");
      expect(docs.rows.length === 1 && docs.rows[0].doc_type === 'receipt', `documents that name SUP-2: ${JSON.stringify(docs.rows)}`);
    });

    await check("the supplier's page: how much of each product they brought, and every receipt with the date, the place and the person", async () => {
      const made = await rpc('save_product', { p_id: null, p_expected_version: null, p_data: { sku: 'MATO-1', name: 'Mebel matosi', unit_code: 'kg' } }, mgT);
      expect(made.status === 200, `save_product: ${made.status} ${JSON.stringify(made.json)}`);
      await postLine('receipt', 'MATO-1', 'A-01', 0.1, 'SUP-2', opT);
      await postLine('receipt', 'MATO-1', 'A-01', 0.2, 'SUP-2', opT);
      await postLine('receipt', 'MATO-1', 'A-01', 5, null, opT); // no supplier: it must not be in anyone's history
      await postLine('receipt', 'TEST-1', 'A-01', 1, 'SUP-2', opT, 'Yuk mashinasida keldi');
      await openSupplier(O, "Ikkinchi ta'minotchi");
      await O.waitForSelector('[data-test=partner-history]');
      const cells = (box) => O.evaluate((name) => [...document.querySelectorAll(`[data-test=${name}] tbody tr`)]
        .map((r) => [...r.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim())), box);
      const totals = await cells('partner-totals');
      const { name: testName } = (await db.query("select name from products where sku = 'TEST-1'")).rows[0]; // renamed by a check above
      expect(JSON.stringify(totals) === JSON.stringify([[`${testName} TEST-1`, '3 dona', '2'], ['Mebel matosi MATO-1', '0,3 kg', '2']]), `totals: ${JSON.stringify(totals)}`);
      const moves = await cells('partner-history');
      expect(moves.map((m) => m[2]).join(' | ') === '1 dona | 0,2 kg | 0,1 kg | 2 dona', `quantities, newest first: ${JSON.stringify(moves)}`);
      const [when, , , where, person] = moves[0];
      const { at } = (await db.query('select max(created_at) as at from stock_transactions')).rows[0];
      const two = (n) => String(n).padStart(2, '0');
      const posted = `${two(at.getDate())}.${two(at.getMonth() + 1)}.${at.getFullYear()} ${two(at.getHours())}:${two(at.getMinutes())}`;
      expect(when === posted && /^Asosiy sklad A-01 · KIR-\S+ · Yuk mashinasida keldi$/.test(where) && person === 'Operator Test', `the newest receipt: ${JSON.stringify(moves[0])}`);
      await waitText(O, '[data-test=partner-history] h2', /^Kirimlar tarixi \(4\)$/);
      await waitText(O, '[data-test=partner-details]', /Ta'minotchi · SUP-2.*\+998 90 000 00 01/);
      expect(await O.locator('[data-test=edit-partner]').count() === 0, 'the operator sees the edit button');
    });

    await check("Tarix and the product page name the supplier of a receipt, and the name opens the supplier's page; a dispatch names nobody", async () => {
      await postLine('dispatch', 'TEST-1', 'A-01', 1, 'MIJ-1', opT); // only the database knows this customer
      await go(V, 'history', 'Tarix');
      await V.selectOption('[data-test=log-act]', 'dispatch');
      await V.waitForFunction(() => { // the list is filtered when only dispatches are left
        const kinds = [...document.querySelectorAll('[data-test=hist-row] .badge')].map((b) => b.textContent);
        return kinds.length > 0 && kinds.every((k) => k === 'Chiqim' || k === 'Spisanie');
      }, null, { timeout: 8000 });
      expect(await V.locator('[data-test=move-partner]').count() === 0 && !(await V.textContent('#view')).includes('Eski xaridor'), 'a dispatch names someone');
      await V.selectOption('[data-test=log-act]', 'receipt');
      const brought = V.locator('[data-test=hist-row]', { hasText: "Ta'minotchi: Ikkinchi ta'minotchi" });
      await brought.first().waitFor({ timeout: 8000 });
      expect(await brought.count() === 4, `receipts that name the supplier: ${await brought.count()}, expected 4`);
      await brought.first().locator('[data-test=move-partner]').click();
      await waitText(V, '[data-test=partner-history] h2', /^Kirimlar tarixi \(4\)$/);
      expect(await V.locator('[data-test=edit-partner]').count() === 0, 'the viewer sees the edit button');
      await openProduct(V, 'TEST-1');
      expect(!(await V.textContent('[data-test=product-history]')).includes('Eski xaridor'), 'the product page names a customer');
      await V.locator('[data-test=product-history] tr', { hasText: "Ta'minotchi: Test ta'minotchi" }).locator('[data-test=move-partner]').click();
      await waitText(V, '[data-test=partner-history] h2', /^Kirimlar tarixi \(1\)$/);
      await waitText(V, '[data-test=partner-totals]', /TEST-1.*10 dona/);
      await waitText(V, '[data-test=partner-history]', /A-01 · KIR-\S+ · FAK-1/);
    });

    await check('a supplier switched off on their page keeps the history, and Kirim no longer offers them', async () => {
      await openSupplier(A, "Ikkinchi ta'minotchi");
      await A.click('[data-test=edit-partner]');
      await A.waitForSelector('#dlg[open] input[name=active]');
      await A.uncheck('#dlg input[name=active]');
      await finishDialog(A);
      await waitText(A, '[data-test=partner-details]', /Nofaol/);
      await waitText(A, '[data-test=partner-history] h2', /^Kirimlar tarixi \(4\)$/);
      await openProduct(O, 'TEST-1');
      await O.click('[data-test=product-actions] [data-test=act-in]');
      await O.waitForSelector('#dlg[open] [data-test=mv-partner]');
      const options = await O.locator('#dlg [data-test=mv-partner] option').allTextContents();
      expect(options.length === 2 && options[1] === "Test ta'minotchi (SUP-1)", `the supplier list offers: ${options.join(' | ')}`);
      await O.click('#dlg button:has-text("Bekor qilish")');
    });

    await check("phone: a very long supplier name does not push Kirim, the supplier's page or Tarix off the screen", async () => {
      const longName = 'Juda uzun nomli firma '.repeat(7).trim(); // 153 letters; the database takes 160
      const longId = await savePartner({ kind: 'supplier', code: 'SUP-UZUN', name: longName });
      const cph = await openAs(browser, 'operator@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const C = cph.page;
      const sideways = () => C.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await openProduct(C, 'TEST-1');
      await C.click('[data-test=product-actions] [data-test=act-in]');
      await C.waitForSelector('#dlg[open] [data-test=mv-partner]');
      await C.fill('#dlg [data-test=mv-qty]', '1');
      await C.selectOption('#dlg [data-test=mv-partner]', longId);
      const dialog = await C.evaluate(() => { const d = document.getElementById('dlg'); return d.scrollWidth - d.clientWidth; });
      await finishDialog(C);
      await go(C, 'history', 'Tarix');
      await C.waitForSelector('[data-test=move-partner]');
      const history = await sideways();
      await C.locator('[data-test=move-partner]', { hasText: longName }).click();
      await C.waitForSelector('[data-test=partner-history]');
      const supplier = await sideways();
      await shot(C, 'phone-supplier.png');
      await cph.ctx.close();
      expect(dialog <= 0 && history <= 1 && supplier <= 1, `cut off on the right: Kirim by ${dialog}px, Tarix by ${history}px, the supplier's page by ${supplier}px`);
    });

    await check('no screen or form shows a sale price or a customer; a sale price that is in the database survives an edit in both forms', async () => {
      const made = await rpc('save_product', { p_id: null, p_expected_version: null,
        p_data: { sku: 'NARX-1', name: 'Narxli tovar', unit_code: 'dona', cost_price: 40000, sale_price: 77777.5 } }, mgT);
      expect(made.status === 200, `save_product: ${made.status} ${JSON.stringify(made.json)}`);
      const tag = await rpc('create_qr_tag', { p_idempotency_key: randomUUID(), p_product: made.json.id, p_location: await placeIdOf('A-01'), p_qty: '3', p_receive: true }, mgT);
      expect(tag.status === 200, `create_qr_tag: ${tag.status} ${JSON.stringify(tag.json)}`);
      const saved = async () => (await db.query("select name, sale_price::float8 as sale from products where sku = 'NARX-1'")).rows[0];
      const found = []; // every place where something is wrong, so one run names them all
      // What is on the screen: the texts, the values typed in the open form, and the hints inside empty boxes.
      const look = async (where) => {
        const text = await A.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('#dlg[open] input, #dlg[open] textarea')].map((e) => `${e.name} ${e.value} ${e.placeholder}`)].join('\n'));
        const hit = text.match(/.*(77\s?777|sotuv|sale_price|mijoz|xaridor).*/i);
        if (hit) found.push(`${where}: ${hit[0].trim()}`);
      };
      const cancel = async () => { await A.click('#dlg button:has-text("Bekor qilish")'); await A.waitForSelector('#dlg:not([open])', { state: 'attached' }); };

      await go(A, 'products', 'Katalog');
      await A.waitForSelector('[data-test=product-card]:has-text("NARX-1")');
      await look('the catalogue');
      await A.click('[data-test=new-product]');
      await A.waitForSelector('#dlg[open] input[name=sku]');
      await look('a new product');
      await cancel();
      await openProduct(A, 'NARX-1');
      await waitText(A, '[data-test=product-details]', /Tan narxi.*40\s?000/);
      await look('the product page');
      await A.click('[data-test=product-actions] [data-test=act-out]');
      await A.waitForSelector('#dlg[open] [data-test=mv-qty]');
      await look('Chiqim');
      await cancel();
      await A.click('[data-test=edit-product]');
      await A.waitForSelector('#dlg[open] input[name=sku]');
      await look('the product form');
      await A.fill('#dlg input[name=name]', 'Narxli tovar, ikkinchi nom');
      await finishDialog(A);
      const first = await saved();
      if (first.name !== 'Narxli tovar, ikkinchi nom' || first.sale !== 77777.5) found.push(`saved from the product page: ${JSON.stringify(first)}`);

      await openRow(A, 'Qator A, 1-rafa');
      await A.click('[data-test=add-item]');
      await A.waitForSelector('#dlg[open] [data-test=item-name]');
      await look('a new product in a row');
      await cancel();
      await A.locator('[data-test=item-row]', { hasText: 'Narxli tovar' }).locator('[data-test=act-edit]').click();
      await A.waitForSelector('#dlg[open] [data-test=item-name]');
      await look('the form in a row');
      await A.fill('#dlg [data-test=item-name]', 'Narxli tovar, uchinchi nom');
      await finishDialog(A);
      const second = await saved();
      if (second.name !== 'Narxli tovar, uchinchi nom' || second.sale !== 77777.5) found.push(`saved from the row: ${JSON.stringify(second)}`);

      await onTag(A, tag.json.code);
      await waitText(A, '[data-test=tag-product]', /Tan narxi.*40\s?000/);
      await look('the label page');
      await openMenu(A);
      await look('the menu');
      await A.click('.nav-scrim');
      expect(found.length === 0, found.join('; '));
    });

    await check('a code typed with spaces is saved with dashes in every form; Russian letters are refused in Uzbek', async () => {
      const codeInDb = async (table, column, value) => (await db.query(`select code from ${table} where ${column} = $1`, [value])).rows.map((r) => r.code).join(' ');
      await go(A, 'rows', 'Qatorlar');
      await A.locator('[data-test=wh-chip]', { hasText: 'Asosiy sklad' }).click();
      const newRow = async (code, rowName) => {
        await A.click('[data-test=new-row]');
        await A.waitForSelector('#dlg[open] input[name=code]');
        await A.fill('#dlg input[name=code]', code);
        await A.fill('#dlg input[name=name]', rowName);
      };
      await newRow('B 1 qator', 'B 1');
      await finishDialog(A);
      expect(await codeInDb('locations', 'name', 'B 1') === 'B-1-QATOR', `the row was saved as: ${await codeInDb('locations', 'name', 'B 1')}`);
      await newRow('Б 2', 'Kirill qator');
      await A.click('#dlg button[type=submit]');
      await waitText(A, '#dlg [role=alert]', /Kodda faqat lotin harflari/);
      await A.click('#dlg button:has-text("Bekor qilish")');
      expect(await codeInDb('locations', 'name', 'Kirill qator') === '', 'a row with Russian letters in the code was saved');

      await A.click('[data-test=wh-add]');
      await A.waitForSelector('#dlg[open] input[name=code]');
      await A.fill('#dlg input[name=code]', 'sklad 3');
      await A.fill('#dlg input[name=name]', 'Uchinchi sklad');
      await finishDialog(A);
      expect(await codeInDb('warehouses', 'name', 'Uchinchi sklad') === 'SKLAD-3', `the warehouse was saved as: ${await codeInDb('warehouses', 'name', 'Uchinchi sklad')}`);

      await openRow(A, 'B 1');
      await A.click('[data-test=add-item]');
      await A.waitForSelector('#dlg[open] [data-test=item-name]');
      await A.fill('#dlg [data-test=item-sku]', 'kod 5');
      await A.fill('#dlg [data-test=item-name]', 'Qator tovari');
      await finishDialog(A);
      const sku = async (productName) => (await db.query('select sku from products where name = $1', [productName])).rows.map((r) => r.sku).join(' ');
      expect(await sku('Qator tovari') === 'KOD-5', `the product from the row was saved as: ${await sku('Qator tovari')}`);

      await go(A, 'products', 'Katalog');
      await A.click('[data-test=new-product]');
      await A.waitForSelector('#dlg[open] [data-test=p-sku]');
      await A.fill('#dlg [data-test=p-sku]', 'stol 2.m');
      await A.fill('#dlg [data-test=p-name]', 'Katalog tovari');
      await finishDialog(A);
      expect(await sku('Katalog tovari') === 'STOL-2.M', `the product from the catalogue was saved as: ${await sku('Katalog tovari')}`);

      await go(A, 'partners', "Ta'minotchilar");
      await A.click('button:text-is("+ Yangi")');
      await A.waitForSelector('#dlg[open] input[name=code]');
      await A.fill('#dlg input[name=code]', 'tam 9');
      await A.fill('#dlg input[name=name]', 'Probelli ta\'minotchi');
      await finishDialog(A);
      expect(await codeInDb('partners', 'name', "Probelli ta'minotchi") === 'TAM-9', `the supplier was saved as: ${await codeInDb('partners', 'name', "Probelli ta'minotchi")}`);
    });

    await check('a label that is out of date says so, and the operator corrects its quantity and place without moving goods', async () => {
      const made = await rpc('save_product', { p_id: null, p_expected_version: null,
        p_data: { sku: 'YORLIQ-1', name: 'Yorliqli stul', unit_code: 'dona', cost_price: 0 } }, mgT);
      expect(made.status === 200, `save_product: ${made.status} ${JSON.stringify(made.json)}`);
      const [from, to] = [await placeIdOf('A-01'), await placeIdOf('A-03')];
      const stock = async (type, lines) => {
        const r = await rpc('post_stock_document', { p_doc_type: type, p_idempotency_key: randomUUID(), p_lines: lines,
          p_partner_id: null, p_reference: 'YORLIQ', p_note: '' }, opT);
        expect(r.status === 200, `${type}: ${r.status} ${JSON.stringify(r.json)}`);
      };
      const tag = await rpc('create_qr_tag', { p_idempotency_key: randomUUID(), p_product: made.json.id, p_location: from, p_qty: '8', p_receive: true }, opT);
      expect(tag.status === 200, `create_qr_tag: ${tag.status} ${JSON.stringify(tag.json)}`);
      const code = tag.json.code;
      const label = async () => (await db.query('select qty::float8 as qty, location_id from qr_tags where code = $1', [code])).rows[0];
      const open = async () => { await go(Q, 'scan', 'Skaner'); await onTag(Q, code); await Q.waitForSelector('#view [data-test=tag-where]'); };
      const figures = () => Q.$$eval('[data-test=tag-where] .kv3 b', (els) => els.map((e) => e.textContent).join(' | '));
      const edit = async () => { await Q.locator('[data-test=tag-act]', { hasText: 'Tahrirlash' }).click(); await Q.waitForSelector('#dlg[open] [data-test=tag-shelf]'); };

      // Four of the eight leave the shelf without the label.
      await stock('dispatch', [{ product_id: made.json.id, location_id: from, qty: 4 }]);
      await open();
      await waitText(Q, '[data-test=tag-stale]', /joyda 4 dona bor, yorliqlarda esa 8 dona/);
      expect(await figures() === '4 dona | 8 dona | 0 dona', `the figures of the out-of-date label: ${await figures()}`);
      const documents = async () => Number((await db.query('select count(*) from stock_documents')).rows[0].count);
      const before = await documents();
      await edit();
      await waitText(Q, '#dlg [data-test=tag-shelf]', /Bu joyda 4 dona bor/);
      await Q.fill('#dlg [data-test=tag-qty-edit]', '100');
      await Q.click('#dlg button[type=submit]');
      await waitText(Q, '#dlg [role=alert]', /ko.pi bilan 4 yozish mumkin/);
      expect(!/free on this shelf/.test(await Q.textContent('#dlg [role=alert]')), 'the refusal is in English');
      await Q.click('#dlg [data-test=tag-use-shelf]');
      await finishDialog(Q);
      await waitText(Q, '[data-test=tag-where]', /4 dona.*4 dona.*0 dona/);
      expect((await Q.locator('[data-test=tag-stale]').count()) === 0, 'the warning stayed after the correction');
      expect((await label()).qty === 4 && await documents() === before, `the label says ${(await label()).qty}; documents ${await documents()} (before ${before})`);
      await waitText(Q, '[data-test=tag-history]', /miqdor: 8 → 4/);
      await edit();
      await Q.fill('#dlg [data-test=tag-info-edit]', 'Faqat izoh');
      await finishDialog(Q);
      await waitText(Q, '[data-test=tag-info]', /Faqat izoh/);
      expect((await label()).qty === 4, 'editing the info alone changed the quantity');

      // Ten more arrive: the label can take them.
      await stock('receipt', [{ product_id: made.json.id, location_id: from, qty: 10 }]);
      await open();
      await waitText(Q, '[data-test=tag-more]', /Tahrirlash/);
      await edit();
      await waitText(Q, '#dlg [data-test=tag-use-shelf]', /14 dona deb yozish/);
      await Q.click('#dlg [data-test=tag-use-shelf]');
      await finishDialog(Q);
      await waitText(Q, '[data-test=tag-where]', /14 dona.*14 dona.*0 dona/);

      // The goods are moved by the stock screen: the label is put where they are now.
      await stock('transfer', [{ product_id: made.json.id, from_location_id: from, to_location_id: to, qty: 14 }]);
      await open();
      await waitText(Q, '[data-test=tag-stale]', /joyda 0 dona bor/);
      const moved = await documents();
      await edit();
      await Q.selectOption('#dlg [data-test=tag-location-edit]', to);
      await waitText(Q, '#dlg [data-test=tag-shelf]', /Bu joyda 14 dona bor/);
      await finishDialog(Q);
      await waitText(Q, '[data-test=tag-location]', /A-03/);
      await waitText(Q, '[data-test=tag-history]', /joy: Asosiy sklad · A-01 → Asosiy sklad · A-03/);
      expect((await label()).location_id === to && (await label()).qty === 14 && await documents() === moved, 'the label or the documents are not as expected');
      await shot(Q, 'label-corrected.png');
    });

    await check('the product lists have a search by name, code or barcode; a tap picks the product, and one already in the row is named, not offered again', async () => {
      const extra = [...Array.from({ length: 11 }, (_, i) => [`QID-${String(i + 1).padStart(2, '0')}`, `Qidiruv kursi ${i + 1}`]),
        ['QID-12', 'O‘rindiq Buxoro', '4600000000028']];
      for (const [sku, name, barcode] of extra) {
        const r = await rpc('save_product', { p_id: null, p_expected_version: null,
          p_data: { sku, name, unit_code: 'dona', cost_price: 0, ...(barcode ? { barcode } : {}) } }, mgT);
        expect(r.status === 200, `save_product: ${r.status} ${JSON.stringify(r.json)}`);
      }
      const chair = await productIdOf('QID-12');
      await M.reload(); // the app keeps the product list for a minute
      await M.waitForFunction(() => document.getElementById('view')?.dataset.route);
      await openRow(M, 'Qator A, 3-rafa');
      await M.click('[data-test=add-item]');
      await M.waitForSelector('#dlg[open] [data-test=pick-search]');
      expect(await M.evaluate(() => document.activeElement?.dataset.test) !== 'pick-search', 'the dialog opens in the search box, so a phone would raise its keyboard at once');
      const search = M.locator('#dlg [data-test=pick-search]');
      const hits = M.locator('#dlg [data-test=pick-hits]');
      const offered = async () => (await hits.locator('button').allTextContents()).join('|');
      await search.fill('qid');
      expect(await hits.locator('button').count() === 10, `offered: ${await offered()}`);
      expect((await hits.textContent()).includes('Yana 2 ta bor'), 'the rest is not announced');
      await search.fill('bux orindiq');
      expect(await offered() === 'QID-12 · O‘rindiq Buxoro', `words in any order, without the apostrophe: ${await offered()}`);
      await search.fill('4600000000028');
      expect(await offered() === 'QID-12 · O‘rindiq Buxoro', `barcode: ${await offered()}`);
      await search.fill('yorliqli');
      expect(await offered() === '' && /YORLIQ-1 · Yorliqli stul.*shu qatorda bor/.test(await hits.textContent()), `a product already in the row: ${await hits.textContent()}`);
      await search.fill('zzzz');
      expect(await hits.textContent() === 'Bunday tovar topilmadi.', await hits.textContent());
      await search.fill('buxoro');
      await search.press('Enter');
      expect(await M.locator('#dlg[open]').count() === 1, 'the search key sent the form');
      expect(await M.inputValue('#dlg [data-test=item-existing]') === chair, 'the search key did not pick the only match');
      expect(await M.locator('#dlg [data-test=item-name]').isHidden(), 'the new-product fields stay for a product that exists');
      await M.selectOption('#dlg [data-test=item-existing]', '');
      expect(await M.locator('#dlg [data-test=item-name]').isVisible(), 'the new-product fields did not come back');
      await search.fill('bux');
      await hits.locator('button').click();
      expect(await M.inputValue('#dlg [data-test=item-existing]') === chair && await hits.isHidden() && await search.inputValue() === '', 'a tap did not pick the product');
      const count = async () => Number((await db.query('select count(*) from products')).rows[0].count);
      const before = await count();
      await M.fill('#dlg [data-test=item-qty]', '3');
      await finishDialog(M);
      await waitDb(() => dbStock('A-03', 'QID-12'), 3, 'QID-12 in A-03');
      expect(await count() === before, 'another product was made');

      // The two label dialogs have the same search.
      await go(Q, 'scan', 'Skaner');
      await Q.click('[data-test=new-tag]');
      await Q.waitForSelector('#dlg[open] [data-test=tag-qty]');
      await Q.fill('#dlg [data-test=pick-search]', '4600000000011');
      await Q.locator('#dlg [data-test=pick-hits] button').click();
      expect(await Q.inputValue('#dlg [data-test=tag-product-select]') === await productIdOf('TEST-1'), 'new label: the search did not pick the product');
      await Q.click('#dlg button:has-text("Bekor qilish")');
      await go(Q, 'scan', 'Skaner');
      await onTag(Q, (await db.query("select code from qr_tags t join products p on p.id = t.product_id where p.sku = 'YORLIQ-1'")).rows[0].code);
      await Q.locator('[data-test=tag-act]', { hasText: 'Tahrirlash' }).click();
      await Q.waitForSelector('#dlg[open] [data-test=tag-shelf]');
      await Q.fill('#dlg [data-test=pick-search]', 'buxoro');
      await Q.locator('#dlg [data-test=pick-hits] button').click();
      expect(await Q.inputValue('#dlg [data-test=tag-product-edit]') === chair, 'label edit: the search did not pick the product');
      await waitText(Q, '#dlg [data-test=tag-shelf]', /Bu joyda 3 dona bor/);
      await Q.click('#dlg button:has-text("Bekor qilish")');
    });

    await check('a manager removes a product: a never-used one is deleted, a used one leaves the catalogue and can come back; goods and labels stop it', async () => {
      for (const [sku, name] of [['RM-1', 'Keraksiz tovar'], ['RM-2', 'Eski tovar']]) {
        const r = await rpc('save_product', { p_id: null, p_expected_version: null, p_data: { sku, name, unit_code: 'dona', cost_price: 0 } }, mgT);
        expect(r.status === 200, `save_product: ${r.status} ${JSON.stringify(r.json)}`);
      }
      const [place, old] = [await placeIdOf('A-01'), await productIdOf('RM-2')];
      const post = async (type, qty) => {
        const r = await rpc('post_stock_document', { p_doc_type: type, p_idempotency_key: randomUUID(),
          p_lines: [{ product_id: old, location_id: place, qty }], p_partner_id: null, p_reference: 'RM', p_note: '' }, opT);
        expect(r.status === 200, `${type}: ${r.status} ${JSON.stringify(r.json)}`);
      };
      const stopped = async (why) => {
        await openProduct(M, 'RM-2');
        await M.click('[data-test=act-remove]');
        await waitText(M, '#dlg[open] [data-test=remove-blocked]', why);
        await M.click('#dlg button:has-text("Yopish")');
        await M.waitForSelector('#dlg:not([open])', { state: 'attached' });
      };
      const activeOf = async (sku) => (await db.query('select active from products where sku = $1', [sku])).rows[0]?.active ?? 'gone';
      const cards = () => M.$$eval('[data-test=product-card]', (els) => els.map((e) => e.textContent).join(' '));

      await post('receipt', 5);
      await post('dispatch', 3);
      await M.reload(); // the app keeps the product list for a minute
      await M.waitForFunction(() => document.getElementById('view')?.dataset.route);
      await stopped(/hali 2 dona bor/);
      const tag = await rpc('create_qr_tag', { p_idempotency_key: randomUUID(), p_product: old, p_location: place, p_qty: '1', p_receive: false }, opT);
      expect(tag.status === 200, `create_qr_tag: ${tag.status} ${JSON.stringify(tag.json)}`);
      await post('dispatch', 2);
      await stopped(/faol QR yorliq bor/);
      const listed = () => M.textContent('[data-test=product-labels]');
      expect((await listed()).includes(tag.json.code), 'a label in use is not listed with its product');
      const gone = await rpc('delete_qr_tag', { p_tag: tag.json.id,
        p_expected_version: (await db.query('select version from qr_tags where id = $1', [tag.json.id])).rows[0].version }, mgT);
      expect(gone.status === 200, `delete_qr_tag: ${gone.status} ${JSON.stringify(gone.json)}`);
      await openProduct(M, 'RM-2');
      expect(!(await listed()).includes(tag.json.code), 'the deleted label is still listed with its product');

      // A used product: listed only under "O'chirilgan", and the AI report no longer orders it.
      await go(M, 'ai', 'AI yordamchi');
      await waitText(M, '[data-test=ai-panel]', /Eski tovar/);
      await openProduct(M, 'RM-2');
      await M.click('[data-test=act-remove]');
      await waitText(M, '#dlg[open] [data-test=remove-what]', /tarixi saqlanadi/);
      await clearToast(M);
      await finishDialog(M);
      await waitText(M, '#toast', /Tovar o.chirildi/);
      await M.waitForSelector('[data-test=product-list]');
      expect(!(await cards()).includes('RM-2') && await activeOf('RM-2') === false, 'the removed product is still listed');
      await go(M, 'ai', 'AI yordamchi');
      await waitText(M, '[data-test=ai-panel]', /TEST-1/);
      expect(!/Eski tovar/.test(await M.textContent('[data-test=ai-panel]')), 'the AI report still names the removed product');
      await go(M, 'products', 'Katalog');
      await M.locator('.chip[data-filter=inactive]').click();
      await M.locator('[data-test=product-card]', { hasText: 'RM-2' }).click();
      await M.waitForSelector('[data-test=product-removed]');
      expect(await M.locator('[data-test=act-in]').count() === 0, 'a removed product still offers receipts');
      await clearToast(M);
      await M.click('[data-test=act-restore]');
      await waitText(M, '#toast', /Tovar qaytarildi/);
      await M.waitForSelector('[data-test=act-in]');
      expect(await activeOf('RM-2') === true, 'the product did not come back');

      // A product that was never used is deleted for good.
      await go(M, 'products', 'Katalog');
      await M.locator('.chip[data-filter=all]').click();
      await openProduct(M, 'RM-1');
      await M.click('[data-test=act-remove]');
      await waitText(M, '#dlg[open] [data-test=remove-what]', /butunlay/);
      await clearToast(M);
      await finishDialog(M);
      await waitText(M, '#toast', /Tovar o.chirildi/);
      await M.waitForSelector('[data-test=product-list]');
      expect(!(await cards()).includes('RM-1') && await activeOf('RM-1') === 'gone', 'the unused product is still there');
      await openProduct(Q, 'TEST-1');
      expect(await Q.locator('[data-test=act-remove]').count() === 0, 'the operator is offered to remove a product');
    });

    await q1.ctx.close();
    await mq.ctx.close();
    await ph2.ctx.close();

    await check('no uncaught errors, no failed app files and no console errors in any session', async () => {
      const all = sessions.flatMap((s) => s.errors);
      const kinds = [...new Set(all)].map((m) => `${all.filter((x) => x === m).length} x ${m}`);
      expect(all.length === 0, `${all.length} problems:\n${kinds.join('\n')}`);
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
