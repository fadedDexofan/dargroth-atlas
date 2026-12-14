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


def scene(heights, reverse):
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
        return {root: drop for root, _, drop in contacts.solve(None, None, folder, tiles, 1, None)}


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
