// Same-origin app shell only. No personal records are cached here.
// URLs are resolved from this file's location so that the app works both at
// the site root and under a sub-path such as /life-os/.
const CACHE = 'life-os-shell-v3';
const BASE = new URL('./', self.location);
const SHELL = new URL('./', BASE).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch(SHELL, { cache: 'reload' });
      if (!response.ok) throw new Error('App shell unavailable');
      const html = await response.text();
      const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => new URL(match[1], BASE))
        .filter(
          (url) => url.origin === BASE.origin && url.href.startsWith(BASE.href),
        )
        .map((url) => url.href);
      await cache.put(
        SHELL,
        new Response(html, {
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      );
      // addAll rejects on duplicate URLs, so collapse everything into one set.
      const precache = new Set([
        ...assets,
        new URL('icon.svg', BASE).href,
        new URL('manifest.webmanifest', BASE).href,
      ]);
      precache.delete(SHELL);
      await cache.addAll([...precache]);
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('life-os-shell-') && name !== CACHE)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== BASE.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(
        async () => (await caches.match(SHELL)) || Response.error(),
      ),
    );
  } else if (
    url.href.startsWith(new URL('assets/', BASE).href) ||
    [
      new URL('icon.svg', BASE).href,
      new URL('manifest.webmanifest', BASE).href,
    ].includes(url.href)
  ) {
    event.respondWith(
      caches
        .match(event.request, { ignoreVary: true })
        .then((cached) => cached || fetch(event.request)),
    );
  }
});
