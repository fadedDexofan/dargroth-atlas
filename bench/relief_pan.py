"""Check marker stability, immediate hit testing and WebGL pan reuse on a real page."""

import argparse
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import instrumented_site, script
from playwright.sync_api import sync_playwright
from relief import set_notes

PAN = script('bench/relief-probes.ts', 'pan')


CUTOFF = script('bench/relief-probes.ts', 'checkCut')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, help='Save PNG and JSON captures')
    parser.add_argument(
        '--compare', type=Path, help='Compare game groups and note membership with a previous run'
    )
    args = parser.parse_args()
    if args.output is not None:
        args.output.mkdir(exist_ok=True, parents=True)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--disable-accelerated-2d-canvas'],
        )
        for width, height, lang, renderer in [(390, 844, 'ru', 'wasm'), (1280, 800, 'en', 'webgl2')]:
            handler = instrumented_site(args.docs, 'relief', renderer)
            with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
                threading.Thread(target=server.serve_forever, daemon=True).start()
                page = browser.new_page(
                    viewport=dict(width=width, height=height),
                    has_touch=width < 500,
                    is_mobile=width < 500,
                    service_workers='block',
                )
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                for tier in [3, 0, 1, 2]:
                    page.select_option('#tier', index=tier)
                    for count in [500, 100, 0]:
                        name = f'{lang}-{tier + 1}-{count}'
                        set_notes(page, tier, count, True)
                        page.click('#openRelief')
                        page.click('#home3')
                        page.wait_for_timeout(380)
                        result = page.evaluate(PAN, renderer == 'webgl2')
                        history = result.pop('history')
                        if args.output is not None:
                            (args.output / f'{name}.json').write_text(json.dumps(history))
                        if args.compare:
                            old = json.loads((args.compare / f'{name}.json').read_text())
                            assert old == history, f'Group, position or note changed in {name}'
                        if args.output is not None:
                            page.screenshot(path=args.output / f'{name}.png')
                        print(name, result, flush=True)
                        if (
                            result['wrong']
                            or result['covered']
                            or result['jumps']
                            or (renderer == 'webgl2' and result['reused'] < 12)
                        ):
                            errors.append(name)
                        if count == 0:
                            page.evaluate(CUTOFF)
                        page.click('#reliefClose')
                page.close()
                server.shutdown()
        browser.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
