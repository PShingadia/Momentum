/* Momentum Coach service worker: the app opens and works without signal.
   App files: network first (so updates arrive), saved copy when offline. They are fetched with cache: 'no-cache', so
   the phone asks GitHub whether each file changed (a tiny "not modified" reply when it hasn't) instead of using its
   own 10-minute copy: otherwise just after a release the new page could load with last version's scripts.
   Libraries and fonts: cached after first use.
   Your data and food searches always go to the network (the app keeps its own offline copy of your data). */
const SHELL = 'momentum-shell-v69';
const CORE = [
  './',
  './index.html',
  './styles.css',
  './js/errors.js',
  './js/core.js',
  './js/calendar.js',
  './js/today.js',
  './js/food.js',
  './js/gestures.js',
  './js/findfood.js',
  './js/meals.js',
  './js/exercise.js',
  './js/progress.js',
  './js/insights.js',
  './js/goals.js',
  './js/coach.js',
  './js/voice.js',
  './js/fold.js',
  './js/tips.js',
  './js/main.js',
  './db.js',
  './foodsearch.js',
  './commonfoods.js',
  './config.js',
  './manifest.webmanifest',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];
const STATIC = /cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/;

self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('momentum-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    // own files: network first (checked with GitHub, see above), fall back to the saved copy
    e.respondWith(
      fetch(req, {cache: 'no-cache'})
        .then(r => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(SHELL).then(c => c.put(req, copy));
          }
          return r;
        })
        .catch(() =>
          caches
            .match(req, {ignoreSearch: true})
            .then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        )
    );
    return;
  }
  if (STATIC.test(u.hostname)) {
    e.respondWith(
      caches.match(req).then(
        hit =>
          hit ||
          fetch(req).then(r => {
            if (r.ok || r.type === 'opaque') {
              const copy = r.clone();
              caches.open(SHELL).then(c => c.put(req, copy));
            }
            return r;
          })
      )
    );
  }
  // Supabase and Open Food Facts requests go straight to the network.
});
