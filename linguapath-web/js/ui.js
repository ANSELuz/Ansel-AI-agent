// Small DOM helpers shared by the screens.
import { t } from './i18n.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

export function view() {
  return document.getElementById('screen');
}

/** Asks the router to render the current route again. */
export function refresh() {
  window.dispatchEvent(new Event('lp:route'));
}

/** Navigates to a hash route, or re-renders when already there. */
export function go(hash) {
  if (location.hash === hash) refresh();
  else location.hash = hash;
}

let toastTimer = null;
export function toast(message) {
  let node = document.getElementById('toast');
  if (!node) {
    node = document.createElement('div');
    node.id = 'toast';
    node.className = 'toast';
    node.setAttribute('role', 'status');
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
}

export function loadingBox(root) {
  root.innerHTML = `<div class="loading"><div class="spinner" aria-hidden="true"></div><p>${esc(t('common_loading'))}</p></div>`;
}

export function errorBox(root, error) {
  root.innerHTML = `
    <div class="card error-card">
      <h2>${esc(t('common_error_title'))}</h2>
      <p class="muted">${esc(t('common_error', error?.message ?? error))}</p>
      <button class="btn ghost" data-retry>${esc(t('common_retry'))}</button>
    </div>`;
  root.onclick = (event) => {
    if (event.target.closest('[data-retry]')) refresh();
  };
}

export function starsHtml(count, max = 3) {
  return Array.from({ length: max }, (_, i) => `<span class="star${i < count ? ' on' : ''}">★</span>`).join('');
}
