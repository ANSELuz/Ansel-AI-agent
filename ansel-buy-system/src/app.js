// Ansel BUY SYSTEM — dastur qobig'i: sahifalar orasida yurish, amalni saqlash, zaxira, ishga tushish.

const App = ((Core, Fmt, Store, Demo, UI) => {
  'use strict';

  const { html, icon, toast } = UI;
  const main = document.getElementById('page');
  const CART_KEY = 'ansel-buy-system:chek';

  const app = {
    state: Core.createState(),
    store: null,
    // Fayl boshqa sahifa ichida ko'rsatilmoqda (ko'rib chiqish): u yerda chop etish va fayl saqlash ishlamaydi
    preview: window.self !== window.top,
    cart: { lines: [], discount: null },
    pages: {}, actions: {}, forms: {}, commit, attempt, go, render, refresh, backup, saveCart, startDemo, startEmpty, restoreFile,
  };

  const NAV = [
    ['bosh', 'Bosh sahifa', 'home'],
    ['sotuv', 'Sotuv', 'cart'],
    ['tovarlar', 'Tovarlar', 'box'],
    ['mijozlar', 'Mijozlar', 'users'],
    ['qarzlar', 'Qarzlar', 'debt'],
    ['kassa', 'Kassa', 'wallet'],
    ['hisobot', 'Hisobot', 'chart'],
    ['sozlamalar', 'Sozlamalar', 'gear'],
  ];
  const TABS = ['sotuv', 'tovarlar', 'qarzlar', 'kassa']; // telefonda pastki qatorda, qolgani "Menyu"da

  // ---------- Amalni bajarish ----------

  let saving = false;

  // plan(state) amalning yozuvlarini tayyorlaydi. Avval xotiraga yoziladi, keyin ekranda ko'rinadi:
  // ekranda ko'ringan narsa har doim saqlangan bo'ladi.
  async function commit(plan) {
    if (saving) throw new Core.UserError('Oldingi amal saqlanmoqda, bir zum kuting');
    saving = true;
    try {
      const result = plan(app.state);
      await app.store.commit(result.changes);
      Core.apply(app.state, result.changes);
      render();
      for (const dlg of UI.dialogs) dlg.refresh();
      return result;
    } catch (err) {
      if (err instanceof Store.ConflictError) {
        await reload();
        throw new Core.UserError("Dastur boshqa oynada ham ochiq va u yerda yozuv qo'shilgan. Ma'lumot yangilandi, amalni qaytadan bajaring");
      }
      throw err;
    } finally {
      saving = false;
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

  function parseHash() {
    const hash = location.hash.slice(1);
    if (hash.startsWith('mijoz-')) return { page: 'mijoz', param: hash.slice(6) };
    return { page: app.pages[hash] ? hash : 'bosh', param: null };
  }

  function go(hash) {
    if (location.hash === `#${hash}`) { render(); window.scrollTo(0, 0); } else location.hash = hash;
  }

  const page = () => app.pages[route.page];
  function refresh(name) {
    const { live } = page();
    UI.refresh(main, name ? { [name]: live[name] } : live);
  }

  function render() {
    const shown = page();
    const scroll = window.scrollY;
    main.innerHTML = html`${notices()}${shown.render(route.param)}`;
    main.dataset.page = route.page;
    if (shown.live) refresh();
    renderShell();
    window.scrollTo(0, scroll);
    if (shown.onShow) shown.onShow();
  }

  const link = ([name, label, iconName], badge = 0) => {
    const active = route.page === name || (name === 'mijozlar' && route.page === 'mijoz');
    return html`<a href="#${name}" ${UI.raw(active ? 'aria-current="page"' : '')}>${icon(iconName, 22)}<span>${label}</span>${badge ? html`<b class="count">${badge}</b>` : ''}</a>`;
  };

  function renderShell() {
    const today = Fmt.dayKey();
    const late = Core.debtors(app.state, today).filter((d) => d.overdue > 0).length;
    const badge = (item) => link(item, item[0] === 'qarzlar' ? late : 0);
    document.getElementById('nav').innerHTML = html`${NAV.map(badge)}`;
    document.getElementById('tabs').innerHTML = html`
      ${NAV.filter(([name]) => TABS.includes(name)).map(badge)}
      <button type="button" data-act="menu" ${UI.raw(TABS.includes(route.page) ? '' : 'aria-current="page"')}>${icon('menu', 22)}<span>Menyu</span></button>`;
    document.getElementById('side-foot').innerHTML = html`
      <p>${Fmt.dateFull(today)}</p>
      <button type="button" data-act="backup" class="only-local">${icon('save', 18)}<span>Zaxira olish<small>${backupLabel()}</small></span></button>`;
    document.title = `${page().title} — Ansel BUY SYSTEM`;
  }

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

  function backupLabel() {
    const { lastBackup } = Core.flagsOf(app.state);
    return lastBackup ? `oxirgisi: ${Fmt.dateNear(Fmt.dayKey(lastBackup))}` : 'hali olinmagan';
  }

  // Necha kundan beri zaxira olinmagan (yozuv bo'lmasa 0)
  app.backupAge = () => {
    const { state } = app;
    const flags = Core.flagsOf(state);
    if (app.preview || flags.demo || state.stockMoves.length + state.cashMoves.length === 0) return 0;
    const since = flags.lastBackup || Math.min(...[state.cashMoves[0], state.stockMoves[0]].filter(Boolean).map((m) => m.ts));
    return Fmt.daysBetween(Fmt.dayKey(since), Fmt.dayKey());
  };

  async function backup() {
    const now = Date.now();
    await commit((state) => Core.saveMeta(state, 'flags', { lastBackup: now }));
    UI.saveFile(`Ansel-BUY-SYSTEM-zaxira-${Fmt.dayKey(now)}.json`, JSON.stringify(Core.exportData(app.state, now)));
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
    if (hasData) UI.saveFile(`Ansel-BUY-SYSTEM-tiklashdan-oldin-${Fmt.dayKey()}.json`, JSON.stringify(Core.exportData(state)));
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
    menu() {
      UI.dialog({
        title: 'Menyu', size: 'narrow',
        body: html`<nav class="menu">${NAV.map((item) => link(item))}</nav>
          <button type="button" class="btn only-local" data-act="backup">${icon('save', 18)} Zaxira olish (${backupLabel()})</button>`,
      });
    },
    'view-set': (el) => {
      const { key, value } = el.dataset;
      page().view[key] = key === 'limit' ? Number(value) : value;
      render();
    },
    copy: (el) => UI.copyText(el.dataset.text),
  });

  const changes = {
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
  };

  // ---------- Hodisalar ----------

  document.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href^="#"]');
    if (anchor) {
      event.preventDefault();
      if (document.body.classList.contains('welcome')) return;
      for (const dlg of [...UI.dialogs].reverse()) dlg.close();
      go(anchor.getAttribute('href').slice(1));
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
    const change = changes[event.target.dataset.actChange];
    if (change) change(event.target);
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

  window.addEventListener('hashchange', () => {
    if (document.body.classList.contains('welcome')) return;
    route = parseHash();
    render();
    window.scrollTo(0, 0);
  });

  // Boshqa oynada yozuv qo'shilgan bo'lsa yoki yangi kun boshlangan bo'lsa, ekran yangilanadi.
  let shownDay = Fmt.dayKey();
  async function wake() {
    if (document.hidden || saving || !app.store || document.body.classList.contains('welcome')) return;
    if (await app.store.changedElsewhere().catch(() => false)) {
      if (saving) return;
      saving = true; // yangilanib bo'lguncha yozuv qo'shilmasin
      await attempt(reload);
      saving = false;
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
})(Core, Fmt, Store, Demo, UI);
