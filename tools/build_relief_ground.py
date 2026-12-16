# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Add measured main-storey surfaces to relief after build_foundations and build_contours."""

import argparse
import json
from pathlib import Path

import numpy as np
import shapely as sh
from build_broken_floor import broken_floor
from build_foundations import ROOT, altar_voids, area, coverage
from terrain_source import ground
from unity_ground import Grid, load_ground


def surface(grid: Grid):
    """Only whole, solid main-storey cells. Neither interpolate holes nor extend the outer border."""
    y = grid.vertices[:, :, 1]
    level = np.lib.stride_tricks.sliding_window_view(np.abs(y) < 0.18, (2, 2)).all(axis=(-1, -2))
    # Coalesce horizontal runs before union. Every corner of each pair of terrain
    # triangles lies in the level band, so every linear interpolation does too.
    row, col = np.nonzero(np.diff(np.pad(grid.solid & level, ((0, 0), (1, 1)))))
    r, left, right = row[::2], col[::2], col[1::2]
    v = grid.vertices[:, :, ::2]
    quads = np.stack([v[r, left], v[r, right], v[r + 1, right], v[r + 1, left]], axis=1)
    return sh.union_all(sh.polygons(quads))


def excluded(geo, survey):
    off = [altar_voids(survey), *(area(r) for k, r in geo['plans'][0] if k != 1)]
    for key in ('stairs', 'shafts'):
        off.extend(sh.Polygon(np.asarray(row[1:]).reshape(-1, 2) / 100) for row in survey.get(key, []))
    if 'fallenDeck' in survey:
        panels = np.asarray(survey['fallenDeck']).reshape(-1, 3, 3)
        off.extend(sh.polygons(panels[:, :, :2] / 1000))
    for i in geo['terrainMask']:
        h, _, *xy = geo['data'][i]
        heights = survey['slopes'].get(str(i), [h])
        if min(heights) < -10 and max(heights) >= -160:
            off.append(sh.Polygon(np.asarray(xy).reshape(-1, 2) / 100))
    # Leave room for the two-centimetre overlap and centimetre-grid rounding.
    return sh.union_all(sh.make_valid(off)).buffer(0.03, quad_segs=1)


def covered(geo, survey, backing):
    pieces = [coverage(geo, survey, backing), area(survey['walls']), area(survey['outcrops']['rings'])]
    pieces.extend(sh.polygons(np.asarray(survey['grilleSeams']).reshape(-1, 3, 2) / 100))
    return sh.union_all(pieces, grid_size=0.01)


def fills(geo, survey, visible, field, tiles):
    plan = area(next(r for k, r in geo['plans'][0] if k == 1))
    off = excluded(geo, survey)
    # Never extend into the open void beyond a room, or bridge a missing
    # terrain cell. Require the entire enclosed gap plus overlap to be supported.
    safe = surface(field).buffer(-0.03).intersection(plan)
    for shape in (safe, plan, off):
        sh.prepare(shape)

    def substantial(p):
        return p.area >= 0.01 and sh.maximum_inscribed_circle(p, tolerance=0.001).length >= 0.01

    holes = []
    for region in sh.get_parts(visible):
        for rim in region.interiors:
            p = sh.Polygon(rim)
            if substantial(p) and safe.covers(p) and off.disjoint(p):
                holes.append(p)

    # At broken edges measured_edges omits fragments smaller than 0.015 m².
    # Keep only lips wider than two grid units, clipped to the actual ATW1 floor.
    bounded = tiles.intersection(plan.buffer(0.25, quad_segs=1))
    lips = [
        p
        for p in sh.get_parts(bounded.difference(visible))
        if p.area < 0.015 and substantial(p) and plan.intersects(p) and off.disjoint(p)
    ]

    def join(parts):
        return sh.union_all(parts).buffer(0.02, quad_segs=1)

    filled = join(holes).intersection(plan).union(join(lips).intersection(bounded))
    tris = sh.get_parts(sh.constrained_delaunay_triangles(sh.set_precision(filled, 0.01)))
    xy = sh.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
    return np.rint(xy * 100).astype(int).ravel().tolist()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--terrain', required=True, type=Path)
    parser.add_argument('--exports', required=True, type=Path)
    args = parser.parse_args()
    index = json.loads((ROOT / 'world/index.json').read_bytes())
    for tier in range(1, 5):
        path = ROOT / f'survey-{tier}.json'
        survey = json.loads(path.read_bytes())
        geo = json.loads((ROOT / f'geometry-{tier}.json').read_bytes())
        backing = json.loads((ROOT / f'backing-{tier}.json').read_bytes())
        (main,) = [g for g in load_ground(args.terrain, args.exports, tier) if len(g.vertices) == 513]
        tiles = np.concatenate(list(ground(index, tier, floors_only=True)))
        floor = sh.union_all(sh.polygons(tiles))
        drawn = covered(geo, survey, backing)
        survey['reliefFloor'] = fills(geo, survey, drawn, main, floor)
        if tier == 1:
            survey['brokenFloor'] = broken_floor(index, drawn)
        path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')
        print(tier, len(survey['reliefFloor']) // 6, flush=True)
