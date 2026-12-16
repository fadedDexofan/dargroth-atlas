import type { Rect } from './comparison.js';
import { translate } from './language.js';
import { $, atlasState } from './ui.js';

type View = 'relief' | 'explorer';
type Camera = { center: () => void; redraw: () => void };
const cameras: Partial<Record<View, Camera>> = {};
let plan: Camera;
let expanded = false;

function currentView(): View | undefined {
  if ($('explorer').open) return 'explorer';
  if ($('relief').open) return 'relief';
}

function syncCenter() {
  const view = currentView();
  const live = atlasState.live;
  const ready = !!live && (!view || live.tier === atlasState.tier + 1);
  const center = $('loc');
  const heldFocus = document.activeElement === center;
  const rail = $(
    !ready ? 'liveHud' : view === 'explorer' ? 'exploreCenter' : view === 'relief' ? 'sceneRail' : 'mapNav',
  );
  if (center.parentElement !== rail) rail.append(center);
  center.hidden = center.disabled = !ready;
  if (heldFocus && !ready) $('status').focus({ preventScroll: true });
}

const metricFields = ['liveHp', 'liveSp', 'liveKills', 'liveSecrets', 'liveLocks', 'liveArtifacts'] as const;

function syncDisclosure() {
  const button = $('liveDetails');
  const metrics = $('metrics');
  const hide = button.disabled || !expanded;
  if (metrics.hidden !== hide) {
    if (hide && document.activeElement === metrics) button.focus({ preventScroll: true });
    metrics.hidden = hide;
    button.setAttribute('aria-expanded', String(!hide));
  }
}

function place() {
  const view = currentView();
  const hud = $(view === 'explorer' ? 'exploreHud' : view === 'relief' ? 'reliefHud' : 'mapHud');
  if ($('liveHud').parentElement !== hud) hud.prepend($('liveHud'));
  syncCenter();
}

export function initLiveHud(center: () => void, redraw: () => void) {
  plan = { center, redraw };
  const metrics = $('metrics');
  const sizing = new ResizeObserver(() => {
    const tabIndex = !metrics.hidden && metrics.scrollHeight > metrics.clientHeight ? 0 : -1;
    if (metrics.tabIndex !== tabIndex) metrics.tabIndex = tabIndex;
    const view = currentView();
    (view ? cameras[view] : plan)?.redraw();
  });
  sizing.observe($('liveHud'));
  sizing.observe(metrics);
  for (const row of metrics.children) sizing.observe(row);
  for (const view of ['relief', 'explorer'] as const) {
    $(view).addEventListener('close', () => {
      if (!$(view).open) delete cameras[view];
      place();
    });
  }
  $('loc').onclick = () => {
    const view = currentView();
    (view ? cameras[view] : plan)?.center();
  };
  $('liveDetails').onclick = () => {
    expanded = !expanded;
    syncDisclosure();
  };
}

export function mountLiveHud(view: View, center: () => void, redraw: () => void) {
  cameras[view] = { center, redraw };
  place();
}

export function updateLiveHud(offlineStatus = '') {
  const live = atlasState.live;
  const summary = $('status');
  const button = $('liveDetails');
  const text = live ? 'LIVE · ' + translate('Tier ') + live.tier : offlineStatus;
  if (summary.textContent !== text) summary.textContent = text;
  const position = live ? 'X ' + live.x + '   Y ' + live.y + '   Z ' + live.z : '';
  if (summary.title !== position) summary.title = position;
  const values =
    live &&
    [live.hp, live.maxHp, live.sp, live.maxSp, live.kills, live.secrets, live.total, live.locks, live.artifacts].every(
      Number.isFinite,
    )
      ? [
          live.hp + ' / ' + live.maxHp,
          live.sp + ' / ' + live.maxSp,
          live.kills,
          live.secrets + ' / ' + live.total,
          live.locks,
          live.artifacts,
        ].map(String)
      : [];
  for (const [i, field] of metricFields.entries()) {
    const value = values[i] ?? '';
    const cell = $(field);
    if (cell.textContent !== value) cell.textContent = value;
  }
  const heldFocus = document.activeElement === button || document.activeElement === $('metrics');
  const available = values.length > 0;
  button.disabled = !available;
  const idle = $('liveSummary');
  const dot = $('liveDot');
  const parent = available ? button : idle;
  if (summary.parentElement !== parent) parent.prepend(dot, summary);
  dot.hidden = !live;
  $('liveToolbar').hidden = !available;
  idle.hidden = available;
  if (heldFocus && !available) summary.focus({ preventScroll: true });
  syncCenter();
  syncDisclosure();
}

export function liveHudControls(canvas: HTMLCanvasElement): Rect[] {
  const hud = $('liveHud');
  if (!canvas.parentElement?.contains(hud) || getComputedStyle(hud).visibility !== 'visible') return [];
  const box = hud.getBoundingClientRect(),
    frame = canvas.getBoundingClientRect();
  return [
    [box.left - frame.left - 12, box.right - frame.left + 12, box.top - frame.top - 12, box.bottom - frame.top + 12],
  ];
}
