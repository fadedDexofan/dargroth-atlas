import type { Rect } from './comparison.js';
import { entry } from './entry.js';
import { emphasize } from './terms.js';
import { translate } from './language.js';
import { key, atlasState, $, rr, info, panel, g, dist, standalone } from './ui.js';
import { finished, save } from './storage.js';
import { textChecks } from './story.js';
import { routes } from './catalog.js';
import { draw, build, focus, resize, project } from './map.js';

const beforeStep: Record<string, number[]> = {
  '0_4': [3],
  '0_9': [6, 7, 8],
  '0_11': [10],
  '2_3': [2],
  '2_5': [4],
  '2_7': [1, 3],
  '3_7': [3, 4, 5, 6],
  '3_14': [7, 9, 10, 11, 12, 13],
  '3_15': [1, 2],
};

const heroMilestones: Record<string, string> = {
  Page: translate('Paladin’s page'),
  BellNote: translate('Bell ringer’s note'),
  Paladin: translate('Paladin'),
  AvallorPedestalActivated: translate('Avallor pedestal activated'),
  SoolObeliskActivated: translate('Sool obelisk activated'),
  AstralColliderActivated: translate('Astral Collider activated'),
  DeepTowerVisited: translate('Deep Tower visited'),
  SavedComrade: translate('Warrior rescued'),
  StellarAnvilRepaired: translate('Stellar anvil restored'),
  AvallorTombRepaired: translate('Avallor’s tomb restored'),
  WarriorAltarOath: translate('Oath taken'),
  YargeeBurried: translate('Yargee buried'),
  GreatBellActivated: translate('Great Bell rung'),
  ForgeHeartActivated: translate('Forge Heart started'),
  TeralixorLegacyReceived: translate('Teralixor’s legacy received'),
  HolyBeaconActivated: translate('Beacon lit'),
  ThreeHeadedBooksSealed: translate('Books sealed'),
};

function requirements() {
  const current = key(atlasState.step),
    needs = beforeStep[current] || [];
  const left = needs.filter((j) => !finished(atlasState.tier + '_' + j));
  if (left.length && !finished(current)) {
    const row = document.createElement('div');
    row.className = 'needs';
    row.textContent = translate('First') + ' ';
    for (const n of left) {
      const a = document.createElement('button'),
        j = atlasState.plan?.[atlasState.tier]?.indexOf(n) ?? n;
      a.textContent = '№' + (j + 1) + (atlasState.veil ? '' : ' ' + entry(entry(routes, atlasState.tier), j)[2]);
      a.onclick = () => go(j);
      row.append(a);
    }

    $('detail').append(row);
  }

  if (atlasState.tier === 3 && atlasState.live?.progress) {
    const book = atlasState.live.progress.books.find((b) => booksByRoute[current] === b.id);
    if (book) {
      const row = document.createElement('div');
      row.className = 'needs';
      row.textContent =
        (book.read == null ? '—' : book.read ? translate('Already read') : translate('Unread')) +
        ' · ' +
        (book.held == null ? '—' : book.held ? translate('In inventory') : translate('Not in inventory'));
      $('detail').append(row);
    }
  }
}

const booksByRoute: Record<string, string> = {
  '3_9': 'artifact_grimoire_song',
  '3_10': 'artifact_grimoire_voices',
  '3_11': 'artifact_grimoire_doors',
  '3_12': 'artifact_grimoire_dream',
  '3_13': 'artifact_grimoire_roots',
};

