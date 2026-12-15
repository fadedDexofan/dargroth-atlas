import { entry, required } from './entry.js';

export function rooms(
  buffer: ArrayBuffer,
  tier: number,
  add: (xyz: Int16Array | Float32Array, indices: Uint16Array, kind: number) => void,
) {
  const bytes = new DataView(buffer);
  const precise = bytes.getUint32(0) === 0x41545832;
  if ((!precise && bytes.getUint32(0) !== 0x41545831) || bytes.getUint32(4, true) !== tier) throw Error('ATX');
  let pos = 8;
  while (pos < buffer.byteLength) {
    const kind = bytes.getInt16(pos + 4, true),
      n = bytes.getUint16(pos + 6, true),
      m = bytes.getUint32(pos + 8, true);
    pos += 12;
    const Coord = precise ? Float32Array : Int16Array;
    const verts = new Coord(buffer, pos, n * 3);
    pos += verts.byteLength;
    const indices = new Uint16Array(buffer, pos, m * 3);
    pos += indices.byteLength;
    if (precise) pos += (m % 2) * 2; // align the next float32 batch
    const xyz = precise ? verts : new Float32Array(verts.length);
    if (!precise) {
      for (let i = 0; i < verts.length; i++) xyz[i] = required(verts[i]) * 0.02;
    }

    add(xyz, indices, kind);
  }
}

// World tiles carry a shared vertex buffer, original triangles and an optional
// distant draw range. Ray queries always use the full-resolution triangles.
export type Material = { st: Float32Array; surface: number; small: number; count: number; lod: number };

export function worldRoom(
  buffer: ArrayBuffer,
  tier: number,
  add: (xyz: Float32Array, indices: Uint16Array, kind: number, material: Material) => void,
  contacts: number[][] = [],
) {
  let next = 0;
  const data = new DataView(buffer);
  if (data.getUint32(0) !== 0x41545731 || data.getUint32(4, true) !== tier) throw Error('Invalid world tile');
  let pos = 8;
  while (pos < buffer.byteLength) {
    const surface = data.getUint16(pos, true),
      kind = data.getUint8(pos + 2),
      small = data.getUint8(pos + 3);
    const n = data.getUint32(pos + 4, true),
      count = data.getUint32(pos + 8, true),
      lod = data.getUint32(pos + 12, true);
    const x = data.getFloat32(pos + 16, true),
      y = data.getFloat32(pos + 20, true),
      z = data.getFloat32(pos + 24, true);
    const u = data.getFloat32(pos + 28, true),
      v = data.getFloat32(pos + 32, true),
      step = data.getFloat32(pos + 36, true),
      unit = data.getFloat32(pos + 40, true);
    pos += 44;
    if (
      !n ||
      n > 65535 ||
      !count ||
      count % 3 ||
      lod % 3 ||
      lod > count ||
      kind > 12 ||
      small > 1 ||
      pos + 10 * n + 2 * (count + lod) > buffer.byteLength ||
      ![x, y, z, u, v, step, unit].every(Number.isFinite) ||
      step <= 0 ||
      unit <= 0
    )
      throw Error('Invalid world batch');
    const xyz = new Float32Array(n * 3),
      st = new Float32Array(n * 2);
    // Each vertex packs five little-endian signed words (XYZ, UV).
    for (let i = 0, offset = pos; i < n; i++, offset += 10) {
      xyz[i * 3] = x + step * data.getInt16(offset, true);
      xyz[i * 3 + 1] = y + step * data.getInt16(offset + 2, true);
      xyz[i * 3 + 2] = z + step * data.getInt16(offset + 4, true);
      st[i * 2] = u + unit * data.getInt16(offset + 6, true);
      st[i * 2 + 1] = v + unit * data.getInt16(offset + 8, true);
    }

    // Rigged bodies are absent from static scenery. The offline contact pass
    // records the first surface under each loose model, in millimetres.
    // Apply once before picking, section cuts and both detail levels share xyz.
    let end = 0;
    while (next < contacts.length) {
      const [offset, start, length, material, mm] = entry(contacts, next);
      if (offset !== pos - 44) break;
      next++;
      if (
        start === undefined ||
        length === undefined ||
        mm === undefined ||
        !Number.isInteger(start) ||
        !Number.isInteger(length) ||
        start < end ||
        length < 1 ||
        start + length > n ||
        material !== surface ||
        !Number.isInteger(mm) ||
        mm < 1 ||
        mm > 1250
      )
        throw Error('Invalid model contact');
      end = start + length;
      for (let i = start; i < end; i++) xyz[3 * i + 1] = required(xyz[3 * i + 1]) - mm / 1000;
    }

    pos += 10 * n;
    const indices = new Uint16Array(buffer, pos, count + lod);
    for (let i = 0; i < indices.length; i++) if (required(indices[i]) >= n) throw Error('Invalid world index');
    pos += indices.byteLength;
    add(xyz, indices, kind, { st, surface, small, count, lod });
  }

  if (next !== contacts.length) throw Error('Unmatched model contact');
}
