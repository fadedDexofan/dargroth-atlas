# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Place loose items on the supporting meshes and terrain shipped with Atlas."""

import argparse
import gzip
import hashlib
import json
import re
import struct
import zipfile
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

import numpy as np
from build_art import Export, coordinates, encoded
from build_world import PASS, RIG_ROOTS, SKIP

EQUIPMENT = {'Shield', 'Weapon', 'Armor', 'Book', 'Note', 'Bottle', 'Item', 'Consumable'}
# Tier III prefixes some DeadHuman and Corpse groups with a group number.
# The parent must still contain a skinned DeadCreature omitted from the world.
BODY = re.compile(r'^(?:G[0-9]+_)?(?:Dead|Corpse)|.*?Skeleton', re.I)
HEADER = struct.Struct('<HBBIII7f')
MIN_DROP, MAX_DROP = 0.02, 1.25


class Batch(NamedTuple):
    offset: int
    material: int
    step: float
    vertices: np.ndarray
    indices: np.ndarray
    minimum: np.ndarray
    maximum: np.ndarray


class Span(NamedTuple):
    key: str
    offset: int
    start: int
    count: int
    material: int


def components(indices, tier, nodes):
    result = {}
    with (
        zipfile.ZipFile(indices / f'tier-{tier}-index.zip') as archive,
        archive.open(f'scene-{tier + 1}.jsonl') as rows,
    ):
        next(rows)
        for tid, parent, obj, name, _, _, scripts in map(json.loads, rows):
            if tid in nodes:
                if tuple(nodes[tid][1:4]) != (parent, obj, name):
                    raise ValueError(f'Tier {tier}, transform {tid}: index and model pack disagree')
                result[tid] = {label for _, label in scripts or ()}
    if nodes.keys() - result.keys():
        raise ValueError(f'Tier {tier}: incomplete scene index')
    return result


def equipment(src, indices, tier, materials):
    """Recover the vertex order used by build_world.cook, grouped by placement."""
    scene = src.json(f'scene/tier-{tier}')
    nodes, world = coordinates(scene)
    scripts = components(indices, tier, nodes)

    def ancestry(tid):
        while tid:
            yield tid
            tid = nodes[tid][1]

    bodies = set()
    for tid, _, _, _, _, _, inactive, skinned, owner in scene['renderers']:
        if skinned and not inactive and not owner:
            dead = next((i for i in ancestry(tid) if 'DeadCreature' in scripts[i]), None)
            if dead:
                bodies.add(nodes[dead][1])

    def placement_root(tid):
        chain = list(ancestry(tid))
        root = next((i for i in chain if 'ObjectInteraction' in scripts[i]), None)
        if not root:
            return None
        # Bags can rest on a body too. Keep room fixtures such as chests
        # and cupboards out of the contact solver even in a corpse group.
        bag = 'Container' in scripts[root] and nodes[root][3].startswith(('Backpack_', 'BagOfCoins'))
        if not bag and not EQUIPMENT.intersection(scripts[root]):
            return None
        parent = nodes[root][1]
        if not parent or parent not in bodies:
            return None
        # Some tier I groups put each body and its pickups inside a pivot.
        # Keep the direct sibling check above even for these nested groups.
        grandparent, name = nodes[parent][1], nodes[parent][3]
        nested = name == 'pivot' and grandparent and nodes[grandparent][3] == 'Dead'
        if not nested and not BODY.match(name):
            return None
        if any(nodes[i][3] in RIG_ROOTS or SKIP.search(nodes[i][3]) for i in chain):
            return None
        return root

    groups = defaultdict(list)
    for tid, key, slots, basis, first, count, inactive, skinned, owner in scene['renderers']:
        if inactive or skinned or owner or key not in src.meshes:
            continue
        root = placement_root(tid)
        if not root:
            continue

        xyz, _, indices_in_mesh, ranges = src.mesh(key)
        transform = world(basis)[:3]
        for j, sub in enumerate(range(first, first + count) if count else ranges):
            mat = slots[min(j, len(slots) - 1)] if slots else None
            name = src.materials[mat][0] if mat else nodes[tid][3]
            if PASS.search(name):
                continue
            start, length = ranges[sub]
            ids, local = np.unique(indices_in_mesh[start : start + length], return_inverse=True)
            vertices = np.asarray(xyz[ids] @ transform[:, :3].T + transform[:, 3], dtype='<f4')
            groups[root].append((materials.get(mat, 65535), vertices, local.reshape(-1, 3)))
    return groups


