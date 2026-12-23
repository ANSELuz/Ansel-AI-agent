// Ansel Buy System — dastur telefonda ishlaganda.
//
// Dastur bitta, ishlaydigan joyi uchta: kompyuterdagi fayl, Android ilovasi (android/ papkasi) va iPhone'da
// bosh ekranga qo'shilgan sahifa (web/ papkasi). Faylni saqlash va yuborish, chop etish har birida boshqacha.
// Farqning hammasi shu faylda.

const Phone = (() => {
  'use strict';

  const app = window.AnselPhone || null; // Android ilovasi beradigan funksiyalar: android/src/uz/anseluz/buysystem/Bridge.java
  const web = !app && window.self === window.top && /^https?:$/.test(location.protocol);
  const ios = web && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)); // yangi iPad o'zini Mac deb tanitadi
  // Android ilovasida brauzerdan so'ralmaydi: qalamli Samsung'lar o'zini sichqonchali deb aytadi
  const touch = Boolean(app) || window.matchMedia('(pointer: coarse)').matches;
  const here = Boolean(app) || (web && touch);
  const installed = Boolean(app) || navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const sends = Boolean(app) || (ios && Boolean(navigator.share));

  // Ilova funksiyasi bajarilmasa, sababini qaytaradi
  function must(answer) {
    if (answer === 'full') throw new DOMException('Joy qolmadi', 'QuotaExceededError');
    if (answer) throw new Error(answer);
  }

  // ---------- Fayl ----------
  // save() natijasi: { saved: fayl yozildimi, send(): yuborish oynasini ochish, open(): boshqa ilovada ochish }.
  // Kompyuterda brauzer faylni "Yuklanmalar"ga tushiradi, u yerda send va open yo'q.

  const PART = 600000;
  const base64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  async function toApp(name, blob) {
    must(app.fileBegin(name, blob.type));
    try {
      for (let at = 0; at < blob.size; at += PART) must(app.fileAdd(await base64(blob.slice(at, at + PART))));
      must(app.fileEnd());
    } catch (err) {
      app.fileDrop();
      throw err;
    }
    const index = app.fileCount() - 1;
    return { saved: true, send: async () => { must(app.fileSend(index)); return true; }, open: () => app.fileOpen(index) === '' };
  }

  // iPhone: faylni qayerga saqlashni (Fayllar, Telegram) odam o'zi tanlaydi. Bekor qilsa, send() false qaytaradi
  async function share(what) {
    try {
      await navigator.share(what);
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      throw err;
    }
  }

  function download(name, blob) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  let queue = Promise.resolve();
  async function save(name, blob) {
    if (app) {
      const work = queue.then(() => toApp(name, blob));
      queue = work.catch(() => {});
      return work;
    }
    if (sends) {
      const files = [new File([blob], name, { type: blob.type })];
      if (navigator.canShare && navigator.canShare({ files })) return { saved: false, send: () => share({ files }) };
    }
    download(name, blob);
    return { saved: true };
  }

  // Boshqa ilovadan (Telegramdan) shu dasturda ochilgan fayl; yo'q bo'lsa null
  function given() {
    if (!app) return null;
    const parts = [];
    try {
      for (let part = app.givenRead(); part; part = app.givenRead()) parts.push(part);
    } catch (err) {
      console.error(err);
      throw new Core.UserError("Faylni ochib bo'lmadi. Uni telefonga saqlab oling va Zaxira nusxa sahifasida \"Zaxiradan tiklash\"ni bosing");
    }
    return parts.length ? new File(parts, 'zaxira.json', { type: 'application/json' }) : null;
  }

  // Matnni Telegram yoki SMS orqali yuborish oynasi. Kompyuterda bunday oyna yo'q, u yerda matndan nusxa olinadi
  async function sendText(text) {
    if (app) must(app.textSend(text)); else await share({ text });
  }

  // ---------- Chop etish ----------

  // paper: [eni, bo'yi] mm da; berilmasa — A4
  function print(title, paper = [0, 0]) {
    if (app) app.print(title, ...paper); else window.print();
  }

  document.documentElement.classList.toggle('touch', touch);

  // ---------- Klaviatura ----------
  // Android'da klaviatura sahifani qisqartiradi. iPhone'da esa ustini yopadi: pastdan chiqqan oynaning tugmalari,
  // ba'zan yozilayotgan maydon ham uning ortida qoladi. Shuning uchun yozish paytida oyna ko'rinib turgan joyga suriladi
  function followKeyboard() {
    const view = window.visualViewport;
    const root = document.documentElement;
    const fit = () => {
      const field = document.activeElement;
      const body = field && field.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea') && field.closest('.dlg-body');
      root.classList.toggle('typing', Boolean(body));
      if (!body) return;
      root.style.setProperty('--seen', `${view.height}px`);
      root.style.setProperty('--seen-end', `${view.offsetTop + view.height}px`);
      const at = field.getBoundingClientRect();
      const box = body.getBoundingClientRect();
      if (at.top < box.top + 24 || at.bottom > box.bottom - 8) field.scrollIntoView({ block: 'center' });
    };
    let next = 0;
    const soon = () => { cancelAnimationFrame(next); next = requestAnimationFrame(fit); };
    for (const name of ['resize', 'scroll']) view.addEventListener(name, soon);
    for (const name of ['focusin', 'focusout']) document.addEventListener(name, () => setTimeout(fit, 60)); // keyingi maydonga o'tganda fokus bir lahza yo'qoladi
  }
  if (ios && window.visualViewport) followKeyboard();

  return {
    app, web, ios, touch, here, installed, sends, must, save, given, sendText, print,
    bars: (color) => { if (app) app.bars(color); },
    reset: () => must(app.dbReset()), // Android: ochilmay qolgan bazani chetga oladi, keyin dastur bo'sh ochiladi
  };
})();
