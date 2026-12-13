# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3"]
# ///
"""Extract surveyed outcrop contours for the floor plan from visual geometry."""

import json
import sys
from pathlib import Path

import numpy as np
import shapely as sh
from build_explorer import surfaces
from build_foundations import area, wall_pockets
from build_survey import ROOT, rings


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


def build(folder, tier):
    survey = json.loads((ROOT / f'survey-{tier}.json').read_text())
    geo = json.loads((ROOT / f'geometry-{tier}.json').read_text())
    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    rocks = np.concatenate([t for k, t in surfaces(folder, tier, precise=True) if k == 1])
    near = plan.buffer(2, quad_segs=1)

    def layer(h):
        shape = silhouette(rocks, h).intersection(near)
        return shape.buffer(0.065, quad_segs=1).buffer(-0.065, quad_segs=1).simplify(0.062)

    low = layer(1.1)
    high = layer(2.25).intersection(low).simplify(0.075)
    walls = area(survey['walls'])
    pockets = wall_pockets(plan, walls)
    print(tier, low.area, high.area, len(pockets), flush=True)
    return [list(rings(x)) for x in (low, high, sh.union_all(pockets))]


if __name__ == '__main__':
    for tier in range(1, 5):
        rows = build(Path(sys.argv[1]), tier)
        (ROOT / f'contours-{tier}.json').write_text(json.dumps(rows, separators=(',', ':')) + '\n')
