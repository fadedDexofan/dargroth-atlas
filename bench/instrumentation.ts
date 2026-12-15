// These probes run inside the instrumented module. The harness matches each
// insertion point exactly and renames the original function before wrapping it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { schematic } from '../src/surface.js';
import type { recordFrame } from '../src/frame-stats.js';
import type { createReliefGPU } from '../src/relief-gpu.js';

declare function originalStage(...args: unknown[]): unknown;
function measuredStage(...args: unknown[]) {
  const start = performance.now();
  try {
    return originalStage(...args);
  } finally {
    const host: Window & { bench?: Record<string, number> | null } = window;
    const log = host.bench;
    if (log) log.measuredStage = (log.measuredStage ?? 0) + performance.now() - start;
  }
}

type Frame = Parameters<typeof recordFrame>;
declare const canvas: Frame[0], backend: Frame[1], pose: Frame[3], drawn: boolean;
function reportDraw() {
  const host: Window & { onDraw?: ((key: string, backend: string, pose: Frame[3]) => void) | null } = window;
  if (drawn) queueMicrotask(() => host.onDraw?.(canvas.id, backend, pose));
}

declare const targets: ReturnType<Window['readTargets']>;
declare const ox: number, oy: number, scale: number, yaw: number, pitch: number;
function attachRelief() {
  window.readTargets = () => targets;
  window.pose = () => [ox, oy, scale, yaw, pitch];
}

declare function paintView(model: ReturnType<typeof schematic>, frameTime: number): void;
function render(model: ReturnType<typeof schematic>, frameTime: number) {
  const start = performance.now();
  paintView(model, frameTime);
  window.sample = [performance.now() - start, targets.length];
  window.firstPaint ??= window.sample[0];
}

declare function renderNotes(): void;
function countNotes() {
  const noteStart = performance.now();
  renderNotes();
  (window.noteCosts ??= []).push(performance.now() - noteStart);
}

declare const lost: Parameters<typeof createReliefGPU>[0];
declare const createReliefGPUHere: typeof createReliefGPU;
function forceGPU() {
  return createReliefGPUHere(lost, true);
}

// Prepare scripts once, before Chromium starts measuring navigation. Never run
// Node or rewrite a response in a timed HTTP request.
function inject(source: string, hook: string, replacement: string) {
  const first = source.indexOf(hook);
  if (first < 0 || first !== source.lastIndexOf(hook)) throw Error('Expected a single hook: ' + hook);
  return source.replace(hook, () => replacement);
}

const stages = {
  'markers.js': ['visible', 'dots'],
  'interiors.js': ['paintPoints'],
  'floor.js': ['paintInteriors'],
  'map.js': ['paint', 'paintFloor'],
  'dungeon.js': ['draw'],
  'explore.js': ['frame'],
};

function instrumentCamera(source: string, names: string[]) {
  for (const name of names) {
    const wrapper = measuredStage
      .toString()
      .replaceAll('measuredStage', name)
      .replace('originalStage', 'timed_' + name);
    source = inject(source, 'function ' + name + '(', wrapper + '\nfunction timed_' + name + '(');
  }
  return source;
}

function instrumentRelief(source: string, backend: string | undefined, badges: boolean) {
  const hook = 'function render(model, frameTime) {';
  source = inject(
    source,
    hook,
    '(' + attachRelief.toString() + ')();' + render.toString() + hook.replace('render', 'paintView'),
  );
  if (badges) {
    const start = 'for (const row of atlasState.notes) {';
    const end = '\n    }\n    const live = atlasState.live;';
    const first = source.indexOf(start),
      last = source.indexOf(end, first);
    if (first < 0 || first !== source.lastIndexOf(start) || last < 0) throw Error('Check the note timing probe');
    const loop = source.slice(first, last);
    const timed = inject(countNotes.toString(), 'renderNotes();', loop);
    source = inject(source, loop, '(' + timed + ')();');
  }
  if (backend === 'auto') return source;
  if (backend !== 'webgl2' && backend !== 'wasm') throw Error('Unknown relief backend');
  const forced = '(' + forceGPU.toString().replace('createReliefGPUHere', 'createReliefGPU') + ')()';
  return inject(source, 'createReliefGPU(lost)', backend === 'webgl2' ? forced : 'null');
}

function prepare(root: string, suite: string, backend?: string, option?: string) {
  const read = (name: string) => readFileSync(join(root, 'src', name), 'utf8');
  if (suite === 'camera') {
    return Object.fromEntries(
      Object.entries(stages).map(([file, names]) => [file, instrumentCamera(read(file), names)]),
    );
  }
  if (suite === 'relief') return { 'relief.js': instrumentRelief(read('relief.js'), backend, option === 'badges') };
  if (suite === 'journey') {
    // recordFrame can precede painting. Sample after the synchronous callback returns.
    const hook = 'export function recordFrame(canvas, backend, now, pose, ready = true, drawn = true) {';
    return { 'frame-stats.js': inject(read('frame-stats.js'), hook, hook + '(' + reportDraw.toString() + ')();') };
  }
  throw Error('Unknown instrumentation suite ' + suite);
}

const [root, suite, backendName, option] = process.argv.slice(2);
if (!root || !suite) throw Error('Expected a site directory and instrumentation suite');
process.stdout.write(JSON.stringify(prepare(root, suite, backendName, option)));
