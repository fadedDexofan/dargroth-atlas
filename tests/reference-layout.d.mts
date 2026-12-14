// Independently maintained linear oracle shared with bench/layout.mjs.
// Only the differential test adds connector visibility to its result.
export function layoutPoints<R extends [number, number, number, number, ...unknown[]]>(
  rows: R[],
  project: (x: number, z: number, height: number) => [number, number],
  width: number,
  height: number,
  reserved?: [number, number][],
  zoom?: number,
  blocked?: (x: number, y: number) => boolean,
): { x: number; y: number; u: number; v: number; rows: R[]; connector?: boolean }[];
