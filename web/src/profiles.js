import { namedRun, validName, activeRun, runName } from './runs.js';
import { validGear } from './gear.js';
import { translate } from './language.js';
import { read, save, validProfileValue, validTargets } from './storage.js';
import { $, profileStorage, prefix, atlasState, standalone, planClass, className } from './ui.js';
import { applyPlan, validGoals, validOrder, validWishes, selectClass } from './planner.js';
import { presets } from './catalog.js';
import { validConfig, emptyConfig } from './config.js';
import { routeUI } from './route.js';

/**
 * Keep the shareable keys explicit. Never spread a profile into a plan.
 * @typedef {Pick<import('./storage.js').Profile, 'order'|'goals'|'targets'|'wishes'|'pins'|'gear'|'config'>
 *   & {format: 'atlas-04-plan-1', class: string}} Plan
 * @typedef {{name: string, plan: Plan}} SavedPlan
 * @typedef {[key: string, value: unknown]} BackupEntry
 */

/** @returns {Plan | null} */
export function snapshot() {
  const cls = planClass();
  if (!cls || !atlasState.plan) return null;

  return {
    format: 'atlas-04-plan-1',
    class: cls,
    order: atlasState.plan,
    goals: atlasState.goals,
    targets: atlasState.targets,
    wishes: atlasState.bookWishes,
    pins: read('pins', []),
    gear: read('gear', []),
    config: read('config', emptyConfig()),
  };
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} a
 * @returns {a is Plan}
 */
export function validPlan(a) {
  return (
    record(a) &&
    a.format === 'atlas-04-plan-1' &&
    typeof a.class === 'string' &&
    Object.keys(presets).includes(a.class) &&
    validTargets(a.targets, 1) &&
    validGear(a.gear) &&
    validOrder(a.order) &&
    validGoals(a.goals) &&
    validWishes(a.wishes) &&
    Array.isArray(a.pins) &&
    a.pins.length <= 512 &&
    a.pins.every((k) => typeof k === 'string' && /^[tbsclra]\/\w{1,100}$/.test(k)) &&
    validConfig(a.config)
  );
}

/** @param {unknown} a */
export function usePlan(a) {
  if (!validPlan(a)) throw Error('plan');
  if (!standalone && planClass() !== a.class)
    return alert(
      translate('Load a character of the class used in this plan (') + className(a.class) + ').',
    );
  const run = standalone ? activeRun(a.class) : '';
  if (
    !confirm(
      translate('Replace the plan for ') +
        className(a.class) +
        (namedRun.test(run) ? ' · ' + runName(run) : '') +
        translate('? Your progress and notes will be kept.'),
    )
  )
    return;
  if (standalone) {
    $('classPick').value = a.class;
    selectClass();
  }

  return writePlan(a);
}

/** @param {Plan} a */
export function writePlan(a) {
  save('gear', a.gear);
  save('order', a.order);
  save('targets', a.targets);
  save('goals', a.goals);
  save('wishes', a.wishes);
  save('pins', a.pins);
  save('config', a.config);
  applyPlan();
  atlasState.oldTier = -1;
  routeUI();
  atlasState.renderProgress(true);
  if (!atlasState.storageAvailable) alert(translate('Browser storage unavailable.'));

  return true;
}

export const shelfKey = prefix + 'atlas.shelf';

/**
 * @param {unknown} entry
 * @returns {entry is SavedPlan}
 */
function savedPlan(entry) {
  return (
    record(entry) && typeof entry.name === 'string' && entry.name.length <= 64 && validPlan(entry.plan)
  );
}

/** @returns {SavedPlan[]} */
export function shelf() {
  try {
    /** @type {unknown} */
    const entries = JSON.parse(profileStorage().getItem(shelfKey) || '[]');

    return Array.isArray(entries) ? entries.filter(savedPlan) : [];
  } catch {
    return [];
  }
}

