# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Build compact derived Atlas data from paired 0.4 exports. Never ship raw scenes."""

from __future__ import annotations

import argparse
import collections
import itertools
import json
import re
import struct
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import shapely as sh

ROOT = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
ASSEMBLY = '61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad'
WALL = re.compile('wall|column|pillar|shelvf|fence|railings', re.I)
SKIP = re.compile(
    'break|broken|precipice|fall|switch|lamp|plinth|floor|rubble|debris|partledge|decal', re.I
)
STAIR = re.compile('stair|steps_', re.I)
CUBE = np.array(list(itertools.product([-0.5, 0.5], repeat=3)))
EDGES = np.array([(i, j) for i in range(8) for j in range(i) if (i ^ j) in (1, 2, 4)])


def heights(archive, geo, origin):
    # Match full ordered footprints, then average height to resolve stacked duplicates.
    footprints = collections.defaultdict(list)
    with archive.open('nav.xyz') as src:
        while header := src.read(5):
            source, count = struct.unpack('<BI', header)
            if source != 0:
                raise ValueError('Unexpected second nav source')
            for _ in range(count):
                size = src.read(1)[0]
                vertices = list(struct.iter_unpack('<fff', src.read(12 * size)))
                key = tuple(
                    round(v * 100) for x, _, z in vertices for v in (x - origin[0], origin[1] - z)
                )
                footprints[key].append([100 * y for _, y, _ in vertices])
    slopes = {}
    for i, (avg, _, *xy) in enumerate(geo['data']):
        options = footprints[tuple(xy)]
        ys = min(options, key=lambda h: abs(sum(h) / len(h) - avg))
        if abs(sum(ys) / len(ys) - avg) > 0.55:
            raise ValueError(f'Height mismatch on polygon {i}')
        options.remove(ys)
        if any(round(h) != avg for h in ys):
            slopes[i] = list(map(round, ys))
    if any(footprints.values()):
        raise ValueError('Unmatched navigation faces')
    return slopes


def refine_landings(tier, geo, slopes, clip):
    """Refine landings and the cave slope without changing their footprints."""
    # GRILL02 and GRILL05 on II, ROPE02 on IV. Each pair shares a >3 m edge
    # across at least 40 cm of rise. A single plane projects the distant rock
    # onto the landing. These are surveyed breaks (X, Z, surface Y in cm)
    # from the ATW1 slab/rock and solid Unity terrain, not new walkable area.
    profiles = {
        2: {
            (9915, 12296): [(26436, 21468, 0)],
            (12296, 12505): [(26053, 21503, 190), (26294, 21503, 32), (26435, 21503, 2)],
            (12505, 12526): [(26094, 21550, 157), (26293, 21550, 33), (26435, 21550, 0)],
            (12526, 12320): [(26090, 21585, 158), (26290, 21585, 35), (26429, 21585, -1)],
            (12320, 12130): [(26292, 21597, 34), (26425, 21597, 0)],
            (12130, 11846): [(26267, 21667, 44), (26400, 21667, 2)],
            (11283, 12028): [(25135, 20337, 1)],
            (12028, 11763): [(25131, 20383, 1)],
            (11763, 10557): [(25110, 20418, 1)],
            (10557, 11026): [(25111, 20421, 2)],
            (11283, 12339): [(25120, 20296, 4)],
            (12339, 11364): [(25110, 20255, 6)],
        },
        4: {
            (6356, 6498): [(5370, 34847, 6)],
            (6356, 6531): [(5345, 35101, 0)],
        },
    }
    extra = collections.defaultdict(list)
    for pair, samples in profiles.get(tier, {}).items():
        # Use the measured surface without lowering a shared edge below
        # either adjoining deck. Both faces must use the same height.
        deck = max(min(slopes[i]) for i in pair)
        for i in pair:
            extra[i].extend((x, z, max(deck, y)) for x, z, y in samples)

    def walk_profile(i, outline, triangles, height):
        if sum(tri.area for tri in triangles) != outline.area or not sh.union_all(triangles).equals(
            outline
        ):
            raise ValueError(f'Walk footprint changed on {i}')
        return [
            int(value)
            for tri in triangles
            for x, z in list(tri.exterior.coords)[:3]
            for value in (x, z, height[x, z])
        ]

    walk = {}
    for i, samples in extra.items():
        if i not in geo['terrainMask'] or i in clip:
            raise ValueError(f'Unexpected landing face {i}')
        points = np.array(geo['data'][i][2:]).reshape(-1, 2)
        outline = sh.Polygon(points)
        height = dict(zip(map(tuple, points), slopes[i], strict=True))
        for x, z, y in samples:
            if not outline.boundary.covers(sh.Point(x, z)):
                raise ValueError(f'Landing profile left its shared edge on {i}')
            height[x, z] = y
        triangles = list(sh.delaunay_triangles(sh.MultiPoint(list(height))).geoms)
        walk[i] = walk_profile(i, outline, triangles, height)
    if tier == 2:
        # The fan from the low western corner of face 1896 projects that
        # corner across the cave slope. Fit the interior diagonals to the
        # terrain-2 rock surface; shared edges keep their original heights.
        i = 1896
        points = np.array(geo['data'][i][2:]).reshape(-1, 2)
        if i not in geo['terrainMask'] or i in clip or i in walk or len(points) != 6:
            raise ValueError(f'Unexpected cave slope face {i}')
        indices = [(1, 2, 3), (1, 3, 4), (1, 4, 5), (0, 1, 5)]
        outline = sh.Polygon(points)
        triangles = [sh.Polygon(points[list(tri)]) for tri in indices]
        height = dict(zip(map(tuple, points), slopes[i], strict=True))
        walk[i] = walk_profile(i, outline, triangles, height)
    return walk


