// Vaqtinchalik tekshiruv: ilova oynasi qayta qurilganda pastki menyu nega ba'zan chizilmaydi
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [apk, out, rounds = '4'] = process.argv.slice(2);
const APP = 'uz.anseluz.buysystem';
const PORT = 9333;
fs.mkdirSync(out, { recursive: true });
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (command) => adb('shell', command).trim();
const quiet = (command) => { try { return sh(command); } catch (err) { return String(err.stdout || ''); } };
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function until(read, what, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  for (;;) {
    try { last = await read(); if (last) return last; } catch (err) { last = err.message; }
    if (Date.now() > end) throw new Error(`kutildi: ${what} (${String(last).slice(0, 200)})`);
    await sleep(200);
  }
}

let socket = null;
let serial = 0;
const waiting = new Map();
const send = (method, params = {}, ms = 8000) => new Promise((resolve, reject) => {
  const id = serial += 1;
  const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`${method}: javob yo'q`)); }, ms);
  waiting.set(id, ({ result, error }) => { clearTimeout(timer); if (error) reject(new Error(error.message)); else resolve(result); });
  socket.send(JSON.stringify({ id, method, params }));
});
const pagesOpen = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((item) => item.type === 'page');
async function attach() {
  if (socket) socket.close();
  const pid = sh(`pidof ${APP}`);
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  const page = await until(async () => (await pagesOpen()).find((item) => item.url.startsWith('https://appassets')), 'sahifa');
  const mine = socket = new WebSocket(page.webSocketDebuggerUrl);
  mine.onmessage = ({ data }) => { const m = JSON.parse(data); const answer = waiting.get(m.id); if (answer) { waiting.delete(m.id); answer(m); } };
  mine.onclose = () => { if (socket === mine) for (const [id, answer] of waiting) { waiting.delete(id); answer({ error: { message: 'sahifa yopildi' } }); } };
  await new Promise((resolve, reject) => { mine.onopen = resolve; mine.onerror = () => reject(new Error('ulanmadi')); });
  await send('Runtime.enable');
  await until(() => js(() => document.querySelector('.hello, .page-head') !== null), 'dastur ochilishi');
}
async function connect() {
  let fails = 0;
  for (;;) {
    try { await attach(); return fails; } catch (err) { console.log(`       ulanish: ${err.message}; ochiq sahifalar: ${JSON.stringify((await pagesOpen().catch(() => [])).map((p) => [p.id.slice(0, 6), p.url.slice(-12), p.description.slice(0, 140)]))}`); if ((fails += 1) > 5) throw err; await sleep(500); }
  }
}
async function js(work, ...args) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${work})(${args.map((a) => JSON.stringify(a)).join(',')})`, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception ? exceptionDetails.exception.description : exceptionDetails.text);
  return result.value;
}

const start = () => sh(`am start -W -n ${APP}/.MainActivity`);
const font = (n) => sh(`settings put system font_scale ${n}`);
let pictures = 0;
const picture = (name) => fs.writeFileSync(path.join(out, `${String(pictures += 1).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
const corner = () => { quiet('uiautomator dump /sdcard/oyna.xml'); const m = /android\.webkit\.WebView"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(quiet('cat /sdcard/oyna.xml')); return m ? m.slice(1).map(Number) : null; };

// Ekrandagi pastki menyu joyida nechta rang bor; 1-3 ta bo'lsa chizilmagan. Sahifa javob bermasa ham o'lchanadi
async function look(name) {
  await sleep(1200);
  const info = await js(() => { const r = document.getElementById('tabs').getBoundingClientRect(); return { y: r.y, h: r.height, dpr: devicePixelRatio, inner: [innerWidth, innerHeight], font: getComputedStyle(document.querySelector('#tabs a')).fontSize, page: document.querySelector('main').dataset.page }; });
  const box = corner() || [0, 0, 0, 0];
  const raw = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 1 << 28 });
  const [w, h] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  const skip = raw.length - w * h * 4;
  const colors = new Set();
  const [y1, y2] = [Math.round(box[1] + info.y * info.dpr) + 6, Math.min(h, Math.round(box[1] + (info.y + info.h) * info.dpr)) - 4];
  for (let y = y1; y < y2; y += 2) for (let x = 2; x < w - 2; x += 2) colors.add(raw.readUInt32LE(skip + (y * w + x) * 4));
  const log = quiet("logcat -d -b main,system,crash,events");
  const count = (re) => (log.match(re) || []).length;
  const ok = colors.size > 3;
  console.log(`${ok ? 'bor   ' : "BO'SH "} ${name} — ranglar ${colors.size}, y=${y1}..${y2}, WebView ${box}, ${JSON.stringify(info)}, glBindSampler ${count(/glBindSampler/g)}, GL xato ${count(/GL error 0x/g)}, chromium xato ${count(/ E chromium/g)}`);
  if (!ok) { picture(name.replace(/[^\w.]+/g, '-')); fs.writeFileSync(path.join(out, `${String(pictures).padStart(2, '0')}-jurnal.txt`), log); }
  return ok;
}

