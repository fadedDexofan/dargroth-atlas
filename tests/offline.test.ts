import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'vitest';

const scope = 'https://example.org/dargroth-atlas/';
const root = new URL('../web/', import.meta.url);
const source = readFileSync(new URL('sw.js', root), 'utf8');

type Events = {
  install: (event: { waitUntil(promise: Promise<void>): void }) => void;
  activate: (event: { waitUntil(promise: Promise<void>): void }) => void;
  fetch: (event: {
    request: Request;
    clientId: string;
    resultingClientId: string;
    respondWith(promise: Promise<Response>): void;
  }) => void;
};

// Run the shipped handlers with shared storage across versions and projects.
// Cache.addAll commits only after the last successful download.
function origin() {
  const installs: Request[][] = [];
  const stores = new Map<string, Map<string, Response>>();
  const windows = new Set<string>();
  const workers = new Set<string>();
  const server = { version: 'first', status: 200, fail: '', full: false, stale: false, oldPacks: false };
  const requestModes = new Map<string, RequestCache>();
  const fetch = async ({ url, cache }: Request, options?: RequestInit) => {
    const mode = options?.cache ?? cache;
    requestModes.set(url, mode);
    if (!server.status || url === server.fail) throw Error('Offline');
    const priorPack =
      server.oldPacks &&
      /(?:world\/index\.json|terrain-4\.bin|overview-4\.bin|art\/containers-4\.bin|rooms-4--1-2\.bin)$/.test(url) &&
      mode !== 'reload';
    return new Response(priorPack ? 'first' : server.version, { status: server.status });
  };
  const caches = {
    has: (key: string) => stores.has(key),
    keys: () => [...stores.keys()],
    delete: (key: string) => stores.delete(key),
    open(key: string) {
      const files = stores.get(key) ?? new Map<string, Response>();
      stores.set(key, files);
      return {
        async addAll(requests: Request[]) {
          installs.push(requests);
          if (server.stale) throw TypeError('Digest mismatch');
          const responses = await Promise.all(requests.map((request) => fetch(request)));
          if (responses.some((response) => !response.ok)) throw Error('HTTP error');
          requests.forEach(({ url }, i) => {
            const response = responses[i];
            assert.ok(response);
            files.set(url, response);
          });
        },
        match: (url: string) => files.get(url)?.clone(),
        async put(url: string, response: Response) {
          if (server.full) throw Error('Quota exceeded');
          files.set(url, response);
        },
      };
    },
  };

  function register(script = source, url = scope) {
    const events: Partial<Events> = {};
    const navigator = { onLine: true };
    runInNewContext(script, {
      TypeError,
      URL,
      Request,
      Response,
      caches,
      fetch,
      self: {
        registration: { scope: url, active: [...stores.values()].some((files) => files.has(url)) },
        navigator,
        addEventListener<K extends keyof Events>(type: K, handler: Events[K]) {
          events[type] = handler;
        },
        clients: {
          claim() {},
          async matchAll({ type }: { type?: string } = {}) {
            const visible = type === 'all' ? [...windows, ...workers] : windows;
            return Array.from(visible, (id) => ({ id }));
          },
        },
        skipWaiting() {},
      },
    });
    function run(type: 'install' | 'activate') {
      const handler = events[type];
      assert.ok(handler);
      const pending: Promise<void>[] = [];
      handler({ waitUntil: (promise) => pending.push(promise) });
      assert.ok(pending.length);
      return Promise.all(pending);
    }
    function get(path: string, clientId = '', resultingClientId = '', destination: RequestDestination = 'document') {
      assert.ok(events.fetch);
      let response: Promise<Response> | undefined;
      const request = new Request(new URL(path, url));
      // Server-side Request constructors do not accept the browser-only navigation mode.
      if (resultingClientId && destination === 'document')
        Object.defineProperty(request, 'mode', { value: 'navigate' });
      Object.defineProperty(request, 'destination', { value: destination });
      events.fetch({ request, clientId, resultingClientId, respondWith: (promise) => (response = promise) });
      return response;
    }
    function navigate(id: string) {
      windows.add(id);
      return get('?lang=ru', '', id);
    }
    return { run, get, navigate, navigator };
  }
  return { register, server, stores, installs, windows, workers, requestModes };
}

