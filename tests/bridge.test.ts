import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, test, vi } from 'vitest';
import { connectUrl, endpoint, local, mapAddress, readLive, site } from '#atlas/bridge';

afterEach(() => vi.unstubAllGlobals());

test('the consent page permits the published map and explicit loopback ports only', () => {
  assert.equal(mapAddress(site), site);
  for (const host of ['127.0.0.1', 'localhost']) {
    for (const port of [1024, 8080, 65535]) {
      const root = 'http://' + host + ':' + port + '/';
      assert.equal(mapAddress(root.slice(0, -1)), root);
      assert.equal(mapAddress(root + 'map/index.html'), root + 'map/');
      assert.equal(
        mapAddress(root + '\u043a\u0430\u0440\u0442\u0430'),
        root + encodeURIComponent('\u043a\u0430\u0440\u0442\u0430') + '/',
      );
    }
  }
  for (const invalid of [
    local,
    site + 'other/',
    'https://example.org/',
    'http://127.1:8080/',
    'http://127.0.0.1:9090/#plan=abc',
    'http://user@localhost:8080/',
    'http://localhost:1023/',
    'http://localhost:65536/',
    'http://localhost:8080/?live=1',
    'http://localhost:19747/',
    'http://localhost:8080/\\example.org',
    'http://localhost.example.org:8080/',
  ])
    assert.equal(mapAddress(invalid), null, invalid);
  assert.equal(connectUrl('ru'), local + '/connect.html?lang=ru');
});

test('local reads use same-origin relative endpoints, reject redirects and never cache state', async () => {
  const response = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ live: false }));
  const signal = new AbortController().signal;
  vi.stubGlobal('location', new URL(site));
  await assert.rejects(readLive('state', 0, signal), /disabled/);
  assert.equal(response.mock.calls.length, 0);
  vi.stubGlobal('location', new URL(local));
  for (const [mask, expected] of [
    '',
    '?loot=1',
    '?loot=1',
    '?loot=1',
    '?creatures=1',
    ...Array<string>(3).fill('?loot=1&creatures=1'),
  ].entries()) {
    assert.deepEqual(await readLive('state', mask, signal), { live: false });
    assert.deepEqual(response.mock.calls.at(-1), [
      './state' + expected,
      { cache: 'no-store', redirect: 'error', signal },
    ]);
  }
  response.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await assert.rejects(readLive('loot', 0, signal), /unavailable/);
  assert.equal(response.mock.calls.at(-1)?.[0], './loot');
  assert.throws(() => endpoint('http://example.org/', 0));
  for (const bad of [-1, 1.5, NaN, 8]) assert.throws(() => endpoint('state', bad));
});

let sequence = 0;
type Opener = {
  closed: boolean;
  postMessage(value: string, origin: string, ports: MessagePort[]): void;
};
async function remote(opener: Opener | null, child = false) {
  const location = new URL('http://localhost:8080/my-map/?live=1&lang=en');
  const map = Object.assign(new EventTarget(), { opener, top: new EventTarget() });
  if (!child) map.top = map;
  vi.stubGlobal('window', map);
  vi.stubGlobal('location', location);
  const address = new URL('src/bridge.js?case=' + ++sequence, location);
  const source = import.meta.resolve('#atlas/bridge');
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === '#atlas/bridge' && context.parentURL === import.meta.url)
        return { shortCircuit: true, url: address.href };
      return next(name, context);
    },
    load(url, context, next) {
      return next(url === address.href ? source : url, context);
    },
  });
  try {
    return await import('#atlas/bridge');
  } finally {
    hooks.deregister();
  }
}

test('a copied Live URL or iframe cannot initiate a handshake', async () => {
  const opener = { closed: false, postMessage: vi.fn() };
  for (const child of [false, true]) {
    const bridge = await remote(child ? opener : null, child);
    assert.equal(bridge.webLive, true);
    assert.equal(
      bridge.connectUrl('ru'),
      local + '/connect.html?lang=ru&map=http%3A%2F%2Flocalhost%3A8080%2Fmy-map%2F',
    );
    await assert.rejects(bridge.readLive('state', 0, new AbortController().signal), /through the mod/);
    assert.equal(bridge.ended, true);
  }
  assert.equal(opener.postMessage.mock.calls.length, 0);
});

test('losing the consent tab releases both pending reads and cannot leave a polling port alive', async (t) => {
  let peer: MessagePort | undefined;
  const opener = {
    closed: false,
    postMessage(value: string, origin: string, [port]: MessagePort[]) {
      assert.equal(value, 'dargroth-live-1');
      assert.equal(origin, local);
      peer = port;
    },
  };
  const bridge = await remote(opener);
  t.onTestFinished(() => {
    peer?.close();
    bridge.endSession();
  });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(bridge.readLive('state', 0, controller.signal));
  assert.equal(peer, undefined);
  const pending = new AbortController();
  t.onTestFinished(() => pending.abort());
  const inactive = vi.fn();
  window.addEventListener('atlas-disconnected', inactive);
  const reads = [bridge.readLive('loot', 0, pending.signal), bridge.readLive('state', 3, pending.signal)];
  const cancelled = Promise.all(reads.map((promise) => assert.rejects(promise, /unavailable/)));
  opener.closed = true;
  const next = bridge.readLive('state', 3, pending.signal);
  if (!bridge.ended) pending.abort();
  await assert.rejects(next, /Disconnected/);
  await cancelled;
  assert.equal(inactive.mock.calls.length, 1);
  assert.equal(bridge.ended, true);
  bridge.endSession();
  assert.equal(inactive.mock.calls.length, 1);
});

test('a late reply to a cancelled request cannot settle a retry', async (t) => {
  let peer: MessagePort | undefined;
  const bridge = await remote({
    closed: false,
    postMessage(_value, _origin, [port]) {
      peer = port;
    },
  });
  t.onTestFinished(() => peer?.close());
  const first = new AbortController();
  const pending = bridge.readLive('state', 0, first.signal);
  const cancelled = assert.rejects(pending, /Live unavailable/);
  assert.ok(peer);
  const port = peer;
  const outgoing = new Promise<unknown[]>((resolve) => {
    const batch: unknown[] = [];
    port.onmessage = ({ data }: MessageEvent<unknown>) => {
      batch.push(data);
      if (batch.length === 3) resolve(batch);
    };
  });
  first.abort();
  const reply = bridge.readLive('state', 0, new AbortController().signal);
  await cancelled;
  const [request, stop, next] = await outgoing;
  assert.ok(request && typeof request === 'object' && 'id' in request && typeof request.id === 'number');
  assert.deepEqual(stop, { kind: 'cancel', id: request.id });
  assert.ok(next && typeof next === 'object' && 'id' in next && typeof next.id === 'number');
  assert.notEqual(next.id, request.id);
  port.postMessage({ id: request.id, payload: { hero: 41 } });
  port.postMessage({ id: next.id, payload: { hero: 42 } });
  assert.deepEqual(await reply, { hero: 42 });
  bridge.endSession();
});
