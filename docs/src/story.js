// Version 0.4. These predicates describe independent dialogue checks, not quest completion.
export const textChecks = {
  '0_1': [['Прочесть записку Звонаря', ['n1017'], 2]],
  '1_3': [
    [
      'Найти страницу дневника адепта Четырёх Башен',
      ['n110', 'n111', 'n112', 'n113', 'n114', 'n116', 'n117', 'n118', 'n119'],
      1,
      true,
    ],
  ],
  '1_6': [['Собрать «Завет Аваллора»', ['p3-12', 'p3-13', 'p3-14', 'p3-15', 'p3-16', 'p3-17'], 1]],
  '2_1': [['Найти записи Главного Архитектора', ['n3007'], 1]],
  '2_6': [
    ['Найти записи Главного Архитектора', ['n3007'], 1],
    ['Прочесть серию «Великий Инженер»', ['b305', 'b306', 'b307'], 2],
  ],
  '3_8': [
    ['Прочесть одну из двух книг об архиве', ['b401', 'b408'], 2, true],
    ['Прочесть «Три голоса»', ['b419'], 2],
  ],
};
export function checkTexts(step, found) {
  return (textChecks[step] || []).map(([title, ids, threshold, any]) => {
    const count = found ? ids.filter((id) => found[id] >= threshold).length : null;
    const target = any ? 1 : ids.length;
    return {
      title,
      ids,
      threshold,
      target,
      count,
      complete: count === null ? null : count >= target,
    };
  });
}
export const signals = {
  Page: '0_0',
  BellNote: '0_1',
  SavedComrade: '0_2',
  AstralColliderActivated: '0_9',
  SoolObeliskActivated: '0_11',
  GreatBellActivated: '0_12',
  Paladin: '1_4',
  WarriorAltarOath: '1_5',
  AvallorTombRepaired: '1_6',
  YargeeBurried: '1_7',
  ForgeHeartActivated: '2_3',
  StellarAnvilRepaired: '2_5',
  TeralixorLegacyReceived: '2_6',
  HolyBeaconActivated: '3_7',
  ThreeHeadedBooksSealed: '3_14',
};
export function automaticSteps(events) {
  return Object.fromEntries(
    (events ?? []).filter((e) => Object.hasOwn(signals, e)).map((e) => [signals[e], true]),
  );
}
// False is meaningful. Never interpret an unavailable section as a failed condition.
export function questFacts(step, live) {
  const q = live?.quest ?? {},
    rows = [];
  const flag = (label, value) => rows.push([label, typeof value === 'boolean' ? value : null]);
  const event = (name) => live?.events?.includes(name);
  if (step === '1_3') {
    flag('Найдена страница дневника адепта', q.diary11);
    flag('Разговор с Айгредом завершён', q.aygredSpoken);
    flag('Проклятие Айгреда действует', q.aygredCurse);
  }
  if (step === '1_6') {
    flag('Пьедестал Аваллора активирован', event('AvallorPedestalActivated'));
    flag('Гробница восстановлена', event('AvallorTombRepaired'));
    flag('Награда Аваллора получена', q.avallorReward);
  }
  if (step === '1_7') {
    flag('Йарги погребён', event('YargeeBurried'));
    flag('Проклятие Йарги действует', q.yargeeCurse);
  }
  if (['2_6', '2_7'].includes(step)) {
    flag('Сердце Кузни запущено', event('ForgeHeartActivated'));
    flag('Наследие получено', event('TeralixorLegacyReceived'));
  }
  if (step === '3_8') {
    flag('Граллион в инвентаре', q.items?.includes('artifact_grallion_book'));
    flag('Граллион возвращён', q.grallionReturned);
    flag('Проклятие Айгреда действует', q.aygredCurse);
  }
  if (step === '3_14') {
    flag('Статуя активна', q.active);
    flag('Возвращены все пять книг', Number.isInteger(q.returned) ? q.returned === 5 : null);
    flag('Книги запечатаны', q.sealed ?? event('ThreeHeadedBooksSealed'));
    flag('Награда использована', q.rewardUsed);
    if (q.sealed === true && q.rewardUsed === false) {
      flag('Можно очистить проклятие Айгреда', q.aygredCurse);
      flag('Граллион возвращён', q.grallionReturned);
      flag('Можно очистить проклятие Йарги', q.yargeeCurse);
      flag(
        'Можно снять отрицательную черту',
        live?.progress?.traits?.some((t) => t.negative && t.state === 'owned'),
      );
    }
  }
  return rows;
}

// Memory groups track the choice even after an effect expires or is removed.
export const branches = {
  '1_3': [
    [
      'peace',
      'Мирный исход',
      'Найди дневник на I ярусе. Спроси о брате, покажи записи Берреда и выслушай Айгреда. Он отдаст Граллион без проклятия.',
    ],
    [
      'curse',
      'Проклятие Айгреда',
      'Если забрать книгу вопреки запрету, герой получит проклятие. На IV ярусе верни Граллион до выбора награды.',
    ],
  ],
  '1_6': [
    [
      'standard',
      'Благословение',
      'Без печати и полного «Завета» доступен обычный ответ у саркофага.',
    ],
    [
      'double',
      'Усиленное благословение',
      'Собери все шесть частей «Завета» до встречи. Реплика о скрижалях доступна без действующей печати.',
    ],
    [
      'ring',
      'Кольцо Аваллора',
      'Сначала восстанови статую. Пока действует благословение, поправь крышку саркофага и расскажи о статуе. Эта реплика имеет приоритет над «Заветом».',
    ],
  ],
};
export const branchKey = (id) => (id === '1_3' ? 'aygredOutcome' : 'avallorOutcome');
export function validOutcomes(value) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([id, key]) => Object.hasOwn(branches, id) && branches[id].some((row) => row[0] === key),
    )
  );
}
