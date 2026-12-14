// Loot snapshots are read-only and never stored in the browser cache or a plan.
/**
 * @typedef {{id: number, tier: number, lootRev?: number | null}} Hero
 * @typedef {[id: number, x: number, y: number, z: number, key: string]} Entity
 * @typedef {[id: number, x: number, y: number, z: number, open: boolean | null, keys: string[] | null]} Box
 * @typedef {{
 *   id: number, tier: number, rev: number, hasLoot?: unknown,
 *   creatures?: Entity[] | null, items: Entity[], containers: Box[]
 * }} Snapshot
 */
/** @param {unknown[]} row */
function validPosition([id, x, y, z]) {
  return Number.isInteger(id) && [x, y, z].every(Number.isFinite);
}

/** @param {unknown} value */
function validKey(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * @param {{ creatures?: unknown, hasLoot?: unknown }} data
 * @param {number} mask
 */
function supports(data, mask) {
  return (!(mask & 4) || Array.isArray(data.creatures)) && (!(mask & 3) || data.hasLoot !== false);
}

/**
 * @param {unknown} value
 * @param {Hero} state
 * @param {number} mask
 * @returns {value is Snapshot}
 */
function matches(value, state, mask) {
  if (!value || typeof value !== 'object') return false;
  const data = /** @type {Record<string,unknown>} */ (value);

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

/**
 * @param {(signal: AbortSignal) => Promise<unknown>} request
 * @param {(data: Snapshot | null, mask: number) => void} publish
 * @returns {(state: Hero | null, mask: number) => Promise<void>}
 */
export function lootSource(request, publish) {
  /** @type {{key: string | null, mask: number, controller: AbortController} | null | undefined} */
  let pending,
    /** @type {{key: string | null, data: Snapshot} | null | undefined} */
    current,
    loadedMask = 0,
    retryAt = 0;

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

    if (!available) {
      clear();
      retryAt = 0;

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
    if (
      current &&
      (state.id !== current.data.id || state.tier !== current.data.tier || mask !== loadedMask)
    )
      clear();
    if (pending || Date.now() < retryAt) return;
    const task = { key, mask, controller: new AbortController() };
    pending = task;
    const timer = setTimeout(() => task.controller.abort(), 2500);
    try {
      const data = await request(task.controller.signal);
      if (pending !== task) return;
      if (!matches(data, state, mask)) throw Error('Invalid loot snapshot');
      current = { key, data };
      loadedMask = mask;
      publish(data, mask);
    } catch {
      if (pending === task) {
        clear();
        retryAt = Date.now() + 750;
      }
    } finally {
      clearTimeout(timer);
      if (pending === task) pending = null;
    }
  };
}
