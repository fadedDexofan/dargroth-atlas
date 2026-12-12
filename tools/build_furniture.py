# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3","vtk>=9.3,<10"]
# ///
"""Reconstruct selected missing props with oriented solids from scene colliders."""

import argparse
import json
import re
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_interiors import BLOCK
from build_survey import ASSEMBLY, ROOT
from model_support import supported_instances
from scipy.spatial import ConvexHull, cKDTree
from scipy.spatial.transform import Rotation

KINDS = {
    'cabinet': r'^(?:cupboard.*_collider|collider_cupboard_|cupboard.*(?:shelf|botom).*atl)',
    'chest': r'^(?:chest_|safe_|boxsmall|boxshort|box(?:_|$)|crate_|woodenbox)',
    'table': r'^(?:table_|table\d|desk_|workbench|bench_|throne_)',
    'bed': r'^(?:bed_.*atl|plankbed_board|bunkbed)',
    'bucket': r'^bucket_(?:corked)?[0-9]',
    'seat': r'^(chairbreak_|chair_|stool|tabouretbreak_)',
    'beam': r'^(railsbeam|blankwood|benchboard)',
    'rail': r'^railsrail',
    'book': r'^book_(big|mid|[0-9])',
}
MATCH = [(kind, re.compile(pattern, re.IGNORECASE)) for kind, pattern in KINDS.items()]
IGNORE = re.compile(
    'door|lock|hinge|trigger|lamp|brokenpart|debris|handle|drawer|_lid|pivot|cover|_part',
    re.IGNORECASE,
)


# Short shelves are separate boards. Door pivots and hinges must not become boxes.
def family(name):
    if IGNORE.search(name):
        return None
    return next((k for k, r in MATCH if r.search(name)), None)


