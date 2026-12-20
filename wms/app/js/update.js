// Update notice. Each publish writes a new build id to version.json next to the app (copy-web.mjs).
// When the id on the server differs from BUILD_ID, the page shows a notice with an update button. This runs in the
// browser, in an app added to the home screen, and in the Android app, which opens the site from its address
// (server.url in mobile/capacitor.config.json). Only a copy bundled inside an app (https://localhost) never checks.
import { BUILD_ID } from './build.js';
import { el } from './ui.js';
import { t } from './i18n.js';

const CHECK_GAP_MS = 5 * 60 * 1000; // at most one check per five minutes, however often the app comes back to the screen
let lastCheck = 0;
let noticeShown = false; // one notice per visit: "Keyinroq" hides it until the app is opened again

// The copy of the app bundled inside an installed app is served from this address; it cannot be updated from the server.
const BUNDLED_APP_ORIGIN = 'https://localhost';
// An iPhone or iPad app added to the home screen runs with navigator.standalone set.
const isHomeScreenApp = () => navigator.standalone === true;

export function startUpdateWatch() {
  if (BUILD_ID === 'dev' || location.origin === BUNDLED_APP_ORIGIN) return;
  checkForUpdate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
}

async function checkForUpdate() {
  if (noticeShown || Date.now() - lastCheck < CHECK_GAP_MS) return;
  lastCheck = Date.now();
  let latest;
  try {
    // A new address for every check, so no cache hands back an old answer.
    const response = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return;
    latest = await response.json();
  } catch {
    return; // offline, or the app is not published with a version file: nothing to say
  }
  if (typeof latest?.build !== 'string' || latest.build === BUILD_ID) return;
  showNotice(latest);
}

function showNotice(latest) {
  noticeShown = true;
  const update = el('button', { class: 'btn pri', type: 'button', 'data-test': 'update-now',
    onclick: () => { update.disabled = true; applyUpdate(latest); } }, t('Yangilash'));
  const notice = el('div', { class: 'update-bar', role: 'status', 'data-test': 'update-bar' },
    el('div', { class: 'update-text' },
      el('b', {}, t('Ilovaning yangi versiyasi chiqdi.')),
      // The home-screen icon of an iPhone is a copy taken when the app was added: only adding it again changes it.
      isHomeScreenApp() ? el('small', {}, t("Bosh ekrandagi ikonka o'zgarishi uchun ilovani o'chirib, Safari'dan «Bosh ekranga qo'shish» qiling.")) : null),
    el('div', { class: 'update-actions' },
      update,
      el('button', { class: 'btn', type: 'button', onclick: () => notice.remove() }, t('Keyinroq'))));
  document.body.prepend(notice);
}

// The browser may still hold old copies of the app files for a few minutes (the host sends them with max-age 600).
// Each file is fetched again with cache 'reload', which replaces the stored copy; then the page reloads.
async function applyUpdate(latest) {
  const files = Array.isArray(latest.files) ? latest.files : [];
  await Promise.all(files.map((file) => fetch(new URL(file, document.baseURI), { cache: 'reload' }).catch(() => {})));
  location.reload();
}
