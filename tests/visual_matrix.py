"""Compare settled desktop and touch views using an unchanged Chromium installation."""

import argparse
import functools
import hashlib
import json
import os
import subprocess
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from lamp import Handler
from playwright.sync_api import sync_playwright
from probes import script
from ui_review import PROBE

SIZES = [(390, 844), (1280, 800)]
VIEWS = [
    ('2D', 'main', '#map'),
    ('2.5D', '#relief', '#terrain'),
    ('3D', '#explorer', '#exScene'),
]
# Repaint whole tiles on one raster thread. Partial repaint of the version
# label can otherwise change antialiasing on unrelated toolbar controls.
CHROMIUM_FLAGS = [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--disable-accelerated-2d-canvas',
    '--disable-partial-raster',
    '--disable-gpu-rasterization',
    '--num-raster-threads=1',
]

WATCH = script('tests/item-probes.ts', 'watchFloorWorker')
LAYOUT = script('tests/item-probes.ts', 'visualLayout')
STAMP = script('tests/item-probes.ts', 'versionStamp')


def capture(page, name, view, output, reference, errors):
    label, root, canvas = view
    page.mouse.move(0, 0)
    scope = page.locator(root)
    active = scope.locator('.viewSwitch [aria-current=page]').inner_text()
    assert active == label, (name, active)
    page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
    layout = scope.evaluate(LAYOUT, canvas)
    audit = page.evaluate(PROBE, label)
    problems = layout['problems'] + audit['issues']
    if problems:
        errors.append((name, problems))
    png = page.screenshot(animations='disabled')
    for _ in range(5):
        current = page.screenshot(animations='disabled')
        if png == current:
            break
        png = current
    else:
        errors.append((name, 'unstable image'))
    path = output / (name + '.png')
    path.write_bytes(png)
    brand = page.locator('.brand .atlasVersion')
    stamp = brand.text_content()
    changed = False
    comparison = None
    if reference:
        expected = (reference / path.name).read_bytes()
        if expected != png:
            changed = True
            # Keep both raw captures. For a release bump, recheck the entire
            # image with only the previous version label restored.
            old = json.loads((reference / 'matrix.json').read_text())['brand']
            if old != stamp:
                # The DOM update can itself cause a repaint. Save the exact
                # bytes being compared, even if this second capture passes.
                brand.evaluate(STAMP, old)
                try:
                    checked = page.screenshot(animations='disabled')
                finally:
                    brand.evaluate(STAMP, stamp)
                secondary = output / 'previous-version' / path.name
                secondary.parent.mkdir(exist_ok=True)
                secondary.write_bytes(checked)
                comparison = {
                    'brand': old,
                    'file': secondary.relative_to(output).as_posix(),
                    'sha256': hashlib.sha256(checked).hexdigest(),
                    'referenceSha256': hashlib.sha256(expected).hexdigest(),
                    'matched': checked == expected,
                }
            if not comparison or not comparison['matched']:
                errors.append((name, 'PNG changed beyond the version label'))
    print(name, hashlib.sha256(png).hexdigest()[:12], problems, flush=True)
    return {
        'name': name,
        'changed': changed,
        'comparison': comparison,
        **layout,
        **audit,
        'sha256': hashlib.sha256(png).hexdigest(),
    }


