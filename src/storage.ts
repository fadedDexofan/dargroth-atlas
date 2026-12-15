import type { Config } from './config.js';
export { prefix } from './ui.js';
import { profileStorage, prefix, atlasState, defaults } from './ui.js';
import { validOutcomes } from './story.js';
import { validGear } from './gear.js';
import { validConfig } from './config.js';
import { guideData } from './catalog.js';

/** Profile keys and the JSON values written by the planner. Exported plans
contain a subset of these keys. A backup may include private values too. */
export type Profile = {
  gear: string[];
  collected: string[];
  pins: string[];
  goals: string[];
  wishes: string[];
  targets: Record<string, number>;
  order: number[][];
  config: Config;
  done: Record<string, boolean>;
  archive: Record<string, boolean | number>;
  outcomes: Record<string, string>;
  notes: [number, number, number, string][];
  trail: [number, number, number][];
} & Record<`count-${string}`, number | null>;

const safeInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

const listing = (o: unknown, fn: (key: string, value: unknown) => boolean) =>
  o !== null && typeof o === 'object' && !Array.isArray(o) && Object.entries(o).every(([k, v]) => fn(k, v));

function validTargets(value: unknown) {
  return listing(value, (id, x) => /^[a-zA-Z]\w{0,90}$/.test(id) && safeInt(x) && x >= 1 && x <= 10);
}

function validOrder(o: unknown): o is number[][] {
  return (
    Array.isArray(o) &&
    o.length === defaults.length &&
    defaults.every((row, n) => Array.isArray(o[n]) && o[n].length === row.length && row.every((j) => o[n].includes(j)))
  );
}

function validGoals(g: unknown) {
  return (
    Array.isArray(g) &&
    g.length <= 3 &&
    new Set(g).size === g.length &&
    g.every((id) => guideData.traits.some((t) => !t.book && t.id === id)) &&
    !(g.includes('steel_nerves') && g.includes('marked_by_darkness'))
  );
}

function validWishes(g: unknown) {
  return (
    Array.isArray(g) &&
    g.length <= 6 &&
    g.every((id) => guideData.books.some((b) => [b.success, b.failure].includes(id))) &&
    guideData.books.every((b) => g.filter((x) => x === b.success || x === b.failure).length <= 1)
  );
}
export function validProfileValue<K extends keyof Profile>(name: K, v: unknown): v is Profile[K];
export function validProfileValue(name: string, v: unknown): boolean;

/** Use the same checks for a single stored value and an imported backup. */
export function validProfileValue(name: string, v: unknown) {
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
          /^[a-zA-Z][\w-]*$/.test(id) && (typeof x === 'boolean' || (typeof x === 'number' && [0, 1, 2].includes(x))),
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
        Array.isArray(v) && v.length <= 512 && v.every((x) => typeof x === 'string' && /^[tbsclra]\/\w{1,100}$/.test(x))
      );
    case 'targets':
      return validTargets(v);
    default:
      return (
        name.startsWith('count-') &&
        guideData.traits.some((t) => t.id === name.slice(6) && !t.book && t.goal !== null && safeInt(v) && v <= t.goal)
      );
  }
}

const slot = (k: string) => prefix + 'sid-live04.' + atlasState.profile + '.' + k;

// A failed final write must not make a disconnected hero disappear from
// this tab’s backup. Keep the current array until a write succeeds.
const pending = new Map<string, Profile['trail']>();
export const unsavedTrails: ReadonlyMap<string, Profile['trail']> = pending;

function read<K extends keyof Profile>(k: K, def: Profile[K]): Profile[K] {
  try {
    if (k === 'trail' && !atlasState.restoring) {
      const recent = pending.get(atlasState.profile);
      if (recent && validProfileValue(k, recent)) return recent;
    }
    const json = profileStorage().getItem(slot(k));

    if (json === null) return def;

    const value: unknown = JSON.parse(json);

    return validProfileValue(k, value) ? value : def;
  } catch {
    return def;
  }
}

function save<K extends keyof Profile>(k: K, v: Profile[K]) {
  // Restore commits before the document reloads. A Live request cancelled by
  // pagehide can still run its disconnect handler with pre-restore data.
  if (atlasState.restoring) return false;
  try {
    profileStorage().setItem(slot(k), JSON.stringify(v));
    if (k === 'trail') pending.delete(atlasState.profile);
    return true;
  } catch {
    if (k === 'trail' && /^-?\d+$/.test(atlasState.profile) && validProfileValue('trail', v))
      pending.set(atlasState.profile, v);
    atlasState.storageAvailable = false;
    return false;
  }
}

const finished = (k: string) => !!(atlasState.done[k] || atlasState.automatic[k]);

export { save, finished, read, validGoals, validOrder, validWishes };
