"""Exercise direct relief without WebGL and return from a linked point."""

import os
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def check_pair_text(page, target):
    picker = page.locator('#pair3')
    expect(picker.locator('option:checked')).to_contain_text('#' + target)
    picker.click(trial=True)
    fits = script('tests/guide-probes.ts', 'fits')
    assert page.locator('#object3').evaluate(fits), target
    if page.viewport_size['width'] <= 679:
        caption = page.locator('#pairBar .pairValue')
        expect(caption).to_be_visible()
        expect(caption).to_contain_text('#' + target)
        assert caption.evaluate(fits), target


def check_plan_ring(page):
    def tap_beside(rope, dx, dy):
        page.click('#directory')
        page.fill('#term', rope)
        page.locator('#libRows article button').first.click()
        expect(page.locator('#info')).to_contain_text(rope)
        page.click('#openRelief')
        page.click('#top3')
        page.evaluate(script('tests/item-probes.ts', 'settleFrame'))
        canvas = page.locator('#terrain')
        box = canvas.bounding_box()
        canvas.click(position={'x': box['width'] / 2 + dx, 'y': box['height'] / 2 + dy})

    # Pick the floor beside the rope. The plan must highlight the tap, not the old marker.
    page.select_option('#tier', index=3)
    tap_beside('#512582', 70, 20)
    expect(page.locator('#object3')).to_have_text('Map point')
    page.click('#locate3')
    expect(page.locator('#info')).to_be_hidden()
    ring = script('tests/map-probes.ts', 'ringOffset')
    offset = page.evaluate(ring)
    assert offset is not None and offset < 1, offset

    # Simply switching back retains the ring. Full tier and an empty tap clear it.
    page.click('#openRelief')
    page.click('#reliefClose')
    assert page.evaluate(ring) < 1
    page.click('#openRelief')
    page.click('#home3')
    page.click('#reliefClose')
    assert page.evaluate(ring) is None

    tap_beside('#308594', 100, 0)
    expect(page.locator('#locate3')).to_be_disabled()
    page.click('#reliefClose')
    assert page.evaluate(ring) is None

    # A named search keeps its label. The objective has its own numbered marker.
    page.click('#directory')
    page.fill('#term', 'Beacon')
    page.locator('.placeMatch[data-entry="landmark:3:Beacon"]').click()
    page.click('#openRelief')
    expect(page.locator('#object3')).to_have_text('Beacon')
    page.click('#reliefClose')
    assert page.evaluate(ring) < 1
    page.click('#openRelief')
    expect(page.locator('#object3')).to_have_text('Beacon')
    page.click('#goal3')
    expect(page.locator('#object3')).to_have_text('Blocked descent')
    page.click('#reliefClose')
    assert page.evaluate(ring) is None
    page.select_option('#tier', index=0)


def check_narrow_pairs(page):
    # Long names, a light ID and two identically named call zones.
    for source, target in [('224955', '215370'), ('260782', 'light-185885'), ('350676', '178790')]:
        page.click('#directory')
        page.fill('#term', '#' + source)
        page.locator('#libRows article button').first.click()
        page.click('.comparePair')
        if source == '224955':
            page.select_option('#pair3', '1')
        check_pair_text(page, target)
        if source == '260782' and page.viewport_size['width'] == 460:
            # A wider system font can squeeze the light ID under the picker arrow.
            wide = page.add_style_tag(
                content='#relief * { font-family: "DejaVu Sans", sans-serif !important }'
            )
            check_pair_text(page, target)
            assert page.evaluate(script('tests/map-probes.ts', 'pairFits'))
            wide.evaluate(script('tests/guide-probes.ts', 'removeElement'))
        if source == '350676':
            page.select_option('#pair3', '1')
            check_pair_text(page, '179030')
        page.wait_for_function(script('tests/map-probes.ts', 'hasBothLabels'))
        page.click('#reliefClose')
        page.click('#close')


def check_custom_markers(page):
    """Click the actual projected glyphs, including the moving hero."""
    page.evaluate(script('tests/map-probes.ts', 'markCustomPoints'))
    page.click('#goal3')
    page.wait_for_function(script('tests/map-probes.ts', 'haveMarks'))
    for key, title in [('✦', 'Test marker'), ('●', 'Hero')]:
        x, y = page.evaluate(script('tests/map-probes.ts', 'readMark'), key)
        box = page.locator('#terrain').bounding_box()
        page.mouse.click(box['x'] + x, box['y'] + y)
        expect(page.locator('#object3')).to_have_text(title)
        expect(page.locator('#read3')).not_to_contain_text('Y ')
    page.evaluate(script('tests/map-probes.ts', 'clearMarks'))
    expect(page.locator('#object3')).not_to_have_text('Hero')


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        errors = []
        for width, height, locale in [
            (1080, 740, 'en'),
            (1080, 740, 'ru'),
            (320, 568, 'en'),
            (320, 420, 'ru'),
            (460, 320, 'ru'),
            (480, 320, 'en'),
            (700, 380, 'ru'),
        ]:
            page = browser.new_page(viewport={'width': width, 'height': height}, has_touch=width < 800)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script(script('tests/map-probes.ts', 'blockWebGL') + '()')
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={locale}')
            page.wait_for_selector('#steps button', state='attached')
            page.click('#openRelief')
            expect(page.locator('#relief')).to_be_visible()
            expect(page.locator('#explorer')).to_be_hidden()
            if width == 1080 and locale == 'en':
                check_custom_markers(page)
            page.click('#reliefClose')
            page.click('#directory')
            page.fill('#term', '181506')
            page.locator('#libRows button').first.click()
            expect(page.locator('#info .pointLinks')).to_contain_text('34.2')
            if os.getenv('CAPTURES'):
                page.screenshot(path=str(Path(os.environ['CAPTURES']) / f'map-{width}.png'))
            page.click('.comparePair')
            expect(page.locator('#read3')).to_contain_text('34.2')
            expect(page.locator('#pair3')).to_have_value('0')
            expect(page.locator('#pair3 option').last).to_contain_text('182403')
            check_pair_text(page, '182403')
            assert page.evaluate(script('tests/map-probes.ts', 'pairFits'))
            page.wait_for_function(script('tests/map-probes.ts', 'hasBothLabels'))
            if os.getenv('CAPTURES'):
                page.screenshot(path=str(Path(os.environ['CAPTURES']) / f'pair-{width}.png'))
            # The movement toolbar must never steal taps from the camera button.
            for control in ('.scenePreset button', '.sceneRail button'):
                for button in page.locator(control).all():
                    button.click(trial=True, timeout=2000)
            page.click('#top3')
            page.click('#iso3')
            page.click('#target3')
            expect(page.locator('#pairBar .pairValue')).to_be_hidden()
            page.click('#locate3')
            expect(page.locator('#info details')).to_contain_text('182403')
            page.click('#close')
            if locale == 'en' and width == 480:
                check_plan_ring(page)
            if locale == 'ru' and width in (320, 460):
                check_narrow_pairs(page)
            page.click('#show')
            page.check('#veil')
            page.click('#closeLayers')
            page.click('#openRelief')
            expect(page.locator('#pairBar')).to_be_hidden()
            page.close()
            print(width, height, locale, 'passed')
        browser.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
