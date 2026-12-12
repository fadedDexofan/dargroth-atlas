import { atlasState, key, standalone } from './ui.js';
import { applyPlan } from './planner.js';
import { routeUI } from './route.js';

// GitHub Pages projects on one account share a localStorage origin.
export const prefix = !standalone ? '' : 'dargroth:' + new URL('../', import.meta.url).pathname + ':';
const slot = (k) => prefix + 'sid-live04.' + atlasState.profile + '.' + k;
function read(k, def) {
  try {
    return JSON.parse(localStorage.getItem(slot(k))) ?? def;
  } catch {
    return def;
  }
}
function save(k, v) {
  try {
    localStorage.setItem(slot(k), JSON.stringify(v));
  } catch {
    atlasState.storageAvailable = false;
  }
}
function switchHero(id) {
  atlasState.profile = id;
  applyPlan();
  atlasState.oldTier = -1;
  atlasState.lastEvent = '';
  atlasState.automatic = {};
  atlasState.done = read('done', {});
  atlasState.notes = read('notes', []);
  atlasState.track = read('trail', []);
  routeUI();
}
const finished = (k) => !!(atlasState.done[k] || atlasState.automatic[k]);
function toggleStep(j) {
  if (!atlasState.automatic[key(j)]) {
    atlasState.done[key(j)] = !atlasState.done[key(j)];
    save('done', atlasState.done);
    routeUI();
  }
}
export { save, switchHero, finished, toggleStep, read };
