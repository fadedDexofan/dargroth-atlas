# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Verify corrected pickups against the full-detail geometry shipped with the map."""

import json
import sys
import unittest
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_contacts import BODY, MAX_DROP, Span, clearance, environment, equipment, read_tile

WORLD = Path(__file__).resolve().parents[1] / 'web/data/v0.4/world'
# Tier III roots under G3/G4/G5/G7 groups with a skinned DeadCreature sibling.
# Of 19 pickups in these groups, these 17 had more than 2 cm of clearance.
GROUPED = {
    254733,
    257043,
    263321,
    264340,
    264710,
    269151,
    270662,
    271481,
    271482,
    275467,
    275468,
    275469,
    275665,
    277966,
    281607,
    281608,
    282942,
}


# Unique ATW1 vertex matches from the original model pack, independent of the
# contact corrections. Each part is (batch offset, first vertex, count, material).
# These are measurement probes, not new placements or proposed drop distances.
PROBES = {
    216250: (
        1,
        '9ac79266c9d4735c0ae18a50f986ed67140441ef856e0787c7950166b0bb5352',
        [(676628, 0, 1717, 132)],
    ),
    214183: (
        1,
        'ac0b87f86567ba71c12346192fc2c983f299cc11e68789a8af55519ce72c99cd',
        [(1903222, 0, 1717, 135)],
    ),
    265044: (
        2,
        '52e7e076edcc9ab3a1c3d07ccc597024e7cc4b4b2e1fc9f37ad8c76b76b22f8f',
        [(1600646, 0, 1690, 46)],
    ),
    454801: (
        2,
        'a71ffac93fdffd826a453ce34b728d506ccd90194dca9821b788f546135084ad',
        [
            (6901928, 0, 538, 54),
            (6916690, 0, 680, 51),
            (6901928, 538, 329, 54),
            (6890432, 338, 338, 241),
            (6890432, 0, 338, 241),
        ],
    ),
    271834: (
        2,
        'a85bb423a530506bc7d9107dfbc7f26912d3bc1e5195faa8773c68224396378c',
        [(1216094, 0, 2242, 47)],
    ),
}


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
        yield root, min(gaps.values(), default=np.inf)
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

    def test_supports(self):
        world = json.loads((WORLD / 'index.json').read_bytes())
        for tier, tiles in enumerate(world['tiers'], 1):
            gaps = dict(placements(tier, tiles, world['contacts']))
            if tier == 1:
                nested = {214201, 212444, 205537, 230889, 332014}
                self.assertFalse(nested - gaps.keys(), nested - gaps.keys())
                # The researcher's and bell ringer's notes and a coin bag
                # rested on omitted bodies. Keep neighbouring pages in place.
                loose = {288000, 320914, 256252}
                self.assertFalse(loose - gaps.keys(), loose - gaps.keys())
                self.assertTrue({191346, 191347, 191348, 235331}.isdisjoint(gaps))
            if tier == 2:
                flask_and_pack = {253193, 274733}
                self.assertFalse(flask_and_pack - gaps.keys(), flask_and_pack - gaps.keys())
                self.assertTrue({252404, 466309}.isdisjoint(gaps))
            if tier == 3:
                self.assertFalse(GROUPED - gaps.keys(), GROUPED - gaps.keys())
            for root, gap in gaps.items():
                # Account for vertex quantization and whole-millimetre adjustments.
                with self.subTest(tier=tier, root=root):
                    self.assertLessEqual(abs(gap), 0.002)


if __name__ == '__main__':
    unittest.main()
