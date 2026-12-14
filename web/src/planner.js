import { activeRun, initRuns, showRun } from './runs.js';
import { translate } from './language.js';
import { atlasState, defaults, originalRoutes, planClass, standalone, $ } from './ui.js';
import { prefix, read, switchHero, save } from './storage.js';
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
    initRuns();
    $('classPick').onchange = selectClass;
    $('classPick').disabled = false;
    $('status').textContent = translate('Planner');
    selectClass();
  } else $('classPick').hidden = true;
}

/**
 * @param {unknown} o
 * @returns {o is number[][]}
 */
function validOrder(o) {
  return (
    Array.isArray(o) &&
    o.length === defaults.length &&
    defaults.every(
      (row, n) =>
        Array.isArray(o[n]) && o[n].length === row.length && row.every((j) => o[n].includes(j)),
    )
  );
}

/** @param {unknown} g */
function validGoals(g) {
  return (
    Array.isArray(g) &&
    g.length <= 3 &&
    new Set(g).size === g.length &&
    g.every((id) => guideData.traits.some((t) => !t.book && t.id === id)) &&
    !(g.includes('steel_nerves') && g.includes('marked_by_darkness'))
  );
}

/** @param {unknown} g */
function validWishes(g) {
  return (
    Array.isArray(g) &&
    g.length <= 6 &&
    g.every((id) => guideData.books.some((b) => [b.success, b.failure].includes(id))) &&
    guideData.books.every((b) => g.filter((x) => x === b.success || x === b.failure).length <= 1)
  );
}

/**
 * @param {number} n
 * @param {number} j
 * @param {number} delta
 */
function swapPlan(n, j, delta) {
  if (!atlasState.plan) return;
  const row = atlasState.plan[n],
    old = atlasState.plan[atlasState.tier][atlasState.step];
  [row[j], row[j + delta]] = [row[j + delta], row[j]];
  save('order', atlasState.plan);
  routes[n] = row.map((q) => originalRoutes[n][q]);
  atlasState.step = atlasState.plan[atlasState.tier].indexOf(old);
  routeUI();
  atlasState.renderProgress(true);
}

export { applyPlan, startPlanner, validOrder, validGoals, validWishes, selectClass, swapPlan };
