import { activeRun, showRun } from './runs.js';
import { translate } from './language.js';
import { atlasState, defaults, originalRoutes, planClass, standalone, $ } from './ui.js';
import { prefix, read, save } from './storage.js';
import { routes, guideData, presets } from './catalog.js';
import { resize } from './map.js';
import { routeUI } from './route.js';

function applyPlan() {
  atlasState.targets = read('targets', {});
  atlasState.plan = read(
    'order',
    defaults.map((r) => r.slice()),
  );
  atlasState.goals = read('goals', []);
  atlasState.bookWishes = read('wishes', []);
  atlasState.plan.forEach((row, n) => (routes[n] = row.map((j) => originalRoutes[n][j])));
}

function switchHero(id: string) {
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

function selectClass() {
  const cls = planClass();
  if (!cls) return;
  atlasState.profile = activeRun(cls);
  showRun();
  try {
    localStorage.setItem(prefix + 'atlas04class', cls);
  } catch {}

  atlasState.manual = {
    ...guideData,
    ...presets[cls],
    class: cls,
    traits: guideData.traits.map((t) => ({
      ...t,
      value: read(`count-${t.id}`, t.value),
    })),
  };
  switchHero(atlasState.profile);
  atlasState.renderProgress(true);
  resize();
}

function startPlanner() {
  if (standalone) {
    document.body.classList.add('planning');
    try {
      $('classPick').value = localStorage.getItem(prefix + 'atlas04class') || 'BlackSmith';
    } catch {}

    if (!presets[$('classPick').value]) $('classPick').value = 'BlackSmith';
    $('classPick').onchange = selectClass;
    $('classPick').disabled = false;
    $('status').textContent = translate('Planner');
    selectClass();
  } else $('classPick').hidden = true;
}

function swapPlan(n: number, j: number, delta: number) {
  if (!atlasState.plan) return false;
  const next = atlasState.plan.slice();
  const row = next[n].slice(),
    old = atlasState.plan[atlasState.tier][atlasState.step];
  [row[j], row[j + delta]] = [row[j + delta], row[j]];
  next[n] = row;
  if (!save('order', next)) return false;
  atlasState.plan = next;
  routes[n] = row.map((q) => originalRoutes[n][q]);
  atlasState.step = atlasState.plan[atlasState.tier].indexOf(old);
  routeUI();
  atlasState.renderProgress(true);
  return true;
}

export { applyPlan, startPlanner, switchHero, selectClass, swapPlan };
