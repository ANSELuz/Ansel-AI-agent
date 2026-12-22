// Ilovani emulyatorda odamdek ishlatib ko'radi: barmoq bosishlari, klaviatura, "orqaga", kamera, chop etish,
// fayl yuborish. Har qadamda ekran rasmi olinadi, natija oxirida ro'yxat bo'lib chiqadi.
//
//   node android/test/emulator.js <sinov.apk> <rasmlar papkasi>
//   node android/test/emulator.js <ilova.apk> <rasmlar papkasi> eski      — WebView'i eski telefon: ilova uni yangilashni so'raydi
//
// Faqat bo'sh emulyatorda: ilovadagi yozuvlarni o'chiradi. APK — "node android/build.js --debug" bergani.

const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [apk, out, old] = process.argv.slice(2);
const APP = 'uz.anseluz.buysystem';
const FOLDER = '/sdcard/Download/Ansel Buy System';
const PORT = 9333;
fs.mkdirSync(out, { recursive: true });

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (command) => adb('shell', command).trim();
const quiet = (command) => { try { return sh(command); } catch (err) { return String(err.stdout || ''); } };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const API = Number(sh('getprop ro.build.version.sdk'));

// ---------- Kutish ----------

async function until(read, what, ms = 15000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try { last = await read(); if (last) return last; } catch (err) { last = err.message; }
    if (Date.now() > end) throw new Error(`kutildi: ${what} (oxirgi javob: ${String(last).slice(0, 200)})`);
    await sleep(250);
  }
}
const check = (ok, what) => { if (!ok) throw new Error(what); };
const same = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)}, kerak: ${JSON.stringify(want)}`);

// ---------- Ilova ichidagi sahifa (DevTools orqali, faqat sinov APK'sida ochiq) ----------

let socket = null;
let serial = 0;
const waiting = new Map();
const errors = [];

async function connect() {
  if (socket) socket.close();
  const page = await until(async () => {
    const pid = sh(`pidof ${APP}`);
    adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return list.find((item) => item.type === 'page' && item.url.startsWith('https://appassets'));
  }, 'ilova sahifasi', 40000);
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { waiting.get(message.id)(message); waiting.delete(message.id); return; }
    const { method, params } = message;
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception ? params.exceptionDetails.exception.description : params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a) => a.description || a.value).join(' '));
  };
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('DevTools ulanmadi')); });
  await send('Runtime.enable');
  await until(() => js(() => document.querySelector('.hello, .page-head') !== null), 'dastur ochilishi');
}

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = serial += 1;
  const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: javob yo'q`)); }, 60000);
  waiting.set(id, ({ result, error }) => { clearTimeout(timer); if (error) reject(new Error(error.message)); else resolve(result); });
  socket.send(JSON.stringify({ id, method, params }));
});

