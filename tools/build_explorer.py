# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3"]
# ///
"""Build coarse, anonymous room surfaces from local paired exports (not Unity assets)."""

import argparse
import gzip
import json
import re
import struct
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation
from build_survey import ASSEMBLY, ROOT

# Inactive variants, particle cards, transparent decals and moving parts
# would otherwise paint over openings or create floating walls.
SKIP = re.compile(
    'web_|navmesh|decal|effect|trigger|particle|collider|shadow|fog|waterfall|smoke|invisible|blood|lightshaft|booksfor|(^|_)door($|_)|steelgate|safedoor|toggle_|monster|spider|skeleton|cloth|glow|flame',
    re.I,
)
MATERIALS = [
    re.compile(x, re.I)
    for x in [
        'rock|cave|cliff|rubble|boulder',
        'floor|stairs?|step|ground|road|paving|platform|path',
        'column|pillar|plinth|border|arch|ledge|frame|cornice|capital',
        'wood|plank|table|shel|bench|chair|cupboard|box|barrel|chest|book|crate|ladder|cabinet|rack|bridge',
        'metal|grill|gate|rail|chain|fence|pipe|lever|steel|iron|mechanism|torch',
        'statue|monument|altar|sculpt|sarcoph|obelisk|idol|throne',
    ]
]


@lru_cache(None)
def material(name):
    if re.search('statue|sculpt|idol', name, re.I):
        return 6
    if SKIP.search(name):
        return -1
    return next((k for k, p in enumerate(MATERIALS, 1) if p.search(name)), 0)


def surfaces(folder, n, *, precise=False):
    scene = {}
    objects = {}
    with ZipFile(folder / f'tier-{n}-index.zip') as z:
        report = json.loads(z.read('report.json'))
        assert report['assembly'] == ASSEMBLY and report['level'] == n + 1
        x0, z0 = report['origin']
        assert np.allclose(
            [x0, z0], json.loads((ROOT / 'places.json').read_text())['origins'][n - 1]
        )
        with z.open(f'scene-{n + 1}.jsonl') as f:
            next(f)
            for tid, parent, go, name, on, v, _ in map(json.loads, f):
                scene[tid] = (parent, on, v)
                objects[go] = (tid, material(name))

    @lru_cache(None)
    def active(t):
        return not t or (scene[t][1] and active(scene[t][0]))

    @lru_cache(None)
    def world(t):
        if not t:
            return np.array(
                [[1, 0, 0, -x0], [0, 1, 0, 0], [0, 0, -1, z0], [0, 0, 0, 1]]
            )
        parent, _, v = scene[t]
        m = np.eye(4)
        m[:3, :3] = Rotation.from_quat(v[:4]).as_matrix() * v[7:]
        m[:3, 3] = v[4:7]
        return world(parent) @ m

    with ZipFile(folder / f'tier-{n}-geometry.zip') as z:
        details = json.loads(z.read('report.json'))
        if details['scene'] != f'level{n + 1}' or not details['visual']:
            raise ValueError('Need matching visual export')
        for mid, _, _, _, nv, stride, parts, instances in json.loads(
            z.read('meshes.json')
        ):
            keep = []
            for go, kind, *args in instances:
                if kind != 'render':
                    continue
                tid, k = objects[go]
                if k >= 0 and active(tid):
                    keep.append((tid, k, *args))
            if not keep:
                continue
            raw = z.read(f'mesh/{mid}.bin')
            verts = np.frombuffer(raw, '<f4', 3 * nv).reshape(-1, 3)
            faces = np.frombuffer(raw, f'<u{stride}', offset=nv * 12).reshape(-1, 3)
            ranges = {j: slice(o, o + c) for j, o, c in parts}
            batches = {}
            for tid, k, first, count, root in keep:
                if count:
                    for j in range(first, first + count):
                        if j in ranges:
                            batches.setdefault((root, k), []).append(faces[ranges[j]])
                else:
                    batches[(tid, k)] = [faces]
            for (tid, k), rows in batches.items():
                m = world(tid)
                f = rows[0] if len(rows) == 1 else np.concatenate(rows)
                # Project and cluster at material-dependent resolution. Discard UVs,
                # textures, per-object identity, topology, normals and internal seams.
                v = verts @ m[:3, :3].T + m[:3, 3]
                if precise:
                    yield k, v[f].astype("<f4")
                    continue
                step = [0.16, 0.54, 0.08, 0.125, 0.115, 0.12, 0.16][k]
                snapped = np.rint(v / step) * step
                snapped[:, 1] = (
                    np.rint(v[:, 1] / min(0.065, step)) * min(0.065, step)
                    if k != 1
                    else snapped[:, 1]
                )
                triangles = snapped[f]
                a, b, c = triangles.transpose(1, 0, 2)
                area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
                valid = (area > [0.006, 0.16, 0.005, 0.006, 0.006, 0.006, 0.008][k]) & (
                    area < 650
                )
                if valid.any():
                    yield k, triangles[valid].astype('f4')


