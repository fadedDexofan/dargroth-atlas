"""Alternate five warmed pairs of the same full-tier IV camera trace."""

import argparse
import json
import statistics
import subprocess
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', type=Path, help='Baseline web directory')
    parser.add_argument('candidate', type=Path, help='Candidate web directory')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--backend', choices=['wasm', 'webgl2'], default='webgl2')
    parser.add_argument('--headed', action='store_true')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)
    runs = {'baseline': [], 'candidate': []}
    reference = None
    for pair in range(5):
        for name in list(runs)[:: -1 if pair % 2 else 1]:
            dest = args.output / f'{pair}-{name}'
            print(dest, flush=True)
            subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).with_name('relief.py')),
                    '--overview',
                    *(['--headed'] if args.headed else []),
                    '--frames',
                    '32',
                    '--tiers',
                    '4',
                    '--backend',
                    args.backend,
                    '--docs',
                    str(getattr(args, name)),
                    '--output',
                    str(dest),
                ],
                check=True,
            )
            data = json.loads((dest / 'overview-4.json').read_text())
            poses = {k: [sample[3:] for sample in trace] for k, trace in data['samples'].items()}
            if reference is None:
                renderer = data['renderer']
                reference = poses
            assert data['renderer'] == renderer, f'Renderer changed at {dest}'
            assert poses == reference, f'Camera trace diverged at {dest}'
            runs[name].append(data)
    for name, passes in runs.items():
        print(name, 'median first paint', round(statistics.median(run['first'] for run in passes), 2))
        for gesture in ['turn', 'pan', 'zoom']:
            for column, metric in [(0, 'paint'), (2, 'interval')]:
                times = sorted(row[column] for run in passes for row in run['samples'][gesture])
                assert len(times) == 160
                print(name, gesture, metric, 'p50', round(times[79], 2), 'p95', round(times[151], 2))


if __name__ == '__main__':
    main()
