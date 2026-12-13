import { rooms, worldRoom } from './rooms.js';
import { buildIndex } from './scene-index.js';
import { sectionCaps } from './sections.js';

async function prepare(payload, tier) {
  const stream = new Response(payload).body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const parts = [];
  const decode = new DataView(buffer).getUint32(0) === 0x41545731 ? worldRoom : rooms;
  decode(buffer, tier, (xyz, indices, kind, extra) => {
    const full = extra ? indices.subarray(0, extra.count) : indices;
    parts.push({ xyz, indices, kind, ...extra, spatial: buildIndex(xyz, full) });
  });

  return parts;
}

function slice(layers, cut) {
  const { xyz, indices } = sectionCaps(layers, cut);

  return [{ xyz, indices, kind: 7, spatial: buildIndex(xyz, indices) }];
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  let retained = new Map();
  self.onmessage = async ({ data: { id, payload, tier, layers, cut } }) => {
    try {
      let parts;
      if (layers) {
        // Keep only the current neighbourhood. Moving the height slider
        // does not require another structured clone of every wall.
        retained = new Map(layers.map(([key, part]) => [key, part ?? retained.get(key)]));
        parts = slice([...retained.values()], cut);
      } else {
        parts = await prepare(payload, tier);
      }

      // ATX2 batches share their backing buffer. Transfer it just once.
      const transfers = new Set();
      for (const part of parts) {
        if (part.st) transfers.add(part.st.buffer);
        for (const attr of [part.xyz, part.indices, ...Object.values(part.spatial)])
          transfers.add(attr.buffer);
      }

      self.postMessage({ id, parts }, [...transfers]);
    } catch {
      self.postMessage({ id, error: true });
    }
  };
}

export function createRoomLoader(tier, signal) {
  let worker;
  let next = 0;
  let retained = new Set();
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
    worker.onmessage = ({ data: { id, parts, error } }) => {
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

  async function run(params, fallback) {
    if (!worker) return fallback();
    const id = ++next;
    try {
      return await new Promise((resolve, reject) => {
        jobs.set(id, { resolve, reject });
        // Keep the compressed payload until the worker has started successfully.
        worker.postMessage({ id, tier, ...params });
      });
    } catch (e) {
      jobs.delete(id);
      if (worker || signal.aborted) throw e;

      return fallback();
    }
  }

  return {
    decode(payload) {
      return run({ payload }, () => prepare(payload, tier));
    },
    section(parts, cut) {
      const layers = parts.map((p) => [p.id, retained.has(p.id) ? null : p]);
      retained = new Set(parts.map((p) => p.id));

      return run({ layers, cut }, () => slice(parts, cut));
    },
  };
}
