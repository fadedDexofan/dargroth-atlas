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

export function supplies(frame?: Record<string, number | null> | null) {
  return Object.entries(counters).flatMap(([id, label], slot) => {
    const value = frame?.[id];

    return typeof value === 'number' && Number.isFinite(value) ? [{ slot, label, value }] : [];
  });
}