function routeUI() {
  const steps = entry(routes, atlasState.tier);
  if (atlasState.tier !== atlasState.oldTier) {
    rr.classList.remove('mobile');
    atlasState.oldTier = atlasState.tier;
    atlasState.step = Math.max(
      0,
      steps.findIndex((_v, j) => !finished(key(j))),
    );
  }

  const q = entry(steps, atlasState.step);
  const complete = steps.filter((_, j) => finished(key(j))).length;
  $('bar').style.width = (100 * complete) / steps.length + '%';
  $('guide').setAttribute(
    'aria-expanded',
    String(innerWidth < 850 ? rr.classList.contains('mobile') : !rr.classList.contains('collapsed')),
  );
  $('brief').textContent = atlasState.veil
    ? translate('Guide')
    : (complete === steps.length ? translate('Tier complete') + ' · ' : finished(key(atlasState.step)) ? '✓ ' : '') +
      (atlasState.step + 1) +
      ' · ' +
      q[2];
  $('progress').textContent =
    translate('TIER ') + (atlasState.tier + 1) + '   /   ' + complete + translate(' OF ') + steps.length;
  const category = document.createElement('small');
  category.textContent = q[3].toUpperCase() + ' · ' + (atlasState.step + 1);
  const heading = document.createElement('h2');
  heading.textContent = q[2];
  const instruction = document.createElement('span');
  instruction.textContent = q[4];
  $('detail').replaceChildren(category, heading, emphasize(instruction));
  requirements();
  const tip = storyHint(key(atlasState.step));
  if (tip) {
    let box = document.createElement('details');
    box.className = 'needs';
    let summary = document.createElement('summary');
    summary.textContent = translate('Conditions and consequences');
    const conditions = document.createElement('span');
    conditions.textContent = tip;
    box.append(summary, emphasize(conditions));
    $('detail').append(box);
  }

  const currentId = key(atlasState.step);
  if (tip || textChecks[currentId]) {
    const check = document.createElement('button');
    check.id = 'stageChecks';
    check.textContent = translate('Stage details');
    check.onclick = () => window.dispatchEvent(new CustomEvent('story-open', { detail: currentId }));
    $('detail').append(check);
  }

  // Until Live identifies the active hero, a mark would go to the wrong profile.
  const waiting = !standalone && !atlasState.live;
  $('complete').classList.toggle('done', finished(currentId));
  $('complete').disabled = waiting || !!atlasState.automatic[currentId];
  $('complete').textContent = atlasState.automatic[currentId]
    ? translate('✓ Game')
    : finished(currentId)
      ? translate('✓ Done')
      : translate('Mark');
  $('prev').disabled = !atlasState.step;
  $('next').disabled = atlasState.step === steps.length - 1;
  const focused = document.activeElement;
  const list = $('steps');
  const activeIndex = [...list.children].findIndex((node) => node.contains(focused));
  list.replaceChildren();
  steps.forEach((r, j) => {
    let b = document.createElement('button');
    const hidden = atlasState.veil && j !== atlasState.step && !finished(key(j));
    const number = document.createElement('span');
    number.textContent = String(j + 1);
    b.append(number, hidden ? '•••' : r[2]);
    let cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = finished(key(j));
    const automatic = !!atlasState.automatic[key(j)];
    cb.disabled = waiting || automatic;
    cb.setAttribute('aria-label', hidden ? String(j + 1) : r[2]);
    cb.onclick = (e) => {
      e.stopPropagation();
      if (!toggleStep(j)) e.preventDefault();
    };

    const row = document.createElement('div');
    const hitArea = document.createElement('label');
    hitArea.append(cb);
    row.append(hitArea, b);
    if (j === atlasState.step) b.setAttribute('aria-current', 'step');
    if (automatic) b.insertAdjacentHTML('beforeend', translate('<b class=via>game</b>'));
    row.className = j === atlasState.step ? 'step sel' : 'step';
    b.onclick = () => go(j);
    list.append(row);
  });
  // A player can check off a distant step without changing the map destination.
  let visibleRow = list.children[atlasState.step];
  if (activeIndex >= 0 && focused) {
    const row = list.children[activeIndex];
    const replacement = row?.querySelector(focused.tagName);
    if (replacement instanceof HTMLElement && !replacement.matches(':disabled')) {
      replacement.focus({ preventScroll: true });
      visibleRow = row;
    }
  }

  if (
    visibleRow instanceof HTMLElement &&
    (visibleRow.offsetTop < list.scrollTop ||
      visibleRow.offsetTop + visibleRow.offsetHeight > list.scrollTop + list.clientHeight)
  )
    list.scrollTop = visibleRow.offsetTop - Math.min(60, Math.max(0, list.clientHeight - visibleRow.offsetHeight));
  draw();
}

