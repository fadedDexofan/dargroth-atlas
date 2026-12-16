# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","shapely>=2.1,<3"]
# ///
"""Recessed visual backing between the reviewed plan and the navigation floor."""

import json
from pathlib import Path

import numpy as np
import shapely as sh
from terrain_source import ground

ROOT = Path(__file__).resolve().parents[1] / 'web/data/v0.4'


def area(rings):
    lines = [np.array(r + r[:2]).reshape(-1, 2) / 100 for r in rings]
    return sh.build_area(sh.node(sh.MultiLineString(lines)))


def wall_pockets(plan, walls, tier):
    # Rooms can leave a closed, unmodelled cavity behind a diagonal wall.
    # Require both wall contact and a bounded single-module footprint.
    pockets = []
    sh.prepare(walls)
    for component in sh.get_parts(plan):
        for hole in component.interiors:
            p = sh.Polygon(hole)
            # The FloorWoodHole_2x1I modules in BlackLibrary can abut
            # a wall. Never close either opening as a masonry pocket.
            if tier == 4 and (
                sh.contains_xy(p, 204.6333, 349.2833) or sh.contains_xy(p, 216.6333, 317.2833)
            ):
                continue
            if p.area <= 16 and p.length <= 18 and walls.intersects(p):
                pockets.append(p)
    return pockets


def coverage(geo, survey, backing):
    """Project the area excluded from automatic patches on the main storey."""
    tris = []

    def fan(xy):
        pts = np.array(xy).reshape(-1, 2)
        tris.extend(pts[[0, j - 1, j]] for j in range(2, len(pts)))

    # Keep the three isolated spider pits empty. None overlaps a measured
    # floor or a grille. Preserve their source order in the centimetre-grid
    # union, where removing them changes rounding even in distant rooms.
    # This exclusion is never drawn and does not enter the traversal mask.
    pits = {i for i in geo['serviceFaces'] if geo['data'][i][0] > 160}
    for i in sorted(set(geo['terrainMask']) | pits):
        # A lower room can lie directly under a broken lip. Face 257 on
        # tier I is eight metres down and cannot support the upper ledge.
        h, _, *xy = geo['data'][i]
        if max(survey['slopes'].get(str(i), [h])) < -160:
            continue
        clipped = survey['clip'].get(str(i))
        if clipped is None:
            fan(xy)
        else:
            tris.extend(np.array(clipped).reshape(-1, 3, 3)[:, :, :2])
    for step in survey['stairs']:
        if step[0] >= -160:
            fan(step[1:])
    tiles = np.concatenate(survey['tiles']).reshape(-1, 2)
    tris.extend(tiles[survey['deck']].reshape(-1, 3, 2))
    tris.extend(np.array(backing).reshape(-1, 3, 2))
    return sh.union_all(sh.polygons(np.array(tris) / 100), grid_size=0.01)


# Verified grille recesses, keyed by tier. Each row gives an interior X/Z,
# the number of closed gaps at the rim and the largest allowed gap in m².
# Source transform IDs distinguish these from nearby shafts and broken tiles.
GRILLE_RIMS = {
    1: [
        (159.5, 204.5, 2, 0.4),  # 180320
        (163.5, 213.5, 3, 0.4),  # 180689
        (79.5, 240.5, 1, 2.42),  # 180548
        (147.5, 227.5, 2, 0.61),  # 346319
        (111.5, 221.5, 1, 1.08),  # 346309
        (100, 212.5, 1, 0.02),  # 180793
        (84, 252, 1, 0.73),  # 180894
        (63.5, 251.5, 1, 1.84),  # 180752
    ],
    2: [
        (169, 63.5, 1, 1.41),  # 238300
        (146.5, 112.5, 1, 1.27),  # 461185
        (143.5, 87.5, 1, 0.58),  # 461190
        (131.5, 183, 1, 1.33),  # 239249
        (127, 112.5, 1, 2.44),  # 258944
        (108, 118, 1, 1.6),  # 461181
        (83.5, 171.5, 1, 1.6),  # 461183
        (43, 167, 1, 1.14),  # 461187
        (254, 206, 1, 0.26),  # 250790
        (243.5, 230.5, 1, 1.64),  # 250792
    ],
    3: [
        (194, 140.5, 1, 2.39),  # 250087
        (186, 118, 1, 1.56),  # 484609
        (178, 149, 1, 1.09),  # 484608
        (151, 95.5, 1, 0.12),  # 252023
        (145, 173, 2, 1.42),  # 251872
        (142.5, 163.5, 2, 0.55),  # 484610
        (141.5, 168, 2, 0.46),  # 481491
        (140, 118.5, 1, 0.93),  # 484612
        (121, 85.5, 1, 1.52),  # 257032
        (110, 101, 1, 0.7),  # 484613
        (110, 118, 1, 0.89),  # 251529
        (82.5, 173.5, 1, 1.85),  # 484611
    ],
    4: [
        (179, 89.5, 1, 0.92),  # 573682
        (163, 108, 1, 1.24),  # 298085
        (39.5, 308, 1, 2.32),  # 483463
        (32.5, 311.5, 1, 1.69),  # 469691
    ],
}


