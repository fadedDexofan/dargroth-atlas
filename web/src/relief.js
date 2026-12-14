import { frameControls, probeFrame, recordFrame } from './frame-stats.js';
import { isLiveGroup, refreshStack } from './map-layers.js';
import { describe } from './art.js';
import { explore } from './explore.js';
import { markerSummary, describeLink, drawPair, pairView, placePair } from './comparison.js';
import { outline } from './interactions.js';
import { translate, compass } from './language.js';
import { $, atlasState, info, key } from './ui.js';
import {
  terrainMask,
  containers,
  loadBacking,
  data,
  surveys,
  routes,
  groups,
  interiors,
  pointInfo,
  linkedPoints,
  interactionIndex,
} from './catalog.js';
import { jumpTo, visible } from './markers.js';
import { draw, world, fit, focus as centerPlan } from './map.js';
import { fitTier } from './spectator.js';
import { finished } from './storage.js';
import { createReliefGPU } from './relief-gpu.js';
import { createSchematicCache, raster } from './surface.js';
import { layoutScene, paintPoints, reliefHit } from './interiors.js';

/**
 * @typedef {import('./map-layers.js').Row} Row
 * @typedef {import('./comparison.js').Pixel} Pixel
 * @typedef {import('./relief-gpu.js').Diagram} Diagram
 * @typedef {import('./comparison.js').Pin & {
 *   row?: Row, group?: number, id?: number | string, title?: string, step?: number,
 *   hero?: boolean, note?: boolean
 * }} Point
 * @typedef {Point & { text: string, color: string }} Badge
 * @typedef {{ x: number, y: number, items: Point[], anchor?: Pixel, radius?: number }} Target
 */

/** @param {HTMLCanvasElement} canvas */
function context(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error('Relief canvas unavailable');

  return ctx;
}

