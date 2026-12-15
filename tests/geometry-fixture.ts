import { entry } from '#atlas/entry';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Container, Furniture } from '#atlas/containers';
import type { Source } from '#atlas/floor';
import type { Row } from '#atlas/map-layers';
import type { Survey, Prop } from '#atlas/surface';

// Alternate which build goes first, including warm-up runs.
export function pairOrder(round: number): (0 | 1)[] {
  return round % 2 ? [0, 1] : [1, 0];
}

export function data(name: string): unknown {
  return JSON.parse(readFileSync(new URL('../web/data/v0.4/' + name + '.json', import.meta.url), 'utf8'));
}

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function objectData(name: string) {
  const value = data(name);
  assert.ok(record(value), name);
  return value;
}

export function numbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(Number.isFinite);
}

export function rows(value: unknown): value is number[][] {
  return Array.isArray(value) && value.every(numbers);
}

function outlines(value: unknown): value is Source['outlines'] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry: unknown) => Array.isArray(entry) && entry.length === 2 && Number.isFinite(entry[0]) && rows(entry[1]),
    )
  );
}

function plans(value: unknown): value is Source['plans'] {
  return Array.isArray(value) && outlines(value[0]) && value.slice(1).every(rows);
}

export function geometry(tier: number) {
  const g = objectData('geometry-' + tier);
  assert.ok(rows(g.data) && numbers(g.terrainMask) && numbers(g.serviceFaces));
  assert.ok(plans(g.plans) && outlines(g.outlines));
  return {
    data: g.data,
    terrainMask: g.terrainMask,
    serviceFaces: g.serviceFaces,
    plans: g.plans,
    outlines: g.outlines,
  };
}

function indexed(value: unknown): value is Record<number, number[]> {
  return record(value) && Object.values(value).every(numbers);
}

function notes(value: unknown): value is Record<string, string> {
  return record(value) && Object.values(value).every((note) => typeof note === 'string');
}

function backingEdge(value: unknown): value is NonNullable<Survey['backingEdges']>[number] {
  return (
    record(value) &&
    typeof value.offset === 'number' &&
    value.offset >= 0 &&
    value.offset % 6 === 0 &&
    numbers(value.source) &&
    value.source.length === 6 &&
    rows(value.corners) &&
    value.corners.every((c) => c.length === 4 && [0, 1, 2].includes(c[0] ?? -1)) &&
    numbers(value.fill) &&
    value.fill.length % 9 === 0
  );
}

export function survey(tier: number): Survey & { notes: Record<string, string> } {
  const s = objectData('survey-' + tier);
  const { clip, slopes, stairs, tiles, deck, walls, caps } = s;
  const walk = s.walk ?? {};
  assert.ok(indexed(walk));
  assert.ok(indexed(clip) && indexed(slopes));
  assert.ok(rows(stairs) && rows(tiles) && rows(walls));
  assert.ok(numbers(deck) && numbers(caps) && notes(s.notes));
  const altar = s.altar ?? [];
  assert.ok(rows(altar));
  const grilleSeams = s.grilleSeams ?? [];
  assert.ok(numbers(grilleSeams) && grilleSeams.length % 6 === 0);
  const reliefFloor = s.reliefFloor ?? [];
  assert.ok(numbers(reliefFloor) && reliefFloor.length % 6 === 0);
  const broken = s.brokenFloor ?? { deck: [], rims: [] };
  assert.ok(record(broken) && numbers(broken.deck) && broken.deck.length % 9 === 0);
  assert.ok(rows(broken.rims) && broken.rims.every((r) => r.length >= 6 && r.length % 3 === 0));
  const fallenDeck = s.fallenDeck ?? [];
  assert.ok(numbers(fallenDeck) && fallenDeck.length % 9 === 0);
  const backingEdges = s.backingEdges ?? [];
  assert.ok(Array.isArray(backingEdges) && backingEdges.every(backingEdge));
  const shafts = s.shafts ?? [];
  assert.ok(rows(shafts));
  const outcrops = s.outcrops ?? { rings: [], caps: [] };
  assert.ok(record(outcrops) && rows(outcrops.rings) && numbers(outcrops.caps));
  return {
    clip,
    walk,
    slopes,
    stairs,
    tiles,
    deck,
    walls,
    caps,
    altar,
    grilleSeams,
    reliefFloor,
    brokenFloor: { deck: broken.deck, rims: broken.rims },
    fallenDeck,
    backingEdges,
    shafts,
    outcrops: { rings: outcrops.rings, caps: outcrops.caps },
    notes: s.notes,
  };
}

function boxes(value: unknown): value is Container[3] {
  return rows(value) && value.every((box) => box.length === 6);
}

function shape(value: unknown): value is Furniture['shapes'][number] {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && boxes(value[1]);
}

export function furniture(tier: number): Furniture {
  const { shapes, instances } = objectData('furniture-' + tier);
  assert.ok(Array.isArray(shapes) && shapes.every(shape) && rows(instances));
  return { shapes, instances };
}

function container(value: unknown): value is Container {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    Number.isInteger(value[0]) &&
    typeof value[1] === 'string' &&
    numbers(value[2]) &&
    value[2].length === 12 &&
    boxes(value[3])
  );
}

export function containers(tier: number) {
  const values = data('containers-' + tier);
  assert.ok(Array.isArray(values) && values.every(container));
  return values;
}

