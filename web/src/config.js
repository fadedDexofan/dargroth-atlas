import { equipment } from './catalog.js';

/** @typedef {Required<import('./mechanics.js').Loadout> & {armor: string}} Config */

/** @returns {Config} */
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

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 */
function between(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/**
 * @param {unknown} o
 * @returns {o is Config}
 */
export function validConfig(o) {
  return (
    record(o) &&
    Object.keys(o).every((key) => Object.hasOwn(emptyConfig(), key)) &&
    typeof o.location === 'number' &&
    [1, 2, 3, 4].includes(o.location) &&
    typeof o.mode === 'number' &&
    [0, 1, 2].includes(o.mode) &&
    between(o.resist, 0, 100) &&
    ['beacon', 'transition', 'damaged'].every((k) => typeof o[k] === 'boolean') &&
    typeof o.base === 'number' &&
    [100, 200, 400, 800].includes(o.base) &&
    between(o.cargo, 0, 999) &&
    typeof o.floor === 'number' &&
    [1, 2, 3, 4].includes(o.floor) &&
    typeof o.invisible === 'boolean' &&
    typeof o.cursed === 'boolean' &&
    between(o.reading, 0, 100) &&
    typeof o.armor === 'string' &&
    (o.armor === '' || equipment.armor.some((t) => t.id === o.armor)) &&
    record(o.delta) &&
    Object.entries(o.delta).every(
      ([k, v]) =>
        ['Strength', 'Dexterity', 'Perception', 'Constitution', 'Will'].includes(k) &&
        between(v, -50, 50),
    )
  );
}
