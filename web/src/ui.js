import { webLive } from './bridge.js';
import { routes, standalone } from './catalog.js';

/**
 * @typedef {import('../../types/atlas.js').Hero} Hero
 * @typedef {import('../../types/atlas.js').Point} Point
 * @typedef {import('../../types/atlas.js').AtlasState} AtlasState
 */
/** @type {AtlasState} */
const atlasState = {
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

/**
 * @template {string} K
 * @typedef {import('../../types/controls.js').Control<K>} Control
 */
/**
 * @template {string} K
 * @param {K} id
 * @returns {Control<K>}
 */
function $(id) {
  return /** @type {Control<K>} */ (document.getElementById(id));
}

const c = $('map');
const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { alpha: false }));
/** @type {Map<number,Point>} */
const fingers = new Map();
/** @param {readonly number[]} p @param {readonly number[]} q */
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const originalRoutes = routes.map((a) => a.slice()),
  defaults = originalRoutes.map((a) => a.map((_, j) => j));

/** @param {string} key */
export const className = (key) =>
  Array.from($('classPick').options).find((e) => e.value === key)?.textContent || key;
const planClass = () => (standalone ? $('classPick').value : atlasState.live?.progress?.class);
const rr = $('route');
/** @param {number} j */
const key = (j) => atlasState.tier + '_' + (atlasState.plan?.[atlasState.tier]?.[j] ?? j);
/** @type {Record<string,number>} */
const cycle = {};
const enabled = new Set([0, 2, 3, 10]),
  panel = /** @type {HTMLElement} */ (document.querySelector('aside')),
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
