// Sozlamalar: do'kon va chek, xodimlar, zaxira nusxa.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;
  const { money } = Fmt;

  // ---------- Do'kon va chek ----------

  // Chek namunasi: oxirgi sotuv, hali sotuv bo'lmasa — o'ylab topilgani
  function sampleSale() {
    const sales = [...App.state.sales.values()];
    if (sales.length) return sales.at(-1);
    const items = [{ name: 'Stul Milano', unit: 'dona', qty: 4, price: 420000, sum: 1680000 }, { name: 'Jurnal stoli', unit: 'dona', qty: 1, price: 780000, sum: 780000 }];
    return { id: '', no: 1, day: Fmt.dayKey(), ts: Date.now(), customerId: null, items, subtotal: 2460000, discount: 60000, total: 2400000, paid: { cash: 2400000, card: 0, transfer: 0 }, given: 2500000, change: 100000, debt: 0, dueDay: null };
  }
  function receipt() {
    const form = document.getElementById('settings');
    const shop = { ...Core.settingsOf(App.state), ...(form ? UI.readForm(form) : {}) };
    return html`<div class="receipt sample w${shop.receiptWidth}">${Print.receiptView(App.state, sampleSale(), shop)}</div>`;
  }

  App.pages.sozlamalar = {
    title: 'Sozlamalar',
    live: { receipt },
    onInput: () => App.refresh('receipt'),
    render() {
      const s = Core.settingsOf(App.state);
      return html`
        <div class="page-head"><h1>Do'kon va chek</h1></div>
        <div class="columns">
          <section class="card">
            <form novalidate id="settings">
              <h2>Do'kon</h2>
              ${field("Do'kon nomi", UI.textInput('shopName', s.shopName, 'maxlength="60"'))}
              ${field('Telefon', UI.textInput('phone', s.phone, 'maxlength="60" inputmode="tel" placeholder="+998"'))}
              ${field('Manzil', UI.textInput('address', s.address, 'maxlength="120"'))}
              ${field('Oylik savdo rejasi', UI.moneyInput('plan', s.plan || null, 'placeholder="0"'), "Bosh sahifada reja qancha bajarilgani ko'rinadi. Kerak bo'lmasa, bo'sh qoldiring")}
              <h3>Chek</h3>
              ${field("Chek qog'ozi eni", UI.select('receiptWidth', [['80', '80 mm'], ['58', '58 mm']], String(s.receiptWidth)))}
              ${field('Chek oxiridagi yozuv', UI.textInput('receiptNote', s.receiptNote, 'maxlength="120"'))}
              ${UI.check('receiptLogo', 'Logotip chiqsin', s.receiptLogo)}
              ${UI.check('receiptCode', "Chek kodi chiqsin: skaner bilan o'qilsa, shu sotuv ochiladi", s.receiptCode)}
              <p class="form-error" role="alert" hidden></p>
              <button type="submit" class="btn primary" data-act="settings-save">Saqlash</button>
            </form>
          </section>
          <section class="card"><h2>Chek namunasi</h2><div data-live="receipt"></div></section>
        </div>`;
    },
  };

  // ---------- Xodimlar ----------

  App.pages.xodimlar = {
    title: 'Xodimlar',
    render() {
      const { state } = App;
      const today = Fmt.dayKey();
      const rows = Stats.sellerRows(state, `${today.slice(0, 7)}-01`, today).filter((r) => r.seller && !r.seller.archived).sort((a, b) => a.seller.name.localeCompare(b.seller.name));
      const now = Core.sellerNow(state);
      const isNow = (r) => now && now.id === r.seller.id;
      return html`
        <div class="page-head"><div><h1>Xodimlar</h1><p class="mute">Kim ishlayotgan bo'lsa, savdo va boshqa yozuvlar uning nomiga yoziladi</p></div>
          <button type="button" class="btn primary" data-act="seller-edit">${icon('plus')} Yangi xodim</button></div>
        <section class="card">${rows.length ? UI.table([
          { label: 'Ismi', role: 'main', view: (r) => html`${r.seller.name}${isNow(r) ? html` <span class="badge ok">hozir ishlayapti</span>` : ''}` },
          { label: 'Telefon', get: (r) => r.seller.phone, cls: 'nowrap' },
          { label: 'Savdodan foiz', as: 'percent', get: (r) => r.seller.percent || null },
          { label: 'Shu oyda foizdan haqi', as: 'money', get: (r) => r.bonus || null },
          { label: 'Shu oydagi savdosi', as: 'money', role: 'sum', get: (r) => r.net },
          { label: '', role: 'acts', view: (r) => html`${isNow(r) ? '' : html`<button type="button" class="btn small" data-act="seller-now" data-id="${r.seller.id}">Ishni boshladi</button>`}<button type="button" class="btn small" data-act="seller-edit" data-id="${r.seller.id}">Tahrirlash</button>` },
        ], rows) : UI.empty("Bir nechta sotuvchi ishlasa, ularni qo'shing: kim qancha sotgani va savdodan foizi hisoblanadi. O'zingiz yakka ishlasangiz, shart emas.", html`<button type="button" class="btn primary" data-act="seller-edit">${icon('plus')} Xodim qo'shish</button>`)}</section>
        ${rows.length ? html`<p class="mute">Batafsil: <a class="link" href="#sotuvchi-hisoboti">Sotuvchilar hisoboti</a></p>` : ''}`;
    },
  };

  App.forms.seller = (id) => {
    const old = id ? App.state.sellers.get(id) : null;
    UI.dialog({
      title: old ? 'Xodim' : 'Yangi xodim', size: 'narrow',
      body: html`
        ${field('Ismi', UI.textInput('name', old ? old.name : '', 'maxlength="80"'))}
        ${field('Telefon', UI.textInput('phone', old ? old.phone : '', 'maxlength="40" inputmode="tel" placeholder="Ixtiyoriy"'))}
        ${field('Savdodan foizi, %', UI.qtyInput('percent', old && old.percent ? old.percent : null, 'placeholder="0"'), "Ish haqi savdodan foiz bilan hisoblansa, yozing")}`,
      foot: html`${old ? html`<button type="button" class="btn ghost-bad" data-act="seller-delete">${icon('trash', 18)} Ishdan ketdi</button>` : ''}
        <button type="submit" class="btn primary wide">Saqlash</button>`,
      actions: {
        'seller-delete': (el, self) => App.attempt(async () => {
          if (!await UI.ask({ title: 'Xodim ishdan ketdi', text: `${old.name} ro'yxatdan olinadi, uning savdolari hisobotlarda qoladi.`, ok: "Ro'yxatdan olish", danger: true })) return;
          await App.commit((s) => Core.archiveRecord(s, 'sellers', id));
          self.close();
          toast("Xodim ro'yxatdan olindi");
        }),
      },
      onSubmit: async (values) => {
        const first = Core.active(App.state, 'sellers').length === 0;
        const { record } = await App.commit((s) => Core.saveSeller(s, { ...values, id }));
        if (first) await App.commit((s) => Core.saveMeta(s, 'flags', { seller: record.id })); // yagona xodim o'zi tanlanadi
        toast(old ? 'Saqlandi' : `${record.name} qo'shildi`);
      },
      focus: '#f-name',
    });
  };

  const setSeller = (id) => App.attempt(async () => {
    await App.commit((s) => Core.saveMeta(s, 'flags', { seller: id }));
    toast(id ? `Endi ${App.state.sellers.get(id).name} ishlayapti` : 'Xodim tanlanmadi');
  });

  function pickSeller() {
    const now = Core.sellerNow(App.state);
    const self = UI.dialog({
      title: 'Kim ishlayapti?', size: 'narrow',
      body: html`<ul class="faces">${Core.active(App.state, 'sellers').map((s) => html`
        <li><button type="button" data-act="face" data-id="${s.id}" aria-pressed="${String(Boolean(now && now.id === s.id))}"><b class="face">${App.initials(s.name)}</b><span>${s.name}</span>${now && now.id === s.id ? icon('check') : ''}</button></li>`)}</ul>`,
      foot: html`${now ? html`<button type="button" class="btn" data-act="face" data-id="">Hech kim</button>` : ''}<a class="btn" href="#xodimlar">Xodimlar ro'yxati</a>`,
      actions: { face: (el) => { self.close(); setSeller(el.dataset.id || null); } },
    });
  }

  // ---------- Zaxira ----------

  const WHERE = Phone.here ? "Hamma ma'lumot shu telefonda, dasturning ichida turadi. Telefon yo'qolsa yoki dastur o'chirilsa,"
    : "Hamma ma'lumot shu kompyuterdagi brauzerda turadi. Kompyuter buzilsa yoki brauzer tozalansa,";

  App.pages.zaxira = {
    title: 'Zaxira nusxa',
    render() {
      const { lastBackup } = Core.flagsOf(App.state);
      return html`
        <div class="page-head"><h1>Zaxira nusxa</h1></div>
        <div class="columns">
          <section class="card">
            <h2>Zaxira olish va tiklash</h2>
            ${App.preview ? html`<p>Zaxira dasturni kompyuterdagi fayldan ochganingizda ishlaydi.</p>` : html`
              <p>${WHERE} uni faqat zaxira fayldan qaytarib bo'ladi. ${Phone.ios ? 'Kunni yopganingizda ham zaxira olish taklif qilinadi.' : "Kunni yopganingizda zaxira o'zi saqlanadi."}</p>
              <p class="mute">Oxirgi zaxira: ${lastBackup ? `${Fmt.dateNear(Fmt.dayKey(lastBackup))}, ${Fmt.time(lastBackup)}` : 'hali olinmagan'}</p>
              <div class="btn-row">
                <button type="button" class="btn primary" data-act="backup">${icon('save')} Zaxira olish</button>
                <label class="btn">Zaxiradan tiklash<input type="file" accept=".json,application/json" data-act-change="restore" class="hidden-file"></label>
              </div>`}
          </section>
          <section class="card">
            <h2>Boshidan boshlash</h2>
            <p>Hamma tovar, mijoz, sotuv va kassa yozuvlari o'chadi.</p>
            <button type="button" class="btn ghost-bad" data-act="wipe">${icon('trash', 18)} Hammasini o'chirish</button>
          </section>
        </div>
        ${App.versionLine()}`;
    },
  };

  Object.assign(App.actions, {
    'seller-edit': (el) => App.forms.seller(el.dataset.id),
    'seller-now': (el) => setSeller(el.dataset.id),
    'seller-pick': pickSeller,
    'settings-save': async ({ form }) => {
      const error = form.querySelector('.form-error');
      try {
        await App.commit((state) => Core.saveSettings(state, UI.readForm(form)));
        toast('Saqlandi');
      } catch (err) {
        error.textContent = UI.errorText(err);
        error.hidden = false;
      }
    },
    wipe: () => {
      const { state } = App;
      UI.dialog({
        title: "Hammasini o'chirish", size: 'narrow',
        body: html`
          <p>${money(state.products.size)} ta tovar, ${money(state.customers.size)} ta mijoz va ${money(state.sales.size)} ta sotuv o'chadi. Ularni faqat zaxira fayldan qaytarib bo'ladi.</p>
          ${field("Tasdiqlash uchun O'CHIRISH deb yozing", UI.textInput('word'))}`,
        foot: html`<button type="submit" class="btn bad wide">Hammasini o'chirish</button>`,
        onSubmit: async ({ word }) => {
          if (Fmt.key(word) !== 'ochirish') throw new Core.UserError("O'CHIRISH so'zini yozing");
          if (!App.preview && !Core.flagsOf(state).demo && state.products.size) await App.keepCopy('tozalashdan-oldin');
          await App.startEmpty();
          App.go('bosh');
          toast('Baza tozalandi');
        },
        focus: '#f-word',
      });
    },
  });
})();
