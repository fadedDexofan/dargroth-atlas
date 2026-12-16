import { paintAreas } from './zones.js';
import { entry } from './entry.js';
import type { Pixel, Pin, Rect } from './comparison.js';
import type { Row } from './map-layers.js';
import { frameControls, probeFrame, recordFrame } from './frame-stats.js';
import { markerFlag, isLiveGroup, refreshStack } from './map-layers.js';
import { describe } from './art.js';
import { explore } from './explore.js';
import { liveHudControls, mountLiveHud } from './live-hud.js';
import {
  closestBadge,
  badgeProximity,
  markerSummary,
  selectionRing,
  describeLink,
  drawPair,
  pairView,
  placePair,
  placeLabel,
} from './comparison.js';
import { outline } from './interactions.js';
import { translate, compass } from './language.js';
import { $, atlasState, info, key } from './ui.js';
import {
  suspended,
  zoneLayers,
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
import { type Bin, layoutScene, paintPoints, reliefHit } from './interiors.js';

export type Point = Pin & {
  row?: Row;
  group?: number;
  id?: number | string;
  title?: string;
  landmark?: true;
  pickedFloor?: true;
  step?: number;
  hero?: boolean;
  note?: boolean;
};
type Badge = Point & { text: string; color: string };
type Note = { pin: Badge; dx: number; dy: number; frame: number };
type Target = { x: number; y: number; items: Point[]; anchor?: Pixel; radius?: number };

// The spiral is identical for all labels and camera poses.
const offsets = Array.from({ length: 128 }, (_, i): Pixel => {
  const r = 32 + Math.floor(i / 10) * 16;
  return [Math.cos(i * 2.4) * r, Math.sin(i * 2.4) * r];
});

function context(canvas: HTMLCanvasElement) {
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
  let gpu: ReturnType<typeof createReliefGPU> | undefined;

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

  const containerId = (row: Row) => (row[0] === 7 ? row[9] : row[10]?.containerId);

  let renderedRows: Row[] | null;

  const pointers: Map<number, Pixel> = new Map();
  const schematic = createSchematicCache();
  const pairs = $('pair3');
  const pairValue = document.createElement('span');
  pairValue.className = 'pairValue';
  pairValue.setAttribute('aria-hidden', 'true');
  pairs.after(pairValue);

  let paired: ReturnType<typeof fromRow> | null = null;

  let links: ReturnType<typeof linkedPoints> = [];
  let fullTier = false,
    fitPair = false;

  // A note edit replaces its row. Only an uninterrupted pan can carry a
  // displacement over to the next frame, including the final settled frame.
  let noteFrame = 0;
  let noteProjection = '';
  let notePins = new WeakMap<object, Note>();
  let clipped: { source: Row[]; cut: number; rows: Row[] } | undefined;
  let rulerWidth = 0;

  let model: ReturnType<typeof schematic> | null = null;

  let pick: ReturnType<typeof raster> | null = null;

  let targets: Target[] = [];

  let selection: Point | null | undefined;
  let keepPlanRing = false;

  let routeY: number[];

  let start: Pixel | null = null;

  let layer: number;

  // ox/oy include the camera offset for elevation. Keep the world coordinates
  // for view switches even when a layer hides the selected marker.
  let focusCentre: Pixel | null = null;
  let ox: number;

  let oy: number;

  let scale: number;

  let yaw: number;

  let pitch: number;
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
  // During a pan the whole orthographic projection translates rigidly.
  // Keep the depth texture with its colour buffer until the margin runs out.
  let panning = false;
  let preview = false;
  let groundFrame: { key: string; x: number; y: number } | undefined;
  let groundLeft = 0,
    groundTop = 0;

  function motion(translateOnly = false) {
    panning = translateOnly;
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

  function render(model: ReturnType<typeof schematic>, frameTime: number) {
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
    const noteKey = [layer, w, h, pitch, yaw, scale, cut, stretch].join('/');
    const projection = [noteKey, sw, sh, density, ratio, $('walls3').checked, decor].join('/');
    const id = projection + '/' + ox + '/' + oy;
    const probe = probeFrame(canvas);
    let transform: string | undefined;
    if (id !== viewKey || probe) {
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
          // 96 CSS pixels cover two arrow-key steps. Leave a texel for rounding.
          const ground = gpu.canvas;
          // Switching from rotation to pan inside one gesture must not
          // reallocate the preview just to add a margin.
          const canPad = !preview || !!groundFrame;
          preview = continuous;
          const pad = panning && continuous && canPad && !probe ? Math.ceil(96 * density) : 0;
          const margin = pad / density;
          const previous = groundFrame;
          const dx = previous ? ox - previous.x : 0;
          const dz = previous ? oy - previous.y : 0;
          const shiftX = scale * (dz * sin - dx * cos);
          const shiftY = -scale * tilt * (dx * sin + dz * cos);
          if (
            pad &&
            previous?.key === projection &&
            Math.max(Math.abs(shiftX), Math.abs(shiftY)) <= (pad - 1) / density
          ) {
            groundLeft = shiftX - margin;
            groundTop = shiftY - margin;
          } else {
            pick = gpu.draw(model, pad ? { ...view, X: view.X + pad, Y: view.Y + pad } : view, cut, walls, decor);
            groundFrame = pad ? { key: projection, x: ox, y: oy } : undefined;
            groundLeft = groundTop = -margin;
            ground.style.width = (sw + 2 * pad) / density + 'px';
            ground.style.height = (sh + 2 * pad) / density + 'px';
          }
          // Composite the terrain below markers. Live updates can refresh the
          // overlay without copying any WebGL pixels into a 2D canvas.
          if (!ground.isConnected) {
            ground.id = 'reliefGround';
            ground.setAttribute('aria-hidden', 'true');
            canvas.before(ground);
          }

          if (pad) transform = 'translate(' + groundLeft + 'px,' + groundTop + 'px)';
          else if (ground.style.transform) transform = '';
        }
      } catch (error) {
        console.warn('Relief switched to WebAssembly', error);
        fallback();
      }

      if (!gpu) {
        groundLeft = groundTop = 0;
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

    const project = (u: number, v: number, y = 0): Pixel => [
      w / 2 + scale * ((u - ox) * cos - (v - oy) * sin),
      h / 2 + scale * (((u - ox) * sin + (v - oy) * cos) * tilt - y * stretch * rise),
    ];

    const line = (a: Pixel, b: Pixel) => {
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

    const areaHits = atlasState.veil
      ? []
      : paintAreas(ctx, entry(zoneLayers, layer), project, $('heightFilter').selectedIndex, cut, scale);
    // Replacing text invalidates layout immediately before the hit regions are measured.
    const ruler = $('scale3'),
      angle = $('pitch3');
    const caption = length + translate(' m');
    const degrees = Math.round((pitch * 180) / Math.PI) + '°';
    if (ruler.textContent !== caption) ruler.textContent = caption;
    if (angle.textContent !== degrees) angle.textContent = degrees;
    // CSS serializes fractional widths with less precision than JS.
    if (rulerWidth !== length * scale) {
      rulerWidth = length * scale;
      const width = rulerWidth + 'px';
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

    targets = areaHits.map(({ x, y, radius, row }) => ({ x, y, radius, items: [fromRow(row)] }));
    renderedRows = null;

    recordFrame(canvas, gpu ? 'WebGL 2' : 'Rust · WASM', frameTime, [ox, oy, scale, yaw, pitch, cut, stretch]);
    const controls: Rect[] = [ruler, angle].map((el) => [
      el.offsetLeft - 14,
      el.offsetLeft + el.offsetWidth + 14,
      el.offsetTop - 14,
      el.offsetTop + el.offsetHeight + 14,
    ]);
    controls.push(...frameControls(canvas), ...liveHudControls(canvas));
    // Finish measuring controls before moving the layer underneath them.
    if (gpu && transform !== undefined) gpu.canvas.style.transform = transform;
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
    if (selection?.landmark && selection.h <= cut) reserved.push(project(selection.u, selection.v, selection.h));
    const nearBadge = badgeProximity(reserved, w);

    function blocked(x: number, y: number) {
      for (const rect of controls) {
        if (x >= rect[0] && x <= rect[1] && y >= rect[2] && y <= rect[3]) return true;
      }
      return false;
    }

    let highlight: Target | undefined = selection?.row
      ? targets.find((t) => t.items[0]?.row === selection?.row)
      : undefined;

    let bins: Bin<Row>[] = [];
    type Label = { u: number; v: number; target: Target; badge: Badge; active: boolean };
    const labels: Label[] = [],
      notes: Label[] = [];
    // Resolve all personal notes against their world anchors, not displaced
    // glyphs. Never let a route step or a game object absorb a note.
    const keepOffset = panning && noteKey === noteProjection;
    noteProjection = noteKey;
    noteFrame++;
    function badge(p: Badge, active: boolean, note?: Note) {
      const [x, y] = project(p.u, p.v, p.h);
      if (p.h > cut || x < 0 || x > w || y < 0 || y > h) return;
      const selected =
        selection &&
        ((p.step != null && selection.step === p.step) ||
          (p.hero && selection.hero) ||
          (p.note && selection.note && p.u === selection.u && p.v === selection.v && p.title === selection.title));
      let group = p.note ? closestBadge(notes, x, y, 31) : undefined;
      // Try the previous displacement, then the anchor, then the spiral.
      // Each candidate must clear this frame's controls and earlier markers.
      const last = note && !group && keepOffset && note.frame === noteFrame - 1 ? note : null;
      let a = last ? x + last.dx : x,
        b = last ? y + last.dy : y;
      for (let i = last ? -1 : 0; !group; i++) {
        if (a > 15 && b > 15 && a < w - 15 && b < h - 15 && !blocked(a, b) && !nearBadge(a, b, 31)) break;
        if (i < 0) {
          a = x;
          b = y;
          continue;
        }
        if (p.note && i === 48) group = closestBadge(notes, x, y, 96);
        const offset = offsets[i];
        if (!offset) {
          // In a narrow view the spiral can miss a gap at the edge.
          [a, b] = placeLabel(x, y, w, h, controls, reserved, 15, 31);
          if (blocked(a, b) || a < 15 || b < 15 || a > w - 15 || b > h - 15 || nearBadge(a, b, 31)) {
            if (p.note) group = closestBadge(notes, x, y, Infinity);
            if (!group) return;
          }
          break;
        }
        a = x + offset[0];
        b = y + offset[1];
      }
      if (group) {
        group.target.items.push(p);
        if (selected) highlight = group.target;
        return;
      }
      if (a !== x || b !== y) {
        if (note) {
          note.frame = noteFrame;
          note.dx = a - x;
          note.dy = b - y;
        }
        const dist = Math.hypot(x - a, y - b);
        const span = nearBadge(x, y, 15) ? Math.max(0, 1 - 16 / dist) : 1;
        line([a, b], [a + (x - a) * span, b + (y - b) * span]);
      }
      const target = { x: a, y: b, items: [p] };
      const label = { u: x, v: y, target, badge: p, active };
      labels.push(label);
      if (p.note) notes.push(label);
      if (selected) highlight = target;
      targets.push(target);
      reserved.push([a, b]);
    }

    function paintMarkers() {
      paintPoints(ctx, bins, groups);
      ctx.font = 'bold 12px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2;
      for (const {
        target: { x, y, items },
        badge: p,
        active,
      } of labels) {
        ctx.fillStyle = active ? p.color : '#13292e';
        ctx.strokeStyle = active ? '#122126' : p.color;
        ctx.beginPath();
        ctx.arc(x, y, active ? 14 : 12, 0, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = active ? '#112327' : p.color;
        if (items.length > 1) {
          // Keep the personal marker symbol distinct from enemy and loot counts.
          ctx.fillText(String(items.length), x, y + 0.5, 21);
          ctx.beginPath();
          ctx.arc(x + 9, y - 9, 5, 0, 7);
          ctx.fillStyle = '#13292e';
          ctx.fill();
          ctx.fillStyle = p.color;
          ctx.fillText('✦', x + 9, y - 9);
        } else ctx.fillText(p.text, x, y + 0.5);
      }
    }

    const cabinet = (row: Row) => {
      const id = containerId(row);
      return decor && typeof id === 'number' ? model.cabinets.get(id) : undefined;
    };
    if (!atlasState.veil && selection?.row && selection.h <= cut) {
      for (const pt of [selection, paired]) {
        if (!pt?.row) continue;
        const group = pt.row[0];
        const boxes = entry(interactionIndex, layer).boxes[pt.row[9]];
        const cutaway = cabinet(pt.row);
        if (boxes)
          outline(
            ctx,
            { boxes, color: entry(groups, group)[1], group },
            (x, y, z) => project(x, z, cutaway?.height(y) ?? y),
            true,
          );
      }
    }

    // Stroke all leaders beneath every glyph, including the numbered steps.
    ctx.beginPath();
    if ($('points3').checked) {
      if ($('number').checked && !$('heightFilter').selectedIndex) {
        const steps = entry(routes, layer);
        const order = steps
          .map((_, j) => j)
          .sort((a, b) => Number(b === atlasState.step) - Number(a === atlasState.step));
        for (const j of order) {
          if (atlasState.veil && j !== atlasState.step && !finished(key(j))) continue;
          const [u, v, title] = entry(steps, j);
          badge(
            {
              u,
              v,
              h: entry(routeY, j),
              title,
              step: j,
              text: String(j + 1),
              color: finished(key(j)) ? '#82dfbd' : '#ffce80',
            },
            j === atlasState.step,
          );
        }
      }

      const current: Row[] = visible(scale, layer);
      // visible() returns a new list when the layers, tier or Live data change.
      const suspendedY = entry(suspended, layer);
      if (clipped?.source !== current || clipped.cut !== cut) {
        clipped = { source: current, cut, rows: current.filter((row) => (suspendedY.get(row[9]) ?? row[3]) <= cut) };
      }
      const rows = clipped.rows;

      const anchor = (u: number, v: number, y: number, row: Row) => {
        const axis = suspendedY.get(row[9]);
        if (axis !== undefined) return project(u, v, axis);
        if (!decor || fullTier) return project(u, v, y);
        const id = containerId(row);
        const frame = typeof id === 'number' && model.frames.get(id);

        return frame && frame.y <= cut
          ? project(frame.x, frame.z, model.cabinets.get(frame.id)?.height(frame.y) ?? frame.y)
          : project(u, v, y);
      };

      bins = layoutScene(rows, anchor, w, h, reserved, scale, controls);
      for (const b of bins) {
        const items = b.rows.map(fromRow);

        const target: Target = { x: b.u, y: b.v, items };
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
        let note = notePins.get(row);
        if (!note) {
          const pin = { u, v, title, h: model.nearest(u, v), note: true, text: '✦', color: '#f39863' };
          note = { pin, dx: 0, dy: 0, frame: -1 };
          notePins.set(row, note);
        }

        badge(note.pin, false, note);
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
    ctx.strokeStyle = '#182329';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#f2d299';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (selection && paired && pairLabels) {
      drawPair(ctx, selection, paired, project, targets, pairLabels, paintMarkers);
      return;
    }
    paintMarkers();
    if (selection && selection.h <= cut) {
      const cutaway = selection.row && cabinet(selection.row);
      const [x, y] = highlight
        ? [highlight.x, highlight.y]
        : project(selection.u, selection.v, cutaway?.height(selection.h) ?? selection.h);
      selectionRing(ctx, x, y);
    }
  }

  function fromRow(row: Row) {
    const [group, u, v, h, title, , , , , id] = row;

    return { group, u, v, h: entry(suspended, layer).get(id) ?? h, title, id, row };
  }

  let stack: Point[] = [];
  let index = 0;

  function select(points: Point[] = [], j = 0) {
    keepPlanRing = false;
    stack = points;
    index = j;
    selection = stack[j];
    paired = null;
    fitPair = false;
    links = selection?.row ? linkedPoints(layer, selection.row, atlasState.veil) : [];
    $('target3').hidden = true;
    pairValue.textContent = '';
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
    $('object3').textContent = selection?.title || translate(selection ? 'Map point' : 'Select a location or marker');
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
          { ...selection, x, y, z, title: selection.title ?? '' },
          layer,
          atlasState.live,
          selection.hero
            ? translate('Tier ') + (layer + 1)
            : selection.note
              ? translate('Custom marker')
              : group != null
                ? groups[group]?.[0]
                : undefined,
          markerFlag(selection.row, details?.flag, atlasState.veil),
          translate,
        );
        const hint = step != null && !atlasState.veil ? entry(entry(routes, layer), step)[4] : details?.hint;
        text = [summary, hint].filter(Boolean).join(' · ');
      } else text = 'X ' + x.toFixed(1) + ' · Z ' + z.toFixed(1) + ' · Y ' + y.toFixed(2) + translate(' m');
    }

    describe($('read3'), text, details && 'stock' in details ? details.stock : undefined);
  }

  function compare() {
    if (!selection?.row || atlasState.veil || pairs.value === '') {
      if (selection) focus(selection, 21);

      return;
    }

    const link = links[+pairs.value];
    if (!link) return;
    focusCentre = null;
    paired = fromRow(link.row);
    fullTier = false;
    fitPair = true;
    if (Math.max(selection.h, paired.h) > +$('cut').value) $('cut').value = '10';
    pairValue.textContent = 'B · #' + paired.id;
    const destination = document.createElement('span');
    destination.textContent = 'B · ' + paired.title;
    $('object3').replaceChildren('A · ' + selection.title + ' ', destination);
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
      const next = rows.every((row) => row !== undefined) ? refreshStack(rows, index, visible(10, layer)) : null;
      if (next) select(next.rows.map(fromRow), next.index);
      else select();
    }

    targets = [];
    renderedRows = null;
    schedule();
  });

  $('more3').onclick = () => select(stack, (index + 1) % stack.length);

  function resetAngles() {
    panning = false;
    yaw = -0.48;
    pitch = 0.87;
    $('cut').value = '10';
  }

  function home() {
    resetAngles();
    showTier();
  }

  function showTier() {
    focusCentre = null;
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

  function focus(point: Point, zoom: number) {
    panning = false;
    fullTier = false;
    scale = zoom;
    focusCentre = [point.u, point.v];
    const id = point.row && containerId(point.row);
    const cutaway = $('decor3').checked && zoom >= 3 && typeof id === 'number' ? model?.cabinets.get(id) : undefined;
    const offset = ((cutaway?.height(point.h) ?? point.h) * +$('stretch').value) / Math.tan(pitch);
    ox = point.u - offset * Math.sin(yaw);
    oy = point.v - offset * Math.cos(yaw);
    if (point.h > +$('cut').value) $('cut').value = '10';
    // Recentring on a camera position is not a tap on the floor.
    // A named search destination is independent of the marker layers.
    select(point.title && (point.landmark || $('points3').checked) ? [point] : []);
  }

  function settings(open: boolean) {
    const panel = $('scenePanel');
    const fromPanel = panel.contains(document.activeElement);
    panel.hidden = !open;
    $('settings3').setAttribute('aria-expanded', String(open));
    if (open) {
      panel.scrollTop = 0;
      $('closeSettings3').focus({ preventScroll: true });
    } else if (fromPanel) $('settings3').focus({ preventScroll: true });
  }

  $('closeSettings3').onclick = () => settings(false);
  $('settings3').onclick = () => settings(!!$('scenePanel').hidden);

  function objective() {
    const step = atlasState.step;
    const [u, v, title] = entry(entry(routes, layer), step);
    return { u, v, h: entry(routeY, step), title, step };
  }

  async function openRelief(camera: boolean, compareLinks = false) {
    const tier = atlasState.tier;
    const backing = await loadBacking(tier);
    if (tier !== atlasState.tier || d.open) return;
    layer = tier;
    const prefix = document.createElement('span');
    prefix.textContent = translate('Relief') + ' · ';
    $('reliefTitle').replaceChildren(prefix, translate('Tier ') + (layer + 1));
    $('sceneName').textContent = entry($('tier').selectedOptions, 0).textContent.split(' · ').pop() ?? '';
    notePins = new WeakMap();
    model = schematic(
      entry(data, layer),
      entry(terrainMask, layer),
      entry(surveys, layer),
      entry(interiors, layer).props,
      atlasState.veil ? null : entry(containers, layer),
      backing,
    );
    const { nearest } = model;
    const anchors = entry(suspended, layer);
    routeY = entry(routes, layer).map(
      ([u, v, , , , id]) => (id === null ? undefined : anchors.get(id)) ?? nearest(u, v),
    );
    viewKey = '';
    settings(false);
    move = false;
    $('move3').setAttribute('aria-pressed', 'false');
    $('decor3').checked = $('furniture').checked;
    $('decor3').disabled = atlasState.veil;
    d.showModal();
    mountLiveHud(
      'relief',
      () => {
        const live = atlasState.live;
        if (live?.tier !== layer + 1) return;
        const [u, v] = live.point;
        focus({ u, v, h: live.y, hero: true, title: translate('Hero') }, Math.max(scale, 8));
        motion();
      },
      schedule,
    );
    resetAngles();
    if (!info.hidden && atlasState.inspected) focus(fromRow(atlasState.inspected), Math.max(21, atlasState.zoom));
    else if (!atlasState.fitMode) {
      const [u, v] = world(atlasState.width / 2, atlasState.height / 2);
      yaw = atlasState.angle - 0.38;
      // The route recentres the plan exactly. Ignore projection roundoff, not a user pan.
      const goal = objective();
      const centred =
        $('number').checked && !$('heightFilter').selectedIndex && Math.hypot(goal.u - u, goal.v - v) < 1e-6;
      // Only an explicit search result owns a name. An old beacon elsewhere
      // on the map must not follow the camera after a pan.
      const beacon = atlasState.beacon;
      if (
        beacon?.[3] &&
        beacon[0] === layer &&
        !atlasState.veil &&
        !$('heightFilter').selectedIndex &&
        Math.hypot(beacon[1] - u, beacon[2] - v) < 1e-6
      ) {
        focus({ u, v, h: nearest(u, v), title: beacon[3], landmark: true }, atlasState.zoom);
      } else focus(centred ? goal : { u, v, h: nearest(u, v) }, atlasState.zoom);
    } else showTier();

    // Opening and closing the same view alone must not clear an unnamed plan ring.
    keepPlanRing = !selection && !atlasState.beacon?.[3];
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
    settings(false);
    focus(objective(), Math.max(14, Math.min(30, canvas.clientWidth / 30)));
  };

  $('explore3').onclick = () => openCamera('relief');

  function openCamera(origin: 'relief' | 'plan') {
    if (!model) return;
    settings(false);
    const [u, v] = focusCentre ?? [ox, oy];
    const start = selection || (!fullTier ? { u, v, h: model.nearest(u, v) } : null);

    function back(point: Point, view: 'relief' | 'plan' = origin) {
      if (point.group != null && isLiveGroup(point.group)) {
        const rows: Row[] = visible(10, layer);
        const current = rows.find((row) => row[9] === point.id);
        point = current ? fromRow(current) : { u: point.u, v: point.v, h: point.h };
      }

      if (view === 'plan') showPlan(point);
      else focus(point, Math.max(14, scale));
    }

    void explore(layer, model.scene, start, routeY, back);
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
  function showPlan(point: Point | null | undefined) {
    d.close();
    if (point?.row) {
      jumpTo(layer, point.u, point.v, point.group, point.id, true);

      return;
    }

    info.hidden = true;
    // Only a floor tap gets a new ring. A camera position isn't a selection,
    // and a named place already has a ring and a caption on the plan.
    const unchanged = !point && keepPlanRing && focusCentre !== null;
    if (point?.pickedFloor) atlasState.beacon = [layer, point.u, point.v];
    else if (!point?.landmark && !unchanged) atlasState.beacon = null;
    if (!point && fullTier) {
      fit(true);

      return;
    }

    atlasState.fitMode = 0;
    atlasState.zoom = point ? Math.max(14, scale) : scale;
    const [u, v] = focusCentre ?? [ox, oy];
    centerPlan(point?.u ?? u, point?.v ?? v);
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
      groundFrame = undefined;
      clipped = undefined;
      preview = false;
      panning = false;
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

  function pan(dx: number, dy: number) {
    if (dx || dy) focusCentre = null;
    fullTier = false;
    fitPair = false;
    const a = dx / scale,
      b = dy / (scale * Math.sin(pitch));
    ox -= a * Math.cos(yaw) + b * Math.sin(yaw);
    oy -= b * Math.cos(yaw) - a * Math.sin(yaw);
  }

  function magnify(f: number, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
    const next = Math.min(160, Math.max(0.22, scale * f));
    // Continued scrolling at the limit must not lower the preview resolution.
    // Pinch translation still runs independently in the pointer handler.
    if (next === scale) return;
    const k = next / scale;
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
    motion(!other && (move || e.shiftKey || e.buttons === 2));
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
    // Ground and markers have different origins while the texture is translated.
    const gx = (x - groundLeft) * pickScale,
      gy = (y - groundTop) * pickScale;
    if (!target && renderedRows && $('points3').checked) {
      const id = pick.container(gx, gy);
      const rows = id == null ? [] : renderedRows.filter((row) => containerId(row) === id);
      if (rows.length) {
        select(rows.map(fromRow));

        return;
      }
    }

    const pos = !target && pick(gx, gy);
    select(target?.items || (pos ? [{ u: pos[0], v: pos[1], h: pos[2], pickedFloor: true }] : []));
  };

  canvas.ondblclick = go;
  canvas.onkeydown = (e) => {
    const keys: Record<string, Pixel> = {
      ArrowUp: [0, 45],
      ArrowDown: [0, -45],
      ArrowLeft: [45, 0],
      ArrowRight: [-45, 0],
    };
    const delta = Object.hasOwn(keys, e.key) ? keys[e.key] : undefined;
    if (delta) {
      e.preventDefault();
      pan(...delta);
      motion(true);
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
    if (
      (!$('points3').checked && !selection?.landmark) ||
      stack.some((p) => p.row && !visible(scale, layer).includes(p.row))
    )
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
