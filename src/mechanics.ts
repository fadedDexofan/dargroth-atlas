import { entry } from './entry.js';
// Spark in the Dark 0.4. Pure calculations. See MECHANICS.md for the game methods.
export type Armor = { kind: number; quality: number; adj: number; rare?: boolean };
export type Loadout = {
  delta: Record<string, number>;
  base: number;
  location: number;
  floor: number;
  cargo: number;
  reading: number;
  mode?: number;
  resist?: number;
  invisible?: boolean;
  cursed?: boolean;
  beacon?: boolean;
  transition?: boolean;
  damaged?: boolean;
};

export function nearestEven(n: number) {
  const a = Math.floor(n);

  return n - a === 0.5 ? a + (a % 2 !== 0 ? 1 : 0) : Math.round(n);
}

export function grimoireChance(will: number, bonusPercent = 0) {
  const threshold = will + nearestEven((bonusPercent * 26) / 100);

  return Math.min(26, Math.max(0, Math.ceil(threshold))) / 26;
}

export function skillCost(level: number, target: number, current = 0) {
  if (target <= level) return 0;
  let sum = 0;
  for (let k = level; k < Math.min(10, target); k++) sum += 70 + k * 30;

  return Math.max(0, sum - current);
}

export function overload(weight: number, limit: number) {
  if (weight <= 0 || weight <= limit) return 0;

  return limit / weight >= 0.85 ? 1 : limit / weight >= 0.7 ? 2 : 3;
}

const armorTypes = [
  { weight: 3, defense: 1, durability: 400 },
  { weight: 7, defense: 1.7, durability: 600 },
  { weight: 10, defense: 2.4, durability: 800 },
];

export function armorValues(item: Armor | null | undefined, tier: number) {
  if (!item) return { weight: 0, defense: [0, 0], durability: [0, 0] };
  const type = entry(armorTypes, item.kind);
  const baseWeight = type.weight;
  const quality = entry([1, 0.8, 0.6], item.quality);
  const tierIndex = tier - 1;
  const scale = item.rare ? 1.1 : 1;
  const defense = (10 + 2 * tierIndex) * type.defense * scale;
  const durability = type.durability * (1 + 0.05 * tierIndex) * scale;
  const weight = baseWeight + item.adj;

  const range = (n: number, factor: number) => {
    const a = nearestEven(n);

    return [(10 * n - a) / 10, (10 * n + a - 1) / 10].map((v) => (nearestEven((v + 1e-10) * 10) / 10) * factor);
  };

  return {
    weight,
    defense: range(defense, (weight / baseWeight) * quality),
    durability: range(durability, (1 + 0.2 * item.adj) * quality),
  };
}

export function compute(
  specs: { id: string; value: number }[],
  traits: string[],
  config: Loadout,
  item?: Armor | null,
) {
  const values = Object.fromEntries(specs.map((t) => [t.id, Math.max(1, t.value + (config.delta[t.id] || 0))]));
  const { Strength: s, Constitution: c, Will: w, Perception: p } = values;
  if (s === undefined || c === undefined || w === undefined || p === undefined)
    throw RangeError('Incomplete class attributes');

  const has = (x: string) => traits.includes(x);

  const book = (first: string, second: string, a: number, b: number) => (has(first) ? a : has(second) ? b : 0);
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
  const difficulty = entry([0.8, 1, 1.2], config.mode ?? 1);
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
    chance: 100 * grimoireChance(w, config.reading + book('stone_listener', 'whisper_possessed', 20, 10)),
    evade: book('light_sleeper', 'stolen_sleep', 50, 15),
    rest: 100 - book('light_sleeper', 'stolen_sleep', 35, 75),
    darknessRate,
    time80: rate > 0 ? (0.8 * darkness) / rate : Infinity,
    potion: 100 * (has('bad_blood') ? 0.95 : 1) * (1 - book('living_root', 'parasitic_root', 0.5, 0.75)),
    armor,
    values,
  };
}
