/* Rúna service worker — static shell only.
 * It never caches provider responses, Authorization headers or workspace data.
 */
const VERSION = 'runa-v0.1.0';
const SCOPE = self.registration.scope;
const SHELL = [
  SCOPE,
  `${SCOPE}app/`,
  `${SCOPE}docs/`,
  `${SCOPE}report/`,
  `${SCOPE}qa/`,
  `${SCOPE}benchmark/`,
  `${SCOPE}manifest.webmanifest`,
  `${SCOPE}icons/favicon.svg`,
  `${SCOPE}icons/icon-192.png`,
  `${SCOPE}icons/icon-512.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      await Promise.all(
        SHELL.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined),
        ),
      );
      // The hashed Vite assets are discovered from the two HTML entries so the
      // installed app can start offline without a build-time manifest.
      for (const page of [`${SCOPE}app/`, SCOPE]) {
        try {
          const html = await fetch(page, { cache: 'reload' }).then((response) => response.text());
          const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
            .map((match) => new URL(match[1], page).href)
            .filter((url) => url.startsWith(SCOPE) && /\.(js|css|woff2?|svg|png)$/.test(url));
          await Promise.all(urls.map((url) => cache.add(url).catch(() => undefined)));
        } catch {
          // Offline install is best effort; a failed asset does not break the install.
        }
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/v1/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(VERSION);
          cache.put(request, response.clone()).catch(() => undefined);
          return response;
        } catch {
          const cached = await caches.match(request);
          if (cached) return cached;
          const path = url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
          const route = await caches.match(`${self.location.origin}${path}`);
          if (route) return route;
          return (await caches.match(`${SCOPE}app/`)) ?? (await caches.match(SCOPE)) ?? Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(VERSION);
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      } catch {
        return Response.error();
      }
    })(),
  );
});
