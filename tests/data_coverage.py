"""Recount map evidence. Pass --exports for an independent check against four private 0.4 indices."""

import argparse
import gzip
import json
import math
import struct
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_prefills import ASSEMBLY, DATA, MISSING, index_build
from import_prefills import apply_missing, join_lists, read_missing, read_supply, references

ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return json.loads((DATA / f'{name}.json').read_text())


def route_signals(orders):
    # A reordering must not move an existing signal to a different objective.
    signals = json.loads(subprocess.check_output(['node', 'tests/route-signals.ts'], cwd=ROOT))
    result = {}
    for event, row in signals.items():
        tier, index = map(int, row.split('_'))
        assert 0 <= tier < len(orders) and 0 <= index < len(orders[tier]), event
        result[event] = orders[tier][index]
    assert result == {
        'Page': 'camp',
        'BellNote': 'bell-letter',
        'SavedComrade': 'survivor',
        'AstralColliderActivated': 'collider',
        'SoolObeliskActivated': 'obelisk',
        'GreatBellActivated': 'bell',
        'Paladin': 'paladin',
        'WarriorAltarOath': 'oath',
        'AvallorTombRepaired': 'avallor',
        'YargeeBurried': 'burial',
        'ForgeHeartActivated': 'forge-heart',
        'StellarAnvilRepaired': 'anvil',
        'TeralixorLegacyReceived': 'legacy',
        'HolyBeaconActivated': 'beacon',
        'ThreeHeadedBooksSealed': 'seal',
    }, result
    return Counter(int(key.split('_')[0]) for key in set(signals.values()))


def models(tier, boxes):
    frames = read(f'containers-{tier}')
    active = {row[9] for row in boxes if row[6] and not row[5]}
    assert Counter(frame[0] for frame in frames) == Counter(active), tier
    with gzip.open(DATA / f'art/containers-{tier}.bin') as source:
        pack = json.load(source)
    assert pack['tier'] == tier and pack['version'] == 1
    owners = set()
    for owner, mesh, texture, *_ in pack['instances']:
        assert 0 <= mesh < len(pack['meshes']) and -1 <= texture < len(pack['images'])
        if owner:
            owners.add(owner)
    assert Counter(owners) == Counter(row[9] for row in boxes), tier
    for key in pack['images'] + list(pack['details'].values()):
        assert (DATA / 'art' / f'{key}.bin').stat().st_size
    return len(active), sum(style == 'mounted' for _, style, *_ in frames)


def placement(nodes, tid, origin):
    # Transform the local origin up the Unity hierarchy, scaling before each rotation.
    a = b = c = 0.0
    active = True
    menu = False
    while tid:
        tid, name, enabled, (x, y, z, w, px, py, pz, sx, sy, sz) = nodes[tid]
        menu |= 'StartMenu' in name
        active = active and enabled
        a, b, c = a * sx, b * sy, c * sz
        f = 2 / (x * x + y * y + z * z + w * w)
        i, j, k = f * (y * c - z * b), f * (z * a - x * c), f * (x * b - y * a)
        a, b, c = (
            a + w * i + y * k - z * j + px,
            b + w * j + z * i - x * k + py,
            c + w * k + x * j - y * i + pz,
        )
    return (a - origin[0], origin[1] - c, b), active, menu


