// Tovar hujjatlari, Excel, yorliq, xodim va mijoz guruhlari haqiqiy brauzerda.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Xlsx = require('../src/xlsx.js');
const { becomes, clean, inBrowser } = require('./browser.js');

const GOODS = [
  { name: 'Stul', category: 'Stullar', cost: 300000, price: 450000, qty: 10, barcode: '4780001112223' },
  { name: 'Stol', category: 'Stollar', cost: 1000000, price: 1500000, qty: 3 },
  { name: 'Mato', category: 'Mato', unit: 'metr', cost: 40000, price: 65000, qty: 20.5 },
];
async function stocked(open) {
  const shop = await open('empty');
  await shop.page.evaluate(async (goods) => {
    for (const item of goods) await App.commit((s) => Core.saveProduct(s, item));
    await App.commit((s) => Core.saveCustomer(s, { name: 'Aziz', phone: '+998 90 555 01 01' }));
  }, GOODS);
  return shop;
}
const priceOf = (page, name) => page.evaluate((x) => [...App.state.products.values()].find((p) => p.name === x).price, name);

inBrowser('brauzerda: ombor', {
  'kirim qoralamasi saqlanadi, yakunlanadi va bekor qilinadi': async (open) => {
    const shop = await stocked(open);
    const { page, dialog } = shop;
    await shop.go('kirim');
    await page.click('.page-head [data-act="doc-new"]');
    await page.waitForSelector('#doc-find');
    await shop.scan('4780001112223');
    await shop.scan('4780001112223');
    assert.equal(await page.inputValue('[data-col="qty"]'), '2');
    await page.fill('#doc-find', 'mat');
    await page.click('.suggest [data-act="line-add"]');
    await page.keyboard.type('12,5');
    await page.fill('[data-bar="value"]', '50');
    await page.click('[data-act="lines-reprice"]');
    assert.equal(clean(await page.locator('tr', { hasText: 'Mato' }).locator('[data-col="price"]').inputValue()), '60 000');
    await page.waitForFunction(() => document.querySelector('.saved-note').textContent.startsWith('Saqlandi'));

    // Brauzer yopilib qolsa ham qoralama joyida, omborga hali tegilmagan
    await page.reload();
    await page.waitForSelector('.edit-table');
    assert.equal(await page.locator('.edit-table tbody tr').count(), 2);
    assert.equal(await shop.stock('Mato'), 20.5);
    await page.fill('[data-doc="supplier"]', "To'qimachi");
    await page.click('[data-act="doc-finish"]');
    await page.waitForSelector('.badge.ok:has-text("yakunlangan")');
    assert.deepEqual([await shop.stock('Mato'), await shop.stock('Stul'), await priceOf(page, 'Mato')], [33, 12, 60000]);
    assert.equal(await page.evaluate(() => Goods.totalSupplierDebt(App.state)), 2 * 300000 + 12.5 * 40000);

    await page.click('[data-act="doc-cancel"]');
    await dialog.locator('.btn.bad').click();
    await page.waitForSelector('.badge:has-text("bekor qilingan")');
    assert.deepEqual([await shop.stock('Mato'), await shop.stock('Stul')], [20.5, 10]);
    assert.equal(await page.evaluate(() => Goods.totalSupplierDebt(App.state)), 0);
    await shop.done();
  },

  'sanash, narxlarni oshirish va hisobdan chiqarish': async (open) => {
    const shop = await stocked(open);
    const { page, dialog } = shop;

    // Skaner har o'qiganda bittaga oshadi; sanalmagan tovar tanlovga ko'ra nol bo'ladi
    await shop.go('inventarizatsiya');
    await page.click('.page-head [data-act="doc-new"]');
    await page.waitForSelector('#doc-find');
    for (let i = 0; i < 3; i++) await shop.scan('4780001112223');
    await becomes(() => page.locator('tr', { hasText: 'Stul' }).locator('[data-col]').inputValue(), '3');
    await page.locator('tr', { hasText: 'Stul' }).locator('[data-col]').fill('9');
    await page.locator('tr', { hasText: 'Mato' }).locator('[data-col]').fill('21');
    await page.click('[data-act="doc-finish"]');
    await dialog.locator('input[value="zero"]').check();
    await shop.save();
    await page.waitForSelector('.badge.ok:has-text("yakunlangan")');
    assert.deepEqual([await shop.stock('Stul'), await shop.stock('Mato'), await shop.stock('Stol')], [9, 21, 0]);

    await shop.go('narxlar');
    await page.click('.page-head [data-act="doc-new"]');
    await page.selectOption('[data-bar="category"]', '*');
    await page.selectOption('[data-bar="way"]', 'percent');
    await page.fill('[data-bar="value"]', '10');
    await page.selectOption('[data-bar="step"]', '5000');
    await page.click('[data-act="lines-reprice"]');
    await page.click('[data-act="doc-finish"]');
    await page.waitForSelector('.badge.ok:has-text("yakunlangan")');
    assert.deepEqual([await priceOf(page, 'Stul'), await priceOf(page, 'Stol'), await priceOf(page, 'Mato')], [495000, 1650000, 70000]);

    // Bordan ko'p tovar hisobdan chiqmaydi
    await shop.go('chiqim');
    await page.click('.page-head [data-act="doc-new"]');
    await page.waitForSelector('#doc-find');
    await page.keyboard.type('stul');
    await page.keyboard.press('Enter');
    await page.keyboard.type('10');
    await page.click('[data-act="doc-finish"]');
    await becomes(() => page.locator('#toast.error').count(), 1);
    await page.fill('[data-col="qty"]', '1');
    await page.click('[data-act="doc-finish"]');
    await page.waitForSelector('.badge.ok:has-text("yakunlangan")');
    assert.equal(await shop.stock('Stul'), 8);
    await shop.done();
  },

  "Excel: ro'yxat chiqadi, fayl va nusxadan yuklanadi": async (open) => {
    const shop = await stocked(open);
    const { page } = shop;
    await shop.go('katalog');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="excel"]')]);
    assert.match(download.suggestedFilename(), /^Tovarlar .*\.xlsx$/);
    const rows = await Xlsx.read(new Blob([fs.readFileSync(await download.path())]));
    assert.equal(rows.length, 4);
    assert.ok(rows[1].includes('Mato') && rows[1].includes(20.5));

    const table = Xlsx.build({ name: 'Tovar', head: ['Nomi', 'Soni', 'Kelish narxi', 'Sotuv narxi'], rows: [['Kreslo', 4, 1200000, 1900000], ['', 1, 1, 1], ['Stul', 5, 310000, 480000]] });
    await page.click('[data-act="import"]');
    await page.setInputFiles('dialog input[type=file]', { name: 'narxlar.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await table.arrayBuffer()) });
    await becomes(() => shop.text('dialog [data-live="button"]'), '2 ta tovarni yuklash');
    await page.check('dialog [name="update"]');
    await shop.save();
    await shop.noDialog();
    // Katalogda bor tovarning narxi yangilanadi, qoldig'iga tegilmaydi
    assert.deepEqual([await shop.stock('Kreslo'), await shop.stock('Stul'), await priceOf(page, 'Stul')], [4, 10, 480000]);

    await page.click('[data-act="import"]');
    await page.fill('dialog [name="paste"]', "Nomi\tSoni\tKelish narxi\tSotuv narxi\nTumba\t2\t350 000\t560 000");
    await becomes(() => shop.text('dialog [data-live="button"]'), '1 ta tovarni yuklash');
    await shop.save();
    await shop.noDialog();
    assert.equal(await shop.stock('Tumba'), 2);
    await shop.done();
  },

  "narx yorlig'i: kodi yo'q tovarga kod beriladi, soni bo'yicha chiqadi": async (open) => {
    const shop = await stocked(open);
    const { page } = shop;
    await shop.go('katalog');
    await page.locator('tr', { hasText: 'Stol' }).locator('.pick input').check();
    await page.locator('tr', { hasText: 'Stul' }).locator('.pick input').check();
    await page.click('[data-act="bulk"][data-id="labels"]');
    await page.selectOption('#f-size', '43x25');
    await page.click('dialog [data-act="labels-count"][data-id="stock"]');
    assert.equal(await shop.text('dialog .label-total'), 'Jami 13 ta yorliq');
    await shop.save();
    await becomes(() => page.evaluate(() => window.printed), 1);
    assert.equal(await page.locator('#print .label').count(), 13);
    assert.equal(await page.locator('#print .label svg').count(), 13);
    assert.ok(await page.evaluate(() => [...App.state.products.values()].filter((p) => p.name !== 'Mato').every((p) => /^\d{13}$/.test(p.barcode))));
    const pdf = await page.pdf({ preferCSSPageSize: true });
    assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g).length, 13); // bo'sh yorliq chiqmaydi
    await shop.done();
  },

  'xodim, guruh chegirmasi va chekdagi kod': async (open) => {
    const shop = await stocked(open);
    const { page } = shop;
    await shop.go('xodimlar');
    await page.click('.page-head [data-act="seller-edit"]');
    await page.fill('#f-name', 'Otabek');
    await page.fill('#f-percent', '2');
    await shop.save();
    await becomes(() => shop.text('#side-foot [data-act="seller-pick"]'), 'O Otabek hozir ishlayapti');

    await shop.go('guruhlar');
    await page.click('.page-head [data-act="group-edit"]');
    await page.fill('#f-name', 'Doimiy');
    await page.fill('#f-discount', '10');
    await shop.save();
    await shop.noDialog();
    await page.click('[data-act="group-people"]');
    await page.locator('dialog label', { hasText: 'Aziz' }).click();
    await shop.save();
    await shop.noDialog();

    await shop.go('sotuv');
    await page.locator('.tile', { hasText: 'Stul' }).click();
    await page.click('[data-act="checkout"]');
    await page.fill('#customer-search', 'Aziz');
    await page.keyboard.press('Enter');
    await page.click('dialog [data-act="offer"]');
    assert.equal(await shop.text('dialog .pay-total strong'), "405 000 so'm");
    assert.equal(clean(await page.inputValue('#f-cash')), '405 000');
    await shop.save();
    await page.waitForSelector('.sold');
    await page.keyboard.press('Enter');
    await shop.noDialog();
    assert.deepEqual(await page.evaluate(() => { const [sale] = App.state.sales.values(); return [sale.total, sale.discount, App.sellerName(sale.by)]; }), [405000, 45000, 'Otabek']);

    await shop.scan('S1');
    await page.waitForSelector('dialog h2:has-text("Sotuv №1")');
    await page.click('dialog [data-act="close-dialog"]');
    await shop.go('sotuvchi-hisoboti');
    assert.match(await shop.text('.table tbody tr'), /Otabek.*2%.*8 100.*405 000/);
    await shop.done();
  },
});
