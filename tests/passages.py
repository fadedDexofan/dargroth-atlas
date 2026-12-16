"""Check published map connections, optionally against the four 0.4.0.3 indices."""

import argparse
import json
import struct
import sys
from collections import Counter
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from data_coverage import placement, read
from spark_build import ASSEMBLY

# Counts include both ends of each passage, even inactive scene objects.
MARKERS = {
    'NextLevelAction': (3, [1, 1, 1, 1]),
    'OpenHiddenDoor': (4, [10, 8, 7, 14]),
    'RopeTransition': (5, [2, 6, 13, 16]),
    'GrillTransition': (5, [20, 20, 22, 10]),
    'LadderTransition': (5, [0, 4, 6, 4]),
    'PortalWay': (5, [0, 13, 5, 8]),
    'LibraryTowerPortal': (5, [0, 0, 0, 21]),
    'HolyBeacon': (10, [0, 0, 0, 1]),
    'CortStatueLibraryAction': (21, [0, 0, 0, 4]),
}


def geometry(tier):
    geo, survey = read(f'geometry-{tier}'), read(f'survey-{tier}')
    faces = geo['data']
    mask, hidden = set(geo['terrainMask']), set(geo['serviceFaces'])
    assert not mask & hidden and mask | hidden <= set(range(len(faces)))
    stairs = survey['stairs']
    assert all(len(r) >= 7 and len(r) % 2 == 1 for r in stairs)
    above = {i for i in hidden if faces[i][0] > 160}
    assert len(above) == [0, 95, 15, 23][tier - 1]
    assert all(faces[i][0] < -160 for i in hidden - above)
    counts = len(faces), len(hidden - above), len(stairs)
    assert counts == [(9031, 158, 171), (13181, 124, 458), (8150, 182, 153), (7944, 128, 759)][tier - 1]
    # Keep duplicate footprints on different floors distinct. Coordinates are in centimetres.
    result = Counter()
    for i, (height, _, *xy) in enumerate(faces):
        ys = survey['slopes'].get(str(i), [height] * (len(xy) // 2))
        assert 2 * len(ys) == len(xy) >= 6 and abs(sum(ys) / len(ys) - height) <= 1
        result[tuple(xy), tuple(ys)] += 1
    return result


def navigation(stream, origin):
    faces = Counter()
    while header := stream.read(5):
        source, count = struct.unpack('<BI', header)
        assert source == 0
        for _ in range(count):
            size = stream.read(1)[0]
            vertices = list(struct.iter_unpack('<fff', stream.read(12 * size)))
            assert len(vertices) == size
            xy = tuple(round(v * 100) for x, _, z in vertices for v in (x - origin[0], origin[1] - z))
            faces[xy, tuple(round(y * 100) for _, y, _ in vertices)] += 1
    return faces


def compare(folder, tier, faces, markers, links, mounted, arrivals):
    nodes, parts, blobs = {}, {}, {}
    with ZipFile(folder / f'tier-{tier}-index.zip') as archive:
        report = json.loads(archive.read('report.json'))
        assert report['level'] == tier + 1 and report['version'] == 2
        assert report['assembly'] == ASSEMBLY, (tier, 'wrong passage source assembly')
        origin = report['origin']
        with archive.open('nav.xyz') as stream:
            assert navigation(stream, origin) == faces, (tier, 'navigation mismatch')
        with archive.open('links.bin') as stream:
            while header := stream.read(12):
                key, size = struct.unpack('<qI', header)
                raw = stream.read(size)
                assert len(raw) == size and key not in blobs
                blobs[key] = raw
        with archive.open(f'scene-{tier + 1}.jsonl') as stream:
            next(stream)
            for tid, parent, _, name, enabled, local, scripts in map(json.loads, stream):
                nodes[tid] = parent, name, enabled, local
                for key, kind in scripts:
                    if kind in MARKERS or kind == 'DoorAction':
                        parts[key] = (kind, tid)

    def pointer(data, offset):
        file_id, destination = struct.unpack_from('<iq', data, offset)
        assert file_id == 0
        return destination

    found, expected, ropes = set(), set(), set()
    portals = {tid for kind, tid in parts.values() if kind == 'PortalWay'}
    for key, (kind, tid) in parts.items():
        if kind not in MARKERS:
            continue
        xyz, active, menu = placement(nodes, tid, origin)
        if menu and (tier, tid) != (1, 189884):
            continue
        assert tid in markers, (tier, tid, kind, 'scene passage marker is missing')
        row = markers[tid]
        assert (row[7], row[6]) == (kind, active), (tier, tid)
        assert all(abs(x - y) <= 0.006 for x, y in zip(xyz, row[1:4], strict=True)), (tier, tid)
        found.add(tid)
        if kind in ('NextLevelAction', 'HolyBeacon', 'CortStatueLibraryAction'):
            continue
        raw = blobs[key]
        if kind in ('RopeTransition', 'GrillTransition', 'LadderTransition'):
            # Local Transform immediately precedes the optional far endpoint.
            offset = {'LadderTransition': 44, 'RopeTransition': 40, 'GrillTransition': 36}[kind]
            local = pointer(raw, offset)
            assert nodes[local][0] == tid
            feet, on, _ = placement(nodes, local, origin)
            assert on == active
            if active:
                assert all(abs(x - y) < 0.006 for x, y in zip(feet, arrivals[str(tid)], strict=True))
        if kind == 'PortalWay':
            # RemotePoint is the second Transform after the SteelGates array.
            count = struct.unpack_from('<I', raw, 32)[0]
            target = pointer(raw, 36 + (count + 1) * 12)
            assert target in nodes
            if target in portals:
                expected.add((tid, 'leads', target))
            continue
        if kind == 'LibraryTowerPortal':
            assert pointer(raw, 64) == 0, (tier, tid)
            continue
        if kind == 'OpenHiddenDoor':
            count = struct.unpack_from('<I', raw, 32)[0]
            fields = [(36 + 12 * j, 'paired', kind) for j in range(count)]
        elif kind == 'LadderTransition':
            fields = [(32, 'hatch', 'DoorAction'), (56, 'leads', kind)]
        elif kind == 'GrillTransition':
            fields = [(48, 'leads', kind)]
        else:
            assert kind == 'RopeTransition'
            fields = [(52, 'leads', kind)]
            if pointer(raw, 52) and not raw[64] and raw[100] and pointer(raw, 76):
                ropes.add(tid)
        for offset, relation, target_kind in fields:
            if ref := pointer(raw, offset):
                actual_kind, other = parts[ref]
                assert actual_kind == target_kind
                expected.add((tid, relation, other))
    assert found == markers.keys(), (tier, found ^ markers.keys())
    assert ropes == set(mounted), (tier, ropes, mounted)
    assert expected == links, (tier, expected - links, links - expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--exports', type=Path)
    folder = parser.parse_args().exports
    places = read('places')
    scenes = read('interactions')
    assert len(scenes) == 4
    for i, scene in enumerate(scenes):
        rows = places['poi'][i] + scene['points']
        markers = {r[9]: r for r in rows if r[7] in MARKERS}
        for kind, (group, counts) in MARKERS.items():
            selected = [r for r in rows if r[7] == kind]
            assert len(selected) == counts[i] and all(r[0] == group for r in selected), (i + 1, kind)
        arrivals = scene['arrivals']
        assert set(arrivals) == {
            str(key)
            for key, row in markers.items()
            if row[6] and row[7] in ('RopeTransition', 'LadderTransition', 'GrillTransition')
        }
        hatches = {r[9] for r in rows if r[7] == 'DoorAction'}
        links = [tuple(e) for e in scene['links'] if e[1] in ('leads', 'paired', 'hatch')]
        assert len(links) == len(set(links)) == [10, 14, 21, 18][i]
        ladder_hatches = {a for a, rel, _ in links if rel == 'hatch'}
        mounted = places['mountedRopes'][i]
        assert len(mounted) == [0, 1, 2, 3][i]
        destinations = {a: b for a, rel, b in links if rel == 'leads'}
        for anchor in mounted:
            assert markers[anchor][7] == 'RopeTransition' and destinations[anchor] not in mounted
        for source, relation, target in links:
            kind = markers[source][7]
            if relation == 'hatch':
                assert kind == 'LadderTransition' and target in hatches
            else:
                assert kind == markers[target][7] and source != target
                assert (target, relation, source) in links
                assert (kind == 'OpenHiddenDoor') == (relation == 'paired')
                if kind == 'LadderTransition':
                    assert (source in ladder_hatches) != (target in ladder_hatches)
        if i == 3:
            assert 548062 in places['mountedRopes'][i] and (548062, 'leads', 302807) in links
            for a, b in [(395917, 543946), (410875, 543947)]:
                assert (a, 'leads', b) in links
            steps = {r[5]: r[:2] for r in places['routes'][i] if r[3] == 'Beacon'}
            assert steps == {
                k: r[1:3]
                for k, r in markers.items()
                if r[7] in ('HolyBeacon', 'CortStatueLibraryAction')
            }
            assert [r[:3] for r in read('lights')[i] if r[3] == 493851] == [markers[493851][1:4]]
        faces = geometry(i + 1)
        if folder:
            compare(folder, i + 1, faces, markers, set(links), mounted, arrivals)
        print(
            f'Tier {i + 1}: {faces.total()} faces, {len(markers)} markers, {len(links)} references',
            flush=True,
        )
    print('Matched the 0.4.0.3 passage and navigation exports.' if folder else 'Published data only.')


if __name__ == '__main__':
    main()
