import { equipment } from './catalog.js';

export function emptyConfig() {
  return {
    base: 100,
    delta: {},
    floor: 1,
    armor: '',
    cargo: 0,
    invisible: false,
    cursed: false,
    reading: 0,
    location: 2,
    mode: 1,
    beacon: false,
    resist: 0,
    transition: false,
    damaged: false,
  };
}

export function validConfig(o) {
  const between = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;

  return (
    o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    Object.keys(o).every((key) => Object.hasOwn(emptyConfig(), key)) &&
    [1, 2, 3, 4].includes(o.location ?? 2) &&
    [0, 1, 2].includes(o.mode ?? 1) &&
    between(o.resist ?? 0, 0, 100) &&
    ['beacon', 'transition', 'damaged'].every((k) => o[k] === undefined || typeof o[k] === 'boolean') &&
    [100, 200, 400, 800].includes(o.base) &&
    between(o.cargo, 0, 999) &&
    [1, 2, 3, 4].includes(o.floor) &&
    typeof o.invisible === 'boolean' &&
    typeof o.cursed === 'boolean' &&
    between(o.reading, 0, 100) &&
    (o.armor === '' || equipment.armor.some((t) => t.id === o.armor)) &&
    o.delta &&
    typeof o.delta === 'object' &&
    !Array.isArray(o.delta) &&
    Object.entries(o.delta).every(
      ([k, v]) =>
        ['Strength', 'Dexterity', 'Perception', 'Constitution', 'Will'].includes(k) &&
        between(v, -50, 50),
    )
  );
}
