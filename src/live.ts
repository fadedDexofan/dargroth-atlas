import { backup } from './profiles.js';
import { downloadBackup } from './builds.js';
import { entry } from './entry.js';
import type { Hero } from './ui.js';
import { ended, endSession, hosted, connectUrl, readLive, mapRoot, webLive } from './bridge.js';
import { translate } from './language.js';
import { liveMask } from './map-layers.js';
import { lootSource, pollInterval, readSnapshot } from './live-loot.js';
import { origins, localizeProgress, replaceLoot } from './catalog.js';
import { atlasState, $, g, dist, c, standalone, enabled } from './ui.js';
import { build, fit, focus, project, draw, resize } from './map.js';
import { save } from './storage.js';
import { routeUI } from './route.js';
import { startPlanner, switchHero } from './planner.js';

import { automaticSteps } from './story.js';

const pollLoot = lootSource(
  (signal) => readLive('loot', 0, signal),
  (frame, mask) => {
    replaceLoot(frame, mask);
    const status = $('lootStatus');
    status.hidden = !atlasState.live || !!frame || !liveMask(enabled, atlasState.veil);
    window.dispatchEvent(new Event('atlas-loot'));
  },
);

function updateLoot() {
  const mask = liveMask(enabled, atlasState.veil);
  if (!atlasState.live || !mask) $('lootStatus').hidden = true;
  else if (!Number.isInteger(atlasState.live?.lootRev)) $('lootStatus').hidden = false;

  // Position updates must continue while the separate loot request is in flight.
  void pollLoot(atlasState.live, mask);
}

function mapPoint(t: number, X: number, Z: number): [number, number] {
  let [ox, oz] = entry(origins, t - 1);

  return [X - ox, oz - Z];
}

function here(center: boolean) {
  if (!atlasState.live) return;
  if (atlasState.tier !== atlasState.live.tier - 1) {
    atlasState.tier = atlasState.live.tier - 1;
    $('tier').selectedIndex = atlasState.tier;
    $('heightFilter').selectedIndex = 0;
    build();
    fit(true);
  }

  if (center) {
    atlasState.zoom = Math.max(atlasState.zoom, 8);
    focus(...atlasState.live.point);
  }
}

type TrailPoint = (typeof atlasState.track)[number];
const trailAge = 120_000;
const trailShades = 16;
// Restored trails have no timestamps. They stay available in the full view.
let trailRecorded = new WeakMap<TrailPoint, number>();

function drawTrail(tier: number) {
  const mode = $('trail').value;
  if (mode === 'off') return;
  const track = atlasState.track;
  const recent = mode === 'recent';
  const cutoff = performance.now() - trailAge;
  let start = 0;
  if (recent) {
    start = track.length;
    while (start > 0 && (trailRecorded.get(entry(track, start - 1)) ?? -Infinity) > cutoff) start--;
  }

  const opacity = g.globalAlpha;
  let alpha = 0;
  let hasSegment = false;
  const stroke = () => {
    if (!hasSegment) return;
    hasSegment = false;
    g.globalAlpha = opacity * alpha;
    g.lineWidth = 4;
    g.strokeStyle = '#061e27b0';
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = '#53f1ca';
    g.stroke();
  };

  let prev: TrailPoint | undefined;
  for (let i = start; i < track.length; i++) {
    const point = entry(track, i);
    if (point[0] !== tier) {
      prev = undefined;
      continue;
    }
    const [_, u, v] = point;
    const older = recent ? (trailRecorded.get(point) ?? cutoff) - cutoff : trailAge;
    const nextAlpha = Math.ceil((older / trailAge) * trailShades) / trailShades;
    const connected = prev && dist([u, v], [prev[1], prev[2]]) <= 5;
    if (nextAlpha !== alpha) {
      stroke();
      alpha = nextAlpha;
      g.beginPath();
      if (connected && prev) g.moveTo(...project(prev[1], prev[2]));
    }
    if (connected) {
      g.lineTo(...project(u, v));
      hasSegment = true;
    } else g.moveTo(...project(u, v));
    prev = point;
  }

  stroke();
  g.globalAlpha = opacity;
}

function behind() {
  if (!atlasState.live || atlasState.tier + 1 !== atlasState.live.tier) return;
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  drawTrail(atlasState.live.tier);

  if ($('links').checked)
    for (let [ax, az, bx, bz] of atlasState.live.links || []) {
      let from = project(...mapPoint(atlasState.tier + 1, ax * 0.5 + 0.25, az * 0.5 + 0.25)),
        to = project(...mapPoint(atlasState.tier + 1, bx * 0.5 + 0.25, bz * 0.5 + 0.25));
      g.beginPath();
      g.moveTo(...from);
      g.lineTo(...to);
      g.setLineDash([6, 5]);
      g.strokeStyle = '#421965';
      g.lineWidth = 4;
      g.stroke();
      g.lineWidth = 2;
      g.strokeStyle = '#d99cff';
      g.stroke();
      g.setLineDash([]);
      for (let pt of [from, to]) {
        g.beginPath();
        g.arc(...pt, 5, 0, Math.PI * 2);
        g.fillStyle = '#983adc';
        g.fill();
      }
    }

  g.restore();
}