function initRelief() {
  const d = $('relief'),
    canvas = $('terrain'),
    ctx = context(canvas);
  const surface = document.createElement('canvas'),
    solid = context(surface);
  // Undefined until first use. A failed or lost context switches this page
  // to the independent WebAssembly path, including its depth picker.
  /** @type {ReturnType<typeof createReliefGPU> | undefined} */
  let gpu;

  function fallback() {
    gpu?.canvas.remove();
    gpu = null;
    viewKey = '';
    pick = null;
    canvas.dataset.renderer = 'wasm';
  }

  function lost() {
    fallback();
    schedule();
  }

  /** @param {Row} row */
  const containerId = (row) => (row[0] === 7 ? row[9] : row[10]?.containerId);
  /** @type {Row[] | null} */
  let renderedRows;
  /** @type {Map<number, Pixel>} */
  const pointers = new Map();
  const schematic = createSchematicCache();
  const pairs = $('pair3');
  /** @type {ReturnType<typeof fromRow> | null} */
  let paired = null;
  /** @type {ReturnType<typeof linkedPoints>} */
  let links = [];
  let fullTier = false,
    fitPair = false;
  /** @type {WeakMap<object, number>} */
  let noteHeights = new WeakMap();
  /** @type {Diagram | null} */
  let model = null;
  /** @type {ReturnType<typeof raster> | null} */
  let pick = null;
  /** @type {Target[]} */
  let targets = [];
  /** @type {Point | null | undefined} */
  let selection;
  /** @type {number[]} */
  let routeY;
  /** @type {Pixel | null} */
  let start = null;
  /** @type {number} */
  let layer;
  /** @type {number} */
  let ox;
  /** @type {number} */
  let oy;
  /** @type {number} */
  let scale;
  /** @type {number} */
  let yaw;
  /** @type {number} */
  let pitch;
  let raf = 0,
    renderedWidth = 0,
    renderedHeight = 0,
    viewKey = '',
    move = false;

  let settling = 0,
    continuous = false,
    pickScale = 1;

  // Only the terrain preview changes resolution. DOM controls, the ruler and
  // all marker hit boxes stay in CSS coordinates throughout the gesture.
  function motion() {
    // A single wheel notch, key press or slider step is already the final
    // pose. Avoid an extra low-density frame followed by a visible redraw.
    continuous = !!settling || pointers.size > 0;
    clearTimeout(settling);
    settling = window.setTimeout(() => {
      settling = 0;
      if (continuous) {
        continuous = false;
        schedule();
      }
    }, 180);
    schedule();
  }

  canvas.addEventListener('atlas-stats', schedule);

  function schedule() {
    if (!raf)
      raf = requestAnimationFrame((now) => {
        raf = 0;
        if (d.open && model && !$('explorer').open) {
          render(model, now);
        }
      });
  }

  /**
   * @param {Diagram} model
   * @param {number} frameTime
   */
  function render(model, frameTime) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderedWidth = w;
    renderedHeight = h;
    const cut = +$('cut').value,
      stretch = +$('stretch').value;
    if ($('cutOut').value !== String(cut)) $('cutOut').value = String(cut);
    if ($('stretchOut').value !== String(stretch)) $('stretchOut').value = String(stretch);
    if (paired && fitPair && selection?.row) {
      ({ ox, oy, scale } = pairView(selection.row, paired.row, w, h, yaw, pitch, stretch));
    }

    const cos = Math.cos(yaw),
      sin = Math.sin(yaw),
      tilt = Math.sin(pitch),
      rise = Math.cos(pitch);
    const ratio = Math.min(Math.max(1.5, devicePixelRatio), 2, Math.sqrt(2400000 / (w * h)));
    const W = Math.round(w * ratio),
      H = Math.round(h * ratio);
    const density = continuous ? Math.min(ratio, 1, Math.sqrt(360000 / (w * h))) : ratio;
    const sw = Math.round(w * density),
      sh = Math.round(h * density);
    const decor = $('decor3').checked && !atlasState.veil && scale >= 3;
    const length = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((n) => n * scale >= 45) || 200;
    const id = [
      sw,
      sh,
      density,
      ratio,
      w,
      h,
      ox,
      oy,
      pitch,
      yaw,
      scale,
      cut,
      stretch,
      $('walls3').checked,
      decor,
    ].join('/');
    if (id !== viewKey || probeFrame(canvas)) {
      const view = {
        X: sw / 2,
        Y: sh / 2,
        cos,
        sin,
        tilt,
        rise,
        stretch,
        scale: scale * density,
        detailScale: scale * ratio,
        grid: length,
        density,
        ox,
        oy,
      };
      const walls = $('walls3').checked;
      try {
        if (gpu === undefined) gpu = createReliefGPU(lost);
        if (gpu) {
          pick = gpu.draw(model, view, cut, walls, decor);
          // Composite the terrain below markers. Live updates can refresh the
          // overlay without copying any WebGL pixels into a 2D canvas.
          const ground = gpu.canvas;
          if (!ground.isConnected) {
            ground.id = 'reliefGround';
            ground.setAttribute('aria-hidden', 'true');
            canvas.before(ground);
          }

          ground.style.width = sw / density + 'px';
          ground.style.height = sh / density + 'px';
        }
      } catch (error) {
        console.warn('Relief switched to WebAssembly', error);
        fallback();
      }

      if (!gpu) {
        if (surface.width !== sw || surface.height !== sh) {
          surface.width = sw;
          surface.height = sh;
        }

        pick = raster(solid, model, view, cut, walls, decor);
      }

      const renderer = gpu ? 'webgl2' : 'wasm';
      if (canvas.dataset.renderer !== renderer) canvas.dataset.renderer = renderer;
      pickScale = density;
      viewKey = id;
    }

    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w + 1, h + 1);
    /**
     * @param {number} u
     * @param {number} v
     * @returns {Pixel}
     */
    const project = (u, v, y = 0) => [
      w / 2 + scale * ((u - ox) * cos - (v - oy) * sin),
      h / 2 + scale * (((u - ox) * sin + (v - oy) * cos) * tilt - y * stretch * rise),
    ];
    /**
     * @param {Pixel} a
     * @param {Pixel} b
     */
    const line = (a, b) => {
      ctx.moveTo(...a);
      ctx.lineTo(...b);
    };

    if (!gpu) {
      const extent = Math.hypot(w, h) / (scale * tilt);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#9cc3b216';
      ctx.beginPath();
      for (let i = -Math.ceil(extent / length); i <= Math.ceil(extent / length); i++) {
        const x = (Math.round(ox / length) + i) * length,
          y = (Math.round(oy / length) + i) * length;
        line(project(x, oy - extent), project(x, oy + extent));
        line(project(ox - extent, y), project(ox + extent, y));
      }

      ctx.stroke();
      ctx.drawImage(surface, 0, 0, sw / pickScale, sh / pickScale);
    }

    // Replacing text invalidates layout immediately before the hit regions are measured.
    const ruler = $('scale3'),
      angle = $('pitch3');
    const caption = length + translate(' m');
    const degrees = Math.round((pitch * 180) / Math.PI) + '°';
    if (ruler.textContent !== caption) ruler.textContent = caption;
    if (angle.textContent !== degrees) angle.textContent = degrees;
    const width = length * scale + 'px';
    if (ruler.style.width !== width) {
      ruler.style.width = width;
      $('sceneFrame').style.setProperty('--ruler', width);
    }

    const arrow = $('north3').firstElementChild;
    if (arrow instanceof SVGElement) arrow.style.transform = 'rotate(' + yaw + 'rad)';
    const top = pitch === Math.PI / 2;
    if ($('top3').getAttribute('aria-pressed') !== String(top)) {
      $('top3').setAttribute('aria-pressed', String(top));
      $('iso3').setAttribute('aria-pressed', String(!top));
    }

    targets = [];
    renderedRows = null;

    recordFrame(canvas, gpu ? 'WebGL 2' : 'Rust · WASM', frameTime, [
      ox,
      oy,
      scale,
      yaw,
      pitch,
      cut,
      stretch,
    ]);
    const controls = [ruler, angle].map((el) => [
      el.offsetLeft - 14,
      el.offsetLeft + el.offsetWidth + 14,
      el.offsetTop - 14,
      el.offsetTop + el.offsetHeight + 14,
    ]);
    controls.push(...frameControls(canvas));
    const pairLabels =
      paired && selection && !atlasState.veil
        ? placePair(
            [selection, paired].map((p) => project(p.u, p.v, p.h)),
            w,
            h,
            controls,
          )
        : null;
    const reserved = pairLabels ? pairLabels.slice() : [];
    /**
     * @param {number} x
     * @param {number} y
     */
    const blocked = (x, y) => controls.some(([l, r, t, b]) => x >= l && x <= r && y >= t && y <= b);

    /** @type {Target | undefined} */
    let highlight;

    /**
     * @param {Badge} p
     * @param {boolean} active
     */
    function badge(p, active) {
      const [x, y] = project(p.u, p.v, p.h);
      if (p.h > cut || x < 0 || x > w || y < 0 || y > h) return;
      let a = x,
        b = y;
      for (let i = 0; i < 48; i++) {
        if (
          a > 15 &&
          b > 15 &&
          a < w - 15 &&
          b < h - 15 &&
          !blocked(a, b) &&
          !reserved.some(([u, v]) => Math.hypot(a - u, b - v) < 31)
        )
          break;
        const r = 32 + Math.floor(i / 10) * 16;
        a = x + Math.cos(i * 2.4) * r;
        b = y + Math.sin(i * 2.4) * r;
      }

      if (blocked(a, b) || a < 14 || a > w - 14 || b < 14 || b > h - 14) return;
      if (a !== x || b !== y) {
        ctx.beginPath();
        const dist = Math.hypot(x - a, y - b);
        const span = reserved.some(([u, v]) => Math.hypot(x - u, y - v) < 15)
          ? Math.max(0, 1 - 16 / dist)
          : 1;
        line([a, b], [a + (x - a) * span, b + (y - b) * span]);
        ctx.strokeStyle = '#182329';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.strokeStyle = '#f2d299';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      ctx.fillStyle = active ? p.color : '#13292e';
      ctx.strokeStyle = active ? '#122126' : p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(a, b, active ? 14 : 12, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.font = 'bold 12px system-ui';
      ctx.fillStyle = active ? '#112327' : p.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.text, a, b + 0.5);
      const badgeTarget = { x: a, y: b, items: [p] };
      targets.push(badgeTarget);
      if (
        selection &&
        ((p.step != null && selection.step === p.step) ||
          (p.hero && selection.hero) ||
          (p.note && selection.note && p.u === selection.u && p.v === selection.v))
      )
        highlight = badgeTarget;
      reserved.push([a, b]);
    }

    if (!atlasState.veil && selection?.row && selection.h <= cut) {
      for (const pt of [selection, paired]) {
        if (!pt?.row) continue;
        const group = pt.row[0];
        const boxes = interactionIndex[layer].boxes[pt.row[9]];
        if (boxes)
          outline(ctx, { boxes, color: groups[group][1], group }, (x, y, z) => project(x, z, y), true);
      }
    }

    if ($('points3').checked) {
      if ($('number').checked && !$('heightFilter').selectedIndex) {
        const order = routes[layer]
          .map((_, j) => j)
          .sort((a, b) => Number(b === atlasState.step) - Number(a === atlasState.step));
        for (const j of order) {
          if (atlasState.veil && j !== atlasState.step && !finished(key(j))) continue;
          const [u, v, title] = routes[layer][j];
          badge(
            {
              u,
              v,
              h: routeY[j],
              title,
              step: j,
              text: String(j + 1),
              color: finished(key(j)) ? '#82dfbd' : '#ffce80',
            },
            j === atlasState.step,
          );
        }
      }

      /** @type {Row[]} */
      const current = visible(scale, layer);
      const rows = current.filter((row) => row[3] <= cut);
      /**
       * @param {number} u
       * @param {number} v
       * @param {number} y
       * @param {Row} row
       */
      const anchor = (u, v, y, row) => {
        const id = containerId(row);
        const frame = decor && !fullTier && typeof id === 'number' && model.frames.get(id);

        return frame && frame.y <= cut ? project(frame.x, frame.z, frame.y) : project(u, v, y);
      };

      const bins = layoutScene(rows, anchor, w, h, reserved, scale, controls);
      paintPoints(ctx, bins, groups);
      for (const b of bins) {
        const items = b.rows.map(fromRow);
        /** @type {Target} */
        const target = { x: b.u, y: b.v, items };
        if (b.connector && (b.x !== b.u || b.y !== b.v)) target.anchor = [b.x, b.y];
        if (selection?.row && b.rows.includes(selection.row)) highlight = target;
        targets.push(target);
        reserved.push([b.u, b.v]);
      }

      // Hold the existing filtered list, resolve mesh IDs only on a tap.
      if (decor) renderedRows = rows;

      // The terrain and note coordinates are fixed until the dialog closes.
      // Editing a note creates a new row, including after a profile switch.
      for (const row of atlasState.notes) {
        const [n, u, v, title] = row;
        if (n !== layer) continue;
        let h = noteHeights.get(row);
        if (h === undefined) {
          h = nearest(u, v);
          noteHeights.set(row, h);
        }

        badge({ u, v, title, h, note: true, text: '✦', color: '#f39863' }, false);
      }
    }

    const live = atlasState.live;
    if (live?.tier === layer + 1)
      badge(
        {
          u: live.point[0],
          v: live.point[1],
          h: live.y,
          hero: true,
          title: translate('Hero'),
          text: '●',
          color: '#48ffc8',
        },
        true,
      );
    if (selection && paired && pairLabels) {
      drawPair(ctx, selection, paired, project, targets, pairLabels);
    } else if (selection && selection.h <= cut) {
      const [x, y] = highlight
        ? [highlight.x, highlight.y]
        : project(selection.u, selection.v, selection.h);
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, Math.PI * 2);
      ctx.strokeStyle = '#142631';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#ffedbc';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  /** @param {Row} row */
  function fromRow(row) {
    const [group, u, v, h, title, , , , , id] = row;

    return { group, u, v, h, title, id, row };
  }

  /**
   * @param {number} x
   * @param {number} y
   */
  function nearest(x, y) {
    if (!model) return 0;
    let best = Infinity,
      value = 0;
    for (let k = 0; k < model.floorCount; k += 3) {
      const dist = (model.xyz[k] - x) ** 2 + (model.xyz[k + 1] - y) ** 2;
      if (dist < best) {
        best = dist;
        value = model.xyz[k + 2];
      }
    }

    return value;
  }

  /** @type {Point[]} */
  let stack = [];
  let index = 0;

  /** @param {Point[]} [points] */
  function select(points = [], j = 0) {
    stack = points;
    index = j;
    selection = stack[j];
    paired = null;
    fitPair = false;
    links = selection?.row ? linkedPoints(layer, selection.row, atlasState.veil) : [];
    $('target3').hidden = true;
    $('pairBar').hidden = !links.length;
    pairs.replaceChildren();
    if (links.length) {
      pairs.add(new Option(translate('Compare linked locations'), ''));
      for (const [i, { label, row }] of links.entries()) {
        pairs.add(new Option(translate(label) + ' · ' + row[4] + ' · #' + row[9], String(i)));
      }
    }

    $('more3').hidden = points.length < 2;
    $('more3').textContent = j + 1 + ' / ' + points.length + ' ›';
    $('locate3').disabled = !selection;
    $('object3').textContent =
      selection?.title || translate(selection ? 'Map point' : 'Select a location or marker');
    readSelection();
    schedule();
  }

  function readSelection() {
    const details = selection?.row && pointInfo(layer, selection.row, atlasState.veil);
    let text = translate('Rotate the map or zoom into a room');
    if (selection) {
      const { u: x, v: z, h: y, group, step } = selection;
      if (selection.row || selection.note || selection.hero || step != null) {
        const summary = markerSummary(
          { x, y, z, step, title: selection.title ?? '', hero: selection.hero },
          layer,
          atlasState.live,
          selection.hero
            ? translate('Tier ') + (layer + 1)
            : selection.note
              ? translate('Custom marker')
              : group != null
                ? groups[group]?.[0]
                : undefined,
          details?.flag,
          translate,
        );
        const hint = step != null && !atlasState.veil ? routes[layer][step][4] : details?.hint;
        text = [summary, hint].filter(Boolean).join(' · ');
      } else
        text = 'X ' + x.toFixed(1) + ' · Z ' + z.toFixed(1) + ' · Y ' + y.toFixed(2) + translate(' m');
    }

    describe($('read3'), text, details && 'stock' in details ? details.stock : undefined);
  }

  function compare() {
    if (!selection?.row || atlasState.veil || pairs.value === '') {
      if (selection) focus(selection, 21);

      return;
    }

    paired = fromRow(links[+pairs.value].row);
    fullTier = false;
    fitPair = true;
    if (Math.max(selection.h, paired.h) > +$('cut').value) $('cut').value = '10';
    $('object3').textContent = 'A · ' + selection.title + '  /  B · ' + paired.title;
    describe(
      $('read3'),
      translate('Straight line') + ' · ' + describeLink(selection.row, paired.row, translate, compass),
    );
    $('target3').hidden = false;
    schedule();
  }

  pairs.onchange = compare;
  $('target3').onclick = () => {
    if (paired) focus(paired, 21);
  };

  window.addEventListener('atlas-loot', () => {
    if (!d.open) return;
    if (selection?.group === 7 && !paired) readSelection();
    if (stack.some((p) => p.group != null && isLiveGroup(p.group))) {
      const rows = stack.map((p) => p.row);
      const next = rows.every((row) => row !== undefined)
        ? refreshStack(rows, index, visible(10, layer))
        : null;
      if (next) select(next.rows.map(fromRow), next.index);
      else select();
    }

    targets = [];
    renderedRows = null;
    schedule();
  });

  $('more3').onclick = () => select(stack, (index + 1) % stack.length);

  function resetAngles() {
    yaw = -0.48;
    pitch = 0.87;
    $('cut').value = '10';
  }

  function home() {
    resetAngles();
    showTier();
  }

  function showTier() {
    fullTier = true;
    frameTier();
    select();
  }

  function frameTier() {
    if (!fullTier || !model || !d.open) return;
    ({ ox, oy, scale } = fitTier(model, {
      yaw,
      pitch,
      stretch: +$('stretch').value,
      cut: +$('cut').value,
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      rows: $('points3').checked ? visible(0, layer) : [],
    }));
  }

  /**
   * @param {Point} point
   * @param {number} zoom
   */
  function focus(point, zoom) {
    fullTier = false;
    scale = zoom;
    const offset = (point.h * +$('stretch').value) / Math.tan(pitch);
    ox = point.u - offset * Math.sin(yaw);
    oy = point.v - offset * Math.cos(yaw);
    if (point.h > +$('cut').value) $('cut').value = '10';
    // Recentring on a camera position is not a tap on the floor.
    select($('points3').checked && point.title ? [point] : []);
  }

  /** @param {boolean} open */
  function settings(open) {
    $('scenePanel').hidden = !open;
    $('settings3').setAttribute('aria-expanded', String(open));
  }

  $('closeSettings3').onclick = () => settings(false);
  $('settings3').onclick = () => settings(!!$('scenePanel').hidden);

  /** @param {boolean} camera */
  async function openRelief(camera, compareLinks = false) {
    const tier = atlasState.tier;
    const backing = await loadBacking(tier);
    if (tier !== atlasState.tier || d.open) return;
    layer = tier;
    $('reliefTitle').textContent = translate('Relief · Tier ') + (layer + 1);
    $('sceneName').textContent = $('tier').selectedOptions[0].textContent.split(' · ').pop() ?? '';
    noteHeights = new WeakMap();
    // The schematic cache always builds the level diagram alongside the navigation floor.
    model = /** @type {Diagram} */ (
      schematic(
        data[layer],
        terrainMask[layer],
        surveys[layer],
        interiors[layer].props,
        atlasState.veil ? null : containers[layer],
        backing,
      )
    );
    routeY = routes[layer].map(([u, v]) => nearest(u, v));
    viewKey = '';
    settings(false);
    move = false;
    $('move3').setAttribute('aria-pressed', 'false');
    $('decor3').checked = $('furniture').checked;
    $('decor3').disabled = atlasState.veil;
    d.showModal();
    resetAngles();
    if (!info.hidden && atlasState.inspected)
      focus(fromRow(atlasState.inspected), Math.max(21, atlasState.zoom));
    else if (!atlasState.fitMode) {
      const [u, v] = world(atlasState.width / 2, atlasState.height / 2);
      yaw = atlasState.angle - 0.38;
      focus({ u, v, h: nearest(u, v) }, atlasState.zoom);
    } else showTier();

    if (camera) openCamera('plan');
    else if (compareLinks && links.length) {
      pairs.value = '0';
      compare();
    }
  }

  $('reliefBtn').onclick = () => openRelief(true);
  $('openRelief').onclick = () => openRelief(false);
  window.addEventListener('atlas-compare', () => openRelief(false, true));

  $('goal3').onclick = () => {
    const j = atlasState.step,
      [u, v, title] = routes[layer][j];
    settings(false);
    focus({ u, v, h: routeY[j], title, step: j }, Math.max(14, Math.min(30, canvas.clientWidth / 30)));
  };

  $('explore3').onclick = () => openCamera('relief');

  /** @param {'relief' | 'plan'} origin */
  function openCamera(origin) {
    if (!model) return;
    settings(false);
    const start = selection || (!fullTier ? { u: ox, v: oy, h: nearest(ox, oy) } : null);

    /** @param {Point} point @param {'relief' | 'plan'} [view] */
    function back(point, view = origin) {
      if (point.group != null && isLiveGroup(point.group)) {
        /** @type {Row[]} */
        const rows = visible(10, layer);
        const current = rows.find((row) => row[9] === point.id);
        point = current ? fromRow(current) : { u: point.u, v: point.v, h: point.h };
      }

      if (view === 'plan') showPlan(point);
      else focus(point, Math.max(14, scale));
    }

    explore(layer, model, start, routeY, back);
  }

  $('home3').onclick = home;
  $('iso3').onclick = () => {
    if (paired) fitPair = true;
    pitch = 0.8;
    yaw = -0.48;
    frameTier();
    schedule();
  };

  $('top3').onclick = () => {
    if (paired) fitPair = true;
    pitch = Math.PI / 2;
    yaw = 0;
    frameTier();
    schedule();
  };

  $('north3').onclick = () => {
    yaw = 0;
    frameTier();
    schedule();
  };

  $('move3').onclick = () => {
    move = !move;
    $('move3').setAttribute('aria-pressed', String(move));
  };

  // All switches use the selected object first, then the current view centre.
  // Switching alone must not change the route step, filter or layer choices.
  /** @param {Point | null | undefined} point */
  function showPlan(point) {
    d.close();
    if (point?.row) {
      jumpTo(layer, point.u, point.v, point.group, point.id, true);

      return;
    }

    info.hidden = true;
    if (!point && fullTier) {
      fit(true);

      return;
    }

    atlasState.fitMode = 0;
    atlasState.zoom = point ? Math.max(14, scale) : scale;
    centerPlan(point?.u ?? ox, point?.v ?? oy);
  }

  $('reliefClose').onclick = () => showPlan(selection);
  d.oncancel = (e) => {
    e.preventDefault();
    if (!$('scenePanel').hidden) settings(false);
    else showPlan(selection);
  };

  d.onclose = () => {
    if (!d.open) {
      clearTimeout(settling);
      settling = 0;
      continuous = false;
      pointers.clear();
      model = pick = paired = selection = null;
      stack = targets = links = [];
      renderedRows = null;
      pairs.replaceChildren();
      viewKey = '';
      surface.width = canvas.width = 1;
      if (gpu) {
        try {
          gpu.release();
        } catch {
          fallback();
        }
      }

      draw();
    }
  };

  function go() {
    if (!selection) return;
    showPlan(selection);
  }

  $('locate3').onclick = go;

  /**
   * @param {number} dx
   * @param {number} dy
   */
  function pan(dx, dy) {
    fullTier = false;
    fitPair = false;
    const a = dx / scale,
      b = dy / (scale * Math.sin(pitch));
    ox -= a * Math.cos(yaw) + b * Math.sin(yaw);
    oy -= b * Math.cos(yaw) - a * Math.sin(yaw);
  }

  /** @param {number} f */
  function magnify(f, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
    const next = Math.min(160, Math.max(0.22, scale * f)),
      k = next / scale;
    scale = next;
    pan((1 - k) * (x - canvas.clientWidth / 2), (1 - k) * (y - canvas.clientHeight / 2));
    motion();
  }

  $('plus3').onclick = () => magnify(1.5);
  $('minus3').onclick = () => magnify(1 / 1.5);
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-e.deltaY * 0.0018), e.offsetX, e.offsetY);
  };

  canvas.onpointerdown = (e) => {
    settings(false);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    start = pointers.size === 1 && e.button === 0 ? [e.offsetX, e.offsetY] : null;
  };

  canvas.onpointermove = (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const x = e.offsetX - old[0],
      y = e.offsetY - old[1];
    if (start && Math.hypot(e.offsetX - start[0], e.offsetY - start[1]) <= 5) return;
    start = null;
    const other = [...pointers.values()].find((p) => p !== old);
    if (other) {
      const a = Math.hypot(old[0] - other[0], old[1] - other[1]);
      const b = Math.hypot(e.offsetX - other[0], e.offsetY - other[1]);
      if (a > 2 && b > 2) magnify(b / a, (other[0] + old[0]) / 2, (other[1] + old[1]) / 2);
      pan(x / 2, y / 2);
    } else if (move || e.shiftKey || e.buttons === 2) pan(x, y);
    else {
      fullTier = false;
      yaw += x * 0.008;
      pitch = Math.max(0.2, Math.min(Math.PI / 2, pitch + y * 0.007));
    }

    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    motion();
  };

  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    start = null;
  };

  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!start || !pick) return;
    // Opening or closing an inventory can resize the canvas before the next
    // frame. The displayed bitmap, marker targets and depth buffer still use
    // the previous dimensions. Map the tap back into that frame.
    const [px, py] = start;
    start = null;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const x = (px * renderedWidth) / w,
      y = (py * renderedHeight) / h;
    const target = reliefHit(targets, x, y);
    if (!target && renderedRows && $('points3').checked) {
      const id = pick.container(x * pickScale, y * pickScale);
      const rows = id == null ? [] : renderedRows.filter((row) => containerId(row) === id);
      if (rows.length) {
        select(rows.map(fromRow));

        return;
      }
    }

    const pos = !target && pick(x * pickScale, y * pickScale);
    select(target?.items || (pos ? [{ u: pos[0], v: pos[1], h: pos[2] }] : []));
  };

  canvas.ondblclick = go;
  canvas.onkeydown = (e) => {
    /** @type {Record<string, Pixel>} */
    const keys = {
      ArrowUp: [0, 45],
      ArrowDown: [0, -45],
      ArrowLeft: [45, 0],
      ArrowRight: [-45, 0],
    };
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault();
      pan(...keys[e.key]);
      motion();
    }

    if (e.key === '+' || e.key === '=') magnify(1.5);
    if (e.key === '-') magnify(1 / 1.5);
    if (e.key === 'Home') home();
  };

  $('stretch').oninput = () => {
    frameTier();
    motion();
  };

  $('walls3').onchange = $('decor3').onchange = () => schedule();
  window.addEventListener('atlas-layers', () => {
    if (!d.open) return;
    targets = [];
    renderedRows = null;
    frameTier();
    if (!$('points3').checked || stack.some((p) => p.row && !visible(scale, layer).includes(p.row)))
      select();
    else schedule();
  });

  $('cut').oninput = () => {
    frameTier();
    select();
    motion();
  };

  new ResizeObserver(() => {
    if (renderedWidth !== canvas.clientWidth || renderedHeight !== canvas.clientHeight) {
      frameTier();
      schedule();
    }
  }).observe(canvas);
  window.addEventListener('atlas-position', () => {
    if (!d.open) return;
    if (layer !== atlasState.tier) {
      $('explorer').close();
      d.close();

      return;
    }

    const live = atlasState.live;
    if (selection?.hero) {
      if (live?.tier !== layer + 1) select();
      else Object.assign(selection, { u: live.point[0], v: live.point[1], h: live.y });
    }

    if (selection && !paired) readSelection();
    schedule();
  });
}

export { initRelief };
