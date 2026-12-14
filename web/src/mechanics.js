// Spark in the Dark 0.4. Pure calculations. See MECHANICS.md for the game methods.
/**
 * @typedef {{ kind: number, quality: number, adj: number, rare?: boolean }} Armor
 * @typedef {{
 *   delta: Record<string, number>, base: number, location: number, floor: number,
 *   cargo: number, reading: number, mode?: number, resist?: number,
 *   invisible?: boolean, cursed?: boolean, beacon?: boolean,
 *   transition?: boolean, damaged?: boolean
 * }} Loadout
 */
/** @param {number} n */
export function nearestEven(n) {
  const a = Math.floor(n);

  return n - a === 0.5 ? a + (a % 2 !== 0 ? 1 : 0) : Math.round(n);
}

/** @param {number} will */
export function grimoireChance(will, bonusPercent = 0) {
  const threshold = will + nearestEven((bonusPercent * 26) / 100);

  return Math.min(26, Math.max(0, Math.ceil(threshold))) / 26;
}

/**
 * @param {number} level
 * @param {number} target
 */
export function skillCost(level, target, current = 0) {
  if (target <= level) return 0;
  let sum = 0;
  for (let k = level; k < Math.min(10, target); k++) sum += 70 + k * 30;

  return Math.max(0, sum - current);
}

/**
 * @param {number} weight
 * @param {number} limit
 */
export function overload(weight, limit) {
  if (weight <= 0 || weight <= limit) return 0;

  return limit / weight >= 0.85 ? 1 : limit / weight >= 0.7 ? 2 : 3;
}

/**
 * @param {Armor | null | undefined} item
 * @param {number} tier
 */
export function armorValues(item, tier) {
  if (!item) return { weight: 0, defense: [0, 0], durability: [0, 0] };
  const k = item.kind,
    baseWeight = [3, 7, 10][k],
    tierIndex = tier - 1;
  const scale = item.rare ? 1.1 : 1;
  const defense = (10 + 2 * tierIndex) * [1, 1.7, 2.4][k] * scale;
  const durability = [400, 600, 800][k] * (1 + 0.05 * tierIndex) * scale;
  const weight = baseWeight + item.adj;
  /**
   * @param {number} n
   * @param {number} factor
   */
  const range = (n, factor) => {
    const a = nearestEven(n);

    return [(10 * n - a) / 10, (10 * n + a - 1) / 10].map(
      (v) => (nearestEven((v + 1e-10) * 10) / 10) * factor,
    );
  };

  return {
    weight,
    defense: range(defense, (weight / baseWeight) * [1, 0.8, 0.6][item.quality]),
    durability: range(durability, (1 + 0.2 * item.adj) * [1, 0.8, 0.6][item.quality]),
  };
}

/**
 * @param {{ id: string, value: number }[]} specs
 * @param {string[]} traits
 * @param {Loadout} config
 * @param {Armor | null} [item]
 */
export function compute(specs, traits, config, item) {
  const values = Object.fromEntries(
    specs.map((t) => [t.id, Math.max(1, t.value + (config.delta[t.id] || 0))]),
  );
  const { Strength: s, Constitution: c, Will: w, Perception: p } = values;
  /** @param {string} x */
  const has = (x) => traits.includes(x);
  /**
   * @param {string} first
   * @param {string} second
   * @param {number} a
   * @param {number} b
   */
  const book = (first, second, a, b) => (has(first) ? a : has(second) ? b : 0);
  const stamina = (10 + (0.6 * c + 0.4 * s) * 2.3) * (1 - book('beyond_gaze', 'alien_sight', 0.2, 0.4));
  const limit = 10 + c * 2;
  const armor = armorValues(item, config.floor);
  const mass = config.cargo + armor.weight;
  const marked = has('marked_by_darkness');
  const sight =
    (3 + 0.35 * p) *
    (marked ? 1.1 : 1) *
    (1 + book('beyond_gaze', 'alien_sight', 0.2, 0.1)) *
    (config.invisible ? 1.2 : 1);
  const difficulty = [0.8, 1, 1.2][config.mode ?? 1];
  const darkness = w * 4 * (marked ? 0.9 : 1);
  const darknessRate =
    (config.cursed ? 10 : 1) *
    (1 + book('stone_listener', 'whisper_possessed', 0.5, 1)) *
    difficulty *
    (config.location === 1 ? 0.75 : config.location === 4 && config.beacon ? 1 / 1.5 : 1) *
    (1 - (config.resist || 0) / 100);
  const rate = (0.65 - w * 0.045) * darknessRate;

  return {
    hp: (config.base + 12 * c) * (has('hardy') ? 1.08 : 1),
    stamina,
    limit,
    capacity: limit - mass,
    burden: overload(mass, limit),
    tiredness: 40 * stamina,
    darkness,
    sight,
    lamp: config.transition ? 6 : Math.max(config.damaged ? 7 : 8, sight),
    chance:
      100 * grimoireChance(w, config.reading + book('stone_listener', 'whisper_possessed', 20, 10)),
    evade: book('light_sleeper', 'stolen_sleep', 50, 15),
    rest: 100 - book('light_sleeper', 'stolen_sleep', 35, 75),
    darknessRate,
    time80: rate > 0 ? (0.8 * darkness) / rate : Infinity,
    potion:
      100 * (has('bad_blood') ? 0.95 : 1) * (1 - book('living_root', 'parasitic_root', 0.5, 0.75)),
    armor,
    values,
  };
}
