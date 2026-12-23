// Dasturning hamma sahifasini iPhone simulyatoridagi haqiqiy Safari'da ochib, rasmga oladi va xatolarini yozadi.
//
//   safaridriver -p 4444 &
//   node web/test/safari.js <simulyator udid> <sayt manzili> <rasmlar papkasi>

const fs = require('node:fs');
const path = require('node:path');

const [udid, site, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });

async function driver(method, url, body) {
  const answer = await fetch(`http://localhost:4444${url}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const { value } = await answer.json();
  if (value && value.error) throw new Error(`${url}: ${value.error} ${value.message}`);
  return value;
}
// Ekrandan chiqib turgan elementlar (o'zi suriladigan qatorlar hisobga kirmaydi)
const WIDE = `return [...document.querySelectorAll('main *')].filter((el) => {
  if (el.getBoundingClientRect().right <= innerWidth + 1) return false;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (getComputedStyle(up).overflowX !== 'visible') return false;
  return true;
}).slice(0, 6).map((el) => el.tagName + '.' + el.className + ' ' + Math.round(el.getBoundingClientRect().right) + ' "' + el.textContent.trim().slice(0, 40) + '"').join('; ') || 'main ichida emas'`;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

(async () => {
  // Yangi yoqilgan simulyatorda Safari birinchi marta sekin ochiladi, birinchi urinish muddati tugab qolishi mumkin
  let session;
  for (let i = 1; !session; i++) {
    try {
      session = await driver('POST', '/session', {
        capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': udid } },
      });
    } catch (err) {
      if (i === 5) throw err;
      console.log(`${i}-urinish: ${err.message.slice(0, 150)}`);
      await sleep(8000);
    }
  }
  const { sessionId, capabilities } = session;
  const at = `/session/${sessionId}`;
  const js = (script, ...args) => driver('POST', `${at}/execute/sync`, { script, args });
  const wait = (script, ...args) => driver('POST', `${at}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (async () => { ${script} })().then(done, (e) => done('XATO ' + e.message));`, args });
  const until = async (script, what) => { for (let i = 0; i < 80; i++) { if (await js(`return Boolean(${script})`)) return; await sleep(250); } throw new Error(`kutildi: ${what}`); };
  let number = 0;
  const shot = async (name) => { await sleep(400); fs.writeFileSync(path.join(out, `safari-${String(number += 1).padStart(2, '0')}-${name}.png`), Buffer.from(await driver('GET', `${at}/screenshot`), 'base64')); };
  let bad = 0;
  const say = (ok, text) => { if (!ok) bad += 1; console.log(`${ok ? 'OK   ' : 'XATO '} ${text}`); };

  try {
    console.log(`Safari ${capabilities.browserVersion}, ${capabilities['safari:deviceName']}, iOS ${capabilities['safari:platformVersion']}`);
    await driver('POST', `${at}/timeouts`, { script: 60000 });
    await driver('POST', `${at}/url`, { url: site });
    await until("document.querySelector('.steps')", "o'rnatish ko'rsatmasi");
    await js("window.xatolar = []; addEventListener('error', (e) => window.xatolar.push(e.message)); addEventListener('unhandledrejection', (e) => window.xatolar.push(String(e.reason))); const say = console.error; console.error = (...a) => { window.xatolar.push(a.join(' ')); say(...a); };");
    await shot('korsatma');
    await js("document.querySelector('[data-act=\"start-demo\"]').click()");
    await until("document.querySelector('.board')", 'bosh sahifa');

    const pages = await js("return Object.keys(App.pages).filter((name) => !['tovar', 'hujjat', 'mijoz', 'yetkazuvchi'].includes(name)).concat(`tovar-${[...App.state.products.keys()][0]}`, `mijoz-${[...App.state.customers.keys()][0]}`, `yetkazuvchi-${[...App.state.suppliers.keys()][0]}`, `hujjat-${[...App.state.docs.keys()][0]}`)");
    for (const name of pages) {
      await js('App.go(arguments[0])', name);
      await sleep(250);
      const wide = await js('return document.documentElement.scrollWidth - innerWidth');
      say(wide <= 0, `${name}${wide > 0 ? `: eniga ${wide}px sig'madi — ${await js(WIDE)}` : ''}`);
      await shot(name.replace(/-.*/, ''));
    }

    // Yozuv bazaga tushadimi va qayta ochilganda joyidami
    const saved = await wait("await App.commit((s) => Core.saveCustomer(s, { name: 'Safari sinovi', phone: '+998 90 000 00 00' })); return App.state.customers.size;");
    await driver('POST', `${at}/refresh`, {});
    await until("document.querySelector('main').dataset.page", 'qayta ochilish');
    say(await js('return App.state.customers.size') === saved, `yozuvlar qayta ochilganda joyida (${saved} ta mijoz)`);

    // Fayl yuborish: iPhone bu turdagi fayllarni qabul qiladimi
    for (const [file, type] of [['Ansel-Buy-System-zaxira.json', 'application/json'], ['Tovarlar.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']]) {
      say(await js('return navigator.canShare({ files: [new File([new Blob(["x"])], arguments[0], { type: arguments[1] })] })', file, type), `${file} yuborsa bo'ladi`);
    }
    say(await js('return Phone.sends && Phone.ios && !Phone.installed'), 'iPhone deb tanildi');
    say(await wait('const tick = new Promise((r) => setTimeout(() => r(null), 8000)); const sw = await Promise.race([navigator.serviceWorker.ready, tick]); return Boolean(sw);'), 'internetsiz ochilish uchun fayllar saqlandi');

    const errors = await js('return window.xatolar || []');
    say(errors.length === 0, `sahifa xatolari: ${errors.join(' | ') || "yo'q"}`);
  } catch (err) {
    say(false, err.message);
    await shot('XATO').catch(() => {});
  } finally {
    await driver('DELETE', at).catch(() => {});
  }
  process.exit(bad ? 1 : 0);
})();
