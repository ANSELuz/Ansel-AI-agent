// Dasturning telefondagi yo'llari. Bu yerda telefonning o'zi yo'q: Android ilovasi beradigan funksiyalar (Bridge.java)
// va iPhone'ning yuborish oynasi o'rniga soxtasi turadi. Ilovaning o'zi emulyatorda sinaladi: android/test/.

const assert = require('node:assert/strict');
const { becomes, clean, inBrowser } = require('./browser.js');

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const PHONE = { viewport: { width: 393, height: 780 }, isMobile: true, hasTouch: true };

// Bridge.java bilan bir xil: javob — matn, "" bo'lsa bajarilgan
function androidShell() {
  const base = () => window.base || (window.base = {}); // ilova bazasi
  let draft = null;
  let file = null;
  const told = window.told = { calls: [], files: [], answer: {}, given: window.given || [] }; // answer: { funksiya: 'xato' } — keyingi javobi
  const say = (name) => { const text = told.answer[name] || ''; delete told.answer[name]; return text; };
  window.AnselPhone = {
    dbRead: (kind, after) => {
      if (base().buzilgan) throw new Error('Java exception was raised during method invocation');
      const records = base()[kind] || {};
      return `[${Object.keys(records).filter((id) => id > after).sort().slice(0, 5).map((id) => records[id]).join(',')}]`; // bo'laklab
    },
    dbBegin: (clear) => { draft = clear ? {} : structuredClone(base()); return say('dbBegin'); },
    dbPut: (list) => {
      const parts = JSON.parse(list);
      for (let i = 0; i < parts.length; i += 3) (draft[parts[i]] = draft[parts[i]] || {})[parts[i + 1]] = parts[i + 2];
      return say('dbPut');
    },
    dbEnd: (ok) => {
      if (ok) window.base = draft;
      draft = null;
      return say('dbEnd');
    },
    dbReset: () => { told.calls.push('dbReset'); window.name = 'toza'; return say('dbReset'); },
    fileBegin: (name, type) => { file = { name, type, text: '' }; return say('fileBegin'); },
    fileAdd: (part) => { file.text += atob(part); return say('fileAdd'); },
    fileEnd: () => { told.files.push(file); file = null; return say('fileEnd'); },
    fileDrop: () => { file = null; told.calls.push('fileDrop'); return ''; },
    fileCount: () => told.files.length,
    fileSend: (index) => { told.calls.push(`fileSend ${index}`); return say('fileSend'); },
    fileOpen: (index) => { told.calls.push(`fileOpen ${index}`); return say('fileOpen'); },
    givenRead: () => told.given.shift() || '',
    textSend: (text) => { told.calls.push(text); return say('textSend'); },
    print: (title, width, height) => { told.calls.push(`print ${title} ${width}x${height}`); },
    bars: () => {},
  };
}

// iPhone: bosh ekrandan ochilgan sahifa va Safari'ning yuborish oynasi
function iphone() {
  const told = window.told = { shared: [], cancel: false };
  Object.defineProperty(navigator, 'standalone', { value: true });
  Object.defineProperty(navigator, 'canShare', { value: () => true });
  Object.defineProperty(navigator, 'share', {
    value: async ({ files, text }) => {
      if (told.cancel) throw new DOMException('Bekor qilindi', 'AbortError');
      told.shared.push(text || files[0].name);
    },
  });
}

const told = (page) => page.evaluate(() => window.told);
async function reopen(page) {
  const base = await page.evaluate(() => window.base);
  await page.addInitScript((saved) => { window.base = saved; }, base);
  await page.reload();
}
const addProduct = (page) => page.evaluate(() => App.commit((s) => Core.saveProduct(s, { name: 'Stul', cost: 290000, price: 420000, qty: 10, unit: 'dona' })).then(() => {}));
const lastBackup = (page) => page.evaluate(() => Boolean(Core.flagsOf(App.state).lastBackup));