const css = (text) => js((t) => { let el = document.getElementById('tajriba'); if (!el) { el = document.createElement('style'); el.id = 'tajriba'; document.head.append(el); } el.textContent = t; }, text);
const cures = [
  ['sahifa almashsa', () => js(() => App.go('katalog'))],
  ['ustiga nuqta', () => css('#tabs{opacity:.999}')],
  ['qayta chizish', () => js(() => { const t = document.getElementById('tabs'); t.style.display = 'none'; return new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(() => { t.style.display = ''; done(1); })); }); })],
];

// Ilova nega yopilgani: Android 11 dan boshlab telefon buni o'zi yozib boradi
const why = () => quiet(`dumpsys activity exit-info ${APP}`);
const dead = (name) => {
  const file = path.join(out, `YOPILDI-${name.replace(/[^\w]+/g, '-')}`);
  picture(`YOPILDI-${name.replace(/[^\w]+/g, '-')}`);
  fs.writeFileSync(`${file}.txt`, `${why()}\n\n${quiet('logcat -d -b main,system,crash,events')}`);
  console.log(`YOPILDI ${name}\n${why().split('\n').slice(0, 24).join('\n')}`);
  console.log(quiet(`logcat -d -b main,system,crash,events | grep -iE "am_kill|am_proc_died|am_crash|Killing|has died|FATAL|Fatal signal|Force stopping" | tail -15`));
};

(async () => {
  sh('input keyevent 82');
  quiet('logcat -G 16M');
  for (const name of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) sh(`settings put global ${name} 0`);
  adb('install', '-r', apk);
  start();
  await connect();
  await js(() => document.querySelector('[data-act="start-empty"]').click());
  await until(() => js(() => document.querySelector('.guide') !== null), 'bosh sahifa');
  const ways = {
    harf: async (k) => { font(k % 2 ? 1.3 : 1.0); await sleep(1500); },
    yangidan: async () => { sh(`am start -W -n ${APP}/.MainActivity -f 0x10008000`); await sleep(600); }, // o'sha jarayonda eski oyna yopilib, yangisi ochiladi
    qulash: async () => { await send('Page.crash').catch(() => {}); await sleep(2500); },
  };
  const seen = {};
  for (let i = 1; i <= Number(rounds); i++) for (const fresh of [true, false]) for (const [kind, work] of Object.entries(ways)) {
    if (!fresh && i > 2) continue;
    const way = fresh ? `toza ${kind}` : kind;
    font(1.0);
    sh(fresh ? `pm clear ${APP}` : `am force-stop ${APP}`); quiet('logcat -c');
    start();
    await connect();
    if (fresh) {
      await js(() => document.querySelector('[data-act="start-empty"]').click());
      await until(() => js(() => document.querySelector('.guide') !== null), 'bosh sahifa');
    }
    const count = (kind, ok) => { seen[kind] = seen[kind] || [0, 0]; seen[kind][ok ? 0 : 1] += 1; };
    if (!fresh) count('sovuq', await look(`${i} ${way}: sovuq ochilish`)); // yangi ilovada darrov qayta quriladi: xato shunda chiqqan edi
    if (kind === 'qulash') await sleep(1500);
    const before = quiet(`pidof ${APP}`);
    if (!before) { dead(`${i} ${way}`); count('YOPILIB QOLDI', false); continue; }
    for (let k = 1; k <= 2; k++) {
      quiet('logcat -c');
      try {
        await js(() => { window.belgi = 1; });
        await work(k);
        if (!quiet(`pidof ${APP}`)) { dead(`${i} ${way} ${k}`); count('YOPILIB QOLDI', false); break; }
        await connect();
        if (await js(() => window.belgi === 1)) console.log('       (sahifa qayta qurilmadi)');
        const ok = await look(`${i} ${way}: ${k}-qayta qurish${sh(`pidof ${APP}`) === before ? '' : ' (YANGI JARAYON)'}`);
        count(`${way} ${k}`, ok);
        if (!ok) for (const [cure, heal] of cures) { await heal(); if (await look(`      ${cure}`)) { count(`davo: ${cure}`, true); break; } count(`davo: ${cure}`, false); }
      } catch (err) { console.log(`XATO  ${i} ${way} ${k}: ${err.message}`); picture(`XATO-${i}-${way}-${k}`); fs.writeFileSync(path.join(out, `XATO-${i}-${way}-${k}.txt`), quiet('logcat -d')); count(`${way} ${k} xato`, false); }
    }
  }
  fs.writeFileSync(path.join(out, 'nega-yopilgan.txt'), why());
  console.log("JAMI [bor, bo'sh]:", JSON.stringify(seen, null, 1));
  process.exit(0);
})().catch((err) => { console.error('XATO', err); picture('XATO'); process.exit(1); });
