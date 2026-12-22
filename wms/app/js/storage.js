// Server storage: how full the database is, the plan and its limit, and roughly how many more movements and products fit.
// The figures come from the server (server_usage, set_server_plan; managers and administrators only). The answer is kept
// in memory for ten minutes per page load, so the warning on the warehouse page does not ask the server each time.
// The size is shown exactly: the bytes as they are, and the percentage with two decimals.
import { rpc } from './api.js';
import { el, field, selectEl, openDialog, toast, fmtQty, fmtDate, table } from './ui.js';
import { t } from './i18n.js';
import { can } from './roles.js';

const MB = 1048576;
const TEN_MINUTES = 10 * 60 * 1000;
let cache = null; // { at, usage }

// The usage. Read again after ten minutes, or when fresh is true.
export async function serverUsage({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < TEN_MINUTES) return cache.usage;
  const usage = await rpc('server_usage');
  cache = { at: Date.now(), usage };
  return usage;
}

// Keeps the usage the server returned after a change, so the next screen shows the new plan at once.
export function rememberUsage(usage) {
  cache = { at: Date.now(), usage };
}

// A number with the given decimals, the zeros at the end left out ("500", "12,96", "2,5"); the decimal sign is a comma, as in fmtQty.
function trimmed(v, digits) {
  const s = v.toFixed(digits);
  return (digits ? s.replace(/\.?0+$/, '') : s).replace('.', ',');
}

// "412 B", "12,96 MB", "1,5 GB": the largest unit that keeps the number below 1024, with two decimals, so that a change
// of some kilobytes shows.
export function fmtBytes(n) {
  let v = Math.max(Number(n) || 0, 0);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return trimmed(v, i === 0 ? 0 : 2) + ' ' + units[i];
}

// The part of the limit in use, exact (not rounded), worked out from the bytes the server sent.
function percentOf(u) {
  const limit = Number(u.limit_bytes) || 0;
  if (limit > 0) return (Math.max(Number(u.database_bytes) || 0, 0) * 100) / limit;
  return Number(u.percent) || 0;
}

// The warning level from that percentage: 80 % and more is a warning, 95 % and more is full (the same limits as the server).
function levelOf(u) {
  const p = percentOf(u);
  return p >= 95 ? 'full' : p >= 80 ? 'warn' : 'ok';
}

const PLAN_NAME = {
  free: () => t('Tekin'),
  pro: () => t('Pulik'),
  custom: () => t('Boshqa (o‘zingiz belgilagan)'),
};
const planName = (plan) => (PLAN_NAME[plan] ? PLAN_NAME[plan]() : plan);

// The friendly names of the big tables; any other table keeps its own name.
const TABLE_NAME = {
  stock_transactions: () => t('Harakatlar'),
  stock_documents: () => t('Hujjatlar'),
  activity_log: () => t('Faollik jurnali'),
  product_photos: () => t('Tovar suratlari'),
  qr_tag_events: () => t('QR tarixi'),
  qr_tags: () => t('QR yorliqlar'),
  products: () => t('Tovarlar'),
  stock_balances: () => t('Qoldiqlar'),
  stock_snapshots: () => t('Haftalik nusxalar'),
  locations: () => t('Qatorlar'),
  partners: () => t("Ta'minotchilar"),
  profiles: () => t('Foydalanuvchilar'),
  server_settings: () => t('Server sozlamalari'),
};
const tableName = (name) => (TABLE_NAME[name] ? TABLE_NAME[name]() : name);

function statusText(u) {
  const p = trimmed(percentOf(u), 2);
  const level = levelOf(u);
  if (level === 'full') return t('Server to‘lib qoldi: {p}% band. Yangi yozuvlar saqlanmasligi mumkin, tarifni kengaytiring.', { p });
  if (level === 'warn') return t('Server to‘lishiga yaqin: {p}% band. Tarifni oldindan ko‘rib chiqing.', { p });
  return t('Joy yetarli: {p}% band.', { p });
}

