# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3","scipy>=1.13,<2","shapely>=2.1,<3"]
# ///
"""Check every exported mesh, submesh reference and primitive, including skipped models."""

import argparse
import json
from collections import Counter
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_explorer import ASSEMBLY, material


def audit(folder, tier):
    with (
        ZipFile(folder / f'tier-{tier}-index.zip') as index,
        ZipFile(folder / f'tier-{tier}-geometry.zip') as geo,
    ):
        report = json.loads(index.read('report.json'))
        info = json.loads(geo.read('report.json'))
        if (
            report['assembly'] != ASSEMBLY
            or report['level'] != tier + 1
            or info['scene'] != f'level{tier + 1}'
        ):
            raise ValueError('Expected paired 0.4 exports')
        nodes = {}
        objects = {}
        with index.open(f'scene-{tier + 1}.jsonl') as f:
            next(f)
            for t, p, g, name, on, v, _ in map(json.loads, f):
                nodes[t] = p, on, name
                objects[g] = t

        @lru_cache(None)
        def active(t):
            return not t or (nodes[t][1] and active(nodes[t][0]))

        counts = Counter(nodes=len(nodes))
        invalid = []
        rendered = set()
        colliders = set()
        for mid, _, _, name, n, stride, parts, refs in json.loads(
            geo.read('meshes.json')
        ):
            counts['meshes'] += 1
            raw = geo.read(f'mesh/{mid}.bin')
            xyz = np.frombuffer(raw, '<f4', 3 * n)
            indices = np.frombuffer(raw, f'<u{stride}', offset=12 * n)
            if (
                not np.all(np.isfinite(xyz))
                or not indices.size
                or indices.size % 3
                or indices.max() >= n
            ):
                invalid.append((mid, 'geometry'))
            ranges = {j: (o, c) for j, o, c in parts}
            if any(
                o < 0 or c < 0 or 3 * (o + c) > indices.size for o, c in ranges.values()
            ):
                invalid.append((mid, 'range'))
            for go, k, *args in refs:
                t = objects[go]
                counts[k] += 1
                if k == 'render':
                    first, count, root = args
                    if count and (
                        root
                        and root not in nodes
                        or any(j not in ranges for j in range(first, first + count))
                    ):
                        invalid.append((mid, t, 'batch'))
                    if not active(t):
                        counts['inactive'] += 1
                    elif material(nodes[t][2]) < 0:
                        counts['filtered'] += 1
                    else:
                        counts['eligible'] += 1
                    rendered.add(t)
                else:
                    colliders.add(t)
        for go, k, *v in json.loads(geo.read('colliders.json')):
            counts[k] += 1
            colliders.add(objects[go])
            if not np.isfinite(v).all():
                invalid.append((go, k))
        counts['active_collider_only_nodes'] = sum(
            bool(active(t)) for t in colliders - rendered
        )
        counts['missing_meshes'] = info['counts']['missing_meshes']
        counts['missing_collider_refs'] = (
            info['counts']['MeshCollider'] - counts['collider']
        )
        counts['invalid'] = len(invalid)
        print(tier, dict(counts), invalid[:5], flush=True)
        return len(invalid)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    raise SystemExit(int(sum(audit(args.folder, n) for n in range(1, 5)) > 0))
