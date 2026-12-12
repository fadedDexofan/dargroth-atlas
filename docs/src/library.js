import { translate } from './language.js';
import { $, standalone, atlasState } from './ui.js';
import { poi, notePoints, honors, creatures, archiveRows, groups } from './catalog.js';
import { save, read } from './storage.js';
import { jumpTo } from './markers.js';

function initLibrary() {
  const box = $('library'),
    search = $('term'),
    type = $('kind'),
    filter = $('which'),
    list = $('libRows');
  const flat = poi.flatMap((a, n) => a.map((row) => [n, ...row]));
  const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');
  let initialHint = '',
    journal = false,
    last = '',
    manualFound = {};
  const labels = [translate('Не найдено'), translate('Найдено'), translate('Просмотрено')];
  function make(parent, tag, str, cl) {
    let node = document.createElement(tag);
    node.textContent = str;
    if (cl) node.className = cl;
    parent.append(node);
    return node;
  }
  function records(view, q, f) {
    const achievement = view === 'ach',
      items = achievement ? honors : creatures;
    const state = standalone ? manualFound : atlasState.live?.journal?.[view];
    let complete = 0,
      shown = 0;
    for (const [id, name, ...extra] of items) {
      const entry = state?.[standalone ? view + id : id],
        done = standalone ? !!entry : !!entry?.[achievement ? 2 : 1];
      if (done) complete++;
      if (atlasState.veil && achievement && extra[1] && !done) continue;
      const description = achievement
        ? extra[0]
        : [
            translate('Базовое здоровье ') + extra[0],
            translate('Ночное зрение ') + extra[1],
            extra[2]
              ? translate('Иммунитет к негативным эффектам')
              : extra[3] && extra[4]
                ? translate('Иммунитет к яду и кровотечению')
                : extra[3]
                  ? translate('Иммунитет к яду')
                  : extra[4]
                    ? translate('Иммунитет к кровотечению')
                    : '',
          ]
            .filter(Boolean)
            .join(' · ');
      if (
        (f !== '' && (+f !== +done || !state)) ||
        !norm(name + ' ' + description + ' ' + id).includes(q)
      )
        continue;
      const row = make(list, 'article', ''),
        cell = make(row, 'div', '');
      make(cell, 'b', name + (achievement && extra[1] ? translate('  ·  Скрытое') : ''));
      make(cell, 'small', description);
      let status = done ? translate('✓ Готово') : translate('Отметить');
      if (!standalone) {
        if (!entry) status = state && !achievement ? translate('Нет записи') : '—';
        else if (achievement)
          status = done
            ? translate('✓ Открыто')
            : entry[1] > 1
              ? entry[0] + ' / ' + entry[1]
              : translate('В процессе');
        else status = (done ? translate('✓ Изучено · ') : '') + translate('Убито ') + entry[0];
      }
      const btn = make(row, standalone ? 'button' : 'span', status, done ? 'yes' : '');
      if (standalone)
        btn.onclick = () => {
          manualFound[view + id] = !done;
          save('archive', manualFound);
          show(false);
        };
      shown++;
    }
    $('libInfo').textContent =
      (state
        ? translate('Выполнено ') + complete + translate(' из ') + items.length
        : translate('Нет данных игры')) +
      translate('  ·  В списке ') +
      shown;
    $('libHint').textContent = achievement
      ? translate('Показаны и скрытые достижения. В игре прогресс достижений общий для профиля.')
      : translate(
          'Характеристики шаблона. Здоровье в забеге может меняться. Ночное зрение указано в единицах игры.',
        );
    if (!shown) make(list, 'article', translate('Совпадений нет.'));
  }
  function show(reset = true) {
    const query = norm(search.value.trim()),
      k = type.value,
      f = filter.value,
      scroll = reset ? 0 : list.scrollTop;
    list.replaceChildren();
    const state = standalone ? manualFound : atlasState.live?.journal?.found;
    const summary = $('libInfo');
    if (journal && ['ach', 'beasts'].includes(k)) {
      records(k, query, f);
      list.scrollTop = scroll;
      return;
    }
    if (journal) {
      const subset = archiveRows.filter(([key]) => !k || key[0] === k);
      const known = subset.filter(([key]) => state?.[key]).length,
        seen = subset.filter(([key]) => state?.[key] === 2).length;
      for (const [key, name, series, level] of subset) {
        const status = state?.[key] || 0;
        if (
          (f !== '' && (!state || status !== +f)) ||
          !norm([name, series, key].join(' ')).includes(query)
        )
          continue;
        const row = make(list, 'article', ''),
          cell = make(row, 'div', '');
        make(cell, 'b', name);
        make(
          cell,
          'small',
          [
            {
              b: translate('Книга'),
              n: translate('Записка'),
              p: translate('Стихи'),
            }[key[0]],
            series,
            level ? translate('Уровень ') + level : '',
            '#' + key.slice(1),
          ]
            .filter(Boolean)
            .join('  ·  '),
        );
        const point = notePoints.get(key);
        if (point && !atlasState.veil) {
          make(cell, 'button', translate('На карте'), 'locateNote').onclick = () => {
            box.close();
            jumpTo(...point);
          };
        }
        const btn = make(
          row,
          standalone ? 'button' : 'span',
          state ? labels[status] : '—',
          status ? 'yes' : '',
        );
        if (standalone)
          btn.onclick = () => {
            manualFound[key] = (status + 1) % 3;
            save('archive', manualFound);
            show(false);
          };
      }
      summary.textContent =
        (state
          ? translate('Найдено ') +
            known +
            translate(' из ') +
            subset.length +
            translate('  ·  Просмотрено ') +
            seen
          : translate('Нет данных игры')) +
        translate('  ·  В списке ') +
        list.childElementCount;
    } else {
      for (const [n, j, u, v, h, title, chance, active, kind, object, id] of flat) {
        if (atlasState.veil && [4, 10, 11, 13, 15].includes(j)) continue;
        if (
          (k !== '' && j !== +k) ||
          (f !== '' && n !== +f) ||
          !norm([title, kind, object, id, groups[j][0]].join(' ')).includes(query)
        )
          continue;
        const row = make(list, 'article', ''),
          cell = make(row, 'div', '');
        make(cell, 'b', title).style.color = groups[j][1];
        make(
          cell,
          'small',
          translate('Ярус ') +
            (n + 1) +
            '  ·  Y ' +
            h +
            translate(' м  ·  ') +
            groups[j][0] +
            '  ·  #' +
            id +
            (!active ? translate(' · выключено') : chance ? translate(' · возможное место') : ''),
        );
        make(row, 'button', translate('На карте')).onclick = () => {
          box.close();
          jumpTo(n, u, v, j, id);
        };
      }
      summary.textContent =
        translate('Показано ') +
        list.childElementCount +
        translate(' из ') +
        flat.length +
        translate(' отметок сцен');
    }
    if (!list.childElementCount)
      make(list, 'article', translate('Совпадений нет. Попробуй изменить фильтр.'));
    list.scrollTop = scroll;
  }
  function options(select, rows) {
    select.replaceChildren();
    for (const [v, name] of rows) select.add(new Option(name, v));
  }
  function openLib(view) {
    journal = view;
    search.value = '';
    manualFound = read('archive', {});
    last = '';
    $('libTitle').textContent = view ? translate('Коллекции') : translate('Поиск по ярусам');
    $('libHint').textContent = view
      ? (standalone
          ? translate('Нажимай на статус, чтобы изменить отметку. ')
          : translate('Статусы берутся из инвентаря героя. ')) +
        translate(
          'Каталог версии 0.4 включает случайные записи. В одном забеге могут встретиться не все.',
        )
      : translate(
          'Ищи по названию, ID или имени объекта Unity. Положение и доступность могут меняться в забеге.',
        );
    options(
      type,
      view
        ? [
            ['', translate('Все тексты')],
            ['ach', translate('Достижения')],
            ['beasts', translate('Бестиарий')],
            ['b', translate('Книги')],
            ['n', translate('Записки')],
            ['p', translate('Стихи')],
          ]
        : [
            ['', translate('Все типы')],
            ...groups
              .map(([n], j) => [j, n])
              .filter(([j]) => !atlasState.veil || ![4, 10, 11, 13, 15].includes(j)),
          ],
    );
    options(
      filter,
      view
        ? [['', translate('Все статусы')], ...labels.map((l, j) => [j, l])]
        : [
            ['', translate('Все ярусы')],
            ...[0, 1, 2, 3].map((n) => [n, translate('Ярус ') + (n + 1)]),
          ],
    );
    if (!view) filter.value = atlasState.tier;
    initialHint = $('libHint').textContent;
    controls.style.display = view ? 'flex' : 'none';
    type.onchange();
    box.showModal();
    search.focus();
  }
  setInterval(() => {
    if (!standalone && box.open && journal) {
      const key = JSON.stringify([atlasState.profile, atlasState.live?.journal]);
      if (key !== last) {
        last = key;
        show(false);
      }
    }
  }, 650);
  $('directory').onclick = () => openLib(false);
  $('journalBtn').onclick = () => openLib(true);
  $('libClose').onclick = () => box.close();
  const controls = $('libSections');
  for (const [key, label] of [
    ['', translate('Тексты')],
    ['ach', translate('Достижения')],
    ['beasts', translate('Бестиарий')],
  ]) {
    make(controls, 'button', label).onclick = () => {
      type.value = key;
      type.onchange();
    };
  }
  type.onchange = () => {
    if (journal) {
      const rec = ['ach', 'beasts'].includes(type.value);
      options(
        filter,
        rec
          ? [
              ['', translate('Все статусы')],
              ['1', translate('Готово')],
              ['0', translate('Осталось')],
            ]
          : [['', translate('Все статусы')], ...labels.map((l, j) => [j, l])],
      );
      $('libHint').textContent = initialHint;
      Array.from(controls.children).forEach((b, j) =>
        b.classList.toggle('on', j === (rec ? (type.value === 'ach' ? 1 : 2) : 0)),
      );
    }
    show();
  };
  search.oninput = filter.onchange = () => show();
}
export { initLibrary };
