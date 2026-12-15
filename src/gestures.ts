import type { Pixel } from './comparison.js';
import { translate } from './language.js';
import { $, atlasState, c, fingers, dist, info } from './ui.js';
import { build, fit, zoom, world, focus, draw, paint, project } from './map.js';
import { routeHit } from './route.js';
import { pick, spotlight } from './markers.js';
import { save } from './storage.js';

function initGestures() {
  $('tier').onchange = () => {
    $('follow').checked = false;
    atlasState.tier = $('tier').selectedIndex;
    atlasState.angle = 0;
    build();
    fit(true);
  };

  $('dim').onchange = $('heightFilter').onchange = build;
  function turn(angle: number) {
    const { width, height, fitMode } = atlasState;
    if (fitMode) {
      atlasState.angle = angle;
      fit(true);
      return;
    }

    // A point shown above its card can rotate underneath it if we pivot at the map centre.
    const point = info.hidden ? null : spotlight();
    const [x, y] =
      point && point[0] >= 0 && point[0] <= width && point[1] >= 0 && point[1] <= height
        ? point
        : [width / 2, height / 2];
    const anchor = world(x, y);
    atlasState.angle = angle;
    focus(...anchor, x, y);
  }

  $('center').onclick = () => turn(0);
  $('all').onclick = () => fit(true);
  $('plus').onclick = () => zoom(1.45);
  $('minus').onclick = () => zoom(1 / 1.45);
  $('rotate').onclick = () => turn((atlasState.angle + Math.PI / 4) % (2 * Math.PI));

  $('marker').onclick = () => {
    if (atlasState.profile === 'offline') return alert(translate('Load a hero first.'));
    atlasState.pin = !atlasState.pin;
    $('marker').setAttribute('aria-pressed', String(atlasState.pin));
    draw();
  };

  $('png').onclick = () => {
    paint();
    let d = document.createElement('a');
    d.download = 'Dargroth-' + (atlasState.tier + 1) + '.png';
    d.href = c.toDataURL();
    d.click();
    draw();
  };

  c.onwheel = (e) => {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
  };

  // pointerup handles the tap. WebKit may send a subsequent click to
  // the newly opened route sheet, even to its completion button.
  c.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });
  c.onpointerdown = (e) => {
    $('follow').checked = false;
    c.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
    atlasState.pressPoint = fingers.size === 1 ? [e.offsetX, e.offsetY] : null;
  };

  c.onpointermove = (e) => {
    let old = fingers.get(e.pointerId);
    if (!old) return;

    const p: Pixel = [e.offsetX, e.offsetY];
    fingers.set(e.pointerId, p);
    if (fingers.size === 1) {
      atlasState.fitMode = 0;
      atlasState.offsetX += p[0] - old[0];
      atlasState.offsetY += p[1] - old[1];
      draw();
    } else {
      let q = [...fingers.values()].find((t) => t !== p);
      if (!q) return;
      zoom(dist(p, q) / Math.max(1, dist(old, q)), ...q);
    }
  };

  c.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    atlasState.pressPoint = null;
  };

  c.onpointerup = (e) => {
    fingers.delete(e.pointerId);
    const { pressPoint } = atlasState;
    if (!pressPoint || dist(pressPoint, [e.offsetX, e.offsetY]) > 6) return;
    let idx = -1;
    let nearest = 13;
    if ($('mapPins').checked) {
      // Prefer the closest visible pin. Later notes are drawn on top.
      for (let i = atlasState.notes.length - 1; i >= 0; i--) {
        const point = atlasState.notes[i];
        if (!point || point[0] !== atlasState.tier) continue;
        const distance = dist(pressPoint, project(point[1], point[2]));
        if (distance < nearest) {
          nearest = distance;
          idx = i;
        }
      }
    }
    if (idx < 0 && !atlasState.pin) {
      if ($('mapPins').checked && routeHit()) return;
      pick();

      return;
    }

    const note = atlasState.notes[idx];
    const label = prompt(
      note ? translate('Edit marker or clear to delete') : translate('Marker name'),
      note?.[3] ?? '',
    )?.trim();
    if (label !== undefined && label !== (note?.[3] ?? '')) {
      const next = atlasState.notes.slice();
      if (!label) next.splice(idx, 1);
      else if (note) next[idx] = [note[0], note[1], note[2], label];
      else next.push([atlasState.tier, ...world(...pressPoint), label]);
      if (!save('notes', next)) {
        draw();
        return alert(translate('Could not save this change. Check your browser storage settings or free up space.'));
      }
      atlasState.notes = next;
      if (label && !$('mapPins').checked) $('mapPins').click();
    }

    if (atlasState.pin) $('marker').click();
    draw();
  };
}

export { initGestures };
