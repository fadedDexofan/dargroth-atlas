import { rooms, worldRoom } from './rooms.js';
import { buildIndex } from './scene-index.js';
import { sectionCaps } from './sections.js';

/**
 * @typedef {import('./rooms.js').Material} Material
 * @typedef {Float32Array | Int16Array} Positions
 * @typedef {Partial<Material> & {
 *   xyz: Positions, indices: Uint16Array | Uint32Array, kind: number, spatial: ReturnType<typeof buildIndex>
 * }} Batch
 * @typedef {Parameters<typeof sectionCaps>[0][number] & { id: number }} Layer
 * @typedef {[id: number, part: Layer | null]} Entry
 * @typedef {{ payload: ArrayBuffer, contacts?: number[][], layers?: never, cut?: never } |
 *   { layers: Entry[], cut: number, payload?: never, contacts?: never }} RequestData
 * @typedef {{ id: number, parts: Batch[], error?: never } | { id: number, error: true, parts?: never }} Reply
 * @typedef {(xyz: Positions, indices: Uint16Array, kind: number, extra?: Material) => void} Add
 */

/**
 * @param {ArrayBuffer} payload
 * @param {number} tier
 * @param {number[][] | undefined} contacts
 */
async function prepare(payload, tier, contacts) {
  // A response constructed from an ArrayBuffer always has a body.
  const stream = /** @type {ReadableStream<Uint8Array<ArrayBuffer>>} */ (
    new Response(payload).body
  ).pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  /** @type {Batch[]} */
  const parts = [];
  /** @type {(buffer: ArrayBuffer, tier: number, add: Add, contacts?: number[][]) => void} */
  const decode = new DataView(buffer).getUint32(0) === 0x41545731 ? worldRoom : rooms;
  decode(
    buffer,
    tier,
    (xyz, indices, kind, extra) => {
      const full = extra ? indices.subarray(0, extra.count) : indices;
      parts.push({ xyz, indices, kind, ...extra, spatial: buildIndex(xyz, full) });
    },
    contacts,
  );

  return parts;
}

/**
 * @param {Layer[]} layers
 * @param {number} cut
 * @returns {Batch[]}
 */
function slice(layers, cut) {
  const { xyz, indices } = sectionCaps(layers, cut);

  return [{ xyz, indices, kind: 7, spatial: buildIndex(xyz, indices) }];
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  /** @type {Map<number, Layer>} */
  let retained = new Map();
  self.onmessage = async (
    /** @type {MessageEvent<RequestData & { id: number, tier: number }>} */ {
      data: { id, payload, tier, contacts, layers, cut },
    },
  ) => {
    try {
      let parts;
      if (layers) {
        // Keep only the current neighbourhood. Moving the height slider
        // does not require another structured clone of every wall.
        retained = new Map(
          layers.map(([key, part]) => [key, part ?? /** @type {Layer} */ (retained.get(key))]),
        );
        parts = slice([...retained.values()], cut);
      } else {
        parts = await prepare(payload, tier, contacts);
      }

      // ATX2 batches share their backing buffer. Transfer it just once.
      /** @type {Set<Transferable>} */
      const transfers = new Set();
      for (const part of parts) {
        if (part.st) transfers.add(part.st.buffer);
        for (const attr of [part.xyz, part.indices, ...Object.values(part.spatial)])
          transfers.add(attr.buffer);
      }

      /** @type {Pick<MessagePort, 'postMessage'>} */ (self).postMessage({ id, parts }, [...transfers]);
    } catch {
      self.postMessage({ id, error: true });
    }
  };
}

/**
 * @param {number} tier
 * @param {AbortSignal} signal
 */
export function createRoomLoader(tier, signal) {
  /** @type {Worker | null} */
  let worker;
  let next = 0;
  /** @type {Set<number>} */
  let retained = new Set();
  /** @type {Map<number, { resolve: (parts: Batch[]) => void, reject: (reason: Error) => void }>} */
  const jobs = new Map();

  function close() {
    worker?.terminate();
    worker = null;
    for (const { reject } of jobs.values()) reject(new Error('Room worker stopped'));
    jobs.clear();
  }

  try {
    worker = new Worker(new URL('./room-worker.js', import.meta.url), { type: 'module' });
    signal.addEventListener('abort', close, { once: true });
    worker.onmessage = (/** @type {MessageEvent<Reply>} */ { data: { id, parts, error } }) => {
      const job = jobs.get(id);
      if (!job) return;
      jobs.delete(id);
      if (error) job.reject(new Error('Invalid room'));
      else job.resolve(parts);
    };

    worker.onerror = close;
    worker.onmessageerror = close;
  } catch {
    close();
  }

  /**
   * @param {RequestData} params
   * @param {() => Batch[] | Promise<Batch[]>} fallback
   * @returns {Promise<Batch[]>}
   */
  async function run(params, fallback) {
    if (!worker) return fallback();
    const id = ++next;
    try {
      return await new Promise((resolve, reject) => {
        jobs.set(id, { resolve, reject });
        // Keep the compressed payload until the worker has started successfully.
        // The Promise executor runs synchronously after the worker check.
        /** @type {Worker} */ (worker).postMessage({ id, tier, ...params });
      });
    } catch (e) {
      jobs.delete(id);
      if (worker || signal.aborted) throw e;

      return fallback();
    }
  }

  return {
    /**
     * @param {ArrayBuffer} payload
     * @param {number[][]} [contacts]
     */
    decode(payload, contacts) {
      return run({ payload, contacts }, () => prepare(payload, tier, contacts));
    },
    /**
     * @param {Layer[]} parts
     * @param {number} cut
     */
    section(parts, cut) {
      /** @type {Entry[]} */
      const layers = parts.map((p) => [p.id, retained.has(p.id) ? null : p]);
      retained = new Set(parts.map((p) => p.id));

      return run({ layers, cut }, () => slice(parts, cut));
    },
  };
}
