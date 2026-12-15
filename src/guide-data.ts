import { entry, record } from './entry.js';
import type { ItemDimensions } from './item-guide.js';

// Transform IDs belong to a scene. Never join two tiers on a bare ID.
function placements(value: unknown) {
  if (!Array.isArray(value) || value.length !== 4) throw Error('Expected four guide tiers');
  return value.map((tier: unknown) => {
    if (!record(tier)) throw Error('Invalid guide tier');
    const places = new Map<number, string>();
    for (const [key, ids] of Object.entries(tier)) {
      if (!key || !Array.isArray(ids) || !ids.length) throw Error('Invalid guide locations');
      for (const id of ids) {
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || places.has(id))
          throw Error('Invalid or ambiguous guide location');
        places.set(id, key);
      }
    }
    return places;
  });
}

const labels = ['XS', 'S', 'M', 'L', 'XL'];

function measured(value: unknown): value is ItemDimensions {
  if (!record(value)) return false;
  const { sizes, weights } = value;
  return (
    Array.isArray(sizes) &&
    sizes.length > 0 &&
    sizes.every(
      (size, i) =>
        typeof size === 'string' &&
        labels.includes(size) &&
        (!i || labels.indexOf(size) > labels.indexOf(sizes[i - 1])),
    ) &&
    Array.isArray(weights) &&
    weights.every(
      (weight, i) =>
        typeof weight === 'number' &&
        Number.isFinite(weight) &&
        weight >= 0 &&
        weight === Math.round(weight * 100) / 100 &&
        (!i || weight > weights[i - 1]),
    )
  );
}

export function readGuides(data: unknown) {
  if (!record(data) || !record(data.items)) throw Error('Invalid guide data');
  const items = new Map<string, ItemDimensions>();
  for (const [key, value] of Object.entries(data.items)) {
    if (!key || !measured(value)) throw Error('Invalid dimensions for ' + key);
    items.set(key, value);
  }
  const pickups = placements(data.pickups);
  for (const tier of pickups)
    for (const key of tier.values()) if (!items.has(key)) throw Error('Unverified item ' + key);
  // These are the complete 0.4.0.2 sets verified by the importer. A
  // truncated but valid JSON file can still contain only well-formed IDs.
  if (items.size !== 171) throw Error('Incomplete item definitions');
  const expected = [193, 134, 210, 162];
  if (pickups.some((tier, i) => tier.size !== expected[i])) throw Error('Incomplete pickup locations');
  // Only ambiguous keys carry a placement size. An unknown, redundant or
  // missing record can otherwise point to a different variant on the map.
  const pickupSizes = placements(data.pickupSizes);
  for (const [i, tier] of pickups.entries()) {
    const sizes = entry(pickupSizes, i);
    let required = 0;
    for (const [id, key] of tier) {
      const dimensions = items.get(key);
      if (!dimensions || dimensions.sizes.length === 1) continue;
      required++;
      if (!dimensions.sizes.includes(sizes.get(id) ?? '')) throw Error('Invalid pickup size at ' + id);
    }
    if (sizes.size !== required) throw Error('Unexpected pickup sizes');
  }
  return { items, pickups, pickupSizes, creatures: placements(data.creatures) };
}
