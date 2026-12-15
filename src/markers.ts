import { activeAreas } from './zones.js';
import { entry, required } from './entry.js';
import type { Pixel, Rect } from './comparison.js';
import type { Projection, LayerName } from './interactions.js';
import type { Row } from './map-layers.js';
import { decorate, pointKeys, describe } from './art.js';
import {
  markerFlag,
  isLiveGroup,
  layerOrder,
  groundItems,
  containerLoot,
  liveCreatures,
  refreshStack,
} from './map-layers.js';
import { linkButtons, sceneLayers, layerSets, layerNames, outline } from './interactions.js';
import { closestBadge, connection, describeLink, placeLabel } from './comparison.js';
import { translate, compass } from './language.js';
import { panel, $, info, enabled, standalone, atlasState, cycle, g, dist, rr } from './ui.js';
import { areaHits, draw, build, focus, project } from './map.js';
import { routeUI } from './route.js';
import { layoutPoints, paintPoints } from './interiors.js';
import { groups, poi, pointInfo, groupAvailable, poiRevision, linkedPoints, interactionIndex } from './catalog.js';

panel.classList.add('hide');
$('show').onclick = (event) => {
  const closed = panel.classList.toggle('hide');
  if (!closed) panel.scrollTop = 0;
  info.hidden = true;
  rr.classList.remove('mobile');
  routeUI();
  if (event.detail === 0) $(closed ? 'show' : 'closeLayers').focus({ preventScroll: true });
};

$('clear').onclick = () => {
  enabled.clear();
  zoomLayers.clear();
  sync();
  draw();
};

$('furniture').onchange = draw;

function sync() {
  // Hide layers the current plan cannot draw, keeping the player's checkbox choices.
  const filtered = $('heightFilter').selectedIndex !== 0;
  const mode = $('dim').selectedIndex;
  $('number').closest('.options')?.toggleAttribute('hidden', filtered);
  $('names').closest('label')?.toggleAttribute('hidden', !!atlasState.veil);
  $('furniture').disabled = !!atlasState.veil || (mode !== 0 && mode !== 3);
  $('furniture').closest('label')?.toggleAttribute('hidden', $('furniture').disabled);
  routeUI();

  info.hidden = true;
  $('groups').replaceChildren();
  const lists = [$('isoGroups'), $('exGroups')];
  for (const list of lists) list.replaceChildren();
  const counts = new Uint32Array(groups.length);
  for (const [group] of entry(poi, atlasState.tier)) counts[group] = required(counts[group]) + 1;
  layerOrder.forEach((j) => {
    const [name, color, symbol] = entry(groups, j);
    const count = entry(counts, j);
    if (!groupAvailable(j, atlasState.veil)) return;
    const el = document.createElement('div');
    el.dataset.group = String(j);
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.dataset.layer = String(j);
    box.type = 'checkbox';
    const icon = document.createElement('b');
    icon.style.color = color;
    icon.textContent = symbol;
    icon.ariaHidden = 'true';
    label.append(box, icon, name);
    el.append(label);
    if (layerSets.Loot.includes(j)) {
      const mode = document.createElement('small');
      mode.className = 'zoomOnly';
      mode.textContent = translate('On zoom');
      label.append(mode);
    }

    const change = (event: Event) => {
      const field = event.currentTarget;
      if (!(field instanceof HTMLInputElement)) return;
      toggleLayer(j, field.checked);
      applyLayers(field.checked);
    };

    box.onchange = change;
    for (const list of lists) {
      const copy = label.cloneNode(true);
      if (!(copy instanceof HTMLLabelElement)) throw Error('Missing layer label');
      const field = copy.querySelector('input');
      if (!field) throw Error('Missing layer checkbox');
      field.onchange = change;
      const total = document.createElement('span');
      total.textContent = String(count);
      copy.append(total);
      list.append(copy);
    }

    const num = document.createElement('button');
    num.title = translate('Next location');
    el.append(num);
    setCount(num, j, count);
    num.onclick = () => {
      let key = atlasState.tier + '-' + j;
      let arr = entry(poi, atlasState.tier)
        .filter((o) => o[0] === j)
        .sort((a, b) => b[6] - a[6]);
      if (!arr.length) return;
      cycle[key] = ((cycle[key] ?? -1) + 1) % arr.length;
      const pt = entry(arr, cycle[key]);
      toggleLayer(j, true);
      showPins(true);
      $('heightFilter').selectedIndex = 0;
      build();
      atlasState.zoom = Math.max(atlasState.zoom, 14);
      focus(pt[1], pt[2]);
      atlasState.pressPoint = [atlasState.width / 2, atlasState.height / 2];
      pick(pt[9], j);
      atlasState.pressPoint = null;
    };

    $('groups').append(el);
  });
  reflectLayers();
}

