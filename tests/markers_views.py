"""Pan real map markers into the ruler, then select badges on the plan."""

import os
import threading

from playwright.sync_api import sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer

PLAN = script('tests/map-probes.ts', 'planMarkers')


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
            page.close()
        browser.close()
        assert not failures, failures


if __name__ == '__main__':
    main()
