// Dastur internetsiz ham ochilsin: birinchi ochilganda hamma fayl telefonga saqlanadi, keyin faqat o'sha yerdan
// o'qiladi. Yangi versiya qo'yilsa, telefon uni internet borida orqada yuklab oladi va keyingi ochilishda ko'rsatadi.
// Do'kon yozuvlari bu yerda emas, brauzer bazasida (src/store.js) — dastur yangilanganda ularga tegilmaydi.

const CACHE = 'ansel-buy-system VERSIYA'; // web/build.js har yangi faylga boshqa nom qo'yadi
const FILES = ['./', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((name) => name.startsWith('ansel-buy-system ') && name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  event.respondWith(caches.match(request.mode === 'navigate' ? './' : request, { cacheName: CACHE, ignoreSearch: true })
    .then((saved) => saved || fetch(request)));
});