def slice_polygon(points, edges, height):
    # Intersect each crossing edge with a horizontal plane. Use only small
    # structural parts, never the hull of an entire room or static batch.
    below = points[:, 1] < height
    cut = edges[below[edges[:, 0]] != below[edges[:, 1]]]
    if len(cut) < 3:
        return None
    a, b = points[cut[:, 0]], points[cut[:, 1]]
    p = a + (b - a) * ((height - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]
    poly = sh.convex_hull(sh.multipoints(p[:, [0, 2]]))
    if not 0.035 < poly.area < 38 or np.ptp(p, axis=0).max() > 19:
        return None
    return poly


def rings(shape):
    for poly in sh.get_parts(sh.orient_polygons(shape)):
        if poly.geom_type == 'Polygon' and poly.area > 0.045:
            for ring in [poly.exterior, *poly.interiors]:
                yield np.rint(np.array(ring.coords)[:-1] * 100).astype(int).ravel().tolist()


def lid_indices(footprints):
    # Preserve holes (rooms enclosed by a continuous wall). Triangles reuse
    # the same centimetre-quantised points as the 2D cross section.
    pts = [tuple(r[i : i + 2]) for r in footprints for i in range(0, len(r), 2)]
    lookup = {xy: i for i, xy in enumerate(pts)}
    lines = [np.array(r + r[:2]).reshape(-1, 2) for r in footprints]
    section = sh.build_area(sh.node(sh.MultiLineString(lines)))
    result = []
    for tri in sh.get_parts(sh.constrained_delaunay_triangles(section)):
        ids = [lookup.get(tuple(xy)) for xy in list(tri.exterior.coords)[:3]]
        if None not in ids:
            result.extend(ids)
    return result


def altar_footprints(geo, clip, slopes):
    """Return only navigation cavities occupied by #215185 and its three consoles."""
    polygons = []
    height = {}
    for i in geo['terrainMask']:
        h, _, *v = geo['data'][i]
        if not (0 <= v[0] < 8000 and 0 <= v[1] < 5500):
            continue
        if i in clip:
            for tri in np.array(clip[i]).reshape(-1, 3, 3):
                polygons.append(sh.Polygon(tri[:, :2]))
                for x, z, y in tri:
                    height[x, z] = int(y)
        else:
            polygons.append(sh.Polygon(np.array(v).reshape(-1, 2)))
            for x, z, y in zip(v[::2], v[1::2], slopes.get(i, [h] * (len(v) // 2)), strict=True):
                height[x, z] = int(y)
    surface = sh.union_all(sh.make_valid(polygons), grid_size=1)
    holes = [
        sh.Polygon(r) for p in sh.get_parts(surface) if p.geom_type == 'Polygon' for r in p.interiors
    ]
    result = []
    for x, z in [(4550, 2050), (4453, 1882), (4744, 2050), (4453, 2218)]:
        (hole,) = [h for h in holes if sh.contains_xy(h, x, z)]
        if not 14000 < hole.area < 42000:
            raise ValueError('Check altar clearance against tier I')
        # The centre of each inset must see the entire perimeter for the fan.
        if not all(hole.covers(sh.LineString([(x, z), p])) for p in hole.exterior.coords):
            raise ValueError('Non-radial altar contour')
        ring = np.rint(list(hole.exterior.coords)[:-1]).astype(int).tolist()
        result.append([x, z, *(v for a, b in ring for v in (a, b, height[a, b]))])
    return result


def build(folder: Path, tier: int):
    from scipy.spatial.transform import Rotation

    with (
        ZipFile(folder / f'tier-{tier}-index.zip') as src,
        ZipFile(folder / f'tier-{tier}-geometry.zip') as mesh,
    ):
        report = json.loads(src.read('report.json'))
        details = json.loads(mesh.read('report.json'))
        if (
            report['assembly'] != ASSEMBLY
            or report['level'] != tier + 1
            or details['scene'] != f'level{tier + 1}'
        ):
            raise ValueError('Expected paired Spark in the Dark 0.4 archives')
        if not details['visual']:
            raise ValueError('Full geometry export required')
        origin = report['origin']
        geo = json.loads((ROOT / f'geometry-{tier}.json').read_text())
        places = json.loads((ROOT / 'places.json').read_text())
        if not np.allclose(origin, places['origins'][tier - 1]):
            raise ValueError('Wrong map origin')
        slopes = heights(src, geo, origin)
        scene = {}
        objects = {}
        with src.open(f'scene-{tier + 1}.jsonl') as f:
            next(f)
            for tid, parent, go, name, active, transform, components in map(json.loads, f):
                scene[tid] = parent, name, active, transform, components
                objects[go] = tid

        @lru_cache(None)
        def world(tid):
            if not tid:
                return np.eye(4), True
            parent, _, active, v, _ = scene[tid]
            base, on = world(parent)
            mat = np.eye(4)
            mat[:3, :3] = Rotation.from_quat(v[:4]).as_matrix() * v[7:]
            mat[:3, 3] = v[4:7]
            return base @ mat, on and active

        def project(points, tid):
            mat, _ = world(tid)
            v = points @ mat[:3, :3].T + mat[:3, 3]
            v[:, 0] -= origin[0]
            v[:, 2] = origin[1] - v[:, 2]
            return v

        links = {}
        with src.open('links.bin') as f:
            while header := f.read(12):
                component, size = struct.unpack('<qI', header)
                links[component] = f.read(size)
        known = {r[0] for r in json.loads((ROOT / 'collections.json').read_text())['archiveRows']}
        notes = {}
        errors = []
        for _group, x, z, y, _label, _possible, _enabled, tag, _name, tid in places['poi'][tier - 1]:
            if tid not in scene:
                raise ValueError(f'Unknown transform {tid}')
            p = project(np.zeros((1, 3)), tid)[0]
            errors.append(max(abs(p - [x, y, z])))
            if tag == 'Note':
                for cid, script in scene[tid][-1]:
                    if script == tag:
                        # Note.Id precedes GroupId, three aligned flags and journal PPtr.
                        key = 'n' + str(struct.unpack_from('<i', links[cid], -32)[0])
                        if key in known:
                            notes[tid] = key
        print(
            tier,
            'slopes',
            len(slopes),
            'max deviation',
            max(errors),
            'within 1 cm',
            sum(e < 0.01 for e in errors),
            'notes',
            notes,
            flush=True,
        )
        if max(errors) > 0.02:
            raise ValueError('Marker registration failed')

        walls, decks, steps = [], [], collections.defaultdict(list)

        def add_wall(points, edges):
            if points[:, 1].min() < 1.1 <= points[:, 1].max():
                shape = slice_polygon(points, edges, 1.1)
                if shape is not None:
                    walls.append(shape)

        for go, shape, *args in json.loads(mesh.read('colliders.json')):
            tid = objects[go]
            name = scene[tid][1]
            if (
                shape == 'BoxCollider'
                and re.search('floor|bridge|platform', name, re.I)
                and world(tid)[1]
            ):
                points = project(CUBE * args[3:] + args[:3], tid)
                top = points[:, 1].max()
                if abs(top) < 0.04 and np.count_nonzero(points[:, 1] > top - 0.02) == 4:
                    decks.append(sh.convex_hull(sh.multipoints(points[:, [0, 2]])))
            if (
                shape != 'BoxCollider'
                or not WALL.search(name)
                or SKIP.search(name)
                or not world(tid)[1]
            ):
                continue
            add_wall(project(CUBE * args[3:] + args[:3], tid), EDGES)
        for mid, _, _, _, count, stride, parts, instances in json.loads(mesh.read('meshes.json')):
            vertices = None
            offsets = {s: (a, n) for s, a, n in parts}
            for go, kind, *params in instances:
                tid = objects[go]
                name = scene[tid][1]
                wall = kind == 'collider' and WALL.search(name) and not SKIP.search(name)
                stair = (
                    kind == 'render'
                    and STAIR.search(name)
                    and not re.search('wall|plinth|cylinder|border|rail', name, re.I)
                )
                floor = (
                    kind == 'render'
                    and re.search('floor|platform|bridge', name, re.I)
                    and not re.search('wall|rocks|trim|decor|cave|edge|plinth|brokenpart', name, re.I)
                )
                if not (wall or stair or floor) or not world(tid)[1]:
                    continue
                if vertices is None:
                    buf = mesh.read(f'mesh/{mid}.bin')
                    vertices = np.frombuffer(buf, '<f4', count * 3).reshape(-1, 3)
                    tris = np.frombuffer(buf, f'<u{stride}', offset=count * 12).reshape(-1, 3)
                if wall:
                    add_wall(project(vertices, tid), tris[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2))
                    continue
                start, n, root = params
                if n:
                    subset = [
                        tris[a : a + k]
                        for s in range(start, start + n)
                        if s in offsets
                        for a, k in [offsets[s]]
                    ]
                    if not subset:
                        continue
                    idx = np.concatenate(subset)
                else:
                    idx = tris
                pts = project(vertices[idx.ravel()], root if n else tid).reshape(-1, 3, 3)
                # Unity clockwise winding, with map Z inverted. Keep flat tread tops.
                good = (np.ptp(pts[:, :, 1], axis=1) < 0.015) & (
                    np.cross(pts[:, 1] - pts[:, 0], pts[:, 2] - pts[:, 0])[:, 1] < -0.0002
                )
                if not stair:
                    flat = pts[good & (np.abs(pts[:, 0, 1]) < 0.04)]
                    if len(flat):
                        decks.extend(sh.polygons(flat[:, :, [0, 2]]))
                    continue
                for tri in pts[good]:
                    steps[round(tri[:, 1].mean() * 100)].append(sh.Polygon(tri[:, [0, 2]]))

        # Use the previously reviewed play area to exclude decorative geometry.
        def boundary(rows):
            return sh.build_area(
                sh.node(
                    sh.MultiLineString(
                        [np.array(p + [p[0], p[1]]).reshape(-1, 2) / 100 for _, rs in rows for p in rs]
                    )
                )
            )

        rooms = [boundary([r]) for r in geo['plans'][0] if r[0] == 1][0]
        mask = rooms.buffer(1.35, quad_segs=2)
        # Retain flat floor tops at the reference level, including areas
        # underneath props. A floor collider does not imply walkability.
        floor = sh.union_all(sh.make_valid(decks), grid_size=0.02).intersection(mask)
        floor = floor.buffer(0.05, quad_segs=1).buffer(-0.05, quad_segs=1).simplify(0.05)
        tiles = list(rings(floor))
        print(tier, 'decks', len(decks), len(tiles), round(floor.area), flush=True)
        section = sh.union_all(walls, grid_size=0.02).intersection(mask).simplify(0.045)
        footprints = list(rings(section))
        all_floors = sh.union_all([boundary([r]) for r in geo['plans'][0]]).buffer(0.7)
        treads = []
        for h, polys in sorted(steps.items()):
            if -1550 <= h <= 1000:
                for p in sh.get_parts(sh.union_all(polys, grid_size=0.01).intersection(all_floors)):
                    if p.geom_type == 'Polygon' and 0.075 < p.area < 9:
                        treads.extend([[h, *r] for r in rings(p.simplify(0.035))])
        print(
            tier,
            'walls',
            len(walls),
            len(footprints),
            'area',
            round(section.area),
            'stairs',
            len(treads),
            flush=True,
        )
        # Some raw navigation faces are only partially inside the reviewed
        # boundary. Clip the triangle fan rather than extending it to its apex.
        clip = {}
        safe = sh.union_all([boundary([r]) for r in geo['outlines']]).buffer(0.07, quad_segs=1)
        sh.prepare(safe)
        for i in geo['terrainMask']:
            avg, _, *xy = geo['data'][i]
            pts = np.array(xy).reshape(-1, 2) / 100
            if sh.covers(safe, sh.Polygon(pts)):
                continue
            h = np.array(slopes.get(i, [avg] * len(pts)))
            clip[i] = []
            for k in range(2, len(pts)):
                idx = [0, k - 1, k]
                triangle = sh.Polygon(pts[idx])
                if triangle.area < 0.0001:
                    continue
                plane = np.linalg.solve(np.column_stack((pts[idx], np.ones(3))), h[idx])
                inside = triangle.intersection(safe)
                for frag in sh.get_parts(sh.constrained_delaunay_triangles(inside)):
                    for x, z in list(frag.exterior.coords)[:3]:
                        clip[i].extend(
                            [round(x * 100), round(z * 100), round(float(plane @ [x, z, 1]))]
                        )
        print(tier, 'clip', len(clip), flush=True)
        result = dict(
            slopes=slopes,
            clip=clip,
            tiles=tiles,
            deck=lid_indices(tiles),
            walls=footprints,
            caps=lid_indices(footprints),
            stairs=treads,
            notes=notes,
        )
        walk = refine_landings(tier, geo, slopes, clip)
        if walk:
            result['walk'] = walk
        if tier == 1:
            result['altar'] = altar_footprints(geo, clip, slopes)
        (ROOT / f'survey-{tier}.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')
        world.cache_clear()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--tier', type=int, choices=range(1, 5))
    args = parser.parse_args()
    for tier in [args.tier] if args.tier else range(1, 5):
        build(args.folder, tier)
