// Sozlamalar: do'kon ma'lumotlari, chek, zaxira nusxa.

(() => {
  'use strict';

  const { html, icon, toast, field } = UI;

  App.pages.sozlamalar = {
    title: 'Sozlamalar',
    render() {
      const { state } = App;
      const s = Core.settingsOf(state);
      const { lastBackup } = Core.flagsOf(state);
      return html`
        <div class="page-head"><h1>Sozlamalar</h1></div>
        <div class="columns">
          <section class="card">
            <h2>Do'kon va chek</h2>
            <form novalidate>
              ${field("Do'kon nomi", UI.textInput('shopName', s.shopName, 'maxlength="60"'))}
              ${field('Telefon', UI.textInput('phone', s.phone, 'maxlength="60" inputmode="tel" placeholder="+998"'))}
              ${field('Manzil', UI.textInput('address', s.address, 'maxlength="120"'))}
              ${field('Chek oxiridagi yozuv', UI.textInput('receiptNote', s.receiptNote, 'maxlength="120"'))}
              ${field('Chek qog\'ozi eni', UI.select('receiptWidth', [['80', '80 mm'], ['58', '58 mm']], String(s.receiptWidth)))}
              <p class="form-error" role="alert" hidden></p>
              <button type="submit" class="btn primary" data-act="settings-save">Saqlash</button>
            </form>
          </section>
          <div class="stack">
            <section class="card">
              <h2>Zaxira nusxa</h2>
              ${App.preview ? html`<p>Zaxira dasturni kompyuterdagi fayldan ochganingizda ishlaydi.</p>` : html`
                <p>Hamma ma'lumot shu kompyuterdagi brauzerda turadi. Kompyuter buzilsa yoki brauzer tozalansa, uni faqat zaxira fayldan qaytarib bo'ladi. Kunni yopganingizda zaxira o'zi saqlanadi.</p>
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
        </div>`;
    },
  };

  Object.assign(App.actions, {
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
          <p>${state.products.size} ta tovar, ${state.customers.size} ta mijoz va ${state.sales.size} ta sotuv o'chadi. Ularni faqat zaxira fayldan qaytarib bo'ladi.</p>
          ${field("Tasdiqlash uchun O'CHIRISH deb yozing", UI.textInput('word'))}`,
        foot: html`<button type="submit" class="btn bad wide">Hammasini o'chirish</button>`,
        onSubmit: async ({ word }) => {
          if (Fmt.key(word) !== 'ochirish') throw new Core.UserError("O'CHIRISH so'zini yozing");
          if (!App.preview && !Core.flagsOf(state).demo && state.products.size) await App.backup();
          await App.startEmpty();
          App.go('bosh');
          toast('Baza tozalandi');
        },
        focus: '#f-word',
      });
    },
  });
})();
