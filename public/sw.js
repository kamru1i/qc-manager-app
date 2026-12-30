const CACHE_NAME = 'chuti-tracker-cache-v1';
const ASSETS_TO_CACHE = [
  '/',
  '/login',
  '/favicon.ico',
  '/manifest.json',
  '/icon-192.png',
  '/icon.svg',
];

// Install Event - Pre-cache Static Assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
  self.skipWaiting();
});

// Activate Event - Clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch Event - Network first, fall back to cache
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only handle HTTP/HTTPS, skip extension schemes like chrome-extension
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Skip Supabase API calls and local Next.js /api/ endpoints
  if (url.hostname.includes('supabase.co') || (url.origin === self.location.origin && url.pathname.startsWith('/api/'))) {
    return;
  }

  // Only intercept GET requests; let mutations pass directly to the network
  if (event.request.method !== 'GET') return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Cache successful same-origin responses only (avoid stale external API responses)
        if (response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          }).catch(() => {});
        }
        return response;
      })
      .catch(() => {
        // If offline and request fails, serve from cache
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          // If offline and accessing a page, fall back to cached root shell
          if (event.request.mode === 'navigate') {
            return caches.match('/').then(
              (rootResponse) =>
                rootResponse ||
                new Response('Offline - please check your internet connection.', {
                  status: 503,
                  statusText: 'Service Unavailable',
                  headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                })
            );
          }
          return new Response('Network error occurred', {
            status: 503,
            statusText: 'Service Unavailable',
          });
        });
      })
  );
});


