# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Build the visible 3D terrain from a local survey of Spark 0.4.0.2.

Keep the original floor meshes. Use measured rock around paths and restrict
recessed path patches to remaining gaps. Neither changes Walk navigation.
"""

import argparse
import gzip
import json
import struct
from pathlib import Path

import numpy as np
import shapely as sh
from ground_cells import measured_surface
from terrain_source import DATA, ground, survey_faces
from unity_ground import load_ground


def paths(tier):
    geo = json.loads((DATA / f'geometry-{tier}.json').read_bytes())
    survey = json.loads((DATA / f'survey-{tier}.json').read_bytes())
    if set(geo['terrainMask']).intersection(geo['serviceFaces']):
        raise ValueError('Service surface is in the navigation mask')
    paths = []
    polygons = []
    for i in geo['terrainMask']:
        faces = survey_faces(geo, survey, i)
        paths.extend(faces)
        # Keep depressions close to the main deck. These three tier II
        # exceptions were empty throughout a separate 10 cm scene survey.
        low, high, grade = -40, 42, 0.15
        if tier == 2:
            low, high, grade = {
                1896: (-63, 42, 0.23),
                11138: (-40, 47, 0.15),
                7594: (-40, 42, 0.17),
            }.get(i, (low, high, grade))
        elif tier == 3 and i == 4435:
            # Every sampled point on this face is missing, including two
            # narrow edge triangles that close the 17 cm lip of the path.
            grade = 1.42
        elif tier == 4 and i in (637, 1047, 1088, 1094, 1536, 1558, 1719, 3307, 3705, 5179, 6270):
            # Keep the slopes along AREA_Exit behind the blocked gate.
            # The native tiles 298513, 298761 and 298707 stop at X 69.634.
            # These adjoining navigation faces have no exported floor west
            # of that line. Preserve their cutout at X 69.4 Z 153.95.
            grade = 1.0
        elif tier == 4 and i in (788, 1539):
            # Preserve the uncertain cave lips alongside the deeper drop.
            low, grade = -10, 0.10
        for tri in faces:
            heights = tri[:, 2]
            if heights.min() < low or heights.max() > high:
                continue
            normal = np.cross(tri[1] - tri[0], tri[2] - tri[0])
            if normal[2] and np.hypot(normal[0], normal[1]) <= abs(normal[2]) * grade:
                polygons.append(tri)
    # X,Y,Z for the scene. X,Z,Y for the planar polygon operations below.
    return np.asarray(paths)[:, :, [0, 2, 1]] / 100, np.asarray(polygons) / 100


def exit_seams(tri):
    # West edge of Floor_002ATLCells 298513 / 298761 / 298707 in both
    # ATW1 detail levels. Join only existing terrain edges to these tiles.
    x, y, start = 69.6337890625, -0.0498046875, 150.283203125
    seams = []
    for face in tri[(tri[:, :, 0] == x).sum(axis=1) == 2]:
        a, b = face[face[:, 0] == x].astype(float)
        if min(a[2], b[2]) < start or max(a[2], b[2]) > start + 12:
            continue
        c, d = (x, y, a[2]), (x, y, b[2])
        if (a[1] - y) * (b[1] - y) < 0:
            # Crossing the tile plane splits the strip into two wedges.
            z = a[2] + (b[2] - a[2]) * (y - a[1]) / (b[1] - a[1])
            seams.extend([(a, c, (x, y, z)), (b, d, (x, y, z))])
        else:
            if a[1] != y:
                seams.append((a, c, b))
            if b[1] != y:
                seams.append((b, c, d))
    return np.concatenate((tri, np.asarray(seams, dtype='<f4'))) if seams else tri


def project(nav, source, measured, tier):
    """Project just the visible part of each eligible navigation triangle."""
    missing = sh.polygons(nav[:, :, :2])
    # Preserve the hand-checked tier I camp and its two web recesses.
    if tier == 1:
        camp = sh.union_all(
            [
                sh.box(109.5, 238.5, 117.5, 242.5),
                sh.box(105.5, 242.5, 117.5, 246.5),
                sh.box(97.5, 246.5, 117.5, 258.5),
            ]
        )
        missing = sh.difference(missing, camp)
    pieces = sh.get_parts(source)
    left, right = sh.STRtree(pieces).query(missing, predicate='intersects')
    # A navigation triangle can span several independent floor panels.
    for i, j in zip(left, right, strict=True):
        missing[i] = missing[i].difference(pieces[j])
    parts, owners = sh.get_parts(missing, return_index=True)
    # Ignore small cracks between static room tiles. Retain narrow strips
    # along the edge of a measured field when they belong to a larger gap.
    valid = sh.area(parts) >= 0.01
    parts, owners = parts[valid], owners[valid]
    sh.prepare(measured)
    hits = sh.intersects(measured, parts)
    parts[hits] = sh.difference(parts[hits], measured)
    pieces, source_part = sh.get_parts(parts, return_index=True)
    valid = sh.area(pieces) > 1e-7
    patch = pieces[valid]
    owners = owners[source_part[valid]]
    if not len(patch):
        return np.empty((0, 3, 3), dtype='<f4')
    faces, parent = sh.get_parts(sh.constrained_delaunay_triangles(patch), return_index=True)
    coords = sh.get_coordinates(faces).reshape(-1, 4, 2)[:, :3]
    # Recover the original gradient following every cut. The navigation
    # clearance is 11 cm. Recess the visual surface another 3.5 cm.
    a, b, c = nav[owners[parent]].transpose(1, 0, 2)
    n = np.cross(b - a, c - a)
    heights = (
        a[:, None, 2]
        - np.sum((coords - a[:, None, :2]) * n[:, None, :2], axis=2) / n[:, None, 2]
        - 0.145
    )
    tri = np.stack((coords[:, :, 0], heights, coords[:, :, 1]), axis=2).astype('<f4')
    ab = tri[:, 1] - tri[:, 0]
    ac = tri[:, 2] - tri[:, 0]
    tri = tri[np.abs(ab[:, 0] * ac[:, 2] - ab[:, 2] * ac[:, 0]) > 1e-7]
    return exit_seams(tri) if tier == 4 else tri


def encode(tier, patches, rocks):
    raw = bytearray(struct.pack('<4sI', b'ATX2', tier))
    # Keep the two kinds separate. Each 64 m tile uses local u16 indices.
    for kind, tri in ((2, patches), (1, rocks)):
        cells = np.floor(tri[:, :, [0, 2]].mean(axis=1) / 64).astype(int)
        for cell in np.unique(cells, axis=0):
            coords = tri[(cells == cell).all(axis=1)]
            xyz, ids = np.unique(coords.reshape(-1, 3), axis=0, return_inverse=True)
            if len(xyz) > 65535 or not np.isfinite(xyz).all():
                raise ValueError(f'Unsupported terrain batch on tier {tier} at {cell}')
            raw.extend(struct.pack('<ihHI', 0, kind, len(xyz), len(coords)))
            raw.extend(xyz.astype('<f4').tobytes())
            raw.extend(ids.astype('<u2').tobytes())
            if len(coords) % 2:
                raw.extend(b'\0\0')
    return gzip.compress(raw, compresslevel=6, mtime=0)


def build(index, tier, terrain, exports):
    fields = load_ground(terrain, exports, tier)
    active, eligible = paths(tier)
    # Contacts depend on the final floor. Always read the unmoved world
    # here so an existing contact correction cannot change the next build.
    triangles = np.concatenate(list(ground({**index, 'contacts': {}}, tier)))
    source = sh.union_all(sh.polygons(triangles))
    rocks, region = measured_surface(tier, fields, active, source)
    patches = project(eligible, source, region, tier)
    data = encode(tier, patches, rocks)
    print(
        tier,
        'fields',
        len(fields),
        'rock',
        len(rocks),
        'patches',
        len(patches),
        'bytes',
        len(data),
        flush=True,
    )
    target = DATA / f'terrain-{tier}.bin'
    temporary = target.with_suffix('.bin.tmp')
    temporary.write_bytes(data)
    temporary.replace(target)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--terrain', type=Path, required=True, help='Atlas-terrain.zip')
    parser.add_argument(
        '--exports', type=Path, required=True, help='Directory containing tier-N-index.zip'
    )
    parser.add_argument('tiers', nargs='*', type=int)
    args = parser.parse_args()
    if any(t not in range(1, 5) for t in args.tiers):
        parser.error('Expected tier 1–4')
    world = json.loads((DATA / 'world/index.json').read_bytes())
    for tier in args.tiers or range(1, 5):
        build(world, tier, args.terrain, args.exports)
