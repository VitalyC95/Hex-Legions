// Service Worker: кэширует статику для офлайн-запуска.
const CACHE = 'ae-v1';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './src/main.js',
  './src/core/hex.js',
  './src/core/unit.js',
  './src/core/map.js',
  './src/core/rng.js',
  './src/core/pathfinding.js',
  './src/core/engine.js',
  './src/core/ai.js',
  './src/render/renderer.js',
  './data/units.json',
  './data/maps/skirmish-small.json',
  './assets/sprites/legionary_blue_sprite.png',
  './assets/sprites/legionary_red_sprite.png',
  './assets/sprites/legionary_blue_icon.png',
  './assets/sprites/legionary_red_icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request).then((resp) => {
      if (resp.ok && resp.type === 'basic') {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return resp;
    }).catch(() => caches.match('./index.html')))
  );
});
