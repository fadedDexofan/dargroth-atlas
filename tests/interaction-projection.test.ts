import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';
import ru from '../web/data/v0.4/ru.json' with { type: 'json' };
import { entry } from '#atlas/entry';
import { attachGeometry, indexInteractions, linkButtons, markerQuery, outline } from '#atlas/interactions';
import type { Position, Vec } from '#atlas/interactions';
import { lightPoint, type Row } from '#atlas/map-layers';
import { Control } from '#tests/fixtures/route';
import { rasterContext } from '#tests/geometry-fixture';
import { lights, loot, poi, scenes } from '#tests/marker-fixture';

afterEach(() => vi.unstubAllGlobals());

const first = entry(scenes, 0);
const rows = [
  ...entry(poi, 0),
  ...entry(loot, 0).items,
  ...first.points,
  ...entry(lights, 0).map((r) => lightPoint(r, (x) => x)),
];
const index = indexInteractions(first, rows);

function marker(id: number, group: number) {
  const row = rows.find((r) => r[9] === id && r[0] === group);
  assert.ok(row);
  const point: Position & { id: number; group: number; anchor?: Position; boxes?: Vec[][] } = {
    id,
    group,
    x: row[1],
    z: row[2],
    y: row[3],
  };
  return attachGeometry(point, index);
}

test('the secret door keeps its walk target below the visibility checkpoint', () => {
  const door = marker(181506, 4);
  assert.deepEqual([door.x, door.z, door.y], [163.5, 170.5, 0]);
  assert.deepEqual(door.anchor, { x: 163.5, z: 170.5, y: 1 });
  assert.deepEqual(markerQuery([door])(door, 1, 0, false), [door]);
  // The raised rope endpoint has no box. Rebuilding a marker must not
  // leave a clickable wall outline from its previous selection.
  const rope = marker(204583, 5);
  assert.equal(rope.y, 8);
  assert.ok(door.boxes);
  rope.boxes = door.boxes;
  attachGeometry(rope, index);
  assert.equal(rope.boxes, undefined);
});

class Contour {
  rings: number[][] = [];
  current: number[] = [];
  moveTo(x: number, y: number) {
    this.current = [x, y];
  }
  lineTo(x: number, y: number) {
    this.current.push(x, y);
  }
  closePath() {
    this.rings.push(this.current);
  }
}

test('the selected wall outline matches its width and height, not its floor footprint', () => {
  vi.stubGlobal('Path2D', Contour);
  const g = rasterContext(400, 400);
  const { group, boxes } = marker(181506, 4);
  assert.ok(boxes);
  const color = '#54abed';
  const fill = vi.spyOn(g, 'fill'),
    stroke = vi.spyOn(g, 'stroke'),
    dash = vi.spyOn(g, 'setLineDash');
  const save = vi.spyOn(g, 'save'),
    restore = vi.spyOn(g, 'restore');
  // Box corners are X,Y,Z, unlike the X,Z,Y catalog rows.
  const shape = outline(
    g,
    { group, boxes, color },
    (x, y) => [Math.round((x - 162) * 100), Math.round((4 - y) * 100)],
    true,
  );
  assert.ok(shape instanceof Contour);
  assert.deepEqual(shape.rings, [[29, 76, 268, 76, 268, 379, 29, 379]]);
  assert.equal(fill.mock.calls[0]?.[0], shape);
  assert.equal(stroke.mock.calls[0]?.[0], shape);
  assert.equal(save.mock.calls.length, 1);
  assert.equal(restore.mock.calls.length, 1);
  assert.equal(dash.mock.calls.length, 0);
  assert.equal(g.strokeStyle, color);
  assert.equal(g.fillStyle, color);
});

