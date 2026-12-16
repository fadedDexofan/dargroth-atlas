# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3","Pillow>=10"]
# ///
"""Extract surveyed outcrop contours for the floor plan from visual geometry."""

import argparse
import json
from pathlib import Path

import numpy as np
import shapely as sh
from build_foundations import area, wall_pockets
from build_survey import ROOT, lid_indices, rings
from terrain_source import ground, world_faces


def cut(tris, h):
    below = tris[:, :, 1] < h
    mixed = below.any(axis=1) & ~below.all(axis=1)
    a = tris[mixed].astype(float)
    b = np.roll(a, 1, axis=1)
    hit = (a[:, :, 1] < h) != (b[:, :, 1] < h)
    a, b = a[hit], b[hit]
    xy = a + (b - a) * ((h - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]
    return xy[:, [0, 2]].reshape(-1, 2, 2)


def silhouette(rocks, h):
    segments = cut(rocks, h)
    edges = sh.multilinestrings(np.round(segments, 2))
    loops = sh.get_parts(sh.polygonize(sh.get_parts(sh.node(edges))))
    return sh.union_all(loops[sh.area(loops) > 0.008])


def barracks(geo, survey):
    """Recover the landing across the break in the tier I barracks."""
    # BrockenCorridor / Room1x3s (#295353). Floor4m_Atl002 transforms
    # 221163, 221162 and 221159 abut on Z=340.5 and 344.5. The original
    # outline excluded this detached patch before the survey was clipped.
    room = sh.box(217.5, 336.5, 221.5, 348.5)
    # Include the baked doorstep just north of the first floor panel.
    scope = sh.box(217.5, 336, 221.5, 348.5)
    faces = {
        i: sh.Polygon(np.array(xy).reshape(-1, 2) / 100)
        for i, (h, _, *xy) in enumerate(geo['data'])
        if 0 <= h <= 120 and 21750 <= xy[0] <= 22150 and 33600 <= xy[1] <= 34850
    }
    nav = sh.union_all(list(faces.values()), grid_size=0.01)
    if (
        len(faces) != 18
        or not scope.covers(nav)
        or nav.geom_type != 'Polygon'
        or faces.keys() & set(geo['serviceFaces'])
        or any(str(i) in survey['clip'] for i in faces)
        or not all(sh.contains_xy(nav, x, z) for x, z in [(218.92, 342.17), (220.51, 337.82)])
    ):
        raise ValueError('Review the tier I barracks navigation')
    # The player correction cubes to the east are not a navigation mesh.
    # Only use the 18 original faces. Never connect across the chasm.
    geo['terrainMask'] = sorted(set(geo['terrainMask']) | faces.keys())
    for sections, shape in [(geo['plans'][0], room), (geo['outlines'], nav)]:
        loops = next(rs for level, rs in sections if level == 1)
        present = area(loops)
        if not present.covers(shape):
            if present.intersects(shape):
                raise ValueError('Partial barracks outline')
            loops.extend(rings(shape))

    index = json.loads((ROOT / 'world/index.json').read_bytes())
    index['tiers'][0] = [
        tile
        for tile in index['tiers'][0]
        if scope.intersects(sh.box(tile[1], tile[2], tile[1] + tile[4], tile[2] + tile[4]))
    ]
    panels = np.concatenate(list(ground(index, 1, floors_only=True)))
    floor = sh.union_all(sh.polygons(panels), grid_size=0.01)
    if not floor.covers(nav) or not floor.covers(room):
        raise ValueError('Missing ATW1 floor under barracks')

    # Static batching can omit the back face of a wall. Close the room's
    # measured 1.10 m section at the tile edges, keeping the doorway open.
    edges = [room.boundary]
    for vertices, ids in world_faces(index, 1, {0}):
        segments = cut(vertices[ids], 1.1)
        if len(segments):
            portion = sh.multilinestrings(segments).intersection(room)
            if not portion.is_empty:
                edges.append(portion)
    lines = sh.union_all(edges, grid_size=0.01)
    cells = sh.get_parts(sh.polygonize(sh.get_parts(lines)))
    sides = sh.union_all([cell for cell in cells if not cell.intersects(nav)])
    # Ignore detached fragments inside the landslide, keeping only side walls.
    sides = sh.union_all([s for s in sh.get_parts(sides) if s.intersects(room.boundary)])
    if sides.intersects(nav) or len(sh.get_parts(sides)) != 2 or not 6 < sides.area < 8:
        raise ValueError('Review the barracks wall section')
    # The generic survey may recover part of this detached landing. The
    # measured section owns the room, so do not overlay those generic solids
    # or discard anything outside the room boundary.
    for name, key, shape in [('tiles', 'deck', room), ('walls', 'caps', sides.simplify(0.025))]:
        previous = area(survey[name])
        measured = area(list(rings(shape)))
        if previous.intersection(room).symmetric_difference(measured).area == 0:
            continue
        outside = sh.difference(previous, room, grid_size=0.01)
        loops = list(rings(sh.union(outside, measured, grid_size=0.01), min_area=0))
        joined = area(loops)
        if not sh.difference(joined, room, grid_size=0.01).equals(outside):
            raise ValueError('Barracks repair changed the surrounding survey')
        survey[name] = loops
        survey[key] = lid_indices(loops)


def fallen_deck(materials):
    """Read the upper stone faces of the tier II barracks, in millimetres."""
    # Floor4m_Atl002 #240224 and Floor_BrokenPart1 #245047 are on
    # different planes. Keep the damaged edges of the actual floor tiles.
    frames = [
        ([207.83768, -0.33956, 91.97094], [0.01774, 0.98568, -0.16768]),
        ([206.05904, -2.98617, 77.17365], [0.19533, 0.93606, -0.29265]),
    ]
    index = json.loads((ROOT / 'world/index.json').read_bytes())
    scope = sh.box(195, 73, 218, 99)
    index['tiers'][1] = [
        tile
        for tile in index['tiers'][1]
        if scope.intersects(
            sh.box(tile[1], tile[2], tile[1] + tile[4], tile[2] + tile[4]).buffer(tile[5])
        )
    ]
    panels = []
    for vertices, ids in world_faces(index, 2, {2}):
        tri = vertices[ids].astype(float)
        inside = sh.contains_xy(scope, tri[:, :, 0], tri[:, :, 2]).all(axis=1)
        tri = tri[inside & (tri[:, :, 1] < 0.8).all(axis=1)]
        # Reflected winding. Require all three corners on the measured plane
        # within two quantization steps of the ATW1 vertices.
        normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        for origin, up in frames:
            aligned = np.abs((tri - origin) @ up).max(axis=1) < 0.002
            panels.extend(tri[aligned & (normal[:, 1] < -0.0001)])
    if len(panels) != 106:
        raise ValueError('Review the tilted tier II barracks floor')
    panels = np.array(panels)[:, :, [0, 2, 1]]
    deck = np.rint(panels * 1000).astype(int).ravel().tolist()
    return deck, backing_edges(index, panels, materials)


def barracks_materials(materials):
    names = [materials[key][0] for key in sorted(materials)]
    selected = []
    for name in ('MAT_Rocks_NoCut', 'MAT_PlinthGrill_056ATL_TileBronza_NoCut', 'MAT_Wall_201ATL_NoCut'):
        positions = [i for i, candidate in enumerate(names) if candidate == name]
        if len(positions) != 1:
            raise ValueError(f'Expected one barracks surface named {name}')
        selected.append(positions[0])
    return tuple(selected)


def backing_edges(index, panels, materials):
    """Fit the relief backing to two broken edges without changing 3D or navigation."""
    backing = np.array(json.loads((ROOT / 'backing-2.json').read_bytes())).reshape(-1, 6)

    def source(xz):
        # Offset into the flat backing array. Keep the ordered XZ signature
        # in centimetres so a different triangulation cannot move the cut.
        (i,) = np.flatnonzero((backing == xz).all(axis=1))
        return dict(offset=int(i) * 6, source=xz, corners=[], fill=[])

    def geometry(materials, scope):
        for vertices, ids in world_faces(index, 2, None, materials=materials):
            tri = vertices[ids][:, :, [0, 2, 1]].astype(float)
            near = (tri[:, :, 2].min(axis=1) < 0.1) & (tri[:, :, 2].max(axis=1) > -3)
            tri = tri[near]
            yield from tri[sh.intersects(sh.polygons(tri[:, :, :2]), scope)]

    def top(tris, xz):
        candidates = []
        for tri in tris:
            if sh.Polygon(tri[:, :2]).intersects(sh.Point(xz)):
                matrix = np.column_stack([tri[:, :2], np.ones(3)])
                if np.linalg.det(matrix):
                    candidates.append(np.linalg.solve(matrix, tri[:, 2]) @ [*xz, 1])
        if not candidates:
            raise ValueError(f'No measured supporting surface at X{xz[0]:.3f} Z{xz[1]:.3f}')
        return max(candidates)

    # The eastern backing runs past the floor onto MAT_Rocks_NoCut.
    # Ignore spider webs, which are above the actual rock.
    stone, grille, wall = barracks_materials(materials)
    rock = list(geometry({stone}, sh.box(210, 84, 211, 85)))
    small = source([20966, 8404, 21017, 8417, 21020, 8408])
    large = source([21017, 8417, 20966, 8404, 20903, 8473])
    for face, corner in [(small, 1), (small, 2), (large, 0)]:
        xz = np.array(face['source']).reshape(3, 2)[corner] / 100
        face['corners'].append(
            [corner, *np.rint(xz * 1000).astype(int).tolist(), round(float(top(rock, xz)) * 1000, 1)]
        )

    # Project the actual bronze grille and wall onto ABC.
    # AD is the tangent keeping both inside ABD, on the original slope.
    west = source([19914, 8892, 19836, 8983, 19948, 8915])
    a, b, c = np.array(west['source']).reshape(3, 2) / 100
    abc = sh.Polygon([a, b, c])
    obstacles = np.array(list(geometry({grille, wall}, abc)))
    occupied = sh.union_all(sh.polygons(obstacles[:, :, :2])).intersection(abc)
    coords = sh.get_coordinates(occupied)
    u, v = np.linalg.solve(np.array([b - a, c - a]).T, (coords - a).T)
    along = np.max(v / (u + v))
    d = b + along * (c - b)
    if not 0 < along < 1 or not np.isclose(d[0], coords[:, 0].max(), rtol=0, atol=1e-8):
        raise ValueError('Review the wall and grille at the barracks edge')

    # Meet the exact stone rim before quantising its vertices to mm.
    # The unmodified plate already covers DHPC. ADH and AHP close
    # the exposed edge without lowering the wall or the adjacent rock.
    plate = sh.union_all(sh.polygons(panels[:, :, :2]))
    _, h = sh.get_coordinates(sh.LineString([d, (d[0], a[1])]).intersection(plate))
    p, _ = sh.get_coordinates(sh.LineString([a, c]).intersection(plate))
    if not plate.buffer(1e-8).covers(sh.Polygon([d, h, p, c])):
        raise ValueError('Review the broken edge of the barracks floor')
    rounded = np.rint(panels * 1000) / 1000
    height = (1 - along) * top(rounded, b) + along * top(rounded, c)

    # Replacement corner = [index, X, Z, Y]. Extra faces = flat XZY triples.
    # All relief coordinates use millimetres, including sub-mm edge contacts.
    def point(xz, y):
        return [round(float(value) * 1000, 3) for value in (*xz, y)]

    A, D = point(a, 0), point(d, height)
    H, P = point(h, top(panels, h)), point(p, top(panels, p))
    west['corners'] = [[2, *D]]
    west['fill'] = A + D + H + A + H + P
    return [small, large, west]


def outcrops(geo, survey, low):
    """Use only the 1.10 m rock cut outside reviewed paths and existing walls."""
    rock = area(low)
    # A wall extrusion must not seal an underpass. Protect even the navigation
    # faces at other elevations and the full treads, not just their centrelines.
    paths = [area(rows) for _, rows in geo['outlines']]
    floors = [geo['data'][i][2:] for i in geo['terrainMask']]
    floors.extend(s[1:] for s in survey['stairs'])
    faces = [sh.Polygon(np.array(xy).reshape(-1, 2) / 100) for xy in floors]
    nearby = rock.buffer(0.25, quad_segs=2)
    sh.prepare(nearby)
    occupied = sh.union_all(
        [area(survey['walls']), *paths, *sh.make_valid([p for p in faces if nearby.intersects(p)])]
    )
    # Keep a margin for simplification and rounding to centimetres. Omit
    # tiny slivers, and reject a build if its exported caps obscure a path.
    mask = rock.difference(occupied.buffer(0.17, quad_segs=4))
    sections = sh.union_all([p for p in sh.get_parts(mask) if p.area >= 0.25]).simplify(0.14)
    footprints = list(rings(sections.difference(occupied.buffer(0.02, quad_segs=1))))
    if area(footprints).intersects(occupied):
        raise ValueError('Rock wall intersects existing terrain')
    return dict(rings=footprints, caps=lid_indices(footprints))


def build(folder, survey, geo, tier):
    from build_explorer import surfaces

    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    rocks = np.concatenate([t for k, t in surfaces(folder, tier, precise=True) if k == 1])
    near = plan.buffer(2, quad_segs=1)

    def layer(h):
        shape = silhouette(rocks, h).intersection(near)
        return shape.buffer(0.065, quad_segs=1).buffer(-0.065, quad_segs=1).simplify(0.062)

    low = layer(1.1)
    high = layer(2.25).intersection(low).simplify(0.075)
    walls = area(survey['walls'])
    pockets = wall_pockets(plan, walls, tier)
    print(tier, low.area, high.area, len(pockets), flush=True)
    return [list(rings(x)) for x in (low, high, sh.union_all(pockets))]


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument(
        'folder', nargs='?', type=Path, help='Export directory. Omit to reuse existing contours.'
    )
    parser.add_argument(
        '--atlas-export', required=True, type=Path, help='Matched map+icons source for the World tiles'
    )
    args = parser.parse_args()
    folder = args.folder
    from build_art import Export

    materials = Export(args.atlas_export).materials
    for tier in range(1, 5):
        path = ROOT / f'survey-{tier}.json'
        contours = ROOT / f'contours-{tier}.json'
        survey = json.loads(path.read_text())
        geometry = ROOT / f'geometry-{tier}.json'
        geo = json.loads(geometry.read_text())
        if tier == 1:
            barracks(geo, survey)
            if geo != json.loads(geometry.read_text()):
                geometry.write_text(json.dumps(geo, separators=(',', ':')) + '\n')
        if tier == 2:
            survey['fallenDeck'], survey['backingEdges'] = fallen_deck(materials)
        if folder:
            rows = build(folder, survey, geo, tier)
            contours.write_text(json.dumps(rows, separators=(',', ':')) + '\n')
        else:
            rows = json.loads(contours.read_text())
        survey['outcrops'] = outcrops(geo, survey, rows[0])
        print(tier, 'rock contours', len(survey['outcrops']['rings']), flush=True)
        path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')
