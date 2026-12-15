# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Project verified secret floor tiles, curse locations and enclosed rest areas."""

import argparse
import json
import re
from pathlib import Path

import numpy as np
from build_lights import ROOT, read_scene
from build_prefills import HOTFIX_0402
from build_rest import rest_rooms

# Named room transforms in 0.4.0.2. Several other hidden-door parents are
# passages or animated panels, which cannot establish a room boundary.
SECRET_ROOMS = {
    'SecretRoom_01',
    'SecretRoom_02',
    'SecretRoom_04',
    'ROOM_secret_guardhouse',
    'ROOM_HiddenPlace',
    'ROOM_ArmoryHiddenStore',
    'LibraryTower_HiddenPlace02',
    'ROOM_Living2personHidden',
    'ROOM_ElevatorStoreHiden',
}
FLOOR = re.compile(r'Floor4m_Atl002(?: \(\d+\))?')
# Local corners in metres, including a homogeneous coordinate for translation.
CORNERS = np.array([[-2, 0, -2, 1], [-2, 0, 2, 1], [2, 0, 2, 1], [2, 0, -2, 1]])


def secret_tiles(nodes, enabled, chain, world) -> list[list[int]]:
    """Project only the intact 4 × 4 m floor meshes checked against the renderer export."""
    tiles = []
    for tid, (_, name, *_) in nodes.items():
        if not FLOOR.fullmatch(name) or not enabled(tid):
            continue
        if not any(nodes[parent][1] in SECRET_ROOMS for parent in chain(tid)):
            continue
        projected = CORNERS @ world(tid).T
        if np.max(np.abs(projected[:, 1])) > 0.005:
            raise ValueError(f'Secret floor {tid} is off the main level')
        tiles.append(np.rint(projected[:, [0, 2]] * 100).astype(int).ravel().tolist())
    return tiles


def build(folder: Path, tier: int) -> dict:
    nodes, links, scripts, enabled, point, chain, world, _ = read_scene(
        folder, tier, assembly=HOTFIX_0402
    )
    curses = []
    for component, tid in scripts['CursedLocation'].items():
        if not enabled(tid) or not links[component][12]:
            continue
        path = (
            ''.join(nodes[parent][1] for parent in chain(tid)).lower().replace('_', '').replace(' ', '')
        )
        if any(scene in path for scene in ('startmenu', 'startscene', 'background', 'transitionway')):
            continue
        # The scene provides a transform, not a curse radius or the state after lighting a Beacon.
        curses.append(point(tid)[:3])
    return {
        'secrets': secret_tiles(nodes, enabled, chain, world),
        'curses': curses,
        'rooms': rest_rooms(tier, nodes, enabled, chain, world),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        'folder', type=Path, help='Directory with four tier-N-index.zip files for 0.4.0.2'
    )
    parser.add_argument('--output', type=Path, default=ROOT / 'zones.json')
    args = parser.parse_args()
    zones = [build(args.folder, tier) for tier in range(1, 5)]
    args.output.write_text(json.dumps(zones, separators=(',', ':')) + '\n')
