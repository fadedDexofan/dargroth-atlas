import { english, translate } from './language.js';
// All URLs resolve relative to this module, including on /owner/project/ deployments.
async function load(name) {
  const url = new URL('../data/v0.4/' + name + '.json', import.meta.url);
  const r = await fetch(url);
  if (!r.ok) throw Error(name + ' · HTTP ' + r.status);
  return r.json();
}
const [places, heroes, collections, equipment, interiors, ...geometry] = await Promise.all(
  [
    'places',
    'heroes',
    'collections',
    'items',
    'interiors',
    'geometry-1',
    'geometry-2',
    'geometry-3',
    'geometry-4',
    'survey-1',
    'survey-2',
    'survey-3',
    'survey-4',
  ].map(load),
).catch((error) => {
  document.getElementById('status').textContent = translate(
    'Не удалось открыть данные атласа. Обнови страницу при подключении к сети.',
  );
  throw error;
});
// Preserve the published v1 order even when the JSON rows are rearranged.
places.routes = places.routes.map((rows, n) => {
  const index = new Map(rows.map((row) => [row[6], row]));
  const order = places.routeOrder[n];
  if (
    index.size !== rows.length ||
    order.length !== rows.length ||
    new Set(order).size !== rows.length ||
    order.some((id) => !index.has(id))
  )
    throw Error('Inconsistent route index');
  return order.map((id) => index.get(id));
});
export const { routes, groups, poi, origins, bounds } = places;
export const { presets, guideData } = heroes;
export const { archiveRows, honors, creatures } = collections;
export const surveys = geometry.splice(4);
export const data = geometry.map((t) => t.data);
export const plans = geometry.map((t) => t.plans);
export const outlines = geometry.map((t) => t.outlines);
export const terrainMask = geometry.map((t) => t.terrainMask);

export { equipment, interiors };
groups.push(['Предметы', '#a4e1ef', '◇']);
for (const [i, layer] of interiors.entries()) {
  for (const row of poi[i]) {
    if (row[0] !== 7) continue;
    if (/JewelryBox/.test(row[8])) row[4] = 'Шкатулка';
    else if (/Safe/.test(row[8])) row[4] = 'Сейф';
    else if (
      /Cupboard|Shelves.*_container|container_(Short|Full|TwoDoors|OneSection|SmallDoor)/.test(
        row[8],
      )
    )
      row[4] = 'Шкаф';
    else if (/Chest.*Broken/.test(row[8])) row[4] = 'Повреждённый сундук';
  }
  for (const row of layer.items) {
    const name = row[8];
    if (/^Distillery.*Handle/.test(name)) row[4] = 'Ручка крана';
    else if (/^Lamp_Yellow/.test(name)) row[4] = 'Жёлтая лампа';
    else if (/^Lamp_White/.test(name)) row[4] = 'Белая лампа';
    else if (/^Lamp_Blue/.test(name)) row[4] = 'Синяя лампа';
    else if (/^Diary_.*blood/.test(name)) row[4] = 'Окровавленный дневник';
    else if (/^Flask_/.test(name)) row[4] = 'Фляга';
  }
  poi[i].push(...layer.items);
}

if (english) {
  const convert = (row, indices) => {
    for (const i of indices) row[i] = translate(row[i]);
  };
  const symbols = ['◆', 'B', 'W', 'E', '?', 'P', 'M', '▪', '!', '×', '★', 'K', 'D', 'A', 'T', '◇'];
  groups.forEach((group, i) => {
    convert(group, [0]);
    group[2] = symbols[i] ?? group[2];
  });
  for (const markers of poi) for (const m of markers) convert(m, [4]);
  for (const row of routes.flat()) convert(row, [2, 3, 4]);
  for (const row of archiveRows) convert(row, [1, 2]);
  for (const row of honors) convert(row, [1, 2]);
  for (const row of creatures) convert(row, [1]);
  for (const t of guideData.traits) {
    t.name = translate(t.name);
    t.description = translate(t.description);
  }
  for (const key of Object.values(presets))
    for (const t of [...key.skills, ...key.specs]) t.name = translate(t.name);
}

// Scene Note.Id matches the journal. Never match by title (several pages
// can share one title), or assume an inactive spawn is present in a run.
const titles = new Map(archiveRows.map(([id, name]) => [id, name]));
export const notePoints = new Map();
for (const [tier, survey] of surveys.entries()) {
  for (const row of poi[tier]) {
    const key = survey.notes[row[9]];
    if (row[7] !== 'Note' || !titles.has(key)) continue;
    row[4] = translate('Записка') + ' · ' + titles.get(key);
    notePoints.set(key, [tier, row[1], row[2], row[0]]);
  }
}

// Match the selected browser language even if Unity is running in another one.
const names = new Map(
  Object.values(presets)
    .flatMap((p) => [...p.skills, ...p.specs])
    .map((t) => [t.id, t.name]),
);
const traitsById = new Map(guideData.traits.map((t) => [t.id, t]));
export function localizeProgress(p) {
  for (const k of ['skills', 'specs', 'traits', 'books']) if (!Array.isArray(p[k])) p[k] = [];
  for (const row of [...p.skills, ...p.specs])
    row.name = names.get(row.id) || translate(row.name) || row.id;
  for (const row of p.traits) {
    const t = traitsById.get(row.id);
    row.name = t?.name || translate(row.name) || row.id;
    row.description = t?.description || translate(row.description) || '';
  }
  return p;
}

// Use the scene ID only for the join. Titles are localized and not unique.
export function pointInfo(tier, row, hideStory) {
  const [group, , , , , chance, active, , name, id] = row;
  let hint = '';
  if (!hideStory) {
    // The archive keeper is both a conversation and a later hand-in.
    hint = routes[tier]
      .filter((r) => r[5] === id)
      .map((r) => r[4])
      .join(' ');
    if (!hint && group === 13) {
      const clues = [
        [/Statuehallheroes_Plate/, 'Положи пластину на пьедестал с тем же именем в Зале Героев.'],
        [/AvallorTomb_WatchersSeal/, 'Отнеси обе печати к гробнице Аваллора.'],
        [/Triangle_Door_Key/, 'Принеси ключ к двери храма Соола.'],
        [/Battery_FullRed.*Workbench/, 'Осмотри верстак и шкаф рядом с ним.'],
        [/Battery_FullRed.*DeadBody/, 'Обыщи тело.'],
        [/Battery_FullRed.*Rope/, 'За лазом с верёвкой осмотри шкаф и сейф.'],
        [/Battery_FullRed.*Grill/, 'Ищи капсулу за решёткой.'],
      ];
      const clue = clues.find(([pattern]) => pattern.test(name));
      if (clue) hint = translate(clue[1]);
    }
  }
  if (!hint && group === 7) hint = translate('Добыча меняется от забега к забегу.');
  const flag = !active
    ? translate('Появляется не всегда')
    : chance || group === 15
      ? translate('Возможное место')
      : '';
  return { hint, flag };
}