inBrowser('telefonda', {
  "Android: yozuvlar ilova bazasida, qayta ochilganda o'z joyida": async (open) => {
    const shop = await open('demo', { ...PHONE, init: [androidShell] });
    const { page } = shop;
    const all = () => page.evaluate(() => JSON.stringify(Core.exportData(App.state, 0).data));
    const before = await all();
    await reopen(page);
    await page.waitForSelector('.board');
    assert.equal(await all(), before);
    assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);

    // Telefonda joy qolmasa: amal bekor bo'ladi, ekranda ham, bazada ham iz qolmaydi
    await shop.go('mijozlar');
    await page.tap('.page-head .btn.primary');
    await page.fill('#f-name', 'Sig\'maydigan mijoz');
    await page.evaluate(() => { window.told.answer.dbPut = 'full'; });
    await shop.save();
    await becomes(() => shop.text('dialog .form-error'), "Telefon xotirasida joy qolmadi, yozuv saqlanmadi. Joy bo'shatib, qayta urinib ko'ring");
    assert.equal(await all(), before);
    shop.expect(/^QuotaExceededError/);
    await shop.save();
    await shop.noDialog();
    assert.notEqual(await all(), before);
    await shop.done();
  },

  'Android: zaxira, Excel va chek': async (open) => {
    const shop = await open('empty', { ...PHONE, init: [androidShell] });
    const { page, dialog } = shop;
    await addProduct(page);

    // Fayl yozilmasa, zaxira olingan deb hisoblanmaydi
    await shop.go('zaxira');
    await page.evaluate(() => { window.told.answer.fileAdd = 'full'; });
    await page.tap('main [data-act="backup"]');
    await becomes(() => shop.text('#toast.error'), "Telefon xotirasida joy qolmadi, yozuv saqlanmadi. Joy bo'shatib, qayta urinib ko'ring");
    assert.deepEqual([(await told(page)).calls, await lastBackup(page)], [['fileDrop'], false]);
    shop.expect(/^QuotaExceededError/);

    await page.tap('main [data-act="backup"]');
    await page.waitForSelector('dialog');
    assert.match(await shop.text('dialog'), /Zaxira tayyor.*Telegramga/);
    await shop.save();
    await shop.noDialog();
    const { files, calls } = await told(page);
    assert.match(files[0].name, /^Ansel-Buy-System-zaxira-\d{4}-\d\d-\d\d\.json$/);
    assert.equal(calls.at(-1), 'fileSend 0');
    assert.equal(await lastBackup(page), true);
    const saved = await page.evaluate((text) => Core.importData(decodeURIComponent(escape(text))).data.products[0].name, files[0].text);
    assert.equal(saved, 'Stul');

    await shop.go('katalog');
    await page.tap('.page-head [data-act="excel"]');
    await page.waitForSelector('dialog');
    await page.evaluate(() => { window.told.answer.fileOpen = 'none'; });
    await page.tap('[data-act="file-open"]');
    assert.match(await shop.text('dialog .form-error'), /ochadigan ilova yo'q/);
    await dialog.locator('[data-act="close-dialog"]').tap();
    assert.match((await told(page)).files[1].name, /^Tovarlar .*\.xlsx$/);

    // Sotuv, chek qog'ozi 80 mm, keyin 58 mm
    const receipt = async (width) => {
      await page.evaluate((receiptWidth) => App.commit((s) => Core.saveMeta(s, 'settings', { ...Core.settingsOf(s), receiptWidth })).then(() => {}), width);
      await shop.go('sotuv');
      await page.tap('.tile');
      await page.tap('.cart-bar');
      await page.tap('.cart [data-act="pay"], .cart .btn.primary');
      await shop.save();
      await page.waitForSelector('.sold');
      await page.tap('dialog [data-act="receipt"]');
      await becomes(async () => (await told(page)).calls.at(-1).replace(/\d+ /, 'N '), `print Chek N ${width}x200`);
      await page.evaluate(() => App.back());
      await shop.noDialog();
    };
    await receipt(80);
    await receipt(58);
    await shop.done();
  },

  "Android: kun yopilganda zaxira saqlanadi va yuboriladi": async (open) => {
    const shop = await open('empty', { ...PHONE, init: [androidShell] });
    const { page } = shop;
    await addProduct(page);
    await shop.go('hisobot');
    await page.tap('[data-act="day-close"]');
    await page.fill('#f-counted', '0');
    await shop.save();
    await page.waitForSelector('[data-act="backup-send"]');
    assert.match(await shop.text('dialog'), /Zaxira telefonga saqlandi/);
    await page.tap('[data-act="backup-send"]');
    await page.tap('dialog [data-act="report-send"]');
    const { calls, files } = await told(page);
    assert.equal(files.length, 1);
    assert.equal(calls[0], 'fileSend 0');
    assert.match(clean(calls[1]), /kunlik hisobot/i);
    await shop.done();
  },

  "Android: brauzer telefonni sichqonchali desa ham (qalamli Samsung) klaviatura o'zi ochilmaydi": async (open) => {
    const shop = await open('empty', { viewport: PHONE.viewport, init: [androidShell] });
    const { page } = shop;
    assert.ok(await page.evaluate(() => window.matchMedia('(pointer: fine)').matches));
    await addProduct(page);
    await shop.go('sotuv');
    assert.notEqual(await page.evaluate(() => document.activeElement.id), 'pos-search');
    await page.click('.tile');
    await page.click('.cart-bar');
    await page.click('[data-act="checkout"]');
    await shop.save();
    await page.waitForSelector('.sold');
    await shop.save(); // "Yangi sotuv"
    await becomes(() => page.locator('dialog').count(), 0);
    assert.notEqual(await page.evaluate(() => document.activeElement.id), 'pos-search');
    await shop.go('bosh');
    assert.equal(await page.locator('kbd:visible').count(), 0);
    await shop.done();
  },

  'Android: zaxira fayli Telegramdan ochiladi': async (open) => {
    const other = await open('demo', { ...PHONE, init: [androidShell] });
    const file = await other.page.evaluate(() => JSON.stringify(Core.exportData(App.state, Date.now())));
    const count = await other.page.evaluate(() => App.state.sales.size); // namunada kunga qarab o'zgaradi
    assert.ok(count > 20);
    await other.done();

    const shop = await open('empty', { ...PHONE, init: [androidShell] });
    const { page, dialog } = shop;
    await addProduct(page);
    const give = () => page.evaluate((text) => { window.told.given = text.match(/[^]{1,50000}/g); App.openFile(); }, file);
    await give();
    await page.waitForSelector('dialog');
    assert.match(await shop.text('dialog'), new RegExp(`Zaxiradan tiklash.*17 ta tovar, 7 ta mijoz, ${count} ta sotuv`));
    await dialog.locator('[data-act="close-dialog"]').first().tap();
    await shop.noDialog();
    assert.equal(await page.evaluate(() => App.state.products.size), 1);
    await give();
    await shop.save();
    await becomes(() => page.evaluate(() => App.state.sales.size), count);
    assert.match((await told(page)).files[0].name, /tiklashdan-oldin/);
    await shop.noDialog();

    // Boshqa fayl ochilsa, hech narsa o'zgarmaydi
    await page.evaluate(() => { window.told.given = ['{"boshqa":1}']; App.openFile(); });
    await page.waitForSelector('#toast.error');
    assert.equal(await page.evaluate(() => App.state.sales.size), count);
    await shop.done();
  },

  "Android: baza ochilmasa, dastur tushuntiradi va zaxirani so'raydi": async (open) => {
    const shop = await open('empty', { ...PHONE, init: [androidShell] });
    const { page } = shop;
    await page.addInitScript(() => { window.base = window.name === 'toza' ? {} : { buzilgan: true }; });
    await page.reload();
    await becomes(() => shop.text('.hello h1'), 'Dastur xotirani ocha olmadi');
    shop.expect(/Java exception/);
    await page.tap('[data-act="base-reset"]');
    assert.match(await shop.text('dialog'), /Oxirgi zaxiradan keyin yozilganlar unda bo'lmaydi/);
    await shop.save();
    await becomes(() => shop.text('.hello h1'), 'Xush kelibsiz');
    assert.equal(await page.locator('.hello input[type=file]').count(), 1);
    await shop.done();
  },

  '"orqaga" tugmasi: oyna, chek, oldingi sahifa, bosh sahifa': async (open) => {
    const shop = await open('demo', { ...PHONE, init: [androidShell] });
    const { page } = shop;
    const back = () => page.evaluate(() => App.back());
    const at = (name) => becomes(() => page.evaluate(() => document.querySelector('main').dataset.page), name);

    assert.equal(await back(), false); // bosh sahifada ilova yig'iladi
    await shop.go('sotuv');
    await page.tap('.tile');
    await page.tap('.cart-bar');
    assert.equal(await back(), true);
    assert.equal(await page.locator('.cart').isVisible(), false);
    await back();
    await at('bosh');

    await page.tap('#tabs [href="#menyu"]');
    await page.tap('.menu [href="#mijozlar"]');
    await page.tap('.table .main .link');
    await at('mijoz');
    await page.tap('.page-head [data-act="customer-edit"]');
    await page.waitForSelector('dialog');
    await back();
    await shop.noDialog();
    await at('mijoz');
    await back();
    await at('mijozlar');
    await back();
    await at('menyu');
    await back();
    await at('bosh');
    assert.equal(await back(), false);

    // Tizim ilovani o'chirib, ichki sahifada qayta ochsa, qaytadigan joy bosh sahifa
    await shop.go('mijozlar');
    await reopen(page);
    await at('mijozlar');
    await back();
    await at('bosh');
    await shop.done();
  },

  'iPhone: klaviatura ochilsa, oyna uning ustida turadi': async (open) => {
    // Klaviatura sahifani qisqartirmaydi, faqat ko'rinib turgan joyni: bu yerda uning soxtasi
    const keyboard = () => {
      const view = Object.assign(new EventTarget(), { height: 780, offsetTop: 0 });
      Object.defineProperty(window, 'visualViewport', { value: view });
      window.keyboard = (height, offsetTop) => { Object.assign(view, { height, offsetTop }); view.dispatchEvent(new Event('resize')); };
    };
    const shop = await open('empty', { ...PHONE, url: 'https://ansel.test/', init: [iphone, keyboard], userAgent: SAFARI });
    const { page } = shop;
    const place = (what) => page.evaluate((q) => { const { top, bottom } = document.querySelector(q).getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; }, what);
    await shop.go('katalog');
    await page.tap('main [data-act="product-edit"]');
    await page.waitForSelector('dialog');
    await page.evaluate(() => window.keyboard(440, 60)); // ko'rinib turgan joy: 60 dan 500 gacha
    await becomes(async () => (await place('dialog'))[1], 500);
    assert.ok((await place('dialog'))[0] >= 60);
    for (const name of ['name', 'price', 'barcode']) {
      await page.focus(`dialog [name="${name}"]`);
      await becomes(async () => { const [a, b] = await place(`dialog [name="${name}"]`); const [c, d] = await place('.dlg-body'); return a >= c && b <= d; }, true);
    }
    await page.evaluate(() => { document.activeElement.blur(); window.keyboard(780, 0); });
    await becomes(async () => (await place('dialog'))[1], 780);
    await shop.done();
  },

  "iPhone: faylni odamning o'zi saqlaydi, saqlamasa zaxira olingan hisoblanmaydi": async (open) => {
    const shop = await open('empty', { ...PHONE, url: 'https://ansel.test/', init: [iphone], userAgent: SAFARI });
    const { page } = shop;
    await addProduct(page);
    await shop.go('zaxira');
    await page.tap('main [data-act="backup"]');
    await page.waitForSelector('dialog');
    await page.evaluate(() => { window.told.cancel = true; });
    await shop.save();
    await page.evaluate(() => App.back()); // yuborish bekor qilinsa, oyna ochiq qoladi
    await shop.noDialog();
    assert.equal(await lastBackup(page), false);

    // Hammasini o'chirish ham shunday: nusxa saqlanmasa, hech narsa o'chmaydi
    await page.tap('[data-act="wipe"]');
    await page.fill('dialog input', "O'CHIRISH");
    await shop.save();
    await becomes(() => shop.text('dialog .form-error'), "Avval hozirgi ma'lumotning zaxirasini saqlang");
    assert.equal(await page.evaluate(() => App.state.products.size), 1);
    await page.evaluate(() => { window.told.cancel = false; App.back(); });
    await shop.noDialog();

    await page.tap('main [data-act="backup"]');
    await page.waitForSelector('dialog');
    await shop.save();
    await shop.noDialog();
    await becomes(() => lastBackup(page), true);
    assert.match((await told(page)).shared[0], /^Ansel-Buy-System-zaxira-/);
    await shop.done();
  },
});
