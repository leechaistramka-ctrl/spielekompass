/**
 * Service Worker = kleiner Hintergrunddienst, der die App-Dateien zwischenspeichert.
 * Dadurch startet die App auch ohne Internet.
 *
 * WICHTIG: Nach jeder Änderung an App-Dateien die Versionsnummer in CACHE erhöhen,
 * damit Geräte die neue Fassung laden.
 */
const CACHE = 'leeway-spielekompass-v1.20.1';

const ASSETS = [
  './',
  './index.html',
  './leihen.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './css/modules.css',
  './js/app.js',
  './js/leihen.js',
  './js/config.js',
  './js/core/store.js',
  './js/core/adapters/local-storage.js',
  './js/core/router.js',
  './js/core/ui.js',
  './js/core/icons.js',
  './js/core/utils.js',
  './js/core/image-store.js',
  './js/components/game-data.js',
  './js/components/game-ui.js',
  './js/components/game-ai.js',
  './js/components/game-bgg.js',
  './js/components/play-data.js',
  './js/components/play-ui.js',
  './js/components/einsatz-ui.js',
  './js/core/pdf.js',
  './js/components/anleitung.js',
  './js/components/anleitung-ui.js',
  './js/components/politik-data.js',
  './js/components/komplett.js',
  './js/components/politik-ui.js',
  './js/components/verleih.js',
  './js/components/verleih-github.js',
  './js/modules/index.js',
  './js/modules/games.js',
  './js/modules/abend.js',
  './js/modules/einheiten.js',
  './js/modules/tisch.js',
  './js/modules/settings.js',
  './js/modules/legal.js',
  './assets/brand/signet-hellgold.svg',
  './assets/brand/signet-waldgruen.svg',
  './assets/brand/wortbildmarke-hellgold.svg',
  './assets/brand/panorama.jpg',
  './assets/brand/topo.svg',
  './assets/brand/trail.svg',
  './assets/fonts/lato-latin-300-normal.woff2',
  './assets/fonts/lato-latin-400-normal.woff2',
  './assets/fonts/lato-latin-700-normal.woff2',
  './assets/fonts/lato-latin-900-normal.woff2',
  './assets/fonts/noto-serif-latin-400-italic.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' umgeht den Browser-Zwischenspeicher, damit wirklich die neuen Dateien geladen werden.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('leeway-spielekompass-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Strategie seit 1.12.0:
// - Programmdateien (Seiten, JavaScript, CSS, Manifest): „Netz zuerst“. Online gibt es so immer die neueste Fassung
//   (auch die Gast-Seite des Verleih-Links), offline oder bei langsamer Verbindung (über 4 s) die gespeicherte.
// - Schriften und Bilder in assets/: „Zwischenspeicher zuerst, im Hintergrund aktualisieren“.
const NET_TIMEOUT = 4000;
const isCode = (url) => !url.pathname.includes('/assets/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Verschlüsselte Karteien für kurze Verleih-Links (verleih/…) immer direkt vom Webserver, nie zwischenspeichern.
  if (url.pathname.includes('/verleih/')) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      // „no-cache“: beim Webserver nachfragen, ob es eine neuere Fassung gibt (statt den Browser-Zwischenspeicher zu nehmen).
      const network = (req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' }))
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached && !isCode(url)) {
        event.waitUntil(network);
        return cached;
      }
      if (cached) {
        const timeout = new Promise((r) => setTimeout(() => r(null), NET_TIMEOUT));
        const res = await Promise.race([network, timeout]);
        if (res && res.ok) return res;
        event.waitUntil(network);
        return cached;
      }
      const res = await network;
      if (res) return res;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }),
  );
});
