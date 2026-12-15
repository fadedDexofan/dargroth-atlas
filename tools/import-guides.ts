import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import collections from '../web/data/v0.4/collections.json' with { type: 'json' };
import interactions from '../web/data/v0.4/interactions.json' with { type: 'json' };
import interiors from '../web/data/v0.4/interiors.json' with { type: 'json' };
import names from '../web/data/v0.4/item-names.json' with { type: 'json' };
import equipment from '../web/data/v0.4/items.json' with { type: 'json' };
import places from '../web/data/v0.4/places.json' with { type: 'json' };
import prefills from '../web/data/v0.4/prefills.json' with { type: 'json' };

const assembly = '892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159';
const guideSha256 = '1f2c062a1e55cfd8e583eaf4f3f266f05214db0392c5f7ba518e75bdf68b05d5';
const sizes = ['XS', 'S', 'M', 'L', 'XL'];
// GenerateSpecs, RecalculateWeight and SetPortionCount replace the serialized weight.
const dynamic = new Set(['Weapon', 'Crossbow', 'Shield', 'Bottle']);
const kinds = new Set([
  ...dynamic,
  'Bandage',
  'Bolt',
  'Book',
  'Coin',
  'Crowbar',
  'Diary',
  'Grindstone',
  'Key',
  'Lamp',
  'Note',
  'Oiler',
  'Picklock',
  'RecipeArmor',
  'RepairKit',
  'Rope',
  'SurgicalKit',
  'Talisman',
  'Trap',
  'TrapDetail',
]);
const journal = new Map<string, string[]>([
  ['CorpseController', ['creature_corpse_alive']],
  ['CortController', ['creature_cort']],
  ['CruelController', ['creature_crael']],
  ['GrueController', ['creature_grue']],
  ['MeatHtonikaController', ['krovoglot', 'krovoglot_rotten']],
  ['NissController', ['creature_niss', 'creature_niss_depth', 'creature_niss_lepro']],
  ['ObserverController', ['creature_observer', 'creature_observer_lepro']],
  [
    'SpiderController',
    [
      'creature_spider_blood',
      'creature_spider_cave',
      'creature_spider_corpse',
      'creature_spider_rot',
      'spider_Bile_Matriarch',
      'spider_depth',
    ],
  ],
]);

function record(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), 'Expected a guide record');
}

function list(value: unknown): unknown[] {
  assert.ok(Array.isArray(value), 'Expected a guide list');
  return value;
}

// Unity path IDs share a namespace within one source file.
function claim(used: Set<string>, file: string, ...ids: unknown[]) {
  for (const id of ids) {
    assert.ok(typeof id === 'number' && Number.isSafeInteger(id) && id > 0, 'Invalid object ID');
    const ref = file + ':' + id;
    assert.ok(!used.has(ref), 'Duplicate reference ' + ref);
    used.add(ref);
  }
}

type Group = Map<string, number[]>;
function add(group: Group, key: string, id: number) {
  const ids = group.get(key);
  if (ids) ids.push(id);
  else group.set(key, [id]);
}