def grille_seams(tier, geo, survey, backing):
    """Join reviewed grille pockets to the diagram only."""
    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    walls = area(survey['walls'])
    pockets = wall_pockets(plan, walls, tier)
    visible = coverage(geo, survey, backing).union(walls)
    outline = plan.buffer(0.01)
    sh.prepare(outline)
    triangles = []
    for x, z, count, limit in GRILLE_RIMS[tier]:
        (pocket,) = [p for p in pockets if sh.contains_xy(p, x, z)]
        room = sh.box(x - 3, z - 3, x + 3, z + 3)
        gaps = [
            gap
            for gap in sh.get_parts(room.difference(visible))
            # Centimetre rounding can separate two matching edges by millimetres.
            if gap.distance(pocket) <= 0.005
            and room.boundary.disjoint(gap)
            # The 1.6 m backing stops short of the far rim. Ignore slivers
            # on the wall itself, where there may be a real opening.
            and gap.distance(walls) > 1
            and outline.covers(gap)
        ]
        if len(gaps) != count:
            raise ValueError('Review the planted grille edges')
        for gap in gaps:
            if gap.area > limit or gap.interiors:
                raise ValueError('Unexpected size or shape of grille gap')
            triangles.extend(sh.get_parts(sh.constrained_delaunay_triangles(gap)))
    if tier == 1:
        # The same setback also leaves two enclosed wedges between the
        # backing and navigation edges beside the grilles, off the rim.
        for bounds, corners in [
            (sh.box(82.69, 240.52, 82.91, 240.91), 4),  # #180548, faces 1119 and 1950
            (sh.box(149.59, 228.09, 150.61, 228.71), 6),  # #346319, faces 1229 and 1759
        ]:
            (gap,) = sh.get_parts(bounds.buffer(0.02).difference(visible))
            if (
                gap.interiors
                or len(gap.exterior.coords) != corners + 1
                or not bounds.covers(gap)
                or not plan.covers(gap)
            ):
                raise ValueError('Review the grille wedges')
            triangles.extend(sh.get_parts(sh.constrained_delaunay_triangles(gap)))
    xy = sh.get_coordinates(triangles).reshape(-1, 4, 2)[:, :3]
    return np.rint(xy * 100).astype(int).ravel().tolist()


def shaft_rings(geo, survey, backing):
    """Tier I Storage_01 broken floors, as depth followed by X/Z pairs in cm."""
    visible = coverage(geo, survey, backing).union(area(survey['walls']))
    result = []
    # ROOM_WITH_ROPE #179913 has rock faces down to -12 m. At the east
    # opening the broken floor in ROOMDOWN #179755 starts at -8 m.
    for x, z, depth in [(51.5, 210.5, -1200), (91.5, 214.5, -800)]:
        room = sh.box(x - 4, z - 4, x + 4, z + 4)
        (gap,) = [p for p in sh.get_parts(room.difference(visible)) if sh.contains_xy(p, x, z)]
        if room.boundary.intersects(gap) or gap.interiors:
            raise ValueError('Review the Storage_01 shaft boundary')
        rim = sh.get_coordinates(gap.simplify(0.01).exterior)[:-1]
        result.append([depth, *np.rint(rim * 100).astype(int).ravel().tolist()])
    return result


