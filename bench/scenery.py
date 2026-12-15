"""Count main-thread scene work and sample the same 3D camera on every tier."""

import argparse
import functools
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from models import Site
from playwright.sync_api import sync_playwright

PROBE = script('bench/scene-probes.ts', 'sceneDraws')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--compare', type=Path, help='JSON lines from the same browser and world files')
    args = parser.parse_args()
    expected = None
    if args.compare:
        expected = [json.loads(line) for line in args.compare.read_text().splitlines()]
        assert [item['tier'] for item in expected] == [1, 2, 3, 4]
    handler = functools.partial(Site, directory=args.docs)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        for tier in range(1, 5):
            page = browser.new_page(service_workers='block')
            page.goto(f'http://127.0.0.1:{server.server_port}/icon.svg')
            result = page.evaluate(PROBE, tier)
            print(json.dumps(result), flush=True)
            if expected:
                for index, view in enumerate(result['views']):
                    for field in ('pixels', 'hits'):
                        assert view[field] == expected[tier - 1]['views'][index][field], (
                            tier,
                            index,
                            field,
                        )
            page.close()
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
