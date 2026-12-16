# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3"]
# ///
"""Use real published geometry but renumber its material transport IDs."""

import argparse
import json
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import build_contours
import terrain_source


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=build_contours.ROOT)
    root = parser.parse_args().root
    build_contours.ROOT = terrain_source.DATA = root

    published = {
        561: 'MAT_Rocks_NoCut',
        76: 'MAT_PlinthGrill_056ATL_TileBronza_NoCut',
        385: 'MAT_Wall_201ATL_NoCut',
    }
    new_slots = {31: 561, 18: 76, 84: 385}
    names = {
        f'fixture:{number:04d}': [
            published[new_slots[number]] if number in new_slots else 'Unused fixture'
        ]
        for number in range(85)
    }
    read = terrain_source.world_faces

    def renumbered(index, tier, kinds, *, materials=None):
        if materials:
            assert materials <= new_slots.keys(), f'used stale material slots: {materials}'
            materials = {new_slots[slot] for slot in materials}
        yield from read(index, tier, kinds, materials=materials)

    with patch.object(build_contours, 'world_faces', renumbered):
        deck, edges = build_contours.fallen_deck(names)
    checked = json.loads((root / 'survey-2.json').read_text())
    assert deck == checked['fallenDeck']
    assert edges == checked['backingEdges']


if __name__ == '__main__':
    main()