function setCount(button: HTMLButtonElement, j: number, count: number) {
  button.textContent = String(count);
  button.ariaLabel = entry(groups, j)[0] + ' · ' + count + ' · ' + button.title;
  button.disabled = !count;
}

let refreshCard: (() => void) | null = null;
window.addEventListener('atlas-loot', () => {
  for (const group of [groundItems, containerLoot, liveCreatures]) {
    const button = document.querySelector('#groups [data-group="' + group + '"] button');
    if (!(button instanceof HTMLButtonElement)) continue;
    const count = entry(poi, atlasState.tier).filter((o) => o[0] === group).length;
    setCount(button, group, count);
    for (const field of document.querySelectorAll('.sceneLayers [data-layer="' + group + '"]')) {
      const total = field.parentElement?.lastElementChild;
      if (total) total.textContent = String(count);
    }
  }

  if (refreshCard) refreshCard();
  atlasState.bins = [];
  draw();
});

const selectionCache: Map<number, { signature: string; rows: Row[] }> = new Map();
// A layer can be on at every scale, on at close range, or off.
// Both the menu and the renderer read the same choices.
const zoomLayers = new Set(layerSets.Loot);

function selected(id: number) {
  return enabled.has(id) || (!atlasState.veil && zoomLayers.has(id));
}

export const detailZoom = 6;

function visible(zoom = atlasState.zoom, tier = atlasState.tier) {
  const detail = zoom >= detailZoom && zoomLayers.size > 0 && !atlasState.veil;
  const F = $('heightFilter').selectedIndex;
  const signature = [poiRevision, F, detail, !!atlasState.veil, zoomLayers.has(7), zoomLayers.has(15), ...enabled].join(
    '/',
  );
  const cached = selectionCache.get(tier);
  if (cached?.signature === signature) return cached.rows;

  const rows = entry(poi, tier)
    .filter(
      ([j, , , Y, , chance, active]) =>
        groupAvailable(j, atlasState.veil) &&
        (enabled.has(j) || (detail && zoomLayers.has(j) && active && !chance)) &&
        (!F || F === (Y < -1.6 ? 2 : Y > 1.6 ? 3 : 1)),
    )
    .sort((a, b) => b[0] - a[0]);
  selectionCache.set(tier, { signature, rows });

  return rows;
}

// Every camera reads the same explicit layers. Only the zoom-dependent
// automatic item overlay and the physical camera cut vary with the view.
const masters = ['mapPins', 'points3', 'exPins'] as const;
const autoBoxes = ['autoLoot', 'isoAuto', 'exAuto'] as const;

const quick: Map<HTMLInputElement, LayerName> = new Map();
for (const prefix of ['iso', 'ex']) {
  for (const name of layerNames) {
    const box = $(prefix === 'iso' && name === 'Loot' ? 'loot3' : prefix + name);
    if (!(box instanceof HTMLInputElement)) throw Error('Missing layer switch ' + name);
    quick.set(box, name);
    box.onchange = () => {
      const state = layerNames.map((k) => (k === name ? box.checked : undefined));
      const next = sceneLayers(enabled, ...state);
      for (const id of layerSets[name]) {
        if (groupAvailable(id, atlasState.veil)) toggleLayer(id, next.has(id));
      }

      applyLayers(box.checked);
    };
  }
}

function toggleLayer(id: number, value: boolean) {
  zoomLayers.delete(id);

  if (value) enabled.add(id);
  else enabled.delete(id);
}

