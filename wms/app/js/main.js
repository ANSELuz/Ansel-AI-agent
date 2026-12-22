// App shell: boot, sign-in, role-aware navigation, hash router, live stock updates, interface language.
import { CONFIG } from './config.js';
import { readStored, saveConnection } from './connection.js';
import { sb, query, describeError, AppError, forgetCache } from './api.js';
import { ROUTES } from './views.js';
import { can, roleLabel } from './roles.js';
import { el, field, errorBox, toast, busy, debounce } from './ui.js';
import { t, setLang, getLang, applyStatic, LANGS } from './i18n.js';
import { startUpdateWatch } from './update.js';
import { startGarland } from './garland.js';

const $ = (id) => document.getElementById(id);
// The first screen is the warehouse workspace (rows); the drawer lists only the administration screens.
const HOME = 'rows';
// Read-only screens refresh themselves when stock changes.
const LIVE_ROUTES = ['rows', 'stock', 'history', 'ai', 'products', 'product', 'tag', 'partner'];
// The bottom tab bar. The scanner is the centre button; the last tab opens the menu (the drawer with the rest).
const TABS = [
  { route: 'rows', icon: '⌂', label: () => t('Bosh sahifa') },
  { route: 'products', icon: '▦', label: () => t('Katalog') },
  { route: 'scan', icon: '⌗', label: () => t('Skaner'), center: true },
  { route: 'history', icon: '⇄', label: () => t('Tarix') },
  { menu: true, icon: '☰', label: () => t('Menyu') },
];
// A detail screen is shown under the tab it belongs to; the warehouse sub-tabs belong to the home tab.
const TAB_OF = { product: 'products', tag: 'scan', stock: 'rows', weekly: 'rows', ai: 'rows', backup: 'rows' };
// Screens that were removed from the menu: their links open the screen that now holds their content.
const MOVED_TO = { dashboard: 'rows', receive: 'rows', transfer: 'rows', adjust: 'rows', locations: 'rows', documents: 'history', activity: 'history' };
const THEME_KEY = 'wms.theme';

const state = {
  user: null,
  profile: null,
  route: null,
  renderToken: 0,
  loadToken: 0,
  channel: null,
  boot: null, // the screen shown before sign-in, so a language change can draw it again
};

const configured = () => !/YOUR-PROJECT-REF|YOUR-ANON-KEY/.test(CONFIG.supabaseUrl + CONFIG.supabaseAnonKey);

// view is a function that returns the screen's DOM node.
function showBoot(view) {
  state.boot = view;
  $('app').hidden = true;
  $('bootTop').hidden = false; // the garland strip above the sign-in and setup screens
  const boot = $('boot');
  boot.hidden = false;
  boot.replaceChildren(view());
}

function showApp() {
  $('boot').hidden = true;
  $('bootTop').hidden = true;
  $('app').hidden = false;
}

// ---------- language ----------
// Two buttons; the current language is pressed. Changing it redraws the screen that is on show.
function langSwitch() {
  const cur = getLang();
  return el('div', { class: 'tabs lang-switch', role: 'group', 'aria-label': t('Til') },
    LANGS.map(([code, label]) => el('button', { type: 'button', 'aria-pressed': String(code === cur), 'data-lang': code,
      onclick: () => changeLang(code) }, label)));
}

function changeLang(code) {
  setLang(code); // also translates the static text in index.html
  if (state.profile) {
    setWho();
    buildNav();
    route();
  } else if (state.boot) {
    showBoot(state.boot);
  }
}

function setWho() {
  const p = state.profile;
  if (!p) return;
  $('whoName').textContent = p.full_name;
  $('whoRole').textContent = roleLabel(p.role);
  $('avatar').textContent = initials(p.full_name);
}

// "Xolmat Nazarov" -> "XN"
function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
}

