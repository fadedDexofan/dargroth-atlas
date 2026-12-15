# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","shapely>=2.1,<3"]
# ///
"""Recessed visual backing between the reviewed plan and the navigation floor."""

import json
from pathlib import Path

import numpy as np
import shapely as sh

ROOT = Path(__file__).resolve().parents[1] / 'web/data/v0.4'


def area(rings):
    lines = [np.array(r + r[:2]).reshape(-1, 2) / 100 for r in rings]
    return sh.build_area(sh.node(sh.MultiLineString(lines)))


def wall_pockets(plan, walls):
    # Rooms can leave a closed, unmodelled cavity behind a diagonal wall.
    # Require both wall contact and a bounded single-module footprint.
    pockets = []
    sh.prepare(walls)
    for component in sh.get_parts(plan):
        for hole in component.interiors:
            p = sh.Polygon(hole)
            if p.area <= 16 and p.length <= 18 and walls.intersects(p):
                pockets.append(p)
    return pockets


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
    protected = sh.union_all(sh.make_valid(ramps), grid_size=0.02).buffer(0.12, quad_segs=1)
    nav = sh.union_all(sh.make_valid(flat), grid_size=0.02)
    pockets = wall_pockets(plan, walls)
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
    return result


if __name__ == '__main__':
    for tier in range(1, 5):
        tri = build(tier)
        print(tier, len(tri) // 6, flush=True)
        (ROOT / f'backing-{tier}.json').write_text(json.dumps(tri, separators=(',', ':')) + '\n')
