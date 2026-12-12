import { translate } from './language.js';
import { $, atlasState } from './ui.js';
import { terrainMask, data } from './catalog.js';
import { jumpTo } from './markers.js';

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
    faces = [],
    visibleFaces = [],
    held,
    raf = 0,
    layer = 0;
  function schedule() {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (d.open) render();
      });
  }
  const vertices = (p, h) => p.map(([u, v]) => projection(u, v, h));
  function projection(u, v, h) {
    const U = u - ox,
      V = v - oy,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      t = U * s + V * c;
    return [
      canvas.clientWidth / 2 + dx + scale * (U * c - V * s),
      canvas.clientHeight / 2 +
        dy +
        scale * (t * Math.sin(pitch) - h * Math.cos(pitch) * +$('stretch').value),
      t * Math.cos(pitch) + h * Math.sin(pitch) * +$('stretch').value,
    ];
  }
  function render() {
    const W = canvas.clientWidth,
      H = canvas.clientHeight,
      r = Math.min(2, devicePixelRatio);
    if (!W || !H) return;
    canvas.width = W * r;
    canvas.height = H * r;
    ctx.scale(r, r);
    const cut = +$('cut').value;
    $('cutOut').value = cut;
    $('stretchOut').value = $('stretch').value;
    ctx.strokeStyle = '#182932';
    ctx.lineWidth = 1;
    for (let n = -100; n <= 450; n += 10)
      for (const axis of [0, 1]) {
        const a = projection(axis ? n : -100, axis ? -100 : n, 0),
          b = projection(axis ? n : 450, axis ? 450 : n, 0);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    visibleFaces = [];
    for (const f of faces) {
      if (f.h > cut) continue;
      const [X, Y, D] = projection(f.u, f.v, f.h),
        m = scale * 22;
      if (X < -m || X > W + m || Y < -m || Y > H + m) continue;
      const poly = new Path2D();
      vertices(f.p, f.h).forEach(([xx, yy], j) => (j ? poly.lineTo(xx, yy) : poly.moveTo(xx, yy)));
      poly.closePath();
      visibleFaces.push({
        f,
        D,
        poly,
      });
    }
    visibleFaces.sort((a, b) => a.D - b.D);
    ctx.lineWidth = 0.65;
    for (const { f, poly } of visibleFaces) {
      ctx.fillStyle = ctx.strokeStyle = f.color;
      ctx.fill(poly);
      ctx.stroke(poly);
    }
    if (atlasState.live && atlasState.live.tier === layer + 1 && atlasState.live.y <= cut) {
      const [X, Y] = projection(...atlasState.live.point, atlasState.live.y);
      ctx.beginPath();
      ctx.arc(X, Y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#2afac4';
      ctx.strokeStyle = '#112b34';
      ctx.lineWidth = 3;
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#b7d4cf';
    ctx.font = '13px system-ui';
    ctx.fillText(
      translate('10 м · шаг сетки     /     наклон ') + Math.round((pitch * 180) / Math.PI) + '°',
      14,
      24,
    );
  }
  function home() {
    yaw = -0.38;
    pitch = 0.97;
    dx = dy = 0;
    const xs = faces.map((f) => f.u),
      ys = faces.map((f) => f.v);
    ox = (Math.min(...xs) + Math.max(...xs)) / 2;
    oy = (Math.min(...ys) + Math.max(...ys)) / 2;
    scale = 1;
    const pts = faces.map((f) => projection(f.u, f.v, f.h));
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    scale =
      0.93 *
      Math.min(
        width / (2 * Math.max(...pts.map((p) => Math.abs(p[0] - width / 2))) + 15),
        height / (2 * Math.max(...pts.map((p) => Math.abs(p[1] - height / 2))) + 15),
      );
    schedule();
  }
  $('reliefBtn').onclick = () => {
    layer = atlasState.tier;
    $('reliefTitle').textContent = translate('Рельеф · Ярус ') + (layer + 1);
    $('cut').value = 10;
    faces = terrainMask[layer].map((index) => {
      const [y, area, ...verts] = data[layer][index],
        h = y / 100,
        p = [];
      let u = 0,
        v = 0;
      for (let j = 0; j < verts.length; j += 2) {
        const a = verts[j] / 100,
          b = verts[j + 1] / 100;
        p.push([a, b]);
        u += a;
        v += b;
      }
      const color =
        h < -1.6
          ? 'hsl(186,40%,' + Math.max(24, 65 + 3 * h) + '%)'
          : h > 1.6
            ? 'hsl(33,84%,' + Math.min(80, 46 + 3 * h) + '%)'
            : 'hsl(42,35%,' + (75 + 4 * h) + '%)';
      return {
        h,
        p,
        u: u / p.length,
        v: v / p.length,
        color,
      };
    });
    d.showModal();
    home();
  };
  $('reliefClose').onclick = () => d.close();
  $('home3').onclick = home;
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
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    held = [e.clientX, e.clientY];
  };
  canvas.onpointermove = (e) => {
    if (!held) return;
    const x = e.clientX - held[0],
      y = e.clientY - held[1];
    held = [e.clientX, e.clientY];
    if (e.shiftKey || e.buttons === 2) {
      dx += x;
      dy += y;
    } else {
      yaw += x * 0.008;
      pitch = Math.max(0.12, Math.min(Math.PI / 2, pitch + y * 0.007));
    }
    schedule();
  };
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerup = canvas.onpointercancel = () => (held = null);
  canvas.ondblclick = (e) => {
    ctx.save();
    ctx.resetTransform();
    for (let j = visibleFaces.length - 1; j >= 0; j--) {
      const { f, poly } = visibleFaces[j];
      if (!ctx.isPointInPath(poly, e.offsetX, e.offsetY)) continue;
      d.close();
      jumpTo(layer, f.u, f.v);
      break;
    }
    ctx.restore();
  };
  $('stretch').oninput = $('cut').oninput = schedule;
  new ResizeObserver(schedule).observe(canvas);
  setInterval(() => {
    if (d.open && atlasState.live) schedule();
  }, 300);
}
export { initRelief };