// ---------- screens shown before the app ----------
// Asks for the Supabase project URL and anon key once; they are kept on this device.
function setupScreen({ canCancel = false } = {}) {
  const cur = readStored() || {};
  const url = el('input', { class: 'input', type: 'url', name: 'url', required: true, 'data-test': 'setup-url',
    value: cur.supabaseUrl || '', placeholder: 'https://abcdefgh.supabase.co',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
  const key = el('input', { class: 'input', type: 'text', name: 'key', required: true, 'data-test': 'setup-key',
    value: cur.supabaseAnonKey || '', placeholder: t('eyJ… yoki sb_publishable_…'),
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const realtime = el('input', { type: 'checkbox', name: 'realtime', 'data-test': 'setup-realtime', checked: cur.realtime !== false });
  const msgBox = el('div', {});
  const btn = el('button', { class: 'btn pri', type: 'submit', 'data-test': 'setup-save' }, t('Saqlash va ulanish'));
  const form = el('form', { class: 'dlgform', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      msgBox.replaceChildren();
      const r = saveConnection(url.value, key.value, realtime.checked);
      if (!r.ok) { msgBox.replaceChildren(errorBox(r.message)); return; }
      btn.disabled = true;
      location.reload();
    } },
    field(t('Loyiha manzili (URL)'), url, t('Supabase: Project Settings → API → Project URL')),
    field('Anon (public) kalit', key, t("Supabase: Project Settings → API → anon public yoki publishable kalit. Maxfiy (service_role / secret) kalitni kiritmang.")), // check-secrets:allow
    el('label', { class: 'field check' }, realtime, el('span', {}, t('Jonli yangilanish (Realtime) yoqilsin'))),
    msgBox,
    el('div', { class: 'actions' },
      canCancel ? el('button', { class: 'btn', type: 'button', onclick: () => showBoot(() => loginScreen()) }, t('Bekor qilish')) : null,
      btn));
  return el('div', { class: 'login' },
    el('div', { class: 'brand-big' }, el('img', { src: 'logo.png', alt: '' }), el('span', {}, 'ANSEL UZ — Ombor')),
    el('h1', { class: 'h-sm' }, canCancel ? t('Server sozlamalari') : t('Birinchi sozlash')),
    el('p', { class: 'muted' }, t("Ilovani ulash uchun Supabase loyihangiz manzili va anon kalitini kiriting. Ma'lumotlar faqat shu qurilmada saqlanadi.")),
    form,
    langSwitch());
}

// Says why the sign-in failed. Only a wrong password or unknown e-mail is blamed on the password: an unconfirmed
// e-mail, a wrong app key, rate limits and network failures each get their own text.
function loginErrorText(error) {
  const code = error.code || '';
  const msg = String(error.message || '');
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) {
    // A network failure usually means the phone is offline, a VPN or security app blocks the server, or the server address is wrong.
    return `${describeError(error)} ${t('Server: {url}. Internet, manzil va Supabase loyihasi yoqilganini tekshiring.', { url: CONFIG.supabaseUrl })}`;
  }
  if (/Invalid API key/i.test(msg)) {
    return t("Ilova kaliti noto'g'ri. «Server sozlamalari» bo'limida Supabase'dagi publishable (anon) kalitni qayta kiriting.");
  }
  if (code === 'email_not_confirmed') {
    return t("Email hali tasdiqlanmagan. Administrator Supabase'da hisobni tasdiqlashi kerak.");
  }
  if (error.status === 429 || /rate limit|too many/i.test(code + ' ' + msg)) {
    return t("Juda ko'p urinish bo'ldi. Bir necha daqiqa kutib, qayta urining.");
  }
  if (code === 'invalid_credentials') return t("Email yoki parol noto'g'ri.");
  return t('Kirishda xatolik: {raw}', { raw: msg });
}

function loginScreen(message = '') {
  const email = el('input', { class: 'input', type: 'email', name: 'email', autocomplete: 'username', required: true, 'data-test': 'email', inputmode: 'email' });
  const pass = el('input', { class: 'input', type: 'password', name: 'password', autocomplete: 'current-password', required: true, 'data-test': 'password' });
  const msgBox = el('div', {}, message ? errorBox(message) : null);
  const btn = el('button', { class: 'btn pri', type: 'submit', 'data-test': 'login' }, t('Kirish'));
  const form = el('form', { class: 'dlgform', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      msgBox.replaceChildren();
      busy(btn, async () => {
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        if (error) msgBox.replaceChildren(errorBox(loginErrorText(error)));
      });
    } },
    field('Email', email), field(t('Parol'), pass), msgBox,
    el('div', { class: 'actions' }, btn));
  return el('div', { class: 'login' },
    el('div', { class: 'brand-big' }, el('img', { src: 'logo.png', alt: '' }), el('span', {}, 'ANSEL UZ — Ombor')),
    el('p', { class: 'muted' }, t("Hisob ma'muriyat tomonidan yaratiladi. O'z-o'zidan ro'yxatdan o'tish yopiq.")),
    form,
    el('div', { class: 'actions' },
      el('button', { class: 'btn ghost small', type: 'button', 'data-test': 'server-settings',
        onclick: () => showBoot(() => setupScreen({ canCancel: true })) }, t('Server sozlamalari'))),
    langSwitch());
}

function blockedScreen(profile) {
  const who = profile?.full_name ? `${profile.full_name}, ` : '';
  return el('div', { class: 'login' },
    el('h1', { class: 'h-sm' }, t('Hisob faollashtirilmagan')),
    el('p', {}, t("{who}hisobingiz hali faollashtirilmagan. Administrator rolni belgilab, hisobni faollashtirgandan so'ng qayta kiring.", { who })),
    el('div', { class: 'actions' }, el('button', { class: 'btn', type: 'button', onclick: signOut }, t('Chiqish'))));
}

function profileErrorScreen(user, e) {
  const network = e?.code === 'network';
  return el('div', { class: 'login' }, errorBox(e),
    network ? el('p', { class: 'muted', 'data-test': 'server-line' },
      t('Server: {url}. Internet, manzil va Supabase loyihasi yoqilganini tekshiring.', { url: CONFIG.supabaseUrl })) : null,
    network ? el('p', { class: 'muted' }, t("Ilova avtomatik qayta ulanadi: internet yoki server qaytishi bilan o'zi kiradi.")) : null,
    network ? el('p', { class: 'muted' }, t("Telefon brauzerida {url}/rest/v1/ manzilini oching. Ochilmasa, sabab internet yoki VPN / xavfsizlik ilovasi bo'lishi mumkin.", { url: CONFIG.supabaseUrl })) : null,
    el('div', { class: 'actions' },
      el('button', { class: 'btn pri', type: 'button', onclick: () => loadProfile(user) }, t('Qayta urinish')),
      el('button', { class: 'btn', type: 'button', onclick: signOut }, t('Chiqish'))));
}

// A network failure while the profile loads is retried by the app itself: after 2, 4 and 8 seconds, then every
// 30 seconds, and at once when the phone reports that it is back online. The sign-in is kept; nothing is signed out.
const RETRY_DELAYS = [2000, 4000, 8000, 15000, 30000];
let retry = { timer: null, count: 0, user: null };

function stopRetry() {
  clearTimeout(retry.timer);
  retry = { timer: null, count: 0, user: null };
}

function scheduleRetry(user) {
  clearTimeout(retry.timer);
  const delay = RETRY_DELAYS[Math.min(retry.count, RETRY_DELAYS.length - 1)];
  retry = { timer: setTimeout(() => loadProfile(user), delay), count: retry.count + 1, user };
}

// ---------- auth and profile ----------
async function loadProfile(user) {
  const token = ++state.loadToken;
  try {
    const rows = await query('profiles', (q) => q.eq('id', user.id).limit(1));
    if (token !== state.loadToken) return;
    stopRetry();
    const profile = rows[0];
    if (!profile) throw new AppError('not_found', t("Profil topilmadi. Administrator bilan bog'laning."));
    state.user = user;
    state.profile = profile;
    if (!profile.active) { showBoot(() => blockedScreen(profile)); return; }
    enterApp();
  } catch (e) {
    if (token !== state.loadToken) return;
    if (e.code === 'not_signed_in') { await signOut(); return; }
    showBoot(() => profileErrorScreen(user, e));
    if (e.code === 'network') scheduleRetry(user);
  }
}

function enterApp() {
  setWho();
  buildNav();
  showApp();
  subscribe();
  route();
}

function teardown() {
  forgetCache(); // the next person to sign in must not see what this one read
  state.user = null;
  state.profile = null;
  state.route = null;
  state.loadToken++;
  state.renderToken++;
  stopRetry();
  unsubscribe();
  closeNav();
}

async function signOut() {
  teardown();
  showBoot(() => loginScreen());
  await sb.auth.signOut().catch(() => {});
}

// Supabase calls inside this callback can wait on the auth lock, so the work is deferred.
sb.auth?.onAuthStateChange?.((event, session) => {
  if (!configured()) return;
  if (!session) { if (state.user || event === 'SIGNED_OUT') { teardown(); } showBoot(() => loginScreen()); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
  if (event === 'SIGNED_IN' && state.user?.id === session.user.id && state.profile) return;
  setTimeout(() => loadProfile(session.user), 0);
});

// ---------- navigation ----------
function buildNav() {
  const role = state.profile.role;
  // The menu lists only what the bottom bar does not show, so each screen is in one place.
  const inBar = new Set(TABS.map((x) => x.route).filter(Boolean));
  const links = ROUTES.filter((r) => !r.workspace && !r.detail && !inBar.has(r.id) && can(role, r.min)).map((r) =>
    el('a', { href: '#/' + r.id, 'data-route': r.id, onclick: closeNav }, r.title));
  $('nav').replaceChildren(...links, el('div', { class: 'nav-lang' }, langSwitch()));
  buildTabs();
}

function buildTabs() {
  const role = state.profile.role;
  const items = TABS.filter((x) => x.menu || ROUTES.some((r) => r.id === x.route && can(role, r.min))).map((x) => (x.menu
    ? el('button', { class: 'tab', type: 'button', 'data-tab': 'menu', 'data-test': 'tab-menu',
        onclick: () => ($('nav').classList.contains('open') ? closeNav() : openNav()) },
        el('span', { class: 'ti', 'aria-hidden': 'true' }, x.icon), el('span', { class: 'tl' }, x.label()))
    : el('a', { class: 'tab' + (x.center ? ' center' : ''), href: '#/' + x.route, 'data-route': x.route, 'data-test': 'tab-' + x.route },
        el('span', { class: 'ti', 'aria-hidden': 'true' }, x.icon), el('span', { class: 'tl' }, x.label()))));
  $('tabbar').replaceChildren(...items);
}

function openNav() {
  $('nav').classList.add('open');
  $('menuBtn').setAttribute('aria-expanded', 'true');
  if (!document.querySelector('.nav-scrim')) {
    document.body.append(el('div', { class: 'nav-scrim', onclick: closeNav }));
  }
}

function closeNav() {
  $('nav')?.classList.remove('open');
  $('menuBtn')?.setAttribute('aria-expanded', 'false');
  document.querySelector('.nav-scrim')?.remove();
}

async function route() {
  if (!state.profile) return;
  const token = ++state.renderToken;
  // "#/tag/ANS-…" is the screen "tag" with the argument "ANS-…"; a screen without an argument is "#/products".
  const wanted0 = location.hash.replace(/^#\/?/, '') || HOME;
  const cut0 = wanted0.indexOf('/');
  const id0 = cut0 < 0 ? wanted0 : wanted0.slice(0, cut0);
  // An old link to a removed screen opens the screen that holds it now (the same arguments, if any).
  const id = MOVED_TO[id0] || id0;
  const wanted = id === id0 ? wanted0 : id + (cut0 < 0 ? '' : wanted0.slice(cut0));
  const cut = wanted.indexOf('/');
  let arg = '';
  try { arg = cut < 0 ? '' : decodeURIComponent(wanted.slice(cut + 1)); } catch { arg = ''; }
  let r = ROUTES.find((x) => x.id === id) || ROUTES.find((x) => x.id === HOME);
  if (!can(state.profile.role, r.min)) {
    r = ROUTES.find((x) => x.id === HOME);
    toast(t("Bu bo'lim sizning rolingizga ochiq emas."), true);
  }
  const here = r.id === id ? '#/' + wanted : '#/' + r.id;
  if (location.hash !== here) history.replaceState(null, '', here);
  state.route = r.id;
  const tabFor = TAB_OF[r.id] || r.id;
  for (const a of [...$('nav').querySelectorAll('a'), ...$('tabbar').querySelectorAll('a')]) {
    if (a.dataset.route === r.id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  for (const b of $('tabbar').querySelectorAll('a')) {
    if (b.dataset.route === tabFor) b.setAttribute('aria-current', 'page');
  }
  document.title = `${r.title} — ANSEL UZ`;
  delete $('view').dataset.route;
  $('view').replaceChildren(el('p', { class: 'muted', role: 'status' }, t('Yuklanmoqda…')));
  const c = { role: state.profile.role, user: state.user, reload: () => route(), arg };
  try {
    const node = await r.render(c);
    if (token !== state.renderToken) return;
    $('view').replaceChildren(node);
    $('view').dataset.route = r.id; // tells tests and tools which page is on show
  } catch (e) {
    if (token !== state.renderToken) return;
    if (e.code === 'not_signed_in') { await signOut(); return; }
    $('view').replaceChildren(errorBox(e));
  }
}

// ---------- live updates ----------
// Only read-only screens refresh by themselves, so a form the user is filling is never wiped.
const refreshLive = debounce(() => {
  if (state.profile && LIVE_ROUTES.includes(state.route)) route();
}, 800);

function subscribe() {
  unsubscribe();
  if (!CONFIG.realtime || !sb.channel) return;
  state.channel = sb.channel('ombor-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stock_transactions' }, refreshLive)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'stock_balances' }, refreshLive)
    .subscribe();
}

function unsubscribe() {
  if (state.channel) {
    sb.removeChannel(state.channel);
    state.channel = null;
  }
}

// ---------- theme ----------
// Premium dark is the default; light stays available, and the choice is kept on this device. The CSS reads
// html[data-theme]. js/theme-start.js sets the saved theme before the page is drawn, so nothing flashes.
function applyTheme(mode) {
  const dark = mode !== 'light';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('themeBtn')?.setAttribute('aria-pressed', String(dark));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0d0f' : '#0e3324');
}

function storedTheme() {
  try { return localStorage.getItem(THEME_KEY); } catch { return null; }
}

// ---------- boot ----------
applyStatic(); // the static text in index.html follows the saved language
applyTheme(storedTheme());
$('themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: the choice lasts this visit only */ }
});
$('logoutBtn').addEventListener('click', signOut);
$('menuBtn').addEventListener('click', () => ($('nav').classList.contains('open') ? closeNav() : openNav()));
$('tabbar').addEventListener('click', (e) => { if (e.target.closest('a')) closeNav(); });
window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', (e) => toast(describeError(e.reason), true));
window.addEventListener('error', (e) => toast(describeError(e.error || e.message), true));

// Android hardware back button, through the Capacitor App plugin. In a browser the plugin is absent and nothing
// changes. Order: close an open dialog, close the menu, go to the first screen; only then leave the app.
const NativeApp = window.Capacitor?.Plugins?.App;
NativeApp?.addListener?.('backButton', () => {
  if (document.querySelector('dialog[open]')) { document.querySelector('dialog[open]').close(); return; }
  if ($('nav').classList.contains('open')) { closeNav(); return; }
  if (state.route && state.route !== HOME) { location.hash = '#/' + HOME; return; }
  NativeApp.exitApp?.();
});

// Back online: a waiting profile load starts at once instead of after the next retry delay.
window.addEventListener('online', () => {
  const user = retry.user;
  if (!user) return;
  clearTimeout(retry.timer);
  retry.timer = null;
  loadProfile(user);
});

startGarland(); // draws the lights in the top bar and on the sign-in strip, and keeps them to the screen width
if (!configured()) showBoot(() => setupScreen());
startUpdateWatch(); // offers the newest version when one is published (web app only)
