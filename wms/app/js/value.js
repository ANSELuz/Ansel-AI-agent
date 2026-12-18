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
