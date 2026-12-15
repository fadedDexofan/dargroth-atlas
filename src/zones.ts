import type { Pixel } from './comparison.js';
import type { Row } from './map-layers.js';
import { entry } from './entry.js';
import { restMode, type indexInteractions } from './interactions.js';

type ZoneData = { rooms: Record<string, number[]>; secrets: number[][]; curses: [number, number, number][] };
type Area = 'water' | 'rest' | 'risk' | 'curses' | 'secrets';

function coordinates(row: unknown, size: number): row is number[] {
  return Array.isArray(row) && row.length === size && row.every(Number.isFinite);
}

function ring(row: unknown): row is number[] {
  return Array.isArray(row) && row.length >= 6 && row.length % 2 === 0 && row.every(Number.isFinite);
}

export function validZones(value: unknown): value is ZoneData[] {
  return (
    Array.isArray(value) &&
    value.length === 4 &&
    value.every(
      (data: unknown) =>
        !!data &&
        typeof data === 'object' &&
        'rooms' in data &&
        !!data.rooms &&
        typeof data.rooms === 'object' &&
        !Array.isArray(data.rooms) &&
        Object.values(data.rooms).every(ring) &&
        'secrets' in data &&
        Array.isArray(data.secrets) &&
        data.secrets.every(ring) &&
        'curses' in data &&
        Array.isArray(data.curses) &&
        data.curses.every((row: unknown) => coordinates(row, 3)),
    )
  );
}

export function areas(data: ZoneData, points: Row[], index: ReturnType<typeof indexInteractions>) {
  // Equal floor edges are shared by adjacent tiles. Drawing them would divide
  // one room into several apparent compartments. Keep the actual tile union.
  const borders = new Map<string, [number, number, number, number]>();
  for (const tile of data.secrets) {
    for (let i = 0; i < tile.length; i += 2) {
      const j = (i + 2) % tile.length;
      const x = entry(tile, i),
        z = entry(tile, i + 1),
        u = entry(tile, j),
        v = entry(tile, j + 1);
      const key = x < u || (x === u && z < v) ? [x, z, u, v] : [u, v, x, z];
      const id = key.join(',');
      if (!borders.delete(id)) borders.set(id, [x, z, u, v]);
    }
  }

  const beds = [];
  for (const row of points) {
    const mode = restMode(row, index.links.get(row[9]) ?? [], index.unsafeRest);
    if (!mode) continue;
    const room = data.rooms[row[9]];
    beds.push({ row, mode, room, roomKey: room?.join(',') });
  }
  return {
    beds,
    taps: points
      .filter((row) => row[7] === 'ReservoirTapAction' && row[6])
      .map((row) => ({ row, anchor: index.anchors[row[9]] })),
    secrets: data.secrets,
    borders: [...borders.values()],
    curses: data.curses,
  };
}

export const activeAreas = new Set<Area>();

export type AreaHit = { x: number; y: number; radius: number; row: Row };

export function paintAreas(
  ctx: CanvasRenderingContext2D,
  scene: ReturnType<typeof areas>,
  project: (x: number, z: number, y: number) => Pixel,
  filter: number,
  cut: number,
  zoom: number,
) {
  const hits: AreaHit[] = [];
  if (!activeAreas.size) return hits;
  function shown(y: number) {
    return y <= cut && (!filter || filter === (y < -1.6 ? 2 : y > 1.6 ? 3 : 1));
  }
  ctx.save();
  ctx.lineJoin = 'round';
  function trace(ring: number[]) {
    for (let i = 0; i < ring.length; i += 2) {
      const p = project(entry(ring, i) / 100, entry(ring, i + 1) / 100, 0);
      if (i === 0) ctx.moveTo(...p);
      else ctx.lineTo(...p);
    }
    ctx.closePath();
  }
  function outline(edge: string, dashed: boolean) {
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = edge;
    if (dashed) ctx.setLineDash([4, 3]);
    ctx.stroke();
    if (dashed) ctx.setLineDash([]);
  }
  if (activeAreas.has('secrets') && shown(0)) {
    ctx.beginPath();
    for (const tile of scene.secrets) trace(tile);
    ctx.fillStyle = '#a051cb88';
    ctx.fill('evenodd');
    ctx.beginPath();
    for (const [x, z, u, v] of scene.borders) {
      ctx.moveTo(...project(x / 100, z / 100, 0));
      ctx.lineTo(...project(u / 100, v / 100, 0));
    }
    outline('#612f87', true);
  }
  const drawn = new Set<string>();
  for (const { mode, row, room, roomKey } of scene.beds) {
    const safe = mode === 'doors';
    if (!activeAreas.has(safe ? 'rest' : 'risk') || !shown(row[3])) continue;
    if (room && roomKey && shown(0) && !drawn.has(roomKey)) {
      ctx.beginPath();
      trace(room);
      ctx.fillStyle = safe ? '#18b18480' : '#ec663a75';
      ctx.fill();
      outline(safe ? '#095c4c' : '#923821', !safe);
      drawn.add(roomKey);
    }
    const [x, y] = project(row[1], row[2], row[3]);
    const r = Math.min(21, Math.max(9, zoom * 1.2));
    ctx.beginPath();
    hits.push({ x, y, radius: Math.max(15, r), row });
    if (safe) ctx.arc(x, y, r, 0, Math.PI * 2);
    else {
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y + r * 0.8);
      ctx.lineTo(x - r, y + r * 0.8);
      ctx.closePath();
    }
    ctx.fillStyle = safe ? '#0bb88899' : '#ff775baa';
    ctx.fill();
    ctx.strokeStyle = '#112226';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = safe ? '#70f4cb' : '#ff9774';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  if (activeAreas.has('water')) {
    for (const { row, anchor } of scene.taps) {
      const [u, v, h] = anchor ?? [row[1], row[2], row[3]];
      if (!shown(h)) continue;
      const [x, y] = project(u, v, h);
      hits.push({ x, y, radius: 15, row });
      ctx.beginPath();
      ctx.moveTo(x, y - 11);
      ctx.bezierCurveTo(x - 28, y + 18, x + 28, y + 18, x, y - 11);
      ctx.fillStyle = '#156db4';
      ctx.fill();
      ctx.strokeStyle = '#0c202c';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#95e8ff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  // CursedLocation exports identify centres only. A cross has no implied radius.
  if (activeAreas.has('curses')) {
    ctx.beginPath();
    for (const [u, v, h] of scene.curses) {
      if (!shown(h)) continue;
      const [x, y] = project(u, v, h);
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
    }
    ctx.strokeStyle = '#271911';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#ff806b';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.restore();
  return hits;
}