function ordered(group: Group) {
  for (const ids of group.values()) ids.sort((a, b) => a - b);
  return Object.fromEntries([...group].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function tierPlacements(source: unknown, mapped: Map<number, string>, file: string, used: Set<string>) {
  const remaining = new Map(mapped);
  const grouped: Group = new Map();
  for (const row of list(source)) {
    const fields = list(row);
    assert.equal(fields.length, 6);
    const [id, object, component, controller, base, key] = fields;
    claim(used, file, id, object, component, base);
    assert.ok(
      typeof id === 'number' && typeof controller === 'string' && remaining.get(id) === controller,
      'Wrong tier or controller',
    );
    remaining.delete(id);
    if (controller === 'RatController' || controller === 'PrisonerController') {
      assert.equal(key, null, 'Unexpected journal entry');
    } else {
      assert.ok(
        typeof key === 'string' && journal.get(controller)?.includes(key),
        'Wrong journal entry for ' + controller,
      );
      add(grouped, key, id);
    }
  }
  assert.equal(remaining.size, 0, 'Missing creature on ' + file);
  return ordered(grouped);
}

type ItemRef = { key: string; kind: string; size: string };
export function itemMeasures(
  input: unknown,
  used: Set<string>,
  onRef?: (file: string, id: number, kind: string, size: string) => void,
) {
  const variants = list(input);
  assert.ok(variants.length, 'Missing item variant');
  const definitions = new Set<string>();
  const sizesFound = new Set<number>();
  const weights = new Set<number>();
  let kind: string | undefined;
  for (const variant of variants) {
    record(variant);
    const { size, weight } = variant;
    assert.ok(typeof variant.kind === 'string' && kinds.has(variant.kind), 'Unknown item kind');
    kind ??= variant.kind;
    assert.equal(kind, variant.kind, 'Conflicting component types');
    assert.ok(typeof size === 'number' && Number.isInteger(size) && size >= -1 && size <= 3, 'Invalid size');
    assert.ok(typeof weight === 'number' && Number.isFinite(weight) && weight >= 0, 'Invalid weight');
    const hundredths = Math.round(weight * 100) / 100;
    assert.ok(weight === hundredths || weight === Math.fround(hundredths), 'Unexpected weight precision');
    const definition = size + ':' + hundredths;
    assert.ok(!definitions.has(definition), 'Duplicate item variant');
    definitions.add(definition);
    const label = sizes[size + 1];
    assert.ok(label);
    sizesFound.add(size);
    if (!dynamic.has(kind)) weights.add(hundredths);
    const refs = list(variant.refs);
    assert.ok(refs.length, 'Missing item references');
    for (const ref of refs) {
      const fields = list(ref);
      assert.equal(fields.length, 4);
      const [file, id, object, component] = fields;
      assert.ok(
        typeof file === 'string' && /^(level[0-5]|sharedassets[0-5]\.assets|resources\.assets)$/.test(file),
        'Invalid asset',
      );
      claim(used, file, id, object, component);
      assert.ok(typeof id === 'number');
      onRef?.(file, id, kind, label);
    }
  }
  return { sizes: sizes.filter((_, i) => sizesFound.has(i - 1)), weights: [...weights].sort((a, b) => a - b) };
}

function looseItems(refs: Map<string, ItemRef>, items: Record<string, ReturnType<typeof itemMeasures>>) {
  // The flask is stored in chest 182643. The dagger is a child of cupboard 333127.
  assert.deepEqual(prefills[0]?.['182643'], ['flask_skin']);
  assert.ok(places.poi[2]?.some((p) => p[0] === 7 && p[9] === 333127 && p[7] === 'BoxAction'));
  const excluded = new Map([
    ['level2:192129', 'flask_skin'],
    ['level4:275616', 'sith_old_dagger'],
  ]);
  const pickupSizes: Record<string, number[]>[] = [];
  const pickups = interiors.map(({ items: rows }, i) => {
    const bySize: Group = new Map();
    const group: Group = new Map();
    for (const row of rows) {
      if (row[0] !== 15 || row[6] !== 1) continue;
      const id = row[9];
      assert.ok(typeof id === 'number');
      const ref = 'level' + (i + 2) + ':' + id;
      const item = refs.get(ref);
      if (!item) continue;
      assert.equal(item.kind, row[7], 'Item component mismatch at ' + ref);
      if (excluded.has(ref)) {
        assert.equal(excluded.get(ref), item.key, 'Excluded owner changed at ' + ref);
        excluded.delete(ref);
      } else {
        add(group, item.key, id);
        // Some tiers contain only one size of a key with several definitions.
        // Resolve it from the exact scene reference, never from its neighbours.
        const definition = items[item.key];
        assert.ok(definition && definition.sizes.includes(item.size));
        if (definition.sizes.length > 1) add(bySize, item.size, id);
      }
    }
    pickupSizes.push(ordered(bySize));
    return ordered(group);
  });
  assert.equal(excluded.size, 0, 'Unmatched exclusions');
  assert.deepEqual(
    pickups.map((tier) => Object.values(tier).flat().length),
    [193, 134, 210, 162],
  );
  return { pickups, pickupSizes };
}

export function importGuides(report: unknown) {
  record(report);
  assert.equal(report.assembly, assembly, 'Unexpected game build');
  assert.equal(report.unresolved, 0, 'Unresolved creature placements');
  const used = new Set<string>();
  const tiers = list(report.creatures);
  assert.equal(tiers.length, 4);
  const creatures = interactions.map(({ points }, i) => {
    const mapped = new Map<number, string>();
    for (const row of points) {
      if (row[0] !== 22) continue;
      const id = row[9],
        controller = row[7];
      assert.ok(typeof id === 'number' && typeof controller === 'string' && !mapped.has(id));
      mapped.set(id, controller);
    }
    return tierPlacements(tiers[i], mapped, 'level' + (i + 2), used);
  });
  const keys = new Set(collections.creatures.map(([key]) => key));
  assert.ok(keys.delete('creature_skeleton'));
  assert.deepEqual(new Set(creatures.flatMap(Object.keys)), keys, 'Wrong journal coverage');
  assert.equal(creatures.flatMap(Object.values).flat().length, 896);
  assert.equal(used.size, (896 + 43) * 4);

  const known = new Set([
    ...equipment.items.map(({ id }) => id),
    ...equipment.armor.flatMap(({ id, key }) => [id, key]),
  ]);
  const missing = new Set(Object.keys(names.en).filter((key) => !known.has(key)));
  const conflicts: string[] = [];
  const refs = new Map<string, ItemRef>();
  const source = report.items;
  record(source);
  const items = Object.fromEntries<ReturnType<typeof itemMeasures>>(
    Object.keys(source)
      .sort()
      .map((key) => {
        assert.ok(missing.delete(key), 'Unknown item ' + key);
        const variants = list(source[key]);
        if (variants.length > 1) conflicts.push(key);
        return [
          key,
          itemMeasures(variants, used, (file, id, kind, size) => refs.set(file + ':' + id, { key, kind, size })),
        ];
      }),
  );
  assert.deepEqual(report.missing, [...missing].sort(), 'Incorrect missing keys');
  assert.deepEqual(report.conflicts, conflicts, 'Incorrect item conflicts');
  assert.equal(report.complete, !missing.size && !conflicts.length, 'Incorrect completion flag');
  assert.deepEqual([missing.size, conflicts.length, refs.size], [12, 15, 2167], 'Unexpected 0.4.0.2 coverage');
  assert.equal(Object.values(items).filter((v) => !v.weights.length).length, 133);
  return { creatures, items, ...looseItems(refs, items) };
}

export function guideText(guides: ReturnType<typeof importGuides>): string {
  // The sorted 0.4.0.2 output is independent of input order. Even a swap
  // within one controller family or item kind must match the reviewed links.
  const text = JSON.stringify(guides) + '\n';
  assert.equal(createHash('sha256').update(text).digest('hex'), guideSha256, 'Guide fingerprint mismatch for 0.4.0.2');
  return text;
}

export function writeGuides(path: string, guides: ReturnType<typeof importGuides>) {
  writeFileSync(path, guideText(guides));
}

if (import.meta.main) {
  const input = argv[2];
  assert.ok(input && argv.length === 3, 'Usage: node tools/import-guides.ts /path/to/Atlas-guides.json');
  const guides = importGuides(JSON.parse(readFileSync(input, 'utf8')));
  writeGuides('web/data/v0.4/guides.json', guides);
}
