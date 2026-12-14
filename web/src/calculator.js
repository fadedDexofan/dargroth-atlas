import { emphasize } from './terms.js';
import { translate } from './language.js';
import { atlasState, standalone, className } from './ui.js';
import { equipment, presets, guideData } from './catalog.js';
import { compute, skillCost } from './mechanics.js';
import { save } from './storage.js';
import { snapshot, shelf } from './profiles.js';
import { emptyConfig } from './config.js';
import { element, click, field, fmt, range, armorLabel, options } from './controls.js';
import { saveNamed } from './builds.js';

const metrics = /** @type {const} */ ([
  ['lamp', translate('Lamp range, m')],
  ['time80', translate('Time to 80% darkness, s')],
  ['potion', translate('Potion healing, %')],
  ['hp', translate('Health')],
  ['stamina', translate('Stamina')],
  ['limit', translate('Carry limit')],
  ['capacity', translate('Spare capacity')],
  ['burden', translate('Overload')],
  ['sight', translate('Sight, m')],
  ['darkness', translate('Darkness limit')],
  ['tiredness', translate('Fatigue limit')],
  ['chance', translate('Reading success, %')],
  ['evade', translate('Avoid invasion, %')],
  ['rest', translate('Rest buff duration, %')],
  ['darknessRate', translate('Darkness gain, ×')],
]);

/** @param {import('./profiles.js').Plan} plan */
function values(plan) {
  const cfg = plan.config;

  return compute(
    presets[plan.class].specs,
    [...plan.goals, ...plan.wishes],
    cfg,
    equipment.armor.find((t) => t.id === cfg.armor),
  );
}

/**
 * @param {HTMLElement} node
 * @param {string} label
 * @param {string} value
 */
function stat(node, label, value, delta = '') {
  const c = element(node, 'div', '', 'stat');
  element(c, 'small', label);
  element(c, 'b', value);
  if (delta) element(c, 'span', delta);
}

/**
 * @param {HTMLElement} root
 * @param {import('./lab.js').LabActions} actions
 */
export function buildPage(root, { refresh, openPage }) {
  const current = snapshot();
  if (!current) {
    element(root, 'p', translate('Load a hero first.'));

    return;
  }

  const plan = current,
    cfg = plan.config,
    list = shelf();
  const top = element(root, 'div', '', 'labRow');
  element(top, 'h3', className(plan.class));
  click(top, translate('Item list'), () => openPage(4));
  const second = field(top, translate('Compare with '), 'select');
  options(
    second,
    [
      ['', translate('Starting build')],
      ...list.map((e, i) => /** @type {const} */ ([i, e.name + ' · ' + className(e.plan.class)])),
    ],
    '',
  );
  click(top, translate('Save build'), () => saveNamed(plan, refresh), 'primary');
  const grid = element(root, 'div', '', 'buildGrid'),
    aside = element(grid, 'div', '', 'settings'),
    result = element(grid, 'div');
  const armor = field(aside, translate('Armor piece'), 'select');
  armor.id = 'armorPick';
  options(
    armor,
    [
      ['', translate('No armor')],
      ...equipment.armor
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((t) => /** @type {const} */ ([t.id, armorLabel(t)])),
    ],
    cfg.armor,
  );

  /**
   * @param {'floor'|'base'|'location'} key
   * @param {string} title
   * @param {number[]} vals
   */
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

  /**
   * @template {string} K
   * @param {HTMLElement} parent
   * @param {Record<K, number>} obj
   * @param {K} key
   * @param {string} title
   * @param {number} min
   * @param {number} max
   */
  function number(parent, obj, key, title, min, max) {
    const el = field(parent, title);
    el.type = 'number';
    el.min = String(min);
    el.max = String(max);
    el.step = 'any';
    el.value = String(obj[key] || 0);
    el.oninput = () => {
      if (el.value !== '' && el.validity.valid) {
        obj[key] = +el.value;
        update();
      }
    };

    el.onchange = () => (el.value = String(obj[key] || 0));
  }

  select('floor', translate('Tier found'), [1, 2, 3, 4]);
  select('base', translate('Base health'), [100, 200, 400, 800]);
  number(aside, cfg, 'cargo', translate('Other weight'), 0, 999);
  number(aside, cfg, 'reading', translate('Reading bonus, %'), 0, 100);
  element(aside, 'h4', translate('Run conditions'));
  select('location', translate('Tier for darkness calculation'), [1, 2, 3, 4]);
  const mode = field(aside, translate('Difficulty'), 'select');
  options(
    mode,
    [
      [0, translate('Lore')],
      [1, translate('Normal')],
      [2, translate('Nightmare')],
    ],
    cfg.mode,
  );
  mode.onchange = () => {
    cfg.mode = +mode.value;
    update();
  };

  number(aside, cfg, 'resist', translate('Dark resistance, %'), 0, 100);
  for (const [key, title] of /** @type {const} */ ([
    ['beacon', translate('Beacon lit · IV')],
    ['transition', translate('Lamp in passage')],
    ['damaged', translate('Damaged lamp')],
    ['cursed', translate('Cursed location')],
    ['invisible', translate('Invisible')],
  ])) {
    const el = field(aside, title);
    el.type = 'checkbox';
    el.checked = cfg[key];
    el.onchange = () => {
      cfg[key] = el.checked;
      update();
    };
  }

  element(aside, 'h4', translate('Bonuses and penalties'));
  for (const spec of presets[plan.class].specs)
    number(aside, cfg.delta, spec.id, spec.name + ' (' + spec.value + ')', -50, 50);
  click(aside, translate('Reset calculation'), () => {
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
    for (const [k, label] of metrics) {
      const diff = v[k] - base[k];
      stat(cards, label, fmt(v[k]), Math.abs(diff) < 0.005 ? '' : (diff > 0 ? '+' : '') + fmt(diff));
    }

    element(
      result,
      'p',
      translate(
        'The estimate assumes Darkness rises steadily from zero. Healing is per potion. The chance of reading the next book includes all selected effects.',
      ),
      'faint',
    );
    const pair = element(result, 'div', '', 'subCard');
    element(pair, 'b', translate('Armor · defense / initial durability'));
    for (const [name, line] of /** @type {const} */ ([
      [className(plan.class), v],
      [second.selectedOptions[0].textContent, base],
    ]))
      element(
        pair,
        'div',
        name + ' · ' + range(line.armor.defense) + ' / ' + range(line.armor.durability),
      );
    element(
      pair,
      'small',
      translate(
        'These ranges show what you can roll before wear or upgrades. They include the weight of your armor.',
      ),
    );
    const applied = guideData.traits.filter((t) => [...plan.goals, ...plan.wishes].includes(t.id));
    element(result, 'h4', translate('Planned effects'));
    if (!applied.length)
      element(result, 'p', translate('Open Character to choose traits and grimoire outcomes.'));
    for (const t of applied) {
      const box = element(result, 'div', '', 'subCard');
      element(box, 'b', t.name);
      emphasize(element(box, 'div', t.description));
    }

    const skills = standalone ? presets[plan.class].skills : atlasState.live?.progress?.skills || [];
    const rows = skills.filter((t) => !t.perk && plan.targets[t.id]);
    element(result, 'h4', translate('Skill progress left'));
    if (!rows.length) element(result, 'small', translate('Set goals in Skills.'));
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
        'Estimates use your starting class and planned traits. Base health defaults to 100. Enter temporary effects yourself. Some traits only affect stats outside this list.',
      ),
      'faint',
    );
  }

  update(false);
}
