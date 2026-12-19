// Service worker: makes the app open and work offline after the first visit.
// Network first, so a deployed update is picked up; the cache is the fallback.
const CACHE = 'linguapath-web-v1';

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/i18n.js',
  'js/ui.js',
  'js/exercises.js',
  'js/lib/text.js',
  'js/lib/grading.js',
  'js/lib/sm2.js',
  'js/lib/srt.js',
  'js/lib/courses.js',
  'js/lib/loader.js',
  'js/lib/store.js',
  'js/lib/tutor.js',
  'js/lib/speech.js',
  'js/screens/session.js',
  'js/screens/learn.js',
  'js/screens/read.js',
  'js/screens/play.js',
  'js/screens/clips.js',
  'js/screens/tutor.js',
  'js/screens/profile.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'courses/en/meta.json',
  'courses/en/a1.json',
  'courses/en/a2.json',
  'courses/en/b1.json',
  'courses/en/b2.json',
  'courses/en/c1.json',
  'courses/en/c2.json',
  'courses/en/stories.json',
  'courses/de/meta.json',
  'courses/de/a1.json',
  'courses/de/a2.json',
  'courses/de/b1.json',
  'courses/de/b2.json',
  'courses/de/c1.json',
  'courses/de/c2.json',
  'courses/de/stories.json',
  'courses/ru/meta.json',
  'courses/ru/a1.json',
  'courses/ru/a2.json',
  'courses/ru/b1.json',
  'courses/ru/b2.json',
  'courses/ru/c1.json',
  'courses/ru/c2.json',
  'courses/ru/stories.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // One missing file must not stop the whole app from installing.
      Promise.allSettled(SHELL.map((url) => cache.add(url))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Only cache our own files; the AI API is always called live.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached ?? caches.match('index.html'))),
  );
});
