import { translate } from './language.js';
import { $, atlasState, c, fingers, dist } from './ui.js';
import { build, fit, zoom, world, focus, draw, paint, project } from './map.js';
import { routeHit } from './route.js';
import { pick } from './markers.js';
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
  $('center').onclick = () => {
    atlasState.angle = 0;
    fit(true);
  };

  $('all').onclick = () => fit(true);
  $('plus').onclick = () => zoom(1.45);
  $('minus').onclick = () => zoom(1 / 1.45);
  $('rotate').onclick = () => {
    let p = world(atlasState.width / 2, atlasState.height / 2);
    atlasState.angle = (atlasState.angle + Math.PI / 4) % (2 * Math.PI);
    if (atlasState.fitMode) fit(true);
    else focus(...p);
  };

  $('marker').onclick = () => {
    atlasState.pin = !atlasState.pin;
    $('marker').classList.toggle('on', atlasState.pin);
    draw();
  };

  $('png').onclick = () => {
    paint();
    let d = document.createElement('a');
    d.download = 'Dargroth-' + (atlasState.tier + 1) + '.png';
    d.href = c.toDataURL();
    d.click();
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
    /** @type {import('./comparison.js').Pixel} */
    const p = [e.offsetX, e.offsetY];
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
    let idx = !$('mapPins').checked
      ? -1
      : atlasState.notes.findIndex(
          ([j, u, v]) => atlasState.tier === j && dist(pressPoint, project(u, v)) < 13,
        );
    if (idx < 0 && !atlasState.pin) {
      if ($('mapPins').checked && routeHit()) return;
      pick();

      return;
    }

    let s = prompt(
      idx < 0 ? translate('Marker name') : translate('Edit marker or clear to delete'),
      idx < 0 ? '' : atlasState.notes[idx][3],
    );
    if (s === null) return;
    const [u, v] =
      idx < 0 ? world(...pressPoint) : [atlasState.notes[idx][1], atlasState.notes[idx][2]];
    if (idx >= 0) atlasState.notes.splice(idx, 1);
    if (s.trim()) {
      if (!$('mapPins').checked) $('mapPins').click();
      atlasState.notes.push([atlasState.tier, u, v, s.trim()]);
    }

    try {
      save('notes', atlasState.notes);
    } catch {
      atlasState.storageAvailable = false;
    }

    if (atlasState.pin) $('marker').click();
    draw();
  };
}

export { initGestures };
