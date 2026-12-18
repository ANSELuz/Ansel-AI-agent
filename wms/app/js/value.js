// Money. The stock value is kept in so'm (cost price x quantity). The dollar value uses the USD rate that a manager
// types in (so'm for 1 USD); every rate change is kept in the database, and the newest one is used.
import { query, rpc } from './api.js';
import { el, field, openDialog, toast, fmtQty, fmtDate } from './ui.js';
import { t } from './i18n.js';

// The newest rate, or null when nobody has typed one yet.
export async function latestRate() {
  const rows = await query('exchange_rates', (q) => q.order('created_at', { ascending: false }).limit(1));
  return rows[0] || null;
}

// Dollars for an amount in so'm; null when there is no rate.
export const usdOf = (uzs, rate) => (rate && Number(rate.rate) > 0 ? Number(uzs) / Number(rate.rate) : null);

// "1 234 567 so'm"
export const fmtUzs = (n) => fmtQty(Math.round(Number(n) || 0)) + " so'm";

// "$ 1 234.56" — two decimals, a space between thousands.
export function fmtUsd(n) {
  const [int, dec] = (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).split('.');
  return '$ ' + int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + '.' + dec;
}

// The so'm amount, and under it the dollar amount when the rate is known.
export function moneyPair(uzs, rate) {
  const usd = usdOf(uzs, rate);
  return usd === null ? [fmtUzs(uzs)] : [fmtUzs(uzs), el('span', { class: 'sub' }, fmtUsd(usd))];
}

// Asks for the rate. The number may be typed with a comma or a point.
export function rateDialog(current, done) {
  const input = el('input', { class: 'input', name: 'rate', type: 'number', step: '0.01', min: '0.01', inputmode: 'decimal',
    required: true, value: current ? String(current.rate) : '', placeholder: '12850', 'data-test': 'rate-input' });
  const info = current
    ? el('p', { class: 'muted', 'data-test': 'rate-current' },
        t('Joriy kurs: {rate} so‘m · {who}, {when}', { rate: fmtQty(current.rate), who: current.created_by_name || '—', when: fmtDate(current.created_at) }))
    : el('p', { class: 'muted' }, t('Hali kurs kiritilmagan.'));
  openDialog({
    title: t('Dollar kursi'),
    body: el('div', {},
      field(t("1 USD necha so'm?"), input, t('Kursni o‘zingiz kiriting. Dollardagi qiymat shu kurs bo‘yicha hisoblanadi.')),
      info),
    onSubmit: async (fd) => {
      const rate = Number(String(fd.get('rate') || '').replace(',', '.'));
      await rpc('set_usd_rate', { p_rate: rate });
      toast(t('Kurs saqlandi'));
      await done();
    },
  });
}

// The value card on the warehouse home (managers and administrators only): the stock value in so'm, and in dollars when
// a rate is typed in. "All" or one warehouse. The figures come from the server (stock_value_by_warehouse).
const valueState = { wh: '' };
export async function valueCard(c) {
  const [rate, values] = await Promise.all([latestRate(), rpc('stock_value_by_warehouse')]);
  const list = values || [];
  const box = el('div', {});
  const draw = () => {
    const rows = list.filter((v) => !valueState.wh || v.warehouse_id === valueState.wh);
    const uzs = rows.reduce((s, v) => s + Number(v.value_uzs), 0);
    const places = rows.reduce((s, v) => s + Number(v.lines), 0);
    const usd = usdOf(uzs, rate);
    const one = list.find((v) => v.warehouse_id === valueState.wh);
    box.replaceChildren(
      el('div', { class: 'eyebrow' }, one ? one.warehouse_name : t('Ombor qiymati (hammasi)')),
      el('b', { class: 'big', 'data-test': 'value-uzs' }, fmtUzs(uzs)),
      el('div', { class: 'big-usd', 'data-test': 'value-usd' }, usd === null ? t('Dollarda: kurs kiritilmagan') : fmtUsd(usd)),
      el('p', { class: 'sub' }, t('{n} ta tovar joyi', { n: places })),
      el('div', { class: 'row-wrap' },
        rate
          ? el('span', { class: 'sub', 'data-test': 'rate-now' }, t('Kurs: 1 USD = {rate} so‘m', { rate: fmtQty(rate.rate) }))
          : el('span', { class: 'sub' }, t('Dollar kursi hali kiritilmagan')),
        el('button', { class: 'btn small', type: 'button', 'data-test': 'rate-btn',
          onclick: () => rateDialog(rate, c.reload) }, rate ? t('Kursni o‘zgartirish') : t('Kursni kiriting'))));
  };
  let chips = null;
  if (list.length) {
    const all = list.reduce((s, v) => s + Number(v.lines), 0);
    const options = [['', t('Hammasi'), all], ...list.map((v) => [v.warehouse_id, v.warehouse_name, Number(v.lines)])];
    chips = el('div', { class: 'chips', role: 'group', 'aria-label': t('Sklad') }, options.map(([id, label, n]) =>
      el('button', { class: 'chip', type: 'button', 'data-wh': id, 'aria-pressed': String(valueState.wh === id),
        onclick: (e) => {
          valueState.wh = id;
          for (const b of chips.querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
          draw();
        } }, `${label} (${n})`)));
  }
  draw();
  return el('div', { class: 'card hero', 'data-test': 'value-card' }, chips, box);
}
