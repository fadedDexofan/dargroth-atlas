"""Use the rest overlay without enabling the ordinary bed markers."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(
            executable_path=os.getenv('CHROMIUM') if engine == 'chromium' else None
        )
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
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
        page.check('#mapLayers [data-area=rest]')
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
        page.wait_for_selector('#terrain[data-renderer=wasm]')
        page.click('#settings3')
        expect(page.locator('#scenePanel [data-area=rest]')).to_be_checked()
        page.uncheck('#points3')
        page.click('#closeSettings3')
        page.locator('#terrain').click()
        expect(page.locator('#object3')).to_have_text('Rest site')
        expect(page.locator('#pairBar')).to_contain_text('#195998')
        page.click('#reliefClose')
        page.click('#show')
        page.check('#veil')
        expect(page.locator('#mapLayers [data-area=rest]')).to_be_disabled()
        browser.close()
        assert not errors, errors


if __name__ == '__main__':
    main()
