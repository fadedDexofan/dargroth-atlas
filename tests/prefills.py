"""Check that a partial list can never turn into apparently confirmed contents."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_prefills import authored

if __name__ == '__main__':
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
    print('Scene list checks passed')
