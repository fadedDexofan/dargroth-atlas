import type { Bounds } from './viewport.js';
import { entry } from './entry.js';
import { nests } from './foundations.js';

export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Layer = Path2D | ((view: Bounds) => Path2D);

export function tracePath(path: Path2D, points: number[]) {
  path.moveTo(entry(points, 0) / 100, entry(points, 1) / 100);
  for (let j = 2; j < points.length; j += 2) path.lineTo(entry(points, j) / 100, entry(points, j + 1) / 100);
}

export function outlinesPath(rings: number[][], path = new Path2D()) {
  for (const points of rings) {
    tracePath(path, points);
    path.closePath();
  }

  return path;
}

export function planDetails(tier: number, sections: number[][][], create: (rings: number[][]) => Layer = outlinesPath) {
  const rocks = create(entry(sections, 0));
  const peaks = create(entry(sections, 1));
  const pockets = create(entry(sections, 2));
  const silk = new Path2D();
  const folds = new Path2D();

  if (tier === 1) {
    for (const [x, z, u, v] of nests) {
      // Match the irregular mound in the 3D reconstruction.
      const at = (depth: number, side: number): [number, number] => [
        x - depth * u + side * v,
        z - depth * v - side * u,
      ];
      const centre = at(3.8, 0);
      for (let ring = 1; ring <= 4; ring++) {
        const path = ring === 4 ? silk : folds;
        for (let j = 0; j < 36; j++) {
          const angle = (j * Math.PI) / 18;
          const r = ring / 4;
          const ripple = 0.16 * Math.sin(7 * angle + 5 * r) + 0.1 * Math.cos(4 * angle - 8 * r);
          const edge = at(3.8 + (3.4 + ripple) * r * Math.cos(angle), (2.25 + ripple) * r * Math.sin(angle));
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

export function paintContours(
  g: Context,
  detail: ReturnType<typeof planDetails>,
  zoom: number,
  mini: boolean = false,
  view?: Bounds,
) {
  const { silk, folds } = detail;

  function pathFor(layer: Layer) {
    if (typeof layer !== 'function') return layer;
    if (!view) throw Error('Missing contour bounds');

    return layer(view);
  }

  const rocks = pathFor(detail.rocks);
  const peaks = pathFor(detail.peaks);
  const pockets = pathFor(detail.pockets);
  g.save();
  g.lineJoin = 'round';

  function face(path: Path2D, fill: string, edge: string, width: number) {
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
