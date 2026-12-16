"""Read the active navigation survey and the original mesh batches."""

import gzip
import hashlib
import struct
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
HEADER = struct.Struct('<HBBIII7f')


def survey_faces(geo, survey, i):
    y, _, *xy = geo['data'][i]
    key = str(i)
    if key in survey['clip']:
        faces = np.array(survey['clip'][key]).reshape(-1, 3, 3)
    else:
        p = np.array(xy).reshape(-1, 2)
        h = survey['slopes'].get(key, [y] * len(p))
        verts = np.column_stack((p, h))
        faces = [verts[[0, j - 1, j]] for j in range(2, len(p))]
    return faces


def world_faces(index, tier, kinds, *, materials=None, small=False, bounds=None):
    """Select base geometry by default, detail with small=True or both with None."""
    for key, left, top, size, span, border in index['tiers'][tier - 1]:
        if bounds:
            x0, z0, x1, z1 = bounds
            if (
                left + span + border < x0
                or top + span + border < z0
                or left - border > x1
                or top - border > z1
            ):
                continue
        blob = (DATA / 'world' / (key + '.bin')).read_bytes()
        if len(blob) != size or hashlib.sha256(blob).hexdigest() != key:
            raise ValueError(f'Invalid tile: {key}')
        data = gzip.decompress(blob)
        if data[:8] != struct.pack('<4sI', b'ATW1', tier):
            raise ValueError('Incorrect tier')
        offset = 8
        spans = index['contacts'].get(key, [])
        while offset < len(data):
            mat, kind, detail, n, count, lod, x, y, z, _, _, scale, _ = HEADER.unpack_from(data, offset)
            start = offset + HEADER.size
            end = start + 10 * n
            previous = offset
            offset = end + 2 * (count + lod)
            if (
                (small is not None and detail != small)
                or (kinds and kind not in kinds)
                or (materials and mat not in materials)
            ):
                continue
            verts = np.ndarray((n, 5), '<i2', data, start)[:, :3] * np.float32(scale)
            verts += np.array([x, y, z], dtype='f4')
            for at, first, length, surface, mm, *_ in spans:
                if at == previous:
                    if surface != mat:
                        raise ValueError('Invalid contact material')
                    verts[first : first + length, 1] -= mm / 1000
            ids = np.ndarray((count // 3, 3), '<u2', data, end)
            yield verts, ids


def ground(index, tier, *, floors_only=False):
    for verts, ids in world_faces(index, tier, {2} if floors_only else None):
        # Do not treat the top of a loose item as the room floor.
        ids = ids[(np.abs(verts[:, 1]) <= 0.08)[ids].all(axis=1)]
        if len(ids):
            tri = verts[:, [0, 2]][ids]
            ab = tri[:, 1] - tri[:, 0]
            ac = tri[:, 2] - tri[:, 0]
            substantial = np.abs(ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0]) > 0.01
            if substantial.any():
                yield tri[substantial]


def read_terrain(folder, tier, *, measured_only=False):
    """Read shipped ATX2 triangles; kind 1 is measured rock, kind 2 is path backing."""
    data = gzip.decompress((folder / f'terrain-{tier}.bin').read_bytes())
    if data[:8] != struct.pack('<4sI', b'ATX2', tier):
        raise ValueError(f'Unexpected terrain header on tier {tier}')
    offset = 8
    groups = []
    while offset < len(data):
        owner, kind, n, count = struct.unpack_from('<ihHI', data, offset)
        if owner or kind not in (1, 2) or not n or not count:
            raise ValueError('Unexpected ATX2 batch')
        offset += 12
        vertices = np.frombuffer(data, '<f4', n * 3, offset).reshape(-1, 3)
        offset += n * 12
        indices = np.frombuffer(data, '<u2', count * 3, offset).reshape(-1, 3)
        offset += count * 6 + 2 * (count % 2)
        if not np.isfinite(vertices).all() or indices.max() >= n:
            raise ValueError('Invalid ATX2 mesh')
        if not measured_only or kind == 1:
            groups.append(vertices[indices])
    if offset != len(data) or not groups:
        raise ValueError('Incomplete ATX2 terrain')
    return np.concatenate(groups).astype(float)