const areaBoxes = document.querySelectorAll<HTMLInputElement>('input[data-area]');
for (const box of areaBoxes) {
  const key = box.dataset.area;
  if (key !== 'water' && key !== 'rest' && key !== 'risk' && key !== 'curses' && key !== 'secrets')
    throw Error('Unknown map area');
  box.onchange = () => {
    if (box.checked) activeAreas.add(key);
    else activeAreas.delete(key);
    applyLayers();
  };
}

function reflectLayers() {
  for (const box of areaBoxes) {
    box.disabled = !!atlasState.veil;
    box.checked = !box.disabled && Array.from(activeAreas).some((key) => key === box.dataset.area);
  }

  const veil = atlasState.veil;
  for (const id of autoBoxes) {
    $(id).checked = !veil && zoomLayers.size > 0;
    $(id).disabled = !!veil || layerSets.Loot.every((layer) => enabled.has(layer));
  }

  for (const [box, name] of quick) {
    const ids = layerSets[name].filter((id) => groupAvailable(id, veil));
    const count = ids.filter(selected).length;
    box.disabled = !ids.length;
    box.checked = count > 0;
    box.indeterminate = count > 0 && count < ids.length;
  }

  for (const box of document.querySelectorAll('#groups input, .sceneLayers [data-layer]')) {
    if (!(box instanceof HTMLInputElement)) continue;
    const id = Number(box.dataset.layer);
    box.checked = selected(id);
    const mode = box.parentElement?.querySelector<HTMLElement>('.zoomOnly');
    if (mode) mode.hidden = !!veil || !zoomLayers.has(id);
  }
}

function showPins(value: boolean) {
  for (const id of masters) $(id).checked = value;
}

function applyLayers(reveal = false) {
  if (reveal) showPins(true);
  reflectLayers();
  // The open plan card carries the way back to the guide. Keep it behind
  // the camera only while its own marker remains enabled.
  const { inspected } = atlasState;
  if (!$('relief').open || !currentVisit || !$('mapPins').checked || !inspected || !visible().includes(inspected))
    info.hidden = true;
  atlasState.bins = [];
  window.dispatchEvent(new Event('atlas-layers'));
  draw();
}

for (const id of masters)
  $(id).onchange = () => {
    showPins($(id).checked);
    applyLayers();
  };

for (const id of autoBoxes)
  $(id).onchange = () => {
    zoomLayers.clear();
    if ($(id).checked) {
      for (const layer of layerSets.Loot) if (!enabled.has(layer)) zoomLayers.add(layer);
    }
    applyLayers($(id).checked);
  };

// Reserve transient overlays after clustering. A blocked anchor passed to the
// cluster layout can drop an entire group in a crowded corner.
function clearOverlays(overlays: Rect[], controls: Rect[], left: number, top: number) {
  if (!overlays.length) return;
  const { width, height, bins, spots } = atlasState;
  const covered = (x: number, y: number) => overlays.some(([l, r, t, b]) => x >= l && x <= r && y >= t && y <= b);
  if (!spots.some(([x, y]) => covered(x, y)) && !bins.some(({ u, v }) => covered(u, v))) return;

  const blocked: Rect[] = [...overlays, ...controls, [left - 4, width, top - 4, height]];
  const occupied: [number, number][] = [];
  for (const [x, y] of spots) if (!covered(x, y)) occupied.push([x, y]);
  for (const { u, v } of bins) if (!covered(u, v)) occupied.push([u, v]);
  for (const spot of spots) {
    const [x, y] = spot;
    if (!covered(x, y)) continue;
    const next = placeLabel(x, y, width, height, blocked, occupied, 18, 32);
    occupied.push(next);
    [spot[0], spot[1]] = next;
    g.save();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(...next);
    g.lineWidth = 3;
    g.strokeStyle = '#142027';
    g.stroke();
    g.lineWidth = 1;
    g.strokeStyle = '#efc27d';
    g.stroke();
    g.restore();
  }
  for (const bin of bins) {
    if (!covered(bin.u, bin.v)) continue;
    const next = placeLabel(bin.u, bin.v, width, height, blocked, occupied, 14, 31);
    occupied.push(next);
    [bin.u, bin.v] = next;
  }
}