async function js(work, ...args) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression: `(${work})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception ? exceptionDetails.exception.description : exceptionDetails.text);
  return result.value;
}

// ---------- Telefon ekrani ----------

function screen() {
  for (let i = 0; i < 4; i++) {
    const said = quiet('uiautomator dump /sdcard/oyna.xml');
    if (/dumped/.test(said)) break;
  }
  const xml = quiet('cat /sdcard/oyna.xml');
  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const get = (name) => (new RegExp(` ${name}="([^"]*)"`).exec(node) || ['', ''])[1].replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');
    const [x1, y1, x2, y2] = get('bounds').match(/-?\d+/g).map(Number);
    return { text: get('text'), desc: get('content-desc'), id: get('resource-id'), cls: get('class'), pkg: get('package'), x1, y1, x2, y2 };
  });
}
const find = (what) => screen().find((n) => (what.id ? what.id.test(n.id) : what.test(n.text) || what.test(n.desc)));
const press = (node) => sh(`input tap ${Math.round((node.x1 + node.x2) / 2)} ${Math.round((node.y1 + node.y2) / 2)}`);
async function tapNative(what, ms = 15000) {
  const node = await until(() => find(what), `ekranda ${what.id || what}`, ms);
  press(node);
  await sleep(500);
  return node;
}
const front = () => (/(?:mResumedActivity|topResumedActivity|ResumedActivity)[:=]\s*(?:ActivityRecord\{\S+ \S+ )?([\w.]+\/[\w.$]+)/.exec(sh('dumpsys activity activities')) || ['', ''])[1];
const inApp = () => front().startsWith(APP);
const back = async () => { sh('input keyevent 4'); await sleep(700); };

let corner = null; // sahifaning ekrandagi chap tepa burchagi
async function where() {
  if (!corner) {
    const web = await until(() => screen().find((n) => n.cls === 'android.webkit.WebView'), 'WebView');
    corner = [web.x1, web.y1];
  }
  return corner;
}

// Sahifadagi tugmani haqiqiy barmoq bosishi bilan bosadi
async function tap(selector, text = '') {
  const [left, top] = await where();
  const spot = () => js((sel, word) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.offsetParent !== null && x.textContent.includes(word));
    if (!el) return null;
    let r = el.getBoundingClientRect();
    const hit = () => { const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && (el.contains(at) || at.contains(el)); };
    if (!hit()) { el.scrollIntoView({ block: 'center' }); r = el.getBoundingClientRect(); if (!hit()) return null; }
    return [(r.x + r.width / 2) * devicePixelRatio, (r.y + r.height / 2) * devicePixelRatio];
  }, selector, text);
  let last = null;
  const [x, y] = await until(async () => { // joyida to'xtaguncha kutiladi
    const now = await spot();
    const still = now && last && Math.abs(now[0] - last[0]) + Math.abs(now[1] - last[1]) < 1;
    last = now;
    return still ? now : null;
  }, `sahifada ${selector} ${text}`);
  sh(`input tap ${Math.round(left + x)} ${Math.round(top + y)}`);
  await sleep(300);
}
const type = async (text) => { sh(`input text '${text.replace(/ /g, '%s')}'`); await sleep(400); };
const shown = (selector) => until(() => js((sel) => document.querySelector(sel) !== null, selector), selector);
const gone = (selector) => until(() => js((sel) => document.querySelector(sel) === null, selector), `${selector} yopilishi`);
const go = async (page) => { await js((name) => App.go(name), page); await until(() => js((name) => document.querySelector('main').dataset.page === name, page), page); };