def verify_export(
    folder, tier, points, routes, lamps, edges, lists, known, assembly, mounted, targeted
):
    nodes = {}
    components = defaultdict(dict)
    payloads = {}
    boxes = {}
    with ZipFile(folder / f'tier-{tier}-index.zip') as archive:
        report = json.loads(archive.read('report.json'))
        assert report['assembly'] == assembly and report['level'] == tier + 1 and report['version'] == 2
        with archive.open('links.bin') as source:
            while header := source.read(12):
                key, size = struct.unpack('<qI', header)
                raw = source.read(size)
                assert len(raw) == size and key not in payloads
                payloads[key] = raw
        with archive.open(f'scene-{tier + 1}.jsonl') as source:
            next(source)
            for tid, parent, obj, name, enabled, local, parts in map(json.loads, source):
                assert tid not in nodes
                nodes[tid] = parent, name, enabled, local
                for key, kind in parts:
                    components[kind][key] = tid
                types = {kind: key for key, kind in parts}
                if 'BoxAction' in types:
                    assert {'Container', 'ObjectInteraction', 'SaveableObject'} <= types.keys(), tid
                    raw = payloads[types['Container']]
                    assert struct.unpack_from('<iq', raw) == (0, obj), tid
                    boxes[tid] = references(raw)

    # A random anchor can have AlwaysMountedRope without a fixed destination.
    # Only a reciprocal pair with an assigned rope qualifies for a route hint.
    ropes = components['RopeTransition']
    attached = set()
    for key, tid in ropes.items():
        raw = payloads[key]
        file_id, destination = struct.unpack_from('<iq', raw, 52)
        if file_id or not destination or raw[64] or not raw[100]:
            continue
        assert struct.unpack_from('<iq', payloads[destination], 52) == (0, key)
        assert struct.unpack_from('<q', raw, 80)[0]
        assert [tid, 'leads', ropes[destination]] in edges
        attached.add(tid)
    expected = set(mounted)
    if tier == 4 and assembly == ASSEMBLY:
        expected.remove(548531)  # This anchor was not pre-rigged in the original build.
    assert attached == expected, (tier, attached, expected)

    def locate(tid):
        return placement(nodes, tid, report['origin'])

    errors = {}

    def check_position(tid, expected):
        position, active, _ = locate(tid)
        # Retain the direct centimetre-rounding discrepancy count, even at millimetre ties.
        offsets = [abs(a - b) for a, b in zip(position[: len(expected)], expected, strict=True)]
        assert all(math.isfinite(delta) and delta <= 0.006 for delta in offsets), (
            tier,
            tid,
            position,
            expected,
        )
        errors[tid] = max(errors.get(tid, 0.0), *offsets)
        assert all(
            abs(round(a * 1000) - round(b * 1000)) <= 5
            for a, b in zip(position[: len(expected)], expected, strict=True)
        ), (tier, tid, position, expected)
        return active

    by_kind = {k: set(v.values()) for k, v in components.items()}
    for row in points:
        assert row[9] in by_kind[row[7]], (tier, row[9], row[7])
        assert check_position(row[9], row[1:4]) == row[6], (tier, row[9])
    for row in routes:
        check_position(row[5], row[:2])
    for row in lamps:
        check_position(row[3], row[:3])

    # Read Note.Id independently of the survey. The accessible HolyRoom is
    # under Room_StartMenu, so a blanket menu filter drops the warden’s record.
    notes = {
        str(tid): 'n' + str(struct.unpack_from('<i', payloads[key], -32)[0])
        for key, tid in components['Note'].items()
        if locate(tid)[1] and payloads[key][12]
    }
    assert notes == read(f'survey-{tier}')['notes'], (tier, notes)
    assert Counter(notes.keys()) == Counter(
        str(row[9]) for row in points if row[0] == 11 and row[7] == 'Note'
    ), tier

    # Recount the components independently of the mapped rows.
    for tag in ('OpenHiddenDoor', 'CreatureCallTrigger', 'BoxAction'):
        eligible = {key for key in by_kind[tag] if not locate(key)[2]}
        assert Counter(eligible) == Counter(row[9] for row in points if row[7] == tag), (tier, tag)
    mapped = {str(key): refs for key, refs in boxes.items() if not locate(key)[2]}
    typed, indexed = read_supply(folder / 'prefills.json', assembly)
    rebuilt = join_lists(mapped, typed[tier - 1], known, indexed=indexed)
    if targeted is not None:
        rows = targeted[tier - 1]
        targets = MISSING[tier - 1]
        gaps = {
            (int(tid), i) for tid, keys in rebuilt.items() for i, key in enumerate(keys) if key is None
        }
        rebuilt = apply_missing(mapped, rebuilt, targets, rows, known)
        # Independently verify each report row, even for a recent full export
        # that already had the key in the matching slot.
        for tid, index, file_id, path, _, _, key in rows:
            assert mapped[str(tid)][index] == (file_id, path), (tier, tid, index)
            assert key in known and lists[str(tid)][index] == key, (tier, tid, index)
        if not indexed:
            assert gaps == {(row[0], row[1]) for row in rows}, tier
        external = {(row[2], row[3]) for row in rows}
        print(
            f'Tier {tier} verified {len(rows)} targeted slots, {len(external)} external references, '
            f'{len(gaps)} previously unidentified'
        )
    assert rebuilt == lists, (
        f'Tier {tier} mismatch. Include --missing for the original names-only export.'
    )
    for tid, keys in lists.items():
        assert len(keys) == len(mapped[tid]), (tier, tid)
    assert components['Container'].keys() <= payloads.keys()

    # Eight public transform IDs cross the half-centimetre boundary in the 0.4 export.
    # Require an explicit review for any new discrepancy or correction.
    boundary = [set(), {269633, 319780, 379476, 453831, 320256}, {271158, 271169, 278348}, set()]
    outside = {tid for tid, delta in errors.items() if delta > 0.00501}
    assert outside == boundary[tier - 1], (tier, outside)
    print(
        f'Tier {tier} maximum axis offset {max(errors.values()) * 1000:.4f} mm, {len(outside)} above 5.01 mm'
    )
    actors = {r[7] for r in points if r[0] == 22}
    targets = {key: tid for actor in actors for key, tid in components[actor].items()}
    paired = {a for a, relation, _ in edges if relation == 'paired'}
    for source, kind, dest in [
        ('OpenHiddenDoor', 'paired', components['OpenHiddenDoor']),
        ('CreatureCallTrigger', 'calls', targets),
    ]:
        observed = set()
        for key, tid in components[source].items():
            if locate(tid)[2]:
                continue
            data = payloads[key]
            (count,) = struct.unpack_from('<I', data, 32)
            # The remaining mapped doors have empty arrays. A dangling null
            # pointer or a duplicated destination must not count as empty.
            if kind == 'paired':
                assert count == int(tid in paired), (tier, tid, count)
            for index in range(count):
                file, ref = struct.unpack_from('<iq', data, 36 + index * 12)
                assert not file
                if ref:
                    observed.add((tid, kind, dest[ref]))
        assert observed == {tuple(edge) for edge in edges if edge[1] == kind}, (tier, kind)
    print(
        f'Tier {tier} scanned {len(nodes)} transforms, {len(components["Container"])} containers, {len(boxes)} box actions, {len(boxes) - len(mapped)} in the menu.'
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--exports', type=Path, help='Folder with tier-N-index.zip and typed prefills.json'
    )
    parser.add_argument(
        '--missing', type=Path, help='0.4.0.2 targeted report to replay against the indices'
    )
    args = parser.parse_args()
    if args.missing and not args.exports:
        parser.error('--missing needs --exports with the four scene indices')
    places = read('places')
    assembly = index_build(args.exports) if args.exports else None
    targeted = read_missing(args.missing, assembly) if args.missing else None
    known = read('item-names')['en']
    signals = route_signals(places['routeOrder'])
    assert read('art')['models'] is True
    totals = []
    tiers = zip(
        places['poi'],
        places['routes'],
        places['routeOrder'],
        read('interiors'),
        read('interactions'),
        read('lights'),
        read('prefills'),
        strict=True,
    )
    for tier, (poi, routes, order, interior, scene, lamps, lists) in enumerate(tiers, 1):
        assert len(set(order)) == len(routes) and Counter(order) == Counter(row[6] for row in routes)
        items = interior['items']
        assert all(row[0] == 15 and row[6] and not row[5] for row in items)
        points = poi + items + scene['points']
        boxes = [row for row in poi if row[0] == 7]
        active, mounted = models(tier, boxes)
        assert lists.keys() <= {str(row[9]) for row in boxes}
        assert all(keys and all(k in known for k in keys) for keys in lists.values())
        assert sum(map(len, lists.values())) == [58, 65, 24, 0][tier - 1]
        ids = {row[9] for row in points} | {f'light-{row[3]}' for row in lamps}
        pouches = [row[0] for row in scene['pouches']]
        assert len(pouches) == len(set(pouches)) and ids.isdisjoint(pouches)
        assert sorted(pouches) == [list(range(256252, 256269)), [337517], [], []][tier - 1]
        edges = scene['links']
        assert all(a in ids and b in ids for a, _, b in edges)
        doors = {row[9] for row in poi if row[0] == 4}
        pairs = {(a, b) for a, kind, b in edges if kind == 'paired'}
        assert all(a != b and a in doors and b in doors and (b, a) in pairs for a, b in pairs)
        assert not any(row[0] == 9 or row[7] == 'CreatureSpawnPoint' for row in points), (
            tier,
            'unverified spawn record in public map',
        )
        groups = Counter(row[0] for row in points)
        totals.append(
            {
                'Pickup positions': len(items),
                'Mapped boxes with model IDs': len(boxes),
                'Active boxes without a placement flag': active,
                'Mounted compartments in that group': mounted,
                'Pouches with a separate interaction': len(pouches),
                'Nonempty scene lists': len(lists),
                'Fully identified lists': sum(all(keys) for keys in lists.values()),
                'Hidden doors': len(doors),
                'Doors with a reciprocal link': len({a for a, b in pairs}),
                'Creature placements': groups[22],
                'Call zones': groups[23],
                'Route steps': len(routes),
                'Steps with a Live signal': signals[tier - 1],
            }
        )
        if args.exports:
            verify_export(
                args.exports,
                tier,
                points,
                routes,
                lamps,
                edges,
                lists,
                known,
                assembly,
                places['mountedRopes'][tier - 1],
                targeted,
            )
    assert len(totals) == 4
    if targeted is not None:
        records = {}
        for rows in targeted:
            for _, _, _, path, name, kind, key in rows:
                assert records.setdefault((name, path), (kind, key)) == (kind, key), (name, path)
        print(
            f'Checked {sum(map(len, targeted))} slots across {len(records)} distinct external objects'
        )
    guide = (ROOT / 'docs/DATA.md').read_text().splitlines()
    for label in totals[0]:
        row = [tier[label] for tier in totals]
        line = '| ' + ' | '.join(map(str, [label, *row, sum(row)])) + ' |'
        print(line)
        assert line in guide, f'Update docs/DATA.md after reviewing {line}'


if __name__ == '__main__':
    main()