def measured_edges(tier, plan, descents, visible):
    # Broken floor lips and other tiles can be missing from both the deck
    # survey and the navigation bake. Use only substantial ATW1 floor faces
    # within 8 cm of zero, inside the same play area as the deck survey.
    index = json.loads((ROOT / 'world/index.json').read_bytes())
    faces = np.concatenate(list(ground(index, tier, floors_only=True)))
    floor = sh.union_all(sh.polygons(faces), grid_size=0.01)
    footprint = plan.buffer(1.35, quad_segs=2)
    if tier == 1:
        # Floor_BrokenPart8 #215308 at the end of the barracks. The plan
        # buffer cuts through the slab 46 cm short of its measured edge.
        # Extend the clip only around this loose tile, not across the break.
        footprint = footprint.union(sh.box(217.4, 334.65, 218.78, 336.04))
    bounded = floor.intersection(footprint).difference(descents)
    # The 12 cm setback for inferred supports would leave a black slit
    # beside face 2911. A measured tile can meet the descent itself.
    missing = bounded.difference(visible)
    parts = sh.get_parts(sh.set_precision(missing, 0.01))
    # Centimetre rounding can leave subpixel cracks against a diagonal deck.
    # Overlap the joint by two grid units, clipping back to the measured
    # floor *after* simplification so that stairs and openings stay clear.
    patches = sh.set_precision(sh.union_all(parts[sh.area(parts) >= 0.015]), 0)
    extended = patches.buffer(0.02, quad_segs=1, join_style='mitre', mitre_limit=1).simplify(0.015)
    pieces = sh.get_parts(sh.set_precision(extended.intersection(bounded), 0.01))
    polygons = pieces[sh.get_dimensions(pieces) == 2]
    tris = sh.get_parts(sh.constrained_delaunay_triangles(polygons))
    xy = sh.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
    return np.rint(xy * 100).astype(int).ravel().tolist()


def portal_stairs(geo):
    """Find the low navigation islands outside and beneath the tier IV stairs."""
    # Lift and museum (#573001 and #573002). The lower flights span
    # X 210.63..214.63. The upper flights start at Y 2.50, with no floor
    # beneath. Match complete low faces only, preserving the room that
    # touches an exterior face at (217.02, 363.43) and all stair slopes.
    omit = set()
    for left, right, near, far, count in [
        (21503, 21702, 36343, 36938, 3),
        (21503, 21702, 28608, 29110, 3),
        (20827, 21025, 36343, 37008, 2),
        (20827, 21025, 28655, 29110, 5),
        (20955, 21608, 27768, 28165, 7),
        (21002, 21515, 37277, 37685, 3),
        (21608, 21643, 37113, 37230, 1),
    ]:
        faces = {
            i
            for i, (y, _, *xy) in enumerate(geo['data'])
            if 0 <= y <= 124
            and min(xy[::2]) >= left
            and max(xy[::2]) <= right
            and min(xy[1::2]) >= near
            and max(xy[1::2]) <= far
        }
        if len(faces) != count or faces.intersection(geo['serviceFaces']):
            raise ValueError('Review the tier IV portal stairs')
        omit.update(faces)
    bays = [sh.Polygon(np.array(geo['data'][i][2:]).reshape(-1, 2) / 100) for i in omit]
    if abs(sh.union_all(bays).area - 47.09815) > 1e-6:
        raise ValueError('Review the tier IV stair footprints')
    return omit


def trim_backing(result, walls, floor):
    # The 1.60 m support buffer extends into the void behind each lower
    # flight. Stop at the measured outer walls. Follow the bevel on the
    # west side of the lift to keep the long adjoining edge unchanged.
    cut = sh.union_all(
        [
            sh.Polygon(
                [
                    (207.67, 290.41),
                    (208.30, 291.04),
                    (210.44, 291.04),
                    (210.44, 284.02),
                    (207.67, 284.02),
                ]
            ),
            sh.box(214.82, 284.02, 218.24, 291.04),
            sh.box(207.04, 363.54, 210.44, 370.56),
            sh.box(207.04, 362.99, 208.64, 363.54),
            sh.box(214.82, 363.54, 218.24, 370.56),
        ]
    )
    if cut.intersection(walls).area or cut.intersection(floor).area:
        raise ValueError('Review the tier IV portal walls')
    return subtract_backing(result, cut)


def altar_voids(survey):
    """The surveyed navigation holes owned by the Collider and its consoles."""
    return sh.union_all(
        [
            sh.Polygon(np.asarray(profile[2:]).reshape(-1, 3)[:, :2] / 100)
            for profile in survey.get('altar', [])
        ]
    )


