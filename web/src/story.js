// Version 0.4. These predicates describe independent dialogue checks, not quest completion.
/** @type {Record<string, [title: string, ids: string[], threshold: number, anyMatch?: boolean][]>} */
export const textChecks = {
  '0_1': [['Read the bell ringer’s note', ['n1017'], 2]],
  '1_3': [
    [
      'Find a page from the Four Towers adept’s diary',
      ['n110', 'n111', 'n112', 'n113', 'n114', 'n116', 'n117', 'n118', 'n119'],
      1,
      true,
    ],
  ],
  '1_6': [
    [
      'Collect all six parts of Avallor’s testament',
      ['p3-12', 'p3-13', 'p3-14', 'p3-15', 'p3-16', 'p3-17'],
      1,
    ],
  ],
  '2_1': [['Find the Chief Architect’s records', ['n3007'], 1]],
  '2_6': [
    ['Find the Chief Architect’s records', ['n3007'], 1],
    ['Read the Great Engineer series', ['b305', 'b306', 'b307'], 2],
  ],
  '3_8': [
    ['Read either book about the archive', ['b401', 'b408'], 2, true],
    ['Read Three Voices', ['b419'], 2],
  ],
};

/**
 * @param {string} step
 * @param {Readonly<Record<string, number | boolean>> | null} [found]
 */
export function checkTexts(step, found) {
  return (textChecks[step] || []).map(([title, ids, threshold, any]) => {
    const count = found ? ids.filter((id) => Number(found[id]) >= threshold).length : null;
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

/** @type {Record<string, string>} */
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

/** @param {string[] | null} [events] */
export function automaticSteps(events) {
  return Object.fromEntries(
    (events ?? []).filter((e) => Object.hasOwn(signals, e)).map((e) => [signals[e], true]),
  );
}

// False is meaningful. Never interpret an unavailable section as a failed condition.
/**
 * @typedef {{
 *   aygredOutcome?: 'peace'|'curse', avallorOutcome?: 'standard'|'double'|'ring',
 *   diary11?: boolean, aygredSpoken?: boolean, aygredCurse?: boolean,
 *   avallorReward?: boolean, yargeeCurse?: boolean, grallionReturned?: boolean|null,
 *   items?: string[], active?: boolean|null, returned?: number, sealed?: boolean|null, rewardUsed?: boolean|null
 * }} Quest
 * @typedef {{ traits?: { negative: boolean, state: string }[] }} Progress
 */
/**
 * @param {string} step
 * @param {{ quest?: Quest|null, events?: string[]|null, progress?: Progress|null } | null} [live]
 */
export function questFacts(step, live) {
  const q = live?.quest ?? {},
    /** @type {[label: string, value: boolean | null][]} */
    rows = [];
  /**
   * @param {string} label
   * @param {boolean | null | undefined} value
   */
  const flag = (label, value) => rows.push([label, typeof value === 'boolean' ? value : null]);
  /** @param {string} name */
  const event = (name) => live?.events?.includes(name);
  if (step === '1_3') {
    flag('Adept’s diary page found', q.diary11);
    flag('Conversation with Aygred completed', q.aygredSpoken);
    flag('Aygred’s curse active', q.aygredCurse);
  }

  if (step === '1_6') {
    flag('Avallor’s pedestal activated', event('AvallorPedestalActivated'));
    flag('Tomb restored', event('AvallorTombRepaired'));
    flag('Avallor’s reward claimed', q.avallorReward);
  }

  if (step === '1_7') {
    flag('Yargee buried', event('YargeeBurried'));
    flag('Yargee’s curse active', q.yargeeCurse);
  }

  if (['2_6', '2_7'].includes(step)) {
    flag('Forge Heart activated', event('ForgeHeartActivated'));
    flag('Legacy claimed', event('TeralixorLegacyReceived'));
  }

  if (step === '3_8') {
    flag('Grallion in inventory', q.items?.includes('artifact_grallion_book'));
    flag('Grallion returned', q.grallionReturned);
    flag('Aygred’s curse active', q.aygredCurse);
  }

  if (step === '3_14') {
    flag('Statue awake', q.active);
    flag('All five books returned', Number.isInteger(q.returned) ? q.returned === 5 : null);
    flag('Books sealed', q.sealed ?? event('ThreeHeadedBooksSealed'));
    flag('Reward used', q.rewardUsed);
    if (q.sealed === true && q.rewardUsed === false) {
      flag('Aygred’s curse can be lifted', q.aygredCurse);
      flag('Grallion returned', q.grallionReturned);
      flag('Yargee’s curse can be lifted', q.yargeeCurse);
      flag(
        'A negative trait can be removed',
        live?.progress?.traits?.some((t) => t.negative && t.state === 'owned'),
      );
    }
  }

  return rows;
}

// Memory groups track the choice even after an effect expires or is removed.
/** @type {Record<string, [option: string, label: string, details: string][]>} */
export const branches = {
  '1_3': [
    [
      'peace',
      'Peaceful resolution',
      'Find the diary on tier I. Ask about his brother, show Berred’s notes and hear Aygred out. He will give you the Grallion without a curse.',
    ],
    [
      'curse',
      'Aygred’s curse',
      'Taking the book against his wishes curses your hero. Return the Grallion on tier IV before choosing a reward.',
    ],
  ],
  '1_6': [
    [
      'standard',
      'Blessing',
      'Without the seal or a complete Testament, use the ordinary reply at the sarcophagus.',
    ],
    [
      'double',
      'Enhanced blessing',
      'Collect all six parts of the Testament before the meeting. The tablets reply requires the seal to be inactive.',
    ],
    [
      'ring',
      'Avallor’s ring',
      'Restore the statue first. While the blessing is active, fix the lid and mention the statue. This reply takes priority over the Testament.',
    ],
  ],
};

/** @param {string} id */
export const branchKey = (id) => (id === '1_3' ? 'aygredOutcome' : 'avallorOutcome');

/** @param {unknown} value */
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

/** @type {Readonly<Record<string, number>>} */
export const bookSteps = {
  artifact_grimoire_song: 9,
  artifact_grimoire_voices: 10,
  artifact_grimoire_doors: 11,
  artifact_grimoire_dream: 12,
  artifact_grimoire_roots: 13,
};
