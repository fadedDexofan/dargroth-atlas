"""Compare the same camera pose during interaction and at rest on a desktop display."""

import argparse
import functools
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from lamp import Handler
from playwright.sync_api import sync_playwright
from probes import script

LAMP = script('tests/map-probes.ts', 'lampMotion')
RELIEF = script('tests/map-probes.ts', 'reliefMotion')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--software', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.root / 'web'))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            # Match the software 2D benchmark. SwiftShader's accelerated 2D canvas
            # can round channels differently on two reads of the same frame.
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-dev-shm-usage',
                '--disable-accelerated-2d-canvas',
            ]
            if args.software
            else [],
        )
        p = b.new_page(viewport={'width': 1440, 'height': 960}, service_workers='block')
        p.set_default_timeout(150000)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        p.wait_for_selector('#steps button', state='attached')
        layout = p.evaluate(script('tests/map-probes.ts', 'headerBounds'))
        print('Header and gaps', layout, flush=True)
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        p.wait_for_function(script('tests/map-probes.ts', 'sectionVisible'))
        # The default Fly pose once put the diary page behind the camp wall.
        assert p.evaluate(script('tests/map-probes.ts', 'campVisible')), 'Camp hidden by a wall'
        light = p.evaluate(LAMP)
        print('Lamp', light, flush=True)
        p.click('#exExit')
        p.wait_for_function(script('tests/map-probes.ts', 'reliefReady'))
        scheme = p.evaluate(RELIEF)
        print('Relief', scheme, flush=True)
        b.close()
        server.shutdown()
        assert not errors, errors
        assert light['equal'] and light['still'][2] > 10, light
        assert scheme['equal'], scheme
        assert layout[0] <= 56 and min(layout[1:]) >= 8, layout


if __name__ == '__main__':
    main()