let pictures = 0;
async function shot(name) {
  await sleep(700);
  fs.writeFileSync(path.join(out, `${String(pictures += 1).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
}
const start = () => sh(`am start -W -n ${APP}/.MainActivity`);
const files = () => quiet(`ls "${FOLDER}"`).split('\n').filter(Boolean);
const sizes = () => js(() => ({ mahsulot: App.state.products.size, sotuv: App.state.sales.size, kassa: App.state.kassa.cash }));

// ---------- Qadamlar ----------

const oldPhone = {
  "eski WebView: ilova yiqilmaydi, yangilashni so'raydi": async () => {
    adb('install', '-r', apk);
    start();
    await until(() => find(/Android System WebView/), 'xabar', 40000);
    await shot('eski-webview');
    await tapNative(/^yangilash$/i);
    await sleep(1500);
    await shot('yangilash-bosildi');
    check(sh(`pidof ${APP}`), 'ilova yopilib qoldi');
  },
};

const steps = {
  'birinchi ochilish': async () => {
    adb('install', '-r', apk);
    check(!/android.permission.INTERNET/.test(sh(`dumpsys package ${APP}`)), 'ilovada internet ruxsati bor');
    start();
    await connect();
    await shown('.hello');
    await shot('birinchi-ochilish');
    await tap('[data-act="start-empty"]');
    await shown('.guide');
    await shot('bosh-sahifa');
    return js(() => `versiya ${App.version}, ${navigator.userAgent.match(/Chrome\/[\d.]+/)[0]}, ekran ${innerWidth}x${innerHeight}`);
  },

  "yangi tovar: klaviatura ochilganda oyna to'g'ri turadi": async () => {
    await tap('#tabs [href="#katalog"]');
    await tap('.page-head .btn.primary');
    await shown('#f-name');
    const tall = await js(() => innerHeight);
    await tap('#f-name');
    await type('Stul Milano');
    await until(() => js((h) => innerHeight < h - 100, tall), 'klaviatura ochilishi');
    await shot('klaviatura');
    const fits = await js(() => { const r = document.querySelector('dialog footer').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.height > 0; });
    check(fits, 'klaviatura oynaning tugmasini yopib qo\'ydi');
    for (const [name, value] of [['cost', '290000'], ['price', '420000'], ['qty', '10']]) { await tap(`#f-${name}`); await type(value); }
    same(await js(() => ['name', 'cost', 'price', 'qty'].map((n) => document.getElementById(`f-${n}`).value)), ['Stul Milano', '290\u00a0000', '420\u00a0000', '10'], 'kiritilgani');
    await tap('dialog button[type="submit"]');
    await gone('dialog');
    same(await js(() => [...App.state.products.values()].map((p) => p.name)), ['Stul Milano'], 'katalog');
  },

  'tovar rasmi: kamera va galereya oynasi': async () => {
    await go('katalog');
    await tap('.table .main .link, .tile', 'Stul');
    await tap('[data-act="product-edit"]');
    await tap('dialog .photos label');
    await until(() => !inApp() || find(/camera|kamera/i), 'tanlash oynasi');
    await shot('rasm-tanlash');
    const camera = await tapNative(/^(camera|kamera)/i, 6000).catch(() => null);
    if (!camera) { await back(); await tap('dialog [data-act="close-dialog"]'); return 'kamera ilovasi topilmadi, faqat tanlash oynasi tekshirildi'; }
    await sleep(3000);
    for (const what of [/^(next|allow|while using the app|only this time|ok|got it)$/i, /^(next|allow|while using the app|only this time|ok|got it)$/i]) await tapNative(what, 3000).catch(() => {});
    await shot('kamera');
    await tapNative({ id: /shutter/ }, 10000);
    await tapNative({ id: /done|confirm|ok_button/ }, 15000);
    await until(inApp, 'ilovaga qaytish');
    await until(() => js(() => document.querySelectorAll('dialog .photos img').length === 1), 'rasm qo\'shilishi');
    await shot('rasm-qoshildi');
    await tap('dialog button[type="submit"]');
    await gone('dialog');
    return js(() => { const p = [...App.state.products.values()][0]; const [photo] = Core.photosOf(App.state, p); return `rasm bazada, ${Math.round(photo.data.length / 1024)} KB`; });
  },

  'sotuv va chek': async () => {
    await tap('#tabs [href="#sotuv"]');
    await tap('.tile', 'Stul');
    await shot('sotuv');
    await tap('.cart-bar');
    await tap('[data-act="checkout"]');
    await shown('#f-cash');
    await shot('tolov');
    await tap('dialog button[type="submit"]');
    await shown('.sold');
    await shot('sotildi');
    same(await sizes(), { mahsulot: 1, sotuv: 1, kassa: 420000 }, 'sotuvdan keyin');
    await tap('dialog [data-act="receipt"]');
    await until(() => /printspooler/.test(front()), 'chop etish oynasi', 20000);
    await sleep(4000);
    await shot('chop-etish');
    const printer = find({ id: /destination_spinner|current_printer|printer_name/ }) || find(/select a printer|save as pdf/i);
    if (printer && !find(/save as pdf/i)) { press(printer); await sleep(1500); await tapNative(/save as pdf/i, 5000).catch(() => {}); await sleep(2500); }
    await tapNative({ id: /print_button/ }, 8000);
    await tapNative({ id: /button1|action_menu_save/ }, 10000).catch(() => tapNative(/^save$/i, 5000));
    await until(inApp, 'chop etishdan qaytish', 20000);
    const pdf = await until(() => quiet('find /sdcard/ -name "Chek*.pdf" 2>/dev/null').split('\n')[0], 'PDF fayl', 15000);
    adb('pull', pdf, path.join(out, 'chek.pdf'));
    await back();
    await gone('dialog');
    return `${pdf}, ${fs.statSync(path.join(out, 'chek.pdf')).size} bayt`;
  },

  'hisobot A4 qogozga': async () => {
    await go('hisobot');
    await tap('[data-act="report-print"]');
    await until(() => /printspooler/.test(front()), 'chop etish oynasi', 20000);
    await sleep(4000);
    await shot('chop-etish-a4');
    await tapNative({ id: /print_button/ }, 8000);
    await tapNative({ id: /button1|action_menu_save/ }, 10000).catch(() => tapNative(/^save$/i, 5000));
    await until(inApp, 'chop etishdan qaytish', 20000);
    const pdf = await until(() => quiet('find /sdcard/ -name "Kunlik*.pdf" 2>/dev/null').split('\n')[0], 'PDF fayl', 15000);
    adb('pull', pdf, path.join(out, 'hisobot.pdf'));
  },

  'kunni yopish: zaxira Download papkasida, Telegramga yuborish oynasi': async () => {
    await go('hisobot');
    await tap('[data-act="day-close"]');
    await tap('#f-counted');
    await type('420000');
    await tap('dialog button[type="submit"]');
    if (API <= 28) { await tapNative(/^allow$/i); }
    await shown('[data-act="backup-send"]');
    await shot('kun-yopildi');
    const [name] = files();
    check(/^Ansel-Buy-System-zaxira-[\d-]+\.json$/.test(name), `zaxira fayli: ${files()}`);
    adb('pull', `${FOLDER}/${name}`, path.join(out, 'zaxira.json'));
    same(JSON.parse(fs.readFileSync(path.join(out, 'zaxira.json'), 'utf8')).data.sales.length, 1, 'zaxiradagi sotuvlar');
    await tap('[data-act="backup-send"]');
    await until(() => !inApp(), 'yuborish oynasi');
    await shot('yuborish');
    const app = front();
    await back();
    await until(inApp, 'ilovaga qaytish');
    await tap('dialog button[type="submit"]');
    await gone('dialog');
    return `${name}, oyna: ${app}`;
  },

  'hisobotni matn qilib yuborish': async () => {
    await go('hisobot');
    await tap('.page-head [data-act="report-send"]');
    await until(() => !inApp(), 'yuborish oynasi');
    await shot('matn-yuborish');
    await back();
    await until(inApp, 'ilovaga qaytish');
  },

  Excel: async () => {
    await go('katalog');
    await tap('.page-head [data-act="excel"]');
    await shown('[data-act="file-open"]');
    await shot('excel');
    const name = files().find((file) => file.endsWith('.xlsx'));
    adb('pull', `${FOLDER}/${name}`, path.join(out, 'tovarlar.xlsx'));
    await tap('[data-act="file-open"]');
    await sleep(1500);
    const answer = inApp() ? await js(() => document.querySelector('dialog .form-error').textContent) : `ochdi: ${front()}`;
    await shot('excel-ochish');
    if (!inApp()) await back();
    await until(inApp, 'ilovaga qaytish');
    if (await js(() => document.querySelector('dialog') !== null)) await back();
    return `${name}. ${answer}`;
  },

  '"orqaga" tugmasi': async () => {
    await go('bosh');
    await tap('#tabs [href="#menyu"]');
    await tap('.menu [href="#mijozlar"]');
    await tap('.page-head .btn.primary');
    await tap('#f-name');
    await sleep(800);
    await back(); // klaviatura
    if (await js(() => document.querySelector('dialog') !== null)) await back(); // oyna
    await gone('dialog');
    const page = () => js(() => document.querySelector('main').dataset.page);
    same(await page(), 'mijozlar', 'oynadan keyin');
    await back();
    same(await page(), 'menyu', 'mijozlardan keyin');
    await back();
    same(await page(), 'bosh', 'menyudan keyin');
    await js(() => { window.belgi = 1; });
    await back();
    await until(() => !inApp(), 'ilova yig\'ilishi');
    await shot('telefon-ekrani');
    start();
    await until(inApp, 'qayta ochilish');
    same(await js(() => window.belgi), 1, 'ilova qaytadan yuklandi');
  },

  "mijoz telefoni bosilsa, qo'ng'iroq oynasi": async () => {
    await js(() => App.commit((s) => Core.saveCustomer(s, { name: 'Aziz Karimov', phone: '+998 90 123 45 67' })).then(() => 1));
    await go('mijozlar');
    await tap('.table a[href^="tel:"]');
    await until(() => !inApp(), 'telefon ilovasi');
    await shot('qongiroq');
    const app = front();
    await back(); await back();
    if (!inApp()) start();
    await until(inApp, 'ilovaga qaytish');
    return app;
  },

  "telefon ilovani o'chirsa: qaytib o'sha sahifa ochiladi": async () => {
    await go('mijozlar');
    sh('input keyevent 3');
    await sleep(1500);
    const before = sh(`pidof ${APP}`);
    sh(`am kill ${APP}`);
    await until(() => !quiet(`pidof ${APP}`), "ilova o'chishi");
    start();
    await connect();
    check(sh(`pidof ${APP}`) !== before, "ilova o'chmagan");
    same(await js(() => document.querySelector('main').dataset.page), 'mijozlar', 'sahifa');
    same(await sizes(), { mahsulot: 1, sotuv: 1, kassa: 420000 }, 'yozuvlar');
  },

  "majburan to'xtatilsa va ustidan yangisi o'rnatilsa: yozuvlar joyida": async () => {
    sh(`am force-stop ${APP}`);
    adb('install', '-r', apk);
    start();
    await connect();
    same(await sizes(), { mahsulot: 1, sotuv: 1, kassa: 420000 }, 'yozuvlar');
  },

  "sahifa jarayoni yiqilsa: ilova yopilmaydi, o'zini tiklaydi": async () => {
    adb('root');
    await sleep(3000);
    adb('wait-for-device');
    const pid = quiet('ps -A | grep -i sandboxed_process | awk \'{print $2}\'').split('\n')[0];
    if (!pid) return 'sahifa alohida jarayonda emas, tekshirilmadi';
    const app = sh(`pidof ${APP}`);
    sh(`kill -9 ${pid}`);
    await sleep(2500);
    await connect();
    same(sh(`pidof ${APP}`), app, 'ilova jarayoni');
    same(await sizes(), { mahsulot: 1, sotuv: 1, kassa: 420000 }, 'yozuvlar');
  },

  'zaxiradan tiklash (telefondagi fayldan)': async () => {
    await js(() => App.commit((s) => Core.saveProduct(s, { name: 'Ortiqcha', cost: 1, price: 2, qty: 1, unit: 'dona' })).then(() => 1));
    await go('zaxira');
    await tap('main label', 'Zaxiradan tiklash');
    await until(() => !inApp(), 'fayl tanlash oynasi');
    await sleep(2000);
    await shot('fayl-tanlash');
    if (!find(/zaxira.*json/)) {
      await tapNative(/show roots/i, 5000);
      await tapNative(/^downloads?$/i, 5000);
      await tapNative(/^Ansel Buy System$/, 5000);
    }
    await tapNative(/zaxira.*json/);
    await until(inApp, 'ilovaga qaytish');
    await shown('dialog');
    await shot('tiklash');
    await tap('dialog button[type="submit"]');
    await until(async () => (await sizes()).mahsulot === 1, 'tiklanish');
    check(files().some((name) => name.includes('tiklashdan-oldin')), `eski holat faylga saqlanmadi: ${files()}`);
  },

  "zaxira faylini Telegramdan ochish": async () => {
    await js(() => App.commit((s) => Core.saveProduct(s, { name: 'Ortiqcha', cost: 1, price: 2, qty: 1, unit: 'dona' })).then(() => 1));
    // Boshqa ilovaning fayli: ilova uni faqat berilgan ruxsat bilan o'qiy oladi
    adb('push', path.join(out, 'zaxira.json'), '/sdcard/Documents/telegramdan.json');
    quiet('content call --uri content://media --method scan_file --arg /sdcard/Documents/telegramdan.json');
    quiet('am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Documents/telegramdan.json');
    const id = await until(() => (/_id=(\d+)/.exec(quiet('content query --uri content://media/external/file --projection _id:_data | grep telegramdan')) || [])[1], 'fayl raqami');
    const open = `am start -W -a android.intent.action.VIEW -t application/json --grant-read-uri-permission -d content://media/external/file/${id}`;
    sh(`${open} -n ${APP}/.MainActivity`);
    await shown('dialog');
    await shot('telegramdan');
    await tap('dialog button[type="submit"]');
    await until(async () => (await sizes()).mahsulot === 1, 'tiklanish');
    // Ilova yopiq bo'lganda ham
    sh(`am force-stop ${APP}`);
    sh(`${open} -n ${APP}/.MainActivity`);
    await connect();
    await shown('dialog');
    await tap('dialog [data-act="close-dialog"]');
    await gone('dialog');
  },

  "katta baza: 20 000 sotuv": async () => {
    const took = await js(async () => {
      const count = 20000;
      const { product, customer } = { product: [...App.state.products.values()][0], customer: [...App.state.customers.values()][0] || null };
      const data = Core.exportData(App.state, Date.now()).data;
      const [sale] = data.sales;
      const day = 86400000;
      const sales = Array.from({ length: count }, (_, i) => { const ts = sale.ts - day - (count - i) * 200000; return { ...sale, id: `k${String(i).padStart(6, '0')}`, no: i + 2, ts, day: Fmt.dayKey(ts), note: product.name + (customer ? customer.name : '') }; });
      const t = performance.now();
      await App.store.replaceAll({ ...data, sales: [...sales, ...data.sales] });
      const wrote = performance.now() - t;
      const read = await App.store.load();
      const loaded = performance.now() - t - wrote;
      const total = read.sales.length;
      await App.store.replaceAll(data);
      return { total, yozish: Math.round(wrote), oqish: Math.round(loaded) };
    });
    same(took.total, 20001, 'yozuvlar soni');
    return `yozish ${took.yozish} ms, o'qish ${took.oqish} ms`;
  },

  "ko'rinish: tungi rejim, yirik harflar, yotiq holat": async () => {
    const pages = ['bosh', 'sotuv', 'katalog', 'mijozlar', 'menyu'];
    quiet('cmd uimode night yes');
    await go('bosh');
    await shot('tungi-rejim');
    quiet('cmd uimode night no');
    sh('settings put system font_scale 1.3');
    await sleep(3000);
    await connect();
    for (const page of pages) { await go(page); await shot(`yirik-${page}`); }
    const wide = await js(() => document.documentElement.scrollWidth - innerWidth);
    sh('settings put system font_scale 1.0');
    await sleep(3000);
    await connect();
    corner = null;
    await js(() => { window.belgi = 2; });
    sh('settings put system accelerometer_rotation 0');
    sh('settings put system user_rotation 1');
    await sleep(2500);
    await shot('yotiq');
    same(await js(() => window.belgi), 2, 'burilganda sahifa qaytadan yuklandi');
    sh('settings put system user_rotation 0');
    await sleep(2000);
    check(wide <= 0, `yirik harfda sahifa eniga sig'madi: ${wide}px`);
  },
};

// ---------- Yugurish ----------

(async () => {
  sh('input keyevent 82');
  for (const name of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) sh(`settings put global ${name} 0`);
  sh('settings put secure show_ime_with_hard_keyboard 1');
  quiet('logcat -c');
  const log = fs.createWriteStream(path.join(out, 'telefon-jurnali.txt'));
  const cat = spawn('adb', ['logcat', '-v', 'time']);
  cat.stdout.pipe(log);

  const lines = [];
  let bad = 0;
  for (const [name, work] of Object.entries(old ? oldPhone : steps)) {
    const from = Date.now();
    let line;
    try {
      const note = await work();
      line = `OK    ${name}${note ? ` — ${note}` : ''}`;
    } catch (err) {
      bad += 1;
      line = `XATO  ${name} — ${err.message} [oldinda: ${front()}]`;
      await shot('XATO').catch(() => {});
      fs.writeFileSync(path.join(out, `${String(pictures).padStart(2, '0')}-XATO.txt`), `${line}\n\n${screen().filter((n) => n.text || n.desc || n.id).map((n) => `${n.pkg} ${n.cls} id=${n.id} "${n.text}" (${n.desc}) ${n.x1},${n.y1}-${n.x2},${n.y2}`).join('\n')}\n`);
      if (!socket) { lines.push(line); console.log(line); break; } // ilova ochilmadi, qolganini sinab bo'lmaydi
      // Keyingi qadam toza joydan boshlansin
      for (let i = 0; i < 4 && !inApp(); i++) await back();
      if (!inApp()) start();
      await connect().catch(() => {});
      await js(() => { for (const dlg of [...UI.dialogs].reverse()) dlg.close(); document.body.classList.remove('cart-shown'); }).catch(() => {});
    }
    lines.push(line);
    console.log(`${line} (${Math.round((Date.now() - from) / 1000)} s)`);
  }
  if (errors.length) { bad += 1; lines.push(`XATO  sahifa xatolari: ${errors.join(' | ')}`); console.log(lines.at(-1)); }
  cat.kill();
  const crash = quiet('logcat -d -b crash');
  if (crash.includes(APP)) { bad += 1; lines.push(`XATO  ilova yiqildi:\n${crash}`); console.log(lines.at(-1)); }
  fs.writeFileSync(path.join(out, 'natija.txt'), `Android API ${API}\n${lines.join('\n')}\n`);
  if (socket) socket.close();
  process.exit(bad ? 1 : 0);
})();
