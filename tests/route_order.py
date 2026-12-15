"""Keep route numbers readable under connector lines and clear of the map toolbar."""

import os
import threading

import smoke
from playwright.sync_api import sync_playwright
from probes import script

CHECK = script('tests/guide-probes.ts', 'routeLabels')


def main():
    with smoke.ProjectServer(('127.0.0.1', 0), smoke.ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'), args=['--disable-accelerated-2d-canvas']
        )
        page = browser.new_page(
            viewport={'width': 390, 'height': 844}, has_touch=True, service_workers='block'
        )
        page.set_default_timeout(90000)
        page.goto(f'http://127.0.0.1:{server.server_port}{smoke.PREFIX}?lang=ru')
        page.wait_for_selector('#steps button', state='attached')
        page.evaluate(script('tests/guide-probes.ts', 'fontsReady'))
        result = page.evaluate(CHECK)
        print(result)
        assert len(result['expected']) >= 3
        assert result['labels'] == result['expected']
        assert not result['covered'], result
        for width, height in [(460, 320), (568, 320), (844, 390), (390, 844)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.wait_for_function(script('tests/guide-probes.ts', 'mapResized'))
            page.evaluate(script('tests/guide-probes.ts', 'settledFrame'))
            result = page.evaluate(script('tests/guide-probes.ts', 'routePositions'))
            assert sorted(result['steps']) == list(range(14)), (width, height, result)
            assert not result['covered'], (width, height, result)
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
