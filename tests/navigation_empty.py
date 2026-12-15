"""A scene with no walkable triangles should still allow flight and a return to the plan."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from probes import script
from smoke import PREFIX, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=[
                '--enable-unsafe-swiftshader',
                '--use-angle=swiftshader',
                '--disable-accelerated-2d-canvas',
            ],
        )
        page = browser.new_page(viewport={'width': 390, 'height': 844}, service_workers='block')
        page.set_default_timeout(120000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))

        def empty(route):
            response = route.fetch()
            source = response.text()
            call = 'navigation(model)'
            assert source.count(call) == 1
            route.fulfill(
                response=response,
                body=source.replace(
                    call, script('tests/guide-probes.ts', 'emptyNavigation') + '(navigation)'
                ),
            )

        page.route('**/src/explore.js', empty)
        page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}')
        page.wait_for_selector('#steps button', state='attached')
        page.click('#reliefBtn')
        page.wait_for_selector('#explorer[data-state=ready]')
        page.locator('#exWalk').evaluate(script('tests/guide-probes.ts', 'clickButton'))
        expect(page.locator('#exFly')).to_have_attribute('aria-pressed', 'true')
        assert not errors, errors
        expect(page.locator('#exWalk')).to_be_disabled()
        page.click('#exPlan')
        expect(page.locator('#map')).to_be_visible(timeout=30000)
        assert not errors, errors
        browser.close()
        server.shutdown()


if __name__ == '__main__':
    main()