function dots(controls: Rect[], overlays: Rect[]) {
  if (!$('mapPins').checked) {
    atlasState.bins = [];

    return;
  }

  const nav = $('plus').parentElement;
  if (!nav) throw Error('Missing map toolbar');
  const left = nav.offsetLeft - 14,
    top = nav.offsetTop - 14;
  atlasState.bins = layoutPoints(
    visible(),
    project,
    atlasState.width,
    atlasState.height,
    atlasState.spots,
    atlasState.zoom,
    controls,
    {
      left,
      top,
      x: atlasState.offsetX,
      y: atlasState.offsetY,
      cos: Math.cos(atlasState.angle),
      sin: Math.sin(atlasState.angle),
    },
  );
  clearOverlays(overlays, controls, left, top);
  // A call zone is an area, not the location of a monster.
  if (enabled.has(23) && !atlasState.veil) {
    const bounds = entry(interactionIndex, atlasState.tier).boxes;

    const flat: Projection = (x, _y, z) => project(x, z);
    for (const bin of atlasState.bins)
      for (const row of bin.rows) {
        if (row[0] !== 23) continue;
        const boxes = bounds[row[9]];
        if (boxes) outline(g, { boxes, color: entry(groups, 23)[1], group: 23 }, flat, false);
      }
  }

  // A link denotes an interaction, never a walkable path. Respect layer and height filters.
  if (!info.hidden && atlasState.inspected && !atlasState.veil) {
    const row = atlasState.inspected,
      boxes = entry(interactionIndex, atlasState.tier).boxes[row[9]];
    if (boxes && row[0] !== 23)
      outline(g, { boxes, color: entry(groups, row[0])[1], group: row[0] }, (x, _y, z) => project(x, z), true);
    const links = linkedPoints(atlasState.tier, row, false);
    if (links.length) {
      const shown = visible();
      for (const { row: target } of links)
        if (shown.includes(target)) connection(g, project(row[1], row[2]), project(target[1], target[2]));
    }
  }

  paintPoints(g, atlasState.bins, groups);
}

let fromHero: HTMLDivElement | undefined;

function updateHeroRange() {
  if (!fromHero || info.hidden) return;
  const { live, inspected: row, tier } = atlasState;
  const text =
    live && row && live.tier === tier + 1
      ? translate('From hero') +
        ' · ' +
        describeLink([null, live.point[0], live.point[1], live.y], row, translate, compass)
      : '';
  if (fromHero.textContent !== text) fromHero.textContent = text;
  if (fromHero.hidden !== !text) fromHero.hidden = !text;
}

if (!standalone) window.addEventListener('atlas-position', updateHeroRange);

function coordinateText([, u, v, h, , , , kind, name, id]: Row) {
  return ['X ' + u, 'Z ' + v, 'Y ' + h + translate(' m'), '#' + id, kind, name].join('\u00a0· ');
}

export type PointAction = (actions: HTMLElement) => void;

type PointVisit = { opener: HTMLElement; action: PointAction | undefined };
let currentVisit: PointVisit | undefined;

