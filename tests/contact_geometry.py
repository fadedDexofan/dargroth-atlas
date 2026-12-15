# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=1.26,<3", "Pillow>=10", "meshoptimizer==0.2.30a0"]
# ///
"""Exercise the ATW1 contact builder without private game files."""

import gzip
import hashlib
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import build_contacts as contacts
from build_world import packet


def flat(y):
    return np.array([[0, y, 0], [1, y, 0], [0, y, 1]], dtype='<f4')


def scene(heights, reverse, floor=None):
    """Merge level triangles into one real material batch, with the floor last."""
    xyz = np.concatenate([flat(h) for h in [*heights, 0]])
    vertices = np.pad(xyz, ((0, 0), (0, 2)))
    ids = np.arange(len(xyz), dtype='<u4')
    raw = struct.pack('<4sI', b'ATW1', 1) + packet(0, 2, False, vertices, ids)
    blob = gzip.compress(raw)
    key = hashlib.sha256(blob).hexdigest()
    tiles = [(key, 0, 0, len(blob), 16, 0)]
    parts = [(i, [(0, flat(h), ids[:3].reshape(1, 3))]) for i, h in enumerate(heights, 1)]
    groups = dict(reversed(parts) if reverse else parts)
    with (
        tempfile.TemporaryDirectory() as temp,
        patch.object(contacts, 'equipment', return_value=groups),
    ):
        folder = Path(temp)
        (folder / (key + '.bin')).write_bytes(blob)
        placements = contacts.solve(None, None, folder, tiles, 1, None)
        if floor is not None:
            placements = contacts.on_terrain(folder, 1, placements, floor)
        return {root: drop for root, _, drop in placements}


class ContactGeometry(unittest.TestCase):
    def test_supports(self):
        cases = [
            # Three falling sheets settle against the same fixed floor.
            ([0.75, 0.5, 0.25], {1: 750, 2: 500, 3: 250}),
            # A sheet within 2 cm of the floor stays and supports the next one.
            ([0.75, 1 / 64], {1: 734}),
            ([0.03], {1: 30}),
            ([0.01], {}),
            ([1.25], {}),
        ]
        for heights, expected in cases:
            for reverse in (False, True):
                with self.subTest(heights=heights, reverse=reverse):
                    self.assertEqual(scene(heights, reverse), expected)

    def test_terrain_supports(self):
        # A ledge beneath both sheets supports the lower one. Higher floors
        # and adjacent cells outside the footprint cannot stop a falling item.
        for reverse in (False, True):
            for y, expected in [
                (0.25, {1: 500, 2: 250}),
                (0.5, {1: 250}),
                (1, {1: 750, 2: 500}),
            ]:
                with self.subTest(reverse=reverse, y=y):
                    floor = np.stack([flat(y), flat(0.375) + [2, 0, 0]])
                    self.assertEqual(scene([0.75, 0.5], reverse, floor), expected)

    def test_stack_on_ledged_floor(self):
        # Only the lower sheet spans the ledge on the right. Its upper neighbour
        # must stop on the sheet even where the ledge no longer extends.
        lower = flat(0.5)
        upper = flat(0.75) - [0.75, 0, 0]
        ledge = flat(0.25) + [0.75, 0, 0]
        batch = contacts.Batch(
            0, 1, 0, np.concatenate([lower, upper]), np.arange(6).reshape(-1, 3), None, None
        )
        placements = [
            (1, [contacts.Span('key', 0, 0, 3, 1)], 500),
            (2, [contacts.Span('key', 0, 3, 3, 1)], 750),
        ]
        with patch.object(contacts, 'read_tile', return_value=[batch]):
            for order in (placements, placements[::-1]):
                rows = contacts.on_terrain(None, 1, order, ledge[None])
                self.assertEqual({root: drop for root, _, drop in rows}, {1: 250, 2: 500})

    def test_terrain_crossing(self):
        # When part of the original surface is embedded, keep its pose.
        # Testing only the corrected height misses a sheet entirely below a slope.
        floor = np.array([flat(0.25)])
        floor[0, 0, 1] = 0.51
        self.assertEqual(scene([0.5], False, floor), {})
        floor[0, 0, 1] = 0.413
        self.assertEqual(scene([0.5], False, floor), {1: 87})

    def test_ambiguous_match(self):
        for reverse in (False, True):
            with (
                self.subTest(reverse=reverse),
                self.assertRaisesRegex(ValueError, 'Expected one tile match'),
            ):
                scene([0.3, 0.3], reverse)

    def test_edge_contact(self):
        # Projected triangles overlap without containing each other's vertices.
        a = np.array([[[-2, 0.5, -1], [2, 0.5, -1], [0, 0.5, 2]]])
        b = np.array([[[-2, 0, 1], [2, 0, 1], [0, 0, -2]]], dtype=float)
        self.assertEqual(contacts.clearance(a, [(None, b)]), {None: 0.5})
        self.assertEqual(contacts.clearance(a, [(None, b + [4, 0, 4])]), {})


if __name__ == '__main__':
    unittest.main()
