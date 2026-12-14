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
from build_contacts import BODY, Span, clearance, environment, equipment, read_tile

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


def placements(tier, tiles, contacts):
    """Decode positions from the quantized tiles independently of source transforms."""
    by_batch = defaultdict(list)
    by_root = defaultdict(list)
    for key, *_ in tiles:
        for offset, start, count, mat, mm, root in contacts.get(key, []):
            span = Span(key, offset, start, count, mat)
            by_batch[key, offset].append((span, root))
            by_root[root].append((span, mm))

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
        parts = []
        for span, _ in spans:
            batch = next(b for b in load(span.key) if b.offset == span.offset)
            ids = batch.indices
            inside = (ids[:, 0] >= span.start) & (ids[:, 0] < span.start + span.count)
            parts.append(batch.vertices[ids[inside]])
        faces = np.concatenate(parts)
        lo = faces.min((0, 1)) - 0.003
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
                scripts = {1: set(), 2: set(), 3: {'DeadCreature'}, 4: {'Book', 'ObjectInteraction'}}
                with patch('build_contacts.components', return_value=scripts):
                    self.assertEqual(set(equipment(source, None, 1, {})), expected)

    def test_supports(self):
        world = json.loads((WORLD / 'index.json').read_bytes())
        for tier, tiles in enumerate(world['tiers'], 1):
            gaps = dict(placements(tier, tiles, world['contacts']))
            if tier == 1:
                nested = {214201, 212444, 205537, 230889, 332014}
                self.assertFalse(nested - gaps.keys(), nested - gaps.keys())
            if tier == 3:
                self.assertFalse(GROUPED - gaps.keys(), GROUPED - gaps.keys())
            for root, gap in gaps.items():
                # Account for vertex quantization and whole-millimetre adjustments.
                with self.subTest(tier=tier, root=root):
                    self.assertLessEqual(abs(gap), 0.002)


if __name__ == '__main__':
    unittest.main()
