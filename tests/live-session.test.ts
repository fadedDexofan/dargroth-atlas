import assert from 'node:assert/strict';
import { test } from 'vitest';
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
    requests[0].resolve(snapshot);
    await first;
    const stale = poll({ ...hero, lootRev: 6 }, 7);
    assert.deepEqual(updates, [snapshot]);
    const next = poll(change, 7);
    assert.equal(requests[1].signal.aborted, true);
    assert.deepEqual(updates, [snapshot, null]);
    if (change?.tier === 3) requests[2].resolve({ ...snapshot, tier: 3 });
    await next;
    requests[1].resolve({ ...snapshot, rev: 6 });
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
