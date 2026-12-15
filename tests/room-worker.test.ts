import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { afterEach, test, vi } from 'vitest';
import { createRoomLoader } from '#atlas/room-worker';

class DeferredWorker {
  static current: DeferredWorker;
  constructor() {
    DeferredWorker.current = this;
  }
  postMessage = vi.fn<(data: { id: number }) => void>();
  terminate = vi.fn();
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  reply(data: unknown) {
    this.onmessage?.({ data });
  }
}

function setup() {
  vi.stubGlobal('Worker', DeferredWorker);
  const stop = new AbortController();
  const loader = createRoomLoader(1, stop.signal);
  return { loader, stop, worker: DeferredWorker.current };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test('early jobs wait for WASM and their replies may arrive in reverse order', async () => {
  const { loader, worker, stop } = setup();
  const first = loader.section([], 0);
  const second = loader.decode(new ArrayBuffer(4));
  await Promise.resolve();
  assert.equal(worker.postMessage.mock.calls.length, 0);
  worker.reply('ready');
  await Promise.resolve();
  const [firstCall, secondCall] = worker.postMessage.mock.calls;
  assert.ok(firstCall && secondCall);
  const [a] = firstCall;
  const [b] = secondCall;
  worker.reply({ id: b.id, parts: [] });
  worker.reply({ id: a.id, error: true });
  await assert.rejects(first, /Invalid room/);
  assert.deepEqual(await second, []);
  stop.abort();
  assert.equal(worker.terminate.mock.calls.length, 1);
});

test('closing the view releases jobs before and after worker startup', async () => {
  for (const ready of [false, true]) {
    const { loader, worker, stop } = setup();
    if (ready) worker.reply('ready');
    const job = loader.section([], 0);
    await Promise.resolve();
    stop.abort();
    await assert.rejects(job, ready ? /worker stopped/ : /abort/i);
    await assert.rejects(loader.decode(new ArrayBuffer(4)), /abort/i);
    assert.equal(worker.postMessage.mock.calls.length, Number(ready));
  }
});

test('a failed worker replays the same compressed model pack on the main thread', async () => {
  const { loader, worker, stop } = setup();
  const bytes = new Uint8Array(
    gzipSync(JSON.stringify({ version: 1, tier: 1, meshes: [], images: ['base'], instances: [], furniture: [[1, 2]] })),
  ).buffer;
  const job = loader.models(bytes, new Set([1]));
  worker.reply('ready');
  await Promise.resolve();
  worker.onerror?.();
  const result = await job;
  assert.ok(result.furniture.has('1,2'));
  assert.deepEqual(result.textures, [['base', undefined]]);
  await assert.rejects(loader.models(new TextEncoder().encode('broken').buffer, new Set([1])));
  stop.abort();
});

test('a worker whose module never finishes loading falls back to local decoding', async () => {
  vi.useFakeTimers();
  const { loader, worker, stop } = setup();
  const job = loader.section([], 0);
  await vi.advanceTimersByTimeAsync(15000);
  assert.equal(worker.terminate.mock.calls.length, 1);
  assert.equal((await job).length, 1);
  stop.abort();
});
