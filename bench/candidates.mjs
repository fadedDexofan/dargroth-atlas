// Isolate the explorer's CPU selection stage from rasterization and streaming.
// Keep the pre-index scan as a differential oracle (45646cf, explore.js).
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { lightPoint } from '../docs/src/map-layers.js';

function scan(points) {
  return (p, radius, cut, wide, goal, destination, live, waypoint) => {
    let items = live ? [live, ...points] : points;
    if (waypoint) items = [waypoint, ...items];
    const distance = (a) => Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z);
    const focused = (a) => a.group != null && a.group === destination?.group && a.id === destination.id;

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

const read = (name) =>
  JSON.parse(readFileSync(new URL('../docs/data/v0.4/' + name + '.json', import.meta.url)));
const { poi, routes } = read('places');
const scenes = read('interactions');
const loot = read('interiors');
const lights = read('lights');

export function cases(tier, select) {
  const rows = [
    ...poi[tier],
    ...loot[tier].items,
    ...lights[tier].map((r) => lightPoint(r, (x) => x)),
    ...scenes[tier].points,
  ].sort((a, b) => b[0] - a[0]);
  const steps = routes[tier].map(([x, z], step) => ({ x, y: 0, z, step }));
  const points = [...steps, ...rows.map(([group, x, z, y, , , , , , id]) => ({ group, x, z, y, id }))];
  const expected = scan(points);
  const actual = select(points, steps);
  const queries = Array.from({ length: 600 }, (_, i) => {
    const pivot = points[(i * 67) % points.length];
    const p = { x: pivot.x + Math.sin(i) * 4, y: pivot.y, z: pivot.z + Math.cos(i) * 4 };
    const live = i % 3 ? null : { ...p, hero: true };
    const waypoint = i % 7 ? null : { ...p, group: 4, id: -1 };

    return [
      p,
      i % 4 === 0 ? 1.65 * (3 + (i % 41)) : 18,
      i % 2 ? 70 : p.y + 2.15,
      i % 11 === 0,
      steps[0],
      waypoint || pivot,
      live,
      waypoint,
    ];
  });
  for (const args of queries) assert.deepEqual(actual(...args), expected(...args));

  return { actual, expected, queries, count: points.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { markerQuery } = await import('../docs/src/interactions.js');
  const reports = [];
  for (let tier = 0; tier < 4; tier++) {
    const { actual, expected, queries, count } = cases(tier, markerQuery);
    const times = [[], []];
    const selectors = [expected, actual];
    for (let run = -2; run < 7; run++) {
      for (const k of run % 2 ? [0, 1] : [1, 0]) {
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