test('only the trigger gets a dashed extent and a box crossing the near plane has no hit path', () => {
  vi.stubGlobal('Path2D', Contour);
  const g = rasterContext(400, 400);
  const { group, boxes } = marker(178790, 23);
  assert.ok(boxes);
  const zone = { group, boxes, color: '#e8b23f' };
  const fill = vi.spyOn(g, 'fill'),
    stroke = vi.spyOn(g, 'stroke'),
    dash = vi.spyOn(g, 'setLineDash');
  assert.equal(
    outline(g, zone, (x, y, z) => (z < 194 ? null : [x, y]), false),
    null,
  );
  assert.equal(fill.mock.calls.length, 0);
  assert.equal(stroke.mock.calls.length, 0);
  assert.equal(dash.mock.calls.length, 0);
  const path = outline(g, zone, (x, _y, z) => [x, z], false);
  assert.ok(path instanceof Contour);
  assert.deepEqual(path.rings, [[245.92, 192.44, 249.92, 192.44, 249.92, 196.44, 245.92, 196.44]]);
  assert.deepEqual(dash.mock.calls, [[[6, 4]]]);
});

test('the tier II coffin keeps separate contours when only part of the lid is in view', () => {
  vi.stubGlobal('Path2D', Contour);
  const boxes = entry(scenes, 1).boxes[364682];
  assert.ok(boxes);
  const stone = { group: 21, boxes, color: '#cba765' };
  const g = rasterContext(400, 400);
  const full = outline(g, stone, (x, _y, z) => [x, z], true);
  const visible = outline(g, stone, (x, _y, z) => (x < 208.5 ? null : [x, z]), true);
  assert.ok(full instanceof Contour && visible instanceof Contour);
  assert.equal(full.rings.length, 3);
  assert.deepEqual(visible.rings, full.rings.slice(1));
});

test('a shared transform uses the quest action for links but focus still requires the correct group and ID type', () => {
  const action = marker(280260, 10),
    door = marker(280260, 12);
  const query = markerQuery([door, action]);
  assert.deepEqual(query(door, 2, 1, false, null, action), [action, door]);
  assert.deepEqual(query(door, 2, 1, false, null, { group: 10, id: '280260' }), [door, action]);
  assert.deepEqual(query(door, 2, 1, false, null, { group: 4, id: 280260 }), [door, action]);
  for (const candidates of [rows, [...rows].reverse()]) {
    const links = indexInteractions(first, candidates).links.get(318620);
    assert.ok(links?.some((link) => link.row[9] === 280260 && link.row[0] === 10));
  }
  assert.throws(
    () => indexInteractions({ ...first, links: [['280260', 'requires', 318620]] }, rows),
    /Missing interaction target 280260/,
  );
});

test('a two-way rope has one button each way, with the signed rise and the correct destination', () => {
  class Button extends Control {
    title = '';
  }
  vi.stubGlobal('document', { createElement: () => new Button() });
  const host = document.createElement('div');
  const { compass } = ru;
  const tr = (value: string) => {
    const label = ru[value as keyof typeof ru];
    return typeof label === 'string' ? label : value;
  };
  const m = ru[' m'];
  const visits: Row[] = [];
  const visit = (row: Row) => visits.push(row);
  for (const [from, to, label] of [
    [204583, 210815, `${compass[2]} · 39.2${m} · ↓ 8.0${m}`],
    [210815, 204583, `${compass[6]} · 39.2${m} · ↑ 8.0${m}`],
  ] as const) {
    const start = rows.find((r) => r[9] === from),
      end = rows.find((r) => r[9] === to);
    assert.ok(start && end);
    linkButtons(host, start, index.links.get(from) ?? [], tr, compass, visit);
    assert.equal(host.children.length, 1);
    const button = entry(host.children, 0);
    assert.ok(button instanceof Button);
    assert.equal(button.type, 'button');
    assert.equal(button.title, ru['Straight-line distance and height difference']);
    assert.equal(button.textContent, ru['Leads to'] + ' · ' + end[4] + ' · ' + label);
    button.click();
    assert.equal(visits.at(-1), end);
  }
  linkButtons(host, undefined, index.links.get(204583) ?? [], tr, compass, visit);
  assert.equal(host.children.length, 0);
  assert.equal(visits.length, 2);
});
