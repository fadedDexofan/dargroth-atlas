"""Measure returning from the plan to the same chest in relief on a phone viewport."""

import argparse
import functools
import os
import statistics
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import sync_playwright
from search import Handler

# The click handler resolves after scene setup. Two ticks also include canvas drawing
# and a chance to present the result. The first opening is reported separately.
SCRIPT = script('bench/guide-probes.ts', 'reopenRelief')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.click('#directory')
        page.fill('#term', '205877')
        page.locator('#libRows article button').click()
        first, *repeat = page.evaluate(SCRIPT)
        print('First setup and two ticks (ms)', *map(round, first))
        print(
            'Repeat medians (ms)',
            *(round(statistics.median(col), 1) for col in zip(*repeat, strict=True)),
        )
        browser.close()


if __name__ == '__main__':
    main()
