import { entry } from './entry.js';
import type { LabActions } from './lab.js';
import type { Plan } from './profiles.js';
import { emphasize } from './terms.js';
import { translate } from './language.js';
import { atlasState, standalone, className } from './ui.js';
import { equipment, classPreset, guideData } from './catalog.js';
import { compute, skillCost } from './mechanics.js';
import { save } from './storage.js';
import { namedRows } from './runs.js';
import { snapshot, shelf } from './profiles.js';
import { emptyConfig } from './config.js';
import { element, click, saveFeedback, field, fmt, range, armorLabel, options } from './controls.js';
import { saveNamed } from './builds.js';

const sections = [
  [
    translate('Character'),
    [
      ['hp', translate('Health')],
      ['stamina', translate('Stamina')],
      ['tiredness', translate('Fatigue limit')],
      ['potion', translate('Potion healing, %')],
      ['chance', translate('Reading success, %')],
    ],
  ],
  [
    translate('Equipment'),
    [
      ['limit', translate('Carry limit')],
      ['capacity', translate('Spare capacity')],
      ['burden', translate('Overload')],
      ['sight', translate('Sight, m')],
      ['lamp', translate('Lamp range, m')],
    ],
  ],
  [
    translate('Run conditions'),
    [
      ['darkness', translate('Darkness limit')],
      ['darknessRate', translate('Darkness gain, ×')],
      ['time80', translate('Time to 80% darkness, s')],
      ['evade', translate('Avoid invasion, %')],
      ['rest', translate('Rest buff duration, %')],
    ],
  ],
] as const;

function values(plan: Plan) {
  const cfg = plan.config;

  return compute(
    classPreset(plan.class).specs,
    [...plan.goals, ...plan.wishes],
    cfg,
    equipment.armor.find((t) => t.id === cfg.armor),
  );
}

// Build the comparison once. Typing a number should only touch the
// affected values, leaving the rest of the guide and the scroll position intact.
function comparison(result: HTMLElement) {
  const table = element(result, 'table', '', 'armorComparison');
  table.tabIndex = -1;
  const header = element(element(table, 'thead'), 'tr');
  for (const title of [translate('Armor piece'), translate('Defense'), translate('Initial durability')])
    element(header, 'th', title).scope = 'col';
  const body = element(table, 'tbody');
  function row() {
    const tr = element(body, 'tr');
    const label = element(tr, 'th');
    label.scope = 'row';
    const name = element(label, 'b');
    const detail = element(label, 'small');
    const defense = element(tr, 'td');
    const durability = element(tr, 'td');
    return (caption: string, plan: Plan, stats: ReturnType<typeof values>) => {
      const item = equipment.armor.find((t) => t.id === plan.config.armor);
      name.textContent = caption;
      detail.textContent = item
        ? item.name +
          ' · ' +
          translate('Tier ') +
          plan.config.floor +
          ' · ' +
          translate('Weight') +
          ' ' +
          fmt(stats.armor.weight)
        : translate('No armor');
      defense.textContent = item ? range(stats.armor.defense) : '—';
      durability.textContent = item ? range(stats.armor.durability) : '—';
    };
  }
  const current = row(),
    reference = row();
  element(
    result,
    'p',
    translate('These ranges show what you can roll before wear or upgrades. They include the weight of your armor.'),
    'faint',
  );
  const grid = element(result, 'div', '', 'metricsGrid');
  grid.tabIndex = -1;
  grid.setAttribute('role', 'group');
  grid.ariaLabel = translate('Build stats');
  const metrics = sections.flatMap(([title, entries]) => {
    const section = element(grid, 'section');
    element(section, 'h4', title);
    return entries.map(([key, label]) => {
      const cell = element(section, 'div', '', 'stat');
      cell.dataset.metric = key;
      element(cell, 'small', label);
      const value = element(cell, 'b');
      const change = element(cell, 'span');
      return { key, value, change };
    });
  });
  return { table, grid, current, reference, metrics };
}

