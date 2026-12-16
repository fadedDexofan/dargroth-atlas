"""Measured broken slabs at the store corridor and halls above the tier I abyss."""

import numpy as np
import shapely as sh
from terrain_source import world_faces


def upper_tiles(index, scope):
    # Three Floor_Broken groups (#180672, #180488, #179482). Their tiles
    # share the 4 m room grid. Keep the visible first storey and reject
    # undersides, side faces, props and tiles spanning a room boundary.
    bounds = scope.buffer(0.015)
    for vertices, ids in world_faces(index, 1, {2}, bounds=scope.bounds):
        tri = vertices[ids].astype(float)
        y = tri[:, :, 1]
        active = sh.contains_xy(bounds, tri[:, :, 0], tri[:, :, 2]).all(axis=1)
        tri = tri[active & (y.min(axis=1) >= -1.1) & (y.max(axis=1) <= 0.08)]
        normal = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        up = -normal[:, 1]  # reflected winding
        yield from tri[(up > 0.0001) & (up > 0.7 * np.linalg.norm(normal, axis=1))]


def broken_floor(index, visible):
    scope = sh.union_all([sh.box(101.5, 190.5, 109.5, 210.5), sh.box(121.5, 210.5, 141.5, 242.5)])
    # The bell and its shaft are separate. The outer wall keeps its own profile.
    scope = scope.difference(sh.box(127.5, 240.5, 131.5, 244.5))
    visible = visible.intersection(scope.buffer(3))
    raw = np.array(list(upper_tiles(index, scope)))
    projected = sh.polygons(raw[:, :, ::2])
    present = sh.area(sh.difference(projected, visible)) > 0.0001
    tris, faces = raw[present], projected[present]

    # Preserve the slope and exposed edge of each fragment. A cut at the
    # scope boundary is not a cliff, so never extrude the crop itself.
    empty = scope.difference(visible.union(sh.union_all(faces, grid_size=0.01)), grid_size=0.01)
    tree = sh.STRtree(faces)
    basis = np.concatenate((tris[:, :, ::2], np.ones((*tris.shape[:2], 1))), axis=2)
    planes = np.linalg.solve(basis, tris[:, :, 1, None]).squeeze(-1)
    inset = scope.buffer(-0.01)
    rims = []
    for gap in sh.get_parts(empty):
        if gap.area < 0.03:
            continue
        for line in sh.get_parts(gap.boundary.intersection(inset)):
            if line.length < 0.1:
                continue
            profile = []
            for x, z in line.simplify(0.02).coords:
                p = sh.Point(x, z)
                near = tree.query(p, predicate='dwithin', distance=0.015)
                y = 0.0
                if len(near) and visible.distance(p) > 0.015:
                    y = float(np.max(planes[near] @ [x, z, 1.0]))
                profile.extend((round(x * 100), round(z * 100), round(min(y, 0) * 100)))
            rims.append(profile)
    # The damaged plates use the same millimetre XZY convention as fallenDeck.
    deck = np.rint(tris[:, :, [0, 2, 1]] * 1000).astype(int).ravel().tolist()
    return dict(deck=deck, rims=rims)
