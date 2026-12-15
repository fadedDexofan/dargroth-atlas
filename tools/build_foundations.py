# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","shapely>=2.1,<3"]
# ///
"""Recessed visual backing between the reviewed plan and the navigation floor."""

import json
from pathlib import Path

import numpy as np
import shapely as sh
from build_terrain import ground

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
    """Project the main storey drawn by terrain() before adding furniture."""
    tris = []

    def fan(xy):
        pts = np.array(xy).reshape(-1, 2)
        tris.extend(pts[[0, j - 1, j]] for j in range(2, len(pts)))

    for i in geo['terrainMask']:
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


def grille_seams(geo, survey, backing):
    """Tier I relief only. Join the two planted grille pockets to the corridor."""
    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    walls = area(survey['walls'])
    pockets = wall_pockets(plan, walls, 1)
    visible = coverage(geo, survey, backing).union(walls)
    # CorridorBig_04 grillVertical #180320 and CorridorBig_03 grillBottom
    # #180689. The plan extends beyond the 1.6 m backing at these grilles.
    # Keep only closed gaps on their rims, never the broken tiles to the east.
    triangles = []
    for x, z, count in [(159.5, 204.5, 2), (163.5, 213.5, 3)]:
        (pocket,) = [p for p in pockets if sh.contains_xy(p, x, z)]
        room = sh.box(x - 3, z - 3, x + 3, z + 3)
        gaps = [
            gap
            for gap in sh.get_parts(room.difference(visible))
            if gap.intersects(pocket) and room.boundary.disjoint(gap)
        ]
        if len(gaps) != count:
            raise ValueError('Review the planted grille edges')
        for gap in gaps:
            if gap.area > 0.4 or gap.interiors or not plan.buffer(0.01).covers(gap):
                raise ValueError('Unexpected grille gap outside the corridor plan')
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
    bounded = floor.intersection(plan.buffer(1.35, quad_segs=2)).difference(descents)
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


def build(tier):
    geo = json.loads((ROOT / f'geometry-{tier}.json').read_text())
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
    return result


if __name__ == '__main__':
    for tier in range(1, 5):
        tri = build(tier)
        print(tier, len(tri) // 6, flush=True)
        (ROOT / f'backing-{tier}.json').write_text(json.dumps(tri, separators=(',', ':')) + '\n')
        if tier == 1:
            geo = json.loads((ROOT / 'geometry-1.json').read_bytes())
            path = ROOT / 'survey-1.json'
            survey = json.loads(path.read_bytes())
            survey['shafts'] = shaft_rings(geo, survey, tri)
            survey['grilleSeams'] = grille_seams(geo, survey, tri)
            path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')
