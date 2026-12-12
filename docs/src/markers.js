import { translate } from './language.js';
import { panel, $, info, enabled, atlasState, cycle, g, dist, rr } from './ui.js';
import { draw, build, focus, project } from './map.js';
import { routeUI } from './route.js';
import { groups, poi } from './catalog.js';

panel.classList.add('hide');
$('show').onclick = () => {
  panel.classList.toggle('hide');
  info.hidden = true;
  rr.classList.remove('mobile');
  routeUI();
};
$('clear').onclick = () => {
  enabled.clear();
  sync();
  draw();
};
function sync() {
  routeUI();

  info.hidden = true;
  $('groups').replaceChildren();
  groups.forEach(([name, color, symbol], j) => {
    if (atlasState.veil && [4, 10, 11, 13].includes(j)) return;
    let count = poi[atlasState.tier].filter((o) => o[0] === j).length;
    let el = document.createElement('label');
    el.innerHTML =
      '<input type="checkbox"><b style="color:' +
      color +
      ';font: bold 15px system-ui;width:16px;text-align:center">' +
      symbol +
      '</b>' +
      name +
      '<span>' +
      count +
      '</span>';
    let box = el.firstChild;
    box.checked = enabled.has(j);
    box.onchange = () => {
      box.checked ? enabled.add(j) : enabled.delete(j);
      info.hidden = true;
      draw();
    };
    let num = el.lastChild;
    num.style.cssText = 'color:#efd5a2;text-decoration:underline;cursor:pointer;padding:0 4px';
    num.title = translate('Перейти к следующей точке');
    num.onclick = (e) => {
      e.preventDefault();
      let key = atlasState.tier + '-' + j;
      let arr = poi[atlasState.tier].filter((o) => o[0] === j).sort((a, b) => b[6] - a[6]);
      if (!arr.length) return;
      cycle[key] = ((cycle[key] ?? -1) + 1) % arr.length;
      let pt = arr[cycle[key]];
      enabled.add(j);
      $('heightFilter').selectedIndex = 0;
      build();
      atlasState.zoom = Math.max(atlasState.zoom, 14);
      focus(pt[1], pt[2]);
      atlasState.pressPoint = [atlasState.width / 2, atlasState.height / 2];
      pick();
      atlasState.pressPoint = null;
    };
    $('groups').append(el);
  });
}
function visible() {
  let F = $('heightFilter').selectedIndex;
  return poi[atlasState.tier]
    .filter(
      ([j, u, v, Y]) =>
        !(atlasState.veil && [4, 10, 11, 13].includes(j)) &&
        enabled.has(j) &&
        (!F || F === (Y < -1.6 ? 2 : Y > 1.6 ? 3 : 1)),
    )
    .sort((a, b) => b[0] - a[0]);
}
function dots() {
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let [j, u, v, Y, l, r] of visible()) {
    let [X, H] = project(u, v);
    if (X < -12 || H < -12 || X > atlasState.width + 12 || H > atlasState.height + 12) continue;
    if (atlasState.spots.some(([a, b]) => Math.hypot(X - a, H - b) < 24)) continue;
    let [, color, symbol] = groups[j],
      R = j === 7 || j === 8 || j === 6 || j === 12 ? Math.min(9, 4 + atlasState.zoom * 0.45) : 10;
    g.beginPath();
    g.arc(X, H, R, 0, Math.PI * 2);
    g.lineWidth = 2;
    g.fillStyle = '#0d171f';
    g.fill();
    g.strokeStyle = color;
    g.setLineDash(r ? [3, 2] : []);
    g.stroke();
    g.fillStyle = color;
    g.font = 'bold ' + Math.round(R * 1.3) + 'px system-ui';
    g.fillText(symbol, X, H + 0.5);
  }
  g.restore();
}
function pick() {
  let d = (o) => dist(atlasState.pressPoint, project(o[1], o[2])),
    hits = visible()
      .filter((o) => d(o) < 14)
      .sort((a, b) => d(a) - d(b));
  info.hidden = !hits.length;
  if (!hits.length) return;
  panel.classList.add('hide');
  info.innerHTML = '<button id="close">×</button>';
  $('close').ariaLabel = translate('Закрыть');
  $('close').onclick = () => (info.hidden = true);
  for (let [j, u, v, Y, l, r, ok, k, n, id] of hits) {
    let el = document.createElement('section'),
      hd = document.createElement('h3');
    hd.textContent = l;
    hd.style.color = groups[j][1];
    el.append(hd);
    for (let txt of [
      !ok
        ? translate('Выключено в исходной сцене')
        : r
          ? translate('Возможная точка')
          : translate('Объект сцены'),
      j === 7
        ? translate('Содержимое зависит от забега')
        : j === 1
          ? translate('Безопасность сна проверяй в игре')
          : '',
      k + ' · ' + n,
      'X ' + u + '   ↓ ' + v + translate('   ·   высота ') + Y + '   ·   #' + id,
    ]) {
      if (txt) {
        let div = document.createElement('div');
        div.textContent = txt;
        el.append(div);
      }
    }
    info.append(el);
  }
  info.scrollTop = 0;
  const [x, y] = atlasState.pressPoint;
  if (x < info.offsetLeft + info.offsetWidth + 20 && y > info.offsetTop - 20) {
    const [u, v] = hits[0].slice(1, 3);
    atlasState.fitMode = 0;
    if (info.offsetTop > 90) focus(u, v, atlasState.width / 2, info.offsetTop / 2);
    else focus(u, v, (atlasState.width + info.offsetWidth - 52) / 2, atlasState.height / 2);
  }
}
function spotlight() {
  if (!atlasState.beacon || atlasState.tier !== atlasState.beacon[0]) return;
  const [X, Y] = project(atlasState.beacon[1], atlasState.beacon[2]);
  g.save();
  g.strokeStyle = '#fff5b4';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(X, Y, 18, 0, 2 * Math.PI);
  g.stroke();
  g.restore();
}
function jumpTo(n, u, v, group) {
  $('follow').checked = false;
  atlasState.tier = n;
  $('tier').selectedIndex = n;
  $('heightFilter').selectedIndex = 0;
  if (group != null) enabled.add(group);
  rr.classList.add('collapsed');
  rr.classList.remove('mobile');
  panel.classList.add('hide');
  atlasState.beacon = [atlasState.tier, u, v];
  build();
  atlasState.angle = 0;
  atlasState.fitMode = 0;
  atlasState.zoom = 14;
  focus(u, v);
  if (group != null) {
    atlasState.pressPoint = project(u, v);
    pick();
  }
}
export { sync, visible, dots, spotlight, pick, jumpTo };
