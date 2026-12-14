"""Validate a private index export and rebuild the public per-tier container lists."""

import argparse
import json
import struct
from pathlib import Path
from zipfile import ZipFile

from build_prefills import DATA, index_build


def references(raw):
    # Spark 0.4 Mono, Unity v22. Prefabs is the first array after the component
    # header and flags. Each Unity reference is scoped to this serialized scene.
    if len(raw) < 40:
        raise ValueError('Missing Container.Prefabs')
    count = struct.unpack_from('<I', raw, 36)[0]
    end = 40 + count * 12
    if end > len(raw):
        raise ValueError('Truncated Container.Prefabs')
    refs = list(struct.iter_unpack('<iq', raw[40:end]))
    if any(file < 0 or path == 0 for file, path in refs):
        raise ValueError('Invalid prefab reference')
    return refs


def read_supply(source, assembly):
    data = json.loads(source.read_text())
    # The original audited export contains only complete lists of names.
    indexed = isinstance(data, dict)
    if indexed and data.get('assembly') != assembly:
        raise ValueError('The item export and scene indices must use the same assembly')
    tiers = data.get('tiers') if indexed else data
    if not isinstance(tiers, list) or len(tiers) != 4:
        raise ValueError('Expected four tiers in the item export')
    return tiers, indexed


def join_lists(boxes, supplied, known, *, indexed=False):
    # A file index can refer to an entirely different asset in another tier.
    if not isinstance(supplied, dict):
        raise ValueError('Expected a mapping from transform IDs to item lists')
    if indexed and supplied.keys() != {tid for tid, refs in boxes.items() if refs}:
        raise ValueError('Export does not cover the nonempty scene lists')
    labels = {}
    for tid, keys in supplied.items():
        if not isinstance(keys, list) or not keys or len(keys) != len(boxes.get(tid, ())):
            raise ValueError(f'Unexpected list or count at {tid}')
        for ref, key in zip(boxes[tid], keys, strict=True):
            if indexed:
                if (
                    not isinstance(key, list)
                    or len(key) != 3
                    or any(type(value) is not int for value in key[:2])
                    or tuple(key[:2]) != ref
                ):
                    raise ValueError(f'Prefab reference mismatch at {tid}')
                key = key[2]
                if key is None:
                    continue
            if not isinstance(key, str) or key not in known or labels.setdefault(ref, key) != key:
                raise ValueError(f'Unknown or conflicting item at {tid}')
    return {tid: [labels.get(ref) for ref in refs] for tid, refs in boxes.items() if refs}


def read_tier(folder, tier, scene, actors, assembly):
    boxes = {r[9] for r in scene if r[0] == 7}
    pending = {r[9]: r[7] for r in actors['points'] if r[0] == 22}
    actor_count = len(pending)
    components = {}
    with ZipFile(folder / f'tier-{tier}-index.zip') as z:
        report = json.loads(z.read('report.json'))
        if (
            report['assembly'] != assembly
            or report['level'] != tier + 1
            or report['version'] != 2
            or z.testzip()
        ):
            raise ValueError(f'Unexpected build or damaged archive for tier {tier}')
        with z.open(f'scene-{tier + 1}.jsonl') as f:
            next(f)
            for tid, _, go, _, _, _, parts in map(json.loads, f):
                if tid not in boxes and tid not in pending:
                    continue
                ids = {kind: key for key, kind in parts}
                if (
                    tid in pending
                    and not {'SaveableObject', 'CharacterBase', pending.pop(tid)} <= ids.keys()
                ):
                    raise ValueError(f'Actor component mismatch at {tid}')
                if tid in boxes:
                    if (
                        not {'Container', 'BoxAction', 'ObjectInteraction', 'SaveableObject'}
                        <= ids.keys()
                    ):
                        raise ValueError(f'Box component mismatch at {tid}')
                    components[ids['Container']] = (tid, go)
        lists = {}
        with z.open('links.bin') as stream:
            while header := stream.read(12):
                key, size = struct.unpack('<qI', header)
                raw = stream.read(size)
                if len(raw) != size:
                    raise ValueError('Truncated component')
                if key in components:
                    tid, go = components[key]
                    if struct.unpack_from('<iq', raw) != (0, go) or str(tid) in lists:
                        raise ValueError(f'Invalid component owner at {tid}')
                    lists[str(tid)] = references(raw)
    if pending or len(lists) != len(boxes):
        raise ValueError('Incomplete scene index')
    print(f'Tier {tier} — {actor_count} actors, {len(lists)} boxes')
    return lists


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--out', type=Path, default=DATA / 'prefills.json')
    args = parser.parse_args()
    source = args.folder / 'prefills.json'
    if args.out.resolve() == source.resolve():
        parser.error('Keep raw export separate from the output')
    assembly = index_build(args.folder)
    supplied, indexed = read_supply(source, assembly)
    if not indexed:
        print('Names-only export. Its assembly and exact prefab references cannot be verified.')
    places = json.loads((DATA / 'places.json').read_text())['poi']
    actors = json.loads((DATA / 'interactions.json').read_text())
    known = json.loads((DATA / 'item-names.json').read_text())['en']
    catalog = []
    for i, (scene, points, items) in enumerate(zip(places, actors, supplied, strict=True), 1):
        result = join_lists(
            read_tier(args.folder, i, scene, points, assembly), items, known, indexed=indexed
        )
        keys = [key for values in result.values() for key in values]
        print(
            f'{len(items)} supplied lists, {len(result)} nonempty lists, {len(keys) - keys.count(None)}/{len(keys)} named'
        )
        catalog.append(result)
    if not any(key for tier in catalog for keys in tier.values() for key in keys):
        parser.error('No typed items supplied')
    tmp = args.out.with_suffix('.json.partial')
    tmp.write_text(json.dumps(catalog, separators=(',', ':'), sort_keys=True) + '\n')
    tmp.replace(args.out)


if __name__ == '__main__':
    main()
