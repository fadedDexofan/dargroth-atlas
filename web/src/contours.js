import { nests } from './foundations.js';

/**
 * @typedef {import('./viewport.js').Bounds} Bounds
 * @typedef {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} Context
 * @typedef {Path2D | ((view: Bounds) => Path2D)} Layer
 */
/** @param {number[][]} rings */
export function outlinesPath(rings) {
  const path = new Path2D();

  for (const points of rings) {
    path.moveTo(points[0] / 100, points[1] / 100);
    for (let j = 2; j < points.length; j += 2) path.lineTo(points[j] / 100, points[j + 1] / 100);
    path.closePath();
  }

  return path;
}

/**
 * @param {number} tier
 * @param {number[][][]} sections
 * @param {(rings: number[][]) => Layer} [create]
 */
export function planDetails(tier, sections, create = outlinesPath) {
  const [rocks, peaks, pockets] = sections.map(create);
  const silk = new Path2D();
  const folds = new Path2D();

  if (tier === 1) {
    for (const [x, z, u, v] of nests) {
      // Match the irregular mound in the 3D reconstruction.
      /**
       * @param {number} depth
       * @param {number} side
       * @returns {[number, number]}
       */
      const at = (depth, side) => [x - depth * u + side * v, z - depth * v - side * u];
      const centre = at(3.8, 0);
      for (let ring = 1; ring <= 4; ring++) {
        const path = ring === 4 ? silk : folds;
        for (let j = 0; j < 36; j++) {
          const angle = (j * Math.PI) / 18;
          const r = ring / 4;
          const ripple = 0.16 * Math.sin(7 * angle + 5 * r) + 0.1 * Math.cos(4 * angle - 8 * r);
          const edge = at(
            3.8 + (3.4 + ripple) * r * Math.cos(angle),
            (2.25 + ripple) * r * Math.sin(angle),
          );
          if (!j) path.moveTo(...edge);
          else path.lineTo(...edge);
          if (j % 3 === 0 && ring === 4) {
            folds.moveTo(...centre);
            folds.lineTo(...edge);
          }
        }

        path.closePath();
      }
    }
  }

  return { rocks, peaks, pockets, silk, folds };
}

/**
 * @param {Context} g
 * @param {ReturnType<typeof planDetails>} detail
 * @param {number} zoom
 * @param {boolean} [mini]
 * @param {Bounds} [view]
 */
export function paintContours(g, detail, zoom, mini = false, view) {
  const { silk, folds } = detail;

  /** @param {Layer} layer */
  function pathFor(layer) {
    if (typeof layer !== 'function') return layer;
    if (!view) throw Error('Missing contour bounds');

    return layer(view);
  }

  const rocks = pathFor(detail.rocks);
  const peaks = pathFor(detail.peaks);
  const pockets = pathFor(detail.pockets);
  g.save();
  g.lineJoin = 'round';

  /**
   * @param {Path2D} path
   * @param {string} fill
   * @param {string} edge
   * @param {number} width
   */
  function face(path, fill, edge, width) {
    g.fillStyle = fill;
    g.fill(path, 'evenodd');
    g.lineWidth = width;
    g.strokeStyle = edge;
    g.stroke(path);
  }

  // An enclosed cavity is drawn recessed, never in the walkable floor colour.
  face(pockets, mini ? '#364547' : '#97866e', '#514937', 0.1);
  if (!mini && zoom >= 6) {
    g.save();
    g.translate(0.18, 0.25);
    g.strokeStyle = '#30281e40';
    g.lineWidth = 0.43;
    g.stroke(rocks);
    g.restore();
  }

  face(silk, mini ? '#877561' : '#857f71', '#544f47', 0.13);
  if (!mini && zoom >= 6) {
    g.strokeStyle = '#fff0d6bd';
    g.lineWidth = 0.055;
    g.stroke(folds);
  }

  face(rocks, mini ? '#253939' : '#66665a', '#283536', 0.13);
  if (!mini && zoom >= 4) face(peaks, '#868271', '#b2a68a', 0.058);
  g.restore();
}