def subtract_backing(result, cut, *, exact=False):
    """Clip only intersecting triangles. Preserve other rooms byte for byte."""
    triangles = np.array(result).reshape(-1, 3, 2)
    faces = sh.polygons(triangles / 100)
    remove = sh.relate_pattern(faces, cut, '2********')
    trimmed = sh.union_all(faces[remove]).difference(cut, grid_size=0 if exact else 0.01)
    pieces = sh.get_parts(sh.constrained_delaunay_triangles(trimmed))
    xy = sh.get_coordinates(pieces).reshape(-1, 4, 2)[:, :3]
    # A snap around the Collider footprint can extend a triangle beyond
    # the original measured floor. Keep those intersections at sub-cm precision.
    clipped = np.around(xy * 100, 8) if exact else np.rint(xy * 100).astype(int)
    return triangles[~remove].ravel().tolist() + clipped.ravel().tolist()


def build(tier):
    geometry = ROOT / f'geometry-{tier}.json'
    geo = json.loads(geometry.read_text())
    if tier == 4:
        # Generate the original support before making the local cut. Changing
        # the input union first can alter the triangulation in other rooms.
        omit = portal_stairs(geo)
        geo['terrainMask'] = sorted(set(geo['terrainMask']) | omit)
    survey = json.loads((ROOT / f'survey-{tier}.json').read_text())
    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    walls = area(survey['walls'])
    floor = area(survey['tiles'])
    flat, ramps = [], []
    for i in geo['terrainMask']:
        h, _, *xy = geo['data'][i]
        ys = survey['slopes'].get(str(i), [h])
        if max(ys) < -200 or min(ys) > 100:
            continue
        poly = sh.Polygon(np.array(xy).reshape(-1, 2) / 100)
        if min(ys) >= -10 and max(ys) <= 42:
            flat.append(poly)
        elif min(ys) < -10:
            ramps.append(poly)
    ramps.extend(
        sh.Polygon(np.array(r[1:]).reshape(-1, 2) / 100) for r in survey['stairs'] if -220 < r[0] < 40
    )
    descents = sh.union_all(sh.make_valid(ramps), grid_size=0.02)
    protected = descents.buffer(0.12, quad_segs=1)
    nav = sh.union_all(sh.make_valid(flat), grid_size=0.02)
    pockets = wall_pockets(plan, walls, tier)
    # Limit support to the reviewed room outline. Keep stairwells and
    # descending passages clear, including their margins.
    footprint = sh.union_all([plan, *pockets])
    support = footprint.intersection(walls.buffer(1.6, quad_segs=1).union(floor))
    support = support.union(sh.union_all(pockets))
    support = support.difference(protected).difference(nav.buffer(-0.08, quad_segs=1))
    support = support.simplify(0.055)
    tris = sh.get_parts(sh.constrained_delaunay_triangles(support))
    result = (
        np.rint(sh.get_coordinates(tris).reshape(-1, 4, 2)[:, :3] * 100).astype(int).ravel().tolist()
    )
    if tier == 1:
        # A triangular crack between level navigation faces near the altar.
        # Require a closed contour inside the plan and away from ramps.
        for component in sh.get_parts(nav):
            for hole in component.interiors:
                gap = sh.Polygon(hole)
                if (
                    len(hole.coords) == 4
                    and gap.area < 0.006
                    and gap.length < 0.35
                    and sh.box(0, 0, 80, 55).covers(gap)
                    and plan.covers(gap)
                    and protected.disjoint(gap)
                ):
                    result.extend(
                        np.rint(sh.get_coordinates(hole)[:3] * 100).astype(int).ravel().tolist()
                    )
    visible = coverage(geo, survey, result).union(walls)
    result.extend(measured_edges(tier, plan, descents, visible))
    if tier == 1:
        result = subtract_backing(result, altar_voids(survey), exact=True)
    if tier == 4:
        result = trim_backing(result, walls, floor)
        geo['terrainMask'] = [i for i in geo['terrainMask'] if i not in omit]
        if geo != json.loads(geometry.read_text()):
            geometry.write_text(json.dumps(geo, separators=(',', ':')) + '\n')
    return result


if __name__ == '__main__':
    for tier in range(1, 5):
        tri = build(tier)
        print(tier, len(tri) // 6, flush=True)
        (ROOT / f'backing-{tier}.json').write_text(json.dumps(tri, separators=(',', ':')) + '\n')
        geo = json.loads((ROOT / f'geometry-{tier}.json').read_bytes())
        path = ROOT / f'survey-{tier}.json'
        survey = json.loads(path.read_bytes())
        if tier == 1:
            survey['shafts'] = shaft_rings(geo, survey, tri)
        survey['grilleSeams'] = grille_seams(tier, geo, survey, tri)
        path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')
