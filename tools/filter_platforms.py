# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "shapely>=2.1,<3"]
# ///
"""Remove creature staging platforms from the display and traversal layers of the Atlas."""

import argparse
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import shapely as sh
from build_art import coordinates
from build_foundations import area
from build_prefills import DATA, index_build


def platforms(folder, tier):
    with ZipFile(folder / f'tier-{tier}-index.zip') as archive:
        report = json.loads(archive.read('report.json'))
        if report['level'] != tier + 1:
            raise ValueError('Scene index is for another tier')
        with archive.open(f'scene-{tier + 1}.jsonl') as stream:
            next(stream)
            transforms = (
                [tid, parent, obj, name, on, *local]
                for tid, parent, obj, name, on, local, _ in map(json.loads, stream)
            )
            nodes, world = coordinates({'origin': report['origin'], 'transforms': transforms})
    # Ordinary Web and Walkable cubes also support real cave floors. Only
    # downward helpers and the creature call hierarchy provide evidence here.
    top = np.array([[x, 0.5, z, 1] for x in (-0.5, 0.5) for z in (-0.5, 0.5)])
    for tid, row in nodes.items():
        name = row[3]
        if not name.startswith(('NavMeshWalkable_Cube', 'NavMeshWeb_Cube')):
            continue
        key = tid
        trigger = False
        while key and nodes[key][4]:
            trigger |= nodes[key][3] in ('CREATURES CALLTRIGGERS', 'CALLTRIGGERS')
            key = nodes[key][1]
        if key or not (trigger or name.startswith('NavMeshWalkable_Cube_Down')):
            continue
        xyz = (top @ world(tid).T)[:, [0, 2, 1]]
        # Upper-level trigger cubes also exist. Restrict this audit to
        # supports entirely below the map's lower-storey boundary.
        if xyz[:, 2].max() >= -1.6:
            continue
        footprint = sh.MultiPoint(xyz[:, :2]).convex_hull
        plane = np.linalg.solve(np.column_stack((xyz[:3, :2], np.ones(3))), xyz[:3, 2])
        yield footprint, plane


def classify(geometry, survey, cubes):
    if not cubes:
        return []
    footprints, planes = zip(*cubes, strict=True)
    index = sh.STRtree(footprints)
    omitted = []
    for i, (avg, _, *xy) in enumerate(geometry['data']):
        points = np.array(xy).reshape(-1, 2) / 100
        poly = sh.Polygon(points)
        possible = index.query(poly)
        if not len(possible):
            continue
        heights = np.array(survey['slopes'].get(str(i), [avg] * len(points))) / 100
        matrix = np.column_stack((points, np.ones(len(points))))
        # Compare every vertex against the transformed top plane. Account for
        # up to four 5 cm vertical steps at ramps and seams between cubes.
        matched = [
            footprints[j] for j in possible if np.max(np.abs(matrix @ planes[j] - heights)) <= 0.20
        ]
        if matched and sh.union_all(matched).buffer(0.01).covers(poly):
            omitted.append(i)
    return omitted


def filter_rings(rows, cut):
    for row in rows:
        if row[0] != 2:
            continue
        rings = row[1]
        floor = area(rings)
        if floor.disjoint(cut):
            continue
        trimmed = sh.set_precision(floor.difference(cut), 0.01)
        row[1] = [
            np.rint(sh.get_coordinates(ring)[:-1] * 100).astype(int).ravel().tolist()
            for poly in sh.get_parts(trimmed)
            for ring in sh.get_rings(poly)
        ]
        print('Removed', round(floor.area - trimmed.area, 2), 'square metres')


def apply(geometry, omit):
    if 'serviceFaces' in geometry:
        if geometry['serviceFaces'] != omit:
            raise ValueError('Use original geometry when changing the export or classification')
        return
    excluded = set(omit)
    # The flattened lower plan can include another passage under or above an
    # agent pad. Preserve every retained low footprint where those overlap.
    terrain = geometry['terrainMask']
    keep = []
    pads = []
    for i, (h, _, *xy) in enumerate(geometry['data']):
        if h < -160:
            (pads if i in excluded else keep).append(sh.Polygon(np.array(xy).reshape(-1, 2) / 100))
    if excluded.intersection(terrain):
        # Outline smoothing can leave thin rims around the true footprint.
        # The larger protection margin keeps neighbouring rooms and stair edges.
        cut = (
            sh.union_all(pads)
            .buffer(0.3, quad_segs=2)
            .difference(sh.union_all(keep).buffer(0.4, quad_segs=2))
        )
        filter_rings(geometry['plans'][0], cut)
        filter_rings(geometry['outlines'], cut)
    # Preserve source row numbers used by survey.clip, slopes and the importer.
    geometry['terrainMask'] = [j for j in terrain if j not in excluded]
    geometry['serviceFaces'] = omit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument(
        '--source',
        type=Path,
        default=DATA,
        help='Directory with the original geometry and survey files',
    )
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    index_build(args.folder)
    args.output.mkdir(parents=True, exist_ok=True)
    for tier in range(1, 5):
        name = f'geometry-{tier}.json'
        geometry = json.loads((args.source / name).read_bytes())
        survey = json.loads((args.source / f'survey-{tier}.json').read_bytes())
        cubes = list(platforms(args.folder, tier))
        omit = classify(geometry, survey, cubes)
        print(
            'Tier',
            tier,
            'supports',
            len(cubes),
            'faces',
            len(omit),
            'removed from mask',
            len(set(geometry['terrainMask']) & set(omit)),
            flush=True,
        )
        apply(geometry, omit)
        (args.output / name).write_text(json.dumps(geometry, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
