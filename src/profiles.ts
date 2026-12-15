import type { Profile } from './storage.js';
import { namedRun, validName, activeRun, runName } from './runs.js';
import { validGear } from './gear.js';
import { translate } from './language.js';
import { read, validProfileValue, validTargets, validGoals, validOrder, validWishes } from './storage.js';
import { $, profileStorage, prefix, atlasState, standalone, planClass, className } from './ui.js';
import { applyPlan, loadClass } from './planner.js';
import { presets } from './catalog.js';
import { validConfig, emptyConfig } from './config.js';
import { routeUI } from './route.js';

/** Keep the shareable keys explicit. Never spread a profile into a plan. */
export type Plan = Pick<Profile, 'order' | 'goals' | 'targets' | 'wishes' | 'pins' | 'gear' | 'config'> & {
  format: 'atlas-04-plan-1';
  class: string;
};
type SavedPlan = { name: string; plan: Plan };
type BackupEntry = [key: string, value: unknown];

export function snapshot(): Plan | null {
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

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validPlan(a: unknown): a is Plan {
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

export function usePlan(a: unknown, buildName?: string) {
  if (!validPlan(a)) throw Error('plan');
  if (!standalone && planClass() !== a.class)
    return alert(translate('Load a character of the class used in this plan (') + className(a.class) + ').');
  const run = standalone ? activeRun(a.class) : atlasState.profile;
  if (
    !confirm(
      translate('Replace the plan for ') +
        className(a.class) +
        (namedRun.test(run) ? ' · ' + runName(run) : '') +
        translate('? Your progress and notes will be kept.') +
        (buildName ? '\n' + buildName : ''),
    )
  )
    return;
  const entries = planEntries(run, a);
  if (standalone) entries.push(['atlas04class', a.class]);
  if (!saveChanges(entries)) return false;

  if (standalone) {
    $('classPick').value = a.class;
    loadClass(a.class, run);
  } else {
    applyPlan();
    atlasState.oldTier = -1;
    routeUI();
    atlasState.renderProgress(true);
  }
  return true;
}

function planEntries(id: string, plan: Plan): BackupEntry[] {
  const fields = ['gear', 'order', 'targets', 'goals', 'wishes', 'pins', 'config'] as const;
  return fields.map((key) => ['sid-live04.' + id + '.' + key, plan[key]]);
}

// A failed setItem leaves that key unchanged. Only undo writes that actually
// succeeded, in reverse order so each rollback fits the previous quota.
function commit(entries: BackupEntry[]) {
  const storage = profileStorage();
  const undo: [string, string | null][] = [];
  try {
    for (const [k, value] of entries) {
      const key = prefix + k;
      const old = storage.getItem(key);
      const encoded = k === 'atlas04class' && typeof value === 'string' ? value : JSON.stringify(value);
      if (old === encoded) continue;
      storage.setItem(key, encoded);
      undo.push([key, old]);
    }
  } catch (error) {
    for (const [key, old] of undo.reverse()) {
      if (old === null) storage.removeItem(key);
      else storage.setItem(key, old);
    }
    throw error;
  }
}

function saveChanges(entries: BackupEntry[]) {
  try {
    commit(entries);
    return true;
  } catch {
    atlasState.storageAvailable = false;
    alert(translate('Could not save this change. Check your browser storage settings or free up space.'));
    return false;
  }
}

export function createRun(cls: string, id: string, name: string, copy: boolean) {
  const template = copy ? snapshot() : null;
  const entries: BackupEntry[] = [['sid-live04.' + id + '.name', name]];
  if (template) entries.push(...planEntries(id, template));
  entries.push(['atlas.active.' + cls, id]);
  return saveChanges(entries);
}

export const shelfKey = prefix + 'atlas.shelf';

function savedPlan(entry: unknown): entry is SavedPlan {
  return record(entry) && typeof entry.name === 'string' && entry.name.length <= 64 && validPlan(entry.plan);
}

export function shelf(): SavedPlan[] {
  try {
    const entries: unknown = JSON.parse(profileStorage().getItem(shelfKey) || '[]');

    return Array.isArray(entries) ? entries.filter(savedPlan) : [];
  } catch {
    return [];
  }
}

export function updateShelf(list: SavedPlan[]) {
  try {
    profileStorage().setItem(shelfKey, JSON.stringify(list));

    return true;
  } catch {
    return false;
  }
}

function allowed(k: string, v: unknown) {
  if (k === shelfKey.slice(prefix.length)) return Array.isArray(v) && v.every(savedPlan);
  if (k === 'atlas04class') return typeof v === 'string' && Object.keys(presets).includes(v);
  if (k.startsWith('atlas.active.')) {
    const cls = k.slice('atlas.active.'.length);

    return (
      Object.hasOwn(presets, cls) && typeof v === 'string' && (v === 'plan-' + cls || namedRun.exec(v)?.[1] === cls)
    );
  }

  const parts = /^sid-live04\.(?:plan-(?:Warrior|Thief|BlackSmith|Hunter)(?:-[a-f0-9]{24})?|-?\d+)\.([\w-]+)$/.exec(k);
  if (!parts?.[1]) return false;
  const name = parts[1];
  if (name === 'name') return namedRun.test(k.split('.')[1] ?? '') && validName(v);

  return validProfileValue(name, v);
}

function stored() {
  const entries: BackupEntry[] = [];
  for (let j = 0; j < profileStorage().length; j++) {
    const key = profileStorage().key(j);
    if (!key?.startsWith(prefix)) continue;
    const k = key.slice(prefix.length);
    if (!k.startsWith('sid-live04.') && !k.startsWith('atlas.active.') && !['atlas04class', 'atlas.shelf'].includes(k))
      continue;
    const val = profileStorage().getItem(key);
    if (val === null) continue;

    const value: unknown = k === 'atlas04class' ? val : JSON.parse(val);
    if (allowed(k, value)) entries.push([k, value]);
  }

  return entries;
}

export function backup() {
  const entries = stored();
  // Movement can be newer than the last autosave. A download should also
  // work when there is room to read the profile but no space to write.
  if (atlasState.live) {
    const key = 'sid-live04.' + atlasState.profile + '.trail';
    const snapshot = atlasState.track.map((point) => point.slice());
    const previous = entries.find(([name]) => name === key);
    if (previous) previous[1] = snapshot;
    else entries.push([key, snapshot]);
  }

  return { format: 'dargroth-local-1', entries };
}

function validEntries(entries: unknown): entries is BackupEntry[] {
  if (!Array.isArray(entries) || !entries.length) return false;

  const keys: Set<string> = new Set();
  for (const row of entries) {
    if (!Array.isArray(row) || row.length !== 2) return false;
    const key: unknown = row[0];
    const value: unknown = row[1];
    if (typeof key !== 'string' || keys.has(key) || !allowed(key, value)) return false;
    keys.add(key);
  }

  return true;
}

export function restore(data: unknown) {
  if (!record(data) || data.format !== 'dargroth-local-1' || !validEntries(data.entries)) throw Error('invalid backup');
  const profiles = new Set(
    data.entries
      .map(([key]) => key.split('.'))
      .filter((parts) => parts[0] === 'sid-live04')
      .map((parts) => parts[1]),
  );
  const replaced = data.entries.filter(([key]) => profileStorage().getItem(prefix + key) !== null).length;
  const summary = [
    translate('Profiles in backup') + ' · ' + profiles.size,
    translate('Entries to restore') + ' · ' + data.entries.length,
    translate('Existing entries to replace') + ' · ' + replaced,
    translate('Restore backup? Matching entries will be replaced.'),
  ];
  if (!confirm(summary.join('\n'))) return;

  commit(data.entries);
  atlasState.restoring = true;
  location.reload();
}
