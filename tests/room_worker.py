"""Check worker startup and cancellation when closing or jumping to another room."""

import os
import threading
from pathlib import Path

import smoke
from playwright.sync_api import sync_playwright
from probes import script

PROBE = script('tests/scene-probes.ts', 'roomWorker')


# All three network slots are occupied. The destination must start streaming
# without waiting for a response from a room left behind.
TILE_PROBE = script('tests/scene-probes.ts', 'tileProbe')


def main():
    if os.environ.get('ATLAS_WEB'):
        smoke.ROOT = Path(os.environ['ATLAS_WEB'])
    with smoke.ProjectServer(('127.0.0.1', 0), smoke.ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(service_workers='block')
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}icon.svg')

        # Hold module evaluation only inside the worker, never on the page.
        def delay(route):
            r = route.fetch()
            route.fulfill(
                response=r,
                body='await ' + script('tests/scene-probes.ts', 'delayWorker') + '();\n' + r.text(),
            )

        page.route('**/src/core.js', delay)
        page.evaluate(PROBE)
        page.unroute('**/src/core.js', delay)
        page.route(
            '**/test-room.html',
            lambda route: route.fulfill(
                content_type='text/html', body='<canvas width="96" height="64"></canvas>'
            ),
        )
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}test-room.html')
        page.evaluate(TILE_PROBE)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
