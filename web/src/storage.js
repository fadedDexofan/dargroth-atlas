export { prefix } from './ui.js';
import { $, profileStorage, prefix, atlasState, key } from './ui.js';
import { applyPlan, validGoals, validOrder, validWishes } from './planner.js';
import { validOutcomes } from './story.js';
import { validGear } from './gear.js';
import { validConfig } from './config.js';
import { guideData } from './catalog.js';
import { routeUI } from './route.js';

/**
 * Profile keys and the JSON values written by the planner. Exported plans
 * contain a subset of these keys. A backup may include private values too.
 * @typedef {import('./config.js').Config} Config
 * @typedef {{
 *   gear: string[], collected: string[], pins: string[], goals: string[], wishes: string[],
 *   targets: Record<string, number>, order: number[][], config: Config,
 *   done: Record<string, boolean>, archive: Record<string, boolean | number>,
 *   outcomes: Record<string, string>, notes: [number, number, number, string][],
 *   trail: [number, number, number][]
 * } & Record<`count-${string}`, number | null>} Profile
 */

/**
 * @param {unknown} x
 * @returns {x is number}
 */
const safeInt = (x) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
/**
 * @param {unknown} o
 * @param {(key: string, value: unknown) => boolean} fn
 */
const listing = (o, fn) =>
  o !== null &&
  typeof o === 'object' &&
  !Array.isArray(o) &&
  Object.entries(o).every(([k, v]) => fn(k, v));

/**
 * @param {unknown} value
 * @param {0 | 1} minimum
 */
export function validTargets(value, minimum) {
  return listing(
    value,
    (id, x) => /^[a-zA-Z]\w{0,90}$/.test(id) && safeInt(x) && x >= minimum && x <= 10,
  );
}

/**
 * @template {keyof Profile} K
 * @overload
 * @param {K} name
 * @param {unknown} v
 * @returns {v is Profile[K]}
 */
/**
 * @overload
 * @param {string} name
 * @param {unknown} v
 * @returns {boolean}
 */
/**
 * Use the same checks for a single stored value and an imported backup.
 * @param {string} name
 * @param {unknown} v
 */
export function validProfileValue(name, v) {
  switch (name) {
    case 'outcomes':
      return !!validOutcomes(v);
    case 'gear':
    case 'collected':
      return validGear(v);
    case 'notes':
    case 'trail':
      return (
        Array.isArray(v) &&
        v.every(
          (r) =>
            Array.isArray(r) &&
            r.length === (name === 'notes' ? 4 : 3) &&
            Number.isInteger(r[0]) &&
            Number.isFinite(r[1]) &&
            Number.isFinite(r[2]) &&
            (name === 'trail' || typeof r[3] === 'string'),
        )
      );
    case 'done':
      return listing(v, (id, x) => /^\d+_\d+$/.test(id) && typeof x === 'boolean');
    case 'archive':
      return listing(
        v,
        (id, x) =>
          /^[a-zA-Z][\w-]*$/.test(id) &&
          (typeof x === 'boolean' || (typeof x === 'number' && [0, 1, 2].includes(x))),
      );
    case 'config':
      return validConfig(v);
    case 'order':
      return validOrder(v);
    case 'wishes':
      return validWishes(v);
    case 'goals':
      return validGoals(v);
    case 'pins':
      return (
        Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[tbsclra]\/\w{1,100}$/.test(x))
      );
    case 'targets':
      return validTargets(v, 0);
    default:
      return (
        name.startsWith('count-') &&
        guideData.traits.some(
          (t) => t.id === name.slice(6) && !t.book && t.goal !== null && safeInt(v) && v <= t.goal,
        )
      );
  }
}

/** @param {string} k */
const slot = (k) => prefix + 'sid-live04.' + atlasState.profile + '.' + k;

/**
 * @template {keyof Profile} K
 * @param {K} k
 * @param {Profile[K]} def
 * @returns {Profile[K]}
 */
function read(k, def) {
  try {
    const json = profileStorage().getItem(slot(k));

    if (json === null) return def;
    /** @type {unknown} */
    const value = JSON.parse(json);

    return validProfileValue(k, value) ? value : def;
  } catch {
    return def;
  }
}

/**
 * @template {keyof Profile} K
 * @param {K} k
 * @param {Profile[K]} v
 */
function save(k, v) {
  try {
    profileStorage().setItem(slot(k), JSON.stringify(v));
  } catch {
    atlasState.storageAvailable = false;
  }
}

/** @param {string} id */
function switchHero(id) {
  atlasState.profile = id;
  atlasState.beacon = null;
  $('info').hidden = true;
  if (atlasState.pin) $('marker').click();
  applyPlan();
  atlasState.oldTier = -1;
  atlasState.lastEvent = '';
  atlasState.automatic = {};
  atlasState.done = read('done', {});
  atlasState.notes = read('notes', []);
  atlasState.track = read('trail', []);
  routeUI();
}

/** @param {string} k */
const finished = (k) => !!(atlasState.done[k] || atlasState.automatic[k]);

/** @param {number} j */
function toggleStep(j) {
  if (!atlasState.automatic[key(j)]) {
    atlasState.done[key(j)] = !atlasState.done[key(j)];
    save('done', atlasState.done);
    routeUI();
  }
}

export { save, switchHero, finished, toggleStep, read };