function avatar() {
  if (!atlasState.live || atlasState.live.tier !== atlasState.tier + 1) return;
  let [u, v] = project(...atlasState.live.point);
  g.save();
  g.translate(u, v);
  g.rotate(atlasState.angle + Math.atan2(atlasState.live.dx, atlasState.live.dz));
  g.beginPath();
  g.arc(0, 0, 16, 0, Math.PI * 2);
  g.fillStyle = '#08323bee';
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.moveTo(0, -15);
  g.lineTo(10, 10);
  g.lineTo(0, 5);
  g.lineTo(-10, 10);
  g.closePath();
  g.fillStyle = '#58ffda';
  g.fill();
  g.restore();
}

type State = { live: false } | Omit<Hero, 'point'>;

// Atlas.Links appends Cartography's passage type after the two cell coordinates.
const passageKinds = new Set<NonNullable<Hero['links']>[number][4]>(['grill', 'rope', 'ladder', 'portal', 'other']);

function validPassage(link: NonNullable<Hero['links']>[number]) {
  return (
    Array.isArray(link) &&
    link.length === 5 &&
    Number.isFinite(link[0]) &&
    Number.isFinite(link[1]) &&
    Number.isFinite(link[2]) &&
    Number.isFinite(link[3]) &&
    passageKinds.has(link[4])
  );
}

function update(s: State) {
  if (s.live === false) {
    offline(translate('Waiting for hero'));

    return;
  }

  if (
    s.live !== true ||
    !Number.isSafeInteger(s.id) ||
    !Number.isInteger(s.tier) ||
    !origins[s.tier - 1] ||
    ![s.x, s.y, s.z, s.dx, s.dz, s.frame].every(Number.isFinite) ||
    (s.links != null && (!Array.isArray(s.links) || !s.links.every(validPassage)))
  )
    throw Error('Invalid position');
  if (atlasState.lastFrame !== s.frame || atlasState.profile !== String(s.id)) {
    atlasState.lastFrame = s.frame;
    atlasState.lastAdvance = Date.now();
  }

  if (Date.now() - atlasState.lastAdvance > 3500) {
    offline(translate('Game paused'));

    return;
  }

  const previous = atlasState.live;
  const first = !previous || previous.id !== s.id || previous.tier !== s.tier;
  if (!previous) $('loc').disabled = $('resetTrack').disabled = false;
  const newHero = atlasState.profile !== String(s.id);
  if (newHero && previous) save('trail', atlasState.track);
  if (newHero) {
    trailRecorded = new WeakMap();
    // The camera keeps the old hero's notes and route, even on the same tier.
    for (const id of ['explorer', 'relief', 'itemPlaces', 'lab', 'tracker', 'library', 'share'] as const) $(id).close();
    atlasState.beacon = null;
    $('info').hidden = true;
    atlasState.lastSave = 0;
  }

  s.events = Array.isArray(s.events) ? s.events : null;
  if (s.progress) s.progress = localizeProgress(s.progress);
  const point = mapPoint(s.tier, s.x, s.z);
  atlasState.live = Object.assign(s, { point });
  updateLoot();
  if (atlasState.profile !== String(s.id)) switchHero(String(s.id));
  if (s.progress?.class && (first || !previous?.progress?.class)) window.dispatchEvent(new Event('hero-ready'));
  const signature = JSON.stringify([s.events, s.progress?.books, s.quest, s.journal?.found]);
  if (signature !== atlasState.lastEvent) {
    atlasState.automatic = automaticSteps(s.events);
    atlasState.lastEvent = signature;
    routeUI();
  }

  let prev = atlasState.track[atlasState.track.length - 1];
  if (!prev || prev[0] !== s.tier || dist(point, [prev[1], prev[2]]) > 0.55) {
    const recorded: TrailPoint = [s.tier, +point[0].toFixed(2), +point[1].toFixed(2)];
    trailRecorded.set(recorded, performance.now());
    atlasState.track.push(recorded);
    if (atlasState.track.length > 6000) atlasState.track.shift();
    if (Date.now() - atlasState.lastSave > 2500) {
      save('trail', atlasState.track);
      atlasState.lastSave = Date.now();
    }
  }

  if ($('follow').checked) here(true);
  else if (first && $('autoTier').checked) here(false);
  if (first || previous.x !== s.x || previous.z !== s.z || previous.y !== s.y)
    window.dispatchEvent(new Event('atlas-position'));
  $('status').textContent = translate('● Hero ') + s.id + ' · ' + translate('Tier ') + s.tier;
  $('metrics').textContent = [s.hp, s.maxHp, s.sp, s.maxSp, s.kills, s.secrets, s.total, s.locks, s.artifacts].every(
    Number.isFinite,
  )
    ? translate('Health ') +
      s.hp +
      '/' +
      s.maxHp +
      translate('   · Stamina ') +
      s.sp +
      '/' +
      s.maxSp +
      translate('   · Kills ') +
      s.kills +
      translate('   · Secrets ') +
      s.secrets +
      '/' +
      s.total +
      translate('   · Locks ') +
      s.locks +
      translate('   · Artifacts ') +
      s.artifacts
    : '';
  atlasState.renderProgress();
  if ($('lab').open) window.dispatchEvent(new Event('live-update'));
  $('status').title = 'X ' + s.x + '   Y ' + s.y + '   Z ' + s.z;
  $('linkCount').textContent = String(s.links?.length ?? '—');
  draw();
}

