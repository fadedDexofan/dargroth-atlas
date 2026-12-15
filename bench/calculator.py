"""Compare 12 desktop calculator edits across built web directories."""

import argparse
import functools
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


SCRIPT = script('bench/guide-probes.ts', 'calculatorEdits')


def measure(browser, root):
    handler = functools.partial(Handler, directory=str(root.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        page = browser.new_page(viewport={'width': 1366, 'height': 768}, service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        page.click('#labButton')
        page.select_option('#armorPick', index=9)
        reference = page.evaluate(SCRIPT)['states']
        runs = [page.evaluate(SCRIPT) for _ in range(7)]
        assert all(run['states'] == reference for run in runs)
        print(
            root,
            'median ms',
            round(statistics.median(run['ms'] for run in runs), 2),
            'element insertions',
            statistics.median(run['added'] for run in runs),
            flush=True,
        )
        page.close()
        server.shutdown()
        return reference


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('builds', nargs='+', type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        expected = measure(browser, args.builds[0])
        for build in args.builds[1:]:
            assert measure(browser, build) == expected, 'Calculator values or differences changed'
        browser.close()
