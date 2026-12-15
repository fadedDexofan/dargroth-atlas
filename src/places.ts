import { normalizeName } from './item-search.js';

type Caption = readonly [x: number, z: number, name: string];
type RouteStep = readonly [...Caption, ...unknown[]];
export type Place = { tier: number; x: number; z: number; name: string; step: number | null };

export const captions: readonly (readonly Caption[])[] = [
  [
    [45, 20, 'Collider'],
    [129, 107, 'Great hall'],
    [210, 307, 'Prison'],
    [246, 201, 'Temple of Sool'],
    [66, 247, 'Wounded warrior'],
    [129, 242, 'Bell'],
    [94, 130, 'Storage'],
    [176, 185, 'Workshop'],
    [114, 234, 'Camp'],
    [174, 166, 'Control room'],
    [163, 206, 'Armory'],
  ],
  [
    [72, 147, 'The Hall of Heroes'],
    [104, 153, 'Library'],
    [145, 81, 'Alchemy room'],
    [181, 230, 'Avallor’s tomb'],
    [216, 192, 'Burial hall'],
    [81, 116, 'Barracks'],
    [159, 122, 'Workshop'],
    [140, 226, 'Order altar'],
    [170, 80, 'Infirmary'],
  ],
  [
    [71, 76, 'The Heart of the Forge'],
    [112, 109, 'Forge'],
    [280, 230, 'Teralixor’s hall'],
    [53, 139, 'Gate'],
    [120, 123, 'Architect’s quarters'],
    [145, 200, 'Weapons store'],
    [304, 106, 'Side rooms'],
  ],
  [
    [151, 156, 'Beacon'],
    [173, 78, 'Lift'],
    [212, 327, 'Three-Headed One'],
    [72, 156, 'Debris'],
    [118, 248, 'Museum'],
    [210, 35, 'Tower'],
    [72, 295, 'Distillery'],
  ],
];

function words(value: string) {
  return normalizeName(value)
    .replaceAll("'", '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Pass the localized steps in their original order. The player's route can
// change between searches, so only the caller assigns display numbers.
export function searchPlaces(
  query: string,
  routes: readonly (readonly RouteStep[])[],
  translate: (name: string) => string,
  veil: boolean,
): Place[] {
  if (veil || query.trimStart().startsWith('#') || !/\p{L}.*\p{L}/u.test(query)) return [];
  const term = words(query);
  const exact: Place[] = [];
  const partial: Place[] = [];
  function add(place: Place) {
    const text = words(place.name);
    if (text === term) exact.push(place);
    else if (text.includes(term)) partial.push(place);
  }
  for (const [tier, labels] of captions.entries()) {
    const steps = routes[tier] ?? [];
    for (const [step, [x, z, name]] of steps.entries()) add({ tier, x, z, name, step });
    for (const [x, z, title] of labels) {
      const name = translate(title);
      // A shared title on this tier points to the same landmark. Prefer
      // the walkthrough target over the approximate label on the map.
      if (!steps.some(([, , stepName]) => stepName === name)) add({ tier, x, z, name, step: null });
    }
  }
  return exact.concat(partial);
}
