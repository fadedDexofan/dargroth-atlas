# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Join scene interactions to their controls, requirements and destinations."""

from __future__ import annotations

import argparse
import json
import math
import struct
from collections import Counter
from itertools import product
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_lights import ROOT, actions, pointer, read_scene

# Controller classes derived from Creature. Labels describe the scene, not
# the post-generation enemy roster or a bestiary variant inferred from a mesh.
ACTORS = {
    'SpiderController': 'Spider',
    'NissController': 'Niss',
    'CorpseController': 'Undead',
    'RatController': 'Rat',
    'PrisonerController': 'Prisoner',
    'ObserverController': 'Observer',
    'CortController': 'Kort',
    'CruelController': 'Cruel',
    'GrueController': 'Grue',
    'MeatHtonikaController': 'Bloodguzzler',
    'SmallSpider': 'Small spider',
    'SlugController': 'Slug',
}
CONTROLS = {
    'TextPlateAction': 'Inscription',
    'MechanicBridge': 'Mechanical bridge',
    'BatteryBoxAction': 'Battery socket',
    'ReservoirTapAction': 'Reservoir tap',
    'PedestalAction': 'Artifact pedestal',
    'AltarConsole': 'Altar console',
    'LockKeyAction': 'Gate lock',
    'DummyAction': 'Training dummy',
    'StoneCoffinAction': 'Stone coffin',
    'AltarBurialAction': 'Burial altar',
    'EnergyCoreSegmentAction': 'Energy core segment',
    'ThreeHeadedBookPedestal': 'Book pedestal',
    'CortStatueLibraryAction': 'Library statue',
    'LiftActiveElement': 'Lift mechanism',
    'ThreeHeadedStatueAction': 'Three-headed statue',
}
# Local PPtr fields in the assembly pinned in build_survey. Keep the expected
# target type next to every byte offset. A null reference is not a link.
FIELDS = {
    'SwitchAction': [
        (32, 'SteelGate', 'opens'),
        (44, 'DoorAction', 'unlocks'),
        (56, 'MechanicBridge', 'moves'),
        (68, 'GreatBell', 'activates'),
        (80, 'StaticLampAction', 'activates'),
    ],
    'RopeTransition': [(52, 'RopeTransition', 'leads')],
    'GrillTransition': [(48, 'GrillTransition', 'leads')],
    'LadderTransition': [(32, 'DoorAction', 'hatch'), (56, 'LadderTransition', 'leads')],
    'Lock': [(32, 'Key', 'requires')],
    'LockKeyAction': [(32, 'SteelGate', 'opens')],
    'DoorArtifactAction': [(32, 'Artifact', 'requires')],
    'HeroPedestalAction': [(44, 'Artifact', 'requires')],
    'PedestalAction': [(32, 'Artifact', 'requires')],
    'LockArtifactAction': [(32, 'Artifact', 'requires'), (48, 'SteelGate', 'opens')],
    'BatteryBoxAction': [(44, 'Artifact', 'requires')],
}
ARRAYS = {
    'SwitchAction': (92, 'StonePressurePlate', 'disarms'),
    'StonePressurePlate': (44, 'StaticTrap', 'triggers'),
    'OpenHiddenDoor': (32, 'OpenHiddenDoor', 'paired'),
    'CreatureCallTrigger': (32, 'Creature', 'calls'),
}


