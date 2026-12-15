import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { lootSource, type Snapshot } from '#atlas/live-loot';
import { lootPoints, liveMask } from '#atlas/map-layers';

const hero = { id: 7, tier: 1, lootRev: 5 };
const snapshot: Snapshot = {
  id: 7,
  tier: 1,
  rev: 5,
  hasLoot: true,
  items: [[11, -8, -1.5, 26, 'coin']],
  containers: [[12, -7, 1.25, 25, false, null]],
  creatures: [[13, -6, 0, 24, 'RatController']],
};

test('a tier switch, a reload or a disconnect cancels a pending revision without reviving it', async () => {
  for (const change of [{ ...hero, tier: 3 }, { ...hero, lootRev: null }, null]) {
    const requests: { signal: AbortSignal; resolve: (value: Snapshot) => void }[] = [];
    const updates: (Snapshot | null)[] = [];
    const poll = lootSource(
      (signal) => new Promise((resolve) => requests.push({ signal, resolve })),
      (data) => updates.push(data),
    );
    const first = poll(hero, 7);
    await poll(hero, 7);
    assert.equal(requests.length, 1);
    entry(requests, 0).resolve(snapshot);
    await first;
    const stale = poll({ ...hero, lootRev: 6 }, 7);
    assert.deepEqual(updates, [snapshot]);
    const next = poll(change, 7);
    assert.equal(entry(requests, 1).signal.aborted, true);
    assert.deepEqual(updates, [snapshot, null]);
    if (change?.tier === 3) entry(requests, 2).resolve({ ...snapshot, tier: 3 });
    await next;
    entry(requests, 1).resolve({ ...snapshot, rev: 6 });
    await stale;
    assert.deepEqual(updates.at(-1), change?.tier === 3 ? { ...snapshot, tier: 3 } : null);
  }
});

test('all layer combinations project only requested rows and hiding spoilers clears all rows', async () => {
  const groups = [19, 20, 24];
  const coords = new Map([
    [19, [2, 4, -1.5]],
    [20, [3, 5, 1.25]],
    [24, [4, 6, 0]],
  ]);
  let requests = 0;
  let visible: ReturnType<typeof lootPoints> = [];
  const poll = lootSource(
    async () => {
      requests++;

      return snapshot;
    },
    (frame, mask) => {
      visible = frame ? lootPoints(frame, [-10, 30], [], new Map(), (x) => x, mask) : [];
    },
  );
  for (let bits = 0; bits < 8; bits++) {
    const enabled = new Set(groups.filter((_, index) => bits & (1 << index)));
    await poll(hero, liveMask(enabled, false));
    assert.equal(visible.length, enabled.size);
    assert.deepEqual(new Set(visible.map((row) => row[0])), enabled);
    for (const row of visible) assert.deepEqual(row.slice(1, 4), coords.get(row[0]));
  }

  assert.equal(requests, 1);
  await poll(hero, liveMask(new Set(groups), true));
  assert.deepEqual(visible, []);
});

test('a failed request clears the last frame and reconnecting can load the same revision', async () => {
  let next: Snapshot | null = snapshot;
  const updates: (Snapshot | null)[] = [];
  const poll = lootSource(
    async () => {
      if (!next) throw new Error('Disconnected');

      return next;
    },
    (frame) => updates.push(frame),
  );
  await poll(hero, 7);
  next = null;
  await poll({ ...hero, lootRev: 6 }, 7);
  assert.deepEqual(updates, [snapshot, null]);
  await poll(null, 7);
  next = snapshot;
  await poll(hero, 7);
  assert.deepEqual(updates, [snapshot, null, snapshot]);
});

