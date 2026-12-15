"""Check worker startup and cancellation when closing or jumping to another room."""

import gzip
import json
import os
import struct
import threading
from pathlib import Path

import smoke
from playwright.sync_api import sync_playwright
from probes import script

PROBE = script('tests/scene-probes.ts', 'roomWorker')


# All three network slots are occupied. The destination must start streaming
# without waiting for a response from a room left behind.
TILE_PROBE = script('tests/scene-probes.ts', 'tileProbe')


def check_chair(page):
    """Use the actual tier III panels. Change shader creation order without changing the camera."""
    world = smoke.ROOT / 'data/v0.4/world'
    data = json.loads((world / 'index.json').read_bytes())
    key = next(key for key, x, z, *_ in data['tiers'][2] if (x, z) == (80, 112))
    room = gzip.decompress((world / (key + '.bin')).read_bytes())
    parts = {}
    offset = 8
    while offset < len(room):
        surface, n, count, lod = struct.unpack_from('<H2xIII', room, offset)
        end = offset + 44 + 10 * n + 2 * (count + lod)
        if surface in (177, 182, 187):
            parts[surface] = room[offset:end]
        offset = end

    def sample(*order):
        payload = gzip.compress(room[:8] + b''.join(parts[s] for s in order))
        tile = [key, 80, 112, len(payload), 16, 3]
        manifest = dict(version=1, tiers=[[], [], [tile]], surfaces=data['surfaces'])
        page.route('**/world/index.json', lambda r: r.fulfill(json=manifest), times=1)
        page.route(f'**/world/{key}.bin', lambda r: r.fulfill(body=payload), times=1)
        return page.evaluate(script('tests/room-order-probes.ts', 'chairPanel'))

    # Wood covers the seat. Neither metal sheen nor a blank frame is valid.
    wood = sample(182, 187)
    assert wood != sample(177)
    front = sample(177, 182, 187)
    back = sample(187, 182, 177)
    assert front == back, 'Chair finish changed with shader creation order'
    assert front == wood, 'Metal overlay replaced wood'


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
        check_chair(page)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
