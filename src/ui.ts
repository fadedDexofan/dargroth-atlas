import type { AtlasState, Hero, Point } from '../types/atlas.js';
import type { Control } from '../types/controls.js';
import { webLive } from './bridge.js';
import { routes, standalone } from './catalog.js';

export type { Hero };

const atlasState: AtlasState = {
  tier: 0,
  width: 0,
  height: 0,
  offsetX: 0,
  offsetY: 0,
  zoom: 0,
  angle: 0,
  paths: [],
  pin: false,
  notes: [],
  dirty: false,
  veil: false,
  fitMode: 1,
  storageAvailable: true,
  pressPoint: null,
  live: null,
  profile: 'offline',
  track: [],
  lastFrame: -1,
  lastAdvance: 0,
  automatic: {},
  lastEvent: '',
  lastSave: 0,
  plan: null,
  manual: null,
  goals: [],
  bookWishes: [],
  targets: {},
  renderProgress: () => {},
  step: 0,
  oldTier: -1,
  done: {},
  spots: [],
  bins: [],
  beacon: null,
};

function $<K extends string>(id: K): Control<K> {
  return document.getElementById(id) as Control<K>;
}

const c = $('map');
const g = c.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;

const fingers: Map<number, Point> = new Map();

const dist = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const originalRoutes = routes.map((a) => a.slice()),
  defaults = originalRoutes.map((a) => a.map((_, j) => j));

export const className = (key: string) =>
  Array.from($('classPick').options).find((e) => e.value === key)?.textContent || key;
const planClass = () => (standalone ? $('classPick').value : atlasState.live?.progress?.class);
const rr = $('route');

const key = (j: number) => atlasState.tier + '_' + (atlasState.plan?.[atlasState.tier]?.[j] ?? j);

const cycle: Record<string, number> = {};
const enabled = new Set([0, 2, 3, 10]),
  panel = document.querySelector('aside') as HTMLElement,
  info = $('info');

export {
  atlasState,
  $,
  g,
  enabled,
  c,
  fingers,
  dist,
  key,
  standalone,
  rr,
  info,
  panel,
  defaults,
  originalRoutes,
  planClass,
  cycle,
};

// GitHub Pages projects on one account share a localStorage origin.
export const prefix =
  !standalone && !webLive
    ? ''
    : 'dargroth:' + new URL('../', import.meta.url).pathname + (webLive ? ':live:' : ':');

export const profileStorage = () => (webLive ? sessionStorage : localStorage);