function offline(msg: string) {
  $('loc').disabled = $('resetTrack').disabled = true;
  if (atlasState.live) {
    save('trail', atlasState.track);
    atlasState.live = null;
    updateLoot();
    window.dispatchEvent(new Event('atlas-position'));
    atlasState.automatic = {};
    atlasState.lastEvent = '';
    $('status').title = '';
    routeUI();
  }

  atlasState.renderProgress();
  if ($('lab').open) window.dispatchEvent(new Event('live-update'));
  $('status').textContent = msg;
  $('metrics').textContent = '';
  $('linkCount').textContent = '—';
  draw();
}

// A cleared trail says nothing about checked steps or other heroes. A reload
// can also leave this tab's data available before a hero reconnects.
function hasTabProgress() {
  if (atlasState.profile !== 'offline') return true;
  try {
    return backup().entries.length > 0;
  } catch {
    return false;
  }
}

function disconnected() {
  if (webLive) {
    const help = $('liveHelp');
    // Reconnect also leaves this tab during a temporary outage. Check once
    // when the hint opens, instead of reading storage on every failed poll.
    if (ended || help.hidden) {
      const hint = help.querySelector('span');
      const progress = hasTabProgress();
      $('backupLive').hidden = !progress;
      if (hint) {
        hint.textContent = translate(
          progress
            ? 'Download a backup before reconnecting to keep this tab’s progress.'
            : ended
              ? 'Confirm the connection again on the mod page.'
              : 'Keep both tabs open. Live will retry automatically.',
        );
      }
    }
    help.hidden = false;
  }
  offline(translate('Game disconnected'));
}

async function poll() {
  if (ended) return;
  try {
    const state = await readSnapshot(
      1800,
      (signal) => readLive('state', liveMask(enabled, atlasState.veil), signal),
      () => !ended && !!atlasState.live,
    );
    if (ended) return;
    update(state as State);
    if (webLive) $('liveHelp').hidden = true;
  } catch {
    disconnected();
  }

  if (!ended) setTimeout(poll, atlasState.live ? pollInterval : 950);
}

function startLive() {
  $('loc').disabled = $('resetTrack').disabled = true;
  $('loc').onclick = () => here(true);
  $('follow').onchange = () => {
    if ($('follow').checked) here(true);
  };

  $('links').onchange = $('trail').onchange = draw;
  $('resetTrack').onclick = () => {
    if (atlasState.live && confirm(translate('Delete this trail?'))) {
      atlasState.track = [];
      save('trail', atlasState.track);
      draw();
    }
  };

  window.addEventListener('pagehide', () => {
    if (atlasState.live) save('trail', atlasState.track);
  });
  new ResizeObserver(() => {
    if (atlasState.width !== c.clientWidth || atlasState.height !== c.clientHeight) resize();
  }).observe(c);
  startPlanner();
  if (hosted) {
    const connect = $('connectLive');
    connect.hidden = false;
    connect.href = webLive
      ? mapRoot + '?lang=' + document.documentElement.lang
      : connectUrl(document.documentElement.lang);
    if (webLive) {
      connect.textContent = translate('Return to planner');
      connect.onclick = endSession;
      const retry = $('retryLive');
      retry.href = connectUrl(document.documentElement.lang);
      retry.onclick = endSession;
      retry.hidden = false;
      $('backupLive').onclick = downloadBackup;
      window.addEventListener('atlas-disconnected', disconnected);
    } else $('liveHelp').hidden = false;
  }

  if (!standalone) {
    window.addEventListener('atlas-layers', updateLoot);
    $('clear').addEventListener('click', updateLoot);
    $('veil').addEventListener('change', updateLoot);
    void poll();
  }
}

export { behind, avatar, startLive };
