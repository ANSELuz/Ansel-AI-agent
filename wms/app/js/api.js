// Data access. Reads go to views and tables (row level security decides what each user sees).
// Writes go only through public.* functions, which check the caller's role and run in one transaction.
import { CONFIG } from './config.js';
import { t } from './i18n.js';

if (!window.supabase || typeof window.supabase.createClient !== 'function') {
  throw new Error("supabase-js yuklanmadi (vendor/supabase.umd.js)");
}

export const sb = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export class AppError extends Error {
  constructor(code, message, details = '') {
    super(message);
    this.code = code;
    this.details = details;
  }
}

// Messages for the codes raised by the database functions (see supabase/migrations/0003_functions.sql).
// Each is a function, so the text is read in the language that is current when the error is shown.
const MESSAGES = {
  not_signed_in: () => t('Tizimga kiring.'),
  account_inactive: () => t("Hisobingiz hali faollashtirilmagan. Administrator bilan bog'laning."),
  forbidden: () => t("Sizda bu amal uchun ruxsat yo'q."),
  invalid_input: () => t("Ma'lumot noto'g'ri kiritilgan."),
  not_found: () => t("Ma'lumot topilmadi (balki o'chirilgan)."),
  insufficient_stock: () => t("Omborda yetarli qoldiq yo'q."),
  version_conflict: () => t("Bu ma'lumot boshqa xodim tomonidan o'zgartirilgan. Sahifani yangilab, qayta urining."),
  duplicate_value: () => t('Bunday qiymat allaqachon mavjud.'),
  idempotency_conflict: () => t("Bu so'rov kaliti boshqa hujjat bilan band. Sahifani yangilab, qayta urining."),
  last_admin: () => t("Tizimda kamida bitta faol administrator bo'lishi shart."),
  immutable_record: () => t("Tarixiy yozuvni o'zgartirish yoki o'chirish mumkin emas."),
};

export function toAppError(err) {
  if (err instanceof AppError) return err;
  const raw = String(err?.message || err || '');
  const code = Object.keys(MESSAGES).find((k) => raw === k || raw.startsWith(k + ':') || raw.startsWith(k + ' '));
  if (code) return new AppError(code, MESSAGES[code](), String(err?.details || ''));
  if (/permission denied/i.test(raw)) return new AppError('forbidden', MESSAGES.forbidden());
  if (/jwt|expired/i.test(raw)) return new AppError('not_signed_in', t('Sessiya tugadi. Qayta kiring.'));
  // Safari and every iPhone web view report a failed request as "Load failed"; Chrome says "Failed to fetch".
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(raw)) {
    return new AppError('network', t("Internet yoki server bilan aloqa yo'q. Qayta urining."));
  }
  // The project is missing a table, view or function of this version (for example an old project).
  if (/schema cache|Could not find the (table|function|view)|relation .* does not exist|function .* does not exist/i.test(raw)) {
    return new AppError('schema_missing',
      t("Ma'lumotlar bazasi yangilanmagan. Supabase'da SQL Editor → CATCH-UP-ALL.sql faylini ishga tushiring."), raw);
  }
  return new AppError('unknown', t('Xatolik: {raw}', { raw }));
}

