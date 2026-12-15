"""Compare WebGL index traffic while sharing all other modules and scene data."""

import argparse
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from browser_scripts import script
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / 'web'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


JS = script('bench/wheel-probes.ts', 'streamRelief')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('reference', type=Path, help='Built relief-gpu.js from the reference revision')
    args = parser.parse_args()
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=ROOT)) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        page.route(
            '**/src/reference.js',
            lambda route: route.fulfill(content_type='text/javascript', path=args.reference),
        )
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=en')
        page.wait_for_selector('#steps button', state='attached')
        before = page.evaluate(JS, 'reference')
        after = page.evaluate(JS, 'relief-gpu')
        browser.close()
        server.shutdown()
    assert len(before) == len(after) == 20
    for a, b in zip(before, after, strict=True):
        for key in ('tier', 'mode', 'hash', 'hits'):
            assert a[key] == b[key], (a['tier'], a['mode'], key)
    print('240 matching frames and pick pairs')
    for name, rows in [('reference', before), ('current', after)]:
        for mode in ['pan', 'rotate', 'layers', 'idle', 'zoom', 'total']:
            part = [row for row in rows if mode == 'total' or row['mode'] == mode]
            print(
                name,
                mode,
                {k: sum(a[k] for a in part) for k in ['tris', 'uploads', 'bytes', 'direct', 'indexed']},
            )


if __name__ == '__main__':
    main()
