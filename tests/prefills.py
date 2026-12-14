"""Check that a partial list can never turn into apparently confirmed contents."""

import hashlib
import json
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_prefills import ASSEMBLY, DATA, HOTFIX_0402, authored, index_build, item_key, tier_items
from import_prefills import join_lists, references


def mixed_prefabs():
    # Exercise the real tier reader. The Unity substitutes supply a valid but
    # unrecognized prefab between two GameObjects with identifiable items.
    refs = [{'m_FileID': 2, 'm_PathID': path} for path in (88, 90, 89)]

    def script(name):
        return SimpleNamespace(m_ClassName=name)

    parts = [
        SimpleNamespace(
            parse_monobehaviour_head=lambda name=name: SimpleNamespace(
                m_Script=SimpleNamespace(deref_parse_as_object=lambda: script(name))
            ),
            read_typetree=lambda: {'Prefabs': refs},
        )
        for name in ('Container', 'BoxAction')
    ]
    box = object()
    transform = SimpleNamespace(
        type=SimpleNamespace(name='Transform'),
        parse_as_object=lambda: SimpleNamespace(m_GameObject=SimpleNamespace(deref=lambda: box)),
    )
    scene = SimpleNamespace(objects={42: transform})
    env = SimpleNamespace(load_file=lambda _: scene)

    def pointer(assetsfile, m_FileID, m_PathID):
        assert assetsfile is scene and m_FileID == 2
        return SimpleNamespace(deref=lambda: m_PathID)

    modules = {
        'UnityPy': SimpleNamespace(Environment=lambda: env),
        'UnityPy.classes.PPtr': SimpleNamespace(PPtr=pointer),
    }
    with (
        patch.dict(sys.modules, modules),
        patch('build_prefills.components', return_value=parts),
        patch('build_prefills.item_key', side_effect=lambda obj, known: known.get(obj)),
    ):
        rows = [[7] + [0] * 8 + [42]]
        result = tier_items(DATA, 1, rows, {88: 'bandage', 89: 'rope_usual'}, None)
    assert 42 in result, 'An unknown prefab discarded both identifiable neighbours'
    assert result[42] == [[2, 88, 'bandage'], [2, 90, None], [2, 89, 'rope_usual']]


def indexed_prefabs(folder):
    from import_prefills import read_supply

    source = folder / 'prefills.json'
    entries = {'42': [[2, 88, 'bandage'], [2, 90, None], [2, 89, 'rope_usual']]}
    tiers = [entries, {}, {}, {}]
    source.write_text(json.dumps({'assembly': HOTFIX_0402, 'tiers': tiers}))
    supplied, indexed = read_supply(source, HOTFIX_0402)
    assert indexed and supplied == tiers
    try:
        read_supply(source, ASSEMBLY)
    except ValueError:
        pass
    else:
        raise AssertionError('Accepted items from a different assembly')

    known = {'bandage', 'rope_usual'}
    boxes = {'42': [(2, 88), (2, 90), (2, 89)]}
    assert join_lists(boxes, supplied[0], known, indexed=True) == {
        '42': ['bandage', None, 'rope_usual']
    }
    # Reuse a name only for the same file and path. An empty box has no list.
    more = {**boxes, '43': [(2, 90)], '44': []}
    same = {**entries, '43': [[2, 90, 'rope_usual']]}
    assert join_lists(more, same, known, indexed=True)['42'] == ['bandage', 'rope_usual', 'rope_usual']

    first, missing, last = entries['42']
    for bad in [
        {},
        {'42': [last, missing, first]},
        {'42': [first, [3, 90, None], last]},
        {'42': [first, [2, 91, None], last]},
        {'42': [first, [2, 90, 'unknown_key'], last]},
        {'42': [first, None, last]},
        {'42': ['bandage', 'bandage', 'rope_usual']},
    ]:
        try:
            join_lists(boxes, bad, known, indexed=True)
        except ValueError:
            pass
        else:
            raise AssertionError(f'Accepted mismatched slots {bad}')