export function row(value: unknown): value is Row {
  return (
    Array.isArray(value) &&
    value.length === 10 &&
    value.slice(0, 4).every(Number.isFinite) &&
    typeof value[4] === 'string' &&
    Number.isFinite(value[5]) &&
    Number.isFinite(value[6]) &&
    typeof value[7] === 'string' &&
    typeof value[8] === 'string' &&
    (typeof value[9] === 'string' || Number.isInteger(value[9]))
  );
}

function points(value: unknown): value is Row[] {
  return Array.isArray(value) && value.every(row);
}

type Step = [number, number, string, string, string, number | null, string];

function route(value: unknown): value is Step[] {
  return (
    Array.isArray(value) &&
    value.every(
      (step: unknown) =>
        Array.isArray(step) &&
        step.length === 7 &&
        Number.isFinite(step[0]) &&
        Number.isFinite(step[1]) &&
        typeof step[2] === 'string' &&
        typeof step[3] === 'string' &&
        typeof step[4] === 'string' &&
        (step[5] === null || Number.isInteger(step[5])) &&
        typeof step[6] === 'string',
    )
  );
}

export function places() {
  const { poi, origins, mountedRopes, routes } = objectData('places');
  assert.ok(Array.isArray(poi) && poi.every(points) && poi.length === 4);
  assert.ok(rows(origins) && origins.every((pair): pair is [number, number] => pair.length === 2));
  assert.ok(rows(mountedRopes) && Array.isArray(routes) && routes.every(route));
  return { poi, origins, mountedRopes, routes };
}

export function pointTiers() {
  return places().poi;
}

function prop(value: unknown): value is Prop {
  return (
    Array.isArray(value) && value.length === 9 && typeof value[0] === 'string' && value.slice(1).every(Number.isFinite)
  );
}

export function interiors() {
  const tiers = data('interiors');
  assert.ok(Array.isArray(tiers) && tiers.length === 4);
  return tiers.map((tier: unknown) => {
    assert.ok(record(tier) && points(tier.items));
    assert.ok(Array.isArray(tier.props) && tier.props.every(prop));
    return { items: tier.items, props: tier.props };
  });
}

// Node has no canvas. Supply just the operations used by raster, the marker
// labels and the cached floor. Unsupported drawing methods fail at the call.
export function rasterContext(width: number, height: number, drawImage: (image: CanvasImageSource) => void = () => {}) {
  const context: Partial<CanvasRenderingContext2D> = {
    canvas: { width, height } as HTMLCanvasElement,
    createImageData(size: number | ImageData, h?: number) {
      const w = typeof size === 'number' ? size : size.width;
      const height = typeof size === 'number' ? h : size.height;
      assert.ok(height);
      return {
        width: w,
        height,
        data: new Uint8ClampedArray(w * height * 4),
        colorSpace: 'srgb' as const,
        pixelFormat: 'rgba-unorm8' as const,
      };
    },
    putImageData() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    drawImage,
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    setLineDash() {},
    arc() {},
    fill() {},
    fillText() {},
  };
  return context as CanvasRenderingContext2D;
}

export function floorSource(mode: number): Source {
  return {
    mode,
    tier: 0,
    filter: 0,
    data: [],
    outlines: [],
    plans: [[]],
    contours: [],
    props: [],
    survey: { tiles: [], walls: [], stairs: [] },
  };
}

export function worldManifest(root: URL) {
  const data: unknown = JSON.parse(readFileSync(new URL('index.json', root), 'utf8'));
  assert.ok(data && typeof data === 'object' && 'tiers' in data && 'contacts' in data);
  const { tiers, contacts } = data;
  type Cell = [string, number, number, ...number[]];
  const tile = (v: unknown): v is Cell =>
    Array.isArray(v) && v.length >= 3 && typeof v[0] === 'string' && v.slice(1).every(Number.isFinite);
  const tier = (v: unknown): v is Cell[] => Array.isArray(v) && v.every(tile);
  type Contact = [number, number, number, number, number, number, ...number[]];
  const rows = (v: unknown): v is Contact[] =>
    Array.isArray(v) && v.every((r: unknown) => Array.isArray(r) && r.length >= 6 && r.every(Number.isFinite));
  assert.ok(Array.isArray(tiers) && tiers.every(tier));
  assert.ok(contacts && typeof contacts === 'object');
  const indexed: Record<string, Contact[]> = {};
  for (const [key, items] of Object.entries(contacts)) {
    assert.ok(rows(items));
    indexed[key] = items;
  }
  return { tiers, contacts: indexed };
}

// Flat XYZ triangle lists, projected onto the XZ plane.
export function covers(v: ArrayLike<number>, x: number, z: number) {
  return faceHeight(v, x, z) !== null;
}

export function faceHeight(v: ArrayLike<number>, x: number, z: number) {
  for (let i = 0; i < v.length; i += 9) {
    const ax = entry(v, i),
      az = entry(v, i + 2),
      dx = entry(v, i + 3) - ax,
      dz = entry(v, i + 5) - az,
      ex = entry(v, i + 6) - ax,
      ez = entry(v, i + 8) - az;
    const d = dx * ez - ex * dz;
    if (Math.abs(d) < 1e-9) continue;
    const u = ((x - ax) * ez - (z - az) * ex) / d,
      w = (dx * (z - az) - dz * (x - ax)) / d;
    if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) {
      const ay = entry(v, i + 1);
      return ay + u * (entry(v, i + 4) - ay) + w * (entry(v, i + 7) - ay);
    }
  }

  return null;
}
