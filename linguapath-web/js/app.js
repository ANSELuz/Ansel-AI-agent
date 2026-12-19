// App entry point: hash router, bottom tab bar, service worker registration.
import { t, uiLang } from './i18n.js';
import { toast, view, errorBox } from './ui.js';
import { mountLearn } from './screens/learn.js';
import { mountRead } from './screens/read.js';
import { mountPlay } from './screens/play.js';
import { mountTutor } from './screens/tutor.js';
import { mountProfile } from './screens/profile.js';
import { mountClips } from './screens/clips.js';
import { mountSession, mountLessonRoute } from './screens/session.js';

// Line icons (24px grid, stroked with currentColor) so the tab bar matches the theme.
const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const ICONS = {
  learn: svg('<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v2a3.5 3.5 0 0 0 3.5 3.5h5a3.5 3.5 0 0 1 3.5 3.5"/>'),
  read: svg('<path d="M3 5.5C5.5 4.3 8.5 4.3 12 6.2v13.3c-3.5-1.9-6.5-1.9-9-.7z"/><path d="M21 5.5c-2.5-1.2-5.5-1.2-9 .7v13.3c3.5-1.9 6.5-1.9 9-.7z"/>'),
  play: svg('<circle cx="12" cy="12" r="9"/><path d="M10 8.8v6.4l5.2-3.2z"/>'),
  tutor: svg('<path d="M12 3.5l1.7 4.6 4.6 1.7-4.6 1.7L12 16.1l-1.7-4.6-4.6-1.7 4.6-1.7z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
  profile: svg('<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c1.6-3.8 4.4-5.7 7.5-5.7s5.9 1.9 7.5 5.7"/>'),
};

const TABS = [
  { section: 'learn', icon: ICONS.learn, label: 'nav_learn' },
  { section: 'read', icon: ICONS.read, label: 'nav_read' },
  { section: 'play', icon: ICONS.play, label: 'nav_play' },
  { section: 'tutor', icon: ICONS.tutor, label: 'nav_tutor' },
  { section: 'profile', icon: ICONS.profile, label: 'nav_profile' },
];

// Lessons and practice sessions take the whole screen, without the tab bar.
const FULLSCREEN = new Set(['lesson', 'session']);

function parseHash() {
  const parts = location.hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((part) => decodeURIComponent(part));
  return { section: parts[0] || 'learn', rest: parts.slice(1) };
}

function renderTabs(section) {
  const bar = document.getElementById('tabbar');
  bar.innerHTML = TABS.map((tab) => `
    <button class="tab${tab.section === section ? ' active' : ''}" data-go="#/${tab.section}"
      ${tab.section === section ? 'aria-current="page"' : ''}>
      <span class="tab-icon" aria-hidden="true">${tab.icon}</span>
      <span>${t(tab.label)}</span>
    </button>`).join('');
  bar.onclick = (event) => {
    const button = event.target.closest('[data-go]');
    if (button) {
      location.hash = button.dataset.go;
    }
  };
}

async function route() {
  const { section, rest } = parseHash();
  const root = view();
  renderTabs(section);
  document.body.classList.toggle('fullscreen', FULLSCREEN.has(section));
  try {
    switch (section) {
      case 'learn':
        await mountLearn(root);
        break;
      case 'read':
        await mountRead(root, rest[0]);
        break;
      case 'play':
        if (rest[0] === 'clips') mountClips(root);
        else await mountPlay(root, rest[0]);
        break;
      case 'tutor':
        mountTutor(root);
        break;
      case 'profile':
        mountProfile(root);
        break;
      case 'lesson':
        await mountLessonRoute(root, rest.join('/'));
        break;
      case 'session':
        mountSession(root);
        break;
      default:
        location.hash = '#/learn';
    }
  } catch (error) {
    console.error(error);
    errorBox(root, error);
  }
}

function boot() {
  document.documentElement.lang = uiLang;
  window.addEventListener('hashchange', route);
  window.addEventListener('lp:route', route);
  window.addEventListener('error', () => toast(t('common_error_title')));
  window.addEventListener('unhandledrejection', (event) => {
    console.error(event.reason);
    toast(t('common_error_title'));
  });

  if (!location.hash) {
    location.hash = '#/learn';
  } else {
    route();
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((error) => {
      console.warn('Offline support is unavailable', error);
    });
  }
}

boot();
