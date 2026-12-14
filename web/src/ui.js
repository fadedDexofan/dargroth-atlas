import { webLive } from './bridge.js';
import { routes, standalone } from './catalog.js';

const atlasState = {
  tier: 0,
  width: null,
  height: null,
  offsetX: null,
  offsetY: null,
  zoom: null,
  angle: 0,
  paths: [],
  pin: false,
  notes: [],
  dirty: false,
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
const $ = (id) => document.getElementById(id),
  c = $('map'),
  g = c.getContext('2d', { alpha: false });
const fingers = new Map(),
  dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const originalRoutes = routes.map((a) => a.slice()),
  defaults = originalRoutes.map((a) => a.map((_, j) => j));

export const className = (key) =>
  Array.from($('classPick').options).find((e) => e.value === key)?.textContent || key;
const planClass = () => (standalone ? $('classPick').value : atlasState.live?.progress?.class);
const rr = $('route'),
  key = (j) => atlasState.tier + '_' + (atlasState.plan?.[atlasState.tier]?.[j] ?? j);
const cycle = {};
const enabled = new Set([0, 2, 3, 10]),
  panel = document.querySelector('aside'),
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
