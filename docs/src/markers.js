import { translate } from './language.js';
import { panel, $, info, enabled, atlasState, cycle, g, dist, rr } from './ui.js';
import { draw, build, focus, project } from './map.js';
import { routeUI } from './route.js';
import { layoutPoints, paintPoints } from './interiors.js';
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
  $('autoLoot').checked = false;
  sync();
  draw();
};
$('furniture').onchange = draw;
$('autoLoot').onchange = () => {
  info.hidden = true;
  draw();
};
function sync() {
  $('autoLoot').disabled = $('furniture').disabled = !!atlasState.veil;
  routeUI();

  info.hidden = true;
  $('groups').replaceChildren();
  groups.forEach(([name, color, symbol], j) => {
    if (atlasState.veil && [4, 10, 11, 13, 15].includes(j)) return;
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
      pick(pt[9]);
      atlasState.pressPoint = null;
    };
    $('groups').append(el);
  });
}
function visible(zoom = atlasState.zoom, tier = atlasState.tier, auto = $('autoLoot').checked) {
  const detail = zoom >= 6 && auto && !atlasState.veil;
  let F = $('heightFilter').selectedIndex;
  return poi[tier]
    .filter(
      ([j, u, v, Y, , chance, active]) =>
        !(atlasState.veil && [4, 10, 11, 13, 15].includes(j)) &&
        (enabled.has(j) || (detail && (j === 7 || j === 15) && active && !chance)) &&
        (!F || F === (Y < -1.6 ? 2 : Y > 1.6 ? 3 : 1)),
    )
    .sort((a, b) => b[0] - a[0]);
}
function dots() {
  const nav = $('plus').parentElement;
  const left = nav.offsetLeft - 14,
    top = nav.offsetTop - 14;
  atlasState.bins = layoutPoints(
    visible(),
    project,
    atlasState.width,
    atlasState.height,
    atlasState.spots,
    atlasState.zoom,
    (x, y) => x > left && y > top,
  );
  paintPoints(g, atlasState.bins, groups);
}
function pick(preferred) {
  const distance = (o) => dist(atlasState.pressPoint, project(o[1], o[2]));
  const bin =
    !preferred && atlasState.bins.find((b) => dist(atlasState.pressPoint, [b.u, b.v]) < 14);
  const hits = bin ? bin.rows.slice() : visible().filter((o) => distance(o) < 14);
  hits.sort(
    (a, b) => Number(b[9] === preferred) - Number(a[9] === preferred) || distance(a) - distance(b),
  );
  info.hidden = !hits.length;
  if (!hits.length) return;
  panel.classList.add('hide');
  let index = 0;
  function card() {
    const row = hits[index];
    const [j, u, v, h, title, possible, active, kind, name, id] = row;
    atlasState.inspected = row;
    info.replaceChildren();
    function make(parent, tag, text, cls) {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      parent.append(el);
      return el;
    }
    const close = make(info, 'button', '×');
    close.id = 'close';
    close.ariaLabel = translate('Закрыть');
    close.onclick = () => {
      info.hidden = true;
      draw();
    };
    const heading = make(info, 'h3', title);
    heading.style.color = groups[j][1];
    const status = !active
      ? 'Выключено в исходной сцене'
      : possible
        ? 'Возможная точка'
        : 'Объект сцены';
    make(info, 'div', translate(status) + ' · Y ' + h + translate(' м'));
    if (j === 7) make(info, 'div', translate('Содержимое зависит от забега'));
    if (j === 15)
      make(
        info,
        'div',
        translate('Предмет есть в данных карты. В твоём забеге его может не быть.'),
      );
    if (j === 1) make(info, 'div', translate('Безопасность сна проверяй в игре'));
    const bar = make(info, 'div', '', 'objectsBar');
    if (hits.length > 1) {
      for (const delta of [-1, 1]) {
        if (delta === 1) make(bar, 'span', index + 1 + ' / ' + hits.length);
        const b = make(bar, 'button', delta < 0 ? '‹' : '›');
        b.ariaLabel = translate(delta < 0 ? 'Предыдущий объект' : 'Следующий объект');
        b.onclick = () => {
          index = (index + delta + hits.length) % hits.length;
          card();
        };
      }
    }
    const zoom = make(bar, 'button', '+');
    zoom.ariaLabel = zoom.title = translate('Приблизить');
    zoom.onclick = () => {
      atlasState.fitMode = 0;
      atlasState.zoom = Math.min(160, Math.max(24, atlasState.zoom * 2));
      focus(u, v, atlasState.width / 2, (atlasState.height - info.offsetHeight) / 2);
    };
    const open = make(bar, 'button', '3D');
    open.ariaLabel = translate('Свободная камера 3D');
    open.onclick = () => $('reliefBtn').click();
    const details = make(info, 'details', '');
    make(details, 'summary', translate('Координаты и ID'));
    make(details, 'div', 'X ' + u + ' · ↓ ' + v + ' · #' + id + ' · ' + kind + ' · ' + name);
    info.scrollTop = 0;
    draw();
  }
  card();
  const [x, y] = atlasState.pressPoint;
  if (x < info.offsetLeft + info.offsetWidth + 20 && y > info.offsetTop - 34) {
    const [u, v] = hits[0].slice(1, 3);
    atlasState.fitMode = 0;
    if (info.offsetTop > 90) focus(u, v, atlasState.width / 2, info.offsetTop / 2);
    else focus(u, v, (atlasState.width + info.offsetWidth - 52) / 2, atlasState.height / 2);
  }
}
function spotlight() {
  const coords =
    !info.hidden && atlasState.inspected
      ? atlasState.inspected.slice(1, 3)
      : atlasState.beacon?.[0] === atlasState.tier
        ? atlasState.beacon.slice(1, 3)
        : null;
  if (!coords) return;
  const [X, Y] = project(...coords);
  g.save();
  g.strokeStyle = '#fff5b4';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(X, Y, 18, 0, 2 * Math.PI);
  g.stroke();
  g.restore();
}
function jumpTo(n, u, v, group, id) {
  info.hidden = true;
  $('follow').checked = false;
  atlasState.tier = n;
  $('tier').selectedIndex = n;
  $('heightFilter').selectedIndex = 0;
  if (
    group != null &&
    !(
      [7, 15].includes(group) &&
      !atlasState.veil &&
      $('autoLoot').checked &&
      poi[n].some((row) => row[0] === group && row[9] === id && row[6] && !row[5])
    )
  )
    enabled.add(group);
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
    pick(id);
  }
}
export { sync, visible, dots, spotlight, pick, jumpTo };
