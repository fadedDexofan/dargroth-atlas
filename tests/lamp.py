"""Read back real WebGL frames after abrupt turns. Pass --root for an A/B checkout."""

from __future__ import annotations

import argparse
import base64
import functools
import os
import statistics
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from probes import script

PROBE = script('tests/map-probes.ts', 'lampTest')


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.name != 'dungeon.js':
            return super().do_GET()
        # Expose closures only in this loopback test server.
        source = path.read_text()
        marker = '  return {\n    get modelCount()'
        assert source.count(marker) == 1
        commit = '    lastCut = cut;'
        assert source.count(commit) == 1
        source = source.replace(commit, script('tests/map-probes.ts', 'recordCut') + '();' + commit)
        # Force two independent renders even for identical poses. The 3D
        # camera uses the aerial light above four metres in flight.
        expose = script('tests/map-probes.ts', 'exposeLamp') + '();\n'
        data = source.replace(marker, expose + marker).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--software', action='store_true')
    args = parser.parse_args()
    handler = functools.partial(Handler, directory=str(args.root / 'web'))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] if args.software else [],
        )
        page = browser.new_page(viewport={'width': 640, 'height': 460}, service_workers='block')
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(120000)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_selector('#steps button', state='attached')
        page.click('#reliefBtn')
        page.wait_for_selector('#explorer[data-state=ready]')
        report = page.evaluate(PROBE)
        page.wait_for_function(script('tests/map-probes.ts', 'lidReady'))
        assert not page.evaluate(script('tests/map-probes.ts', 'staleCap')), (
            'A superseded cap was committed'
        )
        page.click('#exOptions')
        page.select_option('#exSlice', 'off')
        page.wait_for_function(script('tests/map-probes.ts', 'uncutScene'))
        page.click('#exHide')
        page.click('#exOrbit')
        page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
        assert page.evaluate(script('tests/map-probes.ts', 'uncutScene'))
        page.click('#exFly')
        page.click('#exOptions')
        page.select_option('#exSlice', 'manual')
        page.wait_for_function(script('tests/map-probes.ts', 'lidReady'))
        page.click('#exHide')
        # The room must remain distinguishable from the fog at maximum zoom.
        # Read the WebGL buffer directly to exclude text and marker overlays.
        for distance in (4, 15, 30):
            sample = page.evaluate(script('tests/map-probes.ts', 'orbitExposure'), distance)
            png = sample.pop('image')
            if out := os.getenv('ORBIT_CAPTURES'):
                Path(out).mkdir(parents=True, exist_ok=True)
                (Path(out) / f'orbit-{distance}.png').write_bytes(base64.b64decode(png.split(',')[1]))
            print('Orbit metres', distance, sample, flush=True)
            assert sample['peak'] < 245 and sample['high'] >= 50, (distance, sample)
            assert sample['high'] - sample['low'] >= 24, (distance, sample)
        fly = page.evaluate(script('tests/map-probes.ts', 'flyExposure'))
        print('Fly exposure at 3.999 and 4.001 metres', fly, flush=True)
        assert fly['below'] - fly['offBelow'] > 1, fly
        assert abs(fly['below'] - fly['above']) < 1, fly
        assert abs(fly['offBelow'] - fly['offAbove']) < 1, fly
        assert abs(fly['repeat'] - fly['below']) < 0.1, fly
        browser.close()
        server.shutdown()
        assert not errors, errors
        print('Median ms for ten visibility queries', statistics.median(report['rays']))
        for sample in report['results']:
            print(sample)
            assert sample['submitted'] > 0
            assert sample['turn'] > 1 and sample['effect'] > 1
            assert sample['drift'] < 0.1


if __name__ == '__main__':
    main()
