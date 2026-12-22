// Ansel BUY SYSTEM — ekran uchun umumiy qismlar: HTML yasash, oyna (dialog), xabar, maydonlar.

const UI = ((Core, Fmt) => {
  'use strict';

  // ---------- HTML ----------
  // html`<b>${ism}</b>` — qo'yilgan qiymat har doim matn bo'lib chiqadi. Tovar yoki mijoz nomida
  // "<" kabi belgi bo'lsa ham sahifani buzolmaydi.

  class Html {
    constructor(text) { this.text = text; }
    toString() { return this.text; }
  }
  const raw = (text) => new Html(text);
  const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
  function put(value) {
    if (value === null || value === undefined || value === false) return '';
    if (value instanceof Html) return value.text;
    if (Array.isArray(value)) return value.map(put).join('');
    return esc(value);
  }
  const html = (strings, ...values) => new Html(strings.reduce((out, part, i) => out + put(values[i - 1]) + part));

  const ICONS = {
    home: '<path d="M4 11.2 12 4l8 7.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
    cart: '<path d="M3 4.5h2.3l2.2 10.7a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.8L19.8 8H6.1"/><circle cx="9.6" cy="19.4" r="1.3"/><circle cx="16.4" cy="19.4" r="1.3"/>',
    box: '<path d="m12 3.2 8 4.3v9l-8 4.3-8-4.3v-9z"/><path d="m4 7.5 8 4.3 8-4.3M12 11.8v9"/>',
    users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.6 19.6a6.4 6.4 0 0 1 12.8 0M15.8 4.9a3.4 3.4 0 0 1 0 6.2M17.8 13.9a6.4 6.4 0 0 1 3.6 5.7"/>',
    debt: '<path d="M6.2 3.5h10.6a1.7 1.7 0 0 1 1.7 1.7v13.6a1.7 1.7 0 0 1-1.7 1.7H6.2a.7.7 0 0 1-.7-.7V4.2a.7.7 0 0 1 .7-.7z"/><path d="M9 3.5v17M12.3 8.3h3.2M12.3 12h3.2"/>',
    wallet: '<path d="M17.5 7V5a1 1 0 0 0-1-1h-11a2 2 0 0 0 0 4h13.8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H5.5a2 2 0 0 1-2-2V6"/><circle cx="16.2" cy="13.8" r="1.1"/>',
    chart: '<path d="M4 20h16M7.2 16.5v-4M12 16.5v-10M16.8 16.5V10"/>',
    gear: '<path d="M4 7.5h8.6M17 7.5h3M4 16.5h3M11.4 16.5H20"/><circle cx="14.8" cy="7.5" r="2.1"/><circle cx="9.2" cy="16.5" r="2.1"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="6.3"/><path d="m19.8 19.8-4.2-4.2"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    minus: '<path d="M5.5 12h13"/>',
    x: '<path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/>',
    check: '<path d="m5 12.6 4.6 4.6L19.2 7.6"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2"/><path d="M7 14h10v6H7z"/>',
    copy: '<path d="M9 9h10v11H9z"/><path d="M15 9V4H5v11h4"/>',
    save: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14"/>',
    back: '<path d="M8.5 6 4 10.5 8.5 15"/><path d="M4 10.5h10.5a5 5 0 0 1 0 10H9"/>',
    edit: '<path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5z"/>',
    swap: '<path d="M4.5 8.5h14m0 0-3.2-3.2m3.2 3.2-3.2 3.2M19.5 16h-14m0 0 3.2-3.2M5.5 16l3.2 3.2"/>',
    lock: '<path d="M6 11h12v9H6z"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
    alert: '<path d="M12 4.3 3 19.5h18z"/><path d="M12 10.3v4M12 16.8v.2"/>',
    left: '<path d="m14.2 6-6 6 6 6"/>',
    trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7"/>',
    list: '<path d="M8.5 7H20M8.5 12H20M8.5 17H20M4.2 7h.2M4.2 12h.2M4.2 17h.2"/>',
  };
  const icon = (name, size = 20) => raw(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`);

  // ---------- Maydonlar ----------

  const field = (label, control, hint) => html`
    <label class="field"><span class="label">${label}</span>${control}${hint ? html`<small>${hint}</small>` : ''}</label>`;
  // attrs — faqat dasturning o'zi yozadigan atributlar (foydalanuvchi matni emas)
  const textInput = (name, value = '', attrs = '') => html`<input type="text" name="${name}" id="f-${name}" value="${value}" autocomplete="off" ${raw(attrs)}>`;
  const moneyInput = (name, value = null, attrs = '') => html`<input type="text" inputmode="numeric" data-type="money" name="${name}" id="f-${name}" value="${value === null ? '' : Fmt.money(value)}" autocomplete="off" ${raw(attrs)}>`;
  const qtyInput = (name, value = null, attrs = '') => html`<input type="text" inputmode="decimal" data-type="qty" name="${name}" id="f-${name}" value="${value === null ? '' : String(value).replace('.', ',')}" autocomplete="off" ${raw(attrs)}>`;
  const select = (name, options, value, attrs = '') => html`<select name="${name}" id="f-${name}" ${raw(attrs)}>${options.map(([key, label]) => html`<option value="${key}" ${key === value ? raw('selected') : ''}>${label}</option>`)}</select>`;
  const seg = (title, name, options, value) => html`
    <div class="field"><span class="label">${title}</span>
      <div class="seg" role="radiogroup" aria-label="${title}">${options.map(([key, label]) => html`
        <label><input type="radio" name="${name}" value="${key}" ${key === value ? raw('checked') : ''}><span>${label}</span></label>`)}
      </div></div>`;
  const methodOptions = Core.METHODS.map((m) => [m, Core.METHOD_LABELS[m]]);

  // "1250000" yozilishi bilan "1 250 000" bo'ladi, kursor joyida qoladi.
  function formatMoney(el) {
    const before = el.value.slice(0, el.selectionStart).replace(/\D/g, '').length;
    const digits = el.value.replace(/\D/g, '').slice(0, 13);
    el.value = digits ? Fmt.money(digits) : '';
    let pos = 0;
    for (let seen = 0; pos < el.value.length && seen < before; pos++) if (/\d/.test(el.value[pos])) seen += 1;
    el.setSelectionRange(pos, pos);
  }

  function readField(el) {
    if (el.dataset.type === 'money') return Fmt.parseMoney(el.value);
    if (el.dataset.type === 'qty') return Fmt.parseQty(el.value);
    if (el.type === 'checkbox') return el.checked;
    return el.value.trim();
  }
  function readForm(form) {
    const values = {};
    for (const el of form.elements) {
      if (!el.name || (el.type === 'radio' && !el.checked)) continue;
      values[el.name] = readField(el);
    }
    return values;
  }

  // data-live="nom" joylarini yangilaydi, qolganiga tegmaydi (yozilayotgan maydon yo'qolmaydi).
  function refresh(root, live) {
    for (const el of root.querySelectorAll('[data-live]')) {
      if (live[el.dataset.live]) el.innerHTML = live[el.dataset.live]();
    }
  }

  // ---------- Oyna ----------

  const dialogs = [];
  const topDialog = () => dialogs.at(-1) || null;

  const errorText = (err) => {
    if (err instanceof Core.UserError) return err.message;
    console.error(err);
    if (err && err.name === 'QuotaExceededError') return "Kompyuter diskida joy qolmadi, yozuv saqlanmadi. Joy bo'shatib, qayta urinib ko'ring";
    return `Saqlanmadi: ${err && err.message ? err.message : err}. Sahifani yangilab, qayta urinib ko'ring`;
  };

  // onSubmit xato bermasa oyna yopiladi; UserError bo'lsa matni oyna ichida ko'rinadi.
  function dialog({ title, body, foot, size = '', live = {}, actions = {}, onInput, onSubmit, onClose, focus }) {
    const el = document.createElement('dialog');
    el.className = `dlg ${size}`;
    el.innerHTML = html`
      <form novalidate>
        <header>
          <h2>${title}</h2>
          <button type="button" class="icon-btn" data-act="close-dialog" aria-label="Yopish">${icon('x')}</button>
        </header>
        <div class="dlg-body">${body}</div>
        <p class="form-error" role="alert" hidden></p>
        ${foot ? html`<footer>${foot}</footer>` : ''}
      </form>`;
    const form = el.querySelector('form');
    const errorEl = el.querySelector('.form-error');
    let busy = false;

    const self = {
      el, form, actions, submit,
      values: () => readForm(form),
      refresh: () => refresh(el, live),
      error(message) {
        errorEl.textContent = message || '';
        errorEl.hidden = !message;
        if (message) errorEl.scrollIntoView({ block: 'nearest' });
      },
      close() {
        const index = dialogs.indexOf(self);
        if (index < 0) return;
        dialogs.splice(index, 1);
        el.close();
        el.remove();
        placeToast();
        if (onClose) onClose();
      },
    };

    async function submit() {
      if (busy) return; // ikki marta bosilsa ham bitta yozuv
      busy = true;
      self.error('');
      try {
        if (!onSubmit || await onSubmit(self.values(), self) !== false) self.close();
      } catch (err) {
        self.error(errorText(err));
      } finally {
        busy = false;
      }
    }
    // Enter ham shu tugmani bosadi. "submit" hodisasiga tayanilmaydi: himoyalangan ko'rish oynasida
    // (sandbox) brauzer uni umuman yubormaydi.
    form.addEventListener('click', (event) => {
      if (!event.target.closest('button[type="submit"]')) return;
      event.preventDefault();
      submit();
    });
    form.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('input', (event) => {
      if (event.target.dataset.type === 'money') formatMoney(event.target);
      self.error('');
      if (onInput) onInput(event.target, self);
    });
    el.addEventListener('cancel', (event) => { event.preventDefault(); self.close(); });

    document.body.append(el);
    dialogs.push(self);
    self.refresh();
    el.showModal();
    placeToast();
    const target = focus && el.querySelector(focus);
    if (target) { target.focus(); if (target.select && target.value) target.select(); }
    return self;
  }

  // Ha/yo'q savoli
  function ask({ title, text, ok, danger = false }) {
    return new Promise((resolve) => {
      let answer = false;
      dialog({
        title, size: 'narrow', body: html`<p>${text}</p>`,
        foot: html`
          <button type="button" class="btn" data-act="close-dialog">Yo'q</button>
          <button type="submit" class="btn ${danger ? 'bad' : 'primary'}">${ok}</button>`,
        onSubmit: () => { answer = true; },
        onClose: () => resolve(answer),
      });
    });
  }

  // ---------- Xabar ----------

  const toastEl = document.getElementById('toast');
  let toastTimer = 0;
  // Ochiq oyna hamma narsani to'sadi, shuning uchun xabar eng ustdagi oynaning ichiga ko'chiriladi.
  function placeToast() {
    const top = topDialog();
    (top ? top.el : document.body).append(toastEl);
  }
  function toast(message, isError = false) {
    placeToast();
    toastEl.textContent = message;
    toastEl.className = `show${isError ? ' error' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.className = ''; }, isError ? 6000 : 3000);
  }

  // ---------- Mijoz tanlash ----------
  // Ism yoki telefon bo'yicha qidiradi; topilmasa shu yerning o'zida yangi mijoz qo'shiladi.

  function customerPicker(getState, { value = null, onChange, onCreate }) {
    let id = value;
    let query = '';
    const chosen = () => (id ? getState().customers.get(id) : null);
    const found = () => {
      const text = Fmt.key(query);
      const digits = Fmt.phoneDigits(query);
      return Core.activeCustomers(getState())
        .filter((c) => !text || Fmt.key(c.name).includes(text) || (digits.length >= 3 && Fmt.phoneDigits(c.phone).includes(digits)))
        .slice(0, 6);
    };
    const live = {
      customer() {
        const customer = chosen();
        if (!customer) {
          return html`<input type="search" id="customer-search" class="wide" placeholder="Ism yoki telefon" autocomplete="off" aria-label="Mijozni qidirish" value="${query}">`;
        }
        const debt = Core.debtOf(getState(), customer.id);
        return html`
          <div class="picked">
            <div><strong>${customer.name}</strong><span>${customer.phone || 'telefoni yozilmagan'}${debt ? html` · <em class="debt">qarzi ${Fmt.som(debt)}</em>` : ''}</span></div>
            <button type="button" class="btn small" data-act="customer-clear">Almashtirish</button>
          </div>`;
      },
      customers() {
        if (id) return '';
        const list = found();
        return html`
          <ul class="suggest">
            ${list.map((c) => html`<li><button type="button" data-act="customer-pick" data-id="${c.id}"><strong>${c.name}</strong><span>${c.phone}</span></button></li>`)}
            <li><button type="button" class="add" data-act="customer-new">${icon('plus', 18)} Yangi mijoz${query.trim() ? html`: <strong>${query.trim()}</strong>` : ''}</button></li>
          </ul>`;
      },
    };
    const change = (next, self) => { id = next; query = ''; self.error(''); self.refresh(); if (onChange) onChange(id, self); };
    return {
      get id() { return id; },
      view: html`<div class="picker"><div data-live="customer"></div><div data-live="customers"></div></div>`,
      live,
      actions: {
        'customer-pick': (el, self) => change(el.dataset.id, self),
        'customer-clear': (el, self) => { change(null, self); self.el.querySelector('#customer-search').focus(); },
        'customer-new': (el, self) => onCreate(query.trim(), (next) => change(next, self)),
      },
      onInput(el, self) {
        if (el.id !== 'customer-search') return false;
        query = el.value;
        const box = self.el.querySelector('[data-live="customers"]');
        box.innerHTML = live.customers();
        return true;
      },
    };
  }

  // ---------- Qarz muddati ----------

  const dueField = (label, value) => html`
    ${field(label, html`<input type="date" name="dueDay" id="f-dueDay" min="${Fmt.dayKey()}" value="${value || ''}">`)}
    <div class="chips">${[[7, '1 hafta'], [14, '2 hafta'], [30, '1 oy'], [0, 'Muddatsiz']].map(([n, text]) => html`<button type="button" data-act="due-in" data-id="${n}">${text}</button>`)}</div>
    <p class="mute due-text"></p>`;
  // Brauzer sanani "12/22/2026" ko'rinishida chiqarishi mumkin, shuning uchun tagida so'z bilan ham yoziladi.
  function syncDue(self) {
    const { dueDay } = self.values();
    self.el.querySelector('.due-text').textContent = Fmt.isDay(dueDay) ? Fmt.dateFull(dueDay) : 'Muddat belgilanmadi';
  }
  const dueActions = {
    'due-in': (el, self) => {
      const days = Number(el.dataset.id);
      self.form.elements.dueDay.value = days ? Fmt.addDays(Fmt.dayKey(), days) : '';
      self.error('');
      syncDue(self);
    },
  };

  // ---------- Davr tanlash ----------

  const RANGES = [['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', '7 kun'], ['month', 'Shu oy'], ['custom', 'Sana']];

  function rangeOf(view) {
    const today = Fmt.dayKey();
    if (view.range === 'yesterday') { const day = Fmt.addDays(today, -1); return [day, day]; }
    if (view.range === 'week') return [Fmt.addDays(today, -6), today];
    if (view.range === 'month') return [`${today.slice(0, 7)}-01`, today];
    if (view.range === 'custom') {
      const from = Fmt.isDay(view.from) ? view.from : today;
      const to = Fmt.isDay(view.to) ? view.to : from;
      return from <= to ? [from, to] : [to, from];
    }
    return [today, today];
  }

  const rangeBar = (view) => {
    const [from, to] = rangeOf(view);
    return html`
      <div class="range">
        <div class="tabs" role="group" aria-label="Davr">${RANGES.map(([key, label]) => html`
          <button type="button" data-act="view-set" data-key="range" data-value="${key}" aria-pressed="${String(view.range === key)}">${label}</button>`)}
        </div>
        ${view.range === 'custom' ? html`
          <div class="dates">
            <input type="date" data-act-change="range-date" data-key="from" value="${from}" aria-label="Qaysi kundan">
            <span>–</span>
            <input type="date" data-act-change="range-date" data-key="to" value="${to}" aria-label="Qaysi kungacha">
          </div>` : ''}
      </div>`;
  };
  const rangeTitle = (from, to) => (from === to ? Fmt.dateFull(from) : `${Fmt.dateShort(from)} – ${Fmt.dateShort(to)}`);

  // ---------- Kichik qismlar ----------

  const nil = html`<span class="nil">—</span>`; // telefonda bunday katak yashiriladi

  const empty = (text, action) => html`<div class="empty"><p>${text}</p>${action || ''}</div>`;

  // Qaytarish muddati: matn va rang
  function dueBadge(dueDay, today = Fmt.dayKey()) {
    if (!dueDay) return html`<span class="badge">muddatsiz</span>`;
    const left = Fmt.daysBetween(today, dueDay);
    if (left < 0) return html`<span class="badge bad">${-left} kun o'tdi</span>`;
    if (left === 0) return html`<span class="badge warn">bugun</span>`;
    return html`<span class="badge ${left <= 3 ? 'warn' : ''}">${left} kun qoldi</span>`;
  }

  // "Naqd 7 785 000 · Karta 24 360 000 · O'tkazma 18 250 000"
  const byMethod = (sums) => Core.METHODS.map((m) => `${Core.METHOD_LABELS[m]}${Fmt.NBSP}${Fmt.money(sums[m])}`).join(' · ');

  const goodsText = (items) => items.map((item) => `${item.name} × ${Fmt.qty(item.qty)}${item.unit === 'dona' ? '' : ` ${item.unit}`}`).join(', ');

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      (topDialog() ? topDialog().el : document.body).append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) { toast("Nusxa olib bo'lmadi", true); return; }
    }
    toast('Nusxa olindi, Telegramga joylashingiz mumkin');
  }

  function saveFile(name, text) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  return {
    html, raw, icon, field, textInput, moneyInput, qtyInput, select, seg, methodOptions,
    formatMoney, readForm, refresh, dialog, dialogs, topDialog, ask, toast, errorText, customerPicker,
    dueField, syncDue, dueActions, rangeOf, rangeBar, rangeTitle, nil, empty, dueBadge, byMethod, goodsText, copyText, saveFile,
  };
})(Core, Fmt);
