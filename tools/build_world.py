# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Build streamed Live scenery from the audited four-tier map export."""

import argparse
import collections
import gzip
import hashlib
import io
import math
import re
import struct
from functools import lru_cache
from pathlib import Path

import meshoptimizer
import numpy as np
from build_art import Export, coordinates, encoded
from PIL import Image

CELL = 16
# These render passes draw highlights, backfill or camera-facing effects.
# They must not become solid two-sided walls in the map.
PASS = re.compile(
    r'BlackSide|Blinker|shadow|fog|decal|glow|lightshaft|flare|flame|smoke|sparkle|WebThin|WebFat|particle|bloodsplat|godray|lightbeam|aura|Distortion|invisible',
    re.I,
)
SKIP = re.compile(
    r'^Chest_?\d*Filling|^ChestFill|^CupboardTechnicalLong_Filling|^Decal|^LOD[1-9]|_LOD[1-9]\b|^ShadowCaster',
    re.I,
)
# Skinning is omitted from the static world. Rigid children on those rigs
# (including the inventory copy) must go with it, even outside hand bones.
RIG_ROOTS = {'GhostStatic_Sith', 'Player', 'InventoryPlayer'}
PROPS = re.compile(
    'Book|Cup|Vial|Bottle|Candle|Paper|Coin|Feather|Pen_|Utensil|Kolb|Plant|Flask|Ink|Skull|Rubble|Shard|Glass|Fung|Mushroom|Debris|Moss|Food|SpiderEgg|Torch|Lamp|Rope|Cloth|Bone|Skeleton|Surgical',
    re.I,
)
DIFFUSE = ('_BaseMap', '_MainTex', '_BaseColorMap', '_Albedo', '_AlbedoMap', '_Diffuse', '_DiffuseMap')


def save(folder, payload):
    key = hashlib.sha256(payload).hexdigest()
    dest = folder / (key + '.bin')
    if not dest.exists():
        dest.write_bytes(payload)
    return key


def kind(name):
    if re.search(
        r'wood|plank|cupboard|furniture|cabinet|book|ladder|crate|barrel|chair|table|bench|timber',
        name,
        re.I,
    ):
        return 4
    if re.search(r'bronza|brass|gold', name, re.I):
        return 11
    if re.search(r'metal|grill|iron|rail|fence|lock|pipe|chain|gate', name, re.I):
        return 5
    if re.search(r'rock|cave|rubble|boulder', name, re.I):
        return 1
    if re.search(r'floor|stair|step|road|ground|platform|path|paving', name, re.I):
        return 2
    if re.search(r'column|pillar|cornice|plinth|arch|ledge|frame', name, re.I):
        return 3
    if re.search('wall|panel|structure|brick|ceiling|pillar|stone', name, re.I):
        return 0
    return 6


def select(src, tier):
    scene = src.json(f'scene/tier-{tier}')
    nodes, world = coordinates(scene)
    grouped = collections.defaultdict(list)
    counts = collections.Counter()
    missing = set()
    houses = {
        nodes[r[-1]][1]
        for r in scene['renderers']
        if r[-1]
        and nodes[r[-1]][3].startswith('container')
        and nodes[r[-1]][1]
        and nodes[nodes[r[-1]][1]][3].startswith('Cupboard')
    }

    @lru_cache(None)
    def excluded(t):
        if not t:
            return False
        name = nodes[t][3]
        return t in houses or name in RIG_ROOTS or bool(SKIP.search(name)) or excluded(nodes[t][1])

    # The altar and both sides of the secret door must actually reach
    # the tile writer. A parent Transform or a nearby loot box is not proof.
    @lru_cache(None)
    def room_part(t):
        if not t:
            return None
        parent = nodes[t][1]
        name = nodes[t][3]
        if t == 219839 and name == 'Room_StartMenu':
            return 'room'
        branch = room_part(parent)
        if branch == 'room':
            if t == 179476 and name == 'HolyRoom':
                return 'chamber'
            if t == 179471 and name == 'ROOM_StartScene':
                return 'approach'
            return None
        if branch in ('chamber', 'approach'):
            if branch == 'chamber' and t == 215185 and name == 'AltarCapsule':
                return 'altar'
            if name.startswith(('StoneWall_', 'Wall_', 'BlockWall')):
                return branch + '-wall'
            if t in (242369, 180446, 178982):
                return 'floor'
        return branch

    check_room = tier == 1 and 219839 in nodes
    for tid, key, mats, basis, first, count, off, skin, owner in scene['renderers']:
        if owner:
            counts['container'] += 1
        elif off:
            counts['inactive'] += 1
        elif skin:
            counts['skinned'] += 1
        elif key not in src.meshes:
            counts['absent'] += 1
            missing.add(key)
        elif excluded(tid):
            counts['shared_cabinet_or_helper'] += 1
        else:
            role = room_part(tid) if check_room else None
            grouped[key].append((basis, first, count, mats, nodes[tid][3], role))
            counts['selected'] += 1
    print(tier, 'selection', dict(counts), 'missing', sorted(missing), flush=True)
    return grouped, world, counts


