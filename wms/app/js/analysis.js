// AI yordamchi: a rule-based analysis of the stock. No external service is used: the figures come from the server's
// stock_analytics function and the recent movements from v_transactions; the rules below are the ones written in the
// ANSEL UZ "Sklad" artifact (lead time 7 days, safety 3 days, cover 30 days, 3x the usual size is unusual).
import { rpc, query } from './api.js';
import { el, fmtQty, fmtMoney, fmtDate, toast } from './ui.js';
import { t } from './i18n.js';
import { saveFile, csvText } from './files.js';

const DAY = 864e5;
const LEAD_DAYS = 7;
const SAFETY_DAYS = 3;
const COVER_DAYS = 30;
export const PERIODS = [7, 30, 90];

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayText = (ms) => { const d = new Date(ms); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
const num = (x) => String(Math.round(Number(x || 0) * 1000) / 1000);

export const RISK = {
  tugagan: () => [t('Tugagan'), 'bad'],
  xavfli: () => [t('Xavfli: 1 haftada tugaydi'), 'bad'],
  diqqat: () => [t('Diqqat: 3 haftada tugaydi'), 'warn'],
  harakatsiz: () => [t('Harakatsiz'), 'gray'],
};

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Loads the figures for every product in the last `days` days. Movements are the newest 5000 in that window.
export async function loadAnalysis(days) {
  const since = new Date(Date.now() - days * DAY).toISOString();
  const [stats, moves] = await Promise.all([
    rpc('stock_analytics', { p_days: days, p_target_days: COVER_DAYS, p_warehouse: null }),
    query('v_transactions', (q) => q.gte('created_at', since).in('doc_type', ['receipt', 'dispatch', 'adjustment'])
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(5000)),
  ]);

  const now = Date.now();
  const rows = (stats || []).map((s) => {
    const qty = Number(s.on_hand) || 0;
    const daily = Number(s.daily_rate) || 0;
    const daysLeft = s.days_left === null || s.days_left === undefined ? null : Number(s.days_left);
    let risk = null;
    if (qty <= 0) risk = 'tugagan';
    else if (daysLeft !== null && daysLeft <= 7) risk = 'xavfli';
    else if (daysLeft !== null && daysLeft <= 21) risk = 'diqqat';
    else if (daily === 0) risk = 'harakatsiz';
    return {
      id: s.product_id, name: s.name, sku: s.sku, unit: s.unit_code, qty,
      cost: Number(s.cost_price) || 0, value: Number(s.stock_value) || 0,
      outQty: Number(s.out_qty) || 0, outCount: Number(s.out_count) || 0,
      daily, daysLeft, risk,
      orderBy: daysLeft === null ? null : now + (daysLeft - LEAD_DAYS) * DAY,
      needOrder: daily > 0 && qty <= daily * (LEAD_DAYS + SAFETY_DAYS),
      orderQty: Number(s.suggest_qty) || 0,
    };
  });

  // Unusual movements: a manual adjustment is always shown; an outflow or inflow at least 3x the product's usual size
  // is shown when that product has at least four such movements in the window.
  const anomalies = [];
  const groups = new Map();
  for (const m of moves) {
    const qty = Math.abs(Number(m.qty) || 0);
    const sign = m.doc_type === 'dispatch' || Number(m.qty) < 0 ? '−' : '+';
    const base = { at: m.created_at, by: m.created_by_name, name: m.product_name, whName: m.warehouse_name, unit: m.unit_code, q: qty, sign };
    if (m.doc_type === 'adjustment') { anomalies.push({ ...base, kind: t("Qo'lda tuzatish"), note: '' }); continue; }
    const key = m.product_id + '|' + m.doc_type;
    if (!groups.has(key)) groups.set(key, { doc: m.doc_type, items: [] });
    groups.get(key).items.push({ ...base });
  }
  for (const g of groups.values()) {
    if (g.items.length < 4) continue;
    const mid = median(g.items.map((x) => x.q));
    if (!(mid > 0)) continue;
    for (const x of g.items) {
      if (x.q >= 3 * mid) {
        anomalies.push({ ...x, kind: g.doc === 'dispatch' ? t('Odatdan katta chiqim') : t('Odatdan katta kirim'),
          note: t("odatdagi o'rtacha: {n}", { n: fmtQty(mid) }) });
      }
    }
  }
  anomalies.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { days, rows, anomalies };
}

const stat = (value, label, cls = '') => el('div', { class: 'stat ' + cls }, el('b', {}, value), el('span', {}, label));
const badge = (text, cls) => el('span', { class: 'badge ' + cls }, text);
const wrap = (head, rows, empty) => (rows.length ? el('div', { class: 'tw' }, el('table', {}, el('thead', {}, el('tr', {}, head.map((h) => el('th', { class: h.cls || '' }, h.label)))),
  el('tbody', {}, rows))) : el('div', { class: 'empty' }, empty));

// The page body: the figures, the lists and the report button. A plain function of the loaded data.
export function analysisBody(A) {
  const rows = A.rows;
  const riskRows = rows.filter((r) => r.risk === 'tugagan' || r.risk === 'xavfli' || r.risk === 'diqqat')
    .sort((x, y) => (x.daysLeft ?? -1) - (y.daysLeft ?? -1));
  const orders = rows.filter((r) => r.needOrder).sort((x, y) => x.orderBy - y.orderBy);
  const value = rows.reduce((a, r) => a + r.value, 0);
  const outs = rows.reduce((a, r) => a + r.outCount, 0);
  const noCost = rows.filter((r) => !(r.cost > 0)).length;
  const riskHard = rows.some((r) => r.risk === 'xavfli' || r.risk === 'tugagan');

  const cards = el('div', { class: 'stats' },
    stat(fmtMoney(value), t("Ombor qiymati, so'm")),
    stat(String(rows.length), t('Tovar turlari')),
    stat(String(outs), t('Chiqimlar soni')),
    stat(String(riskRows.length), t('Tez tugaydi'), riskHard ? 'bad' : riskRows.length ? 'warn' : ''),
    stat(String(orders.length), t('Buyurtma kerak'), orders.length ? 'warn' : ''),
    stat(String(A.anomalies.length), t("G'ayrioddiy"), A.anomalies.length ? 'warn' : ''),
    stat(String(noCost), t("Tan narxi yo'q"), noCost ? 'warn' : ''));

  const risky = wrap([{ label: t('Tovar') }, { label: t('Qoldiq'), cls: 'r' }, { label: t('Kunlik sarf'), cls: 'r' },
    { label: t('Yetadi (kun)'), cls: 'r' }, { label: t('Tugash sanasi') }, { label: t('Holat') }],
  riskRows.map((r) => el('tr', {}, el('td', {}, el('b', {}, r.name), el('small', {}, ' · ' + r.sku)),
    el('td', { class: 'r' }, fmtQty(r.qty) + ' ' + r.unit), el('td', { class: 'r' }, num(r.daily)),
    el('td', { class: 'r' }, r.daysLeft === null ? '—' : String(Math.max(0, Math.round(r.daysLeft)))),
    el('td', {}, r.daysLeft === null ? '—' : dayText(Date.now() + r.daysLeft * DAY)),
    el('td', {}, badge(...RISK[r.risk]())))), t('Tez tugaydigan tovar yo\'q'));

  const buy = wrap([{ label: t('Tovar') }, { label: t('Qoldiq'), cls: 'r' }, { label: t('Qachon buyurtma') },
    { label: t('Necha birlik'), cls: 'r' }, { label: t("Taxminiy summa, so'm"), cls: 'r' }],
  orders.map((r) => el('tr', {}, el('td', {}, el('b', {}, r.name), el('small', {}, ' · ' + r.sku)),
    el('td', { class: 'r' }, fmtQty(r.qty) + ' ' + r.unit),
    el('td', {}, r.orderBy <= Date.now() ? badge(t('Hozir'), 'bad') : dayText(r.orderBy)),
    el('td', { class: 'r' }, el('b', {}, `${fmtQty(r.orderQty)} ${r.unit}`)),
    el('td', { class: 'r' }, r.cost > 0 ? fmtMoney(r.orderQty * r.cost) : '—'))), t("Hozircha buyurtma kerak emas"));

  const all = [...rows].sort((x, y) => y.outQty - x.outQty || String(x.name).localeCompare(String(y.name)));
  const table = wrap([{ label: t('Tovar') }, { label: t('Qoldiq'), cls: 'r' }, { label: t('Sarf ({days} kun)', { days: A.days }), cls: 'r' },
    { label: t('Kunlik'), cls: 'r' }, { label: t('Tan narx'), cls: 'r' }, { label: t("Ombor qiymati"), cls: 'r' }, { label: t('Holat') }],
  all.map((r) => el('tr', {}, el('td', {}, el('b', {}, r.name), el('small', {}, ' · ' + r.sku)),
    el('td', { class: 'r' }, fmtQty(r.qty) + ' ' + r.unit), el('td', { class: 'r' }, fmtQty(r.outQty)), el('td', { class: 'r' }, num(r.daily)),
    el('td', { class: 'r' }, r.cost > 0 ? fmtMoney(r.cost) : badge(t("yo'q"), 'warn')),
    el('td', { class: 'r' }, fmtMoney(r.value)),
    el('td', {}, r.risk ? badge(...RISK[r.risk]()) : badge(t('Yetarli'), 'ok')))), t("Tovar yo'q"));

  const unusual = wrap([{ label: t('Vaqt') }, { label: t('Kim') }, { label: t('Tur') }, { label: t('Tovar') },
    { label: t('Miqdor'), cls: 'r' }],
  A.anomalies.slice(0, 50).map((x) => el('tr', {}, el('td', {}, fmtDate(x.at)), el('td', {}, el('b', {}, x.by || '—')),
    el('td', {}, badge(x.kind, 'warn')), el('td', {}, x.name, el('br'), el('small', {}, `${x.whName || ''}${x.note ? ' · ' + x.note : ''}`)),
    el('td', { class: 'r' }, `${x.sign}${fmtQty(x.q)} ${x.unit || ''}`))), t("G'ayrioddiy harakat topilmadi"));

  const ask = el('button', { type: 'button', class: 'btn pri', 'data-test': 'ai-ask',
    onclick: () => { note.textContent = t("AI xizmati bu ilovada yo'q. Yuqoridagi raqamlar asosida hisobotni o'zingiz yozishingiz mumkin."); note.hidden = false; toast(note.textContent, true); } },
  t('✨ AI tahlil yozdirish'));
  const note = el('div', { class: 'notice', hidden: true });

  return el('div', { class: 'panel', 'data-test': 'ai-panel' }, cards,
    noCost ? el('p', { class: 'notice' }, t("Eslatma: {n} ta tovarda tan narxi yo'q. Qiymat hisobi uchun tovarni tahrirlab narx kiriting.", { n: noCost })) : null,
    el('h4', { class: 'sec' }, t('Tez tugaydigan tovarlar')), risky,
    el('h4', { class: 'sec' }, t('Buyurtma tavsiyasi')), buy,
    el('h4', { class: 'sec' }, t('Tovarlar bo\'yicha sarf va qiymat')), table,
    el('h4', { class: 'sec' }, t("G'ayrioddiy harakatlar")), unusual,
    el('h4', { class: 'sec' }, t('AI xulosa va rahbar hisoboti')),
    el('p', { class: 'muted' }, t("Yuqoridagi raqamlar asosida qisqa hisobot yozish mumkin. Javobni tekshirib ishlating.")),
    el('div', { class: 'acts' }, ask), note);
}

// The report file: the same columns as the artifact's analysis report.
export function analysisCsv(A) {
  const head = [t('Tovar'), t('Kod'), t('Birlik'), t('Qoldiq'), t('Sarf ({days} kun)', { days: A.days }), t('Kunlik sarf'),
    t('Yetadi (kun)'), t('Tugash sanasi'), t('Holat'), t('Buyurtma kerak'), t('Tavsiya miqdor'), t('Tan narx'), t("Ombor qiymati")];
  const body = A.rows.map((r) => [r.name, r.sku, r.unit, num(r.qty), num(r.outQty), num(r.daily),
    r.daysLeft === null ? '' : Math.round(r.daysLeft), r.daysLeft === null ? '' : dayText(Date.now() + r.daysLeft * DAY),
    r.risk ? RISK[r.risk]()[0] : t('Yetarli'), r.needOrder ? t('ha') : t("yo'q"), r.orderQty, r.cost || '', Math.round(r.value)]);
  return csvText([head, ...body]);
}

export async function saveAnalysisReport(A) {
  const day = ymd(new Date());
  return saveFile(`ANSEL-UZ_tahlil_${A.days}kun_${day}.csv`, analysisCsv(A));
}
