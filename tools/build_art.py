# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10"]
# ///
"""Build optional Atlas assets from verified selective exports outside the checkout."""

import argparse
import base64
import gzip
import hashlib
import io
import json
import re
import zipfile
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image

DATA = Path(__file__).resolve().parents[1] / 'docs/data/v0.4'


def binary(b):
    return base64.b64encode(b).decode('ascii')


def encoded(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


class Export:
    def __init__(self, folder):
        self.entries = defaultdict(list)
        report = json.loads((folder / 'Atlas-report.json').read_bytes())
        if not report['complete'] or report['format'] != 1 or report['mode'] != 'map+icons':
            raise ValueError('Expected a completed map and icons export')
        for stage in report['stages'].values():
            for item in stage['files']:
                name = item['name']
                if not re.fullmatch(r'[a-z0-9-]+\.zip', name):
                    raise ValueError(name)
                path = folder / name
                with path.open('rb') as src:
                    if (
                        path.stat().st_size != item['bytes']
                        or hashlib.file_digest(src, 'sha256').hexdigest() != item['sha256']
                    ):
                        raise ValueError('Corrupt file ' + name)
                with zipfile.ZipFile(path) as z:
                    if z.testzip():
                        raise ValueError(name)
                    for n in z.namelist():
                        key = re.sub(r'\.part\d{4}$', '', n)
                        # Independent export stages can share a content-addressed texture.
                        # Check each repeated copy before discarding it.
                        if n == key and self.entries[key] and not key.endswith('.gz'):
                            if hashlib.sha256(z.read(n)).hexdigest() != Path(key).stem:
                                raise ValueError('Corrupt duplicate ' + n)
                            continue
                        self.entries[key].append((n, path))
        self.meshes = self.json('meshes/index') | self.json('meshes/box-index')
        self.textures = self.json('textures/index') | self.json('textures/box-index')
        self.materials = self.json('materials')

    def read(self, key):
        blocks = []
        for i, (name, path) in enumerate(sorted(self.entries[key]), 1):
            if name != (key if len(self.entries[key]) == 1 else f'{key}.part{i:04}'):
                raise ValueError('Invalid part ' + name)
            with zipfile.ZipFile(path) as z:
                blocks.append(z.read(name))
        if not blocks:
            raise ValueError('Missing ' + key)
        data = b''.join(blocks)
        if not key.endswith('.gz') and hashlib.sha256(data).hexdigest() != Path(key).stem:
            raise ValueError('Corrupt member ' + key)
        return data

    def json(self, key):
        return json.loads(gzip.decompress(self.read(key + '.json.gz')))

    def mesh(self, key):
        uid = self.meshes[key][1]
        with np.load(io.BytesIO(self.read('meshes/' + uid + '.npz')), allow_pickle=False) as a:
            xyz = a['xyz']
            uv = a['uv'] if 'uv' in a else np.zeros((len(xyz), 2), dtype='<f4')
            return xyz, uv, a['indices'], {int(i): (int(o), int(n)) for i, o, n in a['ranges']}


def matrix(row):
    x, y, z, w, tx, ty, tz, sx, sy, sz = row[5:]
    return np.array(
        [
            [(1 - 2 * y * y - 2 * z * z) * sx, 2 * (x * y - z * w) * sy, 2 * (x * z + y * w) * sz, tx],
            [2 * (x * y + z * w) * sx, (1 - 2 * x * x - 2 * z * z) * sy, 2 * (y * z - x * w) * sz, ty],
            [2 * (x * z - y * w) * sx, 2 * (y * z + x * w) * sy, (1 - 2 * x * x - 2 * y * y) * sz, tz],
            [0, 0, 0, 1],
        ]
    )


def coordinates(scene):
    nodes = {row[0]: row for row in scene['transforms']}
    ox, oz = scene['origin']
    base = np.array([[1, 0, 0, -ox], [0, 1, 0, 0], [0, 0, -1, oz], [0, 0, 0, 1]])

    @lru_cache(None)
    def world(tid):
        if not tid:
            return base
        return world(nodes[tid][1]) @ matrix(nodes[tid])

    return nodes, world


def collect(scene, markers):
    nodes, world = coordinates(scene)
    houses = set()
    for tid, row in markers.items():
        if not np.allclose(world(tid)[:3, 3], [row[1], row[3], row[2]], atol=0.016):
            raise ValueError(f'Wrong transform {tid}')
        parent = nodes[tid][1]
        if row[8].startswith('container') and parent and nodes[parent][3].startswith('Cupboard'):
            houses.add(parent)

    @lru_cache(None)
    def belongs(tid):
        if not tid:
            return None
        if tid in markers:
            return tid
        if tid in houses:
            return 0
        # Never draw sample loot or UI highlights as solid map geometry.
        if re.match(r'(Chest_?\d*Filling|Coin(?: |$))', nodes[tid][3]):
            return None
        if not nodes[tid][4]:
            return None
        return belongs(nodes[tid][1])

    groups = defaultdict(list)
    furniture = set()
    for tid, key, slots, basis, first, count, _, _, box in scene['renderers']:
        owner = belongs(tid)
        if owner is None or (box and box != owner):
            continue
        furniture.add(tuple(np.rint(world(tid)[:3] * 1000).astype(int).ravel().tolist()))
        groups[key].append((owner, world(basis)[:3], first, count, slots))
    return groups, sorted(furniture), world


def build_tier(src, tier, out, places):
    scene = src.json(f'scene/tier-{tier}')
    if scene['origin'] != places['origins'][tier - 1]:
        raise ValueError('Origin mismatch')
    markers = {r[9]: r for r in places['poi'][tier - 1] if r[0] == 7}
    groups, furniture, world = collect(scene, markers)
    del scene
    meshes, images, instances = [], [], []
    shared = {}
    detail_maps = {}
    families = {name: key for key, (name, maps, _) in src.materials.items() if '_MainTex' in maps}
    layers = set()

    def detail(maps):
        # Unity DXT5nm stores tangent X in alpha and Y in green.
        normal = maps.get('_BumpMap')
        gloss = maps.get('_MetallicGlossMap')
        if not normal or not gloss or normal[1:] != gloss[1:]:
            return None
        n, g = (src.textures[link[0]][1] for link in (normal, gloss))
        uid = hashlib.sha256(('ag-gloss-v1' + n + g).encode()).hexdigest()
        path = out / (uid + '.bin')
        if not path.exists():
            pic = Image.open(io.BytesIO(src.read('textures/' + n + '.png')))
            spec = Image.open(io.BytesIO(src.read('textures/' + g + '.png')))
            if pic.getextrema()[0] != (255, 255):
                return None
            img = Image.merge(
                'RGB', (pic.getchannel('A'), pic.getchannel('G'), spec.getchannel('A').resize(pic.size))
            )
            img.thumbnail((768, 768), Image.Resampling.LANCZOS)
            img.save(path, 'JPEG', quality=92, subsampling=0, optimize=True)
        return uid

    @lru_cache(None)
    def texture(ref):
        asset = src.textures[ref][1]
        path = out / (asset + '.bin')
        if not path.exists():
            pic = Image.open(io.BytesIO(src.read('textures/' + asset + '.png'))).convert('RGB')
            pic.save(path, 'JPEG', quality=92, subsampling=0, optimize=True)
        images.append(asset)
        return len(images) - 1

    @lru_cache(None)
    def surface(key):
        if key:
            label, maps, _ = src.materials[key]
            # The layered 021ATL wood and metal passes share one layout with
            # the baked 021ATL material. Use that atlas instead of two coplanar draws.
            if label.startswith('MAT_Living_021ATL_Tile') and 'MAT_Living_021ATL' in families:
                maps = src.materials[families['MAT_Living_021ATL']][1]
            for prop in (
                '_BaseMap',
                '_MainTex',
                '_BaseColorMap',
                '_Albedo',
                '_AlbedoMap',
                '_Diffuse',
                '_DiffuseMap',
            ):
                if prop in maps:
                    ref, *uv = maps[prop]
                    idx = texture(ref)
                    if (
                        'Chest' in label
                        or 'Cupboard' in label
                        or 'JewelryBox' in label
                        or 'Living_021' in label
                    ) and maps.get('_BumpMap', [None])[1:] == uv:
                        uid = detail(maps)
                        if uid:
                            detail_maps[idx] = uid
                    return idx, uv
        return -1, [1, 1, 0, 0]

    bounds = {}
    faces = 0
    for key, rows in groups.items():
        xyz, uv, indices, ranges = src.mesh(key)
        cache = {}
        for owner, m, first, count, slots in rows:
            for j, idx in enumerate(range(first, first + count) if count else sorted(ranges)):
                slot = slots[min(j, len(slots) - 1)] if slots else None
                label = src.materials[slot][0] if slot else ''
                if label.startswith('MAT_Blinker'):
                    continue
                if idx not in cache:
                    offset, n = ranges[idx]
                    used, remap = np.unique(indices[offset : offset + n], return_inverse=True)
                    p = xyz[used]
                    if not len(used) or n % 3 or not np.isfinite(p).all():
                        raise ValueError('Bad submesh')
                    shape = (
                        p.astype('<f4').tobytes(),
                        uv[used].astype('<f4').tobytes(),
                        remap.astype('<u4').tobytes(),
                    )
                    h = hashlib.sha256(b''.join(shape)).digest()
                    if h not in shared:
                        shared[h] = len(meshes)
                        meshes.append([binary(v) for v in shape])
                    cache[idx] = (shared[h], p.mean(axis=0), n // 3)
                mesh, center, tris = cache[idx]
                if '_Tile' in label:
                    layer = (owner, mesh, m.tobytes(), label.split('_Tile')[0])
                    if layer in layers:
                        continue
                    layers.add(layer)
                tid, st = surface(slot)
                kind = 9
                if tid < 0:
                    if 'Metal' in label:
                        kind = 10
                    elif 'Bronza' in label:
                        kind = 11
                    elif 'Stone' in label:
                        kind = 2
                    elif 'Glass' in label or 'Liquid' in label:
                        kind = 12
                position = m[:, :3] @ center + m[:, 3]
                instances.append([owner, mesh, tid, m.ravel().tolist(), st, kind, position.tolist()])
                faces += tris
                if owner:
                    d = float(np.linalg.norm(m[:, :3] @ center + m[:, 3] - world(owner)[:3, 3]))
                    bounds[owner] = min(bounds.get(owner, float('inf')), d)
    missing = markers.keys() - bounds.keys()
    print(
        'tier',
        tier,
        len(bounds),
        'owners',
        len(meshes),
        'shapes',
        faces,
        'triangles',
        len(instances),
        'instances',
        len(images),
        'textures',
        sum(v[2] < 0 for v in instances),
        'untextured',
        'distant',
        sorted(bounds.items(), key=lambda v: -v[1])[:3],
        flush=True,
    )
    if missing:
        raise ValueError(f'Container models missing for {sorted(missing)}')
    pack = dict(
        version=1,
        tier=tier,
        instances=instances,
        furniture=furniture,
        meshes=meshes,
        images=images,
        details=detail_maps,
    )
    (out / f'containers-{tier}.bin').write_bytes(gzip.compress(encoded(pack), compresslevel=6, mtime=0))


def build_icons(src, out):
    data = src.json('icons/index')
    refs = defaultdict(set)
    for group, key, _, ref in data['links']:
        if group in ('item', 'Buff', 'CharacterBase'):
            refs[key].add(data['images'][ref][1])
    images = []
    keys = {}
    for key, uids in sorted(refs.items()):
        if len(uids) != 1:
            continue
        uid = next(iter(uids))
        if uid not in images:
            images.append(uid)
        keys[key] = images.index(uid)
    sprites = []
    for uid in images:
        pic = Image.open(io.BytesIO(src.read('icons/' + uid + '.png'))).convert('RGBA')
        pic.thumbnail((72, 72), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        pic.save(buf, 'WEBP', quality=92, method=5)
        sprites.append(binary(buf.getvalue()))
    print('icons', len(keys), 'keys', len(sprites), 'images', len(refs) - len(keys), 'ambiguous')
    (out.parent / 'art.json').write_bytes(encoded(dict(keys=keys, sprites=sprites, models=True)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    parser.add_argument('data', type=Path)
    args = parser.parse_args()
    src = Export(args.pack)
    out = args.data / 'art'
    out.mkdir(parents=True, exist_ok=True)
    places = json.loads((DATA / 'places.json').read_bytes())
    for tier in range(1, 5):
        build_tier(src, tier, out, places)
    build_icons(src, out)


if __name__ == '__main__':
    main()