function pick(preferred?: Row[9], group?: number, visit?: PointVisit) {
  const { pressPoint } = atlasState;
  if (!pressPoint) return;
  const pins = $('mapPins').checked || preferred != null;
  // One transform can host both a quest action and an ordinary door.
  const requested = (row: Row) => row[9] === preferred && row[0] === group;

  const distance = (o: Row) => dist(pressPoint, project(o[1], o[2]));
  const bin = pins && !preferred && closestBadge(atlasState.bins, ...pressPoint, 14);
  let hits = bin ? bin.rows.slice() : pins ? visible().filter((o) => distance(o) < 14) : [];
  if (!preferred && !atlasState.veil && !bin) {
    for (const hit of areaHits) {
      if (Math.hypot(hit.x - pressPoint[0], hit.y - pressPoint[1]) <= hit.radius && !hits.includes(hit.row))
        hits.push(hit.row);
    }
  }
  hits.sort((a, b) => Number(requested(b)) - Number(requested(a)) || distance(a) - distance(b));
  currentVisit = undefined;
  refreshCard = null;
  info.hidden = !hits.length;
  if (!hits.length) return;
  panel.classList.add('hide');
  let index = 0;

  let lastStock: string | undefined;
  let coordinates: HTMLDivElement;

  function card(restoreDirection?: number) {
    const row = entry(hits, index);
    const [j, , , , title] = row;
    atlasState.inspected = row;
    info.replaceChildren();

    function make<Tag extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: Tag, text: string, cls?: string) {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      parent.append(el);

      return el;
    }

    const header = hits.length > 1 ? make(info, 'div', '', 'pointPager') : info;
    if (hits.length > 1) {
      for (const delta of [-1, 1]) {
        if (delta === 1) make(header, 'span', index + 1 + ' / ' + hits.length);
        const b = make(header, 'button', delta < 0 ? '‹' : '›');
        b.ariaLabel = translate(delta < 0 ? 'Previous object' : 'Next object');
        if (restoreDirection === delta) b.focus({ preventScroll: true });
        b.onclick = (event) => {
          index = (index + delta + hits.length) % hits.length;
          card(event.detail === 0 ? delta : undefined);
        };
      }
    }

    const close = make(header, 'button', '', 'dismiss');
    close.id = 'close';
    close.title = translate('Close');
    close.ariaLabel = close.title;
    close.onclick = (event) => {
      // Esc, Enter and Space should return to the toolbar even after paging
      // through a stack or coming back from a nested locations dialog.
      if (!event.detail && info.contains(document.activeElement)) visit?.opener.focus({ preventScroll: true });
      currentVisit = undefined;
      info.hidden = true;
      draw();
    };

    currentVisit = requested(row) ? visit : undefined;
    const item = currentVisit?.action;
    const titleRow = item ? make(info, 'div', '', 'itemPointTitle') : info;
    const heading = make(titleRow, 'h3', title);
    const { hint, flag: status, stock } = pointInfo(atlasState.tier, row, atlasState.veil);
    const flag = markerFlag(row, status, atlasState.veil);
    if (item) {
      // Where a status is available it can share a line with the way back,
      // leaving the full title and the pickup condition visible on phones.
      const actions = make(flag ? info : titleRow, 'div', '', 'itemPointActions');
      if (flag) make(actions, 'div', flag, 'pointFlag');
      item(actions);
      if (header === info) (flag ? titleRow : actions).append(close);
    }
    heading.style.color = entry(groups, j)[1];
    lastStock = JSON.stringify(stock);
    if (!atlasState.veil) decorate(heading, pointKeys(row));
    if (!standalone) {
      fromHero = make(info, 'div', '', 'pointFlag fromHero');
      fromHero.title = translate('Straight-line distance and height difference');
      updateHeroRange();
    }
    if (flag && !item) make(info, 'div', flag, 'pointFlag');
    if (hint || stock) describe(make(info, 'p', '', 'pointHint'), hint, stock);
    const links = linkedPoints(atlasState.tier, row, atlasState.veil);
    if (links.length)
      linkButtons(make(info, 'div', '', 'pointLinks'), row, links, translate, compass, (target) =>
        jumpTo(atlasState.tier, target[1], target[2], target[0], target[9]),
      );
    if (links.length) {
      const compare = make(info, 'button', translate('Compare in relief'), 'comparePair');
      compare.onclick = () => window.dispatchEvent(new Event('atlas-compare'));
    }

    const bar = make(info, 'div', '', 'objectsBar');
    const zoom = make(bar, 'button', '+');
    zoom.ariaLabel = zoom.title = translate('Zoom in');
    zoom.onclick = () => {
      const [, u, v] = entry(hits, index);
      atlasState.fitMode = 0;
      atlasState.zoom = Math.min(160, Math.max(24, atlasState.zoom * 2));
      focus(u, v, atlasState.width / 2, (atlasState.height - info.offsetHeight) / 2);
    };

    const open = make(bar, 'button', '3D');
    open.ariaLabel = translate('Free camera in 3D');
    open.onclick = () => $('reliefBtn').click();
    const details = make(info, 'details', '');
    make(details, 'summary', translate('Coordinates and ID'));
    coordinates = make(details, 'div', coordinateText(row));
    info.scrollTop = 0;
    draw();
  }

  if (hits.some((row) => row[0] === 7 || isLiveGroup(row[0])))
    refreshCard = () => {
      const next = !info.hidden && refreshStack(hits, index, visible());
      if (!next) {
        refreshCard = null;
        currentVisit = undefined;
        atlasState.beacon = null;
        atlasState.inspected = null;
        info.hidden = true;
        info.replaceChildren();

        return;
      }

      const before = entry(hits, index);
      const changed = hits.length !== next.rows.length || index !== next.index;
      hits = next.rows;
      index = next.index;
      const after = entry(hits, index);
      atlasState.inspected = after;
      if (
        (after[0] !== 7 || lastStock === JSON.stringify(pointInfo(atlasState.tier, after, atlasState.veil).stock)) &&
        !changed &&
        (before === after || JSON.stringify(before) === JSON.stringify(after))
      )
        return;
      // A creature can move on each snapshot. Keep focus and the open details in place.
      if (!changed && after[0] === liveCreatures && before[8] === after[8] && before[4] === after[4]) {
        coordinates.textContent = coordinateText(after);
        updateHeroRange();

        return;
      }

      const expanded = info.querySelector('details')?.open;
      const returning = info.querySelector('.itemReturn:focus');
      const scroll = info.scrollTop;
      card();
      const details = info.querySelector('details');
      if (details) details.open = !!expanded;
      info.scrollTop = scroll;
      if (returning) info.querySelector<HTMLButtonElement>('.itemReturn')?.focus({ preventScroll: true });
    };

  card();
  const [x, y] = pressPoint;
  if (x < info.offsetLeft + info.offsetWidth + 20 && y > info.offsetTop - 34) {
    const [, u, v] = entry(hits, 0);
    atlasState.fitMode = 0;
    // A narrow card can leave only the zoom controls beside it. Fit the 36 px
    // selection ring above the card or, with a horizontal toolbar, to its right.
    const above = info.offsetTop;
    const right = info.offsetLeft + info.offsetWidth;
    const narrow = atlasState.width - right - 52 < 38;
    if (above > 90 || (narrow && above >= 38)) focus(u, v, atlasState.width / 2, above / 2);
    else if (narrow) focus(u, v, (atlasState.width + right) / 2, above + info.offsetHeight / 2);
    else focus(u, v, (atlasState.width + info.offsetWidth - 52) / 2, atlasState.height / 2);
  }
}

