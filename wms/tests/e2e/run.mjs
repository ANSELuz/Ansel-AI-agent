// TEST ONLY. End-to-end run: a fresh database, the test gateway, the real app in Chromium, and API-level security checks.
//   node run.mjs                 (from wms/tests/e2e, after npm install)
//   KEEP_DB=1 node run.mjs       keep the database for inspection
// Requires a local PostgreSQL (PGHOST, PGPORT, PGUSER; defaults in setup-db.mjs) and Playwright with Chromium.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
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

async function go(page, route, heading) {
  await page.evaluate((r) => { location.hash = '#/' + r; }, route);
  await page.waitForFunction((h) => (document.querySelector('#view h1')?.textContent || '').includes(h), heading, { timeout: 15000 });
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
      await go(A, 'products', 'Tovarlar');
      await A.click('button:has-text("+ Yangi tovar")');
      await A.waitForSelector('#dlg[open] input[name=sku]');
      await A.fill('#dlg input[name=sku]', 'test-1');
      await A.fill('#dlg input[name=barcode]', '4600000000011');
      await A.fill('#dlg input[name=name]', 'Test tovar');
      await A.fill('#dlg input[name=min_stock]', '5');
      await A.fill('#dlg input[name=cost_price]', '1000');
      await A.fill('#dlg input[name=sale_price]', '1500');
      await A.click('#dlg button[type=submit]');
      await A.waitForSelector('#view td:has-text("TEST-1")');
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
      await go(O, 'products', 'Tovarlar');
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
      await go(O, 'stock', 'Qoldiq');
      await O.fill('[data-test=stock-search]', 'TEST');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=qty]').length >= 2, null, { timeout: 8000 });
      const texts = await O.locator('[data-test=qty]').allInnerTexts();
      expect(texts.includes('7 dona') && texts.includes('2 dona'), `quantities shown: ${texts.join(' | ')}`);
    });

    await check('menu: Chiqim is gone for the operator; the movement history is in the menu', async () => {
      const nav = await O.textContent('#nav');
      expect(!/Chiqim|Analitika/.test(nav), `operator still sees Chiqim or Analitika: ${nav}`);
      expect(/Harakatlar tarixi/.test(nav), `movement history missing from menu: ${nav}`);
    });

    await check('history shows who took what and when: the row dispatch has the operator, -4 dona and row A-01', async () => {
      await go(O, 'history', 'Harakatlar tarixi');
      await O.fill('[data-test=history-product]', 'TEST-1');
      await O.selectOption('[data-test=history-type]', 'dispatch');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=history-row]').length === 1, null, { timeout: 8000 });
      const text = await O.locator('[data-test=history-row]').first().innerText();
      // The app writes the minus sign as U+2212, so both forms are accepted.
      expect(text.includes('Operator Test') && text.includes("Olindi") && /[-\u2212]4 dona/.test(text) && text.includes('A-01'),
        `history row: ${text}`);
    });

    await check('history filter by person: an unknown name shows no rows, the operator name shows rows again', async () => {
      await O.fill('[data-test=history-person]', 'Nomalum Kishi');
      await O.waitForFunction(() => /Harakat yo'q/.test(document.querySelector('#view')?.textContent || ''), null, { timeout: 8000 })
        .catch(async (err) => {
          const view = (await O.textContent('#view')).replace(/\s+/g, ' ').slice(0, 400);
          throw new Error(`no empty-state text after the unknown-name filter (${err.message}); #view: ${view}`);
        });
      await O.fill('[data-test=history-person]', 'Operator Test');
      await O.waitForFunction(() => document.querySelectorAll('[data-test=history-row]').length >= 1, null, { timeout: 8000 });
    });

    await check('operator cannot open adjustments or the activity log', async () => {
      await go(O, 'adjust', 'Bosh sahifa');
      await waitText(O, '#toast', /ochiq emas/);
      expect(!/Faollik jurnali|Foydalanuvchilar|Tuzatish/.test(await O.textContent('#nav')), 'operator sees manager-only menu items');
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
      await P.click('.nav-lang button[data-lang=ru]');
      await P.waitForFunction(() => document.querySelector('#nav a[data-route=dashboard]')?.textContent === 'Главная');
      expect((await P.textContent('#whoRole')) === 'Менеджер', 'role name not translated');
      expect((await P.textContent('#logoutBtn')) === 'Выйти', 'top bar not translated');
      await P.reload();
      await P.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await go(P, 'locations', 'Склады');
      expect(await P.locator('button:has-text("Открыть")').count() > 0, 'warehouse buttons are not in Russian');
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

    await check('analytics: TEST-1 shows its value at cost, how often it was taken out and how long it lasts', async () => {
      await go(M, 'analytics', 'Analitika va prognoz');
      await M.waitForSelector('[data-test=an-stats]');
      const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
      const led = await db.query(
        `select coalesce(sum(b.qty), 0) as q from stock_balances b join products p on p.id = b.product_id where p.sku = 'TEST-1'`);
      const onHand = Number(led.rows[0].q);
      const cnt = await db.query(
        `select count(distinct d.id)::int as n from stock_documents d
           join stock_transactions t on t.document_id = d.id join products p on p.id = t.product_id
          where d.doc_type = 'dispatch' and p.sku = 'TEST-1' and t.created_at >= now() - interval '30 days'`);
      const row = M.locator('#view tr', { hasText: 'TEST-1' }).first();
      await row.waitFor({ timeout: 8000 });
      const cells = (await row.locator('td').allInnerTexts()).map((x) => x.trim());
      expect(cells[1].startsWith(String(onHand)), `on hand cell "${cells[1]}" vs ledger ${onHand}`);
      expect(cells[2] === fmt(onHand * 1000), `value cell "${cells[2]}", expected ${fmt(onHand * 1000)} (cost 1000)`);
      expect(cells[3] === String(cnt.rows[0].n), `taken-out count "${cells[3]}" vs ledger ${cnt.rows[0].n}`);
      expect(/kun|kam/.test(cells[6]), `days-left cell "${cells[6]}"`);
      const insights = await M.textContent('[data-test=an-insights]');
      expect(/Tarixda atigi/.test(insights), `new-database history note missing: ${insights}`);
      expect(/Test tovar/.test(insights), `the most taken-out product is not named in the insights: ${insights}`);
    });

    await check('stale edit is refused: second save of the same product shows the conflict message', async () => {
      const p2 = await mg.ctx.newPage();
      await watch(p2, mg.errors, 'manager-tab2');
      await p2.goto(gw.url + '/');
      await p2.waitForSelector('#app:not([hidden])', { timeout: 15000 });
      await go(p2, 'products', 'Tovarlar');
      await p2.click('button:has-text("Tahrirlash")');
      await p2.waitForSelector('#dlg[open] input[name=name]');
      await go(M, 'products', 'Tovarlar');
      await M.click('button:has-text("Tahrirlash")');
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
      await go(V, 'products', 'Tovarlar');
      expect(await V.locator('button:has-text("+ Yangi tovar")').count() === 0, 'viewer sees new-product button');
      expect(await V.locator('button:has-text("Tahrirlash")').count() === 0, 'viewer sees edit buttons');
      await go(V, 'documents', 'Hujjatlar');
      await V.waitForSelector('[data-test=doc-row]');
      expect(await V.locator('[data-test=doc-row]').count() >= 3, 'viewer should see the documents');
      await V.locator('[data-test=doc-row]').first().click();
      await V.waitForSelector('#dlg[open]');
      await waitText(V, '#dlg', /TEST-1/);
      await V.click('#dlg button[type=submit]');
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

    await check("viewer sees the movement history: the manager's row receipt of 7 with the person and the time", async () => {
      await go(V, 'history', 'Harakatlar tarixi');
      await V.fill('[data-test=history-product]', 'TEST-1');
      await V.selectOption('[data-test=history-type]', 'receipt');
      await V.waitForFunction(() => [...document.querySelectorAll('[data-test=history-row]')]
        .some((r) => r.innerText.includes('Menejer Test')), null, { timeout: 8000 });
      const rows = await V.locator('[data-test=history-row]').allInnerTexts();
      expect(rows.some((x) => x.includes('Menejer Test') && x.includes("Qo'shildi") && x.includes('+7 dona') && x.includes('A-03')),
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
      await go(A, 'documents', 'Hujjatlar');
      await A.waitForSelector('[data-test=doc-row]');
      await A.locator('[data-test=doc-row]').first().click();
      await A.waitForSelector('#dlg[open]');
      await waitText(A, '#dlg', /TEST-1/);
      await A.click('#dlg button[type=submit]');
    });

    // ---------- 7. layout on phone, tablet and desktop ----------
    await check('phone: no sideways scrolling, menu is a drawer that opens and closes', async () => {
      const ph = await openAs(browser, 'operator@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const P = ph.page;
      await go(P, 'receive', 'Kirim — tovar');
      const overflow = await P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow <= 1, `page is ${overflow}px wider than the phone screen`);
      expect(await P.isHidden('#nav'), 'nav should be hidden on phone until the menu is opened');
      await P.screenshot({ path: path.join(shots, 'phone-receive.png') });
      await P.click('#menuBtn');
      expect(await P.isVisible('#nav'), 'menu did not open');
      await P.click('#nav a[data-route="stock"]');
      await go(P, 'stock', 'Qoldiq');
      expect(await P.isHidden('#nav'), 'menu should close after choosing a page');
      const o2 = await P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(o2 <= 1, `stock page is ${o2}px wider than the phone screen`);
      await P.screenshot({ path: path.join(shots, 'phone-stock.png') });
      // The history table and a warehouse row with its take-out buttons are wider than a form: check them too.
      await go(P, 'history', 'Harakatlar tarixi');
      await P.waitForSelector('[data-test=history-row]');
      const o3 = await P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(o3 <= 1, `history page is ${o3}px wider than the phone screen`);
      await go(P, 'locations', 'Skladlar');
      await P.locator('tr', { hasText: 'M1' }).locator('[data-test=open-warehouse]').click();
      await waitText(P, '#view h1', /Sklad: Asosiy sklad/);
      await P.locator('tr', { hasText: 'A-01' }).locator('[data-test=open-row]').click();
      await waitText(P, '[data-test=row-panel]', /TEST-1/);
      const o4 = await P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(o4 <= 1, `warehouse row panel is ${o4}px wider than the phone screen`);
      await P.screenshot({ path: path.join(shots, 'phone-row.png') });
      await ph.ctx.close();
    });

    await check('phone: the analytics page (wide table) does not scroll sideways', async () => {
      const mph = await openAs(browser, 'manager@test.local', null, { viewport: { width: 390, height: 844 }, isMobile: true, dsf: 2 });
      const MP = mph.page;
      await go(MP, 'analytics', 'Analitika va prognoz');
      await MP.waitForSelector('[data-test=an-stats]');
      const over = await MP.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over <= 1, `analytics page is ${over}px wider than the phone screen`);
      await MP.screenshot({ path: path.join(shots, 'phone-analytics.png') });
      await mph.ctx.close();
    });

    await check('native shell: the back button closes the menu, goes to the dashboard, then leaves the app', async () => {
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
      await go(N, 'stock', 'Qoldiq');
      await N.click('#menuBtn');
      expect(await N.isVisible('#nav'), 'menu did not open');
      await N.evaluate(() => window.__backHandler());
      expect(await N.isHidden('#nav'), 'back should close the open menu first');
      expect(await N.evaluate(() => window.__exited) === false, 'the app must not close yet');
      await N.evaluate(() => window.__backHandler());
      await N.waitForFunction(() => location.hash === '#/dashboard', null, { timeout: 10000 });
      expect(await N.evaluate(() => window.__exited) === false, 'back from a page goes to the dashboard, not out of the app');
      await N.evaluate(() => window.__backHandler());
      expect(await N.evaluate(() => window.__exited) === true, 'back on the dashboard leaves the app');
      await nat.ctx.close();
    });

    await check('tablet and desktop: no sideways scrolling, desktop shows the side menu', async () => {
      const tb = await openAs(browser, 'operator@test.local', null, { viewport: { width: 820, height: 1180 } });
      await go(tb.page, 'stock', 'Qoldiq');
      const ov = await tb.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(ov <= 1, `tablet: ${ov}px sideways scroll`);
      await tb.ctx.close();
      const dk = await openAs(browser, 'operator@test.local', null, { viewport: { width: 1366, height: 800 } });
      await go(dk.page, 'stock', 'Qoldiq');
      expect(await dk.page.isVisible('#nav'), 'desktop should show the side menu');
      expect(await dk.page.isHidden('#menuBtn'), 'desktop should not show the menu button');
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
      // UI flows: +10 -4 +3 -2 (moves stay in the total) -1 = 8; the API receipt adds 1 once = 9;
      // the row receipt in warehouse M1 (row A-03) adds 7 = 16
      expect(total === 16, `total ${total}, expected 16`);
      // The integrity check is admin-only, so it runs through the API as the admin, the way the app calls it.
      const integrity = await rpc('check_stock_integrity', {}, adT);
      expect(integrity.status === 200 && Array.isArray(integrity.json) && integrity.json.length === 0,
        `integrity: ${integrity.status} ${JSON.stringify(integrity.json)}`);
    });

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
