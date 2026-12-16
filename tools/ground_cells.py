"""Choose exposed cells from a measured height field without changing their heights."""

import numpy as np
import shapely as sh
from scipy.ndimage import binary_closing, convolve
from spark_build import TERRAIN_ROOTS
from unity_ground import Grid


def join_solid(seed: np.ndarray, solid: np.ndarray) -> np.ndarray:
    """Keep the rock between adjacent paths, including corners under furniture."""
    seed = seed & solid
    y, x = np.ogrid[-2:3, -2:3]
    closed = binary_closing(seed, structure=x * x + y * y <= 4)
    chosen = seed | (closed & solid)
    # A one-cell notch can survive closing at a diagonal edge. Use a single
    # vote, so the boundary cannot creep across the rest of the cavern.
    neighbours = convolve(chosen.astype(np.uint8), np.ones((3, 3), np.uint8), mode='constant')
    return chosen | (solid & (neighbours >= 4))


def native_mask(field: Grid, nav: np.ndarray, tree: sh.STRtree, tier: int, source) -> np.ndarray:
    """Treat active paths as a search area. Only the raster can supply rock."""
    row, col = field.solid.nonzero()
    v = field.vertices
    a, b, c, d = v[row, col], v[row, col + 1], v[row + 1, col], v[row + 1, col + 1]
    extents = sh.box(a[:, 0], d[:, 2], d[:, 0], a[:, 2])
    # Use the full cell, not just its centre. The 42 cm margin reaches
    # behind the rim of a path without including the whole buried grid.
    cell, face = tree.query(extents, predicate='dwithin', distance=0.42)
    low = nav[face, :, 1].min(axis=1)
    high = nav[face, :, 1].max(axis=1)
    bottom = np.minimum.reduce((a[:, 1], b[:, 1], c[:, 1], d[:, 1]))
    top = np.maximum.reduce((a[:, 1], b[:, 1], c[:, 1], d[:, 1]))
    # Keep adjacent dips and lips but reject surfaces on other floors.
    fits = (top[cell] >= low - 1.15) & (bottom[cell] <= high + 0.55)
    chosen = np.zeros_like(field.solid)
    chosen[row[cell[fits]], col[cell[fits]]] = True
    if not chosen.any():
        return chosen
    chosen = join_solid(chosen, field.solid)
    x = (a[:, 0] + d[:, 0]) * 0.5
    z = (a[:, 2] + d[:, 2]) * 0.5
    cabinet = tier == 3 and field.key == TERRAIN_ROOTS[2]
    if cabinet:
        # The low edges of the tipped cabinet occlude the field in plan
        # but leave a gap at eye level. Its back is outside the Walk mesh.
        behind = (x >= 113.5) & (x <= 119.5) & (z >= 127) & (z <= 133.5)
        chosen[row[behind], col[behind]] = True
    if tier == 1:
        # Preserve the isolated collider room, the camp planks and both
        # recesses in the camp. Allow half a cell on the camp boundary.
        camp = (x >= 97.25) & (x < 117.75) & (z >= 238.25) & (z < 258.75)
        camp &= ((x >= 109.25) | (z >= 242.25)) & ((x >= 105.25) | (z >= 246.25))
        skip = ((x < 80) & (z < 55)) | camp
        chosen[row[skip], col[skip]] = False
    elif tier == 4:
        # The sloping exit deck and its cut at the gate are separate.
        skip = (x < 72) & (z > 148) & (z < 165)
        chosen[row[skip], col[skip]] = False
    r, s = chosen.nonzero()
    cells = sh.box(v[r, s, 0], v[r + 1, s + 1, 2], v[r + 1, s + 1, 0], v[r, s, 2])
    covered = sh.covers(source, cells)
    if cabinet:
        covered &= ~(
            (v[r, s, 0] >= 113) & (v[r, s, 0] <= 119.5) & (v[r, s, 2] >= 127) & (v[r, s, 2] <= 134)
        )
    chosen[r[covered], s[covered]] = False
    return chosen


def runs(merge: np.ndarray, single: np.ndarray):
    """Return row, first and last column of each horizontal strip."""
    starts = merge & ~np.pad(merge[:, :-1], ((0, 0), (1, 0)))
    ends = merge & ~np.pad(merge[:, 1:], ((0, 0), (0, 1)))
    row, first = np.nonzero(starts | single)
    _, last = np.nonzero(ends | single)
    return row, first, last


def footprints(field: Grid, chosen: np.ndarray) -> np.ndarray:
    row, first, last = runs(chosen, np.zeros_like(chosen))
    a = field.vertices[row, first]
    d = field.vertices[row + 1, last + 1]
    return sh.box(a[:, 0], d[:, 2], d[:, 0], a[:, 2])


def strips(field: Grid, chosen: np.ndarray) -> np.ndarray:
    """Only coalesce exactly flat neighbours. Every slope keeps its own diagonal."""
    v = field.vertices
    h = v[:, :, 1]
    origin = h[:-1, :-1]
    flat = chosen & (h[1:, :-1] == origin) & (h[1:, 1:] == origin) & (h[:-1, 1:] == origin)
    row, first, last = runs(flat, chosen & ~flat)
    a, b = v[row, first], v[row, last + 1]
    c, d = v[row + 1, first], v[row + 1, last + 1]
    return np.stack((a, b, c, d, c, b), axis=1).reshape(-1, 3, 3).astype('<f4')


def measured_surface(tier, fields, nav, source):
    tree = sh.STRtree(sh.polygons(nav[:, :, [0, 2]]))
    sh.prepare(source)
    faces = []
    regions = []
    for field in fields:
        chosen = native_mask(field, nav, tree, tier, source)
        if chosen.any():
            faces.append(strips(field, chosen))
            regions.append(footprints(field, chosen))
    if not faces:
        raise ValueError(f'No exposed terrain on tier {tier}')
    return np.concatenate(faces), sh.union_all(np.concatenate(regions))
