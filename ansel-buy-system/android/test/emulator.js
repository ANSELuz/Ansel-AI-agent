// Ilovani emulyatorda odamdek ishlatib ko'radi: barmoq bosishlari, klaviatura, "orqaga", kamera, chop etish,
// fayl yuborish. Har qadamda ekran rasmi olinadi, natija oxirida ro'yxat bo'lib chiqadi.
//
//   node android/test/emulator.js <sinov.apk> <rasmlar papkasi>
//   node android/test/emulator.js <ilova.apk> <rasmlar papkasi> eski      — WebView'i eski telefon: ilova uni yangilashni so'raydi
//   node android/test/emulator.js <ilova.apk> <rasmlar papkasi> tayyor    — odamlarga beriladigan, imzolangan APK
//
// Faqat bo'sh emulyatorda: ilovadagi yozuvlarni o'chiradi. sinov.apk — "node android/build.js --debug" bergani, unda
// sahifaning ichini ko'rsa bo'ladi. Imzolangan APK yopiq, u ekranda ko'ringan yozuvlar orqali ishlatiladi.

const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [apk, out, mode] = process.argv.slice(2);
const APP = 'uz.anseluz.buysystem';
const FOLDER = '/sdcard/Download/Ansel Buy System';
const PORT = 9333;
fs.mkdirSync(out, { recursive: true });

// Emulyator bilan aloqa ba'zan bir lahza uziladi, bunda buyruq qaytariladi
function adb(...args) {
  for (let i = 0; ; i++) {
    try {
      return execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000 });
    } catch (err) {
      const lost = /device (offline|'.*' not found|still)|no devices|error: closed|protocol fault/.test(err.stderr) || (err.status === 255 && !err.stdout && !err.stderr);
      if (!lost || i === 6) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
      try { execFileSync('adb', i < 3 ? ['reconnect', 'offline'] : ['kill-server'], { stdio: 'ignore' }); } catch { /* keyingi urinish ko'rsatadi */ }
    }
  }
}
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

// Ilova endigina qayta qurilgan bo'lsa, ro'yxatda bir lahza yopilayotgan eski sahifa turadi, shunda qaytadan ulanadi
async function connect() {
  const end = Date.now() + 60000;
  for (;;) {
    try { return await attach(); } catch (err) { if (Date.now() > end) throw err; await sleep(700); }
  }
}
async function attach() {
  if (socket) socket.close();
  const page = await until(async () => {
    const pid = sh(`pidof ${APP}`);
    adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    return list.find((item) => item.type === 'page' && item.url.startsWith('https://appassets'));
  }, 'ilova sahifasi', 40000);
  const mine = socket = new WebSocket(page.webSocketDebuggerUrl);
  mine.onclose = () => {
    if (socket !== mine) return;
    for (const answer of waiting.values()) answer({ error: { message: 'sahifa yopildi' } });
    waiting.clear();
  };
  mine.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const answer = waiting.get(message.id);
      waiting.delete(message.id);
      if (answer) answer(message);
      return;
    }
    const { method, params } = message;
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception ? params.exceptionDetails.exception.description : params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map((a) => a.description || a.value).join(' '));
  };
  await new Promise((resolve, reject) => { mine.onopen = resolve; mine.onerror = () => reject(new Error('DevTools ulanmadi')); });
  await send('Runtime.enable', {}, 10000);
  await until(() => js(() => document.querySelector('.hello, .page-head') !== null), 'dastur ochilishi');
}