// The card on the "Server hajmi" menu page: the size against the limit, exactly, the plan, what still fits, and the largest
// tables. Administrators can change the plan.
export function storageCard(c, u) {
  const level = levelOf(u);
  const used = percentOf(u);
  const pct = Math.min(used, 100); // the bar stops at full; the number shows the true figure
  // The width is set through the style object, not a style attribute: the app's Content Security Policy forbids inline styles.
  const bar = el('i');
  bar.style.width = `${pct}%`;
  return el('div', { class: 'card', 'data-test': 'storage-card' },
    el('div', { class: 'eyebrow' }, t('Server xotirasi')),
    el('b', { class: 'big', 'data-test': 'storage-used' }, `${fmtBytes(u.database_bytes)} / ${fmtBytes(u.limit_bytes)}`),
    el('div', { class: 'sub', 'data-test': 'storage-exact' },
      t('Aniq: {used} / {limit} bayt', { used: fmtQty(u.database_bytes), limit: fmtQty(u.limit_bytes) })),
    el('div', { class: 'sub', 'data-test': 'storage-percent' }, t('{p}% band', { p: trimmed(used, 2) })),
    el('div', { class: 'meter ' + (level === 'full' ? 'bad' : level === 'warn' ? 'warn' : ''), role: 'progressbar',
      'aria-label': t('Server xotirasi'), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': pct.toFixed(2) }, bar),
    el('p', { class: level === 'full' ? 'notice bad' : level === 'warn' ? 'notice' : 'sub', 'data-test': 'storage-status' }, statusText(u)),
    el('p', { class: 'sub', 'data-test': 'storage-plan' }, t('Tarif: {plan}', { plan: planName(u.plan) }),
      u.auto_changed_at ? ' · ' + t('Hajm limitdan oshgani uchun pulik tarifga avtomatik o‘tkazildi.') : null),
    el('p', { class: 'sub', 'data-test': 'storage-capacity' },
      t('Taxminan yana {m} ta harakat va {p} ta tovar sig‘adi.', { m: fmtQty(u.movements_left), p: fmtQty(u.products_left) })),
    // The photo figure comes from migration 0012; until the server has it, this line is left out.
    u.products_with_photo_left != null ? el('p', { class: 'sub', 'data-test': 'storage-capacity-photo' },
      t('Har bir tovarga surat qo‘yilsa: taxminan {p} ta tovar sig‘adi.', { p: fmtQty(u.products_with_photo_left) })) : null,
    el('p', { class: 'muted' }, t('Taxminiy hisob: harakat va tovarlar yozilganda qo‘shiladigan hajmga qarab hisoblanadi. Haftalik nusxalar va QR tarixi hisobga kirmaydi.')),
    el('h3', {}, t('Eng katta jadvallar')),
    el('div', { class: 'tablewrap' }, table([
      { label: t('Jadval'), render: (r) => tableName(r.name) },
      { label: t('Hajmi, bayt'), num: true, render: (r) => fmtQty(r.bytes) },
      { label: t('Yozuvlar soni'), num: true, render: (r) => fmtQty(r.rows) },
    ], u.tables || [], { empty: t("Ma'lumot yo'q") })),
    can(c.role, 'admin') ? el('div', { class: 'actions' },
      el('button', { class: 'btn', type: 'button', 'data-test': 'plan-btn', onclick: () => planDialog(u, () => c.reload()) }, t('Tarifni o‘zgartirish'))) : null,
    el('p', { class: 'muted' }, t('O‘lchandi: {when}', { when: fmtDate(u.measured_at) })));
}

// Chooses the plan. Free and pro have fixed limits; custom takes a limit in MB (1 MB to 1 TB). The server refuses a plan
// smaller than the database.
export function planDialog(u, done) {
  const current = u.plan || 'free';
  const select = selectEl('plan', [
    ['free', t('Tekin: 500 MB')],
    ['pro', t('Pulik: 8 GB')],
    ['custom', t('Boshqa: o‘zim kiritaman')],
  ], current, { 'data-test': 'plan-select' });
  const customMb = el('input', { class: 'input', name: 'custom_mb', type: 'number', min: '1', max: String(1024 * 1024), step: '1',
    inputmode: 'numeric', value: current === 'custom' ? String(Math.round(u.limit_bytes / MB)) : '', placeholder: '2048',
    'data-test': 'plan-custom' });
  openDialog({
    title: t('Server tarifi'),
    body: el('div', {},
      el('p', { class: 'muted' }, t('Supabase tarifini bu ilova o‘qiy olmaydi, shuning uchun tarifni shu yerda belgilang. Ma’lumot hajmi limitdan oshsa, pulik tarif o‘zi qo‘yiladi.')),
      field(t('Tarif'), select),
      field(t('Boshqa limit, MB'), customMb, t('1 MB dan 1 TB gacha. Ma’lumot hajmidan kichik bo‘lishi mumkin emas.'))),
    onSubmit: async (fd) => {
      const plan = fd.get('plan');
      const mb = Number(String(fd.get('custom_mb') || '').replace(',', '.'));
      const next = await rpc('set_server_plan', { p_plan: plan, p_custom_limit_bytes: plan === 'custom' ? Math.round(mb * MB) : null });
      rememberUsage(next);
      toast(t('Tarif saqlandi'));
      await done();
    },
  });
}

// A line at the top of the warehouse page when the server is nearly full (80 % and more). Null when there is room.
export function storageBanner(u) {
  if (!u) return null;
  const level = levelOf(u);
  if (level === 'ok') return null;
  const full = level === 'full';
  const p = trimmed(percentOf(u), 2);
  return el('div', { class: full ? 'banner bad' : 'banner', role: full ? 'alert' : 'status', 'data-test': 'storage-banner' },
    el('span', {}, full
      ? t('Server to‘lib qoldi ({p}% band). Yangi yozuvlar saqlanmasligi mumkin.', { p })
      : t('Server to‘lishiga yaqin ({p}% band). Tarifni ko‘rib chiqing.', { p })),
    el('a', { class: 'btn small', href: '#/server' }, t('Server hajmi')));
}
