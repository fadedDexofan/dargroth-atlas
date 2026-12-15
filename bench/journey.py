"""Compare wheel-to-draw timing on two sites in alternating order under Chromium."""

import argparse
import json
import math
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import instrumented_site, script
from playwright.sync_api import sync_playwright

MEASURE = script('bench/wheel-probes.ts', 'measureWheel')


def measure(browser, url, tier, frames):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    try:
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(120000)
        loads = []
        for _ in range(2):
            page.goto(url)
            page.wait_for_selector('#steps button', state='attached')
            loads.append(page.evaluate(script('bench/wheel-probes.ts', 'clock')))
        page.select_option('#tier', index=tier - 1)
        page.evaluate(script('bench/wheel-probes.ts', 'enableLayers'))
        result = {'loads': loads}
        for canvas, button in [('map', None), ('terrain', '#openRelief'), ('exLabels', '#explore3')]:
            start = page.evaluate(script('bench/wheel-probes.ts', 'clock'))
            if button:
                page.click(button)
            if canvas == 'exLabels':
                page.wait_for_selector('#explorer[data-state=ready]')
            page.wait_for_selector('#' + canvas)
            elapsed = page.evaluate(script('bench/wheel-probes.ts', 'clock')) - start
            page.wait_for_timeout(500)
            stats = page.evaluate(MEASURE, [canvas, frames])
            result[canvas] = dict(stats, entry=elapsed)
        assert not errors, errors
        return result
    finally:
        context.close()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('sites', nargs='+', type=Path)
    cli.add_argument('--pairs', type=int, default=5)
    cli.add_argument('--frames', type=int, default=24)
    cli.add_argument('--tiers', default='1234')
    args = cli.parse_args()
    handlers = {site: instrumented_site(site, 'journey') for site in args.sites}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--enable-precise-memory-info',
                '--disable-accelerated-2d-canvas',
            ],
        )
        for pair in range(args.pairs):
            for site in args.sites[:: -1 if pair % 2 else 1]:
                handler = handlers[site]
                with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                    threading.Thread(target=server.serve_forever, daemon=True).start()
                    url = f'http://127.0.0.1:{server.server_port}/?lang=en'
                    for tier in args.tiers:
                        result = measure(browser, url, int(tier), args.frames)
                        for name in ('map', 'terrain', 'exLabels'):
                            stats = result[name]
                            intervals, delays = map(sorted, zip(*stats['samples'], strict=True))
                            for key, values in [('interval', intervals), ('input', delays)]:
                                stats[key] = [
                                    values[math.ceil(len(values) * p) - 1] for p in (0.5, 0.95, 0.99)
                                ]
                            stats['over'] = [
                                sum(t > limit for t in intervals) for limit in (16.67, 33.33)
                            ]
                        print(
                            json.dumps(dict(site=str(site), pair=pair, tier=tier, **result)), flush=True
                        )
                    server.shutdown()
        browser.close()


if __name__ == '__main__':
    main()