def build(folder, n):
    with (
        ZipFile(folder / f'tier-{n}-index.zip') as index,
        ZipFile(folder / f'tier-{n}-geometry.zip') as geo,
    ):
        report = json.loads(index.read('report.json'))
        if (
            report['assembly'] != ASSEMBLY
            or report['level'] != n + 1
            or json.loads(geo.read('report.json'))['scene'] != f'level{n + 1}'
        ):
            raise ValueError('Expected paired 0.4 exports')
        x, z = report['origin']
        base = np.array([[1, 0, 0, -x], [0, 1, 0, 0], [0, 0, -1, z], [0, 0, 0, 1]])
        objects = {}
        nodes = {}
        with index.open(f'scene-{n + 1}.jsonl') as f:
            next(f)
            for tid, parent, go, name, on, v, _ in map(json.loads, f):
                objects[go] = tid
                nodes[tid] = parent, name, on, v

        @lru_cache(None)
        def world(t):
            if not t:
                return base
            p, name, on, v = nodes[t]
            if not on or BLOCK.search(name):
                return None
            m = world(p)
            if m is None:
                return None
            a = np.eye(4)
            a[:3, :3] = Rotation.from_quat(v[:4]).as_matrix() * v[7:]
            a[:3, 3] = v[4:7]
            return m @ a

        meshes = json.loads(geo.read('meshes.json'))
        rendered = {objects[r[0]] for m in meshes for r in m[7] if r[1] == 'render'}
        parts = defaultdict(set)
        for go, shape, *v in json.loads(geo.read('colliders.json')):
            t = objects[go]
            p, name, _, _ = nodes[t]
            if shape == 'CapsuleCollider' and family(name) == 'bucket' and v[-1] == 1:
                x0, y0, z0, r, h, _ = v
                v = [x0, y0, z0, 2 * r, h, 2 * r]
            elif shape != 'BoxCollider' or family(name) == 'bucket':
                continue
            if (
                t in rendered
                or ('collider' in name.lower() and p in rendered)
                or not family(name)
                or world(t) is None
            ):
                continue
            if any(not 0.012 <= abs(a) <= 8 for a in v[3:]):
                continue
            parts[t].add(tuple(round(a * 100) for a in v))
        # Half-round tops use separate MeshColliders. Approximate their footprint
        # with six strips, retaining no source vertices, faces or object names.
        for mid, _, _, _, count, _, _, refs in meshes:
            for go, k, *_ in refs:
                t = objects[go]
                p, name, _, _ = nodes[t]
                if (
                    k != 'collider'
                    or t in rendered
                    or p in rendered
                    or not re.match('^Table_Round.*_collider', name, re.IGNORECASE)
                    or world(t) is None
                ):
                    continue
                v = np.frombuffer(
                    geo.read(f'mesh/{mid}.bin'), '<f4', 3 * count
                ).reshape(-1, 3)
                lo, hi = v.min(axis=0), v.max(axis=0)
                hull = ConvexHull(v[:, [0, 2]]).equations
                width = (hi[0] - lo[0]) / 6
                for j in range(6):
                    center = lo[0] + (j + 0.5) * width
                    lower, upper = lo[2], hi[2]
                    for a, b, c in hull:
                        if b > 1e-6:
                            upper = min(upper, (-c - a * center) / b)
                        if b < -1e-6:
                            lower = max(lower, (-c - a * center) / b)
                    box = [
                        center,
                        (hi[1] + lo[1]) / 2,
                        (upper + lower) / 2,
                        width,
                        hi[1] - lo[1],
                        upper - lower,
                    ]
                    if min(box[3:]) > 0.012:
                        parts[t].add(tuple(round(float(a) * 100) for a in box))
        # Do not introduce small loose props on missing shelves. Test support in
        # the local frame of the actual plank, including tilted shelves.
        supports = []
        for t, boxes in parts.items():
            if family(nodes[t][1]) not in ('table', 'cabinet', 'chest', 'bed', 'beam'):
                continue
            if nodes[t][1].lower().startswith('boxsmall'):
                continue
            m = world(t)
            if not (-25 < m[1, 3] < 18):
                continue
            if abs(np.linalg.det(m[:3, :3])) < 1e-6:
                continue
            inv = np.linalg.inv(m)
            for box in boxes:
                loc = np.array(box[:3]) / 100
                supports.append(
                    ((m @ [*loc, 1])[:3], inv, loc, np.array(box[3:]) / 200)
                )
        tree = cKDTree([row[0] for row in supports]) if supports else None

        def supported(m, box):
            point = m @ [*[v / 100 for v in box[:3]], 1]
            point[1] -= np.dot(abs(m[1, :3]), box[3:]) / 200
            for idx in tree.query_ball_point(point[:3], 4) if tree else []:
                _, inv, loc, half = supports[idx]
                delta = abs((inv @ point)[:3] - loc) - half
                if -0.055 <= max(delta) <= 0.055:
                    return True
            return False

        shapes = {}
        placements = []
        seen = set()
        for t, boxes in sorted(parts.items()):
            m = world(t)[:3]
            if not (-25 < m[1, 3] < 18):
                continue
            typ = family(nodes[t][1])
            needs_support = typ == 'book' or nodes[t][1].lower().startswith('boxsmall')
            if needs_support and not any(supported(world(t), b) for b in boxes):
                continue
            if (
                typ in ('cabinet', 'table')
                and len(boxes) == 1
                and 'collider' in nodes[t][1].lower()
            ):
                continue
            k = (typ, tuple(sorted(boxes)))
            sid = shapes.setdefault(k, len(shapes))
            row = (sid, *np.round(m * 1000).astype(int).ravel().tolist())
            if row in seen:
                continue
            seen.add(row)
            placements.append(row)

        valid = supported_instances(n, list(shapes), placements)
        print('No contact', len(placements) - len(valid))
        placements = valid
        counts = Counter(list(shapes)[row[0]][0] for row in placements)
        print(n, len(rendered), len(shapes), len(placements), dict(counts), flush=True)
        return {'shapes': list(shapes), 'instances': placements}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    for tier in range(1, 5):
        (ROOT / f'furniture-{tier}.json').write_text(
            json.dumps(build(args.folder, tier), separators=(',', ':')) + '\n'
        )
