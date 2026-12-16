import type { Material } from './rooms.js';
import { prepareModels } from './local-models.js';
import { playableScenery, type SceneryLayer } from './scenery.js';
import { rooms, worldRoom } from './rooms.js';
import { buildIndex, meshSphere } from './scene-index.js';
import { sectionCaps } from './sections.js';

type Positions = Float32Array | Int16Array;
export type Batch = Partial<Material> & {
  xyz: Positions;
  indices: Uint16Array | Uint32Array;
  kind: number;
  spatial: ReturnType<typeof buildIndex>;
  sphere?: ReturnType<typeof meshSphere>;
};
type Layer = Parameters<typeof sectionCaps>[0][number] & { id: number };
type Entry = [id: number, part: Layer | null];
type ModelRequest = { models: ArrayBuffer; ids: ReadonlySet<number> };
type Models = Awaited<ReturnType<typeof prepareModels>>;
type Result = Batch[] | Models;
type RequestData =
  | {
      payload: ArrayBuffer;
      scenery?: SceneryLayer;
      contacts?: number[][];
      layers?: never;
      cut?: never;
    }
  | { layers: Entry[]; cut: number; payload?: never; contacts?: never };
type Reply = { id: number; parts: Result; error?: never } | { id: number; error: true; parts?: never };
type Add = (xyz: Positions, indices: Uint16Array, kind: number, extra?: Material) => void;

async function prepare(payload: ArrayBuffer, tier: number, contacts: number[][] | undefined, scenery?: SceneryLayer) {
  // A response constructed from an ArrayBuffer always has a body.
  const stream = (new Response(payload).body as ReadableStream<Uint8Array<ArrayBuffer>>).pipeThrough(
    new DecompressionStream('gzip'),
  );
  const buffer = await new Response(stream).arrayBuffer();

  const parts: Batch[] = [];

  const decode: (buffer: ArrayBuffer, tier: number, add: Add, contacts?: number[][]) => void =
    new DataView(buffer).getUint32(0) === 0x41545731 ? worldRoom : rooms;
  decode(
    buffer,
    tier,
    (xyz, indices, kind, extra) => {
      // Exclude detached background sets before building the picking tree.
      if (scenery) {
        if (extra) throw Error('Expected ATX scenery');
        const part = playableScenery(tier, xyz, indices, kind, scenery);
        if (part) parts.push(part);
        return;
      }
      const full = extra ? indices.subarray(0, extra.count) : indices;
      parts.push({
        xyz,
        indices,
        kind,
        ...extra,
        spatial: buildIndex(xyz, full),
        sphere: meshSphere(xyz),
      });
    },
    contacts,
  );

  return parts;
}

function slice(layers: Layer[], cut: number): Batch[] {
  const { xyz, indices } = sectionCaps(layers, cut);

  return [{ xyz, indices, kind: 7, spatial: buildIndex(xyz, indices) }];
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  let retained: Map<number, Layer> = new Map();
  self.onmessage = async ({ data }: MessageEvent<(RequestData | ModelRequest) & { id: number; tier: number }>) => {
    const { id, tier } = data;
    try {
      const port = self as Pick<MessagePort, 'postMessage'>;
      if ('models' in data) {
        const parts = await prepareModels(data.models, data.ids, tier);
        const transfers = parts.batches.flatMap((b) => [
          b.xyz.buffer,
          b.st.buffer,
          b.indices.buffer,
          b.owners.buffer,
          b.spatial.bounds.buffer,
          b.spatial.nodes.buffer,
          b.spatial.faces.buffer,
        ]);
        port.postMessage({ id, parts }, transfers);
        return;
      }
      const { layers, cut, payload, contacts } = data;
      let parts;
      if (layers) {
        // Keep only the current neighbourhood. Moving the height slider
        // does not require another structured clone of every wall.
        retained = new Map(layers.map(([key, part]) => [key, part ?? (retained.get(key) as Layer)]));
        parts = slice([...retained.values()], cut);
      } else {
        parts = await prepare(payload, tier, contacts, data.scenery);
      }

      // ATX2 batches share their backing buffer. Transfer it just once.
      const transfers: Set<Transferable> = new Set();
      for (const part of parts) {
        if (part.st) transfers.add(part.st.buffer);
        for (const attr of [part.xyz, part.indices, ...Object.values(part.spatial)]) transfers.add(attr.buffer);
      }

      port.postMessage({ id, parts }, [...transfers]);
    } catch {
      self.postMessage({ id, error: true });
    }
  };
  // The WASM module uses top-level await. Messages dispatched before the
  // handler above is registered can otherwise disappear during startup.
  self.postMessage('ready');
}

export function createRoomLoader(tier: number, signal: AbortSignal) {
  let worker: Worker | null;
  let next = 0;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  let started: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });

  let retained: Set<number> = new Set();

  const jobs: Map<number, { resolve: (parts: Result) => void; reject: (reason: Error) => void }> = new Map();

  function close() {
    clearTimeout(startupTimer);
    worker?.terminate();
    worker = null;
    started();
    for (const { reject } of jobs.values()) reject(new Error('Room worker stopped'));
    jobs.clear();
  }

  try {
    signal.throwIfAborted();
    worker = new Worker(new URL('./room-worker.js', import.meta.url), { type: 'module' });
    // A stalled module download may never dispatch an error. Only bound
    // startup, not decoding of a large room or container pack.
    startupTimer = setTimeout(close, 15000);
    signal.addEventListener('abort', close, { once: true });
    worker.onmessage = ({ data }: MessageEvent<Reply | 'ready'>) => {
      if (data === 'ready') {
        clearTimeout(startupTimer);
        return started();
      }
      const { id, parts, error } = data;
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

  async function run(params: RequestData | ModelRequest, fallback: () => Result | Promise<Result>): Promise<Result> {
    await ready;
    signal.throwIfAborted();
    if (!worker) return fallback();
    const id = ++next;
    try {
      return await new Promise((resolve, reject) => {
        jobs.set(id, { resolve, reject });
        // Keep the compressed payload until the worker has started successfully.
        // The Promise executor runs synchronously after the worker check.
        (worker as Worker).postMessage({ id, tier, ...params });
      });
    } catch (e) {
      jobs.delete(id);
      if (worker || signal.aborted) throw e;

      return fallback();
    }
  }

  async function batches(params: RequestData, fallback: () => Batch[] | Promise<Batch[]>) {
    const result = await run(params, fallback);
    if (!Array.isArray(result)) throw Error('Expected room batches');
    return result;
  }

  return {
    async models(this: void, bytes: ArrayBuffer, ids: ReadonlySet<number>) {
      const result = await run({ models: bytes, ids }, () => prepareModels(bytes, ids, tier));
      if (Array.isArray(result)) throw Error('Expected container models');
      return result;
    },
    scenery(payload: ArrayBuffer, scenery: SceneryLayer) {
      return batches({ payload, scenery }, () => prepare(payload, tier, undefined, scenery));
    },
    decode(payload: ArrayBuffer, contacts?: number[][]) {
      return batches(contacts ? { payload, contacts } : { payload }, () => prepare(payload, tier, contacts));
    },

    section(parts: Layer[], cut: number) {
      const layers: Entry[] = parts.map((p) => [p.id, retained.has(p.id) ? null : p]);
      retained = new Set(parts.map((p) => p.id));

      return batches({ layers, cut }, () => slice(parts, cut));
    },
  };
}
