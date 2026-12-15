"""Pool two complete five-pair overview runs without averaging percentiles."""

import argparse
import json
import statistics
from pathlib import Path


def report(first, repeat):
    reference = None
    for name in ('baseline', 'candidate'):
        runs = []
        for root in (first, repeat):
            for pair in range(5):
                path = root / f'{pair}-{name}/overview-4.json'
                run = json.loads(path.read_text())
                samples = run['samples']
                trace = {k: [row[3:] for row in v] for k, v in samples.items()}
                assert all(len(trace[k]) == 32 for k in ('pan', 'turn', 'zoom')), path
                if reference is None:
                    reference = run['renderer'], trace
                    print(run['renderer'])
                assert reference == (run['renderer'], trace), f'Renderer or pose changed at {path}'
                runs.append(run)
        print(name)
        openings = [run['first'] for run in runs]
        print(
            f'Opening median {statistics.median(openings):.2f}, range {min(openings):.2f}–{max(openings):.2f}'
        )
        for gesture in ('pan', 'turn', 'zoom'):
            for col, metric in [(0, 'paint'), (2, 'interval')]:
                groups = [sorted(r[col] for r in run['samples'][gesture]) for run in runs]
                times = sorted(t for group in groups for t in group)
                tails = [group[30] for group in groups]
                print(
                    f'{gesture} {metric} p50 {times[159]:.2f} p95 {times[303]:.2f}, '
                    f'p95 range {min(tails):.2f}–{max(tails):.2f}'
                )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('first', type=Path)
    parser.add_argument('repeat', type=Path)
    args = parser.parse_args()
    if args.first.samefile(args.repeat):
        parser.error('Provide two different runs')
    report(args.first, args.repeat)
