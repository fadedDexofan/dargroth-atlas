# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "scipy>=1.13,<2", "shapely>=2.1,<3"]
# ///
"""Build oriented container frames and door panels for the close 3D view."""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_survey import ASSEMBLY, ROOT
from scipy.spatial.transform import Rotation

ContainerRow = tuple[int, str, list[int], list[list[int]]]


def chest_style(name: str) -> str:
    for tag, style in [
        ('Jewelry', 'jewel'),
        ('Safe', 'safe'),
        ('Broken', 'broken'),
        ('Treasure', 'treasure'),
    ]:
        if tag in name:
            return style
    return 'chest'


def build(folder: Path, n: int) -> list[ContainerRow]:
    children = defaultdict(list)
    rows = json.loads((ROOT / 'places.json').read_text())['poi'][n - 1]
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
                children[parent].append(tid)

        @lru_cache(None)
        def world(t):
            if not t:
                return base
            p, name, on, v = nodes[t]
            m = world(p)
            a = np.eye(4)
            a[:3, :3] = Rotation.from_quat(v[:4]).as_matrix() * v[7:]
            a[:3, 3] = v[4:7]
            return m @ a

        colliders = defaultdict(list)
        for go, shape, *box in json.loads(geo.read('colliders.json')):
            if shape == 'BoxCollider':
                colliders[objects[go]].append(box)

        def descendants(t):
            for child in children[t]:
                if nodes[child][2]:
                    yield child
                    yield from descendants(child)

        def matrix(t):
            return np.rint(world(t)[:3] * 1000).astype(int).ravel().tolist()

        def box_in_frame(root, t, box):
            frame = np.linalg.inv(world(root)) @ world(t)
            center = (frame @ [*box[:3], 1])[:3]
            size = np.abs(frame[:3, :3]) @ box[3:]
            return np.rint(np.r_[center, size] * 1000).astype(int).tolist()

        result = []
        for group, x, z, y, _, possible, enabled, _, name, t in rows:
            if group != 7 or possible or not enabled:
                continue
            if not np.allclose(world(t)[:3, 3], [x, y, z], atol=0.015):
                raise ValueError(f'Misaligned container {t}')
            if name.startswith('Shelves'):
                style = 'shelf'
                panels = [[0, 330, 335, 485, 630, 50]]
            elif name.startswith(('container', 'Cupboard')):
                style = 'cupboard'
                panels = [
                    box_in_frame(t, j, box)
                    for j in descendants(t)
                    if 'door' in nodes[j][1].lower() or 'buzzard' in nodes[j][1].lower()
                    for box in colliders[j]
                    if 0.12 < box[4] < 3 and 0.15 < box[3] < 1.4
                ]
            elif 'SafeWall' in name:
                style = 'wall'
                panels = [
                    box_in_frame(t, j, box)
                    for j in descendants(t)
                    if nodes[j][1] == 'SafeDoor'
                    for box in colliders[j]
                ]
            elif name.startswith('Turrel'):
                # The game already provides a visible housing. Do not duplicate it.
                style = 'mounted'
                panels = []
            else:
                style = chest_style(name)
                panels = [box_in_frame(t, t, box) for box in colliders[t]]
            if not panels and style != 'mounted':
                raise ValueError(f'Missing bounds on tier {n} for {name} ({t})')
            result.append((t, style, matrix(t), panels))
        print(n, len(result), Counter(r[1] for r in result), flush=True)
        world.cache_clear()
        return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exports', type=Path)
    args = parser.parse_args()
    for tier in range(1, 5):
        data = build(args.exports, tier)
        (ROOT / f'containers-{tier}.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
