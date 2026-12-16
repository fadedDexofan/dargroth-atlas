# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Verify corrected pickups against the full-detail geometry shipped with the map."""

import gzip
import json
import struct
import sys
import unittest
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_contacts import (
    BODY,
    MAX_DROP,
    Span,
    clearance,
    environment,
    equipment,
    read_tile,
)

WORLD = Path(__file__).resolve().parents[1] / 'web/data/v0.4/world'
# Tier III roots under G3/G4/G5/G7 groups with a skinned DeadCreature sibling.
# Of 19 pickups in these groups, these 17 had more than 2 cm of clearance.
GROUPED = {
    254741,
    257051,
    263329,
    264348,
    264718,
    269159,
    270670,
    271489,
    271490,
    275475,
    275476,
    275477,
    275673,
    277974,
    281615,
    281616,
    282950,
}


# Unique ATW1 vertex matches from the original model pack, independent of the
# contact corrections. Each part is (batch offset, first vertex, count, material).
# These are measurement probes, not new placements or proposed drop distances.
PROBES = {
    216250: (
        1,
        '4b5ef4fe89c93737bc4aa251ae028c4d8f822b691f1b687d5291d0a8f29f62f8',
        [(676646, 0, 1717, 137)],
    ),
    214183: (
        1,
        '59c7b1835c308e179d6e1a23b24ca2f7a89402c66ec84819a051956114b49e59',
        [(1903222, 0, 1717, 140)],
    ),
    265060: (
        2,
        '2157806e34b22c027b58bb536458eab6aba50959ca4bbca94fef2de528b83088',
        [(1600688, 0, 1690, 50)],
    ),
    454817: (
        2,
        '54ec7ad65b373808e88d5665ddcb2ca8d283d75c420536875f62958f87fe1c10',
        [
            (6901094, 0, 538, 58),
            (6915844, 0, 680, 55),
            (6901094, 538, 329, 58),
            (6889574, 338, 338, 246),
            (6889574, 0, 338, 246),
        ],
    ),
    271850: (
        2,
        'f49d4f2df047d6a59ea12cbdd8662d148a8a19e2c235bc62d6a4cbfd77891b7d',
        [(1216070, 0, 2242, 51)],
    ),
}


@lru_cache(1)
def terrain(tier):
    # Independently decode all ATX2 batches, including stone and path backing.
    data = gzip.decompress((WORLD.parent / f'terrain-{tier}.bin').read_bytes())
    if data[:8] != struct.pack('<4sI', b'ATX2', tier):
        raise ValueError('Unexpected terrain header')
    offset = 8
    groups = []
    while offset < len(data):
        _, kind, n, count = struct.unpack_from('<ihHI', data, offset)
        offset += 12
        vertices = np.frombuffer(data, '<f4', n * 3, offset).reshape(-1, 3)
        offset += n * 12
        indices = np.frombuffer(data, '<u2', count * 3, offset).reshape(-1, 3)
        offset += count * 6 + 2 * (count % 2)
        rock = vertices[indices].astype(float)
        groups.append((kind, rock, rock.min(1), rock.max(1)))
    if offset != len(data):
        raise ValueError('Truncated terrain')
    return groups


def floor_gap(tier, faces, *, stone=False):
    lo = faces.min((0, 1)) - [0, MAX_DROP, 0]
    hi = faces.max((0, 1))
    nearby = (
        (None, rock[((low <= hi) & (high >= lo)).all(axis=1)])
        for kind, rock, low, high in terrain(tier)
        if not stone or kind == 1
    )
    return clearance(faces, nearby).get(None, np.inf)


