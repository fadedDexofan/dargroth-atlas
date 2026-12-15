# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3"]
# ///
"""Build visual ground where the exported world omits Unity Terrain.

Use only near-level, active navigation faces. Preserve every cut made by the
navigation export and subtract original ground triangles. These patches
are recessed rendering surfaces, never a replacement collision mesh.
"""

import argparse
import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
import shapely as sh

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
HEADER = struct.Struct('<HBBIII7f')


def walkable(tier):
    geo = json.loads((DATA / f'geometry-{tier}.json').read_bytes())
    survey = json.loads((DATA / f'survey-{tier}.json').read_bytes())
    if set(geo['terrainMask']).intersection(geo['serviceFaces']):
        raise ValueError('Service surface is in the navigation mask')
    polygons = []
    for i in geo['terrainMask']:
        y, _, *xy = geo['data'][i]
        key = str(i)
        if key in survey['clip']:
            faces = np.array(survey['clip'][key]).reshape(-1, 3, 3)
        else:
            p = np.array(xy).reshape(-1, 2)
            h = survey['slopes'].get(key, [y] * len(p))
            verts = np.column_stack((p, h))
            faces = [verts[[0, j - 1, j]] for j in range(2, len(p))]
        # Keep depressions close to the main deck. These three tier II
        # exceptions were empty throughout a separate 10 cm scene survey.
        low, high, grade = -40, 42, 0.15
        if tier == 2:
            low, high, grade = {
                1896: (-63, 42, 0.23),
                11138: (-40, 47, 0.15),
                7594: (-40, 42, 0.17),
            }.get(i, (low, high, grade))
        elif tier == 3 and i == 4435:
            # Every sampled point on this face is missing, including two
            # narrow edge triangles that close the 17 cm lip of the path.
            grade = 1.42
        elif tier == 4 and i in (637, 1047, 1088, 1094, 1536, 1558, 1719, 3307, 3705, 5179, 6270):
            # Keep the slopes along AREA_Exit behind the blocked gate.
            # The native tiles 298513, 298761 and 298707 stop at X 69.634.
            # These adjoining navigation faces have no exported floor west
            # of that line. Preserve their cutout at X 69.4 Z 153.95.
            grade = 1.0
        elif tier == 4 and i in (788, 1539):
            # Preserve the uncertain cave lips alongside the deeper drop.
            low, grade = -10, 0.10
        for tri in faces:
            heights = tri[:, 2]
            if heights.min() < low or heights.max() > high:
                continue
            normal = np.cross(tri[1] - tri[0], tri[2] - tri[0])
            if normal[2] and np.hypot(normal[0], normal[1]) <= abs(normal[2]) * grade:
                polygons.append(tri)
    return np.asarray(polygons) / 100


def world_faces(index, tier, kinds, *, materials=None):
    for key, _, _, size, *_ in index['tiers'][tier - 1]:
        blob = (DATA / 'world' / (key + '.bin')).read_bytes()
        if len(blob) != size or hashlib.sha256(blob).hexdigest() != key:
            raise ValueError(f'Invalid tile: {key}')
        data = gzip.decompress(blob)
        if data[:8] != struct.pack('<4sI', b'ATW1', tier):
            raise ValueError('Incorrect tier')
        offset = 8
        spans = index['contacts'].get(key, [])
        while offset < len(data):
            mat, kind, small, n, count, lod, x, y, z, _, _, scale, _ = HEADER.unpack_from(data, offset)
            start = offset + HEADER.size
            end = start + 10 * n
            previous = offset
            offset = end + 2 * (count + lod)
            if small or (kinds and kind not in kinds) or (materials and mat not in materials):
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


def exit_seams(tri):
    # West edge of Floor_002ATLCells 298513 / 298761 / 298707 in both
    # ATW1 detail levels. Join only existing terrain edges to these tiles.
    x, y, start = 69.6337890625, -0.0498046875, 150.283203125
    seams = []
    for face in tri[(tri[:, :, 0] == x).sum(axis=1) == 2]:
        a, b = face[face[:, 0] == x].astype(float)
        if min(a[2], b[2]) < start or max(a[2], b[2]) > start + 12:
            continue
        c, d = (x, y, a[2]), (x, y, b[2])
        if (a[1] - y) * (b[1] - y) < 0:
            # Crossing the tile plane splits the strip into two wedges.
            z = a[2] + (b[2] - a[2]) * (y - a[1]) / (b[1] - a[1])
            seams.extend([(a, c, (x, y, z)), (b, d, (x, y, z))])
        else:
            if a[1] != y:
                seams.append((a, c, b))
            if b[1] != y:
                seams.append((b, c, d))
    return np.concatenate((tri, np.asarray(seams, dtype='<f4'))) if seams else tri


