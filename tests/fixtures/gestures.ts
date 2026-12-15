// The regression only dispatches a touchend. No pointer or route callbacks run.
export const c = new EventTarget();
export const $ = () => ({});

const unused = undefined;
export {
  unused as atlasState,
  unused as fingers,
  unused as dist,
  unused as translate,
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
