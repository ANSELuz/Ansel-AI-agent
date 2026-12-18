// Interface language: Uzbek (default) or Russian. The choice is kept on this device only.
// The code is written in Uzbek. t(text) returns the Russian text when a translation exists (see i18n-ru.js);
// a text without a translation is shown in Uzbek, so nothing disappears.
import { RU } from './i18n-ru.js';

const KEY = 'wms.lang';
export const LANGS = [['uz', "O'zbekcha"], ['ru', 'Русский']];

function stored() {
  try { return localStorage.getItem(KEY) === 'ru' ? 'ru' : 'uz'; } catch { return 'uz'; }
}

let current = stored();
document.documentElement.lang = current;

export const getLang = () => current;

export function setLang(lang) {
  current = lang === 'ru' ? 'ru' : 'uz';
  try { localStorage.setItem(KEY, current); } catch { /* storage blocked: the choice lasts for this session */ }
  document.documentElement.lang = current;
  applyStatic();
}

// {name}-style placeholders are filled from vars.
export function t(text, vars) {
  let s = current === 'ru' && Object.prototype.hasOwnProperty.call(RU, text) ? RU[text] : text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}

// Static HTML in index.html: data-i18n holds the Uzbek text, data-i18n-aria the Uzbek aria-label.
export function applyStatic() {
  for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const node of document.querySelectorAll('[data-i18n-aria]')) node.setAttribute('aria-label', t(node.dataset.i18nAria));
}