// The text shown to the user, with the details that matter (for example the available quantity).
export function describeError(err) {
  const e = toAppError(err);
  if (e.code === 'insufficient_stock') {
    let d = {};
    try { d = JSON.parse(e.details || '{}'); } catch { /* not JSON: keep the generic text */ }
    if (d.sku) {
      return `${e.message}\n${t("{sku} ({location}): omborda {available} bor, so'ralgan {requested}.", {
        sku: d.sku, location: d.location, available: Number(d.available), requested: Number(d.requested) })}`;
    }
  }
  if (e.code === 'schema_missing' && e.details) return `${e.message}\n${e.details}`;
  const free = /^qty: only (-?[\d.]+) free on this shelf/.exec(e.details || '');
  if (free) return t('Bu joyda yorliqqa ko‘pi bilan {n} yozish mumkin. Miqdorni kamaytiring yoki avval «Kirim» qiling.', { n: Math.max(0, Number(free[1])) });
  const stocked = /^product: (-?[\d.]+) still in stock/.exec(e.details || '');
  if (stocked) return t('Omborda bu tovardan hali {n} bor. Avval qoldiqni nolga tushiring.', { n: Number(stocked[1]) });
  if (/^product: an active QR label/.test(e.details || '')) return t('Bu tovarda faol QR yorliq bor. Avval yorliqni o‘chiring.');
  if (e.code === 'invalid_input' && e.details) return `${e.message}\n${e.details}`;
  if (e.code === 'duplicate_value' && e.details) return `${e.message} (${e.details})`;
  return e.message;
}

// Functions that only read: their answers may be kept for a moment. Every other function may change data.
const READ_RPCS = new Set(['server_usage', 'stock_analytics', 'stock_value_by_warehouse', 'qr_tag_lookup', 'preview_stock_restore']);

// Lists that many screens read and that change rarely are kept for a minute (see allProducts). Every write through
// rpc() clears them, and so does signing out, so the user's own changes show at once.
const KEEP_MS = 60000;
const kept = new Map();
function cached(key, load) {
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.value;
  const value = Promise.resolve().then(load);
  kept.set(key, { at: Date.now(), value });
  value.catch(() => { if (kept.get(key)?.value === value) kept.delete(key); });
  return value;
}

// Clears the kept lists and the kept pictures (photos.js listens for the event).
export function forgetCache() {
  kept.clear();
  window.dispatchEvent(new Event('wms:data-changed'));
}

export async function rpc(name, args = {}) {
  const reads = READ_RPCS.has(name);
  try {
    let { data, error } = await sb.rpc(name, args);
    // An iPhone loses a request that it sends on a connection the server has just closed. The library and the phone
    // repeat only a lost GET, and a function call is a POST. A reading function changes nothing, so it is asked again.
    if (error && reads && toAppError(error).code === 'network') ({ data, error } = await sb.rpc(name, args));
    if (error) throw toAppError(error);
    return data;
  } finally {
    if (!reads) forgetCache();
  }
}

// build(q) adds filters, ordering and limits to a select on a table or view. columns picks the fields (all by default).
export async function query(relation, build = (q) => q, columns = '*') {
  const { data, error } = await build(sb.from(relation).select(columns));
  if (error) throw toAppError(error);
  return data || [];
}

// The API returns at most 1000 rows per request, so full lists are read in pages: the first page alone (a short list
// costs one request), then four pages at a time. build must add a stable order (for example order('id')), or pages
// could overlap.
const PAGE_ROWS = 1000;
const MAX_ROWS = 1000000;
export async function queryAll(relation, build = (q) => q, columns = '*') {
  const page = (start) => query(relation, (q) => build(q).range(start, start + PAGE_ROWS - 1), columns);
  const rows = [];
  let from = 0;
  let batch = 1;
  while (from < MAX_ROWS) {
    const pages = await Promise.all(Array.from({ length: batch }, (_, i) => page(from + i * PAGE_ROWS)));
    for (const part of pages) {
      rows.push(...part);
      if (part.length < PAGE_ROWS) return rows;
    }
    from += batch * PAGE_ROWS;
    batch = 4;
  }
  throw new AppError('invalid_input', t("Ma'lumotlar juda ko'p. Filtr qo'llang."));
}

// The product list (all products, by sku), kept for a minute: the catalogue and the stock screens read it often.
// A screen that edits a product reads that product again first, so the version it saves against is the current one.
export const allProducts = () => cached('products', () => queryAll('products', (q) => q.order('sku').order('id')));
// The names of the people (profiles), kept for a minute.
export const allPeople = () => cached('people', () => queryAll('profiles', (q) => q.order('id')));
