import type { Material } from './rooms.js';
import { rooms, worldRoom } from './rooms.js';
import { buildIndex } from './scene-index.js';
import { sectionCaps } from './sections.js';

type Positions = Float32Array | Int16Array;
export type Batch = Partial<Material> & {
  xyz: Positions;
  indices: Uint16Array | Uint32Array;
  kind: number;
  spatial: ReturnType<typeof buildIndex>;
};
type Layer = Parameters<typeof sectionCaps>[0][number] & { id: number };
type Entry = [id: number, part: Layer | null];
type RequestData =
  | { payload: ArrayBuffer; contacts?: number[][]; layers?: never; cut?: never }
  | { layers: Entry[]; cut: number; payload?: never; contacts?: never };
type Reply = { id: number; parts: Batch[]; error?: never } | { id: number; error: true; parts?: never };
type Add = (xyz: Positions, indices: Uint16Array, kind: number, extra?: Material) => void;

async function prepare(payload: ArrayBuffer, tier: number, contacts: number[][] | undefined) {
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
      const full = extra ? indices.subarray(0, extra.count) : indices;
      parts.push({ xyz, indices, kind, ...extra, spatial: buildIndex(xyz, full) });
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
  self.onmessage = async ({
    data: { id, payload, tier, contacts, layers, cut },
  }: MessageEvent<RequestData & { id: number; tier: number }>) => {
    try {
      let parts;
      if (layers) {
        // Keep only the current neighbourhood. Moving the height slider
        // does not require another structured clone of every wall.
        retained = new Map(layers.map(([key, part]) => [key, part ?? (retained.get(key) as Layer)]));
        parts = slice([...retained.values()], cut);
      } else {
        parts = await prepare(payload, tier, contacts);
      }

      // ATX2 batches share their backing buffer. Transfer it just once.
      const transfers: Set<Transferable> = new Set();
      for (const part of parts) {
        if (part.st) transfers.add(part.st.buffer);
        for (const attr of [part.xyz, part.indices, ...Object.values(part.spatial)])
          transfers.add(attr.buffer);
      }

      (self as Pick<MessagePort, 'postMessage'>).postMessage({ id, parts }, [...transfers]);
    } catch {
      self.postMessage({ id, error: true });
    }
  };
}

export function createRoomLoader(tier: number, signal: AbortSignal) {
  let worker: Worker | null;
  let next = 0;

  let retained: Set<number> = new Set();

  const jobs: Map<number, { resolve: (parts: Batch[]) => void; reject: (reason: Error) => void }> =
    new Map();

  function close() {
    worker?.terminate();
    worker = null;
    for (const { reject } of jobs.values()) reject(new Error('Room worker stopped'));
    jobs.clear();
  }

  try {
    worker = new Worker(new URL('./room-worker.js', import.meta.url), { type: 'module' });
    signal.addEventListener('abort', close, { once: true });
    worker.onmessage = ({ data: { id, parts, error } }: MessageEvent<Reply>) => {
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

  async function run(
    params: RequestData,
    fallback: () => Batch[] | Promise<Batch[]>,
  ): Promise<Batch[]> {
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

  return {
    decode(payload: ArrayBuffer, contacts?: number[][]) {
      return run({ payload, contacts }, () => prepare(payload, tier, contacts));
    },

    section(parts: Layer[], cut: number) {
      const layers: Entry[] = parts.map((p) => [p.id, retained.has(p.id) ? null : p]);
      retained = new Set(parts.map((p) => p.id));

      return run({ layers, cut }, () => slice(parts, cut));
    },
  };
}
