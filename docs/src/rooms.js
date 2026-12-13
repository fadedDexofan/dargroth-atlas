export function rooms(buffer, tier, add) {
  const bytes = new DataView(buffer);
  const precise = bytes.getUint32(0) === 0x41545832;
  if ((!precise && bytes.getUint32(0) !== 0x41545831) || bytes.getUint32(4, true) !== tier)
    throw Error('ATX');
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
      for (let i = 0; i < verts.length; i++) xyz[i] = verts[i] * 0.02;
    }

    add(xyz, indices, kind);
  }
}
