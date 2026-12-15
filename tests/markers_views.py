"""Pan real map markers into the ruler, then select badges on the plan."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, RU, ProjectHandler, ProjectServer

PLAN = script('tests/map-probes.ts', 'planMarkers')


def check_filters(page):
    visibility = script('tests/map-probes.ts', 'lootVisibility')

    def verify(always, close):
        assert page.evaluate(visibility) == [always, close]
        for root in ('#groups', '#isoGroups', '#exGroups'):
            for layer in (7, 15):
                field = page.locator(f'{root} [data-layer="{layer}"]')
                expect(field).to_be_checked(checked=layer in close)
        for box in ('#loot3', '#exLoot'):
            expect(page.locator(box)).to_be_checked(checked=bool(close))
            assert page.locator(box).evaluate(script('tests/map-probes.ts', 'indeterminate')) == (
                len(close) == 1
            )

    page.click('#show')
    verify([], [7, 15])
    chests = page.locator('#groups [data-layer="7"]')
    items = page.locator('#groups [data-layer="15"]')
    chests.click()
    verify([], [15])
    items.click()
    verify([], [])
    expect(page.locator('#autoLoot')).not_to_be_checked()
    chests.click()
    verify([7], [7])
    page.check('#autoLoot')
    verify([7], [7, 15])
    page.uncheck('#autoLoot')
    verify([7], [7])
    chests.uncheck()
    page.check('#autoLoot')
    verify([], [7, 15])
    page.click('#closeLayers')


def check_plan_layers(page):
    page.tap('#show')
    names = page.locator('#names')
    numbers = page.locator('#number')
    furniture = page.locator('#furniture')
    page.check('#veil')
    expect(names).to_be_hidden()
    expect(furniture).to_be_hidden()
    expect(numbers).to_be_visible()
    page.uncheck('#veil')
    for layer in (names, numbers, furniture):
        expect(layer).to_be_visible()
        expect(layer).to_be_checked()
        layer.uncheck()

    # A height slice hides captions and steps, but still draws furniture at that height.
    page.select_option('#heightFilter', index=1)
    expect(names).to_be_hidden()
    expect(numbers).to_be_hidden()
    expect(furniture).to_be_enabled()
    expect(furniture).to_be_visible()
    page.select_option('#dim', index=2)
    expect(furniture).to_be_hidden()
    page.select_option('#dim', index=3)
    expect(furniture).to_be_visible()
    page.check('#veil')
    page.select_option('#heightFilter', index=0)
    expect(numbers).to_be_visible()
    expect(names).to_be_hidden()
    expect(furniture).to_be_hidden()
    page.uncheck('#veil')
    for layer in (names, numbers, furniture):
        expect(layer).to_be_visible()
        expect(layer).not_to_be_checked()
        layer.check()
    page.select_option('#dim', index=0)
    page.tap('#closeLayers')


def check_group(page, press, lang):
    page.select_option('#tier', index=0)
    page.click('#show')
    page.uncheck('#number')
    page.uncheck('#autoLoot')
    page.check('#groups [data-layer="7"]')
    page.click('#closeLayers')
    page.click('#all')
    page.evaluate(script('tests/session-probes.ts', 'settle'))
    press(*page.evaluate(script('tests/map-probes.ts', 'planCluster')))
    info = page.locator('#info')
    expect(info).to_be_visible()
    for action in ('Next object', 'Previous object'):
        label = RU[action] if lang == 'ru' else action
        button = info.get_by_role('button', name=label, exact=True)
        button.press('Enter')
        expect(button).to_be_focused()
        assert button.evaluate(script('tests/guide-probes.ts', 'helpTopic'))
        assert info.evaluate(script('tests/session-probes.ts', 'fitsWidth')), 'Clipped group actions'


def check_compass(page):
    view = script('tests/map-probes.ts', 'planView')
    visible = script('tests/item-probes.ts', 'itemTargetVisible')
    page.set_viewport_size({'width': 320, 'height': 568})
    page.wait_for_function(script('tests/guide-probes.ts', 'mapResized'))
    page.tap('#directory')
    page.fill('#term', '#205877')
    page.tap('#libRows article button')
    expect(page.locator('#info details')).to_contain_text('#205877')
    chest = page.evaluate(view)
    assert not chest['fit'] and page.evaluate(visible)
    page.tap('#rotate')
    assert page.evaluate(view)['angle'] > 0
    page.tap('#center')
    assert page.evaluate(view) == chest, 'Reset rotation must not zoom out to the full tier'
    assert page.evaluate(visible)
    for _ in range(4):
        page.tap('#rotate')
        assert page.evaluate(visible), 'Rotation hid the chest behind its card'
    page.tap('#center')
    assert page.evaluate(view) == chest
    page.tap('#close')
    page.tap('#plus')
    zoomed = page.evaluate(view)
    page.tap('#rotate')
    assert page.evaluate(view)['center'] == zoomed['center']
    page.tap('#center')
    assert page.evaluate(view) == zoomed
    page.tap('#all')
    full = page.evaluate(view)
    assert full['fit']
    page.tap('#rotate')
    assert page.evaluate(view)['fit']
    page.tap('#center')
    assert page.evaluate(view) == full


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        failures = []
        for lang, w, h in [('en', 1280, 800), ('ru', 390, 844), ('en', 844, 390), ('ru', 1280, 800)]:
            touch = w < 850
            page = browser.new_page(
                viewport={'width': w, 'height': h},
                has_touch=touch,
                is_mobile=touch,
                service_workers='block',
            )
            press = page.touchscreen.tap if touch else page.mouse.click
            page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang={lang}')
            page.wait_for_selector('#steps button', state='attached')
            page.evaluate(script('tests/map-probes.ts', 'fontsReady'))
            if lang == 'ru' and touch:
                check_plan_layers(page)
            check_filters(page)
            for tier in range(4):
                page.select_option('#tier', index=tier)
                plan = page.evaluate(PLAN)
                press(plan['x'], plan['y'])
                actual = page.evaluate(script('tests/map-probes.ts', 'inspected'))
                if actual not in plan['ids']:
                    failures.append((lang, w, tier + 1, 'plan hit', plan, actual))
                page.keyboard.press('Escape')
                if plan['errors']:
                    failures.append((lang, w, tier + 1, plan['errors']))
            check_group(page, press, lang)
            if lang == 'ru' and touch:
                page.set_viewport_size({'width': 480, 'height': 320})
                check_group(page, press, lang)
                page.tap('#close')
                check_compass(page)
            page.close()
        browser.close()
        assert not failures, failures


if __name__ == '__main__':
    main()
