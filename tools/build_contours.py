# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3"]
# ///
"""Extract surveyed outcrop contours for the floor plan from visual geometry."""

import argparse
import json
from pathlib import Path

import numpy as np
import shapely as sh
from build_foundations import area, wall_pockets
from build_survey import ROOT, lid_indices, rings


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
    folder = parser.parse_args().folder
    for tier in range(1, 5):
        path = ROOT / f'survey-{tier}.json'
        contours = ROOT / f'contours-{tier}.json'
        survey = json.loads(path.read_text())
        geo = json.loads((ROOT / f'geometry-{tier}.json').read_text())
        if folder:
            rows = build(folder, survey, geo, tier)
            contours.write_text(json.dumps(rows, separators=(',', ':')) + '\n')
        else:
            rows = json.loads(contours.read_text())
        survey['outcrops'] = outcrops(geo, survey, rows[0])
        print(tier, 'rock contours', len(survey['outcrops']['rings']), flush=True)
        path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')
