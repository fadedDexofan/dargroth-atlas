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

from playwright.sync_api import sync_playwright
from ui_review import PROBE, Handler

SIZES = [(390, 844), (1280, 800)]
VIEWS = [
    ('2D', 'main', '#map'),
    ('2.5D', '#relief', '#terrain'),
    ('3D', '#explorer', '#exScene'),
]

# Wait for the worker's detailed image rather than taking a screenshot of its preview.
WATCH = """() => {
  window.detailTier = -1;
  window.Worker = class extends Worker {
    constructor(url, ...args) {
      super(url, ...args);
      if(String(url).endsWith('/floor-worker.js'))
        this.addEventListener('message', e => {
          if(e.data.image && !e.data.preview) window.detailTier = this.tier;
        });
    }
    postMessage(msg, ...args) {
      if (msg?.source?.tier != null) this.tier = msg.source.tier;
      super.postMessage(msg, ...args);
    }
  };
}"""

LAYOUT = """(root, selector) => {
  const controls = [...root.querySelectorAll(
    '.mapTools :is(button,select), .sceneTop button, .cameraBar button, #pairBar :is(button,select)'
  )].filter(e => e.offsetWidth);
  const canvas = root.querySelector(selector), map = canvas.getBoundingClientRect();
  const problems = [], label = e => e.id || e.innerText;
  if(!map.width || !map.height) problems.push('empty map');
  controls.forEach((item,i) => {
    const box = item.getBoundingClientRect();
    if(box.left < -.5 || box.top < -.5 || box.right > innerWidth + .5 || box.bottom > innerHeight + .5)
      problems.push('outside viewport ' + label(item));
    if(box.bottom > map.top + .5 && box.top < map.bottom - .5)
      problems.push('over canvas ' + label(item));
    if(!item.disabled && !item.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2)))
      problems.push('covered ' + label(item));
    for (const prev of controls.slice(0,i)) {
      const r = prev.getBoundingClientRect();
      if(Math.min(box.right, r.right) - Math.max(box.left, r.left) > 1 &&
         Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > 1)
        problems.push('overlap ' + label(prev) + '/' + label(item));
    }
  });
  return {controls: controls.length, problems, size: [map.width, map.height]};
}"""


def capture(page, name, view, output, reference, errors):
    label, root, canvas = view
    page.mouse.move(0, 0)
    scope = page.locator(root)
    active = scope.locator('.viewSwitch [aria-current=page]').inner_text()
    assert active == label, (name, active)
    page.evaluate('document.fonts.ready')
    page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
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
    brand = page.locator('.brand small')
    stamp = brand.text_content()
    changed = False
    if reference:
        expected = (reference / path.name).read_bytes()
        if expected != png:
            changed = True
            # Keep both raw captures. For a release bump, recheck the entire
            # image with only the previous version label restored.
            old = json.loads((reference / 'matrix.json').read_text())['brand']
            brand.evaluate('(el, value) => el.textContent = value', old)
            if old == stamp or page.screenshot(animations='disabled') != expected:
                errors.append((name, 'PNG changed beyond the version label'))
            brand.evaluate('(el, value) => el.textContent = value', stamp)
    print(name, hashlib.sha256(png).hexdigest()[:12], problems, flush=True)
    return {
        'name': name,
        'changed': changed,
        **layout,
        **audit,
        'sha256': hashlib.sha256(png).hexdigest(),
    }


def diff(output, reference, directory):
    """Recompute exact changed pixel counts for existing captures without launching Chromium."""
    directory.mkdir(parents=True, exist_ok=True)
    changes = {}
    for width, _ in SIZES:
        for lang in ('ru', 'en'):
            for tier in range(1, 5):
                for label, *_ in VIEWS:
                    name = f'{lang}-{width}-{tier}-{label}.png'
                    before = reference / name
                    after = output / name
                    if before.read_bytes() == after.read_bytes():
                        continue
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
                            (directory / name).resolve(),
                        ],
                        capture_output=True,
                        text=True,
                    )
                    if result.returncode not in (0, 1):
                        result.check_returncode()
                    changes[name] = int(result.stderr.strip().split()[0])
                    print(name, changes[name])
    (directory / 'changes.json').write_text(json.dumps(changes, indent=2))
    print(f'{len(changes)} PNG files differ')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--web', type=Path, default=Path('web'))
    parser.add_argument('--compare', type=Path)
    parser.add_argument('--diff', type=Path, help='Use ImageMagick 7 on existing PNGs. Skip capture.')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.compare and args.output.resolve() == args.compare.resolve():
        parser.error('Use different directories for the output and the reference')
    if args.diff:
        if not args.compare or args.diff.resolve() in {args.output.resolve(), args.compare.resolve()}:
            parser.error('Specify --compare and a separate --diff directory')
        diff(args.output, args.compare, args.diff)
        return
    errors, frames = [], []
    with (
        ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=args.web)) as server,
        sync_playwright() as pw,
    ):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-accelerated-2d-canvas',
            ],
        )
        for width, height in SIZES:
            for lang in ('ru', 'en'):
                page = browser.new_page(
                    viewport={'width': width, 'height': height},
                    has_touch=width < 600,
                    is_mobile=width < 600,
                    service_workers='block',
                )
                page.set_default_timeout(90000)
                page.add_init_script(f'({WATCH})()')
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(f'http://127.0.0.1:{server.server_port}/?lang={lang}')
                page.wait_for_selector('#steps button', state='attached')
                assert page.locator('html').get_attribute('lang') == lang
                brand = page.locator('.brand small').text_content()
                version = page.title().split()[-1]
                if brand.split()[-1] != '.'.join(version.split('.')[:2]):
                    errors.append(('version mismatch', brand, version))
                for tier in range(4):
                    if tier:
                        page.select_option('#tier', index=tier)
                    assert page.eval_on_selector('#tier', 'el=>el.selectedIndex') == tier
                    page.wait_for_function('tier => window.detailTier === tier', arg=tier)
                    for view in VIEWS:
                        if view[0] == '2.5D':
                            page.click('#openRelief')
                            page.wait_for_selector('#terrain[data-renderer=wasm]')
                            assert page.inner_text('#reliefTitle').endswith(str(tier + 1))
                        if view[0] == '3D':
                            page.click('#explore3')
                            page.wait_for_selector('#explorer[data-state=ready]')
                            page.wait_for_load_state('networkidle')
                        name = f'{lang}-{width}-{tier + 1}-{view[0]}'
                        frames.append(capture(page, name, view, args.output, args.compare, errors))
                    page.click('#exPlan')
                    page.wait_for_selector('#map')
                page.close()
        version = browser.version
        browser.close()
        server.shutdown()
    report = {'browser': version, 'brand': brand, 'frames': frames, 'errors': errors}
    (args.output / 'matrix.json').write_text(json.dumps(report, indent=2))
    assert len(frames) == 48 and not errors, errors
    print(f'{len(frames)} views passed in Chromium {version}')


if __name__ == '__main__':
    main()