def build(folder, n):
    piles = [[] for _ in range(7)]
    for k, tri in surfaces(folder, n):
        piles[k].append(tri)
    # Material and spatial cells give the browser bounded batches for culling.
    g = json.loads((ROOT / f'geometry-{n}.json').read_text())
    nav = np.array(
        [
            (x * 0.01, y * 0.01, z * 0.01)
            for j in g['terrainMask']
            for y, _, *xy in [g['data'][j]]
            for x, z in zip(xy[::2], xy[1::2])
        ]
    )
    tree = cKDTree(nav)
    cells = {}
    for k, pile in enumerate(piles):
        if not pile:
            continue
        tri = np.concatenate(pile)
        pile.clear()
        centers = tri.mean(axis=1)
        ok = (abs(centers[:, 1]) < 45) & (np.abs(centers[:, [0, 2]] - 140) < 183).all(
            axis=1
        )
        if k == 1:
            ok &= tree.query(centers, distance_upper_bound=5.2, workers=2)[0] < 5.2
        key = np.floor(centers[ok, 0] / 16) * 100 + np.floor(centers[ok, 2] / 16)
        order = np.argsort(key, kind='stable')
        tri = tri[ok][order]
        key = key[order]
        for part in np.split(np.arange(len(key)), np.flatnonzero(np.diff(key)) + 1):
            if len(part):
                cells.setdefault(int(key[part[0]]), []).append((k, tri[part]))
        print(n, k, len(tri), flush=True)
    total = 0
    blocks = {}
    for key, parts in sorted(cells.items()):
        x, z = divmod(key, 100)
        if z > 50:
            x += 1
            z -= 100
        # Group neighbouring cells. Each stream can be loaded independently.
        block = (x // 4, z // 4)
        out = blocks.setdefault(block, bytearray())
        # 2 cm grid, packed unsigned for fast lexicographic vertex welding.
        for k, tri in parts:
            coords = np.rint(tri.reshape(-1, 3) * 50).astype('i4')
            if abs(coords).max() > 32767:
                raise ValueError('coordinate overflow')
            code = (coords.astype('int64') + 32768) @ [1 << 32, 1 << 16, 1]
            _, ids, indices = np.unique(code, return_index=True, return_inverse=True)
            if len(ids) > 65535:
                raise ValueError('cell overflow')
            verts = coords[ids].astype('<i2')
            faces = np.unique(np.sort(indices.reshape(-1, 3), axis=1), axis=0).astype(
                '<u2'
            )
            out += (
                struct.pack('<ihHI', key, k, len(ids), len(faces))
                + verts.tobytes()
                + faces.tobytes()
            )
            total += len(faces)
    manifest = []
    for (x, z), out in blocks.items():
        # Keep the public atlas reproducible. These cells use survey geometry
        # and the existing relief instead of an extra room stream.
        if (n, x, z) in {(1, 0, 0), (2, 2, 3)}:
            manifest.append(['relief', x * 64, z * 64, 0])
            continue
        data = gzip.compress(
            b'ATX1' + struct.pack('<I', n) + out, compresslevel=6, mtime=0
        )
        name = f'rooms-{n}-{x}-{z}.bin'
        (ROOT / name).write_bytes(data)
        manifest.append([name, x * 64, z * 64, len(data)])
    (ROOT / f'rooms-{n}.json').write_text(
        json.dumps(manifest, separators=(',', ':')) + '\n'
    )
    print(n, len(cells), total, len(manifest), sum(m[3] for m in manifest), flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('folder', type=Path)
    p.add_argument('tiers', nargs='*', type=int)
    args = p.parse_args()
    if any(n not in range(1, 5) for n in args.tiers):
        p.error('Expected tier 1–4')
    for n in args.tiers or range(1, 5):
        build(args.folder, n)