def packet(mat, k, detail, vertices, faces):
    # Store positions and UVs in fixed point relative to the batch origin.
    # Both ranges have independent steps. Shared cell borders use a common grid.
    lo = vertices.min(0)
    hi = vertices.max(0)
    origin = np.floor((lo + hi) * 0.5)
    delta = vertices - origin
    steps = np.array(
        [
            max(1 / 1024, np.max(np.abs(delta[:, :3])) / 32760),
            max(1 / 8192, np.max(np.abs(delta[:, 3:])) / 32760),
        ],
        dtype=np.float32,
    )
    delta[:, :3] /= steps[0]
    delta[:, 3:] /= steps[1]
    quantized = np.rint(delta).astype('<i2')
    low = np.empty(0, dtype='<u2')
    if len(faces) >= 240:
        reduced = np.empty_like(faces)
        n = meshoptimizer.simplify(
            reduced,
            faces,
            np.ascontiguousarray(vertices[:, :3]),
            target_index_count=(len(faces) // 12) * 3,
            target_error=0.048,
            options=4,
        )
        if 0 < n < len(faces) * 0.9:
            low = reduced[:n].astype('<u2')
    head = struct.pack(
        '<HBBIII7f', mat, k, int(detail), len(vertices), len(faces), len(low), *origin, *steps
    )
    return head + quantized.tobytes() + faces.astype('<u2').tobytes() + low.tobytes()


def cook(src, tier, dest):
    grouped, world, stats = select(src, tier)
    keys = {k: i for i, k in enumerate(sorted(src.materials))}
    cells = collections.defaultdict(lambda: collections.defaultdict(list))
    seen = set()
    room = set()
    for key, items in grouped.items():
        xyz, uv, indices, ranges = src.mesh(key)
        cache = {}
        for basis, first, count, slots, label, role in items:
            for j, sub in enumerate(range(first, first + count) if count else ranges):
                mat = slots[min(j, len(slots) - 1)] if slots else None
                name = src.materials[mat][0] if mat else label
                if PASS.search(name):
                    stats['effect_pass'] += 1
                    continue
                if sub not in cache:
                    start, length = ranges[sub]
                    ids, local = np.unique(indices[start : start + length], return_inverse=True)
                    if not len(ids) or length % 3 or not np.isfinite(uv[ids]).all():
                        raise ValueError(key)
                    cache[sub] = xyz[ids], uv[ids], local.astype('<u4')
                points, st, faces = cache[sub]
                m = world(basis)[:3]
                v = np.empty((len(points), 5), dtype='<f4')
                v[:, :3] = points @ m[:, :3].T + m[:, 3]
                v[:, 3:] = st
                # Multiple Unity tile shader passes often reference exactly the
                # same surface. Retain one pass, avoiding depth fighting.
                if '_Tile' in name:
                    fingerprint = hashlib.blake2b(v.tobytes(), digest_size=16).digest()
                    if fingerprint in seen:
                        stats['coincident'] += 1
                        continue
                    seen.add(fingerprint)
                if role and role not in room:
                    # Use transformed positions: a static batch's basis may
                    # be the world root, even for the altar's own children.
                    x, _, z = v[:, :3].mean(axis=0)
                    if 0 < x < 80 and 0 < z < 55:
                        room.add(role)
                small = bool(PROPS.search(name))
                k = kind(name)
                mk = keys.get(mat, 65535)
                stats['parts'] += 1
                stats['triangles'] += len(faces) // 3
                # Large slabs span several cells. Assign by triangle centre so
                # a distant pivot cannot make the whole room disappear.
                span = np.ptp(v[:, :3], axis=0)
                if max(span) > 12 or len(v) > 60000:
                    centers = v[faces.reshape(-1, 3), :3].mean(1)
                    bins = np.floor(centers / np.array([CELL, 12, CELL])).astype(int)
                    code = (bins[:, 0] * 10000 + bins[:, 2]) * 10000 + bins[:, 1]
                    order = np.argsort(code, kind='stable')
                    for group in np.split(order, np.flatnonzero(np.diff(code[order])) + 1):
                        x, y, z = bins[group[0]]
                        ids, f = np.unique(faces.reshape(-1, 3)[group].flatten(), return_inverse=True)
                        cells[int(x), int(z)][mk, k, False, int(y)].append((v[ids], f.astype('<u4')))
                else:
                    x, y, z = v[0, :3] if len(v) < 4 else v[:, :3].mean(0)
                    cells[math.floor(x / CELL), math.floor(z / CELL)][
                        mk, k, small and max(span) < 4, math.floor(y / 12)
                    ].append((v, faces))
    print(tier, 'cells', len(cells), dict(stats), flush=True)
    index = []
    used = set()
    while cells:
        (x, z), batches = cells.popitem()
        raw = bytearray(b'ATW1' + struct.pack('<I', tier))
        margin = 0
        for (mat, k, detail, _), parts in batches.items():
            if mat != 65535:
                used.add(mat)
            while parts:
                verts = []
                indices = []
                n = 0
                while parts and n + len(parts[-1][0]) <= 65535:
                    v, f = parts.pop()
                    verts.append(v)
                    indices.append(f + n)
                    n += len(v)
                if not n:
                    v, f = parts.pop()
                    for offset in range(0, len(f), 60000):
                        ids, local = np.unique(f[offset : offset + 60000], return_inverse=True)
                        parts.append((v[ids], local.astype('<u4')))
                    continue
                v = np.concatenate(verts)
                margin = max(
                    margin,
                    np.abs(v[:, 0] - (x + 0.5) * CELL).max() - CELL / 2,
                    np.abs(v[:, 2] - (z + 0.5) * CELL).max() - CELL / 2,
                )
                raw.extend(packet(mat, k, detail, v, np.concatenate(indices)))
        data = gzip.compress(raw, compresslevel=2, mtime=0)
        index.append([save(dest, data), x * CELL, z * CELL, len(data), CELL, math.ceil(margin)])
    meta = dict(tiles=sorted(index, key=lambda r: (r[1], r[2])), materials=sorted(used), counts=stats)
    if {'altar', 'chamber-wall', 'approach-wall', 'floor'} <= room:
        meta['colliderRoom'] = True
    (dest.parent / f'tier{tier}.json').write_bytes(encoded(meta))
    print(tier, len(index), 'tiles', sum(row[3] for row in index), 'bytes', flush=True)


def shaders(src, used, dest):
    @lru_cache(None)
    def diffuse(ref, cutout):
        uid = src.textures[ref][1]
        pic = Image.open(io.BytesIO(src.read('textures/' + uid + '.png'))).convert('RGBA')
        pic.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        mask = cutout and pic.getextrema()[3][0] < 240
        if mask:
            pic.save(buf, 'WEBP', quality=88, method=3)
        else:
            pic.convert('RGB').save(buf, 'JPEG', quality=90, subsampling=0)
        return save(dest, buf.getvalue()), mask

    @lru_cache(None)
    def detail(normal, spec):
        pic = Image.open(io.BytesIO(src.read('textures/' + src.textures[normal][1] + '.png'))).convert(
            'RGBA'
        )
        # Packed Unity normals store X in A and Y in G. Resizing RGBA first
        # premultiplies the data by X and can erase both G and the white R flag.
        x = pic.getchannel('A' if pic.getextrema()[0] == (255, 255) else 'R')
        y = pic.getchannel('G')
        for axis in (x, y):
            axis.thumbnail((512, 512), Image.Resampling.LANCZOS)
        gloss = Image.new('L', x.size, 0)
        if spec:
            gloss = (
                Image.open(io.BytesIO(src.read('textures/' + src.textures[spec][1] + '.png')))
                .getchannel('A')
                .resize(x.size)
            )
        combined = Image.merge('RGB', (x, y, gloss))
        buf = io.BytesIO()
        combined.save(buf, 'JPEG', quality=91, subsampling=0)
        return save(dest, buf.getvalue())

    resources = {}
    byname = {n: m for n, m, _ in src.materials.values() if any(k in m for k in DIFFUSE)}
    for i, k in enumerate(sorted(src.materials)):
        if i not in used:
            continue
        name, maps, params = src.materials[k]
        if not maps and '_Tile' in name:
            maps = byname.get(name.split('_Tile')[0], {})
        color = next((maps[n] for n in DIFFUSE if n in maps), None)
        if not color:
            continue
        ref, *uv = color
        tex, clip = diffuse(ref, params.get('_Mode', 0) == 1)
        bump = next((maps[n] for n in ('_BumpMap', '_NormalMap', '_Normal') if n in maps), None)
        gloss = maps.get('_MetallicGlossMap')
        normal = detail(bump[0], gloss[0] if gloss else None) if bump and bump[1:] == uv else None
        resources[i] = [tex, normal, uv, params.get('_Cutoff', 0.5) if clip else 0]
    return resources


def fallback_shaders(materials, used, surfaces):
    """Select a finish for untextured submeshes without changing the section geometry."""
    finishes = {'Stone': 0, 'StoneFloor': 2, 'Wood': 4, 'Metal': 5, 'Bronza': 11}
    result = {}
    for i, key in enumerate(sorted(materials)):
        if i not in used or i in surfaces:
            continue
        name = materials[key][0]
        # Bench_TileBronza and Bench_TileWood share the same object family.
        # Only the suffix describes the material applied to this part.
        tile = re.search(r'_Tile(StoneFloor|Stone|Wood|Metal|Bronza)', name)
        if tile:
            shader = finishes[tile[1]]
        elif name == 'MAT_SpiderWeb':
            shader = 8
        else:
            continue
        if shader != kind(name):
            result[i] = shader
    return result


def finish(src, root):
    import json

    tiers = [json.loads((root / f'tier{t}.json').read_bytes()) for t in range(1, 5)]
    used = {i for t in tiers for i in t['materials']}
    dest = root / 'World'
    mats = shaders(src, used, dest)
    print(
        'materials',
        len(used),
        'textured',
        len(mats),
        'detailed',
        sum(bool(v[1]) for v in mats.values()),
        flush=True,
    )
    manifest = dict(
        version=1,
        tiers=[t['tiles'] for t in tiers],
        surfaces=mats,
        fallbacks=fallback_shaders(src.materials, used, mats),
    )
    if tiers[0].get('colliderRoom') is True:
        manifest['colliderRoom'] = True
    (dest / 'index.json').write_bytes(encoded(manifest))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    src = Export(args.pack)
    dest = args.output / 'World'
    dest.mkdir(parents=True)
    for tier in range(1, 5):
        cook(src, tier, dest)
    finish(src, args.output)


if __name__ == '__main__':
    main()