def encode(tier, tri):
    raw = bytearray(struct.pack('<4sI', b'ATX2', tier))
    ab = tri[:, 1] - tri[:, 0]
    ac = tri[:, 2] - tri[:, 0]
    tri = tri[np.abs(ab[:, 0] * ac[:, 2] - ab[:, 2] * ac[:, 0]) > 1e-7]
    if tier == 4:
        tri = exit_seams(tri)
    cells = np.floor(tri[:, :, [0, 2]].mean(axis=1) / 64).astype(int)
    key = cells[:, 0] * 4096 + cells[:, 1]
    for token in np.unique(key):
        coords = tri[key == token]
        xyz, ids = np.unique(coords.reshape(-1, 3), axis=0, return_inverse=True)
        raw.extend(struct.pack('<ihHI', 0, 2, len(xyz), len(coords)))
        raw.extend(xyz.astype('<f4').tobytes())
        raw.extend(ids.astype('<u2').tobytes())
        if len(coords) % 2:
            raw.extend(b'\0\0')
    print('batches', len(np.unique(key)), flush=True)
    return gzip.compress(raw, compresslevel=6, mtime=0), len(tri)


def assemble(tier, source):
    nav = walkable(tier)
    polygons = sh.polygons(nav[:, :, :2])
    missing = polygons.copy()
    # Preserve the hand-checked tier I camp and its two web recesses.
    if tier == 1:
        camp = sh.union_all(
            [
                sh.box(109.5, 238.5, 117.5, 242.5),
                sh.box(105.5, 242.5, 117.5, 246.5),
                sh.box(97.5, 246.5, 117.5, 258.5),
            ]
        )
        missing = sh.difference(missing, camp)
    pieces = sh.get_parts(source)
    left, right = sh.STRtree(pieces).query(missing, predicate='intersects')
    # A navigation triangle can span several independent floor panels.
    for i, j in zip(left, right, strict=True):
        missing[i] = missing[i].difference(pieces[j])
    parts, owners = sh.get_parts(missing, return_index=True)
    valid = sh.area(parts) >= 0.01
    owners = owners[valid]
    patch = parts[valid]
    faces, parent = sh.get_parts(sh.constrained_delaunay_triangles(patch), return_index=True)
    coords = sh.get_coordinates(faces).reshape(-1, 4, 2)[:, :3]
    # Recover the original gradient following every cut. The navigation
    # clearance is 11 cm. Recess the visual surface another 3.5 cm.
    a, b, c = nav[owners[parent]].transpose(1, 0, 2)
    n = np.cross(b - a, c - a)
    heights = (
        a[:, None, 2]
        - np.sum((coords - a[:, None, :2]) * n[:, None, :2], axis=2) / n[:, None, 2]
        - 0.145
    )
    tri = np.stack((coords[:, :, 0], heights, coords[:, :, 1]), axis=2).astype('<f4')
    data, count = encode(tier, tri)
    print(
        tier,
        'walkable',
        sh.area(polygons).sum(),
        'missing',
        sh.area(missing).sum(),
        'added',
        sh.area(patch).sum(),
        'triangles',
        count,
        'bytes',
        len(data),
        flush=True,
    )
    (DATA / f'terrain-{tier}.bin').write_bytes(data)


def build(index, tier):
    source = sh.union_all(sh.polygons(np.concatenate(list(ground(index, tier)))))
    assemble(tier, source)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tiers', nargs='*', type=int)
    args = parser.parse_args()
    world = json.loads((DATA / 'world/index.json').read_bytes())
    for tier in args.tiers or range(1, 5):
        if tier not in range(1, 5):
            parser.error('Expected tier 1–4')
        build(world, tier)
