# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "meshoptimizer==0.2.30a0"]
# ///
"""Pack distant ATX1 scenery from the published ATW1 world tiles."""

import argparse
import gzip
import hashlib
import json
import re
import struct
from collections import defaultdict
from pathlib import Path

import meshoptimizer
import numpy as np

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
HEADER = struct.Struct('<HBBIII7f')
# Leave the floor, stairs and their shared edges in the original distant
# range. The much denser walls, caves and props have separate face budgets.
BUDGET = {0: 111000, 1: 137000, 3: 6000, 4: 23000, 5: 18000, 6: 35000, 11: 10000}


def batches(folder, tier, row, contacts):
    key, _, _, size, *_ = row
    if not re.fullmatch('[0-9a-f]{64}', key):
        raise ValueError('Invalid tile ID')
    blob = (folder / (key + '.bin')).read_bytes()
    if len(blob) != size or hashlib.sha256(blob).hexdigest() != key:
        raise ValueError(f'Corrupt tile {key}')
    data = gzip.decompress(blob)
    if data[:8] != struct.pack('<4sI', b'ATW1', tier):
        raise ValueError(f'Unexpected tile header {key}')
    offset = 8
    spans = iter(contacts.get(key, []))
    span = next(spans, None)
    while offset < len(data):
        mat, kind, small, n, full, low, *origin, step, _ = HEADER.unpack_from(data, offset)
        cursor = offset + HEADER.size
        end = cursor + 10 * n + 2 * (full + low)
        if not (
            0 < n <= 65535
            and 0 <= low <= full
            and full
            and not (full % 3 or low % 3)
            and (kind == 2 or kind in BUDGET)
            and small <= 1
            and end <= len(data)
            and step > 0
        ):
            raise ValueError(f'Bad batch in {key}')
        vertices = np.ndarray((n, 5), '<i2', data, cursor)[:, :3] * np.float32(step)
        vertices += np.asarray(origin[:3], dtype='f4')
        start = 0
        while span and span[0] == offset:
            _, i, length, surface, mm, *_ = span
            if not (surface == mat and start <= i < i + length <= n and 0 < mm <= 1250):
                raise ValueError('Bad contact')
            start = i + length
            vertices[i:start, 1] -= mm / 1000
            span = next(spans, None)
        offset = end
        if small:
            continue
        count = low or full
        faces = np.ndarray((count // 3, 3), '<u2', data, end - count * 2)
        if faces.max() >= n or not np.isfinite(vertices).all():
            raise ValueError(f'Bad world coordinates in {key}')
        # Some source items are stored hundreds of kilometres below the scene.
        if np.max(np.abs(vertices)) > 650:
            if np.any(np.all(np.abs(vertices) <= 650, axis=1)):
                raise ValueError('Batch spans the coordinate limit')
            continue
        yield kind, vertices, faces
    if span or offset != len(data):
        raise ValueError(f'Incomplete tile {key}')


def clean_faces(points, faces):
    """Keep the first winding for each two-sided triangle, including after edge collapses."""
    a, b, c = points[faces].transpose(1, 0, 2)
    faces = faces[np.any(np.cross(b - a, c - a), axis=1)]
    # Treat each sorted triplet as an opaque key, avoiding integer overflow
    # on cave meshes with millions of different vertex IDs.
    keys = np.ascontiguousarray(np.sort(faces, axis=1), dtype='<u4').view('V12').ravel()
    return faces[np.sort(np.unique(keys, return_index=True)[1])]


def reduce_mesh(parts, kind):
    # Weld using absolute coordinates before splitting into ATX1 batches.
    # Values are in units of 2 cm, independent of the source tile's origin.
    grid = 8 if kind == 1 else 1
    triangles = np.concatenate(parts)
    xyz = (np.rint(triangles.reshape(-1, 3) * (50 / grid)) * grid).astype(np.int32)
    key = (xyz[:, 0].astype(np.int64) << 32) + (xyz[:, 1] << 16) + xyz[:, 2]
    _, indices, inverse = np.unique(key, return_index=True, return_inverse=True)
    points = xyz[indices]
    faces = inverse.reshape(-1, 3)
    a, b, c = faces.T
    faces = faces[(a != b) & (a != c) & (b != c)]
    faces = clean_faces(points, faces)
    if kind == 2:
        return points, faces
    indices = faces.astype('u4').ravel()
    vertices = points.astype('f4') / 50
    limit = BUDGET[kind] * 3
    if len(indices) > limit:
        result = np.empty_like(indices)
        # Simplify each material across the entire tier. Independent per-tile
        # collapses would split shared edges along the 16 m streaming grid.
        count = meshoptimizer.simplify(
            result,
            indices,
            vertices,
            target_index_count=limit,
            target_error=0.45,
            options=meshoptimizer.SIMPLIFY_PRUNE | meshoptimizer.SIMPLIFY_ERROR_ABSOLUTE,
        )
        if count > limit:
            count = meshoptimizer.simplify_sloppy(
                result, indices, vertices, target_index_count=limit, target_error=0.02
            )
        faces = clean_faces(points, result[:count].reshape(-1, 3))
    return points, faces


def emit(raw, kind, points, faces):
    for start in range(0, len(faces), 80000):
        chunk = faces[start : start + 80000]
        ids, local = np.unique(chunk.ravel(), return_inverse=True)
        if len(ids) > 65535:
            mid = len(chunk) // 2
            emit(raw, kind, points, chunk[:mid])
            emit(raw, kind, points, chunk[mid:])
            continue
        raw.extend(struct.pack('<ihHI', 0, kind, len(ids), len(chunk)))
        raw.extend(points[ids].astype('<i2').tobytes())
        raw.extend(local.astype('<u2').tobytes())


def build(index, tier):
    parts = defaultdict(list)
    for row in index['tiers'][tier - 1]:
        for kind, vertices, faces in batches(DATA / 'world', tier, row, index['contacts']):
            parts[kind].append(vertices[faces])
    raw = bytearray(struct.pack('<4sI', b'ATX1', tier))
    total = 0
    for kind in sorted(parts):
        source = parts.pop(kind)
        points, faces = reduce_mesh(source, kind)
        total += len(faces)
        print(tier, kind, sum(map(len, source)), len(faces), flush=True)
        emit(raw, kind, points, faces)
    result = gzip.compress(raw, compresslevel=6, mtime=0)
    print('tier', tier, 'triangles', total, 'bytes', len(result), flush=True)
    if total > 400000 or len(result) > 3500000:
        raise ValueError('Overview exceeds the distant rendering budget')
    (DATA / f'overview-{tier}.bin').write_bytes(result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tiers', type=int, nargs='*')
    args = parser.parse_args()
    index = json.loads((DATA / 'world/index.json').read_bytes())
    if index['version'] != 1 or len(index['tiers']) != 4:
        parser.error('Expected four ATW1 world tiers')
    for tier in args.tiers or range(1, 5):
        if tier not in range(1, 5):
            parser.error('Invalid tier')
        build(index, tier)