test('only a repeated request for the failed snapshot needs to wait for retry', async (t) => {
  vi.useFakeTimers();
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  for (const [next, mask] of [
    [{ ...hero, id: 8 }, 7],
    [{ ...hero, tier: 2 }, 7],
    [{ ...hero, lootRev: 6 }, 7],
    [hero, 4],
  ] as const) {
    const recovered = { ...snapshot, id: next.id, tier: next.tier, rev: next.lootRev };
    let calls = 0;
    const updates: (Snapshot | null)[] = [];
    const poll = lootSource(
      async () => (++calls === 1 ? null : recovered),
      (frame) => updates.push(frame),
    );
    await poll(hero, 7);
    await poll(hero, 7);
    assert.equal(calls, 1);
    await poll(next, mask);
    assert.deepEqual(updates, [recovered], JSON.stringify([next, mask]));
  }
});

test('a delayed response cannot restore observations after the abort deadline', async (t) => {
  vi.useFakeTimers();
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  let calls = 0;
  const updates: (Snapshot | null)[] = [];
  const poll = lootSource(
    async (signal) => {
      if (++calls === 1) return snapshot;
      if (calls === 2) {
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
      }
      return { ...snapshot, rev: 6 };
    },
    (frame) => updates.push(frame),
  );
  await poll(hero, 7);
  const next = { ...hero, lootRev: 6 };
  const slow = poll(next, 7);
  await vi.advanceTimersByTimeAsync(2500);
  await slow;
  assert.deepEqual(updates, [snapshot, null]);
  await vi.advanceTimersByTimeAsync(749);
  await poll(next, 7);
  assert.equal(calls, 2);
  await vi.advanceTimersByTimeAsync(1);
  await poll(next, 7);
  assert.deepEqual(updates.at(-1), { ...snapshot, rev: 6 });
});

test('switching to creatures and reconnecting drops a delayed mixed snapshot even with reused IDs', async () => {
  const requests: { signal: AbortSignal; resolve: (value: Snapshot) => void }[] = [];
  const updates: [number, string[]][] = [];
  const poll = lootSource(
    (signal) => new Promise((resolve) => requests.push({ signal, resolve })),
    (value, mask) => {
      const rows = value ? lootPoints(value, [-10, 30], [], new Map(), (name) => name, mask) : [];
      updates.push([mask, rows.map((row) => String(row[9]))]);
    },
  );
  const active = poll(hero, 7);
  entry(requests, 0).resolve(snapshot);
  await active;
  assert.deepEqual(updates.at(-1), [7, ['creature-13', 'item-11', 'container-12']]);

  const next = { ...hero, lootRev: 6 };
  const delayed = poll(next, 7);
  const creatures = poll(next, 4);
  assert.ok(entry(requests, 1).signal.aborted);
  assert.deepEqual(updates.at(-1), [0, []]);
  entry(requests, 2).resolve({ ...snapshot, rev: 6, hasLoot: false, items: [], containers: [] });
  await creatures;
  assert.deepEqual(updates.at(-1), [4, ['creature-13']]);

  await poll(null, 4);
  assert.deepEqual(updates.at(-1), [0, []]);
  const reconnect = poll(next, 7);
  entry(requests, 3).resolve({ ...snapshot, rev: 6, creatures: [], items: [] });
  await reconnect;
  assert.deepEqual(updates.at(-1), [7, ['container-12']]);
  entry(requests, 1).resolve({ ...snapshot, rev: 6 });
  await delayed;
  assert.equal(updates.length, 5);
  assert.equal(requests.length, 4);
});

test('a late loot timer retries without clearing the last verified inventory', async (t) => {
  vi.useFakeTimers();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  t.onTestFinished(() => {
    clock.mockRestore();
    vi.useRealTimers();
  });
  let calls = 0;
  const updates: (Snapshot | null)[] = [];
  const fresh = { ...snapshot, rev: 6 };
  const poll = lootSource(
    async (signal) => {
      if (++calls === 1) return snapshot;
      if (calls === 2) {
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve()));
        return { ...fresh, items: [] };
      }
      return fresh;
    },
    (value) => updates.push(value),
  );
  await poll(hero, 7);
  const reading = poll({ ...hero, lootRev: 6 }, 7);
  clock.mockReturnValue(2900);
  await vi.advanceTimersByTimeAsync(2500);
  await reading;
  assert.deepEqual(updates, [snapshot, fresh]);
  assert.equal(calls, 3);
});
