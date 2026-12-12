import { translate } from './language.js';
import { $, atlasState } from './ui.js';
import { terrainMask, data, surveys, routes, groups } from './catalog.js';
import { jumpTo, visible } from './markers.js';
import { terrain, raster } from './surface.js';

function initRelief() {
  const d = $('relief'),
    canvas = $('terrain'),
    ctx = canvas.getContext('2d');
  let yaw,
    pitch,
    scale,
    ox,
    oy,
    dx,
    dy,
    model,
    pick,
    ratio,
    selection,
    layer,
    raf = 0,
    targets = [];
  const pointers = new Map();
  function schedule() {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (d.open) render();
      });
  }
  function render() {
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    if (!W || !H) return;
    ratio = Math.min(2, devicePixelRatio, Math.sqrt(1800000 / (W * H)));
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    const cut = +$('cut').value,
      stretch = +$('stretch').value;
    $('cutOut').value = cut;
    $('stretchOut').value = stretch;
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw),
      tilt = Math.sin(pitch),
      rise = Math.cos(pitch);
    const X = W / 2 + dx,
      Y = H / 2 + dy;
    pick = raster(
      ctx,
      model,
      { X: X * ratio, Y: Y * ratio, cos, sin, tilt, rise, stretch, scale: scale * ratio, ox, oy },
      cut,
      $('walls3').checked,
    );
    ctx.scale(ratio, ratio);
    const project = (u, v, h) => [
      X + scale * ((u - ox) * cos - (v - oy) * sin),
      Y + scale * (((u - ox) * sin + (v - oy) * cos) * tilt - h * stretch * rise),
    ];
    targets = [];
    function marker(u, v, h, text, color, title, group, force = false) {
      if (h > cut) return;
      const [x, y] = project(u, v, h);
      if (
        x < 0 ||
        y < 0 ||
        x > W ||
        y > H ||
        (!force && targets.some((p) => Math.hypot(x - p.x, y - p.y) < 24))
      )
        return;
      targets.push({ x, y, u, v, h, title, group });
      ctx.fillStyle = '#101e24';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 12px system-ui';
      ctx.fillText(text, x, y);
    }
    if ($('points3').checked) {
      if ($('number').checked) {
        for (const [j, [u, v, title]] of routes[layer].entries()) {
          if (atlasState.veil && j !== atlasState.step) continue;
          marker(
            u,
            v,
            routeY[j],
            String(j + 1),
            j === atlasState.step ? '#8dffdc' : '#f7d599',
            title,
          );
        }
      }
      for (const [group, u, v, h, title] of visible()) {
        marker(u, v, h, groups[group][2], groups[group][1], title, group);
      }
    }
    const live = atlasState.live;
    if (live?.tier === layer + 1)
      marker(...live.point, live.y, '●', '#38ffbc', translate('Герой'), undefined, true);
    if (selection && selection.h <= cut) {
      const [x, y] = project(selection.u, selection.v, selection.h);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }
    const length = [0.5, 1, 2, 5, 10, 20, 50, 100].find((n) => n * scale >= 38) || 100;
    ctx.fillStyle = '#0a161be8';
    ctx.fillRect(7, H - 46, Math.max(82, length * scale + 20), 39);
    ctx.fillStyle = '#cfe5de';
    ctx.textAlign = 'left';
    ctx.font = '12px system-ui';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      length + translate(' м') + ' · ' + Math.round((pitch * 180) / Math.PI) + '°',
      16,
      H - 31,
    );
    ctx.fillRect(16, H - 19, length * scale, 2);
  }
  function home() {
    yaw = -0.38;
    pitch = 0.97;
    dx = dy = 0;
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const { xyz, floorCount } = model;
    for (let i = 0; i < floorCount; i += 3) {
      const x = xyz[i] * Math.cos(yaw) - xyz[i + 1] * Math.sin(yaw);
      const y = xyz[i] * Math.sin(yaw) + xyz[i + 1] * Math.cos(yaw);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    ox = ((left + right) * Math.cos(yaw) + (top + bottom) * Math.sin(yaw)) / 2;
    oy = ((top + bottom) * Math.cos(yaw) - (left + right) * Math.sin(yaw)) / 2;
    scale =
      0.92 *
      Math.min(
        canvas.clientWidth / (right - left),
        canvas.clientHeight / ((bottom - top) * Math.sin(pitch) + 18),
      );
    schedule();
  }
  let routeY = [];
  function select(point) {
    selection = point;
    $('locate3').disabled = !point;
    $('read3').textContent = point
      ? [
          point.title,
          'X ' + point.u.toFixed(1),
          '↓ ' + point.v.toFixed(1),
          'Y ' + point.h.toFixed(2) + translate(' м'),
        ]
          .filter(Boolean)
          .join(' · ')
      : translate('Выбери точку на поверхности');
    schedule();
  }
  $('reliefBtn').onclick = () => {
    layer = atlasState.tier;
    $('reliefTitle').textContent = translate('Рельеф · Ярус ') + (layer + 1);
    $('cut').value = 10;
    model = terrain(data[layer], terrainMask[layer], surveys[layer]);
    // A route can lack a scene object. Use the nearest reviewed navigation vertex.
    routeY = routes[layer].map(([x, y]) => {
      let nearest = Infinity,
        height = 0;
      for (let k = 0; k < model.floorCount; k += 3) {
        const dist = (model.xyz[k] - x) ** 2 + (model.xyz[k + 1] - y) ** 2;
        if (dist < nearest) {
          nearest = dist;
          height = model.xyz[k + 2];
        }
      }
      return height;
    });
    d.showModal();
    select(null);
    home();
  };
  $('reliefClose').onclick = () => d.close();
  d.onclose = () => {
    if (!d.open) {
      pointers.clear();
      model = pick = null;
    }
  };
  $('home3').onclick = () => {
    $('cut').value = 10;
    select(null);
    home();
  };
  function go() {
    if (!selection) return;
    d.close();
    jumpTo(layer, selection.u, selection.v, selection.group);
  }
  $('locate3').onclick = go;
  function magnify(f, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
    const next = Math.min(80, Math.max(0.25, scale * f)),
      k = next / scale;
    dx = k * dx + (1 - k) * (x - canvas.clientWidth / 2);
    dy = k * dy + (1 - k) * (y - canvas.clientHeight / 2);
    scale = next;
    schedule();
  }
  $('plus3').onclick = () => magnify(1.5);
  $('minus3').onclick = () => magnify(1 / 1.5);
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-e.deltaY * 0.0018), e.offsetX, e.offsetY);
  };
  let start;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    start = pointers.size === 1 ? [e.offsetX, e.offsetY] : null;
  };
  canvas.onpointermove = (e) => {
    const old = pointers.get(e.pointerId);
    if (!old) return;
    const x = e.offsetX - old[0],
      y = e.offsetY - old[1];
    if (start && Math.hypot(e.offsetX - start[0], e.offsetY - start[1]) > 5) start = null;
    const other = [...pointers.values()].find((p) => p !== old);
    if (other) {
      const a = Math.hypot(old[0] - other[0], old[1] - other[1]);
      const b = Math.hypot(e.offsetX - other[0], e.offsetY - other[1]);
      if (a > 2 && b > 2) magnify(b / a, (other[0] + old[0]) / 2, (other[1] + old[1]) / 2);
      dx += x / 2;
      dy += y / 2;
    } else if (e.shiftKey || e.buttons === 2) {
      dx += x;
      dy += y;
    } else {
      yaw += x * 0.008;
      pitch = Math.max(0.12, Math.min(Math.PI / 2, pitch + y * 0.007));
    }
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    schedule();
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointercancel = (e) => {
    pointers.delete(e.pointerId);
    start = null;
  };
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!start || !pick) return;
    const [x, y] = start;
    start = null;
    const target = targets
      .slice()
      .reverse()
      .find((p) => Math.hypot(p.x - x, p.y - y) < 13);
    const pos = pick(x * ratio, y * ratio);
    select(target || (pos ? { u: pos[0], v: pos[1], h: pos[2] } : null));
  };
  canvas.ondblclick = go;
  $('stretch').oninput = $('walls3').onchange = $('points3').onchange = schedule;
  $('cut').oninput = () => select(null);
  new ResizeObserver(schedule).observe(canvas);
  setInterval(() => {
    if (d.open && atlasState.live) schedule();
  }, 300);
}
export { initRelief };
