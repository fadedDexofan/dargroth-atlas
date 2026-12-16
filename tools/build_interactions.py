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
from build_prefills import references
from spark_build import ASSEMBLY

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


def rest_sites(scripts, links, enabled, rows):
    """Only an empty SleepingPlace door list confirms danger. Missing targets are unknown."""
    interactive = set()
    for component, key in scripts['ObjectInteraction'].items():
        if enabled(key) and links[component][12]:
            interactive.update(actions(links[component]))
    sites = {r[9] for r in rows if r[7] == 'SleepingPlace'}
    doors = {r[9] for r in rows if r[7] == 'DoorAction'}
    unsafe = []
    edges = set()
    for component, key in scripts['SleepingPlace'].items():
        if (
            key not in sites
            or component not in interactive
            or not enabled(key)
            or not links[component][12]
        ):
            continue
        raw = links[component]
        # DoorAction local pointers immediately follow the component header.
        count = struct.unpack_from('<I', raw, 32)[0]
        if 36 + 12 * count > len(raw):
            raise ValueError(f'Invalid SleepingPlace door list on {key}')
        if count == 0:
            unsafe.append(key)
            continue
        targets = set()
        for i in range(count):
            ref = pointer(raw, 36 + 12 * i)
            target = scripts['DoorAction'].get(ref)
            if target not in doors or not enabled(target) or not links[ref][12]:
                # Never present a partial list as sufficient for safe rest.
                break
            targets.add(target)
        else:
            edges.update((key, 'shelter', target) for target in targets)
    return sorted(unsafe), edges


def tap_handles(scripts, links, enabled, points, items):
    """Link each visible reservoir tap to the item its Init can move to a container."""
    handles = {r[9] for r in items if r[7] == 'HandItem'}
    taps = {r[9] for r in points if r[7] == 'ReservoirTapAction'}
    result = {}
    for component, key in scripts['ReservoirTapAction'].items():
        raw = links[component]
        if key not in taps or not enabled(key) or not raw[12]:
            continue
        # The last three serialized references are TapItem, TapItemPoint and WaterBuff.
        handle = scripts['HandItem'].get(pointer(raw, len(raw) - 36))
        if handle not in handles or handle in result.values():
            raise ValueError(f'Invalid tap handle {handle} for {key}')
        result[key] = handle
    if taps != result.keys():
        raise ValueError(f'Unresolved taps {taps - result.keys()}')
    return dict(sorted(result.items()))


def pouch_locations(tier, nodes, links, scripts, enabled, point, objects, rows) -> list[list]:
    """Locate interactive pouches by Container.Name, including those filled at runtime."""
    containers = scripts['Container']
    known = {row[9] for row in rows}
    result = []
    for component, key in containers.items():
        raw = links[component]
        offset = 40 + 12 * len(references(raw))
        if offset + 4 > len(raw):
            raise ValueError(f'Missing Container.Name at {key}')
        size = struct.unpack_from('<I', raw, offset)[0]
        start = offset + 4
        if start + size > len(raw):
            raise ValueError(f'Truncated Container.Name at {key}')
        if raw[start : start + size] != b'BagOfCoins':
            continue

        parts = nodes[key][-1]
        if (
            key in known
            or not enabled(key)
            or sorted(parts.values()) != ['Container', 'ObjectInteraction', 'SaveableObject']
            or parts.get(component) != 'Container'
        ):
            raise ValueError(f'Unexpected pouch owner at {key}')
        for cid, tag in parts.items():
            data = links[cid]
            if len(data) < 13 or not data[12] or objects.get(pointer(data, 0)) != key:
                raise ValueError(f'Inactive or mismatched pouch {tag} at {key}')
            # An empty action list puts LinkToObject after CheckPoint at byte 80.
            if tag == 'ObjectInteraction' and (len(data) < 92 or actions(data) or any(data[80:92])):
                raise ValueError(f'Unexpected pouch interaction at {key}')
        pos = point(key)[:3]
        if len(pos) != 3 or not all(math.isfinite(v) for v in pos):
            raise ValueError(f'Invalid pouch coordinates at {key}')
        result.append([key, *pos])

    # These are the complete, separately rendered pouch owners in both audited builds.
    expected = (list(range(256252, 256269)), [337501], [], [])[tier - 1]
    result.sort()
    if [row[0] for row in result] != expected:
        raise ValueError(f'Unexpected pouch set on tier {tier}')

    # Two containers within four centimetres on every axis could both match
    # one Live observation at the two-centimetre per-axis tolerance.
    if result:
        centers = {key: point(key)[:3] for key in containers.values()}
        for key, *pos in result:
            for other, center in centers.items():
                if key != other and all(
                    abs(round(a * 100) - round(b * 100)) <= 4 for a, b in zip(pos, center, strict=True)
                ):
                    raise ValueError(f'Ambiguous pouch location at {key} and {other}')
    return result


