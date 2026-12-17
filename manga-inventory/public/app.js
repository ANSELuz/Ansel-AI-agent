(() => {
  'use strict';

  const POLL_MS = 7000;

  const app = document.getElementById('app');
  const dialog = document.getElementById('row-dialog');
  const statusEl = document.getElementById('status');
  const toastEl = document.getElementById('toast');

  const state = {
    warehouseId: null, // hozir ochiq sklad (bosh sahifada null)
    data: null,        // { warehouse, rows: [...] } ochiq sklad uchun
    json: '',          // oxirgi olingan ma'lumot (keraksiz qayta chizishni oldini olish)
    homeJson: '',
    openRowId: null,
    highlightItemId: null,
    search: '',       // oxirgi qidiruv so'rovi
    searchTimer: null,
  };

  // ---------- Yordamchilar ----------

  const esc = (value) =>
    String(value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[c]);

  let toastTimer = null;
  function toast(message, isError = false) {
    toastEl.textContent = message;
    toastEl.className = `toast show${isError ? ' error' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, 2800);
  }

  function fail(err) {
    toast(err && err.message ? err.message : String(err), true);
  }

  function setOnline(ok) {
    statusEl.textContent = ok ? '● Onlayn' : '● Aloqa uzildi';
    statusEl.className = `status ${ok ? 'ok' : 'bad'}`;
  }

  async function api(method, url, body) {
    const options = { method, headers: {} };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, options);
    } catch {
      throw new Error("Server bilan aloqa yo'q");
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      // Sessiya tugagan: qayta kirish sahifasiga o'tamiz.
      location.href = '/login.html';
      throw new Error("Sessiya tugadi. Qayta kiring");
    }
    if (!res.ok) throw new Error(data.error || `Xatolik (${res.status})`);
    return data;
  }

  async function setupSession() {
    try {
      const res = await fetch('/api/session');
      const info = await res.json();
      document.getElementById('logout').hidden = !info.passwordRequired;
    } catch {
      // Aloqa yo'q bo'lsa, tugma yashirin qoladi.
    }
  }

  document.getElementById('logout').addEventListener('click', async () => {
    try {
      await fetch('/api/logout', { method: 'POST' });
    } finally {
      location.href = '/login.html';
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  function findRow(id) {
    return (state.data && state.data.rows.find((row) => row.id === id)) || null;
  }

  // ---------- Marshrutlash (#/ va #/warehouse/:id) ----------

  function parseRoute() {
    const match = location.hash.match(/^#\/warehouse\/(\d+)$/);
    return match ? { name: 'warehouse', id: Number(match[1]) } : { name: 'home' };
  }

  function route() {
    if (dialog.open) dialog.close();
    const current = parseRoute();
    if (current.name === 'warehouse') {
      if (state.warehouseId !== current.id) {
        state.warehouseId = current.id;
        state.data = null;
        state.json = '';
        state.search = '';
        buildWarehouse();
      }
    } else {
      state.warehouseId = null;
      state.data = null;
      state.json = '';
      buildHome();
    }
    refresh();
  }

  // ---------- Bosh sahifa ----------

  function buildHome() {
    state.homeJson = '';
    document.title = 'Manga ombori';
    app.innerHTML = `
      <section class="hero">
        <h1>Skladlar</h1>
        <p class="muted">Skladni tanlang. Har bir skladda qatorlar va ularning ichidagi tovarlar ko'rinadi.</p>
      </section>
      <section id="wh-list" class="wh-list"></section>`;
  }

  async function loadHome() {
    const list = await api('GET', '/api/warehouses');
    const box = document.getElementById('wh-list');
    if (!box) return; // sahifa allaqachon o'zgargan
    const json = JSON.stringify(list);
    if (json === state.homeJson) return;
    state.homeJson = json;
    box.innerHTML = list.map((w) => `
      <a class="wh-card" href="#/warehouse/${w.id}">
        <div class="wh-card-name">${esc(w.name)}</div>
        <div class="wh-card-stats">
          <span>${w.row_count} ta qator</span>
          <span>${w.item_count} tur tovar</span>
          <span>${w.total_quantity} dona</span>
        </div>
        ${w.empty_count ? `<div class="warn">${w.empty_count} ta tovar tugagan</div>` : ''}
        <div class="wh-card-go">Kirish →</div>
      </a>`).join('');
  }

  // ---------- Sklad sahifasi ----------

  function buildWarehouse() {
    app.innerHTML = `
      <section class="wh-head">
        <a href="#/" class="back">← Skladlar</a>
        <div class="wh-title">
          <h1 id="wh-name">Yuklanmoqda…</h1>
          <button class="btn ghost small" id="wh-rename" type="button">Nomini o'zgartirish</button>
        </div>
        <div id="wh-stats" class="stats"></div>
      </section>

      <section class="card">
        <h2>🔍 Tovar qidirish</h2>
        <form id="search-form" class="inline-form" autocomplete="off">
          <input id="search-input" type="search" placeholder="Tovar nomi, masalan: Naruto" maxlength="200">
          <button class="btn" type="submit">Qidirish</button>
        </form>
        <div id="search-results"></div>
      </section>

      <section class="card">
        <h2>➕ Yangi qator</h2>
        <form id="row-form" class="inline-form" autocomplete="off">
          <input id="row-name" type="text" placeholder="Qator nomi, masalan: A-1" maxlength="200">
          <button class="btn" type="submit">Qo'shish</button>
        </form>
      </section>

      <section id="rows-grid" class="rows-grid"></section>`;
  }

  async function loadWarehouse() {
    const id = state.warehouseId;
    const data = await api('GET', `/api/warehouses/${id}`);
    if (state.warehouseId !== id) return; // boshqa sahifaga o'tib ketilgan

    const json = JSON.stringify(data);
    if (json !== state.json) {
      state.json = json;
      state.data = data;
      renderWarehouse();
      if (state.openRowId !== null) renderRowDialog();
    }

    if (document.getElementById('search-input')?.value.trim()) {
      await runSearch();
    }
  }

  function renderWarehouse() {
    const nameEl = document.getElementById('wh-name');
    if (!nameEl) return;
    const { warehouse, rows } = state.data;
    document.title = `${warehouse.name} — Manga ombori`;
    nameEl.textContent = warehouse.name;

    const allItems = rows.flatMap((row) => row.items);
    const pieces = rows.reduce((sum, row) => sum + row.total, 0);
    const empty = allItems.filter((item) => item.quantity === 0).length;
    const stats = [
      ['Qatorlar', rows.length, ''],
      ['Tovar turlari', allItems.length, ''],
      ['Jami dona', pieces, ''],
      ['Tugagan', empty, empty ? 'warn' : ''],
    ];
    document.getElementById('wh-stats').innerHTML = stats
      .map(([label, value, cls]) => `
        <div class="stat ${cls}">
          <div class="stat-value">${value}</div>
          <div class="stat-label">${label}</div>
        </div>`).join('');

    document.getElementById('rows-grid').innerHTML = rows.length
      ? rows.map(rowCardHtml).join('')
      : '<p class="muted empty-note">Hali qator yo\'q. Yuqoridan yangi qator qo\'shing.</p>';
  }

  function rowCardHtml(row) {
    const empty = row.items.filter((item) => item.quantity === 0).length;
    const preview = row.items.slice(0, 3).map((item) => esc(item.name)).join(', ');
    const more = row.items.length > 3 ? ` va yana ${row.items.length - 3} ta` : '';
    return `
      <button type="button" class="row-card${row.items.length ? '' : ' is-empty'}" data-open-row="${row.id}">
        <div class="row-title">${esc(row.name)}</div>
        <div class="row-total">${row.total} <span>dona</span></div>
        <div class="row-meta">${row.items.length} tur${empty ? ` · <span class="warn">${empty} tugagan</span>` : ''}</div>
        <div class="row-preview">${row.items.length ? preview + esc(more) : "Bo'sh"}</div>
      </button>`;
  }

  // ---------- Qidiruv ----------

  async function runSearch() {
    const input = document.getElementById('search-input');
    const q = input ? input.value.trim() : '';
    state.search = q;
    const box = document.getElementById('search-results');
    if (!box) return;
    if (!q) {
      box.innerHTML = '';
      return;
    }
    const id = state.warehouseId;
    const result = await api('GET', `/api/warehouses/${id}/search?q=${encodeURIComponent(q)}`);
    // Javob kelguncha so'rov o'zgarib ketgan bo'lsa, eskirgan natijani chizmaymiz.
    if (state.search !== q || state.warehouseId !== id) return;
    renderSearch(q, result.products);
  }

  function renderSearch(q, products) {
    const box = document.getElementById('search-results');
    if (!box) return;
    if (!products.length) {
      box.innerHTML = `<p class="muted">«${esc(q)}» bo'yicha tovar topilmadi.</p>`;
      return;
    }
    box.innerHTML = `<p class="muted">${products.length} ta tovar topildi</p>` + products.map((p) => `
      <div class="result">
        <div class="result-head">
          <span class="result-name">${esc(p.name)}</span>
          <span class="result-total">Jami qoldiq: <b>${p.total}</b> ta</span>
        </div>
        <ul class="loc-list">
          ${p.locations.map((loc) => `
            <li>
              <button type="button" class="loc" data-open-row="${loc.row_id}" data-item-id="${loc.item_id}">📦 ${esc(loc.row_name)}</button>
              <span>${loc.quantity} ta</span>
              ${loc.quantity === 0 ? '<span class="warn">tugagan</span>' : ''}
            </li>`).join('')}
        </ul>
      </div>`).join('');
  }

  // ---------- Qator oynasi ----------

  function openRow(rowId, itemId = null) {
    if (!findRow(rowId)) return toast('Qator topilmadi', true);
    state.openRowId = rowId;
    state.highlightItemId = itemId;
    if (!dialog.open) {
      document.getElementById('item-form').reset();
      dialog.showModal();
    }
    renderRowDialog();
    if (itemId) {
      document.querySelector(`#dlg-items [data-item-id="${itemId}"]`)
        ?.scrollIntoView({ block: 'center' });
    }
  }

  function renderRowDialog() {
    const row = findRow(state.openRowId);
    if (!row) {
      // Qator boshqa foydalanuvchi tomonidan o'chirilgan bo'lishi mumkin.
      state.openRowId = null;
      if (dialog.open) dialog.close();
      toast("Bu qator o'chirilgan", true);
      return;
    }
    document.getElementById('dlg-title').textContent = row.name;
    document.getElementById('dlg-sub').textContent =
      `${state.data.warehouse.name} · ${row.items.length} tur · ${row.total} dona`;

    const box = document.getElementById('dlg-items');
    // Yangilanish paytida foydalanuvchi kiritgan miqdorlarni saqlab qolamiz.
    const amounts = new Map();
    box.querySelectorAll('.item').forEach((el) => {
      amounts.set(el.dataset.itemId, el.querySelector('.amt').value);
    });
    box.innerHTML = row.items.length
      ? row.items.map(itemHtml).join('')
      : "<p class=\"muted\">Bu qatorda hali tovar yo'q. Yuqoridagi forma orqali qo'shing.</p>";
    box.querySelectorAll('.item').forEach((el) => {
      const value = amounts.get(el.dataset.itemId);
      if (value) el.querySelector('.amt').value = value;
    });
  }

  function itemHtml(item) {
    const zero = item.quantity === 0;
    return `
      <div class="item${item.id === state.highlightItemId ? ' hl' : ''}" data-item-id="${item.id}">
        <div class="item-info">
          <div class="item-name">${esc(item.name)}</div>
          <div class="item-qty${zero ? ' zero' : ''}">${item.quantity} ta${zero ? ' · tugagan' : ''}</div>
        </div>
        <div class="item-ops">
          <input class="amt" type="number" min="1" step="1" value="1" aria-label="Miqdor">
          <button type="button" class="btn small" data-op="in">+ Kirim</button>
          <button type="button" class="btn small ghost" data-op="out">− Chiqim</button>
          <button type="button" class="btn small danger ghost" data-op="del">O'chirish</button>
        </div>
      </div>`;
  }

  async function itemOp(button) {
    const itemEl = button.closest('.item');
    const itemId = Number(itemEl.dataset.itemId);
    const op = button.dataset.op;

    if (op === 'del') {
      const name = itemEl.querySelector('.item-name').textContent;
      if (!confirm(`"${name}" tovarini o'chirasizmi?`)) return;
      await api('DELETE', `/api/items/${itemId}`);
      toast("Tovar o'chirildi");
    } else {
      const amount = Number(itemEl.querySelector('.amt').value);
      if (!Number.isInteger(amount) || amount < 1) {
        return toast("Miqdor 1 yoki undan katta butun son bo'lsin", true);
      }
      await api('POST', `/api/items/${itemId}/adjust`, { delta: op === 'in' ? amount : -amount });
      toast(op === 'in' ? `+${amount} ta kirim qilindi` : `${amount} ta chiqim qilindi`);
    }
    await loadWarehouse();
  }

  async function renameRow() {
    const row = findRow(state.openRowId);
    if (!row) return;
    const name = prompt('Qatorning yangi nomi:', row.name);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) return toast("Nom bo'sh bo'lmasin", true);
    await api('PATCH', `/api/rows/${row.id}`, { name: trimmed });
    toast('Qator nomi saqlandi');
    await loadWarehouse();
  }

  async function deleteRow() {
    const row = findRow(state.openRowId);
    if (!row) return;
    const message = row.items.length
      ? `"${row.name}" qatori va undagi ${row.items.length} tur tovar o'chirilsinmi?`
      : `"${row.name}" qatori o'chirilsinmi?`;
    if (!confirm(message)) return;
    await api('DELETE', `/api/rows/${row.id}`);
    state.openRowId = null;
    dialog.close();
    toast("Qator o'chirildi");
    await loadWarehouse();
  }

  async function renameWarehouse() {
    const current = state.data ? state.data.warehouse.name : '';
    const name = prompt('Skladning yangi nomi:', current);
    if (name === null) return;
    const trimmed = name.trim();
    if (!trimmed) return toast("Nom bo'sh bo'lmasin", true);
    await api('PATCH', `/api/warehouses/${state.warehouseId}`, { name: trimmed });
    toast('Sklad nomi saqlandi');
    await loadWarehouse();
  }

  async function addRow() {
    const input = document.getElementById('row-name');
    const name = input.value.trim();
    if (!name) return toast('Qator nomini kiriting', true);
    await api('POST', `/api/warehouses/${state.warehouseId}/rows`, { name });
    input.value = '';
    toast(`"${name}" qatori qo'shildi`);
    await loadWarehouse();
  }

  // ---------- Hodisalar ----------

  // Sahifa ichidagi elementlar almashtirilgani uchun delegatsiya ishlatamiz.
  app.addEventListener('click', (e) => {
    const openBtn = e.target.closest('[data-open-row]');
    if (openBtn) {
      openRow(Number(openBtn.dataset.openRow), Number(openBtn.dataset.itemId) || null);
      return;
    }
    if (e.target.closest('#wh-rename')) renameWarehouse().catch(fail);
  });

  app.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'search-form') runSearch().catch(fail);
    else if (e.target.id === 'row-form') addRow().catch(fail);
  });

  let searchDebounce = null;
  app.addEventListener('input', (e) => {
    if (e.target.id !== 'search-input') return;
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => runSearch().catch(fail), 250);
  });

  dialog.addEventListener('click', async (e) => {
    if (e.target === dialog) return dialog.close(); // orqa fonni bosilganda
    const btn = e.target.closest('button');
    if (!btn) return;
    try {
      if (btn.dataset.dlg === 'close') dialog.close();
      else if (btn.dataset.dlg === 'rename') await renameRow();
      else if (btn.dataset.dlg === 'delete') await deleteRow();
      else if (btn.dataset.op) await itemOp(btn);
    } catch (err) {
      fail(err);
    }
  });

  dialog.addEventListener('submit', async (e) => {
    if (e.target.id !== 'item-form') return;
    e.preventDefault();
    const form = e.target;
    const data = new FormData(form);
    const name = String(data.get('itemName') || '').trim();
    const quantity = Number(data.get('itemQty') || 0);
    try {
      if (!name) return toast('Tovar nomini kiriting', true);
      if (!Number.isInteger(quantity) || quantity < 0) {
        return toast("Miqdor 0 yoki undan katta butun son bo'lsin", true);
      }
      await api('POST', `/api/rows/${state.openRowId}/items`, { name, quantity });
      form.reset();
      toast(`"${name}" qo'shildi`);
      form.elements.itemName.focus();
      await loadWarehouse();
    } catch (err) {
      fail(err);
    }
  });

  dialog.addEventListener('close', () => {
    state.openRowId = null;
    state.highlightItemId = null;
  });

  // ---------- Ma'lumotni yangilash (boshqa foydalanuvchilar o'zgarishlari ham ko'rinsin) ----------

  async function refresh() {
    try {
      if (state.warehouseId === null) await loadHome();
      else await loadWarehouse();
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }

  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  setInterval(() => {
    if (!document.hidden) refresh();
  }, POLL_MS);

  setupSession();
  route();
})();
