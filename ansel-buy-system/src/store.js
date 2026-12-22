// Ansel Buy System — ma'lumot qayerda turishi.
//
// Dasturning qolgan qismi faqat shu to'rtta funksiyani biladi:
//   load()              — hamma yozuvni o'qiydi
//   commit(changes)     — bitta amalning barcha yozuvini birga saqlaydi (yo hammasi, yo hech biri)
//   replaceAll(data)    — bazani butunlay almashtiradi (zaxiradan tiklash, tozalash)
//   changedElsewhere()  — boshqa oyna yozuv qo'shganmi
//
// Hozir ular kompyuterda va iPhone'da brauzer xotirasi (IndexedDB), Android ilovasida esa ilovaning o'z bazasi
// bilan ishlaydi. Server ulanganda shu to'rttasining server varianti yoziladi, boshqa fayllarga tegilmaydi.

const Store = ((Core, Phone) => {
  'use strict';

  const DB_NAME = Core.APP_ID;
  const DB_VERSION = 2; // Core.COLLECTIONS ga jadval qo'shilsa, bittaga oshiriladi
  const REV = 'rev'; // har yozuvda bittaga oshadi: ikki oyna ochiq bo'lsa, biri ikkinchisini bosib ketmaydi

  class ConflictError extends Error {
    constructor() { super("Ma'lumot boshqa oynada o'zgargan"); this.name = 'ConflictError'; }
  }

  const result = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  const finished = (tx) => new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error("Yozuv bekor bo'ldi"));
  });

  function open() {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    // Yangi versiya faqat yetishmayotgan jadvallarni qo'shadi, bor yozuvlarga tegmaydi
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of Core.COLLECTIONS) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
    };
    return result(request);
  }

  async function browserStore() {
    const db = await open();
    db.onversionchange = () => db.close();
    let rev = 0;
    // strict: yozuv diskka tushgandan keyingina "saqlandi" deyiladi (tok o'chib qolsa ham turadi)
    const begin = (names) => db.transaction(names, 'readwrite', { durability: 'strict' });
    const readRev = async (meta) => { const saved = await result(meta.get(REV)); return saved ? saved.value : 0; };

    return {
      persistent: true,

      async load() {
        const tx = db.transaction(Core.COLLECTIONS);
        const lists = await Promise.all(Core.COLLECTIONS.map((name) => result(tx.objectStore(name).getAll())));
        const data = Object.fromEntries(Core.COLLECTIONS.map((name, i) => [name, lists[i]]));
        const saved = data.meta.find((record) => record.id === REV);
        rev = saved ? saved.value : 0;
        data.meta = data.meta.filter((record) => record.id !== REV);
        return data;
      },

      async commit(changes) {
        const names = Core.COLLECTIONS.filter((name) => name === 'meta' || (changes[name] || []).length > 0);
        const tx = begin(names);
        const end = finished(tx);
        end.catch(() => {}); // xato pastda, await end da ushlanadi
        const meta = tx.objectStore('meta');
        if (await readRev(meta) !== rev) {
          tx.abort();
          throw new ConflictError();
        }
        for (const name of names) for (const record of changes[name] || []) tx.objectStore(name).put(record);
        meta.put({ id: REV, value: rev + 1 });
        await end;
        rev += 1;
      },

      async replaceAll(data) {
        const tx = begin(Core.COLLECTIONS);
        const end = finished(tx);
        end.catch(() => {});
        const next = await readRev(tx.objectStore('meta')) + 1;
        for (const name of Core.COLLECTIONS) {
          const store = tx.objectStore(name);
          store.clear();
          for (const record of data[name] || []) if (record.id !== REV) store.put(record);
        }
        tx.objectStore('meta').put({ id: REV, value: next });
        await end;
        rev = next;
      },

      async changedElsewhere() {
        return await readRev(db.transaction('meta').objectStore('meta')) !== rev;
      },
    };
  }

  // Android ilovasi. Yozuvlar uning bazasida (android/.../Records.java): brauzer xotirasini telefon joy
  // qolmaganda o'zi o'chirib yuborishi mumkin, ilova bazasiga esa tegmaydi.
  function phoneStore({ app, must }) {
    function write(lists, clear) {
      must(app.dbBegin(clear));
      try {
        let part = [];
        let size = 0;
        const flush = () => { must(app.dbPut(JSON.stringify(part))); part = []; size = 0; };
        for (const name of Core.COLLECTIONS) {
          for (const record of lists[name] || []) {
            const text = JSON.stringify(record);
            part.push(name, record.id, text);
            size += text.length;
            if (size > 500000) flush();
          }
        }
        flush();
        must(app.dbEnd(true));
      } catch (err) {
        app.dbEnd(false);
        throw err;
      }
    }

    return {
      persistent: true,

      async load() {
        const data = {};
        for (const name of Core.COLLECTIONS) {
          data[name] = [];
          for (let after = ''; ;) {
            const part = JSON.parse(app.dbRead(name, after));
            if (!part.length) break;
            for (const record of part) data[name].push(record);
            after = part.at(-1).id;
          }
        }
        return data;
      },

      commit: async (changes) => write(changes, false),
      replaceAll: async (data) => write(data, true),
      changedElsewhere: async () => false, // ilova bitta oynada ishlaydi
    };
  }

  // Dastur boshqa sahifa ichida ko'rsatilayotganda (ko'rib chiqish): hech narsa saqlanmaydi,
  // sahifa yopilsa hammasi ketadi.
  function memoryStore() {
    return {
      persistent: false,
      load: async () => ({}),
      commit: async () => {},
      replaceAll: async () => {},
      changedElsewhere: async () => false,
    };
  }

  return { connect: async (preview) => (preview ? memoryStore() : Phone.app ? phoneStore(Phone) : browserStore()), ConflictError };
})(Core, Phone);
