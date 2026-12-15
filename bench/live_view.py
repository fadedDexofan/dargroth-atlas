"""Count geometry submissions for 12 hero updates with the 3D camera at rest."""

import argparse
import functools
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import sync_playwright
from search import Handler

SCRIPT = script('bench/scene-probes.ts', 'heroUpdates')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.docs.resolve()))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(
            viewport={'width': 390, 'height': 844}, has_touch=True, service_workers='block'
        )
        page.set_default_timeout(90000)
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        page.click('#directory')
        page.fill('#term', '205877')
        page.locator('#libRows button').first.click()
        page.click('#reliefBtn')
        page.wait_for_selector('#explorer[data-state=ready]')
        page.wait_for_timeout(1500)
        result = page.evaluate(SCRIPT)
        print(result, flush=True)
        assert result['overlays'] == 12 and result['lampDraws'] > 0
        if args.check:
            assert result['draws'] == 0
        browser.close()


if __name__ == '__main__':
    main()
