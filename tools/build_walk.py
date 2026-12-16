# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy==2.5.5", "shapely==2.2.0"]
# ///
"""Fit Walk surfaces to the measured rock in a matching compiled survey."""

import argparse
import json
from functools import cache, partial

import numpy as np
import shapely as sh
from build_survey import refine_landings
from terrain_source import DATA, read_terrain, survey_faces

# Screen at 25 cm and validate at 6.25 cm, each on two staggered grids. Leave marginal improvements,
# poorly measured footprints and a different vertical layer on the stock fan.
GRID = 0.25
VERIFY_GRID = GRID / 4
KNOT_TRIALS = 8
MIN_COVERAGE = 0.80
MIN_SAMPLES = 20
MAX_LAYER_OFFSET = 0.60
MAX_HEIGHT_DISAGREEMENT = 0.01
MIN_STOCK_ERROR = 0.10
MIN_ERROR_GAIN = 0.05
MIN_RELATIVE_GAIN = 0.30
# Use the existing 11 cm clearance behind projected-path rendering
# (build_terrain.project) as a conservative cap on pointwise loss. The 5 cm / 5% gate excludes broad regressions
# below that clearance. These are export guards, not game tolerances.
MAX_POINT_LOSS = 0.11
LOCAL_LOSS = 0.05
MAX_LOCAL_LOSS_SHARE = 0.05
# Walk advances in 7 cm increments with a 34 cm vertical gate. Keep candidate
# rise comfortably below that gate without changing runtime collision rules.
MAX_GRADE = 4.0


@cache
def triangulations(first, last):
    """All boundary-only triangulations of a convex ring, in stable order."""
    if last - first < 2:
        return ((),)
    return tuple(
        a + b + ((first, middle, last),)
        for middle in range(first + 1, last)
        for a in triangulations(first, middle)
        for b in triangulations(middle, last)
    )


def heights(triangles, samples, *, max_grade=np.inf):
    result = np.full(len(samples), np.nan)
    for a, b, c in triangles:
        p, q = b - a, c - a
        normal = np.cross(p, q)
        if abs(normal[2]) < 1e-8 or np.hypot(*normal[:2]) > abs(normal[2]) * max_grade:
            return None
        x, z = (samples - a[:2]).T
        u = (x * q[1] - z * q[0]) / normal[2]
        v = (p[0] * z - p[1] * x) / normal[2]
        inside = (u >= -1e-7) & (v >= -1e-7) & (u + v <= 1 + 1e-7)
        result[inside] = a[2] + u[inside] * p[2] + v[inside] * q[2]
    return result if np.isfinite(result).all() else None


def sample_rock(rocks, normals, tree, outline, base, step, offset):
    x0, z0, x1, z1 = outline.bounds
    x, z = np.meshgrid(
        np.arange(np.ceil((x0 - offset) / step) * step + offset, x1, step),
        np.arange(np.ceil((z0 - offset) / step) * step + offset, z1, step),
    )
    inside = sh.contains_xy(outline, x, z)
    samples = np.column_stack((x[inside], z[inside]))
    if len(samples) < MIN_SAMPLES:
        return None
    original = heights(base, samples)
    if original is None:
        return None
    rock = reference_heights(rocks, normals, tree, samples)
    agreed = np.isfinite(rock) & (np.abs(rock - original) <= MAX_LAYER_OFFSET)
    if np.count_nonzero(agreed) < MIN_COVERAGE * len(samples):
        return None
    if np.abs(rock[agreed] - original[agreed]).mean() < MIN_STOCK_ERROR:
        return None
    return samples[agreed], rock[agreed], original[agreed]


def reference_heights(rocks, normals, tree, samples):
    query, hit = tree.query(sh.points(samples), predicate='intersects')
    origin, n = rocks[hit, 0], normals[hit]
    y = origin[:, 2] - np.sum((samples[query] - origin[:, :2]) * n[:, :2], axis=1) / n[:, 2]
    low, high = np.full(len(samples), np.inf), np.full(len(samples), -np.inf)
    np.minimum.at(low, query, y)
    np.maximum.at(high, query, y)
    result = np.full(len(samples), np.nan)
    agreed = np.isfinite(low) & (high - low <= MAX_HEIGHT_DISAGREEMENT)
    result[agreed] = (high[agreed] + low[agreed]) / 2
    return result


