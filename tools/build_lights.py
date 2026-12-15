# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Extract placed light controls from the four Spark 0.4 scene indices."""

from __future__ import annotations

import argparse
import json
import struct
from collections import Counter, defaultdict
from functools import cache
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from build_survey import ASSEMBLY, ROOT
from scipy.spatial.transform import Rotation


def pointer(data: bytes, start: int) -> int:
    file_id, path_id = struct.unpack_from('<iq', data, start)
    return 0 if file_id else path_id


def actions(data: bytes) -> list[int]:
    count = struct.unpack_from('<i', data, 32)[0]
    if not 0 <= count <= (len(data) - 36) // 12:
        raise ValueError('Invalid ObjectInteraction action count')
    return [pointer(data, 36 + 12 * i) for i in range(count)]


def read_scene(folder: Path, tier: int, *, assembly: str = ASSEMBLY):
    links = {}
    with ZipFile(folder / f'tier-{tier}-index.zip') as index:
        report = json.loads(index.read('report.json'))
        if report['assembly'] != assembly or report['level'] != tier + 1:
            raise ValueError('Expected matching Spark 0.4 indices')
        with index.open('links.bin') as source:
            while header := source.read(12):
                key, length = struct.unpack('<qI', header)
                data = source.read(length)
                if len(data) != length:
                    raise ValueError('Incomplete component data')
                links[key] = data
        with index.open(f'scene-{tier + 1}.jsonl') as source:
            next(source)
            nodes = {}
            objects = {}
            for key, parent, obj, name, active, transform, components in map(json.loads, source):
                nodes[key] = parent, name, active, transform, dict(components)
                objects[obj] = key
    x, z = report['origin']
    origin = np.array([[1, 0, 0, -x], [0, 1, 0, 0], [0, 0, -1, z], [0, 0, 0, 1]])

    def chain(key: int):
        while key:
            yield key
            key = nodes[key][0]

    def enabled(key: int) -> bool:
        return all(nodes[k][2] for k in chain(key))

    @cache
    def world(key: int) -> np.ndarray:
        if not key:
            return origin
        parent, _, _, v, _ = nodes[key]
        local = np.eye(4)
        local[:3, :3] = Rotation.from_quat(v[:4]).as_matrix() * v[7:]
        local[:3, 3] = v[4:7]
        return world(parent) @ local

    def point(key: int) -> list:
        return [*np.round(world(key)[[0, 2, 1], 3], 2).tolist(), key]

    scripts = defaultdict(dict)
    for key, (_, _, _, _, components) in nodes.items():
        for component, tag in components.items():
            scripts[tag][component] = key
    return nodes, links, scripts, enabled, point, chain, world, objects