def item_fields():
    game_object = SimpleNamespace(type=SimpleNamespace(name='GameObject'))

    def part(namespace, name, text):
        script = SimpleNamespace(
            m_Namespace=namespace, m_ClassName=name, m_AssemblyName='Assembly-CSharp'
        )
        raw = bytes(32) + struct.pack('<I', len(text)) + text.encode()
        return SimpleNamespace(
            parse_monobehaviour_head=lambda: SimpleNamespace(
                m_Script=SimpleNamespace(deref_parse_as_object=lambda: script)
            ),
            read_typetree=lambda: {'ItemName': text},
            get_raw_data=lambda: raw,
        )

    unrelated = part('UI', 'InventoryLabel', 'bandage')
    matched = part('HandItems', 'Bandage', 'bandage')
    with patch('build_prefills.components', return_value=[unrelated, matched]):
        assert item_key(game_object, {'bandage'}) == 'bandage', 'Unrelated ItemName hid a HandItem'
    with patch('build_prefills.components', return_value=[unrelated]):
        assert item_key(game_object, {'bandage'}) is None
    with patch('build_prefills.components', return_value=[matched, matched]):
        assert item_key(game_object, {'bandage'}) is None

    from build_prefills import item_record

    with patch('build_prefills.components', return_value=[part('HandItems', 'Coin', 'unlisted')]):
        assert item_record(game_object) == ('Coin', 'unlisted')
        assert item_key(game_object, {'bandage'}) is None


def protect_catalog(folder):
    import import_prefills as importer

    public = folder / 'public'
    public.mkdir()
    prior = [{'42': ['bandage', 'rope_usual']}, {}, {}, {}]
    output = public / 'prefills.json'
    original = json.dumps(prior).encode()
    output.write_bytes(original)
    (public / 'places.json').write_text(json.dumps({'poi': [[]] * 4}))
    (public / 'interactions.json').write_text(json.dumps([{}] * 4))
    (public / 'item-names.json').write_text(
        json.dumps({'en': {'bandage': 'Bandage', 'rope_usual': 'Rope'}})
    )
    cases = [
        {'42': [[1, 3, 'bandage'], [1, 5, None]]},
        {'42': [[1, 3, 'bandage'], [1, 5, 'bandage']]},
        {'42': [[1, 3, 'bandage']]},
        {'43': [[1, 3, 'bandage']]},
        {'42': [[1, 3, 'bandage'], [1, 5, 'rope_usual']]},
    ]
    for case in cases:
        supplied = [case, {}, {}, {}]
        boxes = {tid: [tuple(row[:2]) for row in slots] for tid, slots in case.items()}
        with (
            patch.object(importer, 'DATA', public),
            patch.object(importer, 'index_build', return_value=HOTFIX_0402),
            patch.object(importer, 'read_supply', return_value=(supplied, True)),
            patch.object(importer, 'read_tier', side_effect=[boxes, {}, {}, {}]),
            patch.object(sys, 'argv', ['import_prefills.py', str(folder)]),
            patch('builtins.print'),
        ):
            if case == cases[-1]:
                importer.main()
                assert json.loads(output.read_text()) == prior
            else:
                try:
                    importer.main()
                except ValueError as error:
                    assert 'Tier 1 box 42 slot' in str(error)
                assert output.read_bytes() == original, (
                    'A partial or conflicting import replaced known slots'
                )

    importer.preserve_known([{'42': ['bandage', None]}, {}, {}, {}], prior)


