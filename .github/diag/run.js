// Vaqtinchalik tekshiruv: Android 9 da yirik harf bilan pastki menyu nega chizilmaydi
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [apk, out, mode] = process.argv.slice(2);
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


const start = () => sh(`am start -W -n ${APP}/.MainActivity`);
const go = async (page) => { await js((name) => App.go(name), page); await until(() => js((name) => document.querySelector('main').dataset.page === name, page), page); };
let pictures = 0;
const picture = (name) => fs.writeFileSync(path.join(out, `${String(pictures += 1).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));

// Pastki menyu turgan joyda ekranda nechta rang bor. 1-2 ta bo'lsa, u chizilmagan
async function strip(name, save = false) {
  await sleep(900);
  const [left, top] = await where();
  const info = await js(() => { const r = document.getElementById('tabs').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, dpr: devicePixelRatio, inner: [innerWidth, innerHeight], view: visualViewport ? [visualViewport.width, visualViewport.height, visualViewport.scale, visualViewport.offsetTop] : null, text: document.getElementById('tabs').innerText.replace(/\s+/g, ' '), font: getComputedStyle(document.querySelector('#tabs a')).fontSize, page: document.querySelector('main').dataset.page }; });
  const raw = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 1 << 28 });
  const [w, h] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  const skip = raw.length - w * h * 4;
  const colors = new Map();
  const [x1, x2] = [Math.round(left + info.x * info.dpr) + 2, Math.min(w, Math.round(left + (info.x + info.w) * info.dpr)) - 2];
  const [y1, y2] = [Math.round(top + info.y * info.dpr) + 6, Math.min(h, Math.round(top + (info.y + info.h) * info.dpr)) - 4];
  for (let y = y1; y < y2; y += 2) for (let x = x1; x < x2; x += 2) { const c = raw.readUInt32LE(skip + (y * w + x) * 4); colors.set(c, (colors.get(c) || 0) + 1); }
  console.log(`${colors.size > 3 ? 'bor   ' : 'BO\'SH '} ${name} — ranglar ${colors.size}, joyi y=${y1}..${y2} (ekran ${w}x${h}, burchak ${left},${top}), ${JSON.stringify(info)}`);
  if (save || colors.size <= 3) picture(name.replace(/[^\w.]+/g, '-'));
  return colors.size > 3;
}
const font = (n) => sh(`settings put system font_scale ${n}`);
const cold = async () => { sh(`am force-stop ${APP}`); start(); corner = null; await connect(); };

const FIX = {
  'hech narsa': '', 'chegara yoq': '#tabs{border-top:0!important}', 'fon boshqa': '#tabs{background:#ffeecc!important}', 'alohida qatlam': '#tabs{will-change:transform!important}',
  'fixed emas': '#tabs{position:sticky!important}', 'baland': '#tabs a{min-height:90px!important}', 'yozuv yoq': '#tabs a{font-size:0!important}', 'belgi yoq': '#tabs svg{display:none!important}',
};
const css = (text) => js((t) => { let el = document.getElementById('tajriba'); if (!el) { el = document.createElement('style'); el.id = 'tajriba'; document.head.append(el); } el.textContent = t; }, text);
let explored = 0;
async function explore() { // bo'sh menyu ushlandi: nima uni qaytaradi
  if ((explored += 1) > 2) return;
  console.log('--- bo\'sh menyu ustida tajriba');
  console.log(quiet("logcat -d | grep -iE 'chromium|cr_|WebView|OpenGLRenderer|GLES|EGL' | grep -v eglMakeCurrent | tail -25"));
  for (const [name, text] of Object.entries(FIX)) { await css(text); await strip(`   ${name}`); }
  await css('');
  await strip('   tajribadan keyin');
  await js(() => { scrollBy(0, 40); }); await strip('   surilgandan keyin');
  sh('input keyevent 3'); await sleep(1500); start(); await strip('   yigib ochilganda');
  sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); await sleep(2000); corner = null; await strip('   yotiq'); sh('settings put system user_rotation 0'); await sleep(2000); corner = null; await strip('   tik');
  console.log(quiet(`dumpsys meminfo ${APP} | grep -E 'GL|EGL|Graphics|TOTAL' `));
  console.log('---');
}

(async () => {
  sh('input keyevent 82');
  for (const name of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) sh(`settings put global ${name} 0`);
  adb('install', '-r', apk);
  start();
  await connect();
  await js(() => document.querySelector('[data-act="start-empty"]').click());
  await until(() => js(() => document.querySelector('.guide') !== null), 'bosh sahifa');
  const seen = {};
  const count = async (kind, name) => { const ok = await strip(name); seen[kind] = seen[kind] || [0, 0]; seen[kind][ok ? 0 : 1] += 1; if (!ok) await explore(); };
  let scale = 1.0;
  const flip = async () => { scale = scale === 1.0 ? 1.3 : 1.0; font(scale); await sleep(1800); corner = null; await connect(); };
  const before = {
    'oddiy': async () => {},
    'tungi': async () => { quiet('cmd uimode night yes'); await go('bosh'); await sleep(700); quiet('cmd uimode night no'); },
    'klaviatura': async () => { await go('katalog'); await js(() => document.querySelector('.page-head .btn.primary').click()); await sleep(500); const r = await js(() => { const b = document.getElementById('f-name').getBoundingClientRect(); return [(b.x + 40) * devicePixelRatio, (b.y + 10) * devicePixelRatio]; }); const [l, t] = await where(); sh(`input tap ${Math.round(l + r[0])} ${Math.round(t + r[1])}`); await sleep(900); },
    'yigilgan': async () => { sh('input keyevent 3'); await sleep(900); },
  };
  for (let i = 0; i < 6; i++) for (const [kind, work] of Object.entries(before)) {
    await work();
    await flip();
    if (kind === 'yigilgan') { start(); await sleep(800); corner = null; await connect(); }
    await js(() => { for (const dlg of [...UI.dialogs].reverse()) dlg.close(); document.activeElement.blur(); });
    await count(`qayta qurish, ${kind}`, `${i + 1}. ${kind} ${scale}`);
  }
  for (let i = 0; i < 16; i++) { if (i === 8) { font(1.0); await sleep(1500); } await cold(); await count('sovuq ochilish', `${i + 1}. sovuq`); }
  console.log('JAMI [bor, bo\'sh]:', JSON.stringify(seen));
  process.exit(0);
})().catch((err) => { console.error('XATO', err); picture('XATO'); process.exit(1); });