/** @param {SavedPlan[]} list */
export function updateShelf(list) {
  try {
    profileStorage().setItem(shelfKey, JSON.stringify(list));

    return true;
  } catch {
    return false;
  }
}

/**
 * @param {string} k
 * @param {unknown} v
 */
function allowed(k, v) {
  if (k === shelfKey.slice(prefix.length)) return Array.isArray(v) && v.every(savedPlan);
  if (k === 'atlas04class') return typeof v === 'string' && Object.keys(presets).includes(v);
  if (k.startsWith('atlas.active.')) {
    const cls = k.slice('atlas.active.'.length);

    return (
      Object.hasOwn(presets, cls) &&
      typeof v === 'string' &&
      (v === 'plan-' + cls || namedRun.exec(v)?.[1] === cls)
    );
  }

  const parts =
    /^sid-live04\.(?:plan-(?:Warrior|Thief|BlackSmith|Hunter)(?:-[a-f0-9]{24})?|-?\d+)\.([\w-]+)$/.exec(
      k,
    );
  if (!parts) return false;
  const name = parts[1];
  if (name === 'name') return namedRun.test(k.split('.')[1]) && validName(v);

  return validProfileValue(name, v);
}

function stored() {
  /** @type {BackupEntry[]} */
  const entries = [];
  for (let j = 0; j < profileStorage().length; j++) {
    const key = profileStorage().key(j);
    if (!key?.startsWith(prefix)) continue;
    const k = key.slice(prefix.length);
    if (
      !k.startsWith('sid-live04.') &&
      !k.startsWith('atlas.active.') &&
      !['atlas04class', 'atlas.shelf'].includes(k)
    )
      continue;
    const val = profileStorage().getItem(key);
    if (val === null) continue;
    /** @type {unknown} */
    const value = k === 'atlas04class' ? val : JSON.parse(val);
    if (allowed(k, value)) entries.push([k, value]);
  }

  return entries;
}

export function backup() {
  if (atlasState.live) save('trail', atlasState.track);

  return { format: 'dargroth-local-1', entries: stored() };
}

/**
 * @param {unknown} entries
 * @returns {entries is BackupEntry[]}
 */
function validEntries(entries) {
  if (!Array.isArray(entries) || !entries.length) return false;
  /** @type {Set<string>} */
  const keys = new Set();
  for (const row of entries) {
    if (!Array.isArray(row) || row.length !== 2) return false;
    const [key, value] = row;
    if (typeof key !== 'string' || keys.has(key) || !allowed(key, value)) return false;
    keys.add(key);
  }

  return true;
}

/** @param {unknown} data */
export function restore(data) {
  if (!record(data) || data.format !== 'dargroth-local-1' || !validEntries(data.entries))
    throw Error('invalid backup');
  const profiles = new Set(
    data.entries
      .map(([key]) => key.split('.'))
      .filter((parts) => parts[0] === 'sid-live04')
      .map((parts) => parts[1]),
  );
  const replaced = data.entries.filter(
    ([key]) => profileStorage().getItem(prefix + key) !== null,
  ).length;
  const summary = [
    translate('Profiles in backup') + ' · ' + profiles.size,
    translate('Entries to restore') + ' · ' + data.entries.length,
    translate('Existing entries to replace') + ' · ' + replaced,
    translate('Restore backup? Matching entries will be replaced.'),
  ];
  if (!confirm(summary.join('\n'))) return;
  /** @type {Map<string, string | null>} */
  const old = new Map();
  try {
    for (const [k, v] of data.entries) {
      const key = prefix + k;
      if (!old.has(key)) old.set(key, profileStorage().getItem(key));
      profileStorage().setItem(
        key,
        k === 'atlas04class' && typeof v === 'string' ? v : JSON.stringify(v),
      );
    }
  } catch (e) {
    for (const [key] of old) profileStorage().removeItem(key);
    for (const [key, value] of old) if (value !== null) profileStorage().setItem(key, value);
    throw e;
  }

  atlasState.restoring = true;
  location.reload();
}
