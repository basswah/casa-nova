const CACHE_NAME = 'casa-nova-pos-v3';
const urlsToCache = [
  '/',
  '/manifest.json',
  '/favicon.svg',
  '/icon-maskable.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key.startsWith('casa-nova-pos-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key)),
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (url.origin !== location.origin) return;
  if (event.request.method !== 'GET') return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(async () =>
        (await caches.match(event.request)) ?? (await caches.match('/'))
      )
    );
    return;
  }

  if (['script', 'style', 'font'].includes(event.request.destination)) {
    event.respondWith(
      fetch(event.request).then((response) => {
        if (!response.ok) return response;
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(event.request, response.clone()))
          .then(() => response);
      }).catch(async () => (await caches.match(event.request)) ?? Response.error())
    );
  }
});
