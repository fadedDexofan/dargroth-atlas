// Pin slots are fixed even when the game omits a reading.
const counters = {
  weight: 'Weight',
  coins: 'Coins',
  lockpicks: 'Lockpicks',
  bandages: 'Bandages',
  surgicalKitUses: 'Surgical kit uses',
  crowbarUses: 'Crowbar uses',
  days: 'Days',
};

/** @param {Record<string, number | null> | null} [frame] */
export function supplies(frame) {
  return Object.entries(counters).flatMap(([id, label], slot) => {
    const value = frame?.[id];

    return typeof value === 'number' && Number.isFinite(value) ? [{ slot, label, value }] : [];
  });
}