def read_tile(folder, tier, key):
    if not re.fullmatch('[0-9a-f]{64}', key):
        raise ValueError('Invalid tile ID')
    blob = (folder / (key + '.bin')).read_bytes()
    if hashlib.sha256(blob).hexdigest() != key:
        raise ValueError(f'Corrupt tile {key}')
    data = gzip.decompress(blob)
    if data[:8] != struct.pack('<4sI', b'ATW1', tier):
        raise ValueError(f'Unexpected tile header {key}')
    batches = []
    offset = 8
    while offset < len(data):
        mat, _, _, n, full, low, *origin, step, _ = HEADER.unpack_from(data, offset)
        cursor = offset + HEADER.size
        packed = np.ndarray((n, 5), '<i2', data, cursor)
        vertices = packed[:, :3] * step + np.array(origin[:3])
        cursor += 10 * n
        indices = np.ndarray((full // 3, 3), '<u2', data, cursor)
        # Reducing each strided dimension avoids repeated 3-vector reductions.
        minimum = np.array([axis.min() for axis in vertices.T])
        maximum = np.array([axis.max() for axis in vertices.T])
        batches.append(Batch(offset, mat, step, vertices, indices, minimum, maximum))
        offset = cursor + 2 * (full + low)
    if offset != len(data):
        raise ValueError(f'Truncated tile {key}')
    return batches


def match(tiles, load, material, vertices):
    """Require a unique contiguous match within half a quantization step plus rounding slack."""
    x, _, z = vertices.mean(0)
    hits = []
    for key, left, back, _, width, _ in tiles:
        if not (left <= x < left + width and back <= z < back + width):
            continue
        for batch in load(key):
            if batch.material != material:
                continue
            limit = 0.51 * batch.step
            delta = np.max(np.abs(batch.vertices - vertices[0]), axis=1)
            for start in np.flatnonzero(delta < limit):
                block = batch.vertices[start : start + len(vertices)]
                if len(block) == len(vertices) and np.max(np.abs(block - vertices)) < limit:
                    hits.append(Span(key, batch.offset, int(start), len(vertices), material))
    if len(hits) != 1:
        raise ValueError(f'Expected one tile match near ({x}, {z}), found {len(hits)}')
    return hits[0]


def environment(tiles, load, owners, root, lo, hi):
    """Yield nearby full-detail triangles, excluding the object being placed."""
    for key, x, z, _, width, margin in tiles:
        if (
            x - margin > hi[0]
            or z - margin > hi[2]
            or x + width + margin < lo[0]
            or z + width + margin < lo[2]
        ):
            continue
        for batch in load(key):
            if (batch.maximum < lo).any() or (batch.minimum > hi).any():
                continue
            points = batch.vertices
            ids = batch.indices
            mask = np.ones(len(ids), dtype=bool)
            for axis in (0, 2, 1):
                a, b, c = points[:, axis][ids].T
                mask &= (a >= lo[axis]) | (b >= lo[axis]) | (c >= lo[axis])
                mask &= (a <= hi[axis]) | (b <= hi[axis]) | (c <= hi[axis])
                if not mask.any():
                    break
            if not mask.any():
                continue
            # Original submeshes use disjoint vertices within a merged batch.
            # Separate other possible supports before computing their own drops.
            nearby = ids[mask]
            for span, other in owners.get((key, batch.offset), ()):
                selected = (nearby >= span.start) & (nearby < span.start + span.count)
                if not selected.any():
                    continue
                if (selected.any(1) != selected.all(1)).any():
                    raise ValueError(f'Triangle crosses a contact range in {key}')
                belongs = selected[:, 0]
                if root != other:
                    yield other, points[nearby[belongs]]
                nearby = nearby[~belongs]
            if len(nearby):
                yield None, points[nearby]


def cross(a, b):
    return a[:, 0] * b[:, 2] - a[:, 2] * b[:, 0]


def intervals(v, w):
    """Vertical separation over each pair of projected triangles.

    The difference in height is affine. Its extrema occur at contained
    vertices or intersections of projected edges. Ignore degenerate projections.
    """
    lo = np.full(len(v), np.inf)
    hi = -lo
    for src, tgt, sign in ((v, w, 1), (w, v, -1)):
        o, b, c = tgt.transpose(1, 0, 2)
        d, e = b - o, c - o
        det = cross(d, e)
        det[abs(det) < 1e-11] = np.nan
        for point in src.transpose(1, 0, 2):
            f = point - o
            p, q = cross(f, e) / det, cross(d, f) / det
            ok = (p >= -1e-8) & (q >= -1e-8) & (p + q <= 1 + 1e-8)
            y = (f[:, 1] - p * d[:, 1] - q * e[:, 1]) * sign
            lo[ok] = np.minimum(lo[ok], y[ok])
            hi[ok] = np.maximum(hi[ok], y[ok])
    for i in range(3):
        for j in range(3):
            p, q = v[:, i], w[:, j]
            d, e = v[:, (i + 1) % 3] - p, w[:, (j + 1) % 3] - q
            det = cross(d, e)
            det[abs(det) < 1e-11] = np.nan
            s, t = cross(q - p, e) / det, cross(q - p, d) / det
            ok = (s >= -1e-8) & (s <= 1 + 1e-8) & (t >= -1e-8) & (t <= 1 + 1e-8)
            y = p[:, 1] + s * d[:, 1] - q[:, 1] - t * e[:, 1]
            lo[ok] = np.minimum(lo[ok], y[ok])
            hi[ok] = np.maximum(hi[ok], y[ok])
    return lo, hi


def clearance(faces, surroundings):
    bottom, top = faces.min(1), faces.max(1)
    gaps = {}
    for support, other in surroundings:
        low, high = other.min(1), other.max(1)
        i, j = np.nonzero(
            (bottom[:, 0, None] <= high[:, 0])
            & (top[:, 0, None] >= low[:, 0])
            & (bottom[:, 2, None] <= high[:, 2])
            & (top[:, 2, None] >= low[:, 2])
            & (top[:, 1, None] >= low[:, 1])
        )
        if len(i):
            lo, hi = intervals(faces[i], other[j])
            gap = lo[hi >= -0.0007].min(initial=np.inf)
            if gap < MAX_DROP:
                gaps[support] = min(gaps.get(support, np.inf), float(gap))
    return gaps


def settle(gaps, *, minimum=MIN_DROP):
    """Find the first support under each item as its neighbours settle.

    A support that descends d metres increases the initial clearance by d.
    Store distances in the same whole millimetres used by the renderer. Taking
    each pass from a snapshot makes stacked placements order independent.
    """
    drops = dict.fromkeys(gaps, 0)
    for _ in range(len(gaps) + 1):
        previous = drops.copy()
        for root, supports in gaps.items():
            gap = min(
                (y + previous.get(owner, 0) / 1000 for owner, y in supports.items()), default=np.inf
            )
            drops[root] = round(gap * 1000) if minimum < gap < MAX_DROP else 0
        if drops == previous:
            return drops
    raise ValueError('Unstable support cycle')


def solve(src, indices, folder, tiles, tier, materials):
    @lru_cache(16)
    def load(key):
        return read_tile(folder, tier, key)

    objects = {}
    owners = defaultdict(list)
    for root, parts in equipment(src, indices, tier, materials).items():
        points = np.concatenate([xyz for _, xyz, _ in parts])
        if np.ptp(points, axis=0).max() > 2.5:
            continue
        spans = [match(tiles, load, mat, xyz) for mat, xyz, _ in parts]
        faces = np.concatenate([xyz[ids] for _, xyz, ids in parts])
        objects[root] = spans, faces, points.min(0) - [0.001, 1.3, 0.001], points.max(0) + 0.001

        for span in spans:
            owners[span.key, span.offset].append((span, root))

    gaps = {}
    for root in sorted(objects, key=lambda root: objects[root][0][0].key):
        _, faces, lo, hi = objects[root]
        gaps[root] = clearance(faces, environment(tiles, load, owners, root, lo, hi))
    for root, drop in settle(gaps).items():
        if drop:
            yield root, objects[root][0], drop


def read_terrain(folder, tier):
    """Read every shipped ATX2 triangle, including stone and path sections."""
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
        groups.append(vertices[indices])
    if offset != len(data) or not groups:
        raise ValueError('Incomplete ATX2 terrain')
    return np.concatenate(groups).astype(float)


def on_terrain(folder, tier, placements, terrain):
    """Shorten existing drops if a visible floor interrupts the descent."""

    @lru_cache(8)
    def load(key):
        return {b.offset: b for b in read_tile(folder, tier, key)}

    objects = {}
    for root, spans, drop in placements:
        parts = []
        for span in spans:
            batch = load(span.key)[span.offset]
            end = span.start + span.count
            inside = (batch.indices >= span.start) & (batch.indices < end)
            if (
                batch.material != span.material
                or end > len(batch.vertices)
                or (inside.any(1) != inside.all(1)).any()
            ):
                raise ValueError(f'Invalid contact span for {root}')
            parts.append(batch.vertices[batch.indices[inside.all(1)]])
        mesh = np.concatenate(parts)
        objects[root] = (spans, drop, mesh, mesh.min((0, 1)), mesh.max((0, 1)))
    load.cache_clear()

    # Test the whole descent from the packed source pose. Sampling after a
    # drop would miss thin objects that passed entirely underneath a floor.
    lower = terrain.min(1)
    upper = terrain.max(1)
    gaps = {}
    for root, (_, drop, faces, bottom, hi) in objects.items():
        lo = bottom - [0, drop / 1000, 0]
        near = ((lower <= hi) & (upper >= lo)).all(1)
        supports = clearance(faces, [(None, terrain[near])])
        supports[None] = min(drop / 1000, supports.get(None, np.inf))
        # If an item rests on a second pickup, follow its shorter descent.
        for other, (_, _, below, start, end) in objects.items():
            if other != root and (start <= hi).all() and (end >= lo).all():
                supports.update(clearance(faces, [(other, below)]))
        gaps[root] = supports
    for root, drop in settle(gaps, minimum=0).items():
        if drop:
            yield root, objects[root][0], drop


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path, help='complete map and icon export')
    parser.add_argument('indices', type=Path, help='four matching tier-N-index.zip files')
    parser.add_argument('world', type=Path, help='ATW1 world directory to update')
    parser.add_argument(
        '--terrain',
        type=Path,
        required=True,
        help='folder containing terrain-1.bin through terrain-4.bin',
    )
    args = parser.parse_args()
    path = args.world / 'index.json'
    index = json.loads(path.read_bytes())
    if index['version'] != 1 or len(index['tiers']) != 4:
        parser.error('Expected four ATW1 tiers')
    src = Export(args.pack)
    materials = {key: i for i, key in enumerate(sorted(src.materials))}
    contacts = defaultdict(list)
    count = 0
    for tier, tiles in enumerate(index['tiers'], 1):
        placements = solve(src, args.indices, args.world, tiles, tier, materials)
        ground = read_terrain(args.terrain, tier)
        for root, spans, drop in on_terrain(args.world, tier, placements, ground):
            count += 1
            for key, offset, start, size, material in spans:
                contacts[key].append([offset, start, size, material, drop, root])
    for key, rows in contacts.items():
        rows.sort()
        for a, b in zip(rows, rows[1:], strict=False):
            if a[0] == b[0] and a[1] + a[2] > b[1]:
                raise ValueError(f'Overlapping contact ranges in {key}')
    index['contacts'] = dict(sorted(contacts.items()))
    path.write_bytes(encoded(index))
    print(f'{count} objects, {sum(map(len, contacts.values()))} ranges, {len(contacts)} tiles')


if __name__ == '__main__':
    main()
