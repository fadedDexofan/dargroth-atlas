import assert from 'node:assert/strict';
import { data, interiors, numbers, pointTiers, record, row } from '#tests/geometry-fixture';
import type { Interactions, Vec } from '#atlas/interactions';
import type { Light, Row } from '#atlas/map-layers';

const counts = [
  [10, 41, 190, 63, 158],
  [8, 55, 249, 68, 240],
  [7, 30, 232, 55, 214],
  [14, 78, 268, 45, 348],
];
type Link = Interactions['links'][number];
const relations: Record<Link[1], [number[], number[]]> = {
  calls: [[23], [22]],
  shelter: [[1], [12]],
  paired: [[4], [4]],
  leads: [[5], [5]],
  hatch: [[5], [12]],
  triggers: [[6], [8]],
  disarms: [[6], [6]],
  unlocks: [[6], [12]],
  opens: [[6, 10, 21], [12]],
  requires: [
    [10, 12, 21],
    [11, 13],
  ],
  moves: [[6], [21]],
  activates: [[6], [10, 16, 17, 18]],
};

function link(value: unknown): value is Link {
  const id = (v: unknown) => typeof v === 'string' || Number.isInteger(v);
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    id(value[0]) &&
    typeof value[1] === 'string' &&
    Object.hasOwn(relations, value[1]) &&
    id(value[2])
  );
}
function vector(value: unknown): value is Vec {
  return numbers(value) && value.length === 3;
}
function sceneData(value: unknown): value is Interactions & { points: Row[] } {
  return (
    record(value) &&
    Array.isArray(value.points) &&
    value.points.every(row) &&
    Array.isArray(value.links) &&
    value.links.every(link) &&
    numbers(value.unsafeRest) &&
    record(value.anchors) &&
    Object.values(value.anchors).every(vector) &&
    record(value.boxes) &&
    Object.values(value.boxes).every(
      (boxes) => Array.isArray(boxes) && boxes.every((box: unknown) => Array.isArray(box) && box.every(vector)),
    )
  );
}
const activations: ReadonlySet<string> = new Set([
  'use',
  'rest',
  'statues',
  'pedestals',
  'switch',
  'obelisk',
  'artifact',
  'portal',
  'core',
  'statue',
  'unknown',
] satisfies Light[6][]);
function light(value: unknown): value is Light {
  return (
    Array.isArray(value) &&
    value.length === 8 &&
    value.slice(0, 4).every(Number.isFinite) &&
    typeof value[4] === 'string' &&
    ['lit', 'off', 'unknown'].includes(value[5]) &&
    typeof value[6] === 'string' &&
    activations.has(value[6]) &&
    (value[7] === null || numbers(value[7]))
  );
}
function tierLights(value: unknown): value is Light[] {
  return Array.isArray(value) && value.every(light);
}
const rawScenes = data('interactions');
const poi = pointTiers();
const loot = interiors();
const rawLights = data('lights');
assert.ok(Array.isArray(rawScenes) && rawScenes.every(sceneData) && rawScenes.length === counts.length);
assert.ok(Array.isArray(rawLights) && rawLights.every(tierLights) && rawLights.length === rawScenes.length);
const scenes = rawScenes;
const lights = rawLights;

export { counts, relations, scenes, lights, poi, loot };
