// Ansel Buy System — dastur telefonda ishlaganda.
//
// Dastur bitta, ishlaydigan joyi uchta: kompyuterdagi fayl, Android ilovasi (android/ papkasi) va iPhone'da
// bosh ekranga qo'shilgan sahifa (web/ papkasi). Faylni saqlash va yuborish, chop etish har birida boshqacha.
// Farqning hammasi shu faylda.

const Phone = (() => {
  'use strict';

  const app = window.AnselPhone || null; // Android ilovasi beradigan funksiyalar: android/src/uz/anseluz/buysystem/Bridge.java
  const web = !app && window.self === window.top && /^https?:$/.test(location.protocol);
  const ios = web && Boolean(navigator.share) && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const here = Boolean(app) || (web && window.matchMedia('(pointer: coarse)').matches);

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
    if (ios) {
      const files = [new File([blob], name, { type: blob.type })];
      if (navigator.canShare && navigator.canShare({ files })) return { saved: false, send: () => share({ files }) };
    }
    download(name, blob);
    return { saved: true };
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

  return {
    app, web, ios, here, must, save, sendText, print,
    sends: Boolean(app) || ios,
    installed: Boolean(app) || navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches,
    bars: (color) => { if (app) app.bars(color); },
  };
})();
