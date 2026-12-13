// Slot numbers are persisted in v1 pinned counters. A missing reading must
// never shift the remaining counters into other slots.
const counters = {
  weight: 'Weight',
  coins: 'Coins',
  lockpicks: 'Lockpicks',
  bandages: 'Bandages',
  surgicalKitUses: 'Surgical kit uses',
  crowbarUses: 'Crowbar uses',
  days: 'Days',
};

// Older companions sent display labels on the wire.
const legacy = {
  Вес: 'weight',
  Монеты: 'coins',
  Отмычки: 'lockpicks',
  Бинты: 'bandages',
  'Хирургические наборы · применений': 'surgicalKitUses',
  'Лом · применений': 'crowbarUses',
  Дни: 'days',
};

export function supplies(frame) {
  const values = new Map();
  for (const [key, value] of Object.entries(frame ?? {})) {
    const id = Object.hasOwn(legacy, key) ? legacy[key] : key;
    if (Number.isFinite(value) && (!values.has(id) || id === key)) values.set(id, value);
  }

  return Object.entries(counters).flatMap(([id, label], slot) =>
    values.has(id) ? [{ slot, label, value: values.get(id) }] : [],
  );
}