def missing_slots(folder):
    from build_prefills import MISSING, external_file, missing_items
    from import_prefills import apply_missing, read_missing

    catalog = json.loads((DATA / 'prefills.json').read_text())
    # Reconstruct the original 0.4.0.2 input to the targeted export. This
    # digest pins every pre-existing name and gap before the report arrived.
    for tier, targets in zip(catalog, MISSING, strict=True):
        for tid, indices in targets.items():
            for i in indices:
                tier[str(tid)][i] = None
    canonical = json.dumps(catalog, sort_keys=True, separators=(',', ':')) + '\n'
    assert (
        hashlib.sha256(canonical.encode()).hexdigest()
        == 'e392c8a3ed6170a3d688e8105313163fa0b20d23b5c0f57bf31215226b5edfe9'
    )
    assert MISSING == [
        {
            int(tid): tuple(i for i, key in enumerate(keys) if key is None)
            for tid, keys in tier.items()
            if None in keys
        }
        for tier in catalog
    ]
    assert sum(len(indices) for tier in MISSING for indices in tier.values()) == 59
    # A repeated path ID is a different object when the file ID changes.
    files = ['sharedassets2.assets', 'sharedassets1.assets']
    for name in files:
        (folder / name).touch()
    scene = SimpleNamespace(externals=[SimpleNamespace(path='archive:/' + name) for name in files])
    assets = {name: SimpleNamespace(objects={7: name}) for name in files}
    env = SimpleNamespace(
        load_file=lambda path: scene if Path(path).name == 'level2' else assets[Path(path).name]
    )
    raw = struct.pack('<iq24xI', 0, 123, 3) + b''.join(struct.pack('<iq', f, 7) for f in (1, 2, 1))
    box = (SimpleNamespace(path_id=123), {'Container': SimpleNamespace(get_raw_data=lambda: raw)})
    targets = {12: (0, 1, 2)}
    with (
        patch.dict(sys.modules, {'UnityPy': SimpleNamespace(Environment=lambda: env)}),
        patch('build_prefills.box_components', return_value=box),
        patch(
            'build_prefills.item_record',
            side_effect=lambda name: (
                ('Bandage', 'bandage') if name == files[0] else ('Coin', 'unlisted')
            ),
        ) as lookup,
    ):
        rows = missing_items(folder, 1, targets)
        assert lookup.call_count == 2
    assert rows[1] == [12, 1, 2, 7, files[1], 'Coin', 'unlisted']
    source = folder / 'missing.json'
    source.write_text(json.dumps({'assembly': HOTFIX_0402, 'missing': [rows, [], [], []]}))
    assert read_missing(source, HOTFIX_0402)[0] == rows
    reject = TestCase().assertRaises
    with reject(ValueError):
        read_missing(source, ASSEMBLY)
    for bad in [0, -1, 3]:
        with reject(ValueError):
            external_file(scene, bad)
    boxes = {'12': [(1, 7), (2, 7), (1, 7)]}
    prior = {'12': [None, None, None]}
    known = {'bandage', 'rope_usual'}
    assert apply_missing(boxes, prior, targets, rows, known) == {'12': ['bandage', None, 'bandage']}
    assert prior == {'12': [None, None, None]}
    unknown = [[*row[:5], None, None] for row in rows]
    assert apply_missing(boxes, prior, targets, unknown, known) == prior
    with reject(ValueError):
        apply_missing(boxes, {'12': ['rope_usual', None, None]}, targets, rows, known)
    for bad in [rows[:-1], rows + [rows[0]]]:
        with reject(ValueError):
            apply_missing(boxes, prior, targets, bad, known)
    for field, value in enumerate([13, 1, 2, 8, 'other.assets', 'InventoryLabel', 'rope_usual']):
        bad = rows[0].copy()
        bad[field] = value
        with reject(ValueError):
            apply_missing(boxes, prior, targets, [bad, *rows[1:]], known)