def errors(mesh, grids):
    trials = []
    for samples, rock, original in grids:
        y = heights(mesh, samples, max_grade=MAX_GRADE)
        if y is None:
            return None
        stock, error = np.abs(original - rock), np.abs(y - rock)
        if (
            error.max() > stock.max() + 1e-8
            or stock.mean() - error.mean() < MIN_ERROR_GAIN
            or error.mean() > (1 - MIN_RELATIVE_GAIN) * stock.mean()
        ):
            return None
        worse = error - stock
        submerged = (rock - y > MAX_POINT_LOSS) & (rock - original <= MAX_POINT_LOSS)
        trials.append((samples, error, worse, submerged))
    return trials


def safe(trials):
    return trials is not None and all(
        loss.max() <= MAX_POINT_LOSS
        and np.mean(loss > LOCAL_LOSS) <= MAX_LOCAL_LOSS_SHARE
        and not below.any()
        for _, _, loss, below in trials
    )


def score(trials):
    return np.concatenate([error for _, error, _, _ in trials]).mean()


def plane(tri):
    normal = np.cross(tri[1] - tri[0], tri[2] - tri[0])
    gradient = -normal[:2] / normal[2]
    return np.asarray((*gradient, tri[0, 2] - gradient @ tri[0, :2]))


def clip_plane(vertices, coefficients, limit):
    """Clip a convex ring to a linear height-difference half-plane."""
    values = vertices @ coefficients[:2] + coefficients[2] - limit
    result = []
    for a, b, va, vb in zip(
        vertices, np.roll(vertices, -1, axis=0), values, np.roll(values, -1), strict=True
    ):
        if va <= 0:
            result.append(a)
        if (va <= 0) != (vb <= 0):
            result.append(a + va / (va - vb) * (b - a))
    return np.asarray(result)


def no_new_submersion(base, rocks, tree, mesh):
    """Bound depth continuously on every eligible measured overlap.

    Height differences are affine on a triangle overlap, so extrema occur
    at its vertices. Treat overlapping rock layers conservatively here.
    """
    for old in base:
        old_xy, old_plane = sh.Polygon(old[:, :2]), plane(old)
        for new in mesh:
            region = old_xy.intersection(sh.Polygon(new[:, :2]))
            if region.area <= 1e-10:
                continue
            new_plane = plane(new)
            for i in tree.query(region, predicate='intersects'):
                overlap = region.intersection(tree.geometries[i])
                if overlap.area <= 1e-10:
                    continue
                rock_plane = plane(rocks[i])
                old_depth = rock_plane - old_plane
                vertices = np.asarray(overlap.exterior.coords)[:-1]
                vertices = clip_plane(vertices, old_depth, MAX_POINT_LOSS)
                if len(vertices) == 0:
                    continue
                vertices = clip_plane(vertices, -old_depth, MAX_LAYER_OFFSET)
                if len(vertices) == 0:
                    continue
                new_depth = rock_plane - new_plane
                if np.any(vertices @ new_depth[:2] + new_depth[2] > MAX_POINT_LOSS + 1e-8):
                    return False
    return True


def with_knot(verts, xy, y):
    points = np.vstack((verts, (*xy, y)))
    height = {tuple(p[:2]): p[2] for p in points}
    tris = sh.delaunay_triangles(sh.MultiPoint(points[:, :2]))
    mesh = [[tuple(xy) for xy in tri.exterior.coords[:3]] for tri in tris.geoms]

    def edges(ring):
        return {frozenset((xy, ring[i - 1])) for i, xy in enumerate(ring)}

    perimeter = set()
    for tri in mesh:
        perimeter ^= edges(tri)
    if perimeter != edges(list(map(tuple, verts[:, :2]))):
        return None
    return np.asarray([[(x, z, height[x, z]) for x, z in tri] for tri in mesh])