const send = (method, params = {}, ms = 60000) => new Promise((resolve, reject) => {
  const id = serial += 1;
  const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: javob yo'q`)); }, ms);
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
    // Matnda qo'shtirnoq bo'lsa, eski Android qiymatni bittalik tirnoqqa oladi
    const get = (name) => ((new RegExp(` ${name}=(?:"([^"]*)"|'([^']*)')`).exec(node) || []).slice(1).find(Boolean) || '').replace(/&#(\d+);/g, (all, code) => String.fromCodePoint(code)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    const [x1, y1, x2, y2] = get('bounds').match(/-?\d+/g).map(Number);
    return { text: get('text'), desc: get('content-desc'), id: get('resource-id'), cls: get('class'), pkg: get('package'), x1, y1, x2, y2 };
  });
}
const find = (what) => screen().find((n) => (what.id ? what.id.test(n.id) : what.test(n.text) || what.test(n.desc)));
const middle = (node) => [Math.round((node.x1 + node.x2) / 2), Math.round((node.y1 + node.y2) / 2)];
const press = (node) => sh(`input tap ${middle(node).join(' ')}`);
// Android 11 ning fayl tanlash oynasi "input tap"ni barmoq deb bilmaydi: bosish emulyatorning o'z ekrani orqali beriladi
async function pressFinger(node) {
  try {
    for (const down of ['1', '0']) { adb('emu', 'event', 'mouse', ...middle(node).map(String), '0', down); await sleep(80); }
  } catch { press(node); }
}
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

// Sahifadagi tugmani haqiqiy barmoq bosishi bilan bosadi. Klaviatura ochilib yoki yopilib, tugma surilib ketgan bo'lsa, qaytadan bosadi
async function tap(selector, text = '') {
  for (let i = 0; i < 3; i++) if (await touch(selector, text)) return;
  throw new Error(`bosilmadi: ${selector} ${text}`);
}
async function touch(selector, text) {
  const [left, top] = await where();
  const spot = () => js((sel, word) => {
    const el = [...document.querySelectorAll(sel)].find((x) => x.offsetParent !== null && x.textContent.includes(word));
    if (!el) return null;
    let r = el.getBoundingClientRect();
    const hit = () => { const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return at && (el.contains(at) || at.contains(el)); };
    if (!hit()) { el.scrollIntoView({ block: 'center' }); r = el.getBoundingClientRect(); if (!hit()) return null; }
    window.bosildi = null;
    if (window.kutadi) removeEventListener('click', window.kutadi, true);
    window.kutadi = (event) => { if (window.bosildi === null) window.bosildi = el.contains(event.target); };
    addEventListener('click', window.kutadi, true);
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
  // Bosilganda sahifa qayta ochilgan bo'lsa, javob "undefined". Javob umuman kelmasa, ilova telefonning oynasini (ruxsat) kutib turibdi
  const hit = await Promise.race([
    until(async () => { const answer = await js(() => window.bosildi); return answer === null ? '' : String(answer); }, 'bosish', 3000).catch(() => 'false'),
    sleep(6000).then(() => 'band'),
  ]);
  await sleep(300);
  return hit !== 'false';
}
const type = async (text) => { sh(`input text '${text.replace(/ /g, '%s')}'`); await sleep(400); };
// Maydonga klaviaturadan yozadi. Sekin emulyatorda birinchi harflar yo'qolishi mumkin, shunda qaytadan yoziladi
async function fill(selector, text) {
  const want = text.replace(/\s/g, '');
  let got = '';
  for (let i = 0; i < 3; i++) {
    await tap(selector);
    await until(() => /mInputShown=true/.test(sh('dumpsys input_method')), 'klaviatura', 5000).catch(() => {});
    await js((sel) => document.querySelector(sel).select(), selector);
    await type(text);
    got = await js((sel) => document.querySelector(sel).value.replace(/\s/g, ''), selector);
    if (got === want) return;
  }
  throw new Error(`${selector}: "${got}" yozildi, kerak: "${want}"`);
}
// Element ekranda haqiqatan chizilganmi: sahifada bor-u, joyi bo'm-bo'sh turgan bo'lishi ham mumkin
async function painted(selector) {
  const [left, top] = await where();
  const [x1, y1, x2, y2] = await js((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * devicePixelRatio)); }, selector);
  const image = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 1 << 28 }); // boshida eni va bo'yi, keyin har nuqtaga 4 bayt
  const width = image.readUInt32LE(0);
  const from = image.length - width * image.readUInt32LE(4) * 4;
  const colors = new Set();
  for (let y = top + y1 + 6; y < top + y2 - 6; y += 2) for (let x = left + x1 + 2; x < left + x2 - 2; x += 2) colors.add(image.readUInt32LE(from + (y * width + x) * 4));
  return colors.size > 3;
}
const shown = (selector) => until(() => js((sel) => document.querySelector(sel) !== null, selector), selector);
const gone = (selector) => until(() => js((sel) => document.querySelector(sel) === null, selector), `${selector} yopilishi`);
const go = async (page) => { await js((name) => App.go(name), page); await until(() => js((name) => document.querySelector('main').dataset.page === name, page), page); };

