// Ansel Buy System — ekran uchun umumiy qismlar: HTML yasash, maydonlar, jadval, grafik, oyna (dialog), xabar.

const UI = ((Core, Fmt, Xlsx, Phone) => {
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
    share: '<path d="M12 15.5v-12m0 0 3.8 3.8M12 3.5 8.2 7.3M8.5 10.5h-3v10h13v-10h-3"/>',
    send: '<path d="M20.5 3.5 10.2 13.8M20.5 3.5l-6.3 17-4-6.7-6.7-4z"/>',
    save: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14"/>',
    back: '<path d="M8.5 6 4 10.5 8.5 15"/><path d="M4 10.5h10.5a5 5 0 0 1 0 10H9"/>',
    edit: '<path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5z"/>',
    swap: '<path d="M4.5 8.5h14m0 0-3.2-3.2m3.2 3.2-3.2 3.2M19.5 16h-14m0 0 3.2-3.2M5.5 16l3.2 3.2"/>',
    lock: '<path d="M6 11h12v9H6z"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
    alert: '<path d="M12 4.3 3 19.5h18z"/><path d="M12 10.3v4M12 16.8v.2"/>',
    left: '<path d="m14.2 6-6 6 6 6"/>',
    trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7"/>',
    list: '<path d="M8.5 7H20M8.5 12H20M8.5 17H20M4.2 7h.2M4.2 12h.2M4.2 17h.2"/>',
    receipt: '<path d="M6 3.5h12v17l-2.4-1.6-2.4 1.6-2.4-1.6-2.4 1.6L6 20.5z"/><path d="M9.2 8.5h5.6M9.2 12.3h5.6"/>',
    truck: '<path d="M3 6h10.5v10.5H3zM13.5 9.8h3.9l3.1 3.4v3.3h-7"/><circle cx="7.2" cy="17.6" r="1.9"/><circle cx="16.8" cy="17.6" r="1.9"/>',
    tag: '<path d="M4 4.5h7.6l8.2 8.2a1.2 1.2 0 0 1 0 1.7l-5.3 5.3a1.2 1.2 0 0 1-1.7 0L4 11.5z"/><circle cx="8.2" cy="8.6" r="1.2"/>',
    clip: '<path d="M8.5 5H5.8a.8.8 0 0 0-.8.8v14a.8.8 0 0 0 .8.8h12.4a.8.8 0 0 0 .8-.8v-14a.8.8 0 0 0-.8-.8h-2.7"/><path d="M8.5 3.4h7v3.4h-7zM8.6 13.2l2.3 2.3 4.4-4.6"/>',
    user: '<circle cx="12" cy="8" r="3.7"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/>',
    download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19.5h14"/>',
    upload: '<path d="M12 15.5v-11m0 0 4 4m-4-4-4 4M5 19.5h14"/>',
    image: '<path d="M4 5h16v14H4z"/><circle cx="8.8" cy="9.6" r="1.5"/><path d="m4.4 17.2 4.8-4.4 3.2 2.8 3.4-3.8 4 4.2"/>',
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.8H5z"/><path d="M10.2 20.6h3.6"/>',
    gift: '<path d="M4.5 11h15v9h-15zM3.5 7.5h17V11h-17zM12 7.5V20M12 7.5C9.5 7.5 7.6 6.6 8 4.9c.4-1.8 3.4-1.4 4 2.6.6-4 3.6-4.4 4-2.6.4 1.7-1.5 2.6-4 2.6z"/>',
    chevron: '<path d="m9.5 6 6 6-6 6"/>',
    up: '<path d="M12 19V6m0 0-5 5m5-5 5 5"/>',
    down: '<path d="M12 5v13m0 0 5-5m-5 5-5-5"/>',
    percent: '<path d="M18.5 5.5l-13 13"/><circle cx="7.6" cy="7.6" r="2.3"/><circle cx="16.4" cy="16.4" r="2.3"/>',
    barcode: '<path d="M4 6v12M7.2 6v12M9.6 6v12M13 6v12M15.4 6v12M20 6v12"/>',
    table: '<path d="M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14"/>',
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
  const check = (name, label, checked = false, attrs = '') => html`<label class="check"><input type="checkbox" name="${name}" ${checked ? raw('checked') : ''} ${raw(attrs)}><span>${label}</span></label>`;
  const textArea = (name, value = '', attrs = '') => html`<textarea name="${name}" id="f-${name}" rows="3" ${raw(attrs)}>${value}</textarea>`;
  const dataList = (id, values) => html`<datalist id="${id}">${values.map((value) => html`<option value="${value}">`)}</datalist>`;

  // Bosiladigan yorliqlar: [kalit, matni, nechta]. Bosilganda sahifa filtri (view[name]) almashadi.
  const chips = (name, items, value) => html`
    <div class="chips scroll" role="group">${items.map(([key, label, count]) => html`
      <button type="button" data-act="view-set" data-key="${name}" data-value="${key}" aria-pressed="${String(key === value)}">${label}${count === undefined ? '' : html` <i>${Fmt.money(count)}</i>`}</button>`)}
    </div>`;
  const tabs = (name, items, value, cls = '') => html`
    <div class="tabs ${cls}" role="group">${items.map(([key, label]) => html`
      <button type="button" data-act="view-set" data-key="${name}" data-value="${key}" aria-pressed="${String(key === value)}">${label}</button>`)}
    </div>`;
  const filter = (name, options, value, label) => html`<select data-bind="${name}" aria-label="${label}">${options.map(([key, text]) => html`<option value="${key}" ${key === value ? raw('selected') : ''}>${text}</option>`)}</select>`;
  const search = (id, name, value, placeholder) => html`<div class="search">${icon('search')}<input type="search" id="${id}" data-bind="${name}" value="${value}" placeholder="${placeholder}" autocomplete="off" aria-label="${placeholder}"></div>`;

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
    if (el.type === 'file') return undefined;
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
    if (err instanceof Core.UserError || err instanceof Xlsx.TableError) return err.message;
    console.error(err);
    if (err && err.name === 'QuotaExceededError') return `${Phone.here ? 'Telefon xotirasida' : 'Kompyuter diskida'} joy qolmadi, yozuv saqlanmadi. Joy bo'shatib, qayta urinib ko'ring`;
    return `Saqlanmadi: ${err && err.message ? err.message : err}. ${Phone.installed ? 'Dasturni yopib, qayta oching' : "Sahifani yangilab, qayta urinib ko'ring"}`;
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
    // Telefonda tahrirlash klaviaturasiz ochiladi: u ekranning yarmini yopadi, bexosdan bosilgan harf esa nomni o'chirib yuboradi
    const editing = target && Phone.here && target.value && !target.dataset.type;
    if (target && !editing) { target.focus(); if (target.select && target.value) target.select(); }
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

  // ---------- Skaner ----------
  // Skaner klaviaturadek yozadi, faqat odamdan ancha tez, oxirida Enter bosadi. Kursor miqdor yoki narx
  // katagida qolgan bo'lsa (isCell), kod o'sha songa qo'shilib ketmasligi kerak: katak eski holiga qaytadi.
  // Shunday kod o'qilgan bo'lsa, o'shani qaytaradi.
  function scanner(isCell) {
    const scan = { code: '', start: 0, last: 0, field: null, before: '' };
    return (event) => {
      const now = event.timeStamp;
      const together = now - scan.last < 100 && !event.repeat; // bosib turilgan tugma skaner emas
      if (event.key.length === 1) {
        if (!together || !scan.code) Object.assign(scan, { code: '', start: now, field: event.target, before: event.target.value });
        scan.code += event.key;
        scan.last = now;
      }
      if (event.key !== 'Enter') return '';
      const { code } = scan;
      scan.code = '';
      if (!together || code.length < 6 || (now - scan.start) / code.length > 50 || !isCell(scan.field)) return '';
      scan.field.value = scan.before;
      scan.field.dispatchEvent(new Event('input', { bubbles: true }));
      return code;
    };
  }
  // Kursor hech qaysi maydonda bo'lmaganda bosilgan harf yoki raqam: qidiruvga tushsin
  const isLooseKey = (event) => !/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) && event.key.length === 1 && event.key !== ' '
    && !event.ctrlKey && !event.metaKey && !event.altKey;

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
        .filter((c) => !text || Fmt.key(c.name).includes(text) || (digits.length >= 3 && [c.phone, c.phone2].some((phone) => Fmt.phoneDigits(phone).includes(digits))))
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
  const LONG_RANGES = [...RANGES.slice(0, 4), ['last', "O'tgan oy"], RANGES[4]];

  function rangeOf(view) {
    const today = Fmt.dayKey();
    if (view.range === 'yesterday') { const day = Fmt.addDays(today, -1); return [day, day]; }
    if (view.range === 'week') return [Fmt.addDays(today, -6), today];
    if (view.range === 'month') return [`${today.slice(0, 7)}-01`, today];
    if (view.range === 'last') { const end = Fmt.addDays(`${today.slice(0, 7)}-01`, -1); return [`${end.slice(0, 7)}-01`, end]; }
    if (view.range === 'custom') {
      const from = Fmt.isDay(view.from) ? view.from : today;
      const to = Fmt.isDay(view.to) ? view.to : from;
      return from <= to ? [from, to] : [to, from];
    }
    return [today, today];
  }

  const rangeBar = (view, ranges = RANGES) => {
    const [from, to] = rangeOf(view);
    return html`
      <div class="range">
        ${tabs('range', ranges, view.range)}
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

  const percent = (n) => `${Fmt.qty(Math.round(n * 10) / 10)}%`;

  // Oldingi davrga nisbatan o'zgarish
  function delta(now, before) {
    if (!before) return '';
    const n = Math.round(((now - before) / Math.abs(before)) * 100);
    const size = Math.abs(n) > 999 ? '999+' : Math.abs(n);
    return html`<em class="delta ${n > 0 ? 'ok' : n < 0 ? 'bad' : ''}">${n ? icon(n > 0 ? 'up' : 'down', 14) : ''}${size}%</em>`;
  }

  // Ko'rsatkich kartalari: { label, value, unit, note, tone, change, href }
  const stats = (list, cls = '') => html`
    <div class="tiles-row ${cls}">${list.filter(Boolean).map((s) => html`
      <${raw(s.href ? `a href="#${s.href}"` : 'div')} class="stat ${s.tone || ''}">
        <span>${s.label}</span><strong>${s.value}${s.unit ? html` <i>${s.unit}</i>` : ''}</strong>${s.note || s.change ? html`<small>${s.change || ''}${s.note || ''}</small>` : ''}
      </${raw(s.href ? 'a' : 'div')}>`)}
    </div>`;

  // Tovar rasmi (kichigi); rasmi yo'q bo'lsa — kulrang o'rin
  function thumb(state, product, cls = '') {
    const [photo] = Core.photosOf(state, product);
    return photo ? html`<img class="thumb ${cls}" src="${photo.thumb}" alt="" loading="lazy">` : html`<span class="thumb ${cls}">${icon(Core.isService(product) ? 'truck' : 'box', 20)}</span>`;
  }

  // ---------- Jadval ----------
  // Ustunlar bir marta ta'riflanadi, ekranda va Excel faylida bir xil chiqadi:
  // { label, get: (qator) => matn yoki son, as: 'money' | 'qty' | 'count' | 'percent' | 'day', unit: (qator) => o'lchov,
  //   view: (qator) => ekrandagi ko'rinishi, role: 'main' | 'sum' | 'wide-cell' | 'acts', opt: tor ekranda yashirin,
  //   file: false — Excel'ga tushmaydi, screen: false — faqat Excel'da }

  const NUMERIC = new Set(['money', 'qty', 'count', 'percent']);
  function shown(col, row) {
    if (col.view) return col.view(row);
    const value = col.get(row);
    if (value === null || value === undefined || value === '') return nil;
    if (col.as === 'money' || col.as === 'count') return Fmt.money(value);
    if (col.as === 'qty') return `${Fmt.qty(value)}${col.unit ? ` ${col.unit(row)}` : ''}`;
    if (col.as === 'percent') return percent(value);
    if (col.as === 'day') return Fmt.dateLong(value);
    return value;
  }

  // sort — sahifa filtri (view): ustun nomi bosilsa, o'sha ustun bo'yicha tartiblanadi.
  // group: { key: (qator) => kalit, head: (kalit) => sarlavha } — ketma-ket bir xil kalitli qatorlar tepasiga sarlavha qo'yiladi.
  function table(cols, rows, { sort, limit = Infinity, act, gone, group, cls = '' } = {}) {
    const visible = cols.map((col, i) => ({ col, i })).filter(({ col }) => col.screen !== false);
    let list = rows;
    const by = sort && cols[sort.sortBy];
    if (by) {
      const value = (row) => by.get(row) ?? (NUMERIC.has(by.as) ? -Infinity : '');
      list = [...rows].sort((a, b) => (NUMERIC.has(by.as) ? value(a) - value(b) : String(value(a)).localeCompare(String(value(b)))) * (sort.sortUp ? 1 : -1));
    }
    list = list.slice(0, limit);
    const classes = (col) => [NUMERIC.has(col.as) ? 'num' : '', col.role || '', col.opt ? 'opt' : '', col.cls || ''].filter(Boolean).join(' ');
    const heading = (row, i) => {
      const key = group.key(row);
      return i > 0 && group.key(list[i - 1]) === key ? '' : html`<tr class="group"><th colspan="${visible.length}"><div>${group.head(key)}</div></th></tr>`;
    };
    return html`
      <table class="table ${cls}">
        <thead><tr>${visible.map(({ col, i }) => html`<th class="${NUMERIC.has(col.as) ? 'num' : ''} ${col.opt ? 'opt' : ''} ${col.cls || ''}">${sort && col.get && col.label
          ? html`<button type="button" data-act="sort" data-id="${i}" aria-pressed="${String(sort.sortBy === i)}">${col.label}${sort.sortBy === i ? icon(sort.sortUp ? 'up' : 'down', 13) : ''}</button>` : col.label}</th>`)}</tr></thead>
        <tbody>${list.map((row, i) => html`${group ? heading(row, i) : ''}
          <tr class="${gone && gone(row) ? 'gone' : ''}" ${act ? html`data-act="${act}" data-id="${row.id}"` : ''}>${visible.map(({ col }) => html`<td class="${classes(col)}" ${col.role || !col.label ? '' : html`data-l="${col.label}"`}>${shown(col, row)}</td>`)}</tr>`)}
        </tbody>
      </table>`;
  }

  // Excel uchun: ko'rinish emas, qiymatning o'zi
  function sheet(cols, rows) {
    const list = cols.filter((col) => col.get && col.file !== false);
    const value = (col, row) => {
      const v = col.get(row);
      if (v === null || v === undefined) return '';
      if (col.as === 'percent') return Math.round(v * 100) / 100;
      return col.as === 'day' && v ? Fmt.dateShort(v) : v;
    };
    return { head: list.map((col) => (col.as === 'percent' && !col.label.endsWith('%') ? `${col.label}, %` : col.label)), rows: rows.map((row) => list.map((col) => value(col, row))) };
  }

  // Uzun ro'yxat bo'laklab ko'rsatiladi
  const more = (view, total, step = 200) => (total > view.limit ? html`<button type="button" class="btn more" data-act="view-set" data-key="limit" data-value="${view.limit + step}">Yana ${Fmt.money(Math.min(step, total - view.limit))} ta ko'rsatish</button>` : '');

  // ---------- Grafik ----------

  function niceTop(value) {
    const step = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
    return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => n * step).find((n) => n >= value);
  }

  // rows: { name, tick, value, note, before, day }. Ustunlar — shu davr, kulrang chiziq — oldingi davr (before
  // nomi berilsa). day bo'lsa, ustun bosilganda o'sha kunning hisoboti ochiladi.
  function chart(rows, { now = 'Shu davr', before = '' } = {}) {
    if (!rows.some((r) => r.before)) before = ''; // solishtirishga hech narsa yo'q
    const top = niceTop(Math.max(1, ...rows.map((r) => Math.max(r.value, before ? r.before : 0))));
    const every = rows.length <= 16 ? 1 : rows.length <= 31 ? 5 : 10;
    const y = (value) => Math.max(0, (value / top) * 100);
    const none = rows.every((r) => !r.value && !(before && r.before));
    return html`
      <figure class="chart ${rows.length > 9 && rows.length <= 16 ? 'dense' : ''}">
        ${before ? html`<figcaption><span><i class="dot"></i>${now}</span><span><i class="dash"></i>${before}</span></figcaption>` : ''}
        <div class="plot">
          ${[1, 0.5, 0].map((n) => html`<span class="grid" style="bottom:${n * 100}%"><em>${n ? none ? '' : Fmt.short(top * n) : '0'}</em></span>`)}
          ${none ? html`<p class="mute none">Savdo yo'q</p>` : ''}
          <ol>${rows.map((r, i) => html`
            <li><button type="button" ${r.day ? raw('data-act="report-day"') : ''} data-id="${r.day || ''}" aria-label="${r.name}: ${Fmt.som(r.value)}">
              <i style="height:${r.value > 0 ? Math.max(1, y(r.value)) : 0}%"></i>
              <span class="tip" style="--at:${rows.length > 1 ? i / (rows.length - 1) : 0.5}"><b>${Fmt.som(r.value)}</b>${r.name}${r.note ? `, ${r.note}` : ''}${before ? html`<br>${before.split(',')[0]}: ${Fmt.som(r.before)}` : ''}</span></button></li>`)}
          </ol>
          ${before ? html`<svg viewBox="0 0 ${rows.length} 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${rows.map((r, i) => `${i + 0.5},${100 - y(r.before)}`).join(' ')}"/></svg>` : ''}
        </div>
        <div class="ticks" aria-hidden="true">${rows.map((r, i) => html`<span>${i % every === 0 ? r.tick : ''}</span>`)}</div>
      </figure>`;
  }

  // Stats.series natijasidan grafik qatorlari: soatlar, kunlar yoki oylar
  function points({ unit, rows }) {
    const name = { hour: (r) => `soat ${r.hour}:00–${r.hour + 1}:00`, day: (r) => Fmt.dateLong(r.day), month: (r) => `${Fmt.monthName(r.month)} ${r.month.slice(0, 4)}` }[unit];
    const tick = { hour: (r) => String(r.hour), day: (r) => String(Number(r.day.slice(8))), month: (r) => Fmt.monthShort(r.month) }[unit];
    return rows.map((r) => ({ name: name(r), tick: tick(r), value: r.now.net, note: `${r.now.count} ta sotuv`, before: r.before ? r.before.net : 0, day: r.day }));
  }

  // Eng ko'plar ro'yxati: { name, value, note, image, href }. Chiziq uzunligi — birinchisiga nisbatan.
  function rank(rows) {
    const top = Math.max(1, ...rows.map((r) => r.value));
    return html`
      <ol class="rank">${rows.map((r) => html`
        <li>${r.image || ''}
          <div><p>${r.href ? html`<a class="link" href="#${r.href}">${r.name}</a>` : html`<span>${r.name}</span>`}<b>${Fmt.money(r.value)}</b></p>
            <i style="width:${Math.max(0, (r.value / top) * 100)}%"></i>${r.note ? html`<small>${r.note}</small>` : ''}</div></li>`)}
      </ol>`;
  }

  // Bo'laklarga bo'lingan chiziq va uning ro'yxati: [rang, nomi, summa]. rest — ro'yxat oxiriga qo'shiladigan qatorlar.
  function split(parts, total, rest = '') {
    const share = (n) => (total ? Math.round((n / total) * 100) : 0);
    return html`
      <div class="split" aria-hidden="true">${parts.filter(([, , n]) => n > 0).map(([color, , n]) => html`<i class="${color}" style="flex-grow:${n}"></i>`)}</div>
      <dl class="sums">${parts.map(([color, label, n]) => html`
        <div class="${n ? '' : 'zero'}"><dt><i class="dot ${color}"></i>${label}</dt><dd>${Fmt.money(n)}${n ? html` <small>${share(n)}%</small>` : ''}</dd></div>`)}${rest}
      </dl>`;
  }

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

  // Telegram yoki SMS uchun tayyor matn: telefonda yuborish oynasi ochiladi, kompyuterda nusxa olinadi
  async function sendText(text) {
    if (Phone.sends) { await Phone.sendText(text).catch((err) => toast(errorText(err), true)); return; }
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

  const saveFile = (name, blob) => Phone.save(name.replace(/№/g, '').replace(/[\\/:*?"<>|]/g, ' '), blob);

  // saveFile dan keyin: kompyuterda qisqa xabar yetadi. Telefonda saqlangan faylni topish qiyin, shuning uchun
  // uni darrov yuborish yoki ochish taklif qilinadi.
  function fileSaved(file, message, { title = 'Fayl tayyor', text, open = true } = {}) {
    if (!file.send) { toast(message); return; }
    dialog({
      title, size: 'narrow',
      body: html`<p>${text || message}</p>${file.saved ? html`<p class="mute below">Fayl telefonning "Download" papkasida, "Ansel Buy System" ichida turadi.</p>` : ''}`,
      foot: html`
        ${file.open && open ? html`<button type="button" class="btn" data-act="file-open">Ochish</button>` : ''}
        <button type="submit" class="btn primary">${icon('send', 18)} ${file.saved ? 'Yuborish' : 'Saqlash yoki yuborish'}</button>`,
      actions: {
        'file-open': (el, self) => { if (!file.open()) self.error("Telefonda Excel faylni ochadigan ilova yo'q. Google Sheets yoki WPS Office o'rnating, yoki faylni Telegramga yuboring"); },
      },
      onSubmit: () => file.send(),
    });
  }

  // "+998 90 123 45 67 · Chilonzor": bor qismlari nuqta bilan ajratiladi
  const dots = (parts) => parts.filter(Boolean).map((part, i) => html`${i ? ' · ' : ''}${part}`);

  // Telefon raqami: telefonda bosilsa, qo'ng'iroq oynasi ochiladi
  const phone = (number) => (Phone.here && Fmt.phoneDigits(number).length >= 5 ? html`<a class="link" href="tel:${number.replace(/[^\d+*#]/g, '')}">${number}</a>` : number);

  // Telefonda olingan katta rasm kichraytiriladi: baza ham, zaxira fayli ham shishib ketmasin.
  async function shrinkImage(file) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Core.UserError("Bu fayl rasm emas yoki ochilmadi. JPG yoki PNG rasm tanlang"); }
    const draw = (max, quality) => {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality);
    };
    return { data: draw(720, 0.8), thumb: draw(120, 0.75) };
  }

  return {
    html, raw, icon, field, textInput, moneyInput, qtyInput, select, seg, methodOptions, check, textArea, dataList,
    chips, tabs, filter, search, formatMoney, readForm, refresh, dialog, dialogs, topDialog, ask, scanner, isLooseKey, toast, errorText, customerPicker,
    dueField, syncDue, dueActions, LONG_RANGES, rangeOf, rangeBar, rangeTitle, nil, empty, percent, delta, stats, thumb,
    table, sheet, more, chart, points, rank, split, dueBadge, byMethod, goodsText, sendText, saveFile, fileSaved, dots, phone, shrinkImage,
  };
})(Core, Fmt, Xlsx, Phone);
