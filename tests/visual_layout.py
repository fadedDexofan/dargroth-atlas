"""Check map captions, ruler contrast and short-screen container inspection in Chromium."""

import argparse
import functools
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from probes import script
from ui_review import Handler

# Measure the actual canvas caption backgrounds in map CSS coordinates, before
# the browser composites the zoom controls over them. Restore the context immediately.
CAPTIONS = script('tests/guide-probes.ts', 'captions')

# Panning changes the floor under the translucent ruler. Bound the range
# of possible backdrop luminance, then use the least favorable contrast.
CONTRAST = script('tests/guide-probes.ts', 'contrast')

CARD = script('tests/guide-probes.ts', 'explorerCard')


def check_ruler(page, ruler, lang, errors):
    page.wait_for_selector(ruler)
    contrast = page.locator(ruler).evaluate(CONTRAST)
    if contrast < 4.5:
        errors.append((lang, ruler, 'contrast', contrast))


def check_fallback(page, lang, errors):
    # Exercise the real fallback through the modal, without disabling the
    # independent renderer for 2.5D. Keep the chest selected across views.
    page.click('#exExit')
    page.evaluate(script('tests/guide-probes.ts', 'disableCanvas'))
    page.click('#explore3')
    page.wait_for_selector('#explorer[data-state="unsupported"]')
    for w, h in [(480, 320), (320, 320), (844, 390), (320, 568), (1280, 760)]:
        page.set_viewport_size({'width': w, 'height': h})
        issues = page.locator('#exStatus').evaluate(script('tests/guide-probes.ts', 'fallbackIssues'))
        if issues:
            errors.append((lang, w, h, issues))
    page.click('#exExit')
    page.wait_for_selector('#read3 .inventory')
    page.click('#reliefClose')
    assert '#205877' in page.locator('#info details').text_content()


def review(page, url, lang, errors):
    page.goto(url + '?lang=' + lang)
    page.locator('#steps button').first.wait_for(state='attached')
    assert page.locator('html').get_attribute('lang') == lang
    page.evaluate(script('tests/guide-probes.ts', 'fontsReady'))
    for tier in range(4):
        page.select_option('#tier', index=tier)
        result = page.locator('#map').evaluate(CAPTIONS)
        if result['covered'] or (tier == 2 and result['count'] < 2):
            errors.append((lang, 'tier', tier + 1, result))
    page.select_option('#tier', index=0)
    page.set_viewport_size({'width': 1280, 'height': 760})
    page.locator('#steps button').first.click()
    check_ruler(page, '#scale', lang, errors)

    page.click('#directory')
    page.fill('#term', '205877')
    page.locator('#libRows article button').first.click()
    page.click('#openRelief')
    page.wait_for_selector('#read3 .inventory')
    check_ruler(page, '#scale3', lang, errors)
    page.click('#explore3')
    page.wait_for_selector('#exCard .inventoryItem')
    for w, h in [
        (320, 320),
        (360, 320),
        (390, 320),
        (460, 320),
        (480, 320),
        (568, 320),
        (700, 320),
        (844, 390),
        (320, 568),
        (390, 844),
        (1280, 760),
    ]:
        page.set_viewport_size({'width': w, 'height': h})
        # Exercise a wider fallback face as well as the platform UI font.
        if w == 320 and h == 568:
            wide = page.add_style_tag(
                content='#explorer .exModes button {font-family: "DejaVu Sans", sans-serif; letter-spacing: 0.5px}'
            )
            issues = page.locator('#exCard').evaluate(CARD)
            if issues:
                errors.append((lang, w, h, 'wide font', issues))
            wide.evaluate(script('tests/guide-probes.ts', 'removeElement'))
        issues = page.locator('#exCard').evaluate(CARD)
        if issues:
            errors.append((lang, w, h, issues))

    check_fallback(page, lang, errors)

    # The Collider name and its first console must remain distinguishable.
    page.set_viewport_size({'width': 320, 'height': 800})
    page.click('#directory')
    page.fill('#term', '#211170')
    page.locator('#libRows article button').first.click()
    page.wait_for_selector('#info h3')
    result = page.locator('#map').evaluate(CAPTIONS)
    if not result['count'] or len(result['rings']) != 1 or result['overlaps']:
        errors.append((lang, 'Collider console', result))
    else:
        ratio = page.locator('#map').evaluate(
            script('tests/guide-probes.ts', 'ringContrast'), result['rings'][0]
        )
        if ratio < 3:
            errors.append((lang, 'selection ring contrast', ratio))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--web', type=Path, default=Path('web'))
    args = parser.parse_args()
    errors = []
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
        for lang in ('ru', 'en'):
            page = browser.new_page(
                viewport={'width': 390, 'height': 844},
                has_touch=True,
                is_mobile=True,
                service_workers='block',
            )
            page.set_default_timeout(90000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            review(page, f'http://127.0.0.1:{server.server_port}/', lang, errors)
            page.close()
        browser.close()
        server.shutdown()
    assert not errors, errors
    print('Passed caption, ruler and container card checks in RU and EN')


if __name__ == '__main__':
    main()
