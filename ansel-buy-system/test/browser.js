'use strict';

// Tayyor faylni haqiqiy brauzerda sinash uchun yordamchi. Playwright o'rnatilmagan bo'lsa, bu sinovlar o'tkazib yuboriladi.

const assert = require('node:assert/strict');
const test = require('node:test');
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

// Har bir sinov o'zining bo'sh brauzerida: { page, dialog, save, ... }
// url — fayldan boshqa manzil, init — sahifadan oldin ishlaydigan kod, context — brauzer sozlamalari
async function open(browser, start, { url = APP, init = [], ...options } = {}) {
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
  for (const code of init) await context.addInitScript(code);
  await page.route('https://ansel.test/**', (route) => route.fulfill({ path: OUT, contentType: 'text/html' })); // iPhone varianti sayt bo'lib ochiladi
  await page.goto(url);
  await page.click(`[data-act="start-${start}"]`);
  await page.waitForSelector('.board');
  const keyboard = await context.newCDPSession(page);
  const dialog = page.locator('dialog[open]').last();
  return {
    context, page, dialog, errors, watch,
    // 'mijoz-<id>' kabi ichki sahifada data-page birinchi so'z bo'ladi
    go: async (hash) => {
      await page.evaluate((to) => { location.hash = to; }, hash);
      await page.waitForFunction((to) => { const { page: now } = document.querySelector('main').dataset; return now === to || to.startsWith(`${now}-`); }, hash);
    },
    save: () => dialog.locator('button[type=submit]').click(),
    noDialog: () => page.waitForSelector('dialog', { state: 'detached' }),
    text: async (selector) => clean(await page.locator(selector).first().innerText()),
    // Skanerdek: javob kutmasdan, ketma-ket
    scan: (code) => Promise.all([...code, 'Enter'].map((key) => keyboard.send('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key === 'Enter' ? '\r' : key }))),
    kassa: () => page.evaluate(() => [App.state.kassa.cash, App.state.kassa.card, App.state.kassa.transfer]),
    stock: (name) => page.evaluate((x) => { const p = [...App.state.products.values()].find((item) => item.name === x); return Core.stockOf(App.state, p.id); }, name),
    // Sinov ataylab chiqargan bitta xato
    expect: (what) => { assert.match(errors.shift() || 'xato chiqmadi', what); },
    done: async () => { assert.deepEqual(errors, []); await context.close(); },
  };
}

// checks: { 'sinov nomi': async (open) => … } — hammasi bir vaqtda, bitta brauzerda
function inBrowser(title, checks) {
  test(title, { skip: chromium ? false : "playwright o'rnatilmagan", concurrency: true }, async (t) => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    await Promise.all(Object.entries(checks).map(([name, work]) => t.test(name, () => work((...args) => open(browser, ...args), browser))));
  });
}

module.exports = { APP, OUT, becomes, clean, inBrowser };