function updated() {
  const script = source.replace(/const cacheKey = (.*);/, "const cacheKey = $1 + ':next';");
  assert.notEqual(script, source);
  return script;
}

test('a first install can reuse HTTP responses only with the digest of every shipped file', async () => {
  const { register, installs, stores } = origin();
  await register().run('install');
  const [requests] = installs;
  assert.ok(requests);
  const manifest: Record<string, string> = {};
  for (const req of requests) {
    const path = req.url.slice(scope.length) || './';
    const bytes = readFileSync(new URL(path === './' ? 'index.html' : path, root));
    const expected = 'sha256-' + createHash('sha256').update(bytes).digest('base64');
    assert.equal(req.integrity, expected, path);
    assert.equal(req.cache, 'default', path);
    manifest[path] = expected;
  }
  const revision = createHash('sha256')
    .update(JSON.stringify(manifest, Object.keys(manifest).sort()))
    .digest('hex');
  assert.ok([...stores.keys()].some((key) => key.endsWith(':' + revision)));
  await register(updated()).run('install');
  assert.ok(installs[1]?.length);
  for (const req of installs[1]) {
    assert.equal(req.cache, 'no-cache', req.url);
    assert.match(req.integrity, /^sha256-/, req.url);
  }
});

test('a failed first install revalidates the retry even if no worker is active', async () => {
  const { register, server, installs } = origin();
  server.fail = scope + 'NOTICE.txt';
  await assert.rejects(register().run('install'), /Offline/);
  server.fail = '';
  await register().run('install');
  assert.ok(installs[1]?.length);
  for (const req of installs[1]) {
    assert.equal(req.cache, 'no-cache', req.url);
    assert.match(req.integrity, /^sha256-/, req.url);
  }
});

test('an update retries stale responses only once and keeps the same integrity checks', async () => {
  const { register, server, installs } = origin();
  const active = register();
  await active.run('install');
  await active.run('activate');
  server.stale = true;
  await assert.rejects(register(updated()).run('install'), /Digest mismatch/);
  assert.equal(installs.length, 3);
  const [, update, retry] = installs;
  assert.ok(update && retry && update.length > 0);
  assert.deepEqual(
    retry.map(({ url, integrity, cache }) => [url, integrity, cache]),
    update.map(({ url, integrity }) => [url, integrity, 'reload']),
  );
  server.status = 0;
  assert.equal(await (await active.get('index.html'))?.text(), 'first');
});

test('all resources in the offline install exist inside the project', async () => {
  const { register, stores } = origin();
  await register().run('install');
  const installed = [...stores.values()].flatMap((cache) => [...cache.keys()]);
  assert.ok(installed.includes(scope + 'src/core.js'));
  for (const url of installed) {
    assert.ok(url.startsWith(scope), url);
    const file = new URL(url.slice(scope.length) || 'index.html', root);
    assert.ok(statSync(file, { throwIfNoEntry: false })?.isFile(), url);
  }
  for (const dir of ['src/', 'styles/', 'data/v0.4/']) {
    for (const name of readdirSync(new URL(dir, root))) {
      if (/\.(?:js|wasm|css|json)$/.test(name)) assert.ok(installed.includes(scope + dir + name), dir + name);
    }
  }
});

test('a failed install cannot mix new modules with the last complete offline map', async () => {
  const { register, server } = origin();
  const current = register();
  await current.run('install');
  await current.run('activate');
  server.version = 'second';
  // An online visit sees fresh code even with the previous worker in control.
  for (const path of ['?lang=ru', 'src/catalog.js', 'data/v0.4/guides.json'])
    assert.equal(await (await current.get(path))?.text(), 'second');
  const next = register(updated());
  server.fail = scope + 'src/guide-data.js';
  await assert.rejects(next.run('install'), /Offline/);
  for (const status of [503, 0]) {
    server.status = status;
    for (const path of ['?lang=en', 'src/catalog.js', 'src/guide-data.js', 'data/v0.4/guides.json'])
      assert.equal(await (await current.get(path))?.text(), 'first', path);
  }
});

