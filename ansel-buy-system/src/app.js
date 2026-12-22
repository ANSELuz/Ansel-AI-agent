// Ansel Buy System — dastur qobig'i: menyu, sahifalar orasida yurish, amalni saqlash, zaxira, ishga tushish.

const App = ((Core, Fmt, Store, Demo, UI, Xlsx) => {
  'use strict';

  const { html, raw, icon, toast } = UI;
  const main = document.getElementById('page');
  const CART_KEY = 'ansel-buy-system:chek';

  const app = {
    state: Core.createState(),
    store: null,
    // Fayl boshqa sahifa ichida ko'rsatilmoqda (ko'rib chiqish): u yerda chop etish va fayl saqlash ishlamaydi
    preview: window.self !== window.top,
    cart: { lines: [], discount: null },
    pages: {}, actions: {}, changes: {}, forms: {}, commit, attempt, go, render, refresh, backup, saveCart, startDemo, startEmpty, restoreFile,
  };

  // Menyu: [sahifa, nomi, belgisi] yoki [guruh nomi, belgisi, ichidagi sahifalar]
  const MENU = [
    { page: 'bosh', label: 'Bosh sahifa', icon: 'home' },
    { page: 'sotuv', label: 'Sotuv', icon: 'cart' },
    { page: 'tranzaksiyalar', label: 'Tranzaksiyalar', icon: 'receipt' },
    {
      label: 'Tovarlar', icon: 'box', items: [
        ['katalog', 'Katalog'], ['kirim', 'Kirim'], ['inventarizatsiya', 'Inventarizatsiya'],
        ['narxlar', 'Qayta baholash'], ['chiqim', 'Hisobdan chiqarish'], ['yetkazuvchilar', 'Yetkazib beruvchilar'],
      ],
    },
    { label: 'Mijozlar', icon: 'users', items: [['mijozlar', 'Barcha mijozlar'], ['guruhlar', 'Guruhlar']] },
    { page: 'qarzlar', label: 'Qarzlar', icon: 'debt' },
    { label: 'Kassa', icon: 'wallet', items: [['kassa', 'Kirim va chiqim'], ['smenalar', 'Smenalar'], ['toifalar', 'Kirim-chiqim turlari']] },
    {
      label: 'Hisobotlar', icon: 'chart', items: [
        ['hisobot', 'Kunlik hisobot'], ['umumiy', 'Umumiy'], ['tovar-hisoboti', 'Tovarlar'],
        ['sotuvchi-hisoboti', 'Sotuvchilar'], ['mijoz-hisoboti', 'Mijozlar'], ['moliya', 'Foyda va zarar'],
      ],
    },
    { label: 'Sozlamalar', icon: 'gear', items: [['sozlamalar', "Do'kon va chek"], ['xodimlar', 'Xodimlar'], ['zaxira', 'Zaxira nusxa']] },
  ];
  // Telefonda pastki qator
  const TABS = [['bosh', 'Bosh', 'home'], ['katalog', 'Katalog', 'box'], ['sotuv', 'Sotuv', 'cart'], ['tranzaksiyalar', 'Tarix', 'receipt'], ['menyu', 'Menyu', 'menu']];

  // ---------- Amalni bajarish ----------

  let queue = Promise.resolve(); // amallar navbat bilan yoziladi
  let saving = 0;

  // plan(state) amalning yozuvlarini tayyorlaydi. Avval xotiraga yoziladi, keyin ekranda ko'rinadi:
  // ekranda ko'ringan narsa har doim saqlangan bo'ladi. quiet — ekran qayta chizilmaydi (qoralama yozilayotganda).
  function commit(plan, { quiet = false } = {}) {
    saving += 1;
    const work = queue.then(() => save(plan, quiet)).finally(() => { saving -= 1; });
    queue = work.catch(() => {});
    return work;
  }

  async function save(plan, quiet) {
    try {
      const result = plan(app.state);
      await app.store.commit(result.changes);
      Core.apply(app.state, result.changes);
      if (!quiet) {
        render();
        for (const dlg of UI.dialogs) dlg.refresh();
      }
      return result;
    } catch (err) {
      if (err instanceof Store.ConflictError) {
        await reload();
        throw new Core.UserError("Dastur boshqa oynada ham ochiq va u yerda yozuv qo'shilgan. Ma'lumot yangilandi, amalni qaytadan bajaring");
      }
      throw err;
    }
  }

  // Oynasiz amallar uchun: xato bo'lsa, tepada xabar chiqadi.
  async function attempt(work) {
    try { return await work(); } catch (err) { toast(UI.errorText(err), true); return null; }
  }

  async function reload() {
    app.state = Core.createState(await app.store.load());
    render();
  }

  // ---------- Sahifalar ----------

  let route = { page: 'bosh', param: null };
  let hash = '';
  let previous = '';
  let linked = false; // havola bosildi (brauzerning "orqaga" tugmasi emas)
  const scrolls = new Map(); // "orqaga" qaytilganda ro'yxat o'sha joyida ochilsin

  // Bitta yozuvning sahifasi: tovar-<id>, hujjat-<id>, mijoz-<id>, yetkazuvchi-<id>
  function parseHash() {
    hash = decodeURIComponent(location.hash.slice(1));
    const [, name, id] = /^(tovar|hujjat|mijoz|yetkazuvchi)-(.+)$/.exec(hash) || [];
    if (app.pages[hash]) return { page: hash, param: null };
    return name ? { page: name, param: id } : { page: 'bosh', param: null };
  }

  function go(next) {
    if (hash === next) { render(); window.scrollTo(0, 0); return; }
    linked = true;
    location.hash = next;
  }

  const page = () => app.pages[route.page];
  function refresh(...names) {
    const { live = {} } = page();
    UI.refresh(main, names.length ? Object.fromEntries(names.map((name) => [name, live[name]])) : live);
  }

  function render() {
    const shown = page();
    const scroll = window.scrollY;
    main.innerHTML = html`${notices()}${shown.render(route.param)}`;
    main.dataset.page = route.page;
    if (shown.live) refresh();
    renderShell();
    window.scrollTo(0, scroll);
    if (shown.onShow) shown.onShow(route.param);
  }

  // Menyuda qaysi bo'lim belgilanadi: ichki sahifalarda — ularning ro'yxati
  const section = () => { const { parent } = page(); return typeof parent === 'function' ? parent(route.param) : parent || route.page; };

  // Muddati o'tgan qarzdorlar soni
  function lateBadge() {
    const late = Core.debtors(app.state, Fmt.dayKey()).filter((d) => d.overdue > 0).length;
    return late ? html`<b class="count">${late}</b>` : '';
  }

  function renderShell() {
    const here = section();
    const late = lateBadge();
    const current = (name) => raw(here === name ? 'aria-current="page"' : '');
    document.getElementById('nav').innerHTML = html`${MENU.map((item) => {
      if (item.page) return html`<a href="#${item.page}" ${current(item.page)}>${icon(item.icon, 21)}<span>${item.label}</span>${item.page === 'qarzlar' ? late : ''}</a>`;
      const open = item.items.some(([name]) => name === here);
      return html`
        <a href="#${item.items[0][0]}" class="head" aria-expanded="${String(open)}">${icon(item.icon, 21)}<span>${item.label}</span>${icon('chevron', 16)}</a>
        ${open ? html`<div class="sub">${item.items.map(([name, label]) => html`<a href="#${name}" ${current(name)}>${label}</a>`)}</div>` : ''}`;
    })}`;
    const active = document.querySelector('#nav [aria-current]');
    if (active) active.scrollIntoView({ block: 'nearest' }); // past ekranda menyu sig'masa, tanlangani ko'rinib tursin
    const tab = TABS.some(([name]) => name === here) ? here : 'menyu';
    document.getElementById('tabs').innerHTML = html`${TABS.map(([name, label, iconName]) => html`
      <a href="#${name}" ${raw(tab === name ? 'aria-current="page"' : '')}>${icon(iconName, 23)}<span>${label}</span>${name === 'menyu' ? late : ''}</a>`)}`;
    document.getElementById('side-foot').innerHTML = html`
      ${sellerButton()}
      <button type="button" data-act="backup" class="only-local">${icon('save', 18)}<span>Zaxira olish<small>${app.backupLabel()}</small></span></button>`;
    document.title = `${page().title} — Ansel Buy System`;
  }

  const initials = app.initials = (name) => name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  function sellerButton() {
    if (Core.active(app.state, 'sellers').length === 0) return '';
    const seller = Core.sellerNow(app.state);
    return html`<button type="button" data-act="seller-pick">${seller ? html`<b class="face">${initials(seller.name)}</b>` : icon('user', 18)}<span>${seller ? seller.name : 'Kim ishlayapti?'}<small>${seller ? 'hozir ishlayapti' : 'xodimni tanlang'}</small></span></button>`;
  }

  const menuLink = (iconName, name, label) => html`<a href="#${name}">${icon(iconName, 20)}<span>${label}</span>${name === 'qarzlar' ? lateBadge() : ''}${icon('chevron', 16)}</a>`;

  // Telefondagi "Menyu": hamma bo'limlar
  app.pages.menyu = {
    title: 'Menyu',
    render: () => html`
      <div class="page-head"><h1>Menyu</h1></div>
      <div class="menu-side">${sellerButton()}<button type="button" class="only-local" data-act="backup">${icon('save', 18)}<span>Zaxira olish<small>${app.backupLabel()}</small></span></button></div>
      <section class="card menu">${MENU.filter((item) => item.page).map((item) => menuLink(item.icon, item.page, item.label))}</section>
      ${MENU.filter((item) => item.items).map((item) => html`
        <h3>${item.label}</h3><section class="card menu">${item.items.map(([name, label]) => menuLink(item.icon, name, label))}</section>`)}`,
  };

  // Sahifa tepasidagi ogohlantirishlar
  function notices() {
    const { state } = app;
    const flags = Core.flagsOf(state);
    const list = [];
    if (!app.store.persistent && !flags.demo) {
      list.push(html`<div class="notice bad">${icon('alert')}<p><strong>Bu yerda ma'lumot saqlanmaydi.</strong> Sahifa yopilsa, hammasi o'chadi. Do'konda ishlatish uchun faylni kompyuterga saqlab, brauzerda oching.</p></div>`);
    }
    if (flags.demo) {
      list.push(html`
        <div class="notice">${icon('alert')}
          <p><strong>Namuna ma'lumotlar.</strong> Tovar, mijoz va summalar o'ylab topilgan. ${app.preview ? "Do'konda ishlatish uchun faylni kompyuterga saqlab, brauzerda oching." : ''}</p>
          <button type="button" class="btn small" data-act="demo-clear">Tozalab, o'zimnikini boshlash</button>
        </div>`);
    }
    const lastTs = Math.max(0, ...[state.cashMoves, state.stockMoves, state.debtMoves].map((moves) => (moves.length ? moves.at(-1).ts : 0)));
    if (lastTs - Date.now() > 3600000) {
      list.push(html`<div class="notice bad">${icon('alert')}<p><strong>Kompyuter sanasini tekshiring.</strong> Hozir ${Fmt.dateShort(Fmt.dayKey())}, oxirgi yozuv esa ${Fmt.dateShort(Fmt.dayKey(lastTs))} kuni qilingan. Sana noto'g'ri bo'lsa, hisobot ham noto'g'ri chiqadi.</p></div>`);
    }
    return list;
  }

  // ---------- Zaxira ----------

  app.backupLabel = () => {
    const { lastBackup } = Core.flagsOf(app.state);
    return lastBackup ? `oxirgisi: ${Fmt.dateNear(Fmt.dayKey(lastBackup))}` : 'hali olinmagan';
  };

  // Necha kundan beri zaxira olinmagan (yozuv bo'lmasa 0)
  app.backupAge = () => {
    const { state } = app;
    const flags = Core.flagsOf(state);
    if (app.preview || flags.demo || state.stockMoves.length + state.cashMoves.length === 0) return 0;
    const since = flags.lastBackup || Math.min(...[state.cashMoves[0], state.stockMoves[0]].filter(Boolean).map((m) => m.ts));
    return Fmt.daysBetween(Fmt.dayKey(since), Fmt.dayKey());
  };

  const saveBackup = (name, state, now) => UI.saveFile(`Ansel-Buy-System-${name}-${Fmt.dayKey(now)}.json`, new Blob([JSON.stringify(Core.exportData(state, now))], { type: 'application/json' }));

  async function backup() {
    const now = Date.now();
    await commit((state) => Core.saveMeta(state, 'flags', { lastBackup: now }));
    saveBackup('zaxira', app.state, now);
  }

  async function restoreFile(file) {
    const { data, exportedAt } = Core.importData(await file.text());
    const next = Core.createState(data);
    const { state } = app;
    const hasData = state.products.size + state.customers.size + state.cashMoves.length > 0 && !Core.flagsOf(state).demo;
    const ok = await UI.ask({
      title: 'Zaxiradan tiklash', ok: 'Tiklash', danger: hasData,
      text: html`Fayl ${Fmt.dateShort(Fmt.dayKey(Date.parse(exportedAt) || Date.now()))} kuni olingan: ${next.products.size} ta tovar, ${next.customers.size} ta mijoz, ${next.sales.size} ta sotuv.
        ${hasData ? "Hozirgi ma'lumotlar uning o'rniga almashtiriladi. Ehtiyot uchun hozirgi holat avval faylga saqlanadi." : ''}`,
    });
    if (!ok) return false;
    if (hasData) saveBackup('tiklashdan-oldin', state, Date.now());
    const flags = (data.meta.find((m) => m.id === 'flags') || {}).value;
    data.meta = [...data.meta.filter((m) => m.id !== 'flags'), { id: 'flags', value: { ...flags, started: true } }];
    await replaceAll(data);
    toast('Zaxira tiklandi');
    return true;
  }

  async function replaceAll(data) {
    await app.store.replaceAll(data);
    app.state = Core.createState(data);
    app.cart = { lines: [], discount: null };
    saveCart();
    for (const dlg of [...UI.dialogs].reverse()) dlg.close();
    render();
  }

  function startDemo() { return replaceAll(Demo.build()); }
  function startEmpty() { return replaceAll({ meta: [{ id: 'flags', value: { started: true } }] }); }

  // ---------- Yakunlanmagan chek ----------
  // Sahifa tasodifan yopilsa, yig'ilgan chek yo'qolmasin.

  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(app.cart)); } catch { /* xotira yopiq bo'lsa, shart emas */ }
  }
  function restoreCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY));
      const lines = saved.lines.filter((line) => { const p = app.state.products.get(line.productId); return p && !p.archived; });
      app.cart = { lines, discount: saved.discount || null };
    } catch { /* saqlangan chek yo'q */ }
  }

  // ---------- Birinchi ochilish ----------

  function welcome() {
    document.body.classList.add('welcome');
    main.innerHTML = html`
      <section class="hello">
        <h1>Xush kelibsiz</h1>
        <p>Sotuv, ombor, mijozlar qarzi va kassa bitta dasturda. Ma'lumotlar shu kompyuterda saqlanadi, internet kerak emas.</p>
        <button type="button" class="btn primary big" data-act="start-empty">Ishni boshlash</button>
        <button type="button" class="btn big" data-act="start-demo">Avval namuna bilan ko'rish</button>
        <label class="btn big">Zaxiradan tiklash<input type="file" accept=".json,application/json" data-act-change="restore" class="hidden-file"></label>
        <p class="mute">Dasturni oldin ishlatgan bo'lsangiz-u bu oyna chiqqan bo'lsa, ehtimol uni boshqa brauzerda ochgansiz. Har doim bitta brauzerdan foydalaning.</p>
      </section>`;
  }
  const started = (work) => attempt(async () => { document.body.classList.remove('welcome'); await work(); go('bosh'); });

  // ---------- Umumiy amallar ----------

  Object.assign(app.actions, {
    'close-dialog': (el, self) => self.close(),
    'start-empty': () => started(startEmpty),
    'start-demo': () => started(startDemo),
    backup: () => attempt(async () => { await backup(); toast("Zaxira fayli saqlandi. Uni fleshka yoki Telegramga ham ko'chirib qo'ying"); }),
    'demo-clear': () => attempt(async () => {
      const ok = await UI.ask({ title: 'Namunani tozalash', text: "Namuna tovar, mijoz va sotuvlar o'chadi. Keyin o'z ma'lumotingizni kiritasiz.", ok: 'Tozalash' });
      if (ok) { await startEmpty(); go('bosh'); }
    }),
    'view-set': (el) => {
      const { key, value } = el.dataset;
      const { view } = page();
      view[key] = key === 'limit' ? Number(value) : value;
      render();
    },
    // Jadval ustuni bo'yicha tartiblash: birinchi bosishda kattasi tepada, ikkinchisida aksincha
    sort: (el) => {
      const { view } = page();
      const by = Number(el.dataset.id);
      Object.assign(view, view.sortBy === by ? { sortUp: !view.sortUp } : { sortBy: by, sortUp: false });
      render();
    },
    excel: () => {
      const [name, cols, rows] = page().excel(route.param);
      UI.saveFile(`${name} ${Fmt.dayKey()}.xlsx`, Xlsx.build({ name, ...UI.sheet(cols, rows) }));
      toast(`${rows.length} ta qator Excel fayliga saqlandi`);
    },
    copy: (el) => UI.copyText(el.dataset.text),
  });

  Object.assign(app.changes, {
    'range-date': (el) => {
      if (!Fmt.isDay(el.value)) return;
      const { view } = page();
      const [from, to] = UI.rangeOf(view);
      Object.assign(view, { from, to, [el.dataset.key]: el.value });
      if (view.from > view.to) view[el.dataset.key === 'from' ? 'to' : 'from'] = el.value;
      render();
    },
    restore: (el) => attempt(async () => {
      const [file] = el.files;
      el.value = '';
      if (file && await restoreFile(file)) { document.body.classList.remove('welcome'); go('bosh'); }
    }),
  });

  // ---------- Hodisalar ----------

  document.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href^="#"]');
    if (anchor) {
      event.preventDefault();
      if (document.body.classList.contains('welcome')) return;
      for (const dlg of [...UI.dialogs].reverse()) dlg.close();
      const next = anchor.getAttribute('href').slice(1);
      if (anchor.classList.contains('back') && previous === next) window.history.back(); else go(next);
      return;
    }
    const el = event.target.closest('[data-act]');
    if (!el || el.disabled) return;
    if (el.type === 'submit') event.preventDefault();
    const self = UI.dialogs.find((d) => d.el === el.closest('dialog'));
    const action = (self && self.actions[el.dataset.act]) || app.actions[el.dataset.act];
    if (action) action(el, self);
  });

  document.addEventListener('change', (event) => {
    const change = app.changes[event.target.dataset.actChange];
    if (change) change(event.target, UI.dialogs.find((d) => d.el === event.target.closest('dialog')));
  });

  // Sahifadagi (oynadan tashqari) maydonlar: data-bind — ko'rinish filtri
  main.addEventListener('input', (event) => {
    const el = event.target;
    if (el.dataset.type === 'money') UI.formatMoney(el);
    if (el.dataset.bind) { page().view[el.dataset.bind] = el.value; refresh(); }
    if (page().onInput) page().onInput(el);
  });

  document.addEventListener('keydown', (event) => {
    // Skaner koddan keyin Enter bosadi, tovar oynasi to'lmasdan yopilib qolmasin
    if (event.key === 'Enter' && event.target.name === 'barcode') { event.preventDefault(); return; }
    if (event.key === 'Enter' && event.target.id === 'customer-search') {
      event.preventDefault();
      const box = event.target.closest('.picker');
      (box.querySelector('[data-act="customer-pick"]') || box.querySelector('[data-act="customer-new"]')).click();
      return;
    }
    if (UI.topDialog() || document.body.classList.contains('welcome')) return;
    if (event.key === 'F2') { event.preventDefault(); go('sotuv'); }
    if (page().onKey) page().onKey(event);
  });

  window.history.scrollRestoration = 'manual';
  window.addEventListener('hashchange', () => {
    if (document.body.classList.contains('welcome')) return;
    if (page().onLeave) page().onLeave(route.param);
    scrolls.set(hash, window.scrollY);
    previous = hash;
    route = parseHash();
    render();
    window.scrollTo(0, linked ? 0 : scrolls.get(hash) || 0);
    linked = false;
  });
  window.addEventListener('pagehide', () => { if (app.store && page().onLeave) page().onLeave(route.param); });

  // Boshqa oynada yozuv qo'shilgan bo'lsa yoki yangi kun boshlangan bo'lsa, ekran yangilanadi.
  let shownDay = Fmt.dayKey();
  async function wake() {
    if (document.hidden || saving || !app.store || document.body.classList.contains('welcome')) return;
    if (await app.store.changedElsewhere().catch(() => false)) {
      // Navbatga turadi: yangilanib bo'lguncha yozuv qo'shilmaydi
      queue = queue.then(async () => { if (await app.store.changedElsewhere()) await reload(); }).catch((err) => toast(UI.errorText(err), true));
    } else if (Fmt.dayKey() !== shownDay && !UI.topDialog()) render();
    shownDay = Fmt.dayKey();
  }
  document.addEventListener('visibilitychange', wake);
  setInterval(wake, 30000);

  // ---------- Ishga tushish ----------

  app.start = async () => {
    document.body.classList.toggle('preview', app.preview);
    route = parseHash();
    try {
      app.store = await Store.connect(app.preview);
      app.state = Core.createState(await app.store.load());
    } catch (err) {
      console.error(err);
      document.body.classList.add('welcome');
      main.innerHTML = html`
        <section class="hello">
          <h1>Dastur xotirani ocha olmadi</h1>
          <p>Brauzer bu faylga ma'lumot saqlashga ruxsat bermayapti. Faylni Google Chrome yoki Microsoft Edge'da, oddiy (maxfiy emas) oynada oching.</p>
          <p class="mute">Xato: ${err && err.message ? err.message : String(err)}</p>
        </section>`;
      return;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if (!Core.flagsOf(app.state).started) {
      if (!app.preview) { welcome(); return; }
      await startDemo();
      return;
    }
    restoreCart();
    render();
  };

  return app;
})(Core, Fmt, Store, Demo, UI, Xlsx);
