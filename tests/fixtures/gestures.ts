import type { Pixel } from '#atlas/comparison';
export { control as $ } from '#tests/fixtures/route';

export const c = new EventTarget();
export const info = { hidden: true, point: null as Pixel | null };
export const spotlight = () => info.point;
export const translate = (text: string) => text;

// A small rectangular tier, with a pending frame so the camera can move without a canvas.
export const atlasState = {
  width: 320,
  height: 308,
  tier: 0,
  angle: 0,
  zoom: 14,
  offsetX: -417,
  offsetY: -195,
  fitMode: 0,
  dirty: true,
};
export const bounds = [[0, 0, 80, 40]];
export const planData = [[[0, 0, 0, 0, 8000, 0, 8000, 4000, 0, 4000]]];

const unused = undefined;
export {
  unused as g,
  unused as enabled,
  unused as zoneLayers,
  unused as contours,
  unused as data,
  unused as terrainMask,
  unused as outlines,
  unused as plans,
  unused as surveys,
  unused as interiors,
  unused as fingers,
  unused as dist,
  unused as build,
  unused as fit,
  unused as zoom,
  unused as world,
  unused as focus,
  unused as draw,
  unused as paint,
  unused as project,
  unused as routeHit,
  unused as pick,
  unused as save,
};