def placements(tier, tiles, contacts, *, probes=False):
    """Decode positions from the quantized tiles independently of source transforms."""
    by_batch = defaultdict(list)
    by_root = defaultdict(list)
    for key, *_ in tiles:
        for offset, start, count, mat, mm, root in contacts.get(key, []):
            span = Span(key, offset, start, count, mat)
            by_batch[key, offset].append((span, root))
            by_root[root].append((span, mm))

    if probes:
        for root, (level, key, ranges) in PROBES.items():
            if level != tier:
                continue
            if root in by_root or not any(tile[0] == key for tile in tiles):
                raise ValueError(f'Review probe {root}: tile or correction changed')
            for part in ranges:
                span = Span(key, *part)
                by_batch[key, span.offset].append((span, root))
                by_root[root].append((span, 0))

    @lru_cache(16)
    def load(key):
        batches = read_tile(WORLD, tier, key)
        for batch in batches:
            for span, root in by_batch.get((key, batch.offset), []):
                mm = next(drop for part, drop in by_root[root] if part == span)
                batch.vertices[span.start : span.start + span.count, 1] -= mm / 1000
                batch.minimum[1] = batch.vertices[:, 1].min()
        return batches

    for root, spans in sorted(by_root.items(), key=lambda item: item[1][0][0].key):
        if probes and root not in PROBES:
            continue
        parts = []
        for span, _ in spans:
            batch = next(b for b in load(span.key) if b.offset == span.offset)
            if batch.material != span.material or span.start + span.count > len(batch.vertices):
                raise ValueError(f'Invalid vertex range for {root}')
            ids = batch.indices
            inside = (ids[:, 0] >= span.start) & (ids[:, 0] < span.start + span.count)
            parts.append(batch.vertices[ids[inside]])
        faces = np.concatenate(parts)
        lo = faces.min((0, 1)) - 0.003
        if probes:
            lo[1] -= MAX_DROP
        hi = faces.max((0, 1)) + 0.003
        others = environment(tiles, load, by_batch, root, lo, hi)
        gaps = clearance(faces, others)
        # A thin object can pass completely through a surface. Check from
        # the original pose, before the decoder lowers any of its vertices.
        (drop,) = {mm / 1000 for _, mm in spans}
        floor = floor_gap(tier, faces + [0, drop, 0]) - drop
        yield root, min(floor, min(gaps.values(), default=np.inf))
    load.cache_clear()


