"""Time six search inputs including synchronous layout, with a warm catalog and a fresh page per build."""

import argparse
import functools
import json
import os
import statistics
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SCRIPT = script('bench/guide-probes.ts', 'librarySearch')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument(
        '--all-tiers',
        action='store_true',
        help='Desktop typing, backspacing and clearing the map search',
    )
    args = parser.parse_args()
    # The search lists a movable handle at its tap. The nine Astral
    # Collider markers are one complete group when present in the input.
    root = args.docs / 'data/v0.4'
    tiers = json.loads((root / 'interactions.json').read_text())
    assert [len(t['tapHandles']) for t in tiers] == [1, 3, 2, 3]
    points = json.loads((root / 'places.json').read_text())['poi'][0] + tiers[0]['points']
    collider = {189884, 196001, 202930, 211408, 328895, 211170, 310302, 323404, 333375}
    extra = [str(row[9]) for row in points if row[9] in collider]
    assert not extra or (len(extra) == len(collider) and set(map(int, extra)) == collider)
    # The previous release has no pouch records. With them, require the
    # complete set of container transforms before counting matching IDs.
    if any('pouches' in tier for tier in tiers):
        pouches = [sorted(row[0] for row in tier['pouches']) for tier in tiers]
        assert pouches == [list(range(256252, 256269)), [337501], [], []]
        for ids in pouches if args.all_tiers else pouches[:1]:
            extra.extend(map(str, ids))
    queries = ['', '2', '20', '205', '2058', '20587', '205877']
    expected = [5238, 3784, 454, 38, 14, 10, 1] if args.all_tiers else [981, 711, 279, 24, 13, 10, 1]
    for index, query in enumerate(queries):
        expected[index] += sum(query in marker for marker in extra)
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(
            viewport={'width': 1440, 'height': 900}
            if args.all_tiers
            else {'width': 390, 'height': 844},
            service_workers='block',
        )
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.click('#directory')
        if args.all_tiers:
            page.select_option('#which', '')
            queries.extend([*reversed(queries[:-1]), '205877', ''])
        times = []
        erase = []
        clear = []
        for _ in range(6):
            rows = page.evaluate(SCRIPT, queries)
            if args.all_tiers:
                counts = [count for _, count in rows]
                assert counts == [*expected, *reversed(expected[:-1]), 1, expected[0]], counts
                times.append(sum(ms for ms, _ in rows[1:7]))
                erase.append(sum(ms for ms, _ in rows[7:13]))
                clear.append(rows[-1][0])
                continue
            assert [count for _, count in rows] == expected, rows
            times.append(sum(ms for ms, _ in rows[1:]))
        print('Six input events in ms after warm-up', times[1:])
        print('Median ms', round(statistics.median(times[1:]), 2))
        if args.all_tiers:
            print('Six backspaces, median ms', round(statistics.median(erase[1:]), 2))
            print('Clear, median ms', round(statistics.median(clear[1:]), 2))
        browser.close()


if __name__ == '__main__':
    main()
