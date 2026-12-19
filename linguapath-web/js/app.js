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

const TABS = [
  { section: 'learn', icon: '🧭', label: 'nav_learn' },
  { section: 'read', icon: '📖', label: 'nav_read' },
  { section: 'play', icon: '🎮', label: 'nav_play' },
  { section: 'tutor', icon: '🤖', label: 'nav_tutor' },
  { section: 'profile', icon: '👤', label: 'nav_profile' },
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
