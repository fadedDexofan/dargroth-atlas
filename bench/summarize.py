"""Summarize complete pairs of recorded browser journeys."""

import json
import statistics
import sys
from collections import defaultdict
from pathlib import Path


def summarize(paths):
    groups = defaultdict(dict)
    for path in paths:
        for line in path.read_text().splitlines():
            row = json.loads(line)
            group = groups[row['tier'], row['site']]
            assert row['pair'] not in group
            group[row['pair']] = row
    assert groups
    for (tier, site), runs in sorted(groups.items()):
        assert set(runs) == set(range(5)), (tier, site)
        loads = [
            round(statistics.median(group), 2)
            for group in zip(*(r['loads'] for r in runs.values()), strict=True)
        ]
        print('tier', tier, site, 'first load / reload ms', loads)
        for view in ['map', 'terrain', 'exLabels']:
            rows = [r[view] for r in runs.values()]
            assert len({r['renderer'] for r in rows}) == 1
            result = {
                key: [
                    round(statistics.median(group), 2)
                    for group in zip(*(r[key] for r in rows), strict=True)
                ]
                for key in ('interval', 'input')
            }
            result['entry'] = round(statistics.median(r['entry'] for r in rows), 2)
            result['heapMiB'] = round(max(r['peak'] for r in rows) / 2**20, 2)
            result['over'] = [sum(group) for group in zip(*(r['over'] for r in rows), strict=True)]
            result['samples'] = sum(len(r['samples']) for r in rows)
            print(view, rows[0]['renderer'], json.dumps(result))


if __name__ == '__main__':
    summarize([Path(name) for name in sys.argv[1:]])
