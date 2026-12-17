(() => {
  'use strict';

  const POLL_MS = 7000;

  const app = document.getElementById('app');
  const dialog = document.getElementById('row-dialog');
  const itemsBox = document.getElementById('dlg-items');
  const statusEl = document.getElementById('status');
  const toastEl = document.getElementById('toast');
  const navEl = document.getElementById('nav');
  const meNameEl = document.getElementById('me-name');
  const navUsersEl = document.getElementById('nav-users');

  const state = {
    me: null,
    warehouseId: null,
    data: null,          // { warehouse, rows } — ochiq sklad
    json: '',
    names: [],           // faol xodimlar (tarix filtri uchun)
    namesJson: '',
    historyOpen: true,
    historyUser: '',
    historyJson: '',
    homeJson: '',
    users: [],
    pwUserId: null,      // administrator tomonidan parol almashtirish formasi ochiq foydalanuvchi
    openRowId: null,
    highlightItemId: null,
    dialogDeferred: false,
    mounted: null,
  };

  // ---------- Yordamchilar ----------

  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);

  // Server vaqti UTC: "YYYY-MM-DD HH:MM:SS". Mahalliy vaqtga o'giramiz.
  function fmtTime(value) {
    if (!value) return '';
    const date = new Date(String(value).replace(' ', 'T') + (String(value).includes('T') ? '' : 'Z'));
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString('uz-UZ', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  }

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

  const guard = (fn) => { Promise.resolve().then(fn).catch(fail); };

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
      location.href = '/login.html';
      throw new Error('Sessiya tugadi. Qayta kiring');
    }
    if (!res.ok) throw new Error(data.error || `Xatolik (${res.status})`);
    return data;
  }

  const isAdmin = () => Boolean(state.me && state.me.role === 'admin');

  // ---------- Marshrutlash ----------

  function parseRoute() {
    const hash = location.hash;
    const wh = hash.match(/^#\/warehouse\/(\d+)$/);
    if (wh) return { name: 'warehouse', id: Number(wh[1]) };
    if (hash === '#/users') return { name: 'users' };
    if (hash === '#/account') return { name: 'account' };
    return { name: 'home' };
  }

  function render() {
    const route = parseRoute();
    const key = route.name === 'warehouse' ? `warehouse-${route.id}` : route.name;
    if (state.mounted !== key) {
      state.mounted = key;
      if (dialog.open) dialog.close();
      if (route.name === 'warehouse') {
        state.warehouseId = route.id;
        state.data = null;
        state.json = '';
        state.historyJson = '';
        buildWarehouse();
      } else {
        state.warehouseId = null;
        if (route.name === 'home') {
          state.homeJson = '';
          buildHome();
        } else if (route.name === 'users') {
          buildUsers();
          loadUsers().catch(fail);
        } else {
          buildAccount();
        }
      }
    }
    if (route.name === 'warehouse') renderWarehouse();
  }

  function refresh() {
    const route = parseRoute();
    // Foydalanuvchilar va hisob sahifalari faqat amal bilan yangilanadi: forma kiritilayotgan bo'lishi mumkin.
    if (route.name === 'users' || route.name === 'account') return;
    const task = route.name === 'warehouse' ? loadWarehouse() : loadHome();
    task.then(() => setOnline(true)).catch(() => setOnline(false));
  }

  // ---------- Bosh sahifa ----------

  function buildHome() {
    document.title = 'ANSEL Skladi';
    app.innerHTML = `
      <section class="hero">
        <h1>Skladlar</h1>
        <p class="muted">Skladni tanlang. Har bir skladda qatorlar, ularning ichidagi tovarlar va tarix ko'rinadi.</p>
      </section>
      <section id="wh-list" class="wh-list"></section>`;
  }

  async function loadHome() {
    const list = await api('GET', '/api/warehouses');
    const box = document.getElementById('wh-list');
    if (!box) return;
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
    // Yangi DOM uchun filtr ro'yxatini qayta to'ldirish kerak (keshni tozalaymiz).
    state.namesJson = '';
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

      <section id="rows-grid" class="rows-grid"></section>

      <section class="card" id="history-card">
        <div class="card-head">
          <h2>📜 Tarix — kim nima qildi</h2>
          <div class="card-tools">
            <select id="hist-user" aria-label="Xodim bo'yicha filtr">
              <option value="">Hammasi</option>
            </select>
            <button class="btn ghost small" id="hist-toggle" type="button">${state.historyOpen ? 'Yashirish' : 'Ko\'rsatish'}</button>
          </div>
        </div>
        <div id="history-body" ${state.historyOpen ? '' : 'hidden'}>
          <div id="history-list" class="history"><p class="muted">Yuklanmoqda…</p></div>
        </div>
      </section>`;
  }

  async function loadWarehouse() {
    const id = state.warehouseId;
    const [data, names] = await Promise.all([
      api('GET', `/api/warehouses/${id}`),
      api('GET', '/api/users/names'),
    ]);
    if (state.warehouseId !== id) return;

    const namesJson = JSON.stringify(names);
    if (namesJson !== state.namesJson) {
      state.namesJson = namesJson;
      state.names = names;
      renderUserFilter();
    }

    const json = JSON.stringify(data);
    if (json !== state.json) {
      state.json = json;
      state.data = data;
      renderWarehouse();
    }

    if (state.historyOpen) await loadHistory();
  }

  function renderWarehouse() {
    const nameEl = document.getElementById('wh-name');
    if (!nameEl || !state.data) return;
    const { warehouse, rows } = state.data;
    document.title = `${warehouse.name} — ANSEL Skladi`;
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
    document.getElementById('wh-stats').innerHTML = stats.map(([label, value, cls]) => `
      <div class="stat ${cls}">
        <div class="stat-value">${value}</div>
        <div class="stat-label">${label}</div>
      </div>`).join('');

    document.getElementById('rows-grid').innerHTML = rows.length
      ? rows.map(rowCardHtml).join('')
      : '<p class="muted empty-note">Hali qator yo\'q. Yuqoridan yangi qator qo\'shing.</p>';

    renderSearch();
    if (dialog.open && state.openRowId !== null) renderRowDialog();
  }

  function rowCardHtml(row) {
    const empty = row.items.filter((item) => item.quantity === 0).length;
    const preview = row.items.slice(0, 3).map((item) => esc(item.name)).join(', ');
    const more = row.items.length > 3 ? ` va yana ${row.items.length - 3} ta` : '';
    return `
      <button type="button" class="row-card${row.items.length ? '' : ' is-empty'}" data-open-row="${esc(row.id)}">
        <div class="row-title">${esc(row.name)}</div>
        <div class="row-total">${row.total} <span>dona</span></div>
        <div class="row-meta">${row.items.length} tur${empty ? ` · <span class="warn">${empty} tugagan</span>` : ''}</div>
        <div class="row-preview">${row.items.length ? preview + esc(more) : "Bo'sh"}</div>
      </button>`;
  }

  // Qidiruv: sklad ma'lumoti allaqachon ekranda, shuning uchun mijozda bajariladi.
  function renderSearch() {
    const input = document.getElementById('search-input');
    const box = document.getElementById('search-results');
    if (!input || !box || !state.data) return;
    const q = input.value.trim();
    if (!q) {
      box.innerHTML = '';
      return;
    }
    const needle = q.toLowerCase();
    const products = new Map();
    for (const row of state.data.rows) {
      for (const item of row.items) {
        const key = item.name.toLowerCase();
        if (!key.includes(needle)) continue;
        if (!products.has(key)) products.set(key, { name: item.name, total: 0, locations: [] });
        const product = products.get(key);
        product.total += item.quantity;
        product.locations.push({ item_id: item.id, row_id: row.id, row_name: row.name, quantity: item.quantity });
      }
    }
    const list = [...products.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 100);
    if (!list.length) {
      box.innerHTML = `<p class="muted">«${esc(q)}» bo'yicha tovar topilmadi.</p>`;
      return;
    }
    box.innerHTML = `<p class="muted">${list.length} ta tovar topildi</p>` + list.map((p) => `
      <div class="result">
        <div class="result-head">
          <span class="result-name">${esc(p.name)}</span>
          <span class="result-total">Jami qoldiq: <b>${p.total}</b> ta</span>
        </div>
        <ul class="loc-list">
          ${p.locations.map((loc) => `
            <li>
              <button type="button" class="loc" data-open-row="${esc(loc.row_id)}" data-item-id="${esc(loc.item_id)}">📦 ${esc(loc.row_name)}</button>
              <span>${loc.quantity} ta</span>
              ${loc.quantity === 0 ? '<span class="warn">tugagan</span>' : ''}
            </li>`).join('')}
        </ul>
      </div>`).join('');
  }

  function renderUserFilter() {
    const select = document.getElementById('hist-user');
    if (!select) return;
    const current = state.historyUser;
    select.innerHTML = '<option value="">Hammasi</option>' + state.names
      .map((u) => `<option value="${esc(u.id)}">${esc(u.display_name)}</option>`).join('');
    select.value = current;
  }

  // ---------- Tarix ----------

  async function loadHistory() {
    const id = state.warehouseId;
    const filter = state.historyUser ? `&user=${encodeURIComponent(state.historyUser)}` : '';
    const list = await api('GET', `/api/warehouses/${id}/history?limit=200${filter}`);
    if (state.warehouseId !== id) return;
    const json = JSON.stringify(list);
    if (json === state.historyJson) return;
    state.historyJson = json;
    const box = document.getElementById('history-list');
    if (!box) return;
    box.innerHTML = list.length
      ? list.map(historyItemHtml).join('')
      : '<p class="muted">Hali o\'zgarish yo\'q.</p>';
  }

  function historyItemHtml(entry) {
    const item = entry.item_name ? `«${esc(entry.item_name)}»` : '';
    const row = entry.row_name ? ` (${esc(entry.row_name)})` : '';
    const note = entry.note ? ` — ${esc(entry.note)}` : '';
    const sign = entry.delta > 0 ? `+${entry.delta}` : `${entry.delta}`;
    const after = entry.quantity_after !== null && entry.quantity_after !== undefined
      ? ` → qoldiq ${entry.quantity_after} ta` : '';
    let what;
    switch (entry.action) {
      case 'item_add':
        what = `qo'shdi: ${item}${row} <b class="plus">${sign} ta</b>${after}`;
        break;
      case 'item_in':
        what = `kirim qildi: ${item}${row} <b class="plus">${sign} ta</b>${after}`;
        break;
      case 'item_out':
        what = `chiqim qildi (oldi): ${item}${row} <b class="minus">${sign} ta</b>${after}`;
        break;
      case 'item_delete':
        what = `tovarni o'chirdi: ${item}${row} <b class="minus">${sign} ta</b>${note}`;
        break;
      case 'row_create':
        what = `yangi qator yaratdi: <b>${esc(entry.row_name || '')}</b>`;
        break;
      case 'row_rename':
        what = `qator nomini o'zgartirdi: ${esc(entry.note || '')}`;
        break;
      case 'row_delete':
        what = `qatorni o'chirdi: <b>${esc(entry.row_name || '')}</b>${note}`;
        break;
      case 'warehouse_rename':
        what = `sklad nomini o'zgartirdi: ${esc(entry.note || '')}`;
        break;
      default:
        what = esc(entry.action);
    }
    return `
      <div class="hist-item">
        <span class="hist-time">${esc(fmtTime(entry.created_at))}</span>
        <span class="hist-who">${esc(entry.user_name)}</span>
        <span class="hist-what">${what}</span>
      </div>`;
  }

  // ---------- Qator oynasi ----------

  function currentRow() {
    return state.data ? state.data.rows.find((row) => row.id === state.openRowId) || null : null;
  }

  function openRow(rowId, itemId) {
    if (!state.data || !state.data.rows.some((row) => row.id === rowId)) {
      return toast('Qator topilmadi', true);
    }
    state.openRowId = rowId;
    state.highlightItemId = itemId;
    if (!dialog.open) {
      document.getElementById('item-form').reset();
      dialog.showModal();
    }
    renderRowDialog();
    if (itemId) {
      document.querySelector(`#dlg-items [data-item-id="${CSS.escape(String(itemId))}"]`)
        ?.scrollIntoView({ block: 'center' });
    }
  }

  function renderRowDialog() {
    const row = currentRow();
    if (!row) {
      state.openRowId = null;
      if (dialog.open) dialog.close();
      toast("Bu qator o'chirilgan", true);
      return;
    }
    // Foydalanuvchi miqdor kiritayotgan bo'lsa, ro'yxatni qayta chizmaymiz.
    const active = document.activeElement;
    if (active && itemsBox.contains(active) && active.tagName === 'INPUT') {
      state.dialogDeferred = true;
      return;
    }
    state.dialogDeferred = false;

    const total = row.items.reduce((sum, item) => sum + item.quantity, 0);
    document.getElementById('dlg-title').textContent = row.name;
    document.getElementById('dlg-sub').textContent =
      `${state.data.warehouse.name} · ${row.items.length} tur · ${total} dona`;

    const amounts = new Map();
    itemsBox.querySelectorAll('.item').forEach((el) => {
      amounts.set(el.dataset.itemId, el.querySelector('.amt').value);
    });
    itemsBox.innerHTML = row.items.length
      ? row.items.map(itemHtml).join('')
      : "<p class=\"muted\">Bu qatorda hali tovar yo'q. Yuqoridagi forma orqali qo'shing.</p>";
    itemsBox.querySelectorAll('.item').forEach((el) => {
      const value = amounts.get(el.dataset.itemId);
      if (value !== undefined) el.querySelector('.amt').value = value;
    });
  }

  function itemHtml(item) {
    const zero = item.quantity === 0;
    const who = item.updated_by_name
      ? `<div class="item-meta">Oxirgi: ${esc(item.updated_by_name)} · ${esc(fmtTime(item.updated_at))}</div>`
      : '';
    return `
      <div class="item${item.id === state.highlightItemId ? ' hl' : ''}" data-item-id="${esc(item.id)}">
        <div class="item-info">
          <div class="item-name">${esc(item.name)}</div>
          <div class="item-qty${zero ? ' zero' : ''}">${item.quantity} ta${zero ? ' · tugagan' : ''}</div>
          ${who}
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
    const item = currentRow()?.items.find((i) => i.id === itemId);
    if (!item) return toast('Tovar topilmadi', true);

    if (button.dataset.op === 'del') {
      if (!confirm(`"${item.name}" tovari o'chirilsinmi?`)) return;
      await api('DELETE', `/api/items/${itemId}`);
      toast("Tovar o'chirildi");
    } else {
      const amount = Number(itemEl.querySelector('.amt').value);
      if (!Number.isInteger(amount) || amount < 1) {
        return toast("Miqdor 1 yoki undan katta butun son bo'lsin", true);
      }
      const delta = button.dataset.op === 'in' ? amount : -amount;
      await api('POST', `/api/items/${itemId}/adjust`, { delta });
      toast(delta > 0 ? `+${amount} ta kirim qilindi` : `${amount} ta chiqim qilindi`);
    }
    await loadWarehouse();
  }

  async function renameRow() {
    const row = currentRow();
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
    const row = currentRow();
    if (!row) return;
    const message = row.items.length
      ? `"${row.name}" qatori va undagi ${row.items.length} tur tovar o'chirilsinmi?`
      : `"${row.name}" qatori o'chirilsinmi?`;
    if (!confirm(message)) return;
    const rowId = row.id;
    state.openRowId = null;
    dialog.close();
    await api('DELETE', `/api/rows/${rowId}`);
    toast("Qator o'chirildi");
    await loadWarehouse();
  }

  async function renameWarehouse() {
    const current = state.data ? state.data.warehouse.name : '';
    const name = prompt('Yangi nom:', current);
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

  async function addItemFromForm() {
    const row = currentRow();
    if (!row) return;
    const nameInput = document.getElementById('item-name');
    const qtyInput = document.getElementById('item-qty');
    const name = nameInput.value.trim();
    const quantity = Number(qtyInput.value || 0);
    if (!name) return toast('Tovar nomini kiriting', true);
    if (!Number.isInteger(quantity) || quantity < 0) {
      return toast("Miqdor 0 yoki undan katta butun son bo'lsin", true);
    }
    await api('POST', `/api/rows/${row.id}/items`, { name, quantity });
    document.getElementById('item-form').reset();
    nameInput.focus();
    toast(`"${name}" qo'shildi`);
    await loadWarehouse();
  }

  // ---------- Foydalanuvchilar (administrator) ----------

  function buildUsers() {
    document.title = 'Foydalanuvchilar — ANSEL Skladi';
    app.innerHTML = `
      <section class="hero">
        <h1>Foydalanuvchilar</h1>
        <p class="muted">Har bir xodim o'z login va paroli bilan kiradi. Tarixda har bir amal shu xodim ismi bilan yoziladi.</p>
      </section>

      <section class="card">
        <h2>➕ Yangi xodim</h2>
        <form id="user-form" class="inline-form" autocomplete="off">
          <input name="username" type="text" placeholder="Login, masalan: ali" maxlength="32" required>
          <input name="display_name" type="text" placeholder="Ism, masalan: Ali Valiyev" maxlength="200">
          <input name="password" type="password" placeholder="Parol (kamida 6 belgi)" minlength="6" required autocomplete="new-password">
          <select name="role" class="role-select" aria-label="Rol">
            <option value="user">Oddiy xodim</option>
            <option value="admin">Administrator</option>
          </select>
          <button class="btn" type="submit">Qo'shish</button>
        </form>
      </section>

      <section class="card">
        <h2>Xodimlar ro'yxati</h2>
        <div id="users-list"></div>
      </section>`;
  }

  async function loadUsers() {
    state.users = await api('GET', '/api/users');
    renderUsers();
  }

  function renderUsers() {
    const box = document.getElementById('users-list');
    if (!box) return;
    box.innerHTML = state.users.map((u) => {
      const badges = [
        u.role === 'admin' ? '<span class="badge">admin</span>' : '',
        u.active ? '' : '<span class="badge off">o\'chirilgan</span>',
      ].join('');
      const pwForm = state.pwUserId === u.id ? `
        <form class="pw-form inline-form" data-user-id="${esc(u.id)}" autocomplete="off">
          <input type="password" name="password" placeholder="Yangi parol (kamida 6 belgi)" minlength="6" required autocomplete="new-password">
          <button class="btn small" type="submit">Saqlash</button>
          <button class="btn small ghost" type="button" data-act="pw-cancel">Bekor</button>
        </form>` : '';
      return `
        <div class="user-row${u.active ? '' : ' inactive'}" data-user-id="${esc(u.id)}">
          <div class="user-info">
            <div class="user-name">${esc(u.display_name)} ${badges}</div>
            <div class="muted">login: ${esc(u.username)}</div>
          </div>
          <div class="user-ops">
            <button type="button" class="btn small ghost" data-act="pw">Parolni almashtirish</button>
            <button type="button" class="btn small ghost" data-act="role">${u.role === 'admin' ? 'Oddiy xodim qilish' : 'Admin qilish'}</button>
            <button type="button" class="btn small ${u.active ? 'danger ghost' : ''}" data-act="active">${u.active ? "O'chirish (kirishni yopish)" : 'Faollashtirish'}</button>
          </div>
          ${pwForm}
        </div>`;
    }).join('') || '<p class="muted">Xodimlar yo\'q.</p>';
  }

  function userById(id) {
    return state.users.find((u) => u.id === id) || null;
  }

  // ---------- Hisob (parolni o'zgartirish) ----------

  function buildAccount() {
    document.title = 'Mening hisobim — ANSEL Skladi';
    app.innerHTML = `
      <section class="hero">
        <h1>Mening hisobim</h1>
        <p class="muted">${state.me ? `${esc(state.me.display_name)} · login: ${esc(state.me.username)}` : ''}</p>
      </section>
      <section class="card narrow">
        <h2>🔑 Parolni o'zgartirish</h2>
        <form id="pw-change" class="stack-form" autocomplete="off">
          <label>Joriy parol
            <input name="current" type="password" required autocomplete="current-password">
          </label>
          <label>Yangi parol (kamida 6 belgi)
            <input name="password" type="password" minlength="6" required autocomplete="new-password">
          </label>
          <label>Yangi parolni qayta kiriting
            <input name="repeat" type="password" minlength="6" required autocomplete="new-password">
          </label>
          <button class="btn" type="submit">Saqlash</button>
        </form>
      </section>`;
  }

  // ---------- Hodisalar ----------

  app.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-row]');
    if (open) {
      openRow(Number(open.dataset.openRow), Number(open.dataset.itemId) || null);
      return;
    }
    if (e.target.closest('#wh-rename')) return guard(renameWarehouse);
    if (e.target.closest('#hist-toggle')) {
      state.historyOpen = !state.historyOpen;
      const body = document.getElementById('history-body');
      body.hidden = !state.historyOpen;
      document.getElementById('hist-toggle').textContent = state.historyOpen ? 'Yashirish' : "Ko'rsatish";
      if (state.historyOpen) guard(loadHistory);
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act && act.closest('#users-list')) {
      const userEl = act.closest('.user-row');
      const id = Number(userEl.dataset.userId);
      const user = userById(id);
      if (!user) return;
      if (act.dataset.act === 'pw') {
        state.pwUserId = id;
        renderUsers();
        document.querySelector(`.pw-form[data-user-id="${id}"] input`)?.focus();
      } else if (act.dataset.act === 'pw-cancel') {
        state.pwUserId = null;
        renderUsers();
      } else if (act.dataset.act === 'role') {
        guard(async () => {
          await api('PATCH', `/api/users/${id}`, { role: user.role === 'admin' ? 'user' : 'admin' });
          toast('Rol yangilandi');
          await loadUsers();
        });
      } else if (act.dataset.act === 'active') {
        const next = !user.active;
        if (!next && !confirm(`"${user.display_name}" kirishi yopilsinmi? Uning tarixdagi yozuvlari saqlanadi.`)) return;
        guard(async () => {
          await api('PATCH', `/api/users/${id}`, { active: next });
          toast(next ? 'Xodim faollashtirildi' : "Xodim o'chirildi (kirishi yopildi)");
          await loadUsers();
        });
      }
    }
  });

  app.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'search-form') return renderSearch();
    if (form.id === 'row-form') return guard(addRow);
    if (form.id === 'user-form') return guard(() => createUser(form));
    if (form.id === 'pw-change') return guard(() => changeOwnPassword(form));
    if (form.classList.contains('pw-form')) return guard(() => setUserPassword(form));
  });

  app.addEventListener('input', (e) => {
    if (e.target.id === 'search-input') renderSearch();
  });

  app.addEventListener('change', (e) => {
    if (e.target.id !== 'hist-user') return;
    state.historyUser = e.target.value;
    state.historyJson = '';
    guard(loadHistory);
  });

  async function createUser(form) {
    const data = new FormData(form);
    const body = {
      username: String(data.get('username') || '').trim(),
      display_name: String(data.get('display_name') || '').trim(),
      password: String(data.get('password') || ''),
      role: String(data.get('role') || 'user'),
    };
    await api('POST', '/api/users', body);
    form.reset();
    toast(`"${body.display_name || body.username}" qo'shildi`);
    await loadUsers();
  }

  async function setUserPassword(form) {
    const id = Number(form.dataset.userId);
    const password = String(new FormData(form).get('password') || '');
    await api('PATCH', `/api/users/${id}`, { password });
    state.pwUserId = null;
    toast('Parol yangilandi. Xodim qayta kirishi kerak bo\'ladi');
    await loadUsers();
  }

  async function changeOwnPassword(form) {
    const data = new FormData(form);
    const password = String(data.get('password') || '');
    if (password !== String(data.get('repeat') || '')) {
      return toast('Yangi parollar bir xil emas', true);
    }
    await api('POST', '/api/me/password', { current: String(data.get('current') || ''), password });
    form.reset();
    toast('Parol o\'zgartirildi');
  }

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) return dialog.close();
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.dlg === 'close') return dialog.close();
    if (btn.dataset.dlg === 'rename') return guard(renameRow);
    if (btn.dataset.dlg === 'delete') return guard(deleteRow);
    if (btn.dataset.op) return guard(() => itemOp(btn));
  });

  dialog.addEventListener('submit', (e) => {
    if (e.target.id !== 'item-form') return;
    e.preventDefault();
    guard(addItemFromForm);
  });

  dialog.addEventListener('close', () => {
    state.openRowId = null;
    state.highlightItemId = null;
  });

  itemsBox.addEventListener('focusout', () => {
    if (!state.dialogDeferred) return;
    setTimeout(() => { if (dialog.open && state.openRowId !== null) renderRowDialog(); }, 0);
  });

  // ---------- Ishga tushirish ----------

  async function start() {
    const res = await fetch('/api/session');
    const info = await res.json().catch(() => ({}));
    if (!info.user) {
      location.href = '/login.html';
      return;
    }
    state.me = info.user;
    meNameEl.textContent = info.user.display_name;
    navUsersEl.hidden = !isAdmin();
    navEl.hidden = false;

    document.getElementById('logout').addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST' });
      } finally {
        location.href = '/login.html';
      }
    });

    window.addEventListener('hashchange', render);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);

    render();
    refresh();
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  start().catch(() => setOnline(false));
})();
