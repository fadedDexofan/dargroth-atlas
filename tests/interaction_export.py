# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Exercise the game index importer without raw game files."""

import json
import struct
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import build_interactions as interactions  # noqa: E402


class PassageArrivals(unittest.TestCase):
    def test_use_local_spawn_and_reject_inconsistent_links(self):
        scripts = {'RopeTransition': {11: 1}, 'GrillTransition': {}, 'LadderTransition': {}}
        nodes = {80: (1,), 81: (2,)}
        links = {11: bytes(40) + struct.pack('<iqiq', 0, 80, 0, 81)}
        rows = [[6, 1, 2, 3, '', 0, 1, 'RopeTransition', '', 1]]

        def extract():
            return interactions.walk_arrivals(scripts, links, bool, lambda k: [1, 2, 3, k], nodes, rows)

        self.assertEqual(extract(), {1: [1, 2, 3]})
        for bad in [
            b'',
            bytes(52),
            bytes(40) + struct.pack('<iq', 0, 81),
            bytes(40) + struct.pack('<iq', 0, 82),
            bytes(40) + struct.pack('<iq', 1, 80),
        ]:
            with self.subTest(bad=bad), patch.dict(links, {11: bad}):
                with self.assertRaisesRegex(ValueError, 'RopeTransition'):
                    extract()
        with patch.dict(scripts, {'RopeTransition': {}}), self.assertRaisesRegex(ValueError, 'Missing'):
            extract()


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
        # Keep the real tier III markers. Supply a local child for every
        # active passage, just as the exporter expects in the scene index.
        nodes, data, expected = {}, {}, {}
        offsets = {'RopeTransition': 40, 'GrillTransition': 36, 'LadderTransition': 44}
        scripts.update({k: {} for k in offsets})
        rows = json.loads((interactions.ROOT / 'places.json').read_bytes())['poi'][2]
        for cid, row in enumerate(rows, 1):
            kind, owner = row[7], row[9]
            if row[6] and kind in offsets:
                scripts[kind][cid] = owner
                data[cid] = bytes(offsets[kind]) + struct.pack('<iq', 0, cid)
                nodes[cid] = (owner,)
                expected[owner] = [cid, 0, 1]
        source = (nodes, data, scripts, bool, lambda i: [i, 0, 1, i], None, Mock(), {})
        with patch.object(interactions, 'read_scene', return_value=source):
            interactions.refresh_actions(Path(), 3, scene)
        self.assertEqual(scene['links'], links)
        self.assertEqual(scene['pouches'], [])
        self.assertEqual(len(expected), 29)
        self.assertEqual(scene['arrivals'], expected)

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