test('a complete update replaces only this project’s offline map', async () => {
  const { register, server, stores } = origin();
  const sibling = register(source, scope + 'preview/');
  await sibling.run('install');
  const current = register();
  await current.run('install');
  server.version = 'second';
  const next = register(updated());
  await next.run('install');
  assert.equal(stores.size, 3);
  await next.run('activate');
  assert.equal(stores.size, 2);
  server.status = 0;
  assert.equal(await (await next.get('index.html'))?.text(), 'second');
  assert.equal(await (await next.get('src/places.js'))?.text(), 'second');
  assert.equal(await (await sibling.get('src/places.js'))?.text(), 'first');
  assert.equal(next.get('preview/src/places.js'), undefined);
  assert.equal(next.get('../src/places.js'), undefined);
});

test('optional packs are stored only after a successful request', async () => {
  const { register, server } = origin();
  const current = register();
  await current.run('install');
  const path = 'data/v0.4/terrain-2.bin';
  server.status = 503;
  assert.equal((await current.get(path))?.status, 503);
  server.status = 200;
  assert.equal(await (await current.get(path))?.text(), 'first');
  server.version = 'second';
  assert.equal(await (await current.get(path))?.text(), 'first');
  server.status = 0;
  assert.equal(await (await current.get(path))?.text(), 'first');
});

test('an activated update never fills the new optional cache from old HTTP bytes', async () => {
  const { register, server, requestModes } = origin();
  const paths = [
    'data/v0.4/world/index.json',
    'data/v0.4/terrain-4.bin',
    'data/v0.4/overview-4.bin',
    'data/v0.4/art/containers-4.bin',
    'data/v0.4/rooms-4--1-2.bin',
  ];
  const current = register();
  await current.run('install');
  for (const path of paths)
    assert.equal(await (await current.get(path))?.text(), 'first', path + ' on the prior revision');
  server.version = 'second';
  const next = register(updated());
  await next.run('install');
  await next.run('activate');
  server.oldPacks = true;
  for (const path of paths) {
    assert.equal(await (await next.get(path))?.text(), 'second', path + ' on the new revision');
  }
  const hashed = 'data/v0.4/world/' + 'a'.repeat(64) + '.bin';
  assert.equal(await (await next.get(hashed))?.text(), 'second');
  assert.equal(requestModes.get(new URL(hashed, scope).href), 'default');
  server.status = 0;
  for (const path of paths) {
    assert.equal(await (await next.get(path))?.text(), 'second', path + ' offline');
  }
});

test('the fixed-pack cache policy retires old storage even with the same required revision', async () => {
  const { register, server, stores } = origin();
  const prior = register(source.replace(/const cacheKey = prefix \+ '\d+:'/g, "const cacheKey = prefix + '74:'"));
  await prior.run('install');
  const path = 'data/v0.4/world/index.json';
  assert.equal(await (await prior.get(path))?.text(), 'first');
  const priorKey = [...stores.keys()][0];
  assert.ok(priorKey && priorKey.includes(':74:'));
  server.version = 'second';

  const next = register();
  await next.run('install');
  await next.run('activate');
  assert.equal(
    await (await next.get(path))?.text(),
    'second',
    'old fixed-URL storage must not survive the policy change',
  );
  assert.equal(stores.has(priorKey), false);
});

test('a saved page keeps its release after worker suspension without affecting other windows', async () => {
  const { register, server, windows } = origin();
  const initial = register();
  await initial.run('install');
  await initial.run('activate');
  server.version = 'second';
  assert.equal(await (await initial.navigate('online'))?.text(), 'second');
  server.status = 503;
  assert.equal(await (await initial.navigate('cached'))?.text(), 'first');
  server.status = 200;
  const file = 'data/v0.4/ru.json';
  for (const worker of [initial, register()]) {
    assert.equal(await (await worker.get(file, 'online'))?.text(), 'second');
    assert.equal(await (await worker.get(file, 'cached'))?.text(), 'first');
  }
  const resumed = register();
  resumed.navigator.onLine = false;
  assert.equal(await (await resumed.navigate('offline'))?.text(), 'first');
  resumed.navigator.onLine = true;
  assert.equal(await (await resumed.get(file, 'offline'))?.text(), 'first');
  assert.equal(await (await resumed.get(file, 'cached'))?.text(), 'first');

  windows.delete('cached');
  server.status = 0;
  assert.equal(await (await resumed.navigate('reopened'))?.text(), 'first');
  server.status = 200;
  const fresh = register();
  assert.equal(await (await fresh.get(file, 'cached'))?.text(), 'second');
  assert.equal(await (await fresh.get(file, 'offline'))?.text(), 'first');
  assert.equal(await (await fresh.get(file, 'reopened'))?.text(), 'first');
});

