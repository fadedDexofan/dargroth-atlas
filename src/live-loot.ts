// Loot snapshots are read-only and never stored in the browser cache or a plan.
export type Hero = { id: number; tier: number; lootRev?: number | null };
export type Entity = [id: number, x: number, y: number, z: number, key: string];
type Box = [id: number, x: number, y: number, z: number, open: boolean | null, keys: string[] | null];
export type Snapshot = {
  id: number;
  tier: number;
  rev: number;
  hasLoot?: unknown;
  creatures?: Entity[] | null;
  items: Entity[];
  containers: Box[];
};

function validPosition([id, x, y, z]: unknown[]) {
  return Number.isInteger(id) && [x, y, z].every(Number.isFinite);
}

function validKey(value: unknown) {
  return typeof value === 'string' && value.length > 0;
}

function supports(data: { creatures?: unknown; hasLoot?: unknown }, mask: number) {
  return (!(mask & 4) || Array.isArray(data.creatures)) && (!(mask & 3) || data.hasLoot !== false);
}

function matches(value: unknown, state: Hero, mask: number): value is Snapshot {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;

  return (
    data?.id === state.id &&
    data.tier === state.tier &&
    data.rev === state.lootRev &&
    supports(data, mask) &&
    (data.creatures == null ||
      (Array.isArray(data.creatures) &&
        data.creatures.every((row) => Array.isArray(row) && validPosition(row) && validKey(row[4])))) &&
    Array.isArray(data.items) &&
    Array.isArray(data.containers) &&
    data.items.every((row) => validPosition(row) && validKey(row[4])) &&
    data.containers.every(
      (row) =>
        validPosition(row) &&
        (row[4] === null || typeof row[4] === 'boolean') &&
        (row[5] === null || (Array.isArray(row[5]) && row[5].every(validKey))),
    )
  );
}

export function lootSource(
  request: (signal: AbortSignal) => Promise<unknown>,
  publish: (data: Snapshot | null, mask: number) => void,
): (state: Hero | null, mask: number) => Promise<void> {
  let pending: { key: string; mask: number; controller: AbortController } | null = null;
  let current: { key: string; data: Snapshot } | null = null;
  let retry: { key: string; mask: number; until: number } | null = null;
  let loadedMask = 0;

  function clear() {
    if (current) publish(null, 0);
    current = null;
    loadedMask = 0;
  }

  return async (state, mask) => {
    const available = mask && state && Number.isInteger(state.lootRev);
    const key = available ? [state.id, state.tier, state.lootRev].join('/') : null;
    if (pending && (pending.key !== key || pending.mask !== mask)) {
      pending.controller.abort();
      pending = null;
    }

    if (!state || key === null) {
      clear();
      retry = null;

      return;
    }

    if (current && current.key === key && supports(current.data, mask)) {
      if (loadedMask !== mask) {
        loadedMask = mask;
        publish(current.data, mask);
      }

      return;
    }

    // Discard stale data immediately on a hero/tier change. An update to the
    // same run replaces the previous snapshot atomically after validation.
    if (current && (state.id !== current.data.id || state.tier !== current.data.tier || mask !== loadedMask)) clear();
    // A failed scan must not delay a different hero, tier, revision or set of layers.
    if (pending || (retry?.key === key && retry.mask === mask && Date.now() < retry.until)) return;
    retry = null;
    const task = { key, mask, controller: new AbortController() };
    pending = task;
    const timer = setTimeout(() => task.controller.abort(), 2500);
    try {
      const data = await request(task.controller.signal);
      if (pending !== task) return;
      if (task.controller.signal.aborted || !matches(data, state, mask)) throw Error('Invalid loot snapshot');
      current = { key, data };
      loadedMask = mask;
      publish(data, mask);
    } catch {
      if (pending === task) {
        clear();
        retry = { key, mask, until: Date.now() + 750 };
      }
    } finally {
      clearTimeout(timer);
      if (pending === task) pending = null;
    }
  };
}
