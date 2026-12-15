# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "scipy>=1.13,<2"]
# ///
"""Derive furniture footprints and placed pickups from the paired 0.4 exports."""

import argparse
import collections
import json
import re
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from scipy.spatial.transform import Rotation

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
PICKUPS = dict(
    Book='Book',
    Coin='Coin',
    Bottle='Bottle',
    Bandage='Bandage',
    Talisman='Talisman',
    Recipe='Recipe',
    HandItem='Item',
    Oiler='Oil can',
    Crowbar='Crowbar',
    Lamp='Lamp',
    RepairKit='Repair kit',
    SurgicalKit='Surgical kit',
    KnowledgeBook='Book of knowledge',
    Armor='Armor',
    Shield='Shield',
    Weapon='Weapon',
    Grindstone='Whetstone',
    Diary='Diary',
)
BLOCK = re.compile(
    r'random|spawn|startmenu|generator|inventory|preview|\bcreatures\b|prefabs|pooling|testroom', re.I
)
FURNITURE = [
    ('shelf', r'^((collider_)?cupboard.*(collider|technical.*atl$)|shelving|bookshelf|cabinet)'),
    ('bed', r'^(bed_|plankbed_|bunkbed)'),
    ('table', r'^(table|desk_|workbench|bench_)'),
    ('barrel', r'^(barrel|woodenbarrel)'),
    ('crate', r'^(boxsmall|boxshort|box\d|crate_)'),
    ('seat', r'^(chair|stool|throne)'),
    ('statue', r'^(statue|sarcophagus|altar_|tomb_)'),
]
IGNORE = re.compile(
    r'break|broken|door|handle|hinge|_board|_leg|junk|torch|debris|piece|particle|_part|_lid|cloth|_top\d',
    re.I,
)


def container(name):
    if 'Jewelry' in name:
        return 'jewel'
    if 'Safe' in name:
        return 'safe'
    if 'Chest' in name:
        return 'chest'
    if 'Ammo' in name:
        return 'box'
    return 'cabinet'


def run(folder, tier):
    places = json.loads((DATA / 'places.json').read_text())
    poi = places['poi'][tier - 1]
    known = {row[9] for row in poi}
    fixed = {r[-1]: container(r[8]) for r in poi if r[0] == 7 and r[6] and not r[5]}
    with (
        ZipFile(folder / f'tier-{tier}-index.zip') as src,
        ZipFile(folder / f'tier-{tier}-geometry.zip') as geo,
    ):
        report = json.loads(src.read('report.json'))
        assert (
            report['level'] == tier + 1
            and json.loads(geo.read('report.json'))['scene'] == f'level{tier + 1}'
        )
        x0, z0 = report['origin']
        scene, tids = {}, {}
        with src.open(f'scene-{tier + 1}.jsonl') as file:
            next(file)
            for tid, parent, go, name, on, tags, cs in map(json.loads, file):
                scene[tid] = (name, parent, on, tags, [k for _, k in cs])
                tids[go] = tid

        @lru_cache(None)
        def world(tid):
            if not tid:
                return np.eye(4), True
            name, parent, on, tags, _ = scene[tid]
            base, enabled = world(parent)
            local = np.eye(4)
            local[:3, :3] = Rotation.from_quat(tags[:4]).as_matrix() * tags[7:]
            local[:3, 3] = tags[4:7]
            return base @ local, enabled and on and not BLOCK.search(name)

        limits = (
            np.array(
                [
                    np.array(row[2:]).reshape(-1, 2).max(axis=0)
                    for row in json.loads((DATA / f'geometry-{tier}.json').read_text())['data']
                ]
            ).max(axis=0)
            / 100
        )

        def interior(x, y, z):
            return 0 < x - x0 < limits[0] and 0 < z0 - z < limits[1] and -15.5 < y < 10

        items = []
        for tid, (name, _parent, _, _, cs) in scene.items():
            if tid in known or 'SaveableObject' not in cs or 'ObjectInteraction' not in cs:
                continue
            kind = next((c for c in cs if c in PICKUPS), None)
            if not kind:
                continue
            mat, on = world(tid)
            x, y, z = mat[:3, 3]
            if not on or not interior(x, y, z):
                continue
            items.append(
                [
                    15,
                    round(x - x0, 2),
                    round(z0 - z, 2),
                    round(float(y), 2),
                    PICKUPS[kind],
                    0,
                    1,
                    kind,
                    name,
                    tid,
                ]
            )
        # Oriented bounding boxes in map centimetres. Keep the largest substantial
        # collider per piece, omitting props outside the reviewed floor heights.
        shapes = {}

        def classify(tid):
            if tid in fixed:
                return fixed[tid]
            if tid in known:
                return
            name = scene[tid][0]
            if IGNORE.search(name):
                return
            return next((k for k, r in FURNITURE if re.search(r, name, re.I)), None)

        def add(tid, kind, center, size):
            mat, on = world(tid)
            if not on:
                return
            x, y, z = (mat @ [*center, 1])[:3]
            if not interior(x, y, z):
                return
            axes = mat[:3, :3] * size
            if abs(axes[1, 1]) < 0.95 * np.linalg.norm(axes[:, 1]):
                return
            w, h, d = np.linalg.norm(axes, axis=0)
            if not (0.12 < w < 6 and 0.12 < d < 6 and 0.08 < h < 5 and w * d > 0.075):
                return
            theta = np.degrees(np.arctan2(-mat[2, 0], mat[0, 0]))
            row = [
                kind,
                *[round(float(x) * 100) for x in [x - x0, z0 - z, y - h / 2, w, d, h]],
                round(float(theta)),
                tid,
            ]
            if tid not in shapes or w * h * d > shapes[tid][0]:
                shapes[tid] = (w * h * d, row)

        # The GreatBell action sits on the assembly, not the suspended body.
        # Use the measured floor ring and crown rather than a child trigger box.
        for _, x, z, y, _, _, active, source, _, tid in poi:
            if active and source == 'GreatBell' and world(tid)[1]:
                anchor = [round(coord * 100) for coord in (x, z, y)]
                shapes[tid] = (0, ['bell', *anchor, 710, 710, 438, 0, tid])

        for go, k, *args in json.loads(geo.read('colliders.json')):
            tid = tids[go]
            if k == 'BoxCollider' and (kind := classify(tid)):
                add(tid, kind, args[:3], args[3:])
        for mid, _, _, _, count, _, _, refs in json.loads(geo.read('meshes.json')):
            verts = None
            for go, k, *_ in refs:
                tid = tids[go]
                if k != 'collider' or not (kind := classify(tid)):
                    continue
                if verts is None:
                    verts = np.frombuffer(geo.read(f'mesh/{mid}.bin'), '<f4', 3 * count).reshape(-1, 3)
                    lo, hi = verts.min(axis=0), verts.max(axis=0)
                add(tid, kind, (lo + hi) / 2, hi - lo)
        print(
            tier,
            'props',
            collections.Counter(row[0] for _, row in shapes.values()),
            'placed',
            len(items),
            collections.Counter(r[7] for r in items),
            'containers',
            len(fixed),
            len(fixed.keys() & shapes.keys()),
            flush=True,
        )
        world.cache_clear()
        return dict(
            props=[row for _, row in sorted(shapes.values(), key=lambda r: r[1][-1])], items=items
        )


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    layers = [run(args.folder, n) for n in range(1, 5)]
    (DATA / 'interiors.json').write_text(
        json.dumps(layers, ensure_ascii=False, separators=(',', ':')) + '\n'
    )
