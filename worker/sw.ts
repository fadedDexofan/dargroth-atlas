function serviceWorker(host: WorkerGlobalScope): host is ServiceWorkerGlobalScope {
  return 'registration' in host && 'skipWaiting' in host;
}

if (!serviceWorker(self)) throw Error('A service worker is required');

const worker: ServiceWorkerGlobalScope = self;
// The build hashes the final bytes of every required file, including the
// formatted scripts. Optional room and texture packs load on demand.
declare const atlasInstall: {
  readonly namespace: string;
  readonly revision: string;
  readonly files: Readonly<Record<string, string>>;
};

const root = worker.registration.scope;
const prefix = atlasInstall.namespace + ':' + root + ':';
// Retire packs installed before fixed URLs bypassed the browser HTTP cache.
const cacheKey = prefix + '75:' + atlasInstall.revision;
const known = new Map(Object.entries(atlasInstall.files).map(([path, digest]) => [new URL(path, root).href, digest]));

async function install() {
  // A new visitor has just downloaded most files. Reuse those bytes if their
  // digests match. Revalidate on updates and after an interrupted first install.
  const refresh = worker.registration.active || (await caches.has(cacheKey));
  const cache = await caches.open(cacheKey);
  const requests = Array.from(
    known,
    ([url, integrity]) => new Request(url, { integrity, cache: refresh ? 'no-cache' : 'default' }),
  );
  // A 200 response from a different release must fail the whole install.
  try {
    await cache.addAll(requests);
  } catch (error) {
    // Restoring a local map can move timestamps backwards. A server can
    // answer 304 for old bytes. Cache.addAll reports the resulting integrity
    // failure as a network error. Retry once without trusting validators.
    if (!refresh || !(error instanceof TypeError)) throw error;
    await cache.addAll(requests.map((request) => new Request(request, { cache: 'reload' })));
  }
  await worker.skipWaiting();
}
worker.addEventListener('install', (e) => e.waitUntil(install()));
worker.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      await worker.clients.claim();
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheKey) await caches.delete(name);
      }
    })(),
  ),
);
// A closed server need not change navigator.onLine. When a navigation falls
// back to a saved page, read its dependencies from that same installation.
// The HTTP cache may already contain responses from a rejected update.
// The service worker may stop while a window and its workers are still open.
// Each has its own client ID. Persist those opaque IDs without storing URLs,
// and discard closed clients on the next fallback.
const clientsKey = root + '.offline-clients';
let clientsSnapshot: Promise<Set<string>> | undefined;

function savedClients(cache: Cache) {
  return (clientsSnapshot ??= (async () => {
    const stored = await cache.match(clientsKey);
    return new Set(stored ? (await stored.text()).split('\n') : []);
  })());
}

// New windows and workers reserve IDs before matchAll can list them.
// Even a preload can run before the client becomes visible. Keep a reservation
// until the browser lists its client or the reservation expires.
const opening = new Map<string, number>();

function rememberClient(cache: Cache, id: string) {
  opening.set(id, Date.now() + 30_000);
  // Serialize snapshots so a slower write cannot undo a more recent one.
  clientsSnapshot = savedClients(cache).then(async (saved) => {
    if (saved.size) {
      const clients = await worker.clients.matchAll({ type: 'all' });
      const open = new Set(clients.map((client) => client.id));
      const now = Date.now();
      for (const previous of saved) {
        if (open.has(previous)) opening.delete(previous);
        else if ((opening.get(previous) ?? 0) <= now) {
          opening.delete(previous);
          saved.delete(previous);
        }
      }
    }
    saved.add(id);
    // A full cache must not prevent opening an already saved page.
    await cache.put(clientsKey, new Response([...saved].join('\n'))).catch(() => {});
    return saved;
  });
  return clientsSnapshot;
}

worker.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  // Room packs are optional. A visit should not force every phone to fetch all tiers.
  const path = url.href.startsWith(root) ? url.href.slice(root.length) : '';
  const fixedPack =
    path === 'data/v0.4/world/index.json' ||
    /^data\/v0\.4\/(?:(?:overview|terrain)-[1-4]|rooms-[1-4]--?\d+--?\d+|art\/containers-[1-4])\.bin$/.test(path);
  const pack = fixedPack || /^data\/v0\.4\/(?:world|art)\/[a-f0-9]{64}\.bin$/.test(path);
  if (!pack && !known.has(url.href)) return;
  e.respondWith(
    (async () => {
      const cache = await caches.open(cacheKey);
      const navigate = req.mode === 'navigate';
      async function saved() {
        const hit = await cache.match(url.href);
        if (hit && e.resultingClientId) await rememberClient(cache, e.resultingClientId);
        return hit;
      }
      if (
        pack ||
        worker.navigator.onLine === false ||
        (!navigate && e.clientId && (await savedClients(cache)).has(e.clientId))
      ) {
        const existing = await saved();
        if (existing) return existing;
      }

      try {
        // The fixed pack URLs can still have prior-release bytes in the
        // browser's HTTP cache after this worker's own cache was replaced.
        const cacheMode = fixedPack ? 'reload' : navigate && req.cache === 'default' ? 'no-cache' : undefined;
        const res = cacheMode ? await fetch(req, { cache: cacheMode }) : await fetch(req);
        // The network can already serve the next release while this worker
        // still controls the page. Only install may replace the offline map.
        if (pack && res.ok && !res.redirected) await cache.put(url.href, res.clone()).catch(() => {});
        if (res.status >= 500) return (await saved()) || res;

        return res;
      } catch (error) {
        const stored = await saved();
        if (stored) return stored;
        throw error;
      }
    })(),
  );
});
