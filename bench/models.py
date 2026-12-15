"""Measure main-thread stalls while preparing all selectable 3D containers."""

import argparse
import functools
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import sync_playwright


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


PROBE = script('bench/scene-probes.ts', 'modelBatches')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--runs', type=int, default=3)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Site, directory=args.docs)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}/icon.svg')
        for tier in range(1, 5):
            previous = None
            for i in range(args.runs + int(args.verify)):
                fallback = i == args.runs
                result = page.evaluate(PROBE, [tier, fallback])
                if previous:
                    assert previous == result['digest']
                previous = result['digest']
                print(json.dumps(dict(result, fallback=fallback)), flush=True)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
