import { translate } from './language.js';
import { $, standalone, atlasState, originalRoutes } from './ui.js';
import { read, save, finished } from './storage.js';
import { resize } from './map.js';
import { swapPlan, validGoals } from './planner.js';
import { beforeStep, heroMilestones } from './route.js';

function initTracker() {
  const d = $('tracker'),
    grid = $('cards'),
    tabNames = [
      translate('Черты'),
      translate('Гримуары'),
      translate('Навыки'),
      translate('Характеристики'),
      translate('Ярус'),
      translate('События'),
      translate('Маршрут'),
      translate('Запасы'),
      translate('Забег'),
    ];
  let tab = 0,
    signature = '',
    pins = [],
    owner = null;
  const rules = {
    hardy: translate('Переходы к 20% здоровья или ниже'),
    bad_blood: translate('Отравления'),
    scarred: translate('Кровотечения'),
    lame: translate('Травмы от капканов'),
    steel_nerves: translate('Успешные сопротивления испугу'),
    marked_by_darkness: translate('Переходы к 80% тьмы или выше'),
    last_effort: translate('Убийства при здоровье до 20% включительно'),
    sharp_eye: translate('Попадания из арбалета с 6 м и дальше'),
    light_step: translate('Удары в спину'),
    heavy_hand: translate('Убийства топором или молотом'),
    thief_habit: translate('Успешные взломы с шансом ниже 50%'),
    shield_bearer: translate('Блоки щитом'),
  };
  const books = {
    artifact_grimoire_voices: translate('О голосах в камне'),
    artifact_grimoire_dream: translate('Сон без спящего'),
    artifact_grimoire_roots: translate('О корнях, растущих в плоти'),
    artifact_grimoire_song: translate('Песнь нижних залов'),
    artifact_grimoire_doors: translate('Двери под сердцем Даргрота'),
    artifact_grallion_book: translate('Граллион'),
  };
  const stats = {
    Points: translate('Очки'),
    KilledCreatures: translate('Убито существ'),
    KilledCreaturesWeight: translate('Вес убийств'),
    OpenedLocks: translate('Открыто замков'),
    OpenedLocksWeight: translate('Вес замков'),
    FoundSecrets: translate('Найдено секретов'),
    FoundArtifacts: translate('Найдено артефактов'),
    ActivatedArtifacts: translate('Активировано артефактов'),
    FoundRings: translate('Найдено колец'),
    DreamcatchersUsed: translate('Использовано ловцов снов'),
    ShadowShoots: translate('Выстрелы из тени'),
    TotalShoots: translate('Всего выстрелов'),
    Backstabs: translate('Удары в спину'),
    MeleeAttacks: translate('Атаки в ближнем бою'),
    ShieldReflections: translate('Блоки щитом'),
    WeaponBlockReflections: translate('Блоки оружием'),
    DamagedNumber: translate('Случаи получения урона'),
    AlmostDeadTimes: translate('На грани смерти'),
    KilledByBolt: translate('Убито болтом'),
    KilledByTrap: translate('Убито ловушкой'),
    KilledByMelee: translate('Убито в ближнем бою'),
    PoisonedNumber: translate('Отравления'),
    OnlyLightArmorWearing: translate('Только лёгкая броня'),
    OnlyMidArmorWearing: translate('Только средняя броня'),
    OnlyHeavyArmorWearing: translate('Только тяжёлая броня'),
  };
  const state = {
    owned: translate('Получена'),
    queued: translate('Отдых №'),
    conflict: translate('Несовместима'),
    book: translate('Возможный исход'),
    full: translate('Лимит достигнут'),
    unknown: translate('Нет данных'),
    active: translate('Копится'),
  };
  const clean = (x) =>
    String(x ?? '—').replace(/<\/?(?:color|size|b|i|sprite|style|u)\b[^>]*>/gi, '');
  function el(parent, tag, text, cls = '') {
    let e = document.createElement(tag);
    e.className = cls;
    if (text != null) e.textContent = clean(text);
    parent.append(e);
    return e;
  }
  function paint(force = false) {
    const p = standalone ? atlasState.manual : atlasState.live?.progress,
      hash = JSON.stringify([
        atlasState.profile,
        atlasState.live?.tier,
        p,
        atlasState.live?.events,
        atlasState.live?.journal,
        tab,
        d.open,
      ]);
    if (hash === signature && !force) return;
    signature = hash;
    if (force || owner !== atlasState.profile) {
      owner = atlasState.profile;
      pins = read('pins', []);
      if (!Array.isArray(pins)) pins = [];
    }
    const bar = $('pins'),
      top = $('trackerTitle'),
      hint = $('explain');
    bar.replaceChildren();
    const old = grid.scrollTop,
      focus = document.activeElement?.dataset?.pin;
    grid.replaceChildren();
    grid.classList.toggle('order', tab === 6);
    if (!p) {
      top.textContent = translate('Дневник героя');
      hint.textContent = atlasState.live
        ? translate('Нет данных о прогрессе. Проверь версию мода и строки Progress в Latest.log.')
        : translate('Ожидание данных игры');
      return;
    }
    const cls =
      {
        BlackSmith: translate('Кузнец'),
        Warrior: translate('Воин'),
        Thief: translate('Вор'),
        Hunter: translate('Охотник'),
        Monk: translate('Монах'),
      }[p.class] || p.class;
    top.textContent = standalone
      ? cls + translate('  /  План билда')
      : cls + '  ·  №' + atlasState.profile + translate('   /   Ярус ') + atlasState.live.tier;
    const byId = Object.fromEntries(p.traits.map((t) => [t.id, t]));
    const ratio = (t) => String(t.value ?? '—') + (t.goal > 0 ? ' / ' + t.goal : '');
    const label = (t) => (state[t.state] || t.state) + (t.queue ? ' ' + t.queue : '');
    function card(page, key, title, val, detail = '', row = null, badge = '', negative = false) {
      if (pins.includes(key)) {
        const b = el(bar, 'button', title + '  ' + val + (badge ? ' · ' + badge : ''));
        b.dataset.target = key;
        b.onclick = () => {
          openPage(page);
          const target = Array.from(grid.querySelectorAll('[data-pin]')).find(
            (e) => e.dataset.pin === key,
          );
          target?.focus({ preventScroll: true });
          target?.closest('article').scrollIntoView({ block: 'center' });
        };
      }
      if (!d.open || page !== tab) return;
      const c = el(grid, 'article'),
        line = el(c, 'div', null, 'row'),
        pin = el(line, 'button', pins.includes(key) ? '★' : '☆');
      pin.dataset.pin = key;
      pin.title = translate('Закрепить на карте · ') + title;
      pin.setAttribute('aria-pressed', pins.includes(key));
      pin.onclick = () => {
        pins = pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key];
        save('pins', pins);
        paint(true);
        resize();
      };
      el(line, 'b', title);
      el(line, 'b', val, 'count');
      if (row?.goal > 0 && row.value != null) {
        const track = el(c, 'div', null, 'meter');
        el(track, 'div').style.width =
          Math.min(100, Math.max(0, (100 * row.value) / row.goal)) + '%';
      }
      if (badge) el(c, 'span', badge, negative ? 'red' : 'accent');
      if (detail) el(c, 'div', detail, 'detail');
      return c;
    }
    const free = Math.max(0, p.limit - p.used - p.queued);
    hint.textContent = [
      translate('Получено ') +
        p.used +
        translate(' из ') +
        p.limit +
        translate('   ·   В очереди ') +
        p.queued +
        translate('   ·   Свободно ') +
        free +
        '     ' +
        (free
          ? translate('За отдых выдаётся одна черта.')
          : translate('Накопление остановлено. Очередь занимает места.')),
      translate('Книги не занимают места обычных черт. У каждой два возможных исхода.'),
      translate('Прогресс к следующему уровню и перки героя.'),
      translate('Текущее, исходное и максимальное значения.'),
      translate('Статистика текущего яруса. При переходе значения могут измениться.'),
      translate('События и находки, подтверждённые игрой.'),
    ][tab];
    if (standalone)
      hint.textContent =
        [
          translate('Выбери до трёх целей. Счётчики заполняются вручную. Цели ') +
            atlasState.goals.length +
            ' / 3',
          translate('Выбери желаемый исход для каждой книги. В игре результат зависит от броска.'),
          translate('Нажми на звезду, чтобы видеть уровень навыка на карте.'),
          translate('Стартовые характеристики выбранного класса.'),
        ][tab] || '';
    if (tab === 0 && atlasState.goals.length)
      hint.textContent += '  ·  ' + atlasState.goals.map((id) => byId[id]?.name || id).join(' → ');
    if (tab === 7 || tab === 8)
      hint.textContent = atlasState.live?.journal
        ? tab === 7
          ? translate('Содержимое инвентаря и время в игре')
          : translate('Итоги по данным игры · GetTotalStatistics')
        : translate('Нет данных журнала');
    for (const [k, v] of Object.entries(atlasState.live?.journal?.supplies || {}))
      card(7, 'r/' + Object.keys(atlasState.live.journal.supplies).indexOf(k), translate(k), v);
    for (const [k, v] of Object.entries(atlasState.live?.journal?.total || {}))
      card(
        8,
        'a/' + k,
        stats[k] || k,
        typeof v === 'boolean' ? (v ? translate('Да') : translate('Нет')) : v,
      );
    if (tab === 6 && d.open) {
      hint.textContent = translate(
        'Стрелки меняют порядок. Подсветка показывает, какие связанные этапы стоят позже.',
      );
      atlasState.plan.forEach((row, n) => {
        el(grid, 'b', translate('Ярус ') + (n + 1), 'accent');
        row.forEach((j, ix) => {
          const box = el(grid, 'article', null, 'row');
          for (const delta of [-1, 1]) {
            let button = el(box, 'button', delta < 0 ? '↑' : '↓');
            button.disabled = ix + delta < 0 || ix + delta >= row.length;
            button.dataset.move = n + '-' + j;
            button.ariaLabel =
              (delta < 0 ? translate('Выше по списку') : translate('Ниже по списку')) +
              ' · ' +
              (ix + 1);
            button.onclick = () => {
              swapPlan(n, ix, delta);
              const buttons = [...grid.querySelectorAll('[data-move="' + n + '-' + j + '"]')];
              const same = buttons[delta === -1 ? 0 : 1];
              (same.disabled ? buttons.find((b) => !b.disabled) : same)?.focus();
            };
          }
          const late = (beforeStep[n + '_' + j] || []).filter(
            (v) => row.indexOf(v) > ix && !finished(n + '_' + v),
          );
          if (late.length) {
            box.style.borderColor = '#b28d4f';
            el(
              box,
              'small',
              translate('Сначала № ') + late.map((v) => row.indexOf(v) + 1).join(', '),
              'red',
            );
          }
          el(
            box,
            'div',
            ix +
              1 +
              ' · ' +
              (atlasState.veil &&
              !finished(n + '_' + j) &&
              (n !== atlasState.tier || ix !== atlasState.step)
                ? '•••'
                : originalRoutes[n][j][2]) +
              (finished(n + '_' + j) ? '  ✓' : ''),
          );
        });
      });
    }
    for (const t of p.traits.filter((t) => !t.book)) {
      const left = () =>
        t.state === 'active' && t.goal && t.value != null
          ? translate(' · осталось ') + Math.max(0, t.goal - t.value)
          : '';
      const conflict =
        t.state === 'conflict'
          ? Object.values(byId).find(
              (o) =>
                ['steel_nerves', 'marked_by_darkness'].includes(o.id) &&
                ['owned', 'queued'].includes(o.state),
            )
          : null;
      const badge = () =>
        (standalone ? translate('Вручную') : label(t)) +
        left() +
        (conflict ? ' · ' + conflict.name : '') +
        (t.negative ? translate(' · отрицательная') : '');
      const tile = card(
        0,
        't/' + t.id,
        t.name,
        ratio(t),
        [rules[t.id], t.description].filter(Boolean).join('\n'),
        t,
        badge(),
        t.negative,
      );
      if (tile) {
        const selected = atlasState.goals.includes(t.id),
          next = selected
            ? atlasState.goals.filter((x) => x !== t.id)
            : [...atlasState.goals, t.id];
        const button = el(
          tile,
          'button',
          selected
            ? translate('✓ Цель ') + (atlasState.goals.indexOf(t.id) + 1) + ' / 3'
            : translate('В план'),
          'pick' + (selected ? ' chosen' : ''),
        );
        button.onclick = () => {
          if (!validGoals(next))
            return alert(
              next.length > 3
                ? translate('Можно выбрать до трёх черт.')
                : translate('Стальные нервы и Отмеченный Тьмой несовместимы.'),
            );
          atlasState.goals = next;
          save('goals', atlasState.goals);
          paint(true);
          grid
            .querySelector('[data-pin="t/' + t.id + '"]')
            .closest('article')
            .querySelector('.pick')
            .focus({ preventScroll: true });
        };
        if (standalone) {
          const l = el(tile, 'label', translate('Счётчик  '), 'accent'),
            input = el(l, 'input');
          input.type = 'number';
          input.min = 0;
          input.max = t.goal;
          input.value = t.value;
          input.onchange = () => {
            t.value = Math.min(t.goal, Math.max(0, Math.trunc(+input.value || 0)));
            input.value = t.value;
            save('count-' + t.id, t.value);
            tile.querySelector('.count').textContent = ratio(t);
            const meter = tile.querySelector('.meter div');
            if (meter) meter.style.width = (100 * t.value) / t.goal + '%';
            const pinned = bar.querySelector('[data-target="t/' + t.id + '"]');
            tile.querySelector('span.accent,span.red').textContent = badge();
            if (pinned) pinned.textContent = t.name + '  ' + ratio(t) + ' · ' + badge();
          };
        }
      }
    }
    for (const b of p.books) {
      const outcomes = [byId[b.success], byId[b.failure]].filter(Boolean),
        got = outcomes.find((t) => t.state === 'owned');
      const c = card(
        1,
        'b/' + b.id,
        books[b.id] || b.id,
        standalone
          ? translate('План')
          : got?.name ||
              (b.read == null ? '—' : b.read ? translate('Прочитана') : translate('Не прочитана')),
        '',
        null,
        [
          b.held ? translate('В инвентаре') : '',
          b.read ? (got ? translate('Прочитана') : translate('Сейчас без черты')) : '',
        ]
          .filter(Boolean)
          .join(' · '),
      );
      if (c)
        for (const t of outcomes) {
          el(
            c,
            'div',
            (t.state === 'owned' ? '✓ ' : '') + t.name + ' · ' + label(t),
            t.negative ? 'red' : 'accent',
          );
          el(c, 'div', t.description, 'detail');
          const chosen = atlasState.bookWishes.includes(t.id);
          el(
            c,
            'button',
            chosen ? translate('✓ Желаемый исход') : translate('Выбрать исход'),
            'pick' + (chosen ? ' chosen' : ''),
          ).onclick = () => {
            atlasState.bookWishes = atlasState.bookWishes.filter(
              (x) => x !== b.success && x !== b.failure,
            );
            if (!chosen) atlasState.bookWishes.push(t.id);
            save('wishes', atlasState.bookWishes);
            paint(true);
          };
        }
    }
    for (const t of p.skills) {
      const goal = atlasState.targets[t.id],
        detail = goal
          ? t.level >= goal
            ? translate('✓ Цель достигнута')
            : translate('Цель · ур. ') + goal
          : '';
      const tile = card(
        2,
        's/' + t.id,
        t.name,
        (t.perk ? translate('Перк') : translate('Ур. ') + t.level) +
          (t.goal > 0 ? ' · ' + ratio(t) : '') +
          (goal ? ' → ' + goal : ''),
        detail,
        t,
      );
      if (tile && !t.perk) {
        const field = el(tile, 'label', translate('Цель  '), 'accent'),
          sel = el(field, 'select');
        sel.setAttribute('aria-label', t.name);
        el(sel, 'option', translate('Без цели')).value = '';
        for (let l = 1; l <= 10; l++) el(sel, 'option', translate('Ур. ') + l).value = l;
        sel.value = goal || '';
        sel.onchange = () => {
          if (sel.value) atlasState.targets[t.id] = +sel.value;
          else delete atlasState.targets[t.id];
          save('targets', atlasState.targets);
          paint(true);
        };
      }
    }
    for (const t of p.specs)
      card(
        3,
        'c/' + t.id,
        t.name,
        t.value,
        standalone
          ? translate('Старт')
          : translate('База ') + t.base + translate('   ·   Максимум ') + t.max,
      );
    for (const [id, v] of Object.entries(p.stats || {}))
      card(
        4,
        'l/' + id,
        stats[id] || id,
        typeof v === 'boolean' ? (v ? translate('Да') : translate('Нет')) : v,
      );
    if (!standalone && d.open && tab === 5)
      for (const event of atlasState.live.events ?? [])
        el(grid, 'article', '✓  ' + (heroMilestones[event] || event));
    if (d.open && !grid.childElementCount) el(grid, 'article', translate('Пока нет записей'));
    if (focus)
      Array.from(grid.querySelectorAll('button'))
        .find((x) => x.dataset.pin === focus)
        ?.focus({
          preventScroll: true,
        });
    grid.scrollTop = old;
    if (bar.offsetHeight !== paint.h) {
      paint.h = bar.offsetHeight;
      resize();
    }
  }
  function openPage(n) {
    tab = n;
    if (!d.open) d.showModal();
    Array.from($('tabsLive').children).forEach((b, i) => b.classList.toggle('on', i === n));
    $('tabsLive').children[n].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    grid.scrollTop = 0;
    paint(true);
  }
  tabNames.forEach((name, i) => {
    let b = el($('tabsLive'), 'button', name);
    b.onclick = () => openPage(i);
    b.hidden = standalone && [4, 5, 7, 8].includes(i);
  });
  $('showTracker').onclick = () => openPage(tab);
  $('closeTracker').onclick = () => d.close();
  atlasState.renderProgress = (force = false) => {
    try {
      paint(force);
    } catch (e) {
      console.warn(e);
      $('explain').textContent = translate('Ошибка данных трекера');
    }
  };
}
export { initTracker };
