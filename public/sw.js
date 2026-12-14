/* Service worker: la app funciona sin conexión tras la primera visita.
   - Instalación: guarda el "cascarón" y los archivos JS/CSS que referencia index.html.
   - Navegaciones: red primero, con respaldo en caché (así se actualiza al tener señal).
   - Archivos propios: caché primero y revalidación en segundo plano.
   - /ocr/ (motor y modelo de lectura): caché primero; se guardan la primera vez que se usan. */
const CACHE = 'machina-log-v3';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/apple-touch-icon.png'];

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL);
  // Archivos con hash generados por el build (./assets/index-XXXX.js|css).
  const html = await (await fetch('./index.html', { cache: 'no-cache' })).text();
  const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll(assets);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Overpass y similares van directo a la red

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone(); // clonar ANTES de entregar la respuesta a la página
          event.waitUntil(caches.open(CACHE).then((c) => c.put('./index.html', copy)));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./'))),
    );
    return;
  }

  // Motor y modelo de OCR (varios MB, no cambian): caché primero, sin revalidar en cada uso.
  if (url.pathname.includes('/ocr/')) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
            }
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
