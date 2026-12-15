"""Measure armor searches or the return to a long item list in the desktop Guide."""

import argparse
import functools
import os
import statistics
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import Page, sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


SCRIPT = script('bench/guide-probes.ts', 'filterItems')


def measure_return(page: Page):
    action = script('bench/guide-probes.ts', 'itemRoundTrip')
    page.wait_for_selector('header:not([inert])')
    page.wait_for_load_state('networkidle')
    results = [page.evaluate(action) for _ in range(16)][2:]
    first = results[0]
    assert all(r['cards'] == first['cards'] and r['places'] == first['places'] for r in results)
    print(first['cards'], 'items,', first['places'], 'locations')
    for key in ('layout', 'next'):
        times = [r[key] for r in results]
        print(key, 'ms', [round(t, 2) for t in times], 'median', round(statistics.median(times), 2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        '--return-from-map',
        action='store_true',
        help='Open chest #181731 and measure the trip back to the coin locations',
    )
    mode.add_argument('--items', type=Path, help='Override the built items.js for a comparison')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 1440, 'height': 900}, service_workers='block')
        if args.items:
            page.route('**/src/items.js', lambda route: route.fulfill(path=args.items))
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        if args.return_from_map:
            print('Chromium', browser.version)
            measure_return(page)
            browser.close()
            return
        page.click('#labButton')
        page.locator('#labTabs button').nth(2).click()
        results = [page.evaluate(SCRIPT) for _ in range(8)][1:]
        print('Chromium', browser.version, 'new cards per sequence', [n for _, n in results])
        totals = [sum(samples) for samples, _ in results]
        print(
            '12 inputs, ms',
            [round(t, 2) for t in totals],
            'median',
            round(statistics.median(totals), 2),
        )
        print(
            'Input p95, ms',
            round(statistics.quantiles([t for times, _ in results for t in times], n=20)[18], 2),
        )
        browser.close()


if __name__ == '__main__':
    main()
