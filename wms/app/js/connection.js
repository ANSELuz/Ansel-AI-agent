// Connection settings kept on the device. The Android app asks for them on first launch, so one APK
// works with any Supabase project. Only public values are accepted: the project URL and the anon key.
// A server-only key (secret / service_role) is refused here and is never stored. check-secrets:allow
export const STORAGE_KEY = 'wms.connection';

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

export function checkUrl(raw) {
  let text = String(raw || '').trim().replace(/\/+$/, '');
  if (!text) return { ok: false, message: 'Loyiha manzilini kiriting (masalan https://abcdefgh.supabase.co).' };
  let u;
  try { u = new URL(text); } catch { return { ok: false, message: "Manzil noto'g'ri. Masalan: https://abcdefgh.supabase.co" }; }
  const local = u.protocol === 'http:' && LOCAL_HOSTS.includes(u.hostname);
  if (u.protocol !== 'https:' && !local) return { ok: false, message: "Manzil https:// bilan boshlanishi kerak." };
  // A Supabase project address always ends with .supabase.co. A saved address without ".co" cannot be reached,
  // so it is refused here (a stored one is refused again on the next start and the setup screen asks once more).
  if (!local && !/\.supabase\.co$/i.test(u.hostname)) {
    return { ok: false, message: "Manzil noto'g'ri: oxiri .supabase.co bilan tugashi kerak. Masalan: https://abcdefgh.supabase.co" };
  }
  if (u.search || u.hash || (u.pathname && u.pathname !== '/')) {
    return { ok: false, message: 'Manzilda faqat sayt nomi bo\'lsin, yo\'l yoki parametrlar kerak emas.' };
  }
  return { ok: true, value: u.origin };
}

function jwtRole(token) {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    return typeof payload.role === 'string' ? payload.role : null;
  } catch { return null; }
}

const REFUSE_SECRET = "Bu maxfiy (secret / service_role) kalit. Ilovaga faqat anon (public) kalitni kiriting — maxfiy kalit hech qachon ilovaga kiritilmaydi."; // check-secrets:allow

export function checkAnonKey(raw) {
  const key = String(raw || '').trim();
  if (!key) return { ok: false, message: "Anon (public) kalitni kiriting. Supabase: Project Settings → API." };
  if (/^sb_secret_/i.test(key)) return { ok: false, message: REFUSE_SECRET };
  if (/^sb_publishable_/i.test(key)) return { ok: true, value: key };
  if (key.split('.').length === 3) {
    const role = jwtRole(key);
    if (role === 'anon') return { ok: true, value: key };
    if (role === 'service_role' || role === 'authenticated' || role === null) { // check-secrets:allow
      return { ok: false, message: role === 'service_role' ? REFUSE_SECRET : "Kalit noto'g'ri. Anon (public) kalitni kiriting." }; // check-secrets:allow
    }
  }
  return { ok: false, message: "Kalit noto'g'ri formatda. Anon (public) kalitni kiriting." };
}

// Validates both fields together; returns the normalized values or the first problem found.
export function checkConnection(url, key) {
  const u = checkUrl(url);
  if (!u.ok) return u;
  const k = checkAnonKey(key);
  if (!k.ok) return k;
  return { ok: true, value: { supabaseUrl: u.value, supabaseAnonKey: k.value } };
}

// Stored values are checked again on every read, so a tampered entry cannot bring a secret key into the app.
export function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    const c = checkConnection(v.supabaseUrl, v.supabaseAnonKey);
    if (!c.ok) return null;
    return { ...c.value, realtime: v.realtime !== false };
  } catch {
    return null;
  }
}

export function saveConnection(url, key, realtime = true) {
  const c = checkConnection(url, key);
  if (!c.ok) return c;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...c.value, realtime: !!realtime }));
  return { ok: true, value: c.value };
}
