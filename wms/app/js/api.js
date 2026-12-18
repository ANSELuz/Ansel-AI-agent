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
  if (/Failed to fetch|NetworkError|network/i.test(raw)) {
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
  if (e.code === 'invalid_input' && e.details) return `${e.message}\n${e.details}`;
  if (e.code === 'duplicate_value' && e.details) return `${e.message} (${e.details})`;
  return e.message;
}

export async function rpc(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw toAppError(error);
  return data;
}

// build(q) adds filters, ordering and limits to a select on a table or view.
export async function query(relation, build = (q) => q) {
  const { data, error } = await build(sb.from(relation).select('*'));
  if (error) throw toAppError(error);
  return data || [];
}

// The API returns at most 1000 rows per request, so full lists are read in pages.
// build must add a stable order (for example order('id')), or pages could overlap.
export async function queryAll(relation, build = (q) => q, pageSize = 1000) {
  const rows = [];
  for (let from = 0; from < 1000000; from += pageSize) {
    const page = await query(relation, (q) => build(q).range(from, from + pageSize - 1));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new AppError('invalid_input', t("Ma'lumotlar juda ko'p. Filtr qo'llang."));
}