def choose(verts, coarse, sample, reference, check_depth):
    simple = [verts[np.array(indices)] for indices in triangulations(0, len(verts) - 1)]
    promising = [mesh for mesh in simple if errors(mesh, coarse) is not None]
    if not promising:
        return None
    dense = (sample(VERIFY_GRID, 0.0), sample(VERIFY_GRID, VERIFY_GRID / 2))
    if any(g is None for g in dense):
        return None

    candidates = []
    knots = set()
    for mesh in promising:
        trial = errors(mesh, (*coarse, *dense))
        if trial is None:
            continue
        if safe(trial) and check_depth(mesh):
            candidates.append((score(trial), mesh))
            continue
        # The largest measured local losses identify reasonable interior
        # knots. Quantise x/z first, then read rock at that exact position.
        for samples, _, loss, below in trial[2:]:
            rank = np.argsort(-(loss + below), kind='stable')[:KNOT_TRIALS]
            knots.update(map(tuple, np.rint(samples[rank] * 100) / 100))
    if candidates:
        return min(candidates, key=lambda pair: pair[0])[1]

    outline = sh.Polygon(verts[:, :2])
    for xy in sorted(knots):
        if not outline.contains(sh.Point(xy)):
            continue
        height = reference(np.asarray([xy]))[0]
        if not np.isfinite(height):
            continue
        mesh = with_knot(verts, xy, np.rint(height * 100) / 100)
        trial = errors(mesh, (*coarse, *dense)) if mesh is not None else None
        if safe(trial) and check_depth(mesh):
            candidates.append((score(trial), mesh))
    return min(candidates, key=lambda pair: pair[0])[1] if candidates else None


def build(tier, geo, survey, rock):
    # Original survey seams are authoritative and are derived afresh so a
    # removed rock correction cannot silently persist on regeneration.
    authored = refine_landings(
        tier,
        geo,
        {int(k): v for k, v in survey['slopes'].items()},
        {int(k): v for k, v in survey['clip'].items()},
    )
    rock = rock[:, :, [0, 2, 1]]
    polygons = sh.polygons(rock[:, :, :2])
    valid = sh.area(polygons) > 1e-8
    rock, polygons = rock[valid], polygons[valid]
    normals = np.cross(rock[:, 1] - rock[:, 0], rock[:, 2] - rock[:, 0])
    tree = sh.STRtree(polygons)
    profiles = {}
    for i in geo['terrainMask']:
        key = str(i)
        slope = survey['slopes'].get(key)
        if i in authored or key in survey['clip'] or slope is None or len(slope) < 4:
            continue
        # Different corner heights are necessary but not sufficient: both
        # rock grids must show a substantial error before we try diagonals.
        ring = np.column_stack((np.asarray(geo['data'][i][2:]).reshape(-1, 2), slope))
        outline = sh.Polygon(ring[:, :2] / 100)
        if not outline.is_valid or not outline.equals(outline.convex_hull):
            continue
        base = np.asarray(survey_faces(geo, survey, i)) / 100

        sample = partial(sample_rock, rock, normals, tree, outline, base)

        first = sample(GRID, 0.0)
        if first is None:
            continue
        second = sample(GRID, GRID / 2)
        if second is None:
            continue
        mesh = choose(
            ring / 100,
            (first, second),
            sample,
            lambda coords: reference_heights(rock, normals, tree, coords),
            partial(no_new_submersion, base, rock, tree),
        )
        if mesh is not None:
            profiles[i] = np.rint(mesh * 100).astype(int).ravel().tolist()
    return {str(i): v for i, v in (authored | profiles).items()}, sorted(profiles)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tiers', nargs='*', type=int)
    parser.add_argument(
        '--check', action='store_true', help='Do not write; fail if any Walk profile is stale'
    )
    args = parser.parse_args()
    for tier in args.tiers or range(1, 5):
        if tier not in range(1, 5):
            parser.error('Expected tier 1–4')
        path = DATA / f'survey-{tier}.json'
        geo = json.loads((DATA / f'geometry-{tier}.json').read_bytes())
        survey = json.loads(path.read_bytes())
        walk, fitted = build(tier, geo, survey, read_terrain(DATA, tier, measured_only=True))
        print(f'Tier {tier}: {len(walk) - len(fitted)} authored, {len(fitted)} rock-fitted: {fitted}')
        if survey.get('walk', {}) == walk:
            continue
        if args.check:
            raise SystemExit(f'Stale Walk profiles on tier {tier}; regenerate with tools/build_walk.py')
        if walk:
            survey['walk'] = walk
        else:
            survey.pop('walk', None)
        path.write_text(json.dumps(survey, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