class WorldContacts(unittest.TestCase):
    def test_group_names(self):
        for name in (
            'G3_DeadHuman_Dead20v (4)',
            'G4_Corpse_Dead04v (8)',
            'G5_Corpse_Dead21v (21) KeyLivingChief',
            'G7_DeadHuman_Dead08v (23)',
        ):
            with self.subTest(name=name):
                self.assertIsNotNone(BODY.match(name))
        for name in ('G3_Warehouse', 'ROOM_thedeads', 'INTERIOR_theDeads'):
            self.assertIsNone(BODY.match(name))

    def test_group_pivot(self):
        # The cave spider room has one intermediate pivot per omitted body.
        source = Mock(meshes={'model'})
        source.mesh.return_value = (np.eye(3), None, np.arange(3), {0: (0, 3)})
        for group, skinned, expected in [
            ('Dead', True, {4}),
            ('Hall', True, set()),
            ('Dead', False, set()),
        ]:
            with self.subTest(group=group, skinned=skinned):
                source.json.return_value = {
                    'origin': (0, 0),
                    'transforms': [
                        [i, parent, i, name, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1]
                        for i, parent, name in [
                            (1, 0, group),
                            (2, 1, 'pivot'),
                            (3, 2, 'Skeleton'),
                            (4, 2, 'Book'),
                        ]
                    ],
                    'renderers': [
                        (3, 'body', [], 3, 0, 0, False, skinned, None),
                        (4, 'model', [], 4, 0, 0, False, False, None),
                    ],
                }
                for component, name in (
                    ('Book', 'Book'),
                    ('Note', 'BellRinger_note'),
                    ('Bottle', 'Flask_04'),
                    ('Container', 'BagOfCoins (8)'),
                    ('Container', 'Backpack_4'),
                    ('Container', 'Chest_04'),
                ):
                    source.json.return_value['transforms'][-1][3] = name
                    scripts = {
                        1: set(),
                        2: set(),
                        3: {'DeadCreature'},
                        4: {component, 'ObjectInteraction'},
                    }
                    with (
                        self.subTest(name=name),
                        patch('build_contacts.components', return_value=scripts),
                    ):
                        found = set(equipment(source, None, 1, {}))
                        self.assertEqual(found, set() if name == 'Chest_04' else expected)

    def test_documented_gaps(self):
        # Check only the measured gaps in the shipped map. The correct pose
        # and the presence of an in-game support cannot be inferred here.
        world = json.loads((WORLD / 'index.json').read_bytes())
        notes = (WORLD.parents[3] / 'docs/DATA.md').read_text()
        seen = set()
        for tier in sorted({level for level, _, _ in PROBES.values()}):
            tiles = world['tiers'][tier - 1]
            for root, gap in placements(tier, tiles, world['contacts'], probes=True):
                with self.subTest(tier=tier, root=root):
                    self.assertTrue(np.isfinite(gap))
                    row = f'| {tier} | `{root}` | {round(gap * 1000)} |'
                    self.assertTrue(row in notes, f'Update measured clearance in DATA.md: {row}')
                seen.add(root)
        self.assertEqual(seen, set(PROBES))

    def test_original_contacts(self):
        # The ribs and nested pickup already touch the surveyed slope.
        # A further drop to a proxy or lower mesh would bury their vertices.
        world = json.loads((WORLD / 'index.json').read_bytes())
        for tier, root, key, parts, expected in [
            (
                4,
                398962,
                '68fa2a70ecbe2fac042b0fe6a5c6bb0c469587956a8aa82d12e5c1799e74ba1e',
                [(369800, 3377, 1499, 79)],
                -0.00183352,
            ),
            (
                1,
                230889,
                'c77679aaba57cef027e1aaa7a0ee2308a4f899e032d3326bdd17bbd792f0ed3f',
                [
                    (1541706, 614, 296, 58),
                    (1637070, 0, 60, 55),
                    (1638026, 302, 302, 64),
                    (1638026, 0, 302, 64),
                    (1541706, 0, 614, 58),
                ],
                -0.001866,
            ),
        ]:
            with self.subTest(tier=tier, root=root):
                keys = {r[0] for r in world['tiers'][tier - 1]}
                self.assertIn(key, keys)
                for tile in keys:
                    for row in world['contacts'].get(tile, []):
                        self.assertNotEqual(root, row[5])
                batches = {b.offset: b for b in read_tile(WORLD, tier, key)}
                faces = []
                for offset, first, count, material in parts:
                    for at, start, length, *_ in world['contacts'].get(key, []):
                        if at == offset:
                            self.assertTrue(start + length <= first or start >= first + count)
                    batch = batches[offset]
                    self.assertEqual(batch.material, material)
                    ids = batch.indices
                    mask = (ids >= first) & (ids < first + count)
                    self.assertTrue((mask.any(1) == mask.all(1)).all())
                    faces.append(batch.vertices[ids[mask.all(1)]])
                mesh = np.concatenate(faces)
                if root == 398962:
                    self.assertEqual(len(mesh), 1564)
                gap = floor_gap(tier, mesh, stone=True)
                self.assertAlmostEqual(gap, expected, delta=0.0005)
                self.assertLessEqual(abs(gap), 0.002)

    def test_supports(self):
        world = json.loads((WORLD / 'index.json').read_bytes())
        for tier, tiles in enumerate(world['tiers'], 1):
            gaps = dict(placements(tier, tiles, world['contacts']))
            if tier == 1:
                nested = {214201, 212444, 205537, 332014}
                self.assertNotIn(230889, gaps)
                self.assertFalse(nested - gaps.keys(), nested - gaps.keys())
                # The researcher's and bell ringer's notes and a coin bag
                # rested on omitted bodies. Keep neighbouring pages in place.
                loose = {288000, 320914, 256252}
                self.assertFalse(loose - gaps.keys(), loose - gaps.keys())
                self.assertTrue({191346, 191347, 191348, 235331}.isdisjoint(gaps))
            if tier == 2:
                self.assertIn(253209, gaps)
                self.assertIn(274749, gaps)
                self.assertTrue({252420, 466325}.isdisjoint(gaps))
            if tier == 3:
                self.assertFalse(GROUPED - gaps.keys(), GROUPED - gaps.keys())
            for root, gap in gaps.items():
                # Account for vertex quantization and whole-millimetre adjustments.
                with self.subTest(tier=tier, root=root):
                    self.assertLessEqual(abs(gap), 0.002)


if __name__ == '__main__':
    unittest.main()
