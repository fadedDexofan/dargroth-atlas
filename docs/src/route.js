import { translate } from './language.js';
import { key, atlasState, $, rr, info, panel, g, dist } from './ui.js';
import { finished, toggleStep } from './storage.js';
import { textChecks } from './story.js';
import { routes } from './catalog.js';
import { draw, build, focus, resize, project } from './map.js';

const beforeStep = {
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
const heroMilestones = {
  Page: translate('Страница паладина'),
  BellNote: translate('Записка Звонаря'),
  Paladin: translate('Паладин'),
  AvallorPedestalActivated: translate('Активирован пьедестал Аваллора'),
  SoolObeliskActivated: translate('Активирован обелиск Соола'),
  AstralColliderActivated: translate('Запущен Астральный Коллайдер'),
  DeepTowerVisited: translate('Посещение Глубинной Башни'),
  SavedComrade: translate('Спасён воин'),
  StellarAnvilRepaired: translate('Восстановлена Звёздная наковальня'),
  AvallorTombRepaired: translate('Восстановлена гробница Аваллора'),
  WarriorAltarOath: translate('Принесена клятва'),
  YargeeBurried: translate('Йарги погребён'),
  GreatBellActivated: translate('Прозвучал Великий Колокол'),
  ForgeHeartActivated: translate('Запущено Сердце Кузни'),
  TeralixorLegacyReceived: translate('Получено наследие Тераликсора'),
  HolyBeaconActivated: translate('Зажжён Светоч'),
  ThreeHeadedBooksSealed: translate('Книги запечатаны'),
};
function requirements() {
  const current = key(atlasState.step),
    needs = beforeStep[current] || [];
  const left = needs.filter((j) => !finished(atlasState.tier + '_' + j));
  if (left.length && !finished(current)) {
    const row = document.createElement('div');
    row.className = 'needs';
    row.textContent = translate('Проверить перед этапом  ');
    for (const n of left) {
      const a = document.createElement('button'),
        j = atlasState.plan ? atlasState.plan[atlasState.tier].indexOf(n) : n;
      a.textContent = '№' + (j + 1) + (atlasState.veil ? '' : ' ' + routes[atlasState.tier][j][2]);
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
        (book.read == null ? '—' : book.read ? translate('Прочитана') : translate('Не прочитана')) +
        ' · ' +
        (book.held == null ? '—' : book.held ? translate('В инвентаре') : translate('Нет в инвентаре'));
      $('detail').append(row);
    }
  }
}
const booksByRoute = {
  '3_9': 'artifact_grimoire_song',
  '3_10': 'artifact_grimoire_voices',
  '3_11': 'artifact_grimoire_doors',
  '3_12': 'artifact_grimoire_dream',
  '3_13': 'artifact_grimoire_roots',
};
function routeUI() {
  if (atlasState.tier !== atlasState.oldTier) {
    rr.classList.remove('mobile');
    atlasState.oldTier = atlasState.tier;
    atlasState.step = Math.max(
      0,
      routes[atlasState.tier].findIndex((v, j) => !finished(key(j))),
    );
  }
  let steps = routes[atlasState.tier],
    q = steps[atlasState.step];
  const complete = steps.filter((_, j) => finished(key(j))).length;
  $('bar').style.width = (100 * complete) / steps.length + '%';
  $('guide').setAttribute(
    'aria-expanded',
    String(innerWidth < 850 ? rr.classList.contains('mobile') : !rr.classList.contains('collapsed')),
  );
  $('brief').textContent =
    (complete === steps.length
      ? translate('Ярус пройден') + ' · '
      : finished(key(atlasState.step))
        ? '✓ '
        : '') +
    (atlasState.step + 1) +
    ' · ' +
    q[2];
  $('progress').textContent =
    translate('ЯРУС ') +
    (atlasState.tier + 1) +
    '   /   ' +
    steps.filter((v, j) => finished(key(j))).length +
    translate(' ИЗ ') +
    steps.length;
  $('detail').innerHTML =
    '<small>' +
    q[3].toUpperCase() +
    ' · ' +
    (atlasState.step + 1) +
    '</small><h2>' +
    q[2] +
    '</h2>' +
    q[4];
  requirements();
  const tip = storyHint(key(atlasState.step));
  if (tip) {
    let box = document.createElement('details');
    box.className = 'needs';
    let summary = document.createElement('summary');
    summary.textContent = translate('Условия и последствия');
    box.append(summary, document.createTextNode(tip));
    $('detail').append(box);
  }
  const currentId = key(atlasState.step);
  if (tip || textChecks[currentId]) {
    const check = document.createElement('button');
    check.id = 'stageChecks';
    check.textContent = translate('Открыть этап');
    check.onclick = () => window.dispatchEvent(new CustomEvent('story-open', { detail: currentId }));
    $('detail').append(check);
  }
  $('complete').classList.toggle('done', finished(key(atlasState.step)));
  $('complete').disabled = !!atlasState.automatic[key(atlasState.step)];
  $('complete').textContent = atlasState.automatic[key(atlasState.step)]
    ? translate('✓ Игра')
    : finished(key(atlasState.step))
      ? translate('✓ Пройдено')
      : translate('Отметить');
  $('prev').disabled = !atlasState.step;
  $('next').disabled = atlasState.step === steps.length - 1;
  const focused = document.activeElement;
  const activeIndex = [...$('steps').children].findIndex((node) => node.contains(focused));
  $('steps').replaceChildren();
  steps.forEach((r, j) => {
    let b = document.createElement('button');
    const hidden = atlasState.veil && j !== atlasState.step && !finished(key(j));
    b.innerHTML = '<span>' + (j + 1) + '</span>' + (hidden ? '•••' : r[2]);
    let cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = finished(key(j));
    cb.disabled = !!atlasState.automatic[key(j)];
    cb.setAttribute('aria-label', hidden ? String(j + 1) : r[2]);
    cb.onclick = (e) => {
      e.stopPropagation();
      toggleStep(j);
    };
    const row = document.createElement('div');
    const hitArea = document.createElement('label');
    hitArea.append(cb);
    row.append(hitArea, b);
    if (j === atlasState.step) b.setAttribute('aria-current', 'step');
    if (cb.disabled) b.insertAdjacentHTML('beforeend', translate('<b class=via>игра</b>'));
    row.className = j === atlasState.step ? 'step sel' : 'step';
    b.onclick = () => go(j);
    $('steps').append(row);
  });
  let s = $('steps'),
    b = s.children[atlasState.step];
  if (activeIndex >= 0)
    s.children[activeIndex]?.querySelector(focused.tagName)?.focus({ preventScroll: true });
  if (b.offsetTop < s.scrollTop || b.offsetTop + b.offsetHeight > s.scrollTop + s.clientHeight)
    s.scrollTop = b.offsetTop - 60;
  draw();
}
function go(j, zoomIn = true) {
  $('follow').checked = false;
  atlasState.step = j;
  rr.scrollTop = 0;
  routeUI();
  info.hidden = true;
  panel.classList.add('hide');
  $('number').checked = true;
  if (innerWidth < 850) {
    rr.classList.remove('mobile');
  }
  if (zoomIn) {
    $('heightFilter').selectedIndex = 0;
    build();
    atlasState.fitMode = 0;
    atlasState.zoom = Math.max(7, Math.min(17, Math.min(atlasState.width, atlasState.height) / 40));
    focus(...routes[atlasState.tier][atlasState.step].slice(0, 2));
  }
}
$('complete').onclick = () => toggleStep(atlasState.step);
$('prev').onclick = () => go(atlasState.step - 1);
$('next').onclick = () => go(atlasState.step + 1);
$('locate').onclick = () => go(atlasState.step);
$('guide').onclick = () => {
  if (innerWidth < 850) {
    rr.classList.toggle('mobile');
    rr.scrollTop = 0;
    panel.classList.add('hide');
    info.hidden = true;
    routeUI();
  } else {
    rr.classList.toggle('collapsed');
    routeUI();
    resize();
  }
};
$('brief').onclick = $('guide').onclick;
$('number').onchange = draw;
function numbers() {
  atlasState.spots = [];
  if (!$('number').checked || $('heightFilter').selectedIndex) return;
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 12px system-ui';
  let steps = routes[atlasState.tier];
  for (let j of steps
    .map((v, j) => j)
    .sort((a, b) => (b === atlasState.step) - (a === atlasState.step))) {
    if (atlasState.veil && j !== atlasState.step && !finished(key(j))) continue;
    let [u, v] = project(...steps[j].slice(0, 2)),
      X = u,
      Y = v;
    if (X < 0 || X > atlasState.width || Y < 0 || Y > atlasState.height) continue;
    let r = 0;
    while (
      (X < 15 ||
        X > atlasState.width - 15 ||
        Y < 15 ||
        Y > atlasState.height - 15 ||
        (X > atlasState.width - 76 && Y > atlasState.height - 239) ||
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
    g.fillText(j + 1, X, Y + 0.5);
  }
  g.restore();
}
function routeHit() {
  let s = atlasState.spots.find(([X, Y]) => dist(atlasState.pressPoint, [X, Y]) < 14);
  if (!s) return false;
  atlasState.step = s[2];
  info.hidden = true;
  panel.classList.add('hide');
  if (innerWidth < 850) rr.classList.add('mobile');
  else if (rr.classList.contains('collapsed')) {
    rr.classList.remove('collapsed');
    resize();
  }
  routeUI();
  return true;
}
export function storyHint(id) {
  const q = atlasState.live?.quest;
  const checks = {
    '0_12': translate('Колокол привлекает существ. Сначала проверь путь к выходу.'),
    '1_3': translate(
      'Для дополнительной реплики Айгреда игра проверяет любую запись группы 11 — дневник адепта Четырёх Башен. Сам череп эту проверку не заменяет.',
    ),
    '1_6': translate(
      'Для отдельной реплики собери шесть частей «Завета Аваллора». При действующем благословении пьедестала диалог меняется. Восстановление гробницы и получение награды отслеживаются отдельно.',
    ),
    '2_6': translate(
      'Для диалога Тераликсор проверяет, нашёл ли герой записи № 3007 и прочёл ли все три книги серии. Условия отдельных реплик не гарантируют получение наследия.',
    ),
    '1_7': translate('Погребение Йарги и разговор с Айгредом — отдельные события.'),
    '2_7': translate(
      'Проверь ключ Архитектора и питание Врат. До перехода реши, нужна ли награда Тераликсора.',
    ),
    '3_8': translate(
      'Перед первой беседой можно открыть реплику, прочитав книгу № 401 или 408. Книга № 419 даёт отдельную тему. Верни Граллион отдельно. Это снимет проклятие Айгреда и сохранит награду за пять книг.',
    ),
    '3_14': translate(
      'Сначала верни Граллион, если проклят Айгредом. Верни пять книг и разбуди статую. После запечатывания доступна одна награда. Усиление воли, снятие подходящей черты и очищение проклятия расходуют общий выбор.',
    ),
    '3_15': translate('Перед спуском проверь обе сферы и получение награды за книги.'),
  };
  let text = checks[id] || '';
  if (typeof q?.diary11 === 'boolean' && id === '1_3')
    text += q.diary11 ? translate(' ✓ Дневник найден.') : translate(' Дневник пока не найден.');
  if (q && id === '3_8' && q.grallionReturned) text += translate(' ✓ Граллион возвращён.');
  if (q && id === '3_14' && q.returned != null)
    text +=
      ' · ' +
      q.returned +
      '/5' +
      (q.rewardUsed
        ? translate(' · Награда получена')
        : q.sealed === true && q.rewardUsed === false
          ? translate(' · Можно выбрать награду')
          : q.sealed === false && q.active && q.returned === 5
            ? translate(' · Можно запечатать')
            : '');
  return text;
}
export { go, numbers, routeHit, routeUI, beforeStep, heroMilestones };
