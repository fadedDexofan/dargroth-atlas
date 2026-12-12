import { translate } from './language.js';
import { $, atlasState, standalone, originalRoutes, planClass } from './ui.js';
import { equipment, presets, guideData, poi } from './catalog.js';
import { compute, skillCost, armorValues } from './mechanics.js';
import { read, save, finished } from './storage.js';
import { snapshot, usePlan, shelf, updateShelf, backup, restore } from './profiles.js';
import { emptyConfig } from './config.js';
import { go, beforeStep, storyHint } from './route.js';
import { jumpTo } from './markers.js';
import { lang, english } from './language.js';

const element = (parent, tag, text = '', className = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  parent.append(el);
  return el;
};
const click = (node, label, action, cls = '') => {
  const b = element(node, 'button', label, cls);
  b.onclick = action;
  return b;
};
const field = (node, title, tag = 'input') => {
  const label = element(node, 'label', title);
  return element(label, tag);
};
const className = (key) =>
  Array.from($('classPick').options).find((e) => e.value === key)?.textContent || key;
const fmt = (n) => Number(n.toFixed(2)).toLocaleString(english ? 'en-US' : 'ru-RU');
const range = (v) => v.map(fmt).join(' – ');
const armorLabel = (t) =>
  t.name[lang] +
  ' · ' +
  [translate('Лёгкая'), translate('Средняя'), translate('Тяжёлая')][t.kind] +
  ' · ' +
  fmt(armorValues(t, 1).weight) +
  ' · #' +
  t.id.slice(5);