test('a full cache can still serve a saved document and its modules', async () => {
  const { register, server } = origin();
  const worker = register();
  await worker.run('install');
  server.full = true;
  server.status = 503;
  assert.equal(await (await worker.navigate('cached'))?.text(), 'first');
  server.status = 200;
  server.version = 'second';
  assert.equal(await (await worker.get('src/catalog.js', 'cached'))?.text(), 'first');
  assert.equal(await (await worker.get('data/v0.4/terrain-1.bin', 'cached'))?.text(), 'second');
});

test('concurrent fallback navigations stay pinned before their documents become visible', async () => {
  const { register, server, windows } = origin();
  const worker = register();
  await worker.run('install');
  server.status = 503;
  const ids = ['one', 'two', 'three'];
  // A resultingClientId is reserved before clients.matchAll() can see its window.
  await Promise.all(
    ids.map(async (id) => {
      const response = await worker.get('?lang=ru', '', id);
      assert.equal(await response?.text(), 'first', id);
    }),
  );
  server.status = 200;
  server.version = 'second';
  const resumed = register();
  for (const id of ids) {
    windows.add(id);
    for (const controller of [worker, resumed]) {
      assert.equal(await (await controller.get('src/main.js', id))?.text(), 'first', id);
    }
  }
  assert.equal(await (await resumed.get('src/main.js', 'other'))?.text(), 'second');
});

test('a saved map and its dedicated workers keep the same dependencies after service worker restart', async () => {
  const { register, server, workers } = origin();
  const initial = register();
  await initial.run('install');
  server.status = 503;
  assert.equal(await (await initial.navigate('saved'))?.text(), 'first');
  server.status = 200;
  server.version = 'second';
  assert.equal(await (await initial.navigate('online'))?.text(), 'second');
  for (const name of ['floor', 'room']) {
    const file = 'src/' + name + '-worker.js';
    for (const [tab, version] of [
      ['saved', 'first'],
      ['online', 'second'],
    ] as const) {
      const id = tab + name;
      assert.equal(await (await initial.get(file, tab, id, 'worker'))?.text(), version);
      workers.add(id);
      assert.equal(await (await initial.get('src/layout.wasm', id))?.text(), version);
    }
  }
  const resumed = register();
  for (const [name, files] of [
    ['floor', ['floor.js', 'viewport.js']],
    ['room', ['rooms.js', 'sections.js', 'layout.wasm']],
  ] as const) {
    for (const file of files) {
      assert.equal(await (await resumed.get('src/' + file, 'saved' + name))?.text(), 'first', file);
      assert.equal(await (await resumed.get('src/' + file, 'online' + name))?.text(), 'second', file);
    }
  }
});

test('an early preload does not unpin a saved tab while another client is starting', async () => {
  const { register, server, windows, workers } = origin();
  const worker = register();
  await worker.run('install');
  server.status = 503;
  assert.equal(await (await worker.get('?lang=en', '', 'pending'))?.text(), 'first');
  server.status = 200;
  server.version = 'second';
  // A speculative fetch or worker request can arrive before clients.matchAll
  // lists the owning window. Starting a sibling must not prune that window.
  assert.equal(await (await worker.get('src/main.js', 'pending'))?.text(), 'first');
  assert.equal(await (await worker.get('src/floor-worker.js', 'pending', 'floor', 'worker'))?.text(), 'first');
  assert.equal(await (await worker.get('src/viewport.js', 'floor'))?.text(), 'first');
  server.status = 503;
  assert.equal(await (await worker.navigate('sibling'))?.text(), 'first');
  windows.add('pending');
  workers.add('floor');
  server.status = 200;
  for (const controller of [worker, register()]) {
    assert.equal(await (await controller.get('data/v0.4/ru.json', 'pending'))?.text(), 'first');
    assert.equal(await (await controller.get('src/layout.wasm', 'floor'))?.text(), 'first');
    assert.equal(await (await controller.get('src/layout.wasm', 'new'))?.text(), 'second');
  }
});
