import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armorValues, compute, grimoireChance, overload, skillCost } from '../docs/src/mechanics.js';

const json = (name) =>
  JSON.parse(readFileSync(new URL('../docs/data/v0.4/' + name + '.json', import.meta.url)));
const { presets } = json('heroes');
const base = { cargo: 0, floor: 1, location: 2, base: 100, delta: {}, reading: 0 };
const simulate = (traits = [], changes = {}) =>
  compute(presets.BlackSmith.specs, traits, { ...base, ...changes });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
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
  close(
    simulate(['stone_listener'], { mode: 2, cursed: true, location: 4, beacon: true, resist: 50 })
      .darknessRate,
    6,
  );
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
  close(v.defense[0], 9);
  close(v.defense[1], 10.9);
  close(armorValues({ ...item, quality: 2 }, 1).durability[0], 216);
  for (const a of json('items').armor)
    for (const n of [1, 2, 3, 4]) {
      const r = armorValues(a, n);
      assert.ok(r.weight > 0 && r.defense[1] >= r.defense[0] && r.durability[0] > 0);
    }
});
test('stable identity and data integrity', () => {
  const places = json('places');
  const ids = places.routes.flat().map((x) => x[6]);
  assert.equal(new Set(ids).size, 47);
  assert.deepEqual(
    places.routes.map((rows) => rows.map((x) => x[6])),
    places.routeOrder,
  );
  const { armor } = json('items');
  assert.equal(new Set(armor.map((t) => t.id)).size, armor.length);
  for (let tier = 1; tier <= 4; tier++) {
    const geo = json('geometry-' + tier);
    assert.ok(geo.terrainMask.every((n) => n >= 0 && n < geo.data.length));
  }
});