def build(folder: Path, tier: int) -> list[list]:
    nodes, links, scripts, enabled, point, chain, world, _ = read_scene(folder, tier)
    # A SwitchAction reference alone is insufficient. Disabled objects and
    # switches absent from ObjectInteraction.Actions do not provide a control.
    interactive = set()
    for component, key in scripts['ObjectInteraction'].items():
        if enabled(key) and links[component][12]:
            interactive.update(actions(links[component]))
    switches = defaultdict(list)
    for component, key in scripts['SwitchAction'].items():
        if component in interactive and enabled(key) and links[component][12]:
            target = pointer(links[component], 80)
            if target:
                if target not in scripts['StaticLampAction']:
                    raise ValueError(f'Expected a local lamp reference at {key}')
                switches[target].append(key)
    beds = {}
    for component, key in scripts['SleepingPlace'].items():
        if component in interactive and enabled(key) and links[component][12]:
            # BonfireActive precedes twelve references and the final flag.
            # Read from the end to skip variable-size events and lists.
            fire = pointer(links[component], len(links[component]) - 160)
            if fire not in scripts['Bonfire'] or key not in chain(scripts['Bonfire'][fire]):
                raise ValueError(f'Invalid SleepingPlace.BonfireActive on {key}')
            beds[fire] = key

    # These three controllers each carry a local reference to a StaticLightPoint.
    # Offsets refer to the verified 0.4 build. Reject a stale or foreign target.
    special = {}
    for tag, offset, method in [
        ('SoolObeliskAction', 128, 'obelisk'),
        ('PedestalAction', 92, 'artifact'),
        ('TeralixorPortal', 96, 'portal'),
    ]:
        for component, key in scripts[tag].items():
            if not enabled(key) or not links[component][12]:
                continue
            target = pointer(links[component], offset)
            if target not in scripts['StaticLightPoint']:
                raise ValueError(f'Invalid {tag} light reference on {key}')
            special[target] = method

    rows = []
    exclusions = Counter()
    for script in ('StaticLampAction', 'Bonfire', 'StaticLightPoint', 'HolyBeacon'):
        for component, key in scripts[script].items():
            ancestry = list(chain(key))
            if any('startmenu' in nodes[k][1].lower() for k in ancestry):
                exclusions['menu'] += 1
                continue
            owners = {name for k in ancestry for name in nodes[k][4].values()}
            switch = None
            activation = 'unknown'
            if script == 'StaticLampAction':
                data = links[component]
                if not enabled(key) or not data[12]:
                    exclusions['inactive lamp'] += 1
                    continue
                if data[32] not in (0, 1):
                    raise ValueError(f'Invalid lamp state at {key}')
                kind = 'Lamp'
                state = 'lit' if data[32] else 'off'
                controls = switches[component]
                if len(controls) > 1:
                    raise ValueError(f'Ambiguous switch for {key}')
                if controls:
                    activation = 'switch'
                    switch = point(controls[0])
                elif component in interactive:
                    activation = 'use'
                elif 'HeroesSunActivator' in owners:
                    activation = 'pedestals'
            elif script == 'Bonfire':
                if component not in beds:
                    exclusions['unlinked fire'] += 1
                    continue
                kind = 'Bonfire'
                state = 'unknown' if enabled(key) else 'off'
                activation = 'rest'
            elif script == 'HolyBeacon':
                kind = 'Beacon'
                state = 'off'
                activation = 'statues'
            else:
                kind = 'Light stone' if 'CortStatueLightStone' in owners else 'Light source'
                if component in special:
                    activation = special[component]
                elif 'CortStatueLibraryController' in owners and kind == 'Light stone':
                    activation = 'statue'
                elif 'EnergyCore' in owners:
                    activation = 'core'
                elif 'ForgeAction' in owners and any(
                    i in interactive
                    for k in ancestry
                    for i, tag in nodes[k][4].items()
                    if tag == 'ForgeAction'
                ):
                    kind = 'Forge'
                    activation = 'use'
                # An enabled controller alone does not prove the bulb emits light.
                state = 'off' if activation != 'unknown' and not enabled(key) else 'unknown'
            rows.append([*point(key), kind, state, activation, switch])
    # Keep native emitters outside the marker set until any new unowned lights
    # are checked for decorative, character and effect use.
    native = scripts['UnityEngine.Light']
    if native:
        owners = {row[3] for row in rows}
        unowned = []
        for component, key in native.items():
            data = links[component]
            if data[12] and enabled(key) and not owners.intersection(chain(key)):
                intensity, radius = struct.unpack_from('<ff', data, 40)
                unowned.append((key, nodes[key][1], intensity, radius))
        print('Native emitters', len(native), 'enabled without a mapped ancestor', len(unowned))
        for item in unowned:
            print('Review', *item)
    world.cache_clear()
    print(tier, len(rows), Counter((r[4], r[5], r[6]) for r in rows), exclusions)
    return sorted(rows, key=lambda row: row[3])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exports', type=Path)
    args = parser.parse_args()
    lights = [build(args.exports, tier) for tier in range(1, 5)]
    (ROOT / 'lights.json').write_text(json.dumps(lights, separators=(',', ':')) + '\n')
