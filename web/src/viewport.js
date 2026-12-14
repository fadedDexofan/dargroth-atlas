/** @typedef {{left: number, top: number, right: number, bottom: number}} Bounds */

// Cull whole rings only. Removing an edge or breaking a compound fill across
// draw calls would change winding and turn holes into solid floors.
/**
 * @param {ArrayLike<number>} points
 */
export function ringBounds(points) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i] / 100,
      y = points[i + 1] / 100;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }

  return { left, right, top, bottom };
}

/**
 * @param {Bounds} a
 * @param {Bounds} b
 */
export function intersects(a, b) {
  return a.right >= b.left && a.left <= b.right && a.top <= b.bottom && a.bottom >= b.top;
}

/**
 * @param {ReadonlyArray<readonly [number, number]>} corners
 * @param {number} zoom
 */
export function windowBounds(corners, zoom) {
  // Cover the largest stroke, translated shadows and screen-space antialiasing.
  const pad = 2 + 4 / zoom;
  const xs = corners.map((p) => p[0]),
    ys = corners.map((p) => p[1]);

  return {
    left: Math.min(...xs) - pad,
    right: Math.max(...xs) + pad,
    top: Math.min(...ys) - pad,
    bottom: Math.max(...ys) + pad,
  };
}

/**
 * @param {ReadonlyArray<ArrayLike<number>>} rings
 */
export function ringLayer(rings) {
  const entries = rings.map((r) => {
    const path = new Path2D();
    path.moveTo(r[0] / 100, r[1] / 100);
    for (let i = 2; i < r.length; i += 2) path.lineTo(r[i] / 100, r[i + 1] / 100);
    path.closePath();

    return { ...ringBounds(r), path };
  });
  /** @type {Path2D | undefined} */
  let last;
  /** @type {Bounds} */
  let area;

  return (/** @type {Bounds} */ view) => {
    if (
      last &&
      area.left <= view.left &&
      area.right >= view.right &&
      area.top <= view.top &&
      area.bottom >= view.bottom
    )
      return last;
    area = {
      left: view.left - 10,
      right: view.right + 10,
      top: view.top - 10,
      bottom: view.bottom + 10,
    };
    last = new Path2D();
    for (const entry of entries) if (intersects(area, entry)) last.addPath(entry.path);

    return last;
  };
}

// Reproject one overscanned floor during a gesture. Never use a partial tile.
/**
 * @param {{x:number,y:number,zoom:number,width:number,height:number,pad:number}} snapshot
 * @param {number} x
 * @param {number} y
 * @param {number} zoom
 */
export function previewTransform(snapshot, x, y, zoom) {
  const { width, height, pad } = snapshot;
  const scale = zoom / snapshot.zoom;
  const dx = x - (snapshot.x + pad) * scale;
  const dy = y - (snapshot.y + pad) * scale;
  if (
    scale > 1.5 ||
    dx > 0 ||
    dy > 0 ||
    dx + (width + 2 * pad) * scale < width ||
    dy + (height + 2 * pad) * scale < height
  )
    return null;

  return { x: dx, y: dy, scale };
}
