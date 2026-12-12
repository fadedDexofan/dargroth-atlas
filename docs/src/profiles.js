import { namedRun, validName, activeRun } from './runs.js';
import { validOutcomes } from './story.js';
import { validGear } from './gear.js';
import { translate } from './language.js';
import { read, save } from './storage.js';
import { prefix, atlasState, standalone, planClass, className } from './ui.js';
import { applyPlan, validGoals, validOrder, validWishes, selectClass } from './planner.js';
import { presets, guideData } from './catalog.js';
import { validConfig, emptyConfig } from './config.js';
import { routeUI } from './route.js';

export function snapshot() {
  const cls = planClass();
  if (!cls) return null;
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
export function validPlan(a) {
  return (
    a &&
    a.format === 'atlas-04-plan-1' &&
    Object.keys(presets).includes(a.class) &&
    a.targets &&
    typeof a.targets === 'object' &&
    !Array.isArray(a.targets) &&
    Object.entries(a.targets).every(
      ([k, v]) => /^[a-zA-Z]\w{0,90}$/.test(k) && Number.isInteger(v) && v > 0 && v <= 10,
    ) &&
    (a.gear === undefined || validGear(a.gear)) &&
    validOrder(a.order) &&
    validGoals(a.goals) &&
    validWishes(a.wishes) &&
    Array.isArray(a.pins) &&
    a.pins.length <= 512 &&
    a.pins.every((k) => typeof k === 'string' && /^[tbsclra]\/\w{1,100}$/.test(k)) &&
    (a.config === undefined || validConfig(a.config))
  );
}
export function usePlan(a) {
  if (!validPlan(a)) throw Error('plan');
  if (!standalone && planClass() !== a.class)
    return alert(
      translate('Для этого плана загрузи героя нужного класса (') + className(a.class) + ').',
    );
  if (
    !confirm(
      translate('Заменить план для «') +
        className(a.class) +
        (standalone && namedRun.test(activeRun(a.class))
          ? ' · ' +
            JSON.parse(localStorage.getItem(prefix + 'sid-live04.' + activeRun(a.class) + '.name'))
          : '') +
        translate('»? Прогресс и заметки сохранятся.'),
    )
  )
    return;
  if (standalone) {
    document.getElementById('classPick').value = a.class;
    selectClass();
  }
  return writePlan(a);
}
export function writePlan(a) {
  for (const [k, v] of Object.entries({
    gear: a.gear ?? [],
    order: a.order,
    targets: a.targets,
    goals: a.goals,
    wishes: a.wishes,
    pins: a.pins,
    config: a.config ?? emptyConfig(),
  }))
    save(k, v);
  applyPlan();
  atlasState.oldTier = -1;
  routeUI();
  atlasState.renderProgress(true);
  if (!atlasState.storageAvailable) alert(translate('Нет доступа к хранилищу браузера.'));
  return true;
}
export const shelfKey = prefix + 'atlas.shelf';
export function shelf() {
  try {
    return JSON.parse(localStorage.getItem(shelfKey) || '[]').filter((x) => validPlan(x.plan));
  } catch {
    return [];
  }
}
export function updateShelf(list) {
  try {
    localStorage.setItem(shelfKey, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
const safeInt = (x) => Number.isInteger(x) && x >= 0;
const listing = (o, fn) =>
  o && typeof o === 'object' && !Array.isArray(o) && Object.entries(o).every(([k, v]) => fn(k, v));
function allowed(k, v) {
  if (k === shelfKey.slice(prefix.length))
    return (
      Array.isArray(v) &&
      v.every((e) => typeof e?.name === 'string' && e.name.length <= 64 && validPlan(e.plan))
    );
  if (k === 'atlas04class') return Object.keys(presets).includes(v);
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
  switch (name) {
    case 'outcomes':
      return validOutcomes(v);
    case 'name':
      return namedRun.test(k.split('.')[1]) && validName(v);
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
        (id, x) => /^[a-zA-Z][\w-]*$/.test(id) && (typeof x === 'boolean' || [0, 1, 2].includes(x)),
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
        Array.isArray(v) &&
        v.every((x) => typeof x === 'string' && /^[tbsclra]\/\w{1,100}$/.test(x))
      );
    case 'targets':
      return listing(v, (id, x) => /^[a-zA-Z]\w{0,90}$/.test(id) && safeInt(x) && x <= 10);
    default:
      return (
        name.startsWith('count-') &&
        guideData.traits.some((t) => t.id === name.slice(6) && !t.book && safeInt(v) && v <= t.goal)
      );
  }
}
function stored() {
  const entries = [];
  for (let j = 0; j < localStorage.length; j++) {
    const key = localStorage.key(j);
    if (!key.startsWith(prefix)) continue;
    const k = key.slice(prefix.length);
    if (
      !k.startsWith('sid-live04.') &&
      !k.startsWith('atlas.active.') &&
      !['atlas04class', 'atlas.shelf'].includes(k)
    )
      continue;
    const val = localStorage.getItem(key);
    const value = k === 'atlas04class' ? val : JSON.parse(val);
    if (allowed(k, value)) entries.push([k, value]);
  }
  return entries;
}
export function backup() {
  if (atlasState.live) save('trail', atlasState.track);
  return { format: 'dargroth-local-1', entries: stored() };
}
export function restore(data) {
  if (
    data?.format !== 'dargroth-local-1' ||
    !Array.isArray(data.entries) ||
    !data.entries.length ||
    new Set(data.entries.map((row) => row?.[0])).size !== data.entries.length ||
    !data.entries.every(
      (row) =>
        Array.isArray(row) && row.length === 2 && typeof row[0] === 'string' && allowed(...row),
    )
  )
    throw Error('invalid backup');
  const profiles = new Set(
    data.entries
      .map(([key]) => key.split('.'))
      .filter((parts) => parts[0] === 'sid-live04')
      .map((parts) => parts[1]),
  );
  const replaced = data.entries.filter(
    ([key]) => localStorage.getItem(prefix + key) !== null,
  ).length;
  const summary = [
    translate('Профилей в копии') + ' · ' + profiles.size,
    translate('Записей к восстановлению') + ' · ' + data.entries.length,
    translate('Из них будут заменены') + ' · ' + replaced,
    translate('Восстановить данные? Совпадающие записи будут заменены.'),
  ];
  if (!confirm(summary.join('\n'))) return;
  const old = new Map();
  try {
    for (const [k, v] of data.entries) {
      const key = prefix + k;
      if (!old.has(key)) old.set(key, localStorage.getItem(key));
      localStorage.setItem(key, k === 'atlas04class' ? v : JSON.stringify(v));
    }
  } catch (e) {
    for (const [key] of old) localStorage.removeItem(key);
    for (const [key, value] of old) if (value !== null) localStorage.setItem(key, value);
    throw e;
  }
  atlasState.restoring = true;
  location.reload();
}
