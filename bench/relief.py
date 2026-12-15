"""Exercise real relief input at four tier goals. Record RAF intervals, paint times and settled views."""

import argparse
import hashlib
import json
import math
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from browser_scripts import instrumented_site, script
from playwright.sync_api import sync_playwright

SCRIPT = script('bench/relief-probes.ts', 'reliefTrace')


def percentiles(rows, column, count, decimals=1):
    """Nearest-rank p50 and p95, including the slowest frame in short runs.

    >>> percentiles([[4], [3], [1], [2]], 0, 4)
    [2, 4]
    >>> percentiles([[n] for n in range(1, 121)], 0, 120)
    [60, 114]
    """
    values = sorted(row[column] for row in rows)
    if len(values) != count or not all(math.isfinite(v) for v in values):
        raise ValueError(f'Expected {count} finite frame timings')
    return [round(values[(count * p - 1) // 100], decimals) for p in (50, 95)]


def set_notes(page, tier, count, all_layers=False):
    page.evaluate(
        script('bench/relief-probes.ts', 'placeNotes'),
        [tier, count, all_layers],
    )


def check_badges(page, tier):
    """Record all hit targets, including order, row data, callouts and personal notes."""
    set_notes(page, tier, 500, all_layers=True)
    page.evaluate(script('bench/relief-probes.ts', 'resetCosts'))
    page.click('#openRelief')
    for control in ['goal3', 'home3', 'top3']:
        page.click('#' + control)
        page.wait_for_timeout(450)
        targets = page.evaluate(script('bench/relief-probes.ts', 'readHitTargets'))
        assert targets and any(t['items'][0].get('note') for t in targets)
        digest = hashlib.sha256(json.dumps(targets, sort_keys=True).encode()).hexdigest()
        image = page.locator('#terrain').evaluate(script('bench/relief-probes.ts', 'surfaceImage'))
        pixels = hashlib.sha256(image.encode()).hexdigest()
        print(tier + 1, control, len(targets), digest, pixels, flush=True)
    page.click('#home3')
    page.wait_for_timeout(450)
    first = page.evaluate(script('bench/relief-probes.ts', 'firstCost'))
    samples = page.evaluate(SCRIPT, 8)
    costs = page.evaluate(script('bench/relief-probes.ts', 'noteCosts'))
    assert len(costs) >= 24
    print(
        tier + 1,
        'notes first',
        round(first, 1),
        'moving p50',
        round(sorted(costs[:24])[11], 1),
        flush=True,
    )
    for column, metric in [(0, 'paint'), (2, 'interval')]:
        p50, p95 = percentiles((row for gesture in samples.values() for row in gesture), column, 24)
        print(
            tier + 1,
            'overview',
            metric,
            'p50',
            p50,
            'p95',
            p95,
            flush=True,
        )
    page.click('#reliefClose')


def run_matrix(page, tier, count, output):
    set_notes(page, tier, count, all_layers=True)
    page.click('#openRelief')
    shots = []
    for run in range(-1, 5):
        page.click('#iso3')
        page.click('#goal3')
        page.wait_for_timeout(240)
        result = page.evaluate(SCRIPT, 8)
        page.wait_for_timeout(245)
        if run >= 0:
            shots.append(result)
    prefix = output / f'stress-{tier}-{count}'
    page.locator('#terrain').screenshot(path=prefix.with_suffix('.png'))
    prefix.with_suffix('.json').write_text(json.dumps(shots))
    samples = [row for run in shots for part in run.values() for row in part]
    # Nearest-rank percentiles over 5 x 3 x 8 samples for this tier and note count.
    for col, metric in [(0, 'paint'), (2, 'interval')]:
        p50, p95 = percentiles(samples, col, 120)
        print(
            tier + 1,
            count,
            metric,
            'p50',
            p50,
            'p95',
            p95,
            flush=True,
        )
    page.click('#reliefClose')


def overview(page, tier, output, frames):
    set_notes(page, tier, 500, all_layers=True)
    page.evaluate(script('bench/relief-probes.ts', 'resetPaint'))
    page.click('#openRelief')
    page.wait_for_function(script('bench/relief-probes.ts', 'paintReady'))
    first = page.evaluate(script('bench/relief-probes.ts', 'firstPaint'))
    page.evaluate(SCRIPT, dict(frames=8, overview=True))
    results = page.evaluate(SCRIPT, dict(frames=frames, overview=True))
    limits = page.evaluate(script('bench/relief-probes.ts', 'zoomLimits'))
    assert limits, 'Zoom limit or direction reversal'
    renderer = page.evaluate(script('bench/relief-probes.ts', 'rendererInfo'))
    print('Renderer', renderer, flush=True)
    print('First paint', first, flush=True)
    for name, samples in results.items():
        for column, metric in [(0, 'paint'), (2, 'interval')]:
            p50, p95 = percentiles(samples, column, frames, 2)
            print(
                name,
                metric,
                'p50',
                p50,
                'p95',
                p95,
                flush=True,
            )
    (output / f'overview-{tier + 1}.json').write_text(
        json.dumps(dict(first=first, renderer=renderer, samples=results))
    )
    page.click('#reliefClose')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docs', type=Path, default=Path('web'))
    parser.add_argument('--output', type=Path, default=Path('bench-results/relief'))
    parser.add_argument(
        '--headed', action='store_true', help='Use a visible browser window on a desktop'
    )
    parser.add_argument('--frames', type=int, default=16)
    parser.add_argument(
        '--backend',
        choices=('auto', 'wasm', 'webgl2'),
        default='auto',
        help='Force a renderer, allowing software GL only for explicit WebGL runs',
    )
    parser.add_argument(
        '--phone', action='store_true', help='390 x 844 touch viewport with a 3x display scale'
    )
    parser.add_argument('--badges', action='store_true', help='Compare hit targets with 500 notes')
    parser.add_argument('--tiers', default='1234')
    parser.add_argument(
        '--notes', type=int, default=0, help='Place test notes at catalog points per tier'
    )
    parser.add_argument(
        '--matrix',
        action='store_true',
        help='Use all static layers and 0/100/500 notes, with five repeats of eight inputs per gesture',
    )
    parser.add_argument(
        '--overview',
        action='store_true',
        help='Warm up and reset the full tier for each gesture with 500 notes',
    )
    args = parser.parse_args()
    if args.frames < 1 or not args.tiers or not set(args.tiers) <= set('1234'):
        parser.error('Use a positive frame count and tiers from 1 to 4')
    if args.overview and (args.badges or args.matrix or args.notes or args.frames < 2):
        parser.error('--overview uses its own note count and needs at least two frames')
    if args.badges and (args.matrix or args.notes or args.frames != 16):
        parser.error('--badges uses fixed views and note counts')
    if args.matrix and (args.frames != 16 or args.notes):
        parser.error('--matrix has fixed frame and note counts')
    args.output.mkdir(parents=True, exist_ok=True)
    options = ['badges'] if args.badges else []
    handler = instrumented_site(args.docs, 'relief', args.backend, *options)
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            headless=not args.headed,
            args=['--enable-unsafe-swiftshader']
            if args.backend == 'webgl2'
            else (
                ['--disable-accelerated-2d-canvas'] if args.badges and args.backend == 'wasm' else []
            ),
        )
        page = browser.new_page(
            viewport={'width': 390, 'height': 844} if args.phone else {'width': 1280, 'height': 800},
            is_mobile=args.phone,
            has_touch=args.phone,
            device_scale_factor=3 if args.phone else 1,
            service_workers='block',
        )
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/?lang=ru')
        page.wait_for_selector('#steps button', state='attached')

        def check_backend():
            selected = page.locator('#terrain').get_attribute('data-renderer') or 'wasm'
            print('Backend', selected, flush=True)
            if args.backend != 'auto':
                assert selected == args.backend, selected

        print('Chromium', browser.version, page.viewport_size, flush=True)
        for n in args.tiers:
            page.select_option('#tier', index=int(n) - 1)
            if args.overview:
                overview(page, int(n) - 1, args.output, args.frames)
                check_backend()
                continue
            if args.badges:
                check_badges(page, int(n) - 1)
                check_backend()
                continue
            if args.matrix:
                for count in (0, 100, 500):
                    run_matrix(page, int(n) - 1, count, args.output)
                    check_backend()
                continue
            if args.notes:
                set_notes(page, int(n) - 1, args.notes)
            page.click('#openRelief')
            page.click('#goal3')
            page.wait_for_timeout(550)
            results = page.evaluate(SCRIPT, args.frames)
            check_backend()
            page.wait_for_timeout(450)
            page.locator('#terrain').screenshot(path=args.output / f'{n}.png')
            page.click('#reliefClose')
            for name, stats in results.items():
                print(
                    n,
                    name,
                    [percentiles(stats, k, args.frames) for k in (0, 2)],
                    flush=True,
                )
            (args.output / f'{n}.json').write_text(json.dumps(results))
        browser.close()
        server.shutdown()
        assert not errors, errors


if __name__ == '__main__':
    main()