function go(j: number, zoomIn = true) {
  $('follow').checked = false;
  atlasState.step = j;
  rr.scrollTop = 0;
  routeUI();
  info.hidden = true;
  panel.classList.add('hide');
  $('number').checked = true;
  if (innerWidth < 850) {
    rr.classList.remove('mobile');
    $('guide').setAttribute('aria-expanded', 'false');
    $('brief').focus({ preventScroll: true });
  }

  if (zoomIn) {
    const [u, v] = entry(entry(routes, atlasState.tier), atlasState.step);
    atlasState.beacon = $('mapPins').checked ? null : [atlasState.tier, u, v];
    $('heightFilter').selectedIndex = 0;
    build();
    atlasState.fitMode = 0;
    atlasState.zoom = Math.max(7, Math.min(17, Math.min(atlasState.width, atlasState.height) / 40));
    focus(u, v);
  }
}

const routeWarning = document.createElement('div');
routeWarning.className = 'saveWarning';
routeWarning.setAttribute('role', 'alert');
$('controls').after(routeWarning);

export function toggleDone(id: string) {
  if (atlasState.automatic[id]) return true;
  const done = { ...atlasState.done, [id]: !atlasState.done[id] };
  if (!save('done', done)) return false;
  atlasState.done = done;
  routeWarning.textContent = '';
  routeUI();
  return true;
}

function toggleStep(j: number) {
  if (toggleDone(key(j))) return true;
  routeWarning.textContent = translate(
    'Could not save this change. Check your browser storage settings or free up space.',
  );
  return false;
}

$('complete').onclick = () => toggleStep(atlasState.step);
$('prev').onclick = () => go(atlasState.step - 1);
$('next').onclick = () => go(atlasState.step + 1);
$('locate').onclick = () => go(atlasState.step);
let routeOpener = $('guide');
$('guide').onclick = (event) => {
  if (innerWidth < 850) {
    const opened = rr.classList.toggle('mobile');
    if (opened) routeOpener = event.currentTarget === $('brief') ? $('brief') : $('guide');
    rr.scrollTop = 0;
    panel.classList.add('hide');
    info.hidden = true;
    routeUI();
    if (event.detail === 0) (opened ? $('closeRoute') : routeOpener).focus({ preventScroll: true });
  } else {
    const closed = rr.classList.toggle('collapsed');
    routeUI();
    resize();
    if (closed) $('guide').focus({ preventScroll: true });
  }
};

$('brief').onclick = $('guide').onclick;
$('number').onchange = draw;

function placeSteps(controls: Rect[]) {
  atlasState.spots = [];
  if (!$('mapPins').checked || !$('number').checked || $('heightFilter').selectedIndex) return;
  g.save();
  // The toolbar moves from a column to a row in short windows.
  const nav = $('plus').parentElement;
  if (!nav) throw Error('Missing map toolbar');
  const left = nav.offsetLeft - 18,
    top = nav.offsetTop - 18;
  const steps = entry(routes, atlasState.tier);
  for (let j of steps.map((_v, j) => j).sort((a, b) => Number(b === atlasState.step) - Number(a === atlasState.step))) {
    if (atlasState.veil && j !== atlasState.step && !finished(key(j))) continue;
    const [x, z] = entry(steps, j);
    let [u, v] = project(x, z),
      X = u,
      Y = v;
    if (X < 0 || X > atlasState.width || Y < 0 || Y > atlasState.height) continue;
    let r = 0;
    while (
      (X < 15 ||
        X > atlasState.width - 15 ||
        Y < 15 ||
        Y > atlasState.height - 15 ||
        (X > left && Y > top) ||
        controls.some(([l, r, t, b]) => X >= l && X <= r && Y >= t && Y <= b) ||
        atlasState.spots.some(([a, b]) => Math.hypot(X - a, Y - b) < 29)) &&
      r < 64
    ) {
      r++;
      X = u + Math.cos(r * 2.4) * (27 + Math.floor(r / 9) * 15);
      Y = v + Math.sin(r * 2.4) * (27 + Math.floor(r / 9) * 15);
    }

    if (r === 64) continue;
    if (r) {
      g.beginPath();
      g.moveTo(u, v);
      g.lineTo(X, Y);
      g.lineWidth = 3;
      g.strokeStyle = '#142027';
      g.stroke();
      g.lineWidth = 1;
      g.strokeStyle = '#efc27d';
      g.stroke();
    }

    atlasState.spots.push([X, Y, j]);
  }

  g.restore();
}

