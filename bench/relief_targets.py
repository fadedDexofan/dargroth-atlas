"""Check the full-tier overlay against mouse and touch hits on all four tiers."""

import argparse
import hashlib
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import instrumented_site, script
from playwright.sync_api import sync_playwright
from relief import set_notes

# A canvas leader must never be painted on top of a glyph. Observe the real
# draw order, independent of the array used for pointer hit testing.
TRACE = script('bench/relief-probes.ts', 'traceMarkers')

CHECK = script('bench/relief-probes.ts', 'checkTargets')


# After a real click or tap on the largest group, replay handler input for
# all other stacks in the same rendered frame. No selection state is injected.
CYCLE = script('bench/relief-probes.ts', 'cycle')


def run(page, tier, output, label):
    page.select_option('#tier', index=tier)
    set_notes(page, tier, 500, all_layers=True)
    page.click('#openRelief')
    page.click('#home3')
    page.wait_for_function(script('bench/relief-probes.ts', 'notesReady'))
    page.wait_for_timeout(380)
    data = page.evaluate(CHECK)
    if output is not None:
        page.screenshot(path=output / f'{label}.png')
        (output / f'{label}.json').write_text(json.dumps(data, sort_keys=True))
    tap = page.touchscreen.tap if page.viewport_size['width'] < 900 else page.mouse.click
    tap(*data['click'])
    actual = page.evaluate(
        script('bench/relief-probes.ts', 'readTitles'),
        len(data['titles']),
    )
    assert actual == data['titles'], (label, actual)
    page.evaluate(CYCLE)
    page.click('#reliefClose')
    digest = hashlib.sha256(json.dumps(data['points'], sort_keys=True).encode()).hexdigest()
    errors = [data['missed'], data['blocked'], data['overlaps'], data['order']['crossed']]
    print(label, len(data['points']), digest, len(data['names']), errors, flush=True)
    assert len(data['names']) == len(set(data['names']))
    errors.append(len({f'Mark {i}' for i in range(500)}.symmetric_difference(data['names'])))
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, help='Save PNG and JSON captures')
    args = parser.parse_args()
    if args.output is not None:
        args.output.mkdir(exist_ok=True, parents=True)
    serve = instrumented_site(args.docs, 'relief', 'wasm')
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        failures = []
        for w, h in [(1280, 800), (390, 844)]:
            for lang in ['en', 'ru']:
                page = browser.new_page(
                    viewport={'width': w, 'height': h},
                    is_mobile=w < 900,
                    has_touch=w < 900,
                    service_workers='block',
                )
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                page.evaluate(TRACE)
                for tier in [3, 0, 1, 2]:
                    label = f'{lang}-{w}-{tier + 1}'
                    errors = run(page, tier, args.output, label)
                    if any(errors):
                        failures.append((label, errors))
                page.close()
        browser.close()
        server.shutdown()
        assert not failures, failures


if __name__ == '__main__':
    main()
