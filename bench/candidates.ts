import { entry } from '#atlas/entry';
// Isolate the explorer's CPU selection stage from rasterization and streaming.
// Use a full scan to verify priority and clipping independently of the index.
import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { lightPoint } from '#atlas/map-layers';
import { pairOrder, places } from '#tests/geometry-fixture';
import { scenes, lights, poi, loot } from '#tests/marker-fixture';
import type { Marker, Query, markerQuery as selectMarkers } from '#atlas/interactions';

type Point = Marker & { step?: number; hero?: boolean };

function scan(points: Point[]): Query<Point> {
  return (p, radius, cut, wide, goal, destination, live, waypoint) => {
    let items = live ? [live, ...points] : points;
    if (waypoint) items = [waypoint, ...items];
    const distance = (a: Point) => Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z);
    const focused = (a: Point) => a.group != null && a.group === destination?.group && a.id === destination.id;

    return items
      .filter((a) => a.y <= cut && (wide ? a.step != null || a.hero : distance(a) < radius))
      .sort(
        (a, b) =>
          Number(focused(b)) - Number(focused(a)) ||
          Number(b === goal) - Number(a === goal) ||
          distance(a) - distance(b),
      );
  };
}

const { routes } = places();

export function cases(tier: number, select: typeof selectMarkers) {
  const rows = [
    ...entry(poi, tier),
    ...entry(loot, tier).items,
    ...entry(lights, tier).map((r) => lightPoint(r, (x) => x)),
    ...entry(scenes, tier).points,
  ].sort((a, b) => b[0] - a[0]);
  const steps = entry(routes, tier).map(([x, z], step) => ({ x, y: 0, z, step }));
  const points: Point[] = [...steps, ...rows.map(([group, x, z, y, , , , , , id]) => ({ group, x, z, y, id }))];
  const expected = scan(points);
  const actual = select(points, steps);
  const queries = Array.from({ length: 600 }, (_, i): Parameters<Query<Point>> => {
    const pivot = entry(points, (i * 67) % points.length);
    const p = { x: pivot.x + Math.sin(i) * 4, y: pivot.y, z: pivot.z + Math.cos(i) * 4 };
    const live = i % 3 ? null : { ...p, hero: true };
    const waypoint = i % 7 ? null : { ...p, group: 4, id: -1 };

    return [
      p,
      i % 4 === 0 ? 1.65 * (3 + (i % 41)) : 18,
      i % 2 ? 70 : p.y + 2.15,
      i % 11 === 0,
      entry(steps, 0),
      waypoint || pivot,
      live,
      waypoint,
    ];
  });
  for (const args of queries) assert.deepEqual(actual(...args), expected(...args));

  return { actual, expected, queries, count: points.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { markerQuery } = await import('#atlas/interactions');
  const reports = [];
  for (let tier = 0; tier < 4; tier++) {
    const { actual, expected, queries, count } = cases(tier, markerQuery);
    const times: [number[], number[]] = [[], []];
    const selectors = [expected, actual] as const;
    for (let run = -2; run < 7; run++) {
      for (const k of pairOrder(run)) {
        const fn = selectors[k];
        const start = performance.now();
        let sum = 0;
        for (const args of queries) sum += fn(...args).length;
        const dt = performance.now() - start;
        if (run >= 0) times[k].push(dt);
        assert.ok(sum > 0);
      }
    }

    reports.push({
      tier: tier + 1,
      count,
      queries: queries.length,
      referenceMs: times[0],
      candidateMs: times[1],
    });
  }

  console.log(JSON.stringify(reports, null, 2));
}
