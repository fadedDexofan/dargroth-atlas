import type { CameraRunner } from './probe.js';
import type * as ReliefGPU from '../src/relief-gpu.js';
export const measureWheel = async ([id, frames]: [string, number]) => {
  const canvas = document.getElementById(id === 'exLabels' ? 'exScene' : id);
  if (!canvas) throw Error('Missing ' + id);
  const host: Window & { onDraw?: ((key: string, backend: string, pose: unknown) => void) | null } = window;
  const readHeap = () => {
    if (!('memory' in performance)) throw Error('Chromium heap metrics unavailable');
    const memory = performance.memory;
    if (
      !memory ||
      typeof memory !== 'object' ||
      !('usedJSHeapSize' in memory) ||
      typeof memory.usedJSHeapSize !== 'number'
    )
      throw Error('Missing Chromium heap size');
    return memory.usedJSHeapSize;
  };
  const box = canvas.getBoundingClientRect();
  const samples: [number, number][] = [],
    poses = new Set<string>();
  let renderer: string | undefined,
    last = 0,
    peak = 0;
  for (let i = 0; i < frames + 2; i++) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('No draw ' + id + ' step ' + i)), 60000);
      const start = performance.now();
      host.onDraw = (key, backend, pose) => {
        if (key !== id) return;
        const now = performance.now();
        host.onDraw = null;
        clearTimeout(timer);
        renderer = backend;
        peak = Math.max(peak, readHeap());
        poses.add(JSON.stringify(pose));
        if (i >= 2) samples.push([now - last, now - start]);
        last = now;
        resolve();
      };
      canvas.dispatchEvent(
        new WheelEvent('wheel', {
          deltaY: i % 8 < 4 ? -60 : 60,
          bubbles: true,
          cancelable: true,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2,
        }),
      );
    });
  }
  if (poses.size < 2) throw Error('Static view ' + id);
  return { renderer, peak, samples };
};

export const enableLayers = async () => {
  const { enabled } = await import('./src/ui.js');
  for (let j = 0; j < 24; j++) enabled.add(j);
  const groups = document.getElementById('groups');
  if (!groups) throw Error('Missing layer controls');
  groups.dispatchEvent(new Event('change'));
};

export const streamRelief = async (name: 'reference' | 'relief-gpu') => {
  const { data, terrainMask, surveys, interiors, containers, loadBacking, routes } = await import('./src/catalog.js');
  const { schematic } = await import('./src/surface.js');
  function renderer(module: unknown): module is Pick<typeof ReliefGPU, 'createReliefGPU'> {
    return (
      !!module &&
      typeof module === 'object' &&
      'createReliefGPU' in module &&
      typeof module.createReliefGPU === 'function'
    );
  }
  const module: unknown = await import('./src/' + name + '.js');
  if (!renderer(module)) throw Error('Missing renderer ' + name);
  const { createReliefGPU } = module;
  const gpu = createReliefGPU(() => {}, true);
  if (!gpu) throw Error('WebGL 2 unavailable');
  const gl = gpu.canvas.getContext('webgl2');
  if (!gl) throw Error('Missing WebGL 2 context');
  let stats: {
    tier: number;
    mode: string;
    tris: number;
    uploads: number;
    bytes: number;
    indexed: number;
    direct: number;
    hash: number[];
    hits: unknown[];
  };
  const buffer = gl.bufferSubData.bind(gl),
    indexed = gl.drawElements.bind(gl),
    direct = gl.drawArrays.bind(gl);
  gl.bufferSubData = (target, offset, source, start?: number, length?: number) => {
    if (target === gl.ELEMENT_ARRAY_BUFFER) {
      if (!('BYTES_PER_ELEMENT' in source && typeof source.BYTES_PER_ELEMENT === 'number'))
        throw Error('Expected index array');
      const unit = source.BYTES_PER_ELEMENT;
      stats.uploads++;
      stats.bytes += (length || source.byteLength / unit - (start ?? 0)) * unit;
    }
    if (start === undefined) buffer(target, offset, source);
    else if (ArrayBuffer.isView(source)) buffer(target, offset, source, start, length);
    else throw Error('Expected buffer view');
  };
  gl.drawElements = (...args) => {
    stats.indexed++;
    stats.tris += args[1] / 3;
    indexed(...args);
  };
  gl.drawArrays = (...args) => {
    if (gl.isEnabled(gl.DEPTH_TEST)) {
      stats.direct++;
      stats.tris += args[2] / 3;
    }
    direct(...args);
  };
  const outcomes = [];
  const pixels = new Uint8Array(384 * 240 * 4);
  for (let i = 0; i < 4; i++) {
    const points = data[i],
      mask = terrainMask[i],
      survey = surveys[i],
      room = interiors[i],
      boxes = containers[i],
      route = routes[i]?.[0];
    if (!points || !mask || !survey || !room || !boxes || !route)
      throw Error('Missing relief data for tier ' + (i + 1));
    const model = schematic(points, mask, survey, room.props, boxes, await loadBacking(i));
    const [x0, y0] = route;
    for (const mode of ['pan', 'rotate', 'layers', 'idle', 'zoom']) {
      stats = { tier: i + 1, mode, tris: 0, uploads: 0, bytes: 0, indexed: 0, direct: 0, hash: [], hits: [] };
      for (let f = 0; f < 12; f++) {
        const yaw = -0.72 + (mode === 'rotate' ? f * 0.03 : 0),
          pitch = 0.8;
        const view = {
          X: 192,
          Y: 120,
          ox: x0 + (mode === 'idle' ? 0 : f * 0.31),
          oy: y0 + (mode === 'idle' ? 0 : f * 0.2),
          scale: mode === 'zoom' ? 2 * Math.pow(1.4, f) : 11,
          stretch: 1.5,
          cos: Math.cos(yaw),
          sin: Math.sin(yaw),
          tilt: Math.sin(pitch),
          rise: Math.cos(pitch),
        };
        const pick = gpu.draw(model, view, mode === 'layers' && f >= 6 ? 0 : 10, mode !== 'layers', true);
        gl.readPixels(0, 0, 384, 240, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let h = 0;
        for (const value of pixels) h = Math.imul(h ^ value, 16777619);
        stats.hash.push(h);
        const x = 65 + f * 22,
          y = 48 + f * 9;
        stats.hits.push([pick(x, y), pick.container(x, y)]);
        if (gl.getError()) throw Error('GL error');
      }
      outcomes.push(stats);
    }
  }
  gpu.release();
  return outcomes;
};

export const clock = () => performance.now();

declare const runBench: CameraRunner;
export const runCamera = (args: Parameters<typeof runBench>) => runBench(...args);