// Route leaders and point leaders can cross an earlier badge. Paint the
// numbered disks only after both layouts have drawn their connections.
function paintSteps() {
  if (!atlasState.spots.length) return;
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 12px system-ui';
  for (const [X, Y, j] of atlasState.spots) {
    g.beginPath();
    if (j === atlasState.step) {
      g.arc(X, Y, 17, 0, 7);
      g.strokeStyle = '#ffca75';
      g.lineWidth = 2;
      g.stroke();
      g.beginPath();
    }

    g.arc(X, Y, j === atlasState.step ? 14 : 11.5, 0, 7);
    g.fillStyle = j === atlasState.step ? '#ffc66d' : finished(key(j)) ? '#57d3ab' : '#19333d';
    g.fill();
    g.strokeStyle = j === atlasState.step ? '#151d22' : '#f3ce8b';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = j === atlasState.step || finished(key(j)) ? '#11222a' : '#fff0d1';
    g.fillText(String(j + 1), X, Y + 0.5);
  }

  g.restore();
}

function routeHit() {
  const { pressPoint } = atlasState;
  if (!pressPoint) return false;
  const s = atlasState.spots.find(([X, Y]) => dist(pressPoint, [X, Y]) < 14);
  if (!s) return false;
  atlasState.step = s[2];
  info.hidden = true;
  panel.classList.add('hide');
  if (innerWidth < 850) {
    routeOpener = $('guide');
    rr.classList.add('mobile');
  } else if (rr.classList.contains('collapsed')) {
    rr.classList.remove('collapsed');
    resize();
  }

  routeUI();

  return true;
}

export function storyHint(id: string) {
  const q = atlasState.live?.quest;

  const checks: Record<string, string> = {
    '0_12': translate('Ringing the bell draws creatures from Tier II.'),
    '1_3': translate(
      'Find a page of the Four Towers adept’s diary to ask Aygred about his brother. The skull alone will not unlock this question.',
    ),
    '1_6': translate(
      'Collect all six parts of Avallor’s Testament before speaking to the spirit. An active pedestal blessing changes the dialogue.',
    ),
    '2_6': translate(
      'Find the Chief Architect’s Notes and read all three volumes of The Great Engineer. This opens dialogue options but does not guarantee the reward.',
    ),
    '1_7': translate('Burying Yargee and speaking with Aygred are separate events.'),
    '2_7': translate('Speak to Teralixor before leaving if you want his legacy.'),
    '3_8': translate(
      'Read The Forbidden Archive or The Last Copy before the first conversation. Three Voices opens another topic. Returning Grallion lifts Aygred’s curse and leaves the five-book reward available.',
    ),
    '3_14': translate(
      'If Aygred cursed you, return Grallion first. For the five books, choose just one reward — increase your willpower, remove an eligible trait or lift a curse.',
    ),
    '3_15': translate('The 0.4 route ends here.'),
  };
  let text = checks[id] || '';
  if (typeof q?.diary11 === 'boolean' && id === '1_3')
    text += q.diary11 ? translate(' ✓ Diary found.') : translate(' Diary not found yet.');
  if (q && id === '3_8' && q.grallionReturned) text += translate(' ✓ Grallion returned.');
  if (q && id === '3_14' && q.returned != null)
    text +=
      ' · ' +
      q.returned +
      '/5' +
      (q.rewardUsed
        ? translate(' · Reward claimed')
        : q.sealed === true && q.rewardUsed === false
          ? translate(' · Reward available')
          : q.sealed === false && q.active && q.returned === 5
            ? translate(' · Ready to seal')
            : '');

  return text;
}

export { go, placeSteps, paintSteps, routeHit, routeUI, beforeStep, heroMilestones };
