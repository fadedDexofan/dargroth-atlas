import type { Pixel } from '#atlas/comparison';
import type { Row } from '#atlas/map-layers';

// Stop only after pick() stores its selected row. The test exercises the real
// hit order and the distance to every badge without painting the detail card.
export const selected = new Error('stop before rendering the selection card');
export const standalone = true;
export const areaHits = [];
export const panel = { classList: { add() {} } };
export const info = {
  replaceChildren() {
    throw selected;
  },
};
export const $ = () => ({ checked: true });
export const enabled = new Set([1, 10]);
export const atlasState: {
  tier: number;
  zoom: number;
  pressPoint: Pixel;
  bins: { u: number; v: number; rows: Row[] }[];
  inspected?: Row;
} = { tier: 0, zoom: 5, pressPoint: [0, 0], bins: [] };
export const dist = ([u, v]: Pixel, [x, y]: Pixel) => Math.hypot(u - x, v - y);
export const project = (x: number, y: number): Pixel => [x, y];
export { layerSets, linkButtons, outline, sceneLayers } from '#atlas/interactions';
export const layerNames = [];
export const poi: Row[][] = [[]];
export const groupAvailable = () => true;

const unused = undefined;
export {
  unused as translate,
  unused as compass,
  unused as cycle,
  unused as g,
  unused as rr,
  unused as draw,
  unused as build,
  unused as focus,
  unused as routeUI,
  unused as groups,
  unused as pointInfo,
  unused as poiRevision,
  unused as linkedPoints,
  unused as interactionIndex,
};