def changed_pixels(before, after, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    result = subprocess.run(
        [
            'magick',
            'compare',
            '-metric',
            'AE',
            '-highlight-color',
            'red',
            '-lowlight-color',
            '#0b171b',
            before.resolve(),
            after.resolve(),
            destination.resolve(),
        ],
        capture_output=True,
        text=True,
    )
    if result.returncode not in (0, 1):
        result.check_returncode()
    return int(result.stderr.strip().split()[0])


def diff(output, reference, directory):
    """Recompute exact changed pixel counts for existing captures without launching Chromium."""
    directory.mkdir(parents=True, exist_ok=True)
    changes = {}
    secondary = {}
    # Read only comparisons recorded in this run, even if the output directory
    # also contains screenshots left by an earlier run.
    report = output / 'matrix.json'
    frames = json.loads(report.read_text())['frames'] if report.exists() else []
    comparisons = {f['name']: f['comparison'] for f in frames if f.get('comparison')}
    for width, _ in SIZES:
        for lang in ('ru', 'en'):
            for tier in range(1, 5):
                for label, *_ in VIEWS:
                    frame = f'{lang}-{width}-{tier}-{label}'
                    name = frame + '.png'
                    before = reference / name
                    after = output / name
                    expected = before.read_bytes()
                    if expected == after.read_bytes():
                        continue
                    changes[name] = changed_pixels(before, after, directory / name)
                    print(name, changes[name])
                    comparison = comparisons.get(frame)
                    if not comparison or comparison['matched']:
                        continue
                    path = Path('previous-version') / name
                    if hashlib.sha256(expected).hexdigest() != comparison['referenceSha256']:
                        raise ValueError(f'Different reference for {path}')
                    if hashlib.sha256((output / path).read_bytes()).hexdigest() != comparison['sha256']:
                        raise ValueError(f'Changed comparison capture {path}')
                    secondary[name] = changed_pixels(before, output / path, directory / path)
                    print(path, secondary[name])
    (directory / 'changes.json').write_text(json.dumps(changes, indent=2))
    if comparisons:
        previous = directory / 'previous-version'
        previous.mkdir(exist_ok=True)
        (previous / 'changes.json').write_text(json.dumps(secondary, indent=2))
    print(f'{len(changes)} PNG files differ')


def capture_dirs(root):
    return {root.resolve(), (root / 'previous-version').resolve()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--web', type=Path, default=Path('web'))
    parser.add_argument('--compare', type=Path)
    parser.add_argument('--diff', type=Path, help='Use ImageMagick 7 on existing PNGs. Skip capture.')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.compare and capture_dirs(args.output) & capture_dirs(args.compare):
        parser.error('Use different directories for the output and the reference')
    if args.diff:
        if not args.compare or capture_dirs(args.diff) & (
            capture_dirs(args.output) | capture_dirs(args.compare)
        ):
            parser.error('Specify --compare and a separate --diff directory')
        diff(args.output, args.compare, args.diff)
        return
    errors, frames = [], []
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=args.web)) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'), args=CHROMIUM_FLAGS)
        if args.compare:
            baseline = json.loads((args.compare / 'matrix.json').read_text())
            if baseline['browser'] != browser.version or baseline.get('flags') != CHROMIUM_FLAGS:
                parser.error('Recapture the reference with this Chromium version and raster settings')
        for width, height in SIZES:
            for lang in ('ru', 'en'):
                page = browser.new_page(
                    viewport={'width': width, 'height': height},
                    has_touch=width < 600,
                    is_mobile=width < 600,
                    service_workers='block',
                )
                page.set_default_timeout(90000)
                page.add_init_script(WATCH + '()')
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                assert page.locator('html').get_attribute('lang') == lang
                brand = page.locator('.brand .atlasVersion').text_content()
                version = page.title().split()[-1]
                if brand != version:
                    errors.append(('version mismatch', brand, version))
                for tier in range(4):
                    if tier:
                        page.select_option('#tier', index=tier)
                    assert (
                        page.eval_on_selector('#tier', script('tests/item-probes.ts', 'currentTier'))
                        == tier
                    )
                    page.wait_for_function(script('tests/item-probes.ts', 'detailReady'), arg=tier)
                    for view in VIEWS:
                        if view[0] == '2.5D':
                            page.click('#openRelief')
                            page.wait_for_selector('#terrain[data-renderer=wasm]')
                            assert page.inner_text('#reliefTitle').endswith(str(tier + 1))
                        if view[0] == '3D':
                            page.click('#explore3')
                            page.wait_for_selector('#explorer[data-state=ready]')
                            page.wait_for_load_state('networkidle')
                            # The room worker can still be cutting the walls after
                            # all tiles have arrived. Two identical frames alone
                            # can therefore show the same unfinished section.
                            page.wait_for_function(script('tests/map-probes.ts', 'sectionVisible'))
                        name = f'{lang}-{width}-{tier + 1}-{view[0]}'
                        frames.append(capture(page, name, view, args.output, args.compare, errors))
                    page.click('#exPlan')
                    page.wait_for_selector('#map')
                page.close()
        version = browser.version
        browser.close()
        server.shutdown()
    report = {
        'browser': version,
        'flags': CHROMIUM_FLAGS,
        'brand': brand,
        'frames': frames,
        'errors': errors,
    }
    (args.output / 'matrix.json').write_text(json.dumps(report, indent=2))
    assert len(frames) == 48 and not errors, errors
    print(f'{len(frames)} views passed in Chromium {version}')


if __name__ == '__main__':
    main()
