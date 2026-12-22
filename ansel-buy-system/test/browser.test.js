// Tayyor faylni haqiqiy brauzerda sinaydi: do'kondagi bir kun, zaxira, telefon, chop etish.
// Playwright o'rnatilmagan bo'lsa, o'tkazib yuboriladi.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { OUT } = require('../build.js');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch { /* o'rnatilmagan */ }

const APP = pathToFileURL(OUT).href;
const clean = (text) => text.replace(/\s+/g, ' ').trim();

// Yozuv saqlangach ekran yangilanadi, shuning uchun natija ko'pi bilan 3 soniya kutiladi.
async function becomes(read, want) {
  let got;
  for (let i = 0; i < 60; i++) {
    got = await read();
    if (JSON.stringify(got) === JSON.stringify(want)) return;
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
  assert.deepEqual(got, want);
}

test('brauzerda', { skip: chromium ? false : "playwright o'rnatilmagan", concurrency: true }, async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const running = [];
  const check = (name, work) => running.push(t.test(name, work)); // hammasi bir vaqtda

  // Har bir sinov o'zining bo'sh brauzerida: { page, dialog, save, ... }
  async function open(start, options = {}) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true, ...options });
    const errors = [];
    const watch = (page) => {
      page.setDefaultTimeout(8000);
      page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(e.message));
      return page;
    };
    const page = watch(await context.newPage());
    await page.addInitScript(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; });
    await page.goto(APP);
    await page.click(`[data-act="start-${start}"]`);
    await page.waitForSelector('.board');
    const dialog = page.locator('dialog[open]').last();
    return {
      context, page, dialog, errors, watch,
      go: async (name) => { await page.evaluate((hash) => { location.hash = hash; }, name); await page.waitForSelector(`main[data-page="${name}"]`); },
      save: () => dialog.locator('button[type=submit]').click(),
      noDialog: () => page.waitForSelector('dialog', { state: 'detached' }),
      text: async (selector) => clean(await page.locator(selector).first().innerText()),
      kassa: () => page.evaluate(() => [App.state.kassa.cash, App.state.kassa.card, App.state.kassa.transfer]),
      done: async () => { assert.deepEqual(errors, []); await context.close(); },
    };
  }

  check("do'kondagi bir kun: tovar, sotuv, qarz, xarajat, kunni yopish", async () => {
    const shop = await open('empty');
    const { page, dialog } = shop;

    await page.click('.guide [data-act="cash-add"]');
    await page.keyboard.type('1500000');
    assert.equal(clean(await page.inputValue('#f-amount')), '1 500 000');
    await page.keyboard.press('Enter');
    await becomes(shop.kassa, [1500000, 0, 0]);

    // Ketma-ket ikki tovar; nomidagi belgilar sahifani buzmaydi
    await page.click('.guide [data-act="product-edit"]');
    const product = { name: 'Stul', cost: '290000', price: '420000', qty: '10', barcode: '4780001112223' };
    for (const [key, value] of Object.entries(product)) await page.fill(`#f-${key}`, value);
    await page.click('[data-act="save-more"]');
    await becomes(() => page.inputValue('#f-name'), '');
    for (const [key, value] of Object.entries({ name: '<b>Divan</b>', cost: '4000000', price: '5500000', qty: '2' })) await page.fill(`#f-${key}`, value);
    await shop.save();
    await shop.noDialog();
    await shop.go('tovarlar');
    assert.equal(await shop.text('.table .main .link'), '<b>Divan</b>');

    // Kirim, puli kassadan
    await page.locator('tr', { hasText: 'Stul' }).locator('[data-mode="in"]').click();
    await page.fill('#f-qty', '5');
    await page.fill('#f-cost', '300000');
    await page.selectOption('#f-method', 'cash');
    await shop.save();
    await becomes(shop.kassa, [0, 0, 0]);

    // Skaner bilan sotuv: kursor miqdorda turganda ham kod songa qo'shilib ketmaydi
    await shop.go('sotuv');
    const keyboard = await shop.context.newCDPSession(page);
    const scan = () => Promise.all([...product.barcode, 'Enter'].map((key) => keyboard.send('Input.dispatchKeyEvent', {
      type: 'keyDown', key, text: key === 'Enter' ? '\r' : key, // skanerdek: javob kutmasdan, ketma-ket
    })));
    await scan();
    await page.click('[data-cart="qty"]');
    await scan();
    assert.equal(await page.inputValue('[data-cart="qty"]'), '2');
    await page.fill('[data-cart="discount"]', '40000');
    await page.keyboard.press('F4');
    await page.fill('#f-cash', '1000000');
    assert.equal(await shop.text('dialog .pay-result'), "Qaytim 200 000 so'm");
    await dialog.locator('button[type=submit]').dblclick(); // ikki marta bosilsa ham bitta sotuv
    await page.waitForSelector('.sold');
    assert.equal(await page.evaluate(() => App.state.sales.size), 1);
    await page.keyboard.press('Enter');
    await shop.noDialog();
    assert.deepEqual(await shop.kassa(), [800000, 0, 0]);

    // Qarzga sotuv: mijoz tanlanmasa bo'lmaydi, yangi mijoz shu yerda qo'shiladi
    await page.locator('.tile', { hasText: 'Divan' }).click();
    await page.keyboard.press('F4');
    await page.fill('#f-cash', '2000000');
    await shop.save();
    assert.match(await shop.text('dialog .form-error'), /mijozni tanlang/);
    await page.fill('#customer-search', 'Aziz Karimov');
    await page.keyboard.press('Enter');
    await page.fill('#f-phone', '+998 90 123 45 67');
    await shop.save();
    await page.waitForSelector('.picked');
    await shop.save();
    await page.waitForSelector('.sold');
    await page.keyboard.press('Enter');
    await shop.noDialog();

    // Qarzlar: kim, nima, qancha; qisman to'lov va muddatni surish
    await shop.go('qarzlar');
    assert.equal(await shop.text('.stat.debt strong'), '3 500 000');
    await page.click('[data-value="goods"]');
    assert.match(await shop.text('.table tbody tr'), /Aziz Karimov.*Divan.* 1 dona.*5 500 000|Aziz Karimov.*Divan.* 1 dona.*3 500 000/);
    await page.click('.table [data-act="debt-pay"]');
    await page.fill('#f-amount', '500000');
    await dialog.locator('.seg label', { hasText: 'Karta' }).click();
    await shop.save();
    await becomes(shop.kassa, [2800000, 500000, 0]);
    await page.click('[data-act="debt-due"]');
    await page.click('dialog [data-act="due-in"][data-id="7"]');
    await shop.save();
    await becomes(() => page.evaluate(() => Core.openDebts(App.state)[0].dueDay === Fmt.addDays(Fmt.dayKey(), 7)), true);

    // Bitta stul qaytdi, ijara to'landi
    await shop.go('sotuv');
    await page.click('[data-value="old"]');
    await page.locator('tr', { hasText: '№1' }).locator('.link').click();
    await page.click('dialog [data-act="sale-return"]');
    await dialog.locator('input[name="q0"]').fill('1');
    await shop.save();
    await becomes(shop.kassa, [2400000, 500000, 0]);
    await page.click('dialog [data-act="close-dialog"]');
    await shop.go('kassa');
    await page.click('.page-head [data-kind="out"]');
    await page.fill('#f-amount', '400000');
    await page.selectOption('#f-category', 'rent');
    await shop.save();
    await becomes(shop.kassa, [2000000, 500000, 0]);

    // Kunni yopish: 10 000 kam chiqdi, 1 500 000 olib ketildi, zaxira o'zi saqlandi
    await shop.go('hisobot');
    assert.match(await shop.text('.lead.sale'), /5 900 000 so'm 2 ta sotuv/); // 800 000 + 5 500 000 − 400 000
    assert.match(await shop.text('.lead.cash'), /2 500 000 so'm/);
    await page.click('[data-act="day-close"]');
    await page.fill('#f-counted', '1990000');
    await page.fill('#f-taken', '1500000');
    const [backup] = await Promise.all([page.waitForEvent('download'), shop.save()]);
    assert.match(backup.suggestedFilename(), /^Ansel-BUY-SYSTEM-zaxira-\d{4}-\d\d-\d\d\.json$/);
    await page.waitForSelector('h2:has-text("Kun yopildi")');
    await shop.save();
    await shop.noDialog();
    assert.match(await shop.text('.close-strip'), /10 000 so'm kam chiqdi/);
    assert.deepEqual(await shop.kassa(), [490000, 500000, 0]);

    await page.reload();
    await page.waitForSelector('.close-strip.done');
    assert.deepEqual(await shop.kassa(), [490000, 500000, 0]);
    await shop.done();
  });

  check('zaxira, tozalash, tiklash va ikki oyna', async () => {
    const shop = await open('demo');
    const { page, dialog } = shop;
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ansel-buy-system-'));
    const file = path.join(folder, 'zaxira.json');
    const snapshot = () => page.evaluate(() => JSON.stringify(Core.exportData(App.state).data, (key, value) => (key === 'meta' ? undefined : value)));
    try {
      const before = await snapshot();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#side-foot [data-act="backup"]')]);
      await download.saveAs(file);

      await shop.go('sozlamalar');
      await page.click('[data-act="wipe"]');
      await shop.save();
      assert.match(await shop.text('dialog .form-error'), /so'zini yozing/);
      await page.fill('#f-word', "O'CHIRISH");
      await shop.save();
      await page.waitForSelector('.guide');
      assert.equal(await page.evaluate(() => App.state.sales.size), 0);

      await shop.go('sozlamalar');
      await page.setInputFiles('input[type=file]', { name: 'boshqa.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
      await becomes(() => shop.text('#toast'), 'Bu fayl Ansel BUY SYSTEM zaxirasi emas');
      await page.setInputFiles('input[type=file]', file);
      await page.waitForSelector('dialog h2:has-text("Zaxiradan tiklash")');
      await shop.save();
      await page.waitForSelector('.board');
      assert.ok(await snapshot() === before, "tiklangan ma'lumot aynan o'sha emas");
      await page.reload();
      await page.waitForSelector('.board');
      assert.ok(await snapshot() === before, "qayta ochilganda ma'lumot o'zgargan");

      // Ikkinchi oyna eskirgan ma'lumot ustiga yozib yubormaydi
      const two = shop.watch(await shop.context.newPage());
      const add = async (target, amount) => {
        await target.click('[data-act="cash-add"][data-kind="in"]');
        await target.fill('#f-amount', String(amount));
        await target.click('dialog button[type=submit]');
      };
      const cash = (target) => target.evaluate(() => App.state.kassa.cash);
      await two.goto(`${APP}#kassa`);
      await two.waitForSelector('.stat.whole');
      await shop.go('kassa');
      const start = await cash(page);
      await add(page, 100000);
      await becomes(() => cash(page), start + 100000);
      await add(two, 50000);
      await two.waitForSelector('dialog .form-error:not([hidden])');
      assert.equal(await cash(two), start + 100000);
      await two.click('dialog button[type=submit]');
      await becomes(() => cash(two), start + 150000);
      await dialog.waitFor({ state: 'detached' });
    } finally {
      fs.rmSync(folder, { recursive: true });
    }
    await shop.done();
  });

  check("hamma sahifa telefonda ham, eski monitorda ham sig'adi", async () => {
    const shop = await open('demo');
    const { page } = shop;
    const pages = await page.evaluate(() => Object.keys(App.pages).filter((name) => name !== 'mijoz'));
    for (const width of [360, 390, 820, 1024, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      for (const name of pages) {
        await shop.go(name);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        assert.equal(over, 0, `${name}, ${width}px: ${over}px yon tomonga chiqib ketgan`);
      }
    }
    await shop.done();
  });

  check('chek va hisobot chop etiladi', async () => {
    const shop = await open('demo');
    const { page } = shop;
    const visible = () => page.evaluate(() => [...document.body.children].filter((el) => getComputedStyle(el).display !== 'none' && el.offsetHeight > 0).map((el) => el.id));
    await page.evaluate(() => { const sale = [...App.state.sales.values()].findLast((s) => s.debt); App.actions['sale-open']({ dataset: { id: sale.id } }); });
    await page.click('dialog [data-act="receipt"]');
    await becomes(() => page.evaluate(() => window.printed), 1);
    await page.emulateMedia({ media: 'print' });
    assert.deepEqual(await visible(), ['print']);
    assert.match(await shop.text('#print'), /ANSEL.*Chek №\d+.*JAMI.*so'm.*Qarzga/);
    await page.emulateMedia({ media: null });
    await page.click('dialog [data-act="close-dialog"]');
    await shop.go('hisobot');
    await page.click('[data-act="report-print"]');
    await becomes(() => page.evaluate(() => window.printed), 2);
    await page.emulateMedia({ media: 'print' });
    assert.deepEqual(await visible(), ['print']);
    assert.match(await shop.text('#print'), /Kunlik hisobot.*Kunlik savdo.*Umumiy kassa/);
    await shop.done();
  });

  check("boshqa sahifa ichida (ko'rib chiqish) ham ishlaydi", async () => {
    const html = fs.readFileSync(OUT);
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(req.url === '/app' ? html : '<!DOCTYPE html><iframe sandbox="allow-scripts" src="/app" style="width:1000px;height:700px"></iframe>');
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    try {
      const page = await browser.newPage();
      page.setDefaultTimeout(8000);
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const app = page.frameLocator('iframe');
      await app.locator('.board').waitFor();
      assert.equal(await app.locator('.only-local:visible').count(), 0);
      await app.locator('#nav a[href="#sotuv"]').click();
      await app.locator('.tile').first().click();
      await app.locator('[data-act="checkout"]').click();
      await app.locator('dialog button[type=submit]').click();
      await app.locator('.sold').waitFor();
      await page.close();
    } finally {
      server.close();
    }
  });

  await Promise.all(running);
});
