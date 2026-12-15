"""Compare geometry and fallback raster timings against the latest release."""

import argparse
import json
import re
import statistics
import subprocess
from pathlib import Path


def sample(root):
    scene = subprocess.check_output(['node', 'bench/scene.mjs', root / 'web'], text=True)
    raster = subprocess.check_output(['node', 'bench/raster.mjs', root], text=True)
    hashes = re.findall(r'\b[0-9a-f]{64}\b', scene + raster)
    assert len(hashes) == 5, scene + raster
    metrics = {}
    for kind in ['buildMs', 'selectMs', 'rayMs']:
        rows = re.findall(kind + r': (\[[^\]]+\])', scene)
        assert len(rows) == 4, scene
        for tier, row in enumerate(rows, 1):
            metrics[f'{kind}-{tier}'] = json.loads(row)
    metrics['rasterMs'] = [int(x) / 1000 for x in raster.splitlines()[-1].split()[-4:]]
    return hashes, metrics


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('roots', type=Path, nargs=2)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    assert args.roots[0].resolve() != args.roots[1].resolve()
    runs = {root: [] for root in args.roots}
    expected = None
    with args.output.open('w') as out:
        for index in range(5):
            for root in args.roots[:: -1 if index % 2 else 1]:
                hashes, timings = sample(root)
                print(
                    json.dumps(dict(root=str(root), run=index, hashes=hashes, timings=timings)),
                    file=out,
                    flush=True,
                )
                if expected is None:
                    expected = hashes
                assert hashes == expected, (root, hashes, expected)
                runs[root].append(timings)
        for root, rows in runs.items():
            report = {
                key: [
                    round(statistics.median(column), 3)
                    for column in zip(*(r[key] for r in rows), strict=True)
                ]
                for key in rows[0]
            }
            print(root, json.dumps(report, sort_keys=True))
    print('Identical scene and four raster digests', expected)


if __name__ == '__main__':
    main()
