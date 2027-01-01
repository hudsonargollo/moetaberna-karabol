// Keeps the app opening on the bar's patchy Wi-Fi. The API is never cached: the
// list and the votes are only worth anything live.
const CACHE = 'moe-app-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  const keep = (key) => (response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(key, copy));
    }
    return response;
  };

  // The page: fresh when there is network, the last one seen when there is not.
  if (request.mode === 'navigate') {
    const shell = self.registration.scope;
    event.respondWith(fetch(request).then(keep(shell)).catch(() => caches.match(shell)));
    return;
  }
  // Built files carry their hash in the name, so a copy is as good as the server's.
  if (url.pathname.startsWith('/_expo/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then(keep(request))));
  }
});