if __name__ == '__main__':
    mixed_prefabs()
    item_fields()
    with TemporaryDirectory() as directory:
        folder = Path(directory)
        protect_catalog(folder)
        indexed_prefabs(folder)
        with patch('builtins.print') as notice:
            missing_slots(folder)
        assert any('Unlisted item' in str(entry) for entry in notice.call_args_list)
        for builds in [[ASSEMBLY] * 4, [HOTFIX_0402] * 4, [ASSEMBLY, HOTFIX_0402] * 2, ['unknown'] * 4]:
            for tier, build in enumerate(builds, 1):
                with ZipFile(folder / f'tier-{tier}-index.zip', 'w') as archive:
                    archive.writestr('report.json', json.dumps({'assembly': build}))
            if builds in ([ASSEMBLY] * 4, [HOTFIX_0402] * 4):
                assert index_build(folder) == builds[0]
            else:
                try:
                    index_build(folder)
                except ValueError:
                    pass
                else:
                    raise AssertionError('Accepted mixed or unaudited builds')
    known = {1: 'bandage', 2: 'rope_usual'}

    def read(*ids):
        return authored(
            {'Prefabs': [{'m_PathID': i} for i in ids]}, lambda ref: known.get(ref['m_PathID'])
        )

    assert read(1, 1, 2) == ['bandage', 'bandage', 'rope_usual']
    assert read() == []
    assert read(1, 0) is None
    assert read(1, 3) is None
    try:
        authored({}, lambda ref: 'bandage')
    except ValueError:
        pass
    else:
        raise AssertionError('Missing field treated as an empty list')

    def sample(*refs):
        return bytes(36) + struct.pack('<I', len(refs)) + b''.join(struct.pack('<iq', *r) for r in refs)

    refs = references(sample((2, 88), (4, 88), (2, 88)))
    assert refs == [(2, 88), (4, 88), (2, 88)]
    assert join_lists({'1': [refs[0]], '2': refs}, {'1': ['bandage']}, {'bandage'}) == {
        '1': ['bandage'],
        '2': ['bandage', None, 'bandage'],
    }
    for bad in [sample((0, 0)), sample((1, 2))[:-1], bytes(32)]:
        try:
            references(bad)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid pointer list accepted')
    for bad in [
        {'1': ['missing']},
        {'1': ['bandage'] * 2},
        {'2': ['bandage']},
        {'1': ['a'], '3': ['b']},
    ]:
        try:
            join_lists({'1': [(2, 88)], '3': [(2, 88)]}, bad, {'bandage', 'a', 'b'})
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid scene list accepted')

    catalog = json.loads((DATA / 'prefills.json').read_text())
    locales = json.loads((DATA / 'item-names.json').read_text())
    names = locales['en']
    places = json.loads((DATA / 'places.json').read_text())['poi']
    assert [len(tier) for tier in catalog] == [30, 28, 18, 0]
    for scene, tier in zip(places, catalog, strict=True):
        assert tier.keys() <= {str(row[9]) for row in scene if row[0] == 7}
        assert all(keys and all(k is None or k in names for k in keys) for keys in tier.values())
    slots = [k for tier in catalog for keys in tier.values() for k in keys]
    assert len(slots) == 147 and None not in slots
    assert all(locales[locale].get(key) for locale in ('en', 'ru') for key in slots)
    assert slots.count('item_coin') == 44
    assert catalog[0]['205877'] == ['grindstone_usual'] + ['bolt_usual'] * 5
    assert catalog[0]['185207'] == ['lamp_white'] + ['bottle_usual'] * 3 + ['item_coin'] * 3
    assert catalog[0]['300523'] == ['amulet_darkness_resistance']
    assert catalog[1]['241723'] == catalog[2]['253121'] == ['ghost_lantern']
    assert catalog[1]['324458'] == [
        f'legendary_{kind}{suffix}'
        for kind in ('axe', 'dagger', 'hammer', 'sword')
        for suffix in ('', '_2')
    ] + ['legendary_crossbow']
    assert catalog[1]['245198'] == ['item_coin'] * 5 + ['flask_skin']
    assert catalog[1]['397217'] == ['item_coin', 'item_coin', 'flask_skin']
    assert catalog[2]['328587'] == ['ring_teralixor']
    print(
        f'{sum(map(len, catalog))} complete scene lists, {len(slots)} named slots and index checks passed'
    )
