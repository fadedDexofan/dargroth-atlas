// Independent linear placement oracle for differential tests.
type Bin<R> = { x: number; y: number; u: number; v: number; rows: R[]; connector?: boolean };

export function layoutPoints<R extends [number, number, number, number, ...unknown[]]>(
  rows: R[],
  project: (x: number, z: number, height: number) => [number, number],
  width: number,
  height: number,
  reserved: [number, number][] = [],
  zoom = 0,
  blocked: (x: number, y: number) => boolean = () => false,
) {
  const bins: Bin<R>[] = [];
  for (const row of rows) {
    const [x, y] = project(row[1], row[2], row[3]);
    if (x < 0 || x > width || y < 0 || y > height) continue;
    const near = bins.find((b) => Math.hypot(b.x - x, b.y - y) < 25);
    if (near) {
      near.rows.push(row);
      continue;
    }

    // Keep the body of a container visible at room scale.
    const offset = row[0] === 7 && zoom >= 12 ? Math.min(44, 18 + zoom * 0.55) : 0;
    let u = x,
      v = y - offset;
    for (let i = 0; i < 32; i++) {
      if (
        !blocked(u, v) &&
        u >= 12 &&
        v >= 12 &&
        u < width - 12 &&
        v < height - 12 &&
        !reserved.some(([p, q]) => Math.hypot(p - u, q - v) < 30) &&
        !bins.some((b) => Math.hypot(b.u - u, b.v - v) < 27)
      )
        break;
      const r = Math.max(30, offset) + Math.floor(i / 10) * 16;
      u = x + r * Math.cos(i * 2.4);
      v = y + r * Math.sin(i * 2.4);
    }

    if (
      blocked(u, v) ||
      reserved.some(([p, q]) => Math.hypot(p - u, q - v) < 30) ||
      u < 12 ||
      v < 12 ||
      u > width - 12 ||
      v > height - 12
    ) {
      // After all attempts, a visible point may join a neighboring group.
      if (!blocked(x, y) && x >= 12 && y >= 12 && x <= width - 12 && y <= height - 12)
        (
          bins.find((b) => Math.hypot(b.u - x, b.v - y) < 32) ?? bins.find((b) => Math.hypot(b.u - x, b.v - y) < 80)
        )?.rows.push(row);
      continue;
    }

    const conflict = bins.find((b) => Math.hypot(b.u - u, b.v - v) < 24);
    if (conflict) {
      conflict.rows.push(row);
      continue;
    }

    bins.push({ x, y, u, v, rows: [row] });
  }

  return bins;
}