export function buildPage(root: HTMLElement, { refresh }: LabActions) {
  const current = snapshot();
  if (!current) {
    element(root, 'p', translate('Load a hero first.'));

    return;
  }

  const plan = current,
    cfg = plan.config,
    list = shelf();
  const report = saveFeedback(root);
  const top = element(root, 'div', '', 'labRow buildTools');
  element(top, 'h3', className(plan.class));
  const second = field(top, translate('Compare with '), 'select');
  options(
    second,
    [
      ['', translate('Starting build')],
      ...namedRows(list).map(({ row, label }, i) => [i, label + ' · ' + className(row.plan.class)] as const),
    ],
    '',
  );
  click(
    top,
    translate('Save build'),
    () =>
      saveNamed(plan, () => {
        refresh();
        root.querySelector<HTMLButtonElement>('.buildTools .primary')?.focus();
      }),
    'primary',
  );
  const grid = element(root, 'div', '', 'buildGrid'),
    aside = element(grid, 'div', '', 'settings'),
    result = element(grid, 'div', '', 'calcResult');
  const view = comparison(result);
  let base: ReturnType<typeof values>;
  let referenceArmor = '';
  let lastArmor = '';
  let lastFloor = 0;

  function commit<T extends object, K extends keyof T>(target: T, key: K, next: T[K]) {
    const previous = target[key];
    const hadValue = Object.hasOwn(target, key);
    target[key] = next;
    if (!report(save('config', cfg))) {
      if (hadValue) target[key] = previous;
      else Reflect.deleteProperty(target, key);
      return false;
    }
    update();
    return true;
  }

  const armor = field(aside, translate('Armor piece'), 'select');
  armor.id = 'armorPick';
  options(
    armor,
    [
      ['', translate('No armor')],
      ...equipment.armor
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((t) => [t.id, armorLabel(t)] as const),
    ],
    cfg.armor,
  );

  function select(key: 'floor' | 'base' | 'location', title: string, vals: number[]) {
    const s = field(key === 'floor' ? aside : extra, title, 'select');
    options(
      s,
      vals.map((x) => [x, x]),
      cfg[key],
    );
    s.onchange = () => {
      if (!commit(cfg, key, +s.value)) s.value = String(cfg[key]);
    };
    return s;
  }

  function number<K extends string>(
    parent: HTMLElement,
    obj: Record<K, number>,
    key: K,
    title: string,
    min: number,
    max: number,
  ) {
    const el = field(parent, title);
    el.type = 'number';
    el.min = String(min);
    el.max = String(max);
    el.step = 'any';
    el.value = String(obj[key] || 0);
    el.oninput = () => {
      if (el.value !== '' && el.validity.valid) {
        if (!commit(obj, key, +el.value)) el.value = String(obj[key] || 0);
      }
    };

    el.onchange = () => (el.value = String(obj[key] || 0));
  }

  const armorTier = select('floor', translate('Tier where you found the armor'), [1, 2, 3, 4]);
  number(aside, cfg, 'cargo', translate('Other weight'), 0, 999);
  const advanced = element(aside, 'details', '', 'advanced');
  advanced.open = matchMedia('(min-width: 761px)').matches;
  element(advanced, 'summary', translate('Character and run settings'));
  const extra = element(advanced, 'div', '', 'extraSettings');
  select('base', translate('Base health'), [100, 200, 400, 800]);
  number(extra, cfg, 'reading', translate('Reading bonus, %'), 0, 100);
  element(extra, 'h4', translate('Run conditions'));
  select('location', translate('Tier for darkness calculation'), [1, 2, 3, 4]);
  const mode = field(extra, translate('Difficulty'), 'select');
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
    if (!commit(cfg, 'mode', +mode.value)) mode.value = String(cfg.mode);
  };

  number(extra, cfg, 'resist', translate('Dark resistance, %'), 0, 100);
  for (const [key, title] of [
    ['beacon', translate('Beacon lit · IV')],
    ['transition', translate('Lamp in passage')],
    ['damaged', translate('Damaged lamp')],
    ['cursed', translate('Cursed location')],
    ['invisible', translate('Invisible')],
  ] as const) {
    const el = field(extra, title);
    el.type = 'checkbox';
    el.checked = cfg[key];
    el.onchange = () => {
      if (!commit(cfg, key, el.checked)) el.checked = cfg[key];
    };
  }

  element(extra, 'h4', translate('Bonuses and penalties'));
  for (const spec of classPreset(plan.class).specs)
    number(extra, cfg.delta, spec.id, spec.name + ' (' + spec.value + ')', -50, 50);
  click(
    extra,
    translate('Show results'),
    () => {
      const target = view.table.hidden ? view.grid : view.table;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    },
    'toResults',
  );
  click(extra, translate('Reset calculation'), () => {
    if (!report(save('config', emptyConfig()))) return;
    refresh();
    root.querySelector<HTMLSelectElement>('#armorPick')?.focus();
  });
  armor.onchange = () => {
    if (!commit(cfg, 'armor', armor.value)) armor.value = cfg.armor;
  };

  function compare() {
    const other =
      second.value === '' ? { ...plan, goals: [], wishes: [], config: emptyConfig() } : entry(list, +second.value).plan;
    base = values(other);
    referenceArmor = other.config.armor;
    view.reference(second.selectedOptions.item(0)?.textContent ?? '', other, base);
    update();
  }
  second.onchange = compare;

  function update() {
    const v = values(plan);
    armorTier.disabled = !cfg.armor;
    view.table.hidden = !cfg.armor && !referenceArmor;
    if (lastArmor !== cfg.armor || lastFloor !== cfg.floor) {
      view.current(className(plan.class), plan, v);
      lastArmor = cfg.armor;
      lastFloor = cfg.floor;
    }
    for (const { key, value, change } of view.metrics) {
      const score = v[key],
        diff = score - base[key];
      const displayed = Number.isFinite(score) ? fmt(score) : translate('Never');
      // Darkness may never reach the threshold for one or both builds.
      const delta = Number.isFinite(diff) && Math.abs(diff) >= 0.005 ? (diff > 0 ? '+' : '') + fmt(diff) : '';
      if (value.textContent !== displayed) value.textContent = displayed;
      if (change.textContent !== delta) change.textContent = delta;
    }
  }

  compare();
  element(
    result,
    'p',
    translate(
      'The estimate assumes Darkness rises steadily from zero. Healing is per potion. The chance of reading the next book includes all selected effects.',
    ),
    'faint',
  );
  const applied = guideData.traits.filter((t) => [...plan.goals, ...plan.wishes].includes(t.id));
  element(result, 'h4', translate('Planned effects'));
  if (!applied.length) element(result, 'p', translate('Open Character to choose traits and grimoire outcomes.'));
  for (const t of applied) {
    const box = element(result, 'div', '', 'subCard');
    element(box, 'b', t.name);
    emphasize(element(box, 'div', t.description));
  }

  const skills = standalone ? classPreset(plan.class).skills : atlasState.live?.progress?.skills || [];
  const rows = skills.flatMap((skill) => {
    const target = plan.targets[skill.id];
    return !skill.perk && target ? [{ skill, target }] : [];
  });
  element(result, 'h4', translate('Skill progress left'));
  if (!rows.length) element(result, 'small', translate('Set goals in Character → Skills.'));
  for (const { skill: s, target } of rows)
    element(
      result,
      'p',
      s.name + ' · ' + s.level + ' → ' + target + ' · ' + fmt(skillCost(s.level, target, s.value || 0)),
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