def build(folder: Path, tier: int) -> dict:
    nodes, links, scripts, enabled, point, chain, world, objects = read_scene(folder, tier)
    types = {i: (key, kind) for kind, entries in scripts.items() for i, key in entries.items()}
    rows = json.loads((ROOT / 'places.json').read_text())['poi'][tier - 1]
    items = json.loads((ROOT / 'interiors.json').read_text())[tier - 1]['items']
    lights = json.loads((ROOT / 'lights.json').read_text())[tier - 1]
    keys = {r[9] for r in rows + items}
    lamps = {r[3] for r in lights}

    def included(key: int) -> bool:
        path = ''.join(nodes[k][1] for k in chain(key)).lower().replace('_', '').replace(' ', '')
        return 'startmenu' not in path and 'startscene' not in path and 'background' not in path

    extra = []
    anchors = {}
    edges = set()

    def add(k: int, tag: str, title: str, group: int) -> None:
        if k in keys or not included(k):
            return
        x, z, y, _ = point(k)
        extra.append([group, x, z, y, title, int(group != 21), int(enabled(k)), tag, title, k])
        keys.add(k)

    for i, owner in scripts['ObjectInteraction'].items():
        data = links[i]
        refs = actions(data)
        # Five aligned boolean fields followed by HighlightMaterial and CheckPoint.
        check = pointer(data, 68 + 12 * len(refs))
        for component in refs:
            k, kind = types[component]
            if kind in CONTROLS:
                add(k, kind, CONTROLS[kind], 21)
            if k in keys and check in nodes and enabled(owner) and data[12]:
                pos = point(check)[:3]
                if math.dist(pos, point(k)[:3]) <= 5:
                    anchors[k] = pos
    for kind, title in ACTORS.items():
        for k in scripts[kind].values():
            add(k, kind, title, 22)
    for k in scripts['CreatureCallTrigger'].values():
        add(k, 'CreatureCallTrigger', 'Creature call trigger', 23)
    for k in scripts['MechanicBridge'].values():
        add(k, 'MechanicBridge', 'Mechanical bridge', 21)

    def link(k: int, ref: int, expected: str, relation: str) -> None:
        if not ref:
            return
        other, actual = types[ref]
        if actual != expected and not (expected == 'Creature' and actual in ACTORS):
            raise ValueError(f'{k}: expected {expected}, found {actual}')
        if other == k:
            return
        if actual == 'StaticLampAction' and other in lamps:
            edges.add((k, relation, f'light-{other}'))
        elif other in keys:
            edges.add((k, relation, other))

    # PortalWay.RemotePoint points to a Transform, not a script. Most
    # destinations are spawn points without a corresponding portal marker.
    portals = set(scripts['PortalWay'].values()) & keys
    for component, owner in scripts['PortalWay'].items():
        raw = links[component]
        gates = struct.unpack_from('<I', raw, 32)[0]
        # Skip SteelGates and LocalPoint before reading RemotePoint.
        remote = pointer(raw, 48 + gates * 12)
        if owner in portals and remote in portals and remote != owner:
            edges.add((owner, 'leads', remote))

    for kind in FIELDS.keys() | ARRAYS.keys():
        for i, k in scripts[kind].items():
            if k not in keys:
                continue
            raw = links[i]
            for offset, expected, rel in FIELDS.get(kind, []):
                link(k, pointer(raw, offset), expected, rel)
            if kind in ARRAYS:
                start, expected, rel = ARRAYS[kind]
                count = struct.unpack_from('<I', raw, start)[0]
                if start + 4 + 12 * count > len(raw):
                    raise ValueError(f'Invalid {kind} array')
                for j in range(count):
                    link(k, pointer(raw, start + 4 + j * 12), expected, rel)
    # Use only colliders owned by the exact transform. Child props and
    # overlapping walls are not reliable substitutes for a missing hit box.
    groups = {r[9]: r[0] for r in rows + extra}
    boxes = {}
    offsets = np.array(list(product([-0.5, 0.5], repeat=3)))
    with ZipFile(folder / f'tier-{tier}-geometry.zip') as geo:
        if json.loads(geo.read('report.json'))['scene'] != f'level{tier + 1}':
            raise ValueError('Geometry tier mismatch')
        for obj, shape, *geometry in json.loads(geo.read('colliders.json')):
            key = objects.get(obj)
            if shape != 'BoxCollider' or groups.get(key) not in (2, 4, 5, 6, 8, 10, 12, 13, 14, 21):
                continue
            center, size = geometry[:3], geometry[3:]
            matrix = world(key)
            corners = (offsets * size + center) @ matrix[:3, :3].T + matrix[:3, 3]
            if np.linalg.norm(np.ptp(corners, axis=0)) > 8:
                continue
            boxes.setdefault(key, []).append(corners.round(2).tolist())
        for obj, shape, _, center, size, radius, *_ in json.loads(geo.read('triggers.json')):
            key = objects.get(obj)
            if groups.get(key) != 23:
                continue
            matrix = world(key)
            if shape == 'BoxCollider':
                corners = (offsets * size + center) @ matrix[:3, :3].T + matrix[:3, 3]
                boxes.setdefault(key, []).append(corners.round(2).tolist())
            elif shape == 'SphereCollider':
                pos = matrix[:3, :3] @ center + matrix[:3, 3]
                distance = radius * np.linalg.norm(matrix[:3, :3], axis=0).max()
                angles = np.arange(24) * np.pi / 12
                ring = np.column_stack((np.sin(angles), np.zeros(24), np.cos(angles)))
                boxes.setdefault(key, []).append((pos + distance * ring).round(2).tolist())
    print('Bounds', Counter(groups[k] for k in boxes))
    world.cache_clear()
    print(tier, Counter(r[0] for r in extra), len(anchors), Counter(r[1] for r in edges))
    return {
        'boxes': dict(sorted(boxes.items())),
        'points': sorted(extra),
        'anchors': dict(sorted(anchors.items())),
        'links': sorted(edges, key=lambda r: (r[0], r[1], str(r[2]))),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    source = parser.parse_args().folder
    result = [build(source, tier) for tier in range(1, 5)]
    (ROOT / 'interactions.json').write_text(
        json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n'
    )
