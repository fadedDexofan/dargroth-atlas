"""Use the rest overlay without enabling the ordinary bed markers."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        for software in (False, True):
            check_rest_site(browser, server.server_port, software)
        browser.close()


def check_rest_site(browser, port, software):
    page = browser.new_page()
    if software:
        page.add_init_script(script('tests/map-probes.ts', 'blockWebGL') + '()')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(f'http://127.0.0.1:{port}{PREFIX}?lang=en')
    page.wait_for_selector('#steps button', state='attached')
    page.click('#directory')
    page.fill('#term', '#246273')
    tap = page.locator('#libRows article')
    expect(tap).to_have_count(1)
    expect(tap).to_contain_text('Reservoir tap')
    tap.locator('button').first.click()
    expect(page.locator('#info details')).to_contain_text('#247129')
    expect(page.locator('#info')).to_contain_text('empty flask')
    page.click('#close')
    page.click('#directory')
    page.fill('#term', '208808')
    page.locator('#libRows article button').first.click()
    expect(page.locator('#info details')).to_contain_text('#208808')
    page.click('#show')
    page.click('#clear')
    page.uncheck('#mapPins')
    page.click('#mapLayers .areaOptions summary')
    overlays = ('rest', 'risk', 'water', 'curses', 'secrets')
    for name in overlays:
        page.check(f'#mapLayers [data-area={name}]')
    page.check('#boundary')
    page.click('#closeLayers')
    page.locator('#map').click()
    link = page.locator('#info .pointLinks button').first
    expect(link).to_be_visible()
    expect(link).to_contain_text('Close for safe rest')
    link.click()
    expect(page.locator('#info details')).to_contain_text('#195998')
    expect(link).to_contain_text('Protects rest site')
    link.click()
    expect(page.locator('#info details')).to_contain_text('#208808')
    page.click('#openRelief')
    page.wait_for_selector('#terrain[data-renderer=wasm], #terrain[data-renderer=webgl2]')
    if software:
        expect(page.locator('#terrain')).to_have_attribute('data-renderer', 'wasm')
    if page.locator('#terrain').get_attribute('data-renderer') == 'webgl2':
        expect(page.locator('#reliefGround')).to_be_visible()
    page.click('#settings3')
    for name in overlays:
        expect(page.locator(f'#scenePanel [data-area={name}]')).to_be_checked()
    page.uncheck('#points3')
    page.click('#closeSettings3')
    page.locator('#terrain').click()
    expect(page.locator('#object3')).to_have_text('Rest site')
    expect(page.locator('#pairBar')).to_contain_text('#195998')
    page.click('#reliefClose')
    page.click('#show')
    page.check('#veil')
    for name in overlays:
        switch = page.locator(f'#mapLayers [data-area={name}]')
        expect(switch).to_be_disabled()
        expect(switch).not_to_be_checked()
    page.uncheck('#veil')
    for name in overlays:
        expect(page.locator(f'#mapLayers [data-area={name}]')).to_be_checked()
    page.close()
    assert not errors, errors


if __name__ == '__main__':
    main()