function spotlight(): Pixel | null {
  const coords =
    !info.hidden && atlasState.inspected
      ? atlasState.inspected
      : atlasState.beacon?.[0] === atlasState.tier
        ? atlasState.beacon
        : null;
  if (!coords) return null;
  const area = areaHits.find((hit) => hit.row === coords);
  return area ? [area.x, area.y] : project(coords[1], coords[2]);
}

function jumpTo(
  n: number,
  u: number,
  v: number,
  group?: number,
  id?: Row[9],
  preserveView = false,
  visit?: PointVisit,
) {
  // Relief and 3D restore the selected row on the plan. Keep its way back
  // only for the same open card, since IDs can repeat across tiers or groups.
  const { inspected, tier } = atlasState;
  if (preserveView && !info.hidden && inspected && tier === n && inspected[0] === group && inspected[9] === id)
    visit ??= currentVisit;
  if (group != null && !preserveView) showPins(true);
  info.hidden = true;
  $('follow').checked = false;
  atlasState.tier = n;
  $('tier').selectedIndex = n;
  if (!preserveView) $('heightFilter').selectedIndex = 0;
  if (
    !preserveView &&
    group != null &&
    !(
      zoomLayers.has(group) &&
      !atlasState.veil &&
      entry(poi, n).some((row) => row[0] === group && row[9] === id && row[6] && !row[5])
    )
  )
    toggleLayer(group, true);
  rr.classList.add('collapsed');
  rr.classList.remove('mobile');
  panel.classList.add('hide');
  atlasState.beacon = [atlasState.tier, u, v];
  build();
  if (!preserveView) atlasState.angle = 0;
  atlasState.fitMode = 0;
  atlasState.zoom = preserveView ? Math.max(atlasState.zoom, 14) : 14;
  focus(u, v);
  if (group != null) {
    atlasState.pressPoint = project(u, v);
    pick(id, group, visit);
  }
}

export { sync, visible, dots, spotlight, pick, jumpTo };