def walk_arrivals(scripts, links, enabled, point, nodes, rows):
    """Map local passage transforms to their own landing, never the remote exit."""
    arrivals = {}
    for kind, offset in [('RopeTransition', 40), ('LadderTransition', 44), ('GrillTransition', 36)]:
        owners = {row[9] for row in rows if row[7] == kind and row[6]}
        for component, key in scripts.get(kind, {}).items():
            if key not in owners:
                continue
            data = links.get(component, b'')
            spawn = pointer(data, offset) if len(data) >= offset + 12 else 0
            if (
                not spawn
                or spawn not in nodes
                or nodes[spawn][0] != key
                or not enabled(spawn)
                or key in arrivals
            ):
                raise ValueError(f'Unexpected {kind} landing at {key}')
            arrivals[key] = point(spawn)[:3]
        if not owners <= arrivals.keys():
            raise ValueError(f'Missing {kind} landing')
    return dict(sorted(arrivals.items()))


def refresh_actions(folder: Path, tier: int, scene: dict) -> dict:
    # The hotfix exports contain new indices but no matching collider archives.
    nodes, links, scripts, enabled, point, _, world, objects = read_scene(
        folder, tier, assembly=ASSEMBLY
    )
    rows = json.loads((ROOT / 'places.json').read_text())['poi'][tier - 1]
    unsafe, doors = rest_sites(scripts, links, enabled, rows)
    # Preserve the order of independently restored collider-room links.
    if sorted(tuple(r) for r in scene['links'] if r[1] == 'shelter') != sorted(doors):
        edges = [edge for edge in scene['links'] if edge[1] != 'shelter']
        scene['links'] = sorted([*edges, *doors], key=lambda r: (r[0], r[1], str(r[2])))
    scene['unsafeRest'] = unsafe
    items = json.loads((ROOT / 'interiors.json').read_text())[tier - 1]['items']
    scene['tapHandles'] = tap_handles(scripts, links, enabled, scene['points'], items)
    scene['pouches'] = pouch_locations(
        tier, nodes, links, scripts, enabled, point, objects, rows + items + scene['points']
    )
    scene['arrivals'] = walk_arrivals(scripts, links, enabled, point, nodes, rows)
    print(tier, 'unsafe sites', len(unsafe), 'shelter links', len(doors))
    world.cache_clear()
    return scene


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
    unsafe, edges = rest_sites(scripts, links, enabled, rows)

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
    pouches = pouch_locations(
        tier, nodes, links, scripts, enabled, point, objects, rows + items + extra
    )
    print('Bounds', Counter(groups[k] for k in boxes))
    world.cache_clear()
    print(tier, Counter(r[0] for r in extra), len(anchors), Counter(r[1] for r in edges))
    return {
        'boxes': dict(sorted(boxes.items())),
        'points': sorted(extra),
        'anchors': dict(sorted(anchors.items())),
        'links': sorted(edges, key=lambda r: (r[0], r[1], str(r[2]))),
        'unsafeRest': unsafe,
        'tapHandles': tap_handles(scripts, links, enabled, extra, items),
        'pouches': pouches,
        'arrivals': walk_arrivals(scripts, links, enabled, point, nodes, rows),
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument(
        '--refresh-actions',
        action='store_true',
        help='Refresh rest sites, tap handles, pouches and passage landings from 0.4.0.2 indices',
    )
    args = parser.parse_args()
    if args.refresh_actions:
        existing = json.loads((ROOT / 'interactions.json').read_text())
        result = [refresh_actions(args.folder, tier, existing[tier - 1]) for tier in range(1, 5)]
    else:
        result = [build(args.folder, tier) for tier in range(1, 5)]
    (ROOT / 'interactions.json').write_text(
        json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n'
    )
