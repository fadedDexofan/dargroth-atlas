"""Check that a partial list can never turn into apparently confirmed contents."""

import json
import struct
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_prefills import ASSEMBLY, DATA, HOTFIX_0402, authored, index_build
from import_prefills import join_lists, references

if __name__ == '__main__':
    with TemporaryDirectory() as directory:
        folder = Path(directory)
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
    names = json.loads((DATA / 'item-names.json').read_text())['en']
    places = json.loads((DATA / 'places.json').read_text())['poi']
    assert [len(tier) for tier in catalog] == [30, 28, 18, 0]
    for scene, tier in zip(places, catalog, strict=True):
        assert tier.keys() <= {str(row[9]) for row in scene if row[0] == 7}
        assert all(keys and all(k is None or k in names for k in keys) for keys in tier.values())
    slots = [k for tier in catalog for keys in tier.values() for k in keys]
    assert len(slots) == 147 and slots.count(None) <= 59
    assert catalog[0]['205877'] == ['grindstone_usual'] + ['bolt_usual'] * 5
    assert catalog[0]['185207'].count('bottle_usual') == 2
    assert catalog[1]['245198'][-1] == 'flask_skin'
    assert catalog[2]['328587'] == ['ring_teralixor']
    print('Scene list and index checks passed')