const metrics = {
  lamp: translate('Радиус лампы, м'),
  time80: translate('До 80% тьмы, с'),
  potion: translate('Эффект лечения, %'),
  hp: translate('Здоровье'),
  stamina: translate('Выносливость'),
  limit: translate('Предел веса'),
  capacity: translate('Свободный вес'),
  burden: translate('Перегрузка'),
  sight: translate('Обзор, м'),
  darkness: translate('Предел тьмы'),
  tiredness: translate('Предел усталости'),
  chance: translate('Успех чтения, %'),
  evade: translate('Избежать вторжения, %'),
  rest: translate('Срок бодрости, %'),
  darknessRate: translate('Прирост тьмы, ×'),
};
function values(plan) {
  const cfg = plan.config || emptyConfig();
  return compute(
    presets[plan.class].specs,
    [...plan.goals, ...plan.wishes],
    cfg,
    equipment.armor.find((t) => t.id === cfg.armor),
  );
}
function options(node, rows, current) {
  for (const [k, v] of rows) node.add(new Option(v, k));
  node.value = current;
}
function stat(node, label, value, delta = '') {
  const c = element(node, 'div', '', 'stat');
  element(c, 'small', label);
  element(c, 'b', value);
  if (delta) element(c, 'span', delta);
}
function buildPage(root, refresh) {
  const plan = snapshot();
  if (!plan) {
    element(root, 'p', translate('Сначала загрузи героя.'));
    return;
  }
  const cfg = (plan.config = { ...emptyConfig(), ...plan.config }),
    list = shelf();
  const top = element(root, 'div', '', 'labRow');
  element(top, 'h3', className(plan.class));
  const second = field(top, translate('Сравнить с '), 'select');
  options(
    second,
    [
      ['', translate('Стартовый набор')],
      ...list.map((e, i) => [i, e.name + ' · ' + className(e.plan.class)]),
    ],
    '',
  );
  click(top, translate('Сохранить билд'), () => saveNamed(plan, refresh), 'primary');
  const grid = element(root, 'div', '', 'buildGrid'),
    aside = element(grid, 'div', '', 'settings'),
    result = element(grid, 'div');
  const armor = field(aside, translate('Доспех'), 'select');
  armor.id = 'armorPick';
  options(
    armor,
    [
      ['', translate('Без доспеха')],
      ...equipment.armor
        .slice()
        .sort((a, b) => a.name[lang].localeCompare(b.name[lang]))
        .map((t) => [t.id, armorLabel(t)]),
    ],
    cfg.armor,
  );
  function select(key, title, vals) {
    const s = field(aside, title, 'select');
    options(
      s,
      vals.map((x) => [x, x]),
      cfg[key],
    );
    s.onchange = () => {
      cfg[key] = +s.value;
      update();
    };
  }
  function number(parent, obj, key, title, min, max) {
    const el = field(parent, title);
    el.type = 'number';
    el.min = min;
    el.max = max;
    el.step = 'any';
    el.value = obj[key] || 0;
    el.oninput = () => {
      if (el.value !== '' && el.validity.valid) {
        obj[key] = +el.value;
        update();
      }
    };
    el.onchange = () => (el.value = obj[key] || 0);
  }
  select('floor', translate('Ярус получения'), [1, 2, 3, 4]);
  select('base', translate('База здоровья'), [100, 200, 400, 800]);
  number(aside, cfg, 'cargo', translate('Остальной вес'), 0, 999);
  number(aside, cfg, 'reading', translate('Бонус чтения, %'), 0, 100);
  element(aside, 'h4', translate('Условия забега'));
  select('location', translate('Текущий ярус'), [1, 2, 3, 4]);
  const mode = field(aside, translate('Сложность'), 'select');
  options(
    mode,
    [
      [0, translate('История')],
      [1, translate('Обычная')],
      [2, translate('Кошмар')],
    ],
    cfg.mode,
  );
  mode.onchange = () => {
    cfg.mode = +mode.value;
    update();
  };
  number(aside, cfg, 'resist', translate('Сопротивление тьме, %'), 0, 100);
  for (const [key, title] of [
    ['beacon', translate('Светоч зажжён · IV')],
    ['transition', translate('Лампа в переходе')],
    ['damaged', translate('Лампа повреждена')],
    ['cursed', translate('Проклятое место')],
    ['invisible', translate('Невидимость')],
  ]) {
    const el = field(aside, title);
    el.type = 'checkbox';
    el.checked = cfg[key];
    el.onchange = () => {
      cfg[key] = el.checked;
      update();
    };
  }
  element(aside, 'h4', translate('Бонусы и штрафы'));
  for (const spec of presets[plan.class].specs)
    number(aside, cfg.delta, spec.id, spec.name + ' (' + spec.value + ')', -50, 50);
  click(aside, translate('Сбросить расчёт'), () => {
    save('config', emptyConfig());
    refresh();
  });
  armor.onchange = () => {
    cfg.armor = armor.value;
    update();
  };
  second.onchange = () => update(false);
  function update(persist = true) {
    if (persist) save('config', cfg);
    result.replaceChildren();
    const v = values(plan),
      other =
        second.value === ''
          ? { ...plan, goals: [], wishes: [], config: emptyConfig() }
          : list[+second.value].plan,
      base = values(other);
    const cards = element(result, 'div', '', 'metricsGrid');
    for (const [k, label] of Object.entries(metrics)) {
      const diff = v[k] - base[k];
      stat(cards, label, fmt(v[k]), Math.abs(diff) < 0.005 ? '' : (diff > 0 ? '+' : '') + fmt(diff));
    }
    element(
      result,
      'p',
      translate(
        'Тьма рассчитана с нуля при непрерывном накоплении. Эффект лечения относится к выпитому эликсиру. Шанс чтения рассчитан для следующей книги после выбранных эффектов.',
      ),
      'faint',
    );
    const pair = element(result, 'div', '', 'subCard');
    element(pair, 'b', translate('Броня · защита / начальная прочность'));
    for (const [name, line] of [
      [className(plan.class), v],
      [second.selectedOptions[0].textContent, base],
    ])
      element(
        pair,
        'div',
        name + ' · ' + range(line.armor.defense) + ' / ' + range(line.armor.durability),
      );
    element(
      pair,
      'small',
      translate('Диапазон генерации до износа и усилений. Масса выбранной брони уже включена.'),
    );
    const applied = guideData.traits.filter((t) => [...plan.goals, ...plan.wishes].includes(t.id));
    element(result, 'h4', translate('Запланированные эффекты'));
    if (!applied.length)
      element(result, 'p', translate('Выбери черты и исходы книг в разделе «Билд и маршрут».'));
    for (const t of applied) {
      const box = element(result, 'div', '', 'subCard');
      element(box, 'b', t.name);
      element(box, 'div', t.description);
    }
    const skills = standalone ? presets[plan.class].skills : atlasState.live?.progress?.skills || [];
    const rows = skills.filter((t) => !t.perk && plan.targets[t.id]);
    element(result, 'h4', translate('Очки навыков до цели'));
    if (!rows.length) element(result, 'small', translate('Задай цели на вкладке «Навыки».'));
    for (const s of rows)
      element(
        result,
        'p',
        s.name +
          ' · ' +
          s.level +
          ' → ' +
          plan.targets[s.id] +
          ' · ' +
          fmt(skillCost(s.level, plan.targets[s.id], s.value || 0)),
      );
    element(
      result,
      'p',
      translate(
        'Прогноз по стартовому классу и выбранным целям. База здоровья 100 — допущение. Временные эффекты вводятся вручную. Не все черты меняют показатели выше.',
      ),
      'faint',
    );
  }
  update(false);
}
function saveNamed(plan, refresh) {
  const name = prompt(translate('Название билда'), className(plan.class) + ' ' + (shelf().length + 1))
    ?.trim()
    .slice(0, 64);
  if (!name) return;
  const list = shelf();
  list.push({ name, plan });
  if (!updateShelf(list)) return alert(translate('Недостаточно места в браузере.'));
  refresh();
}
function profilePage(root, refresh) {
  const top = element(root, 'div', '', 'labRow');
  if (planClass())
    click(top, translate('Сохранить текущий билд'), () => saveNamed(snapshot(), refresh), 'primary');
  const file = element(root, 'input');
  file.type = 'file';
  file.hidden = true;
  file.accept = '.json';
  click(top, translate('Скачать резервную копию'), () => {
    const link = document.createElement('a');
    link.download = 'Dargroth-private.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup())], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  });
  click(top, translate('Восстановить из копии'), () => file.click());
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > 30e6) throw Error();
      restore(JSON.parse(await f.text()));
    } catch {
      alert(translate('Не удалось восстановить данные. Проверь файл и свободное место.'));
    }
  };
  element(
    root,
    'p',
    translate(
      'Личная копия содержит локальные планы, заметки, счётчики, след и отметки всех профилей этого адреса. Для других игроков используй «Поделиться». Сохранения игры в копию не входят.',
    ),
    'faint',
  );
  const list = shelf();
  for (const [i, e] of list.entries()) {
    const row = element(root, 'div', '', 'subCard labRow');
    const title = element(row, 'div', '', 'grow');
    element(title, 'b', e.name);
    element(
      title,
      'div',
      className(e.plan.class) +
        ' · ' +
        e.plan.goals.map((id) => guideData.traits.find((t) => t.id === id)?.name).join(' / '),
    );
    click(row, translate('Применить'), () => {
      if (usePlan(e.plan)) refresh();
    });
    click(row, translate('Удалить'), () => {
      if (confirm(translate('Удалить выбранный билд?'))) {
        list.splice(i, 1);
        updateShelf(list);
        refresh();
      }
    });
  }
}
function indexPage(root) {
  const head = element(root, 'div', '', 'labRow');
  const search = field(head, translate('Поиск '));
  search.type = 'search';
  const category = field(head, translate('Раздел '), 'select');
  options(
    category,
    [
      ['armor', translate('Броня')],
      ['ring', translate('Кольца')],
      ['elixir', translate('Эликсиры')],
      ['charm', translate('Талисманы')],
      ['artifact', translate('Артефакты')],
      ['effect', translate('Улучшения')],
      ['recipes', translate('Схемы Кузнеца')],
    ],
    'armor',
  );
  const count = element(head, 'span');
  const list = element(root, 'div', '', 'itemGrid');
  function render() {
    list.replaceChildren();
    const k = category.value;
    const data =
      k === 'armor'
        ? equipment.armor
        : k === 'recipes'
          ? equipment.recipes
          : equipment.items.filter((t) => t.category === k);
    for (const t of data) {
      if (
        ![...t.name, t.key, t.id, ...(t.text || [])]
          .join(' ')
          .toLowerCase()
          .includes(search.value.toLowerCase())
      )
        continue;
      const card = element(list, 'div', '', 'subCard');
      element(card, 'b', t.name[lang]);
      if (atlasState.live?.quest?.items?.includes(t.id))
        element(card, 'small', translate('✓ В инвентаре'));
      if (k === 'armor') {
        const spec = armorValues(t, 1);
        element(card, 'div', armorLabel(t).split(' · ').slice(1).join(' · '));
        element(card, 'small', translate('Защита на I ярусе · ') + range(spec.defense));
        if (planClass())
          click(card, translate('Рассчитать'), () => {
            save('config', { ...read('config', emptyConfig()), armor: t.id });
            openPage(0);
          });
      } else if (k === 'recipes') {
        element(
          card,
          'div',
          t.cost
            .map(
              ([id, n]) =>
                [
                  translate('Сталь'),
                  translate('Бронза'),
                  translate('Кольчуга'),
                  translate('Кожа'),
                  translate('Ткань'),
                ][id] +
                ' × ' +
                n,
            )
            .join(' + '),
        );
        element(
          card,
          'small',
          t.armor
            .map((x) => [translate('Лёгкая'), translate('Средняя'), translate('Тяжёлая')][x - 10])
            .join(' / '),
        );
      } else {
        element(card, 'div', t.text[lang] || t.id);
        const route = bookSteps[t.id];
        if (route !== undefined) click(card, translate('На карте'), () => visit(3, route));
      }
    }
    count.textContent = list.children.length + ' / ' + data.length;
  }
  category.onchange = render;
  search.oninput = render;
  render();
}
const bookSteps = {
  artifact_grimoire_song: 9,
  artifact_grimoire_voices: 10,
  artifact_grimoire_doors: 11,
  artifact_grimoire_dream: 12,
  artifact_grimoire_roots: 13,
};
function visit(n, original) {
  $('lab').close();
  $('tier').selectedIndex = n;
  $('tier').onchange();
  go(atlasState.plan?.[n]?.indexOf(original) ?? original);
}
function storyPage(root) {
  const head = element(root, 'div', '', 'labRow');
  const floor = field(head, translate('Ярус '), 'select');
  options(
    floor,
    originalRoutes.map((_, n) => [n, n + 1]),
    atlasState.tier,
  );
  const recommend = click(head, translate('Следующая цель'), () => {}, 'primary');
  const list = element(root, 'div');
  function render() {
    const n = +floor.value,
      order = atlasState.plan?.[n] || originalRoutes[n].map((_, j) => j);
    list.replaceChildren();
    const pending = (j) => (beforeStep[n + '_' + j] || []).filter((p) => !finished(n + '_' + p));
    const next = order.find((j) => !finished(n + '_' + j) && !pending(j).length);
    recommend.disabled = next === undefined;
    recommend.onclick = () => visit(n, next);
    element(
      list,
      'p',
      translate(
        'Рекомендация учитывает порядок плана и отмеченные условия. Проходимость коридоров не проверяется.',
      ),
      'faint',
    );
    for (const [ix, j] of order.entries()) {
      const step = originalRoutes[n][j],
        done = finished(n + '_' + j);
      if (atlasState.veil && !done && next !== j) continue;
      const card = element(list, 'details', '', 'subCard');
      card.classList.toggle('priority', next === j);
      const line = element(
        card,
        'summary',
        (done ? '✓ ' : next === j ? '◆ ' : '') + (ix + 1) + ' · ' + step[2],
      );
      if (next === j) card.open = true;
      const needs = beforeStep[n + '_' + j] || [];
      if (needs.length)
        element(
          card,
          'p',
          needs
            .map((m) => (finished(n + '_' + m) ? '✓ ' : '○ ') + originalRoutes[n][m][2])
            .join(' + ') +
            ' → ' +
            step[2],
          'faint',
        );
      element(card, 'p', step[4]);
      const hint = storyHint(n + '_' + j);
      if (hint) element(card, 'p', hint, 'faint');
      click(card, translate('На карте'), () => visit(n, j));
    }
  }
  floor.onchange = render;
  render();
}
const pages = [buildPage, profilePage, indexPage, storyPage];
function openPage(n) {
  if (!$('lab').open) $('lab').showModal();
  Array.from($('labTabs').children).forEach((x, i) => x.classList.toggle('on', n === i));
  const root = $('labBody');
  root.replaceChildren();
  root.scrollTop = 0;
  pages[n](root, () => openPage(n));
}
export function initLab() {
  [
    translate('Расчёт'),
    translate('Мои билды'),
    translate('Предметы'),
    translate('Прохождение'),
  ].forEach((t, i) => click($('labTabs'), t, () => openPage(i)));
  $('labButton').onclick = () => openPage(0);
  $('labClose').onclick = () => $('lab').close();
}
