import { test } from 'vitest';
import assert from 'node:assert/strict';
import type { Armor, Loadout } from '#atlas/mechanics';
import { entry } from '#atlas/entry';
import { geometry, objectData, places, record } from '#tests/geometry-fixture';
import { armorValues, compute, grimoireChance, overload, skillCost } from '#atlas/mechanics';

function armorPiece(value: unknown): value is Armor & { id: string } {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    Number.isInteger(value.kind) &&
    Number.isInteger(value.quality) &&
    Number.isFinite(value.adj) &&
    (value.rare === undefined || typeof value.rare === 'boolean')
  );
}

function spec(value: unknown): value is Parameters<typeof compute>[0][number] {
  return record(value) && typeof value.id === 'string' && Number.isFinite(value.value);
}

const { presets } = objectData('heroes');
assert.ok(record(presets) && record(presets.BlackSmith));
const { specs } = presets.BlackSmith;
assert.ok(Array.isArray(specs) && specs.every(spec));

const { armor } = objectData('items');
assert.ok(Array.isArray(armor) && armor.every(armorPiece));
const { routes } = places();
const base = { cargo: 0, floor: 1, location: 2, base: 100, delta: {}, reading: 0 };
const simulate = (traits: string[] = [], changes: Partial<Loadout> = {}) =>
  compute(specs, traits, { ...base, ...changes });
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
test('class and trait projection', () => {
  const v = simulate();
  close(v.hp, 208);
  close(v.stamina, 31.62);
  close(v.limit, 28);
  close(v.darkness, 16);
  close(v.sight, 4.75);
  close(v.tiredness, 1264.8);
  close(v.time80, 12.8 / 0.47);
  const p = simulate(['hardy', 'marked_by_darkness', 'alien_sight', 'bad_blood', 'living_root']);
  close(p.hp, 224.64);
  close(p.darkness, 14.4);
  close(p.sight, 4.75 * 1.1 * 1.1);
  close(p.stamina, 31.62 * 0.6);
  close(p.potion, 47.5);
});
test('difficulty, curse and beacon', () => {
  close(simulate(['stone_listener'], { mode: 2, cursed: true, location: 4, beacon: true, resist: 50 }).darknessRate, 6);
  close(simulate([], { mode: 0, location: 1 }).darknessRate, 0.6);
  assert.equal(simulate([], { resist: 100 }).time80, Infinity);
  assert.equal(simulate([], { transition: true }).lamp, 6);
});
test('strict grimoire roll, skill levels, burden boundaries', () => {
  close(grimoireChance(4), 4 / 26);
  close(grimoireChance(4, 20), 9 / 26);
  close(grimoireChance(4, 25), 10 / 26);
  close(grimoireChance(28), 1);
  close(skillCost(1, 3, 10), 220);
  close(skillCost(10, 10), 0);
  assert.deepEqual(
    [100, 85, 70, 69].map((limit) => overload(100, limit)),
    [0, 1, 2, 3],
  );
});
test('armor generation and quality', () => {
  const item = { quality: 0, kind: 0, adj: 0, rare: false };
  const v = armorValues(item, 1);
  close(entry(v.defense, 0), 9);
  close(entry(v.defense, 1), 10.9);
  close(entry(armorValues({ ...item, quality: 2 }, 1).durability, 0), 216);
  for (const a of armor)
    for (const n of [1, 2, 3, 4]) {
      const r = armorValues(a, n);
      assert.ok(r.weight > 0 && entry(r.defense, 1) >= entry(r.defense, 0) && entry(r.durability, 0) > 0);
    }
});
test('stable identity and data integrity', () => {
  const ids = routes.flat().map((x) => x[6]);
  assert.equal(new Set(ids).size, 47);
  assert.deepEqual(
    routes.map((rows) => rows.map((x) => x[6])),
    objectData('places').routeOrder,
  );
  assert.equal(new Set(armor.map((t) => t.id)).size, armor.length);
  for (let tier = 1; tier <= 4; tier++) {
    const geo = geometry(tier);
    assert.ok(geo.terrainMask.every((n) => n >= 0 && n < geo.data.length));
  }
});

import { automaticSteps, checkTexts, questFacts, textChecks } from '#atlas/story';

test('story links resolve to catalog records in v0.4', () => {
  const { archiveRows } = objectData('collections');
  assert.ok(Array.isArray(archiveRows));
  const archive = new Set(
    archiveRows.map((row: unknown) => {
      assert.ok(Array.isArray(row) && typeof row[0] === 'string');
      return row[0];
    }),
  );
  const translations = objectData('ru');
  for (const [id, groups] of Object.entries(textChecks)) {
    assert.match(id, /^(?:0|[1-9]\d*)_(?:0|[1-9]\d*)$/);
    const [tier, step] = id.split('_').map(Number);
    assert.ok(tier !== undefined && step !== undefined);
    assert.ok(entry(routes, tier)[step]);
    for (const [label, keys] of groups) {
      assert.ok(translations[label]);
      for (const key of keys) assert.ok(archive.has(key), key);
    }
  }
});
test('diary, note, series and poem gates distinguish possession from reading', () => {
  const ready = (step: string, data: Record<string, number> | null) => checkTexts(step, data).map((o) => o.complete);
  assert.deepEqual(ready('1_3', null), [null]);
  assert.deepEqual(ready('1_3', { n115: 2 }), [false]);
  assert.deepEqual(ready('1_3', { n119: 1 }), [true]);
  assert.deepEqual(ready('0_1', { n1017: 1 }), [false]);
  assert.deepEqual(ready('2_6', { n3007: 1, b305: 2, b306: 2, b307: 1 }), [true, false]);
  assert.deepEqual(ready('2_6', { b305: 2, b306: 2, b307: 2 }), [false, true]);
  assert.deepEqual(ready('1_6', Object.fromEntries([12, 13, 14, 15, 16, 17].map((i) => ['p3-' + i, 1]))), [true]);
  assert.deepEqual(ready('3_8', { b408: 2, b419: 1 }), [true, false]);
});
test('story results are separate from prerequisites and unknowns', () => {
  assert.deepEqual(automaticSteps(['YargeeBurried', 'AvallorPedestalActivated']), { '1_7': true });
  assert.deepEqual(automaticSteps(null), {});
  assert.deepEqual(
    questFacts('1_6', { events: ['AvallorTombRepaired'] }).map((r) => r[1]),
    [false, true, null],
  );
  assert.deepEqual(
    questFacts('1_3', { quest: { aygredCurse: false } }).map((r) => r[1]),
    [null, null, false],
  );
  assert.deepEqual(
    questFacts('3_14', { quest: { active: true, returned: 5 } }).map((r) => r[1]),
    [true, true, null, null],
  );
});