let pictures = 0;
async function shot(name) {
  await sleep(700);
  fs.writeFileSync(path.join(out, `${String(pictures += 1).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
}
// Android 8 da "am start -W" ba'zan javobsiz qotib qoladi, ilova esa ochilgan bo'ladi: buni keyingi qadam baribir tekshiradi
const start = () => quiet(`timeout 20 am start -W -n ${APP}/.MainActivity`);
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

// Imzolangan APK: ichini ko'rib bo'lmaydi, shuning uchun tovar qo'shish va sotuv faqat ekrandagi yozuvlarga qarab qilinadi
const signed = {
  'imzolangan APK: tovar, sotuv, qayta ochilganda joyida': async () => {
    quiet(`pm uninstall ${APP}`); // sinov APK'sining kaliti boshqa, ustidan o'rnatib bo'lmaydi
    adb('install', apk);
    const about = sh(`dumpsys package ${APP}`);
    check(!/DEBUGGABLE/.test(about), 'bu sinov APK');
    check(!/android.permission.INTERNET/.test(about), 'ilovada internet ruxsati bor');
    start();
    // Bosadi, kutilgan narsa chiqmasa qaytadan bosadi
    const step = async (what, next) => {
      for (let i = 0; i < 4; i++) {
        await tapNative(what, 40000);
        const came = await until(() => find(next), 'keyingi oyna', 6000).catch(() => null);
        if (came) return;
      }
      throw new Error(`${what} bosildi, ${next} chiqmadi`);
    };
    const total = async () => { await until(() => find(/^Bosh sahifa$/) && find(/^420\s000/), 'bosh sahifadagi bugungi savdo', 40000); };

    await step(/^Ishni boshlash$/, /^Kassadagi pulni kiriting$/);
    await step(/^Katalog$/, /^Yangi tovar$/);
    await step(/^Yangi tovar$/, { id: /^f-name$/ });
    await tapNative({ id: /^f-name$/ });
    await until(() => /mInputShown=true/.test(sh('dumpsys input_method')), 'klaviatura', 5000).catch(() => {});
    for (const text of ['Stul Milano', '290000', '420000', '10']) { await type(text); sh('input keyevent 61'); await sleep(600); } // 61 — keyingi maydon
    const typed = screen().filter((n) => /^f-(name|cost|price|qty)$/.test(n.id)).map((n) => n.text.replace(/\s/g, ' '));
    same(typed, ['Stul Milano', '290 000', '420 000', '10'], 'yozilgani');
    await shot('tayyor-tovar');
    await step(/^Saqlash$/, /^Kutilayotgan foyda/);
    await step(/^Sotuv$/, /^Stul Milano/);
    await step(/^Stul Milano/, /^1 xil tovar/);
    await step(/^1 xil tovar/, /^To'lovga o'tish/);
    await step(/^To'lovga o'tish/, /^Sotuvni yakunlash/);
    await step(/^Sotuvni yakunlash/, /^Chek chiqarish$/);
    await shot('tayyor-sotildi');
    await step(/^Yangi sotuv$/, /^Sotuvlar tarixi$/);
    await step(/^Bosh$/, /^Bosh sahifa$/);
    await total();
    sh(`am force-stop ${APP}`);
    start();
    await total();
    await shot('tayyor-qayta-ochildi');
    return (/versionName=(\S+)/.exec(about) || [])[1];
  },
};

const steps = {
  'birinchi ochilish': async () => {
    adb('install', '-r', apk);
    check(!/android.permission.INTERNET/.test(sh(`dumpsys package ${APP}`)), 'ilovada internet ruxsati bor');
    start();
    await connect();
    await shown('.hello');
    await sleep(3000);
    await shot('birinchi-ochilish');
    fs.writeFileSync(path.join(out, 'ekran-chetlari.txt'), `${quiet("dumpsys window | grep -iE 'appearance|LIGHT_STATUS|SystemUiVis'")}\n---\n${quiet("dumpsys activity service com.android.systemui/.SystemUIService | grep -iE -A14 'LightBar'")}\n`);
    // Yangi telefonda zaxiralar papkasi hali yo'q, fayl tanlash oynasi baribir ochilishi kerak
    await tap('.hello label', 'Zaxiradan tiklash');
    await until(() => !inApp(), 'fayl tanlash oynasi');
    await sleep(2500);
    await shot('fayl-tanlash-yangi-telefon');
    for (let i = 0; i < 4 && !inApp(); i++) await back();
    await tap('[data-act="start-empty"]');
    await shown('.guide');
    await shot('bosh-sahifa');
    return js(() => `versiya ${App.version}, ${navigator.userAgent.match(/Chrome\/[\d.]+/)[0]}, ekran ${innerWidth}x${innerHeight}`);
  },

  "yangi tovar: klaviatura ochilganda oyna to'g'ri turadi": async () => {
    await tap('#tabs [href="#katalog"]');
    const tall = await js(() => innerHeight);
    await tap('.page-head .btn.primary');
    await shown('#f-name');
    await fill('#f-name', 'Stul Milano');
    await until(() => js((h) => innerHeight < h - 100, tall), 'klaviatura ochilishi');
    await shot('klaviatura');
    const fits = await js(() => { const r = document.querySelector('dialog footer').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.height > 0; });
    check(fits, 'klaviatura oynaning tugmasini yopib qo\'ydi');
    for (const [name, value] of [['cost', '290000'], ['price', '420000'], ['qty', '10']]) await fill(`#f-${name}`, value);
    same(await js(() => ['name', 'cost', 'price', 'qty'].map((n) => document.getElementById(`f-${n}`).value)), ['Stul Milano', '290\u00a0000', '420\u00a0000', '10'], 'kiritilgani');
    await tap('dialog button[type="submit"]');
    await gone('dialog');
    same(await js(() => [...App.state.products.values()].map((p) => p.name)), ['Stul Milano'], 'katalog');
  },

  'tovar rasmi: kamera va galereya oynasi': async () => {
    // Kamera ilovasi birinchi ochilganda ruxsat so'raydi, Android 9 da keyin nimaga ochilganini unutadi. Odam kamerani avval ishlatgan bo'ladi
    for (const right of ['CAMERA', 'RECORD_AUDIO', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) quiet(`pm grant com.android.camera2 android.permission.${right}`);
    await go('katalog');
    await tap('.table .main .link, .tile', 'Stul');
    await tap('[data-act="product-edit"]');
    await shown('dialog');
    await sleep(1500);
    await shot('tahrirlash');
    check(!/mInputShown=true/.test(sh('dumpsys input_method')), 'tahrirlashda klaviatura o\'zi ochildi');
    await tap('dialog .photos label');
    await until(() => !inApp() || find(/camera|kamera/i), 'tanlash oynasi');
    await sleep(2000);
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

  "skaner o'qigan tovar chekka tushadi": async () => {
    await go('katalog');
    await tap('.table .main .link, .tile', 'Stul');
    await tap('[data-act="product-edit"]');
    await tap('[data-act="code-make"]');
    await tap('dialog button[type="submit"]');
    await gone('dialog');
    const code = await js(() => [...App.state.products.values()][0].barcode);
    await go('sotuv');
    check(await js(() => document.activeElement === document.body), 'sotuv ochilganda kursor qidiruvda turibdi');
    // USB yoki Bluetooth skaner telefonga klaviatura bo'lib ulanadi: kodni yozadi, oxirida Enter bosadi
    sh(`input text ${code} && input keyevent 66`);
    await until(() => js(() => App.cart.lines.length === 1), 'tovar chekka tushishi').catch(async (err) => {
      await shot('skaner-xato');
      throw new Error(`${err.message}. Qidiruvda: "${await js(() => document.getElementById('pos-search').value)}", kod: ${code}`);
    });
    await shot('skaner');
    await js(() => App.actions['cart-clear']());
    return code;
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
    await fill('#f-counted', '420000');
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
    await sleep(2500);
    await shot('yuborish');
    const app = front();
    check(!find(/^Ansel Buy System$/), "yuborish ro'yxatida ilovaning o'zi turibdi");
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
    await sleep(1500);
    sh('input swipe 540 1700 540 300 250');
    await sleep(2500);
    await shot('ilovalar-royxati');
    await back();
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
    const died = () => !quiet(`pidof ${APP}`);
    // Fonga endi o'tgan ilovani "am kill" darrov o'chirmaydi, Android 8 da esa umuman. Xotira tugaganda telefon ham aynan kill -9 qiladi
    await until(() => { sh(`am kill ${APP}`); return died(); }, 'am kill', 6000).catch(() => { quiet(`run-as ${APP} kill -9 ${before}`); });
    await until(died, "ilova o'chishi");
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
    const pid = (/^\S+\s+(\d+) .*sandboxed_process/m.exec(quiet('ps -A')) || [])[1];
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
    const title = (what) => screen().find((n) => n.id === 'android:id/title' && what.test(n.text));
    const at = title(/zaxira.*json/);
    // Zaxiralar papkasi ochilmagan bo'lsa (Android 7), unga menyu orqali boriladi
    for (let i = 0; i < 8 && !inApp(); i++) {
      const next = title(/zaxira.*json/) || title(/^Ansel Buy System$/) || title(/^Downloads?$/) || find(/show roots/i);
      if (next) await (i % 2 ? press(next) : pressFinger(next));
      await sleep(1500);
    }
    await until(inApp, 'ilovaga qaytish');
    await shown('dialog');
    await shot('tiklash');
    await tap('dialog button[type="submit"]');
    await until(async () => (await sizes()).mahsulot === 1, 'tiklanish');
    check(files().some((name) => name.includes('tiklashdan-oldin')), `eski holat faylga saqlanmadi: ${files()}`);
    check(at || API < 26, 'fayl tanlash oynasi zaxiralar papkasidan ochilmadi');
  },

  "zaxira faylini Telegramdan ochish": async () => {
    // Telegram fayl turini bilsa ham, bilmasa ham ro'yxatda shu ilova turadi, boshqa fayllarda esa yo'q
    const offered = (file, kind) => sh(`cmd package query-activities --brief -a android.intent.action.VIEW -t ${kind} -d '${file}'`).includes(`${APP}/`);
    const saved = 'content://org.telegram.messenger.provider/media/Android/data/org.telegram.messenger/files/Telegram/Telegram%20Documents/';
    const zaxira = 'Ansel-Buy-System-zaxira-2026-12-22.json';
    same([offered(saved + zaxira, 'application/json'), offered(saved + zaxira, 'application/octet-stream'), offered(`content://media/Telegram/${zaxira}`, 'text/plain'),
      offered(`${saved}narxlar.pdf`, 'application/pdf'), offered(`${saved}xat.txt`, 'text/plain')], [true, true, true, false, false], 'fayl bosilganda ilova taklif qilinishi');
    // Boshqa ilovaning fayli: ilova uni faqat berilgan ruxsat bilan o'qiy oladi. Ruxsatni root bera olmaydi
    adb('unroot');
    await sleep(2000);
    adb('wait-for-device');
    await connect();
    await js(() => App.commit((s) => Core.saveProduct(s, { name: 'Ortiqcha 2', cost: 1, price: 2, qty: 1, unit: 'dona' })).then(() => 1));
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

  "baza fayli buzilsa: tushuntiradi, bo'sh ochiladi, zaxiradan tiklanadi": async () => {
    const inside = (command) => sh(`run-as ${APP} sh -c '${command}'`); // ilovaning o'z papkasida
    sh(`am force-stop ${APP}`);
    inside('head -c 4096 /dev/urandom > cache/buzuq && tail -c +4097 databases/ansel.db >> cache/buzuq && cat cache/buzuq > databases/ansel.db');
    start();
    await connect(); // bitta xato (baza ochilmadi) dasturning konsoliga yoziladi
    await until(() => js(() => document.querySelector('.hello h1').textContent === 'Dastur xotirani ocha olmadi'), 'tushuntirish');
    await shot('baza-buzilgan');
    await tap('[data-act="base-reset"]');
    await tap('dialog button[type="submit"]');
    await until(() => js(() => document.querySelector('.hello h1').textContent === 'Xush kelibsiz'), "bo'sh ochilishi");
    const kept = inside('ls databases');
    check(/buzilgan-\d+\.db/.test(kept), `buzilgan fayl saqlanmadi: ${kept}`);
    const text = fs.readFileSync(path.join(out, 'zaxira.json'), 'utf8');
    await js((data) => { const input = document.querySelector('.hello input[type=file]'); const box = new DataTransfer(); box.items.add(new File([data], 'zaxira.json', { type: 'application/json' })); input.files = box.files; input.dispatchEvent(new Event('change', { bubbles: true })); }, text);
    await shown('dialog');
    await tap('dialog button[type="submit"]');
    await until(async () => (await sizes()).sotuv === 1, 'tiklanish');
    errors.splice(0, errors.length, ...errors.filter((text) => !/dbRead|Java exception/.test(text)));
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
    await js(() => { window.belgi = 2; });
    const letters = () => js(() => parseFloat(getComputedStyle(document.querySelector('.page-head h1, .page-head h2')).fontSize));
    const small = await letters();
    sh('settings put system font_scale 1.3');
    await sleep(3000);
    corner = null;
    const grew = await letters() / small;
    const blank = [];
    for (const page of pages) { await go(page); await shot(`yirik-${page}`); if (!await painted('#tabs')) blank.push(page); }
    const wide = await js(() => document.documentElement.scrollWidth - innerWidth);
    sh('settings put system font_scale 1.0');
    await sleep(3000);
    corner = null;
    sh('settings put system accelerometer_rotation 0');
    sh('settings put system user_rotation 1');
    await sleep(2500);
    await shot('yotiq');
    same(await js(() => window.belgi), 2, 'harf kattalashganda yoki ekran burilganda sahifa qaytadan yuklandi');
    sh('settings put system user_rotation 0');
    await sleep(2000);
    check(grew > 1.25, `harflar kattalashmadi: ${grew}`);
    check(wide <= 0, `yirik harfda sahifa eniga sig'madi: ${wide}px`);
    same(blank, [], 'pastki menyu chizilmagan sahifalar');
  },
};

// ---------- Yugurish ----------

(async () => {
  sh('input keyevent 82');
  for (const name of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) sh(`settings put global ${name} 0`);
  sh('settings put secure show_ime_with_hard_keyboard 1');
  quiet('logcat -c');
  const log = fs.createWriteStream(path.join(out, 'telefon-jurnali.txt'));
  let cat = null;
  (function journal(since) { // "adb root" va uzilishlar jurnalni to'xtatadi, u qaytadan boshlanadi
    cat = spawn('adb', ['logcat', '-v', 'time', ...since]);
    cat.stdout.pipe(log, { end: false });
    cat.on('exit', () => { if (cat) setTimeout(() => { if (cat) journal(['-T', '1']); }, 1000); });
  })([]);

  const lines = [];
  let bad = 0;
  for (const [name, work] of Object.entries({ eski: oldPhone, tayyor: signed }[mode] || steps)) {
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
  const last = cat;
  cat = null;
  last.kill();
  const crash = quiet('logcat -d -b crash');
  if (crash.includes(APP)) { bad += 1; lines.push(`XATO  ilova yiqildi:\n${crash}`); console.log(lines.at(-1)); }
  fs.writeFileSync(path.join(out, 'natija.txt'), `Android API ${API}\n${lines.join('\n')}\n`);
  if (socket) socket.close();
  process.exit(bad ? 1 : 0);
})();
