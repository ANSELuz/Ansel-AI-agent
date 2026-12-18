// Home: the value of the stock in so'm and in dollars (per warehouse or all together), the figures of the day, the
// goods that run low, and the latest documents. The value is for managers and administrators only.
import { query, queryAll, rpc } from './api.js';
import { el, table, fmtQty, fmtDate } from './ui.js';
import { t } from './i18n.js';
import { can } from './roles.js';
import { memo, title, stat, badge, docLabel, startOfToday } from './common.js';
import { latestRate, rateDialog, fmtUzs, fmtUsd, usdOf } from './value.js';

export async function homeView(c) {
  const st = memo.home ??= { wh: '' };
  const canValue = can(c.role, 'manager');
  const [products, stock, todayDocs, recent, tags, rate, values] = await Promise.all([
    queryAll('products', (q) => q.eq('active', true).order('id')),
    queryAll('v_stock', (q) => q.order('product_id').order('location_id')),
    queryAll('v_documents', (q) => q.gte('created_at', startOfToday()).order('id')),
    query('v_documents', (q) => q.order('created_at', { ascending: false }).limit(8)),
    query('qr_tags', (q) => q.eq('status', 'active').limit(1000)),
    latestRate(),
    canValue ? rpc('stock_value_by_warehouse') : Promise.resolve(null),
  ]);
  const totals = new Map();
  for (const r of stock) totals.set(r.product_id, (totals.get(r.product_id) || 0) + Number(r.qty));
  const low = products
    .filter((p) => Number(p.min_stock) > 0 && (totals.get(p.id) || 0) <= Number(p.min_stock))
    .map((p) => ({ ...p, total: totals.get(p.id) || 0 }));
  const activeLabels = tags.filter((x) => !x.deleted_at).length;

  // The value card. "All" or one warehouse; the so'm amount and, when a rate is typed in, the dollar amount.
  const valueBox = el('div', {});
  const drawValue = () => {
    if (!values) return;
    const rows = values.filter((v) => !st.wh || v.warehouse_id === st.wh);
    const uzs = rows.reduce((s, v) => s + Number(v.value_uzs), 0);
    const places = rows.reduce((s, v) => s + Number(v.lines), 0);
    const usd = usdOf(uzs, rate);
    const one = values.find((v) => v.warehouse_id === st.wh);
    valueBox.replaceChildren(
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
  if (values) {
    const all = values.reduce((s, v) => s + Number(v.lines), 0);
    const options = [['', t('Hammasi'), all], ...values.map((v) => [v.warehouse_id, v.warehouse_name, Number(v.lines)])];
    chips = el('div', { class: 'chips', role: 'group', 'aria-label': t('Sklad') }, options.map(([id, label, n]) =>
      el('button', { class: 'chip', type: 'button', 'data-wh': id, 'aria-pressed': String(st.wh === id),
        onclick: (e) => {
          st.wh = id;
          for (const b of chips.querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(b === e.currentTarget));
          drawValue();
        } }, `${label} (${n})`)));
  }
  drawValue();

  return el('section', { class: 'home' },
    title(t('Bosh sahifa')),
    canValue ? el('div', { class: 'card hero', 'data-test': 'value-card' }, chips, valueBox) : null,
    el('div', { class: 'stats' },
      stat(products.length, t('Faol tovarlar')),
      stat(todayDocs.length, t('Bugungi hujjatlar')),
      stat(low.length, t('Kam qolgan tovarlar'), low.length ? 'warn' : ''),
      stat(activeLabels, t('Faol QR yorliqlar'))),
    el('h2', {}, t('Minimal qoldiqdan kam tovarlar')),
    table([
      { label: t('Tovar'), render: (r) => [r.name, el('span', { class: 'sub' }, r.sku)] },
      { label: t('Jami qoldiq'), num: true, render: (r) => fmtQty(r.total) + ' ' + r.unit_code },
      { label: t('Minimal'), num: true, render: (r) => fmtQty(r.min_stock) },
      { label: t('Holat'), render: (r) => (r.total <= 0 ? badge(t('Tugagan'), 'bad') : badge(t('Kam'), 'warn')) },
    ], low, { empty: t('Hammasi yetarli') }),
    el('h2', { class: 'sec' }, t("So'nggi hujjatlar")),
    table([
      { label: t('Hujjat'), render: (r) => [r.doc_no, el('span', { class: 'sub' }, fmtDate(r.created_at))] },
      { label: t('Turi'), render: (r) => docLabel(r.doc_type) },
      { label: t('Hamkor / izoh'), render: (r) => r.partner_name || r.reference || '—' },
      { label: t('Kim'), render: (r) => r.created_by_name },
    ], recent, { empty: t("Hujjat yo'q") }));
}
