# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Exercise the game index importer without raw game files."""

import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import build_interactions as interactions  # noqa: E402


class Pouches(unittest.TestCase):
    def setUp(self):
        self.nodes = {}
        self.links = {}
        self.scripts = {'Container': {}}
        self.objects = {}
        self.points = {}
        self.add(337501, 76169, b'BagOfCoins', [36.59, 56.28, -0.07])
        self.add(337502, 76170, b'container_bag', [40, 50, 1])

    def add(self, key, owner, name, position):
        components = {
            key + 1_000_000: 'Container',
            key + 2_000_000: 'ObjectInteraction',
            key + 3_000_000: 'SaveableObject',
        }
        # A misleading mesh label must not turn a backpack into a pouch.
        self.nodes[key] = (0, 'BagOfCoins', True, [], components)
        self.objects[owner] = key
        self.points[key] = [*position, key]
        for component in components:
            self.links[component] = bytearray(108)
            struct.pack_into('<iqB', self.links[component], 0, 0, owner, 1)
        container = key + 1_000_000
        self.scripts['Container'][container] = key
        # One initial slot moves Container.Name past the prefab reference.
        struct.pack_into('<IiqI', self.links[container], 36, 1, 2, 13729, len(name))
        self.links[container][56 : 56 + len(name)] = name

    def extract(self, rows=()):
        return interactions.pouch_locations(
            2,
            self.nodes,
            self.links,
            self.scripts,
            lambda _: True,
            self.points.__getitem__,
            self.objects,
            rows,
        )

    def test_only_direct_pouch_owner(self):
        self.assertEqual(self.extract(), [[337501, 36.59, 56.28, -0.07]])

    def test_refresh_keeps_existing_link_order(self):
        # The collider room is restored after the rest of the interaction graph.
        links = [[211409, 'opens', 202928], [211408, 'opens', 202930]]
        scene = {'links': links.copy(), 'points': []}
        scripts = {
            'Container': {},
            'ObjectInteraction': {},
            'SleepingPlace': {},
            'ReservoirTapAction': {},
        }
        source = ({}, {}, scripts, None, None, None, Mock(), {})
        with patch.object(interactions, 'read_scene', return_value=source):
            interactions.refresh_actions(Path(), 3, scene)
        self.assertEqual(scene['links'], links)
        self.assertEqual(scene['pouches'], [])

    def test_disabled_or_redirected_interaction(self):
        interaction = self.links[2337501]
        interaction[12] = 0
        with self.assertRaises(ValueError):
            self.extract()
        interaction[12] = 1
        struct.pack_into('<iq', interaction, 80, 0, 76170)
        with self.assertRaises(ValueError):
            self.extract()

    def test_reject_mismatched_owner_and_truncated_name(self):
        container = self.links[1337501]
        struct.pack_into('<iq', container, 0, 0, 76170)
        with self.assertRaises(ValueError):
            self.extract()
        struct.pack_into('<iq', container, 0, 0, 76169)
        del container[60:]
        with self.assertRaises(ValueError):
            self.extract()

    def test_reject_duplicate_marker_or_ambiguous_live_match(self):
        row = [7, 41, 50, 1, 'Chest', 0, 1, 'BoxAction', 'Chest', 337501]
        with self.assertRaises(ValueError):
            self.extract([row])
        self.points[337502] = [36.60, 56.28, -0.07, 337502]
        with self.assertRaises(ValueError):
            self.extract()


if __name__ == '__main__':
    unittest.main()
