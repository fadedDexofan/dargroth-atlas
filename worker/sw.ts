function serviceWorker(host: WorkerGlobalScope): host is ServiceWorkerGlobalScope {
  return 'registration' in host && 'skipWaiting' in host;
}

if (!serviceWorker(self)) throw Error('A service worker is required');

const worker: ServiceWorkerGlobalScope = self;
// Scope both the key and interception to this project on a shared github.io origin.
const root = worker.registration.scope;
const cacheKey = 'dargroth:' + root + ':73';
const assets = [
  './',
  'index.html',
  'connect.html',
  'src/connect.js',
  'icon.svg',
  'NOTICE.txt',
  'src/layout.wasm',
  ...['atlas', 'tracker', 'library', 'lab', 'explore'].map((n) => 'styles/' + n + '.css'),
  ...[
    'zones',
    'changelog',
    'frame-stats',
    'core',
    'art',
    'bestiary',
    'viewport',
    'floor',
    'floor-worker',
    'floor-cache',
    'interactions',
    'comparison',
    'map-layers',
    'live-loot',
    'bridge',
    'room-worker',
    'scene-index',
    'containers',
    'local-models',
    'contours',
    'interiors',
    'catalog',
    'entry',
    'gestures',
    'library',
    'live',
    'main',
    'map',
    'markers',
    'planner',
    'gear',
    'runs',
    'lab',
    'calculator',
    'items',
    'item-search',
    'item-guide',
    'controls',
    'tabs',
    'walkthrough',
    'builds',
    'mechanics',
    'language',
    'config',
    'profiles',
    'relief',
    'relief-gpu',
    'walk',
    'explore',
    'dungeon',
    'overview',
    'scenery',
    'world',
    'spectator',
    'sections',
    'foundations',
    'rooms',
    'three',
    'supports',
    'surface',
    'route',
    'terms',
    'sharing',
    'storage',
    'story',
    'supplies',
    'locales',
    'tracker',
    'ui',
  ].map((n) => 'src/' + n + '.js'),
  ...[
    'interiors',
    'art',
    'zones',
    'heroes',
    'places',
    'prefills',
    'lights',
    'interactions',
    'collections',
    'items',
    'item-names',
    'ru',
    'connect-ru',
    'geometry-1',
    'geometry-2',
    'geometry-3',
    'geometry-4',
    'survey-1',
    'survey-2',
    'survey-3',
    'survey-4',
    ...[1, 2, 3, 4].map((n) => 'contours-' + n),
    ...[1, 2, 3, 4].map((n) => 'containers-' + n),
    ...[1, 2, 3, 4].map((n) => 'furniture-' + n),
    ...[1, 2, 3, 4].map((n) => 'backing-' + n),
    'rooms-1',
    'rooms-2',
    'rooms-3',
    'rooms-4',
  ].map((n) => 'data/v0.4/' + n + '.json'),
];
const known = new Set(assets.map((item) => new URL(item, root).href));
worker.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(cacheKey);
      await cache.addAll([...known].map((url) => new Request(url, { cache: 'reload' })));
      await worker.skipWaiting();
    })(),
  ),
);
worker.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      await worker.clients.claim();
      const prefix = 'dargroth:' + root + ':';
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheKey) await caches.delete(name);
      }
    })(),
  ),
);
worker.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  // Room packs are optional. A visit should not force every phone to fetch all tiers.
  const pack =
    url.href.startsWith(root) &&
    (url.href === root + 'data/v0.4/world/index.json' ||
      /^data\/v0\.4\/(?:world\/[a-f0-9]{64}|(?:overview|terrain)-[1-4]|rooms-[1-4]--?\d+--?\d+|art\/(?:containers-[1-4]|[a-f0-9]{64}))\.bin$/.test(
        url.href.slice(root.length),
      ));
  if (!pack && !known.has(url.href)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(cacheKey);
      if (pack) {
        const existing = await cache.match(url.href);
        if (existing) return existing;
      }

      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected) await cache.put(url.href, res.clone()).catch(() => {});
        if (res.status >= 500) return (await cache.match(url.href)) || res;

        return res;
      } catch (error) {
        const stored = await cache.match(url.href);
        if (stored) return stored;
        throw error;
      }
    })(),
  );
});
